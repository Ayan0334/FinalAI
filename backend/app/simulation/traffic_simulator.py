"""
FinalAI — Main Traffic Simulator

Orchestrates road graph, vehicles, signals, emergencies, and analytics.
Runs as a background async loop. State is pushed via WebSocket.
"""
from __future__ import annotations
import asyncio
import math
import random
import time
from typing import Any, Callable, Dict, List, Optional, Set

from app.simulation.road_graph import RoadGraph, get_road_graph
from app.simulation.vehicle_manager import VehicleManager, VehicleType
from app.simulation.signal_controller import SignalNetwork
from app.emergency.emergency_manager import EmergencyManager
from app.analytics.traffic_analytics import TrafficAnalytics


class SimulationStatus:
    IDLE    = "idle"
    RUNNING = "running"
    PAUSED  = "paused"
    STOPPED = "stopped"


class TrafficSimulator:
    """Master simulator: integrates all sub-systems."""

    TICK_RATE     = 20       # Hz — simulation ticks per second
    BROADCAST_HZ  = 10       # Hz — state pushes to clients

    def __init__(self, event_log_callback: Optional[Callable] = None):
        self.graph          = get_road_graph()
        self.vehicles       = VehicleManager(self.graph)
        self.signals        = SignalNetwork(self.graph)
        self._log           = event_log_callback or (lambda *a, **kw: None)
        self.emergency      = EmergencyManager(
            self.graph, self.signals, self._log)
        self.analytics      = TrafficAnalytics(self.graph)

        self.status         = SimulationStatus.IDLE
        self.sim_time       = 0.0        # seconds since start
        self.tick_count     = 0
        self.control_mode   = "adaptive" # "adaptive" | "fixed"
        self.speed_multiplier = 1.0      # 0.5 | 1.0 | 2.0
        self.target_vehicle_count = 24

        # Ambulance placement state
        self.ambulance_id: Optional[str] = None
        self.ambulance_edge_id: Optional[str] = None
        self.ambulance_edge_progress: float = 0.0
        self.ambulance_placed: bool = False

        # Broadcast callback
        self._broadcast: Optional[Callable] = None

        self._task: Optional[asyncio.Task] = None

    def set_broadcast(self, fn: Callable):
        self._broadcast = fn

    # ── Lifecycle ─────────────────────────────────────────────────────────────

    def start(self):
        if self.status == SimulationStatus.RUNNING:
            return
        if self.status == SimulationStatus.IDLE:
            # A map click can place the ambulance while the frontend's
            # asynchronous Start request is still in flight. Preserve that
            # placement when starting; resetting here used to delete AMB-001,
            # so SOS displayed a corridor but had no ambulance to move.
            ambulance_is_placed = bool(
                self.ambulance_placed
                and self.ambulance_id
                and self.ambulance_id in self.vehicles.vehicles
            )
            if not ambulance_is_placed:
                self._reset_state(keep_history=True)
                self.vehicles.populate_initial_traffic(count=self.target_vehicle_count)
            else:
                regular_vehicle_count = sum(
                    not vehicle.is_ambulance
                    for vehicle in self.vehicles.vehicles.values()
                )
                self.vehicles.populate_initial_traffic(
                    count=max(0, self.target_vehicle_count - regular_vehicle_count)
                )
            self._log("simulation_start", "", "", "Simulation started.")
        self.status = SimulationStatus.RUNNING

    def pause(self):
        if self.status == SimulationStatus.RUNNING:
            self.status = SimulationStatus.PAUSED

    def resume(self):
        if self.status == SimulationStatus.PAUSED:
            self.status = SimulationStatus.RUNNING

    def reset(self, keep_history: bool = True):
        # A reset ends any active mission; retain that result in history rather
        # than leaving a stale record that appears to be perpetually in progress.
        if self.emergency.active_emergency:
            self.emergency.cancel_emergency()
        self._reset_state(keep_history=keep_history)
        self._log("simulation_reset", "", "", "Simulation reset.")

    def _reset_state(self, keep_history: bool = True):
        self.vehicles = VehicleManager(self.graph)
        self.signals  = SignalNetwork(self.graph)
        self.signals.set_control_mode(getattr(self, "control_mode", "adaptive"))
        old_records   = self.emergency.records if keep_history else {}
        self.emergency = EmergencyManager(
            self.graph, self.signals, self._log)
        if keep_history:
            self.emergency.records = old_records
        self.sim_time  = 0.0
        self.tick_count = 0
        self.ambulance_id = None
        self.ambulance_edge_id = None
        self.ambulance_edge_progress = 0.0
        self.ambulance_placed = False
        self.target_vehicle_count = 24
        self.status = SimulationStatus.IDLE

    async def run_loop(self):
        """Main async simulation loop."""
        dt = 1.0 / self.TICK_RATE
        broadcast_every = self.TICK_RATE // self.BROADCAST_HZ
        tick_n = 0

        while True:
            if self.status == SimulationStatus.RUNNING:
                mult = getattr(self, "speed_multiplier", 1.0)
                if mult >= 2.0:
                    self._tick(dt)
                    self._tick(dt)
                else:
                    self._tick(dt * mult)

            # Keep clients in sync even while paused or idle. Without these
            # snapshots, the UI can remain stuck showing RUNNING after PAUSE
            # or RESET because the WebSocket stays open but receives no updates.
            if tick_n % broadcast_every == 0 and self._broadcast:
                await self._broadcast(self.get_state())

            await asyncio.sleep(dt)
            tick_n += 1

    def _tick(self, dt: float):
        self.sim_time   += dt
        self.tick_count += 1

        # Respawn completed vehicles
        self._respawn_completed()

        # Update queues and signals
        queue_lens = self.vehicles.queue_lengths()
        approach_metrics = self.analytics.compute_approach_metrics(self.vehicles)
        self.signals.step(dt, queue_lens, approach_metrics)

        # Update vehicles
        self.vehicles.step(dt, self.signals,
                           emergency_vehicles={self.ambulance_id} if self.ambulance_id else set())

        # Update emergency / corridor
        amb = self._get_ambulance()
        if amb and self.emergency.active_emergency:
            node_idx = amb.current_edge_idx
            self.emergency.update(
                dt, amb.x, amb.y, amb.speed, node_idx)
            # Check if ambulance crossed a node
            if amb.edge_progress < 0.05 and amb.current_edge_idx > 0:
                edge = self.graph.edges.get(
                    amb.route_edges[amb.current_edge_idx - 1])
                if edge:
                    self.emergency.on_ambulance_node_reached(edge.to_node)

        # Update ambulance edge/progress for placement state
        if amb:
            if amb.current_edge_idx < len(amb.route_edges):
                self.ambulance_edge_id = amb.route_edges[amb.current_edge_idx]
                self.ambulance_edge_progress = amb.edge_progress

        # Analytics
        self.analytics.update(self.vehicles, self.signals, self.sim_time)

    def _respawn_completed(self):
        """Remove arrived vehicles and spawn replacements."""
        completed = [vid for vid, v in self.vehicles.vehicles.items()
                     if v.state.value == "arrived" and not v.is_ambulance]
        for vid in completed:
            self.vehicles.remove_vehicle(vid)

        if len(self.vehicles.vehicles) < self.target_vehicle_count:
            # Spawn replacements across all road arms
            templates = [
                (["J1_W", "J1", "J5", "J2", "J2_E"], ["E_J1_W_J1", "E_J1_J5", "E_J5_J2", "E_J2_J2_E"]),
                (["J2_E", "J2", "J5", "J1", "J1_W"], ["E_J2_E_J2", "E_J2_J5", "E_J5_J1", "E_J1_J1_W"]),
                (["J1_N", "J1", "J5", "J4", "J4_S"], ["E_J1_N_J1", "E_J1_J5", "E_J5_J4", "E_J4_J4_S"]),
                (["J4_S", "J4", "J5", "J3", "J3_W"], ["E_J4_S_J4", "E_J4_J5", "E_J5_J3", "E_J3_J3_W"]),
                (["J3_W", "J3", "J5", "J2", "J2_N"], ["E_J3_W_J3", "E_J3_J5", "E_J5_J2", "E_J2_J2_N"]),
                (["J2_N", "J2", "J5", "J1", "J1_N"], ["E_J2_N_J2", "E_J2_J5", "E_J5_J1", "E_J1_J1_N"]),
                (["J3_S", "J3", "J5", "J4", "J4_E"], ["E_J3_S_J3", "E_J3_J5", "E_J5_J4", "E_J4_J4_E"]),
                (["J4_E", "J4", "J5", "J3", "J3_S"], ["E_J4_E_J4", "E_J4_J5", "E_J5_J3", "E_J3_J3_S"]),
            ]
            to_spawn = min(3, self.target_vehicle_count - len(self.vehicles.vehicles))
            for _ in range(to_spawn):
                tmpl = random.choice(templates)
                if all(eid in self.graph.edges for eid in tmpl[1]):
                    vtype = random.choice([VehicleType.CAR, VehicleType.CAR,
                                           VehicleType.MOTORCYCLE, VehicleType.BUS, VehicleType.TRUCK])
                    sub_lane = random.choice([1, 2])
                    offset = 6.2 if sub_lane == 1 else 11.2
                    if vtype == VehicleType.MOTORCYCLE:
                        offset += random.uniform(-0.8, 0.8)
                    self.vehicles.spawn_vehicle(vtype, tmpl[0], tmpl[1],
                                                start_edge_idx=0,
                                                start_edge_progress=0.01,
                                                lane_offset=offset,
                                                sub_lane=sub_lane)

    # ── Mode, Speed & Bottleneck Controls ────────────────────────────────────

    def set_control_mode(self, mode: str) -> str:
        resolved = "fixed" if mode == "fixed" else "adaptive"
        self.control_mode = resolved
        self.signals.set_control_mode(resolved)
        self._log("mode_changed", "", "", f"Signal control mode switched to {resolved}.")
        return resolved

    def set_speed_multiplier(self, speed: float) -> float:
        if speed <= 0.5:
            resolved = 0.5
        elif speed >= 2.0:
            resolved = 2.0
        else:
            resolved = 1.0
        self.speed_multiplier = resolved
        return resolved

    def increase_traffic_density(self, delta: int = 10) -> dict:
        """Increase target traffic density and spawn additional vehicles immediately."""
        if self.status == SimulationStatus.IDLE:
            self.start()
        elif self.status == SimulationStatus.PAUSED:
            self.resume()
        self.target_vehicle_count = min(64, self.target_vehicle_count + max(1, delta))
        templates = [
            (["J1_W", "J1", "J5", "J2", "J2_E"], ["E_J1_W_J1", "E_J1_J5", "E_J5_J2", "E_J2_J2_E"]),
            (["J2_E", "J2", "J5", "J1", "J1_W"], ["E_J2_E_J2", "E_J2_J5", "E_J5_J1", "E_J1_J1_W"]),
            (["J1_N", "J1", "J5", "J4", "J4_S"], ["E_J1_N_J1", "E_J1_J5", "E_J5_J4", "E_J4_J4_S"]),
            (["J4_S", "J4", "J5", "J3", "J3_W"], ["E_J4_S_J4", "E_J4_J5", "E_J5_J3", "E_J3_J3_W"]),
            (["J3_W", "J3", "J5", "J2", "J2_N"], ["E_J3_W_J3", "E_J3_J5", "E_J5_J2", "E_J2_J2_N"]),
            (["J2_N", "J2", "J5", "J1", "J1_N"], ["E_J2_N_J2", "E_J2_J5", "E_J5_J1", "E_J1_J1_N"]),
            (["J3_S", "J3", "J5", "J4", "J4_E"], ["E_J3_S_J3", "E_J3_J5", "E_J5_J4", "E_J4_J4_E"]),
            (["J4_E", "J4", "J5", "J3", "J3_S"], ["E_J4_E_J4", "E_J4_J5", "E_J5_J3", "E_J3_J3_S"]),
        ]
        added = 0
        for i in range(max(1, delta)):
            if len(self.vehicles.vehicles) >= 64:
                break
            tmpl = templates[i % len(templates)]
            if all(eid in self.graph.edges for eid in tmpl[1]):
                vtype = random.choice([
                    VehicleType.CAR, VehicleType.CAR,
                    VehicleType.MOTORCYCLE, VehicleType.BUS, VehicleType.TRUCK,
                ])
                sub_lane = 1 if i % 2 == 0 else 2
                offset = 6.2 if sub_lane == 1 else 11.2
                edge_idx = random.randint(0, len(tmpl[1]) - 1)
                prog = random.uniform(0.08, 0.78)
                self.vehicles.spawn_vehicle(
                    vtype, tmpl[0], tmpl[1],
                    start_edge_idx=edge_idx,
                    start_edge_progress=prog,
                    lane_offset=offset,
                    sub_lane=sub_lane,
                )
                added += 1
        self.analytics.update(self.vehicles, self.signals, self.sim_time)
        self._log("traffic_increased", "", "", f"Traffic density increased (+{added} vehicles).")
        return {
            "success": True,
            "added": added,
            "total_vehicles": len(self.vehicles.vehicles),
            "target_vehicle_count": self.target_vehicle_count,
        }

    def simulate_bottleneck(self, intersection_id: str = "J5") -> dict:
        """Spawn a dense 2-lane queue wave to showcase camera sensing & signal adequacy."""
        if self.status == SimulationStatus.IDLE:
            self.start()
        elif self.status == SimulationStatus.PAUSED:
            self.resume()
        spawned = self.vehicles.spawn_bottleneck_wave(intersection_id)
        queue_lens = self.vehicles.queue_lengths()
        approach_metrics = self.analytics.compute_approach_metrics(self.vehicles)
        self.signals.step(0.0, queue_lens, approach_metrics)
        self.analytics.update(self.vehicles, self.signals, self.sim_time)
        self._log(
            "bottleneck_simulated",
            "",
            "",
            f"Simulated 2-lane bottleneck at {intersection_id} (+{spawned} vehicles).",
        )
        return {
            "success": True,
            "spawned": spawned,
            "intersection_id": intersection_id,
            "control_mode": self.control_mode,
        }

    # ── Ambulance API ─────────────────────────────────────────────────────────

    def place_ambulance(self, x: float, y: float) -> dict:
        """Place ambulance at nearest valid road location."""
        if self.emergency.active_emergency:
            return {"success": False, "message": "Emergency in progress."}

        # Find closest edge
        edge_id, t = self.graph.closest_edge_to_point(x, y)
        if edge_id is None:
            return {"success": False, "message": "No road nearby."}

        edge = self.graph.edges[edge_id]
        pt   = self.graph.point_on_edge(edge_id, t)

        # Remove old ambulance if any
        if self.ambulance_id and self.ambulance_id in self.vehicles.vehicles:
            self.vehicles.remove_vehicle(self.ambulance_id)

        # Create ambulance as stationary on this edge (no route yet)
        amb_id = "AMB-001"
        from app.simulation.vehicle_manager import Vehicle, VehicleType, VehicleState, VEHICLE_BASE_SPEEDS
        v = Vehicle(
            id=amb_id,
            vtype=VehicleType.AMBULANCE,
            route_nodes=[edge.from_node, edge.to_node],
            route_edges=[edge_id],
            current_edge_idx=0,
            edge_progress=t,
            max_speed=VEHICLE_BASE_SPEEDS[VehicleType.AMBULANCE],
            lane_offset=0.0,
            is_ambulance=True,
            emergency_lights=False,
        )
        v.x = pt.x
        v.y = pt.y
        v.angle = edge.direction
        v.state = VehicleState.STOPPED
        v.speed = 0.0
        self.vehicles.vehicles[amb_id] = v

        self.ambulance_id = amb_id
        self.ambulance_edge_id = edge_id
        self.ambulance_edge_progress = t
        self.ambulance_placed = True

        self._log("ambulance_placed", "", amb_id,
                  f"Ambulance placed at ({x:.0f},{y:.0f}) on edge {edge_id}.")
        return {
            "success": True,
            "ambulance_id": amb_id,
            "x": pt.x,
            "y": pt.y,
            "edge_id": edge_id,
            "edge_progress": t,
            "message": "Ambulance placed. Press SOS to activate emergency.",
        }

    def trigger_sos(self) -> dict:
        """Trigger SOS for the placed ambulance."""
        if not self.ambulance_placed or self.ambulance_id is None:
            return {"success": False, "message": "No ambulance placed."}
        if self.emergency.active_emergency:
            existing = self.emergency.active_record()
            if existing and existing.ambulance_id == self.ambulance_id:
                return {
                    "success": True,
                    "record": existing.to_dict(),
                    "message": "Emergency already active for this ambulance.",
                }
            return {"success": False, "message": "Another emergency already active."}
        if self.status != SimulationStatus.RUNNING:
            self.start()

        # Get ambulance current position
        amb = self._get_ambulance()
        if amb is None:
            return {"success": False, "message": "Ambulance not found."}

        # Get congestion estimates
        congestion = self.analytics.edge_congestion()

        # Determine current edge
        edge_id = self.ambulance_edge_id
        progress = self.ambulance_edge_progress
        if edge_id is None:
            if amb.current_edge_idx < len(amb.route_edges):
                edge_id  = amb.route_edges[amb.current_edge_idx]
                progress = amb.edge_progress
            else:
                return {"success": False, "message": "Cannot determine ambulance position."}

        record = self.emergency.trigger_sos(
            self.ambulance_id, edge_id, progress, congestion)

        if not record.route or not record.route.success:
            return {"success": False, "message": record.completion_message or "Routing failed."}

        # Reassign ambulance to the full emergency route
        route = record.route
        amb.route_nodes    = route.path_nodes
        amb.route_edges    = route.path_edges
        amb.current_edge_idx = 0
        amb.edge_progress  = progress if route.path_edges and route.path_edges[0] == edge_id else 0.0
        amb.emergency_lights = True
        amb.speed          = 0.0

        self._log("sos_processed", record.id, self.ambulance_id,
                  f"SOS processed. Hospital: {route.hospital_name}. "
                  f"ETA: {route.estimated_time:.0f}s.")

        return {
            "success": True,
            "record": record.to_dict(),
            "message": f"Emergency active. Routing to {route.hospital_name}.",
        }

    def cancel_emergency(self) -> dict:
        ok = self.emergency.cancel_emergency()
        if ok and self.ambulance_id:
            amb = self._get_ambulance()
            if amb:
                amb.emergency_lights = False
                amb.speed = 0.0
        return {"success": ok}

    def _get_ambulance(self):
        if self.ambulance_id:
            return self.vehicles.vehicles.get(self.ambulance_id)
        return None

    # ── State snapshot ────────────────────────────────────────────────────────

    def get_state(self) -> dict:
        amb = self._get_ambulance()
        emergency = self.emergency.to_dict()
        return {
            "status": self.status,
            "sim_time": round(self.sim_time, 2),
            "tick": self.tick_count,
            "control_mode": self.control_mode,
            "speed_multiplier": self.speed_multiplier,
            "target_vehicle_count": self.target_vehicle_count,
            "vehicles": self.vehicles.get_all(),
            "signals": self.signals.to_dict(),
            "emergency": emergency,
            "ambulance": amb.to_dict() if amb else None,
            "ambulance_placed": self.ambulance_placed,
            "analytics": self.analytics.summary(),
            "camera_telemetry": self.vehicles.camera_telemetry_summary(),
            "hospitals": {
                nid: {"id": nid, "label": n.label, "available": n.available}
                for nid, n in self.graph.nodes.items()
                if n.kind == "hospital"
            },
            "graph": None,    # sent once on connect
        }

    def get_full_state(self) -> dict:
        """Full state including graph topology — sent once on WebSocket connect."""
        state = self.get_state()
        state["graph"] = self.graph.to_dict()
        return state
