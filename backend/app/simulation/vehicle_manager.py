"""
FinalAI — Vehicle Manager

Manages all vehicles in the simulation including their positions,
routes, speeds, and behavior logic (following, stopping at signals, etc.)
"""
from __future__ import annotations
import math
import random
import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from typing import Dict, List, Optional, Tuple

from app.simulation.road_graph import RoadGraph, Point, Edge


class VehicleType(str, Enum):
    CAR        = "car"
    MOTORCYCLE = "motorcycle"
    BUS        = "bus"
    TRUCK      = "truck"
    AMBULANCE  = "ambulance"


VEHICLE_SIZES = {
    VehicleType.CAR:        (24, 12),
    VehicleType.MOTORCYCLE: (16, 8),
    VehicleType.BUS:        (40, 14),
    VehicleType.TRUCK:      (36, 13),
    VehicleType.AMBULANCE:  (28, 13),
}

VEHICLE_BASE_SPEEDS = {   # px per second (tuned for clear live observation)
    VehicleType.CAR:        36.0,
    VehicleType.MOTORCYCLE: 44.0,
    VehicleType.BUS:        28.0,
    VehicleType.TRUCK:      30.0,
    VehicleType.AMBULANCE:  70.0,
}

VEHICLE_COLORS = {
    VehicleType.CAR:        "#4A90D9",
    VehicleType.MOTORCYCLE: "#F5A623",
    VehicleType.BUS:        "#7ED321",
    VehicleType.TRUCK:      "#9B59B6",
    VehicleType.AMBULANCE:  "#FFFFFF",
}


class VehicleState(str, Enum):
    MOVING   = "moving"
    STOPPING = "stopping"
    STOPPED  = "stopped"
    TURNING  = "turning"
    ARRIVED  = "arrived"


@dataclass
class Vehicle:
    id: str
    vtype: VehicleType
    route_nodes: List[str]        # ordered node IDs
    route_edges: List[str]        # ordered edge IDs
    current_edge_idx: int = 0     # index into route_edges
    edge_progress: float = 0.0    # 0→1 along current edge
    speed: float = 0.0            # current px/s
    max_speed: float = 90.0       # px/s (set from VEHICLE_BASE_SPEEDS)
    state: VehicleState = VehicleState.MOVING
    # Position (derived from edge + progress)
    x: float = 0.0
    y: float = 0.0
    angle: float = 0.0            # radians
    lane_offset: float = 0.0      # perpendicular offset from road centre
    sub_lane: int = 1             # 1 (straight) or 2 (shared straight+right)
    emergency_lights: bool = False
    is_ambulance: bool = False
    completed: bool = False
    created_at: float = field(default_factory=time.time)
    # AI camera detection & wait telemetry
    is_detected: bool = False
    detected_node_id: Optional[str] = None
    confidence: float = 0.0
    wait_time: float = 0.0

    # ── Queries ────────────────────────────────────────────────────────────────

    @property
    def width(self) -> float:
        return VEHICLE_SIZES[self.vtype][0]

    @property
    def height(self) -> float:
        return VEHICLE_SIZES[self.vtype][1]

    @property
    def color(self) -> str:
        return VEHICLE_COLORS[self.vtype]

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "type": self.vtype.value,
            "x": round(self.x, 2),
            "y": round(self.y, 2),
            "angle": round(self.angle, 4),
            "speed": round(self.speed, 1),
            "state": self.state.value,
            "lane_offset": round(self.lane_offset, 1),
            "sub_lane": self.sub_lane,
            "emergency_lights": self.emergency_lights,
            "is_ambulance": self.is_ambulance,
            "color": self.color,
            "width": self.width,
            "height": self.height,
            "edge_progress": round(self.edge_progress, 3),
            "current_edge": (
                self.route_edges[self.current_edge_idx]
                if self.current_edge_idx < len(self.route_edges) else None
            ),
            "is_detected": self.is_detected,
            "detected_node_id": self.detected_node_id,
            "confidence": round(self.confidence, 2),
            "wait_time": round(self.wait_time, 1),
        }


STOP_DISTANCE    = 48.0   # px from intersection to stop
FOLLOW_GAP       = 34.0   # px gap between vehicles
ACCEL            = 32.0   # px/s²
DECEL            = 60.0   # px/s²
APPROACH_DIST    = 88.0   # px to start slowing for signals
TURN_ZONE        = 26.0   # px used to smooth lane changes through an intersection


class VehicleManager:
    """Manages all vehicle objects and advances them each simulation tick."""

    def __init__(self, graph: RoadGraph):
        self.graph = graph
        self.vehicles: Dict[str, Vehicle] = {}
        self._spawned_count = 0
        self.total_throughput = 0
        self._camera_zones: Dict[str, dict] = {
            cam["edge_id"]: cam for cam in self.graph.cameras_dict()
        }
        self.sensed_counts: Dict[str, Dict[str, Dict[str, int]]] = {}
        self.recent_detections: Dict[str, List[dict]] = {}
        self.camera_pulse: Dict[str, float] = {}
        self._init_camera_telemetry()

    def _init_camera_telemetry(self):
        self.sensed_counts.clear()
        self.recent_detections.clear()
        self.camera_pulse.clear()
        for iid in ["J1", "J2", "J3", "J4", "J5"]:
            self.sensed_counts[iid] = {}
            self.recent_detections[iid] = []
        for cam in self._camera_zones.values():
            iid = cam["intersection_id"]
            frm = cam["approach_from"]
            self.sensed_counts[iid][frm] = {"total": 0, "lane1": 0, "lane2": 0}
            self.camera_pulse[cam["id"]] = 0.0

    # ── Spawn ──────────────────────────────────────────────────────────────────

    def spawn_vehicle(
        self,
        vtype: VehicleType,
        route_nodes: List[str],
        route_edges: List[str],
        start_edge_idx: int = 0,
        start_edge_progress: float = 0.0,
        lane_offset: float = 0.0,
        vehicle_id: Optional[str] = None,
        sub_lane: Optional[int] = None,
    ) -> Vehicle:
        vid = vehicle_id or f"{vtype.value[:3].upper()}-{uuid.uuid4().hex[:6].upper()}"
        resolved_sub_lane = sub_lane if sub_lane in (1, 2) else (2 if lane_offset >= 10.0 else 1)
        v = Vehicle(
            id=vid,
            vtype=vtype,
            route_nodes=route_nodes,
            route_edges=route_edges,
            current_edge_idx=start_edge_idx,
            edge_progress=start_edge_progress,
            max_speed=VEHICLE_BASE_SPEEDS[vtype] * random.uniform(0.85, 1.15),
            lane_offset=lane_offset,
            sub_lane=resolved_sub_lane,
            is_ambulance=(vtype == VehicleType.AMBULANCE),
        )
        v.speed = v.max_speed * 0.5
        self._update_vehicle_position(v)
        self.vehicles[vid] = v
        return v

    def spawn_ambulance(
        self,
        route_nodes: List[str],
        route_edges: List[str],
        edge_id: str,
        edge_progress: float,
        vehicle_id: str = "AMB-001",
    ) -> Vehicle:
        # Find edge in route
        edge_idx = 0
        for i, eid in enumerate(route_edges):
            if eid == edge_id:
                edge_idx = i
                break
        v = self.spawn_vehicle(
            VehicleType.AMBULANCE,
            route_nodes, route_edges,
            start_edge_idx=edge_idx,
            start_edge_progress=edge_progress,
            lane_offset=0.0,
            vehicle_id=vehicle_id,
        )
        v.emergency_lights = True
        v.max_speed = VEHICLE_BASE_SPEEDS[VehicleType.AMBULANCE]
        return v

    def remove_vehicle(self, vid: str):
        self.vehicles.pop(vid, None)

    # ── Step ──────────────────────────────────────────────────────────────────

    def step(self, dt: float, signal_network, emergency_vehicles: Optional[set] = None):
        """Advance all vehicles by dt seconds."""
        for cid in list(self.camera_pulse.keys()):
            if self.camera_pulse[cid] > 0.0:
                self.camera_pulse[cid] = max(0.0, self.camera_pulse[cid] - dt)

        for vid, vehicle in list(self.vehicles.items()):
            # A manually placed ambulance is a parked emergency unit until SOS
            # activates its lights. Do not let its temporary placement edge act
            # like a normal route and carry it away before the user triggers SOS.
            if vehicle.is_ambulance and not vehicle.emergency_lights:
                vehicle.speed = 0.0
                vehicle.state = VehicleState.STOPPED
                self._update_camera_detection(vehicle)
                continue
            if vehicle.state == VehicleState.ARRIVED:
                vehicle.is_detected = False
                vehicle.detected_node_id = None
                continue
            self._advance_vehicle(vehicle, dt, signal_network, emergency_vehicles or set())

    def _advance_vehicle(self, v: Vehicle, dt: float, signal_network, emv_ids: set):
        if v.current_edge_idx >= len(v.route_edges):
            v.state = VehicleState.ARRIVED
            v.speed = 0.0
            return

        edge_id = v.route_edges[v.current_edge_idx]
        edge    = self.graph.edges.get(edge_id)
        if edge is None:
            v.state = VehicleState.ARRIVED
            return

        # Check signal at destination intersection
        must_stop = self._should_stop_at_signal(v, edge, signal_network)

        # Emergency-priority vehicles must not be held behind ordinary traffic.
        # The corridor is a simulation of a cleared path, so the ambulance ignores
        # car-following constraints while its emergency lights are active.
        leader_dist = (
            float("inf") if v.is_ambulance and v.emergency_lights
            else self._distance_to_vehicle_ahead(v, edge_id)
        )

        # Determine target speed
        remaining = (1.0 - v.edge_progress) * edge.length

        target_speed = v.max_speed
        if must_stop:
            if remaining < APPROACH_DIST:
                target_speed = max(0, v.max_speed * ((remaining - STOP_DISTANCE) / (APPROACH_DIST - STOP_DISTANCE)))
            if remaining <= STOP_DISTANCE:
                target_speed = 0.0
                v.speed = 0.0
        if leader_dist < FOLLOW_GAP + 10:
            target_speed = min(target_speed, max(0, v.speed * (leader_dist / (FOLLOW_GAP + 10))))

        # Accelerate / decelerate
        if v.speed < target_speed:
            v.speed = min(target_speed, v.speed + ACCEL * dt)
        else:
            v.speed = max(target_speed, v.speed - DECEL * dt)

        # Update state & wait time telemetry
        if v.speed < 2.0:
            v.state = VehicleState.STOPPED
            v.wait_time += dt
        elif v.speed < v.max_speed * 0.5:
            v.state = VehicleState.STOPPING
            v.wait_time += dt * 0.5
        else:
            v.state = VehicleState.MOVING

        # Move along edge
        if v.speed > 0:
            dist_moved = v.speed * dt
            progress_delta = dist_moved / edge.length
            new_prog = v.edge_progress + progress_delta

            # If signal is red, do not advance past stop distance
            if must_stop:
                max_prog = max(0.0, 1.0 - (STOP_DISTANCE / edge.length))
                if new_prog >= max_prog:
                    new_prog = max_prog
                    v.speed = 0.0
                    v.state = VehicleState.STOPPED

            v.edge_progress = new_prog

            if v.edge_progress >= 1.0:
                # Advance to next edge
                if not v.is_ambulance:
                    self.total_throughput += 1
                v.current_edge_idx += 1
                v.edge_progress = 0.0
                v.wait_time = 0.0
                v.is_detected = False
                v.detected_node_id = None
                v.confidence = 0.0
                if v.current_edge_idx >= len(v.route_edges):
                    v.state = VehicleState.ARRIVED
                    v.speed = 0.0

        self._update_camera_detection(v)
        self._update_vehicle_position(v)

    def _update_camera_detection(self, v: Vehicle):
        """Update AI camera FOV detection status and telemetry for a vehicle."""
        if v.current_edge_idx >= len(v.route_edges):
            v.is_detected = False
            v.detected_node_id = None
            v.confidence = 0.0
            return
        edge_id = v.route_edges[v.current_edge_idx]
        cam = self._camera_zones.get(edge_id)
        if cam and cam["fov_start_progress"] <= v.edge_progress <= cam["fov_end_progress"]:
            iid = cam["intersection_id"]
            frm = cam["approach_from"]
            if not v.is_detected or v.detected_node_id != iid:
                v.is_detected = True
                v.detected_node_id = iid
                # Stable high-precision detection confidence (0.94 - 0.99)
                v.confidence = round(0.94 + (sum(ord(c) for c in v.id) % 6) * 0.01, 2)
                if iid in self.sensed_counts and frm in self.sensed_counts[iid]:
                    self.sensed_counts[iid][frm]["total"] += 1
                    lane_key = f"lane{v.sub_lane}"
                    self.sensed_counts[iid][frm][lane_key] = (
                        self.sensed_counts[iid][frm].get(lane_key, 0) + 1
                    )
                self.camera_pulse[cam["id"]] = 0.75
                stream = self.recent_detections.setdefault(iid, [])
                stream.insert(0, {
                    "vehicle_id": v.id,
                    "type": v.vtype.value,
                    "confidence": v.confidence,
                    "lane": v.sub_lane,
                    "approach": frm,
                    "edge_id": edge_id,
                    "ts": round(time.time(), 2),
                })
                if len(stream) > 25:
                    stream.pop()
        else:
            v.is_detected = False
            v.detected_node_id = None
            v.confidence = 0.0

    def _should_stop_at_signal(self, v: Vehicle, edge: Edge, signal_network) -> bool:
        """Return True if vehicle should stop/slow due to red/yellow signal ahead."""
        if v.is_ambulance and v.emergency_lights:
            return False  # Ambulance ignores signals during emergency
        dest = edge.to_node
        if dest not in ["J1", "J2", "J3", "J4", "J5"]:
            return False  # No signal at non-intersection
        state = signal_network.get_state(dest, edge.from_node)
        from app.simulation.signal_controller import SignalState
        return state in (SignalState.RED, SignalState.YELLOW)

    def _distance_to_vehicle_ahead(self, v: Vehicle, edge_id: str) -> float:
        """Approximate distance to the next vehicle on the same sub-lane and edge."""
        min_gap = float("inf")
        for other in self.vehicles.values():
            if other.id == v.id:
                continue
            if (other.current_edge_idx < len(other.route_edges) and
                    other.route_edges[other.current_edge_idx] == edge_id and
                    other.edge_progress > v.edge_progress):
                # Vehicles in separate sub-lanes can queue side-by-side
                if abs(other.lane_offset - v.lane_offset) > 3.5 and v.lane_offset != 0.0 and other.lane_offset != 0.0:
                    continue
                edge = self.graph.edges.get(edge_id)
                if edge:
                    gap = (other.edge_progress - v.edge_progress) * edge.length
                    min_gap = min(min_gap, gap)
        return min_gap

    def _offset_point(self, edge: Edge, progress: float, lane_offset: float) -> Tuple[float, float]:
        """Return a point on an edge's lane centreline."""
        start = self.graph.nodes[edge.from_node].pos
        end = self.graph.nodes[edge.to_node].pos
        t = max(0.0, min(1.0, progress))
        return (
            start.x + (end.x - start.x) * t + math.sin(edge.direction) * lane_offset,
            start.y + (end.y - start.y) * t - math.cos(edge.direction) * lane_offset,
        )

    def _turn_geometry(self, incoming: Edge, outgoing: Edge, lane_offset: float):
        """Build a cubic connector between lane centres for a turn at a node.

        Without a connector, each directed edge independently applies its lane
        offset. At a junction that makes a vehicle jump from one side of the
        lane to the other. A short Bezier connector keeps it on the same lane
        through roundabouts/intersections and makes the heading rotate smoothly.
        """
        if incoming.to_node != outgoing.from_node:
            return None
        turn = (outgoing.direction - incoming.direction + math.pi) % (2 * math.pi) - math.pi
        # Leave straight-through traffic on the road centreline. Very sharp
        # reversals are not represented as turns in this simplified network.
        if abs(turn) < math.radians(18) or abs(turn) > math.radians(155):
            return None

        trim = min(TURN_ZONE, incoming.length * 0.18, outgoing.length * 0.18)
        p0 = self._offset_point(incoming, 1.0 - trim / incoming.length, lane_offset)
        p3 = self._offset_point(outgoing, trim / outgoing.length, lane_offset)
        handle = trim * 0.82
        p1 = (p0[0] + math.cos(incoming.direction) * handle,
              p0[1] + math.sin(incoming.direction) * handle)
        p2 = (p3[0] - math.cos(outgoing.direction) * handle,
              p3[1] - math.sin(outgoing.direction) * handle)
        return trim, p0, p1, p2, p3

    @staticmethod
    def _bezier_point_and_angle(p0, p1, p2, p3, t: float) -> Tuple[float, float, float]:
        """Cubic Bezier position and tangent angle at t in [0, 1]."""
        t = max(0.0, min(1.0, t))
        u = 1.0 - t
        x = (u**3 * p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0])
        y = (u**3 * p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1])
        dx = 3*u*u*(p1[0]-p0[0]) + 6*u*t*(p2[0]-p1[0]) + 3*t*t*(p3[0]-p2[0])
        dy = 3*u*u*(p1[1]-p0[1]) + 6*u*t*(p2[1]-p1[1]) + 3*t*t*(p3[1]-p2[1])
        return x, y, math.atan2(dy, dx)

    def _update_vehicle_position(self, v: Vehicle):
        """Recalculate position, smoothing lane transitions at intersections."""
        idx = v.current_edge_idx
        if idx >= len(v.route_edges):
            return
        edge = self.graph.edges.get(v.route_edges[idx])
        if edge is None:
            return
        t = max(0.0, min(1.0, v.edge_progress))

        # The last part of an incoming edge and first part of the next edge
        # share one turn curve. Both edge indices therefore resolve to the
        # same point at progress 1/0, preventing visible lane swaps.
        if idx + 1 < len(v.route_edges):
            next_edge = self.graph.edges.get(v.route_edges[idx + 1])
            if next_edge:
                geometry = self._turn_geometry(edge, next_edge, v.lane_offset)
                if geometry:
                    trim, p0, p1, p2, p3 = geometry
                    zone = trim / edge.length
                    if t >= 1.0 - zone:
                        curve_t = 0.5 * (t - (1.0 - zone)) / zone
                        v.x, v.y, v.angle = self._bezier_point_and_angle(
                            p0, p1, p2, p3, curve_t
                        )
                        return

        if idx > 0 and t <= 0.5:
            prev_edge = self.graph.edges.get(v.route_edges[idx - 1])
            if prev_edge:
                geometry = self._turn_geometry(prev_edge, edge, v.lane_offset)
                if geometry:
                    trim, p0, p1, p2, p3 = geometry
                    zone = trim / edge.length
                    if t <= zone:
                        curve_t = 0.5 + 0.5 * t / zone
                        v.x, v.y, v.angle = self._bezier_point_and_angle(
                            p0, p1, p2, p3, curve_t
                        )
                        return

        v.x, v.y = self._offset_point(edge, t, v.lane_offset)
        v.angle = edge.direction

    # ── Queries ────────────────────────────────────────────────────────────────

    def queue_lengths(self) -> Dict[str, float]:
        """Estimate queue length approaching each intersection."""
        queues: Dict[str, float] = {}
        for v in self.vehicles.values():
            if v.state in (VehicleState.STOPPED, VehicleState.STOPPING):
                if v.current_edge_idx < len(v.route_edges):
                    eid = v.route_edges[v.current_edge_idx]
                    edge = self.graph.edges.get(eid)
                    if edge:
                        key = f"{edge.from_node}→{edge.to_node}"
                        queues[key] = queues.get(key, 0.0) + 1.0
        return queues

    def get_all(self) -> List[dict]:
        return [v.to_dict() for v in self.vehicles.values()]

    def populate_initial_traffic(self, count: int = 25):
        """Populate roads with random vehicles at start."""
        graph = self.graph
        random.seed(42)

        # Build list of drivable edge routes (short looping routes)
        route_templates = [
            (["J1_W", "J1", "J5", "J2", "J2_E"], ["E_J1_W_J1", "E_J1_J5", "E_J5_J2", "E_J2_J2_E"]),
            (["J2_E", "J2", "J5", "J1", "J1_W"], ["E_J2_E_J2", "E_J2_J5", "E_J5_J1", "E_J1_J1_W"]),
            (["J1_N", "J1", "J5", "J3", "J3_S"], ["E_J1_N_J1", "E_J1_J5", "E_J5_J3", "E_J3_J3_S"]),
            (["J3_S", "J3", "J5", "J4", "J4_E"], ["E_J3_S_J3", "E_J3_J5", "E_J5_J4", "E_J4_J4_E"]),
            (["J4_E", "J4", "J5", "J2", "J2_N"], ["E_J4_E_J4", "E_J4_J5", "E_J5_J2", "E_J2_J2_N"]),
            (["J2_N", "J2", "J5", "J4", "J4_S"], ["E_J2_N_J2", "E_J2_J5", "E_J5_J4", "E_J4_J4_S"]),
            (["J3_W", "J3", "J5", "J1", "J1_N"], ["E_J3_W_J3", "E_J3_J5", "E_J5_J1", "E_J1_J1_N"]),
            (["J4_S", "J4", "J5", "J3", "J3_W"], ["E_J4_S_J4", "E_J4_J5", "E_J5_J3", "E_J3_J3_W"]),
        ]

        types = [VehicleType.CAR] * 5 + [VehicleType.MOTORCYCLE] * 2 + \
                [VehicleType.BUS] + [VehicleType.TRUCK]
        # In SVG coordinates (y downwards), a positive offset places each
        # vehicle in the left-hand lane for left-side traffic (as in India).
        # Opposite directions use separately directed edges, so they stay apart.

        for i in range(count):
            t_idx = i % len(route_templates)
            nodes, edges = route_templates[t_idx]
            # Filter to edges that exist
            valid = all(eid in self.graph.edges for eid in edges)
            if not valid:
                continue
            vtype = random.choice(types)
            edge_idx = random.randint(0, len(edges) - 1)
            prog = random.uniform(0.05, 0.90)
            sub_lane = 1 if i % 2 == 0 else 2
            # Left-hand dual-lane offsets aligned to the wider SVG roads
            lane_off = 6.2 if sub_lane == 1 else 11.2
            if vtype == VehicleType.MOTORCYCLE:
                lane_off += random.uniform(-0.8, 0.8)
            self.spawn_vehicle(vtype, nodes, edges,
                               start_edge_idx=edge_idx,
                               start_edge_progress=prog,
                               lane_offset=lane_off,
                               sub_lane=sub_lane)

    def spawn_bottleneck_wave(self, target_intersection: str = "J5") -> int:
        """Spawn a dense dual-lane wave approaching a shared 2-lane signal."""
        wave_routes = {
            "J5": [
                (["J1_W", "J1", "J5", "J2", "J2_E"], ["E_J1_W_J1", "E_J1_J5", "E_J5_J2", "E_J2_J2_E"], 1),
                (["J4_E", "J4", "J5", "J1", "J1_W"], ["E_J4_E_J4", "E_J4_J5", "E_J5_J1", "E_J1_J1_W"], 1),
            ],
            "J1": [
                (["J1_W", "J1", "J5", "J2", "J2_E"], ["E_J1_W_J1", "E_J1_J5", "E_J5_J2", "E_J2_J2_E"], 0),
                (["J1_N", "J1", "J5", "J3", "J3_S"], ["E_J1_N_J1", "E_J1_J5", "E_J5_J3", "E_J3_J3_S"], 0),
            ],
            "J2": [
                (["J2_E", "J2", "J5", "J1", "J1_W"], ["E_J2_E_J2", "E_J2_J5", "E_J5_J1", "E_J1_J1_W"], 0),
                (["J2_N", "J2", "J5", "J4", "J4_S"], ["E_J2_N_J2", "E_J2_J5", "E_J5_J4", "E_J4_J4_S"], 0),
            ],
            "J3": [
                (["J3_W", "J3", "J5", "J1", "J1_N"], ["E_J3_W_J3", "E_J3_J5", "E_J5_J1", "E_J1_J1_N"], 0),
                (["J3_S", "J3", "J5", "J4", "J4_E"], ["E_J3_S_J3", "E_J3_J5", "E_J5_J4", "E_J4_J4_E"], 0),
            ],
            "J4": [
                (["J4_E", "J4", "J5", "J2", "J2_N"], ["E_J4_E_J4", "E_J4_J5", "E_J5_J2", "E_J2_J2_N"], 0),
                (["J4_S", "J4", "J5", "J3", "J3_W"], ["E_J4_S_J4", "E_J4_J5", "E_J5_J3", "E_J3_J3_W"], 0),
            ],
        }
        selected = wave_routes.get(target_intersection, wave_routes["J5"])
        spawned = 0
        types = [VehicleType.CAR, VehicleType.CAR, VehicleType.BUS, VehicleType.TRUCK, VehicleType.MOTORCYCLE]
        for nodes, edges, e_idx in selected:
            if not all(eid in self.graph.edges for eid in edges):
                continue
            for sub_lane in (1, 2):
                lane_off = 6.2 if sub_lane == 1 else 11.2
                for slot in range(4):
                    prog = 0.08 + slot * 0.18
                    vtype = types[(slot + sub_lane) % len(types)]
                    v = self.spawn_vehicle(
                        vtype, nodes, edges,
                        start_edge_idx=e_idx,
                        start_edge_progress=prog,
                        lane_offset=lane_off,
                        sub_lane=sub_lane,
                    )
                    self._update_camera_detection(v)
                    spawned += 1
        return spawned

    def camera_telemetry_summary(self) -> dict:
        """Return per-intersection AI camera sensor counts, live FOV occupancy, and stream."""
        by_node: Dict[str, dict] = {}
        for iid in ["J1", "J2", "J3", "J4", "J5"]:
            approaches: Dict[str, dict] = {}
            live_count = 0
            total_sensed = 0
            for frm, counts in self.sensed_counts.get(iid, {}).items():
                approaches[frm] = {
                    "sensed_total": counts.get("total", 0),
                    "lane1_sensed": counts.get("lane1", 0),
                    "lane2_sensed": counts.get("lane2", 0),
                    "live_in_fov": 0,
                    "lane1_live": 0,
                    "lane2_live": 0,
                    "pulse": round(self.camera_pulse.get(f"CAM_{frm}_{iid}", 0.0), 2),
                }
                total_sensed += counts.get("total", 0)

            for v in self.vehicles.values():
                if v.is_detected and v.detected_node_id == iid and v.current_edge_idx < len(v.route_edges):
                    edge = self.graph.edges.get(v.route_edges[v.current_edge_idx])
                    if edge and edge.from_node in approaches:
                        live_count += 1
                        approaches[edge.from_node]["live_in_fov"] += 1
                        if v.sub_lane == 2:
                            approaches[edge.from_node]["lane2_live"] += 1
                        else:
                            approaches[edge.from_node]["lane1_live"] += 1

            by_node[iid] = {
                "live_in_fov": live_count,
                "total_sensed": total_sensed,
                "approaches": approaches,
                "recent_detections": list(self.recent_detections.get(iid, [])[:12]),
            }
        return by_node
