"""
FinalAI — Emergency & Green Corridor Manager

Handles SOS requests, nearest hospital selection, route coordination,
and coordinated signal pre-emption along the ambulance route.
"""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from typing import Dict, List, Optional, Callable

from app.simulation.road_graph import RoadGraph, Point
from app.routing.dijkstra import (
    RouteResult,
    calculate_route_from_edge,
)
from app.simulation.signal_controller import SignalNetwork


class EmergencyStage(str, Enum):
    RECEIVED = "SOS Received"
    FINDING_HOSPITAL = "Finding Nearest Hospital"
    CALCULATING_ROUTE = "Calculating Route"
    COORDINATING = "Coordinating Signals"
    CORRIDOR_ACTIVE = "Green Corridor Active"
    EN_ROUTE = "Ambulance En Route"
    ARRIVED = "Hospital Reached"
    CANCELLED = "Emergency Cancelled"
    FAILED = "Emergency Failed"


@dataclass
class EmergencyRecord:
    id: str
    ambulance_id: str
    start_time: float

    stage: EmergencyStage = EmergencyStage.RECEIVED
    route: Optional[RouteResult] = None

    hospital_id: str = ""
    hospital_name: str = ""

    eta_seconds: float = 0.0
    elapsed_seconds: float = 0.0

    intersections_cleared: List[str] = field(default_factory=list)
    signal_activations: int = 0
    route_recalculations: int = 0

    end_time: Optional[float] = None
    cancelled: bool = False
    completion_message: str = ""

    # Runtime progress
    current_node_idx: int = 0
    next_intersection: str = ""

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "ambulance_id": self.ambulance_id,
            "start_time": self.start_time,
            "end_time": self.end_time,
            "stage": self.stage.value,
            "hospital_id": self.hospital_id,
            "hospital_name": self.hospital_name,
            "eta_seconds": round(self.eta_seconds, 1),
            "elapsed_seconds": round(self.elapsed_seconds, 1),
            "intersections_cleared": self.intersections_cleared,
            "signal_activations": self.signal_activations,
            "route_recalculations": self.route_recalculations,
            "cancelled": self.cancelled,
            "completion_message": self.completion_message,
            "current_node_idx": self.current_node_idx,
            "next_intersection": self.next_intersection,
            "route": self.route.to_dict() if self.route else None,
        }


class GreenCorridorCoordinator:
    """Coordinates emergency signal priority along the ambulance route."""

    LOOKAHEAD_SECONDS = 3.2
    MIN_LOOKAHEAD_DISTANCE = 220.0
    MAX_LOOKAHEAD_DISTANCE = 360.0

    def __init__(
        self,
        signal_network: SignalNetwork,
        graph: RoadGraph,
    ):
        self.signal_network = signal_network
        self.graph = graph

        self._active_record: Optional[EmergencyRecord] = None
        self._current_emergency_intersection: Optional[str] = None
        self._current_emergency_from_node: Optional[str] = None

    def activate(self, record: EmergencyRecord):
        """Activate emergency coordination for a specific ambulance."""
        self._release_current()

        self._active_record = record
        record.next_intersection = ""
        record.stage = EmergencyStage.CORRIDOR_ACTIVE

    def _release_current(self):
        """Release the junction currently controlled for the ambulance."""
        if self._current_emergency_intersection:
            self.signal_network.release_emergency(
                self._current_emergency_intersection
            )

        self._current_emergency_intersection = None
        self._current_emergency_from_node = None

    def deactivate(self):
        """End emergency signal priority and restore normal control."""
        self._release_current()
        self._active_record = None

    def update(
        self,
        ambulance_x: float,
        ambulance_y: float,
        amb_speed: float,
    ):
        """
        Give priority to the next intersection on the ambulance's route.

        The route progress index identifies the starting node of the
        current edge. Signal priority is therefore calculated using
        intersections ahead of that node, not intersections already passed.
        """
        record = self._active_record

        if record is None or record.route is None:
            return

        nodes = record.route.path_nodes

        if len(nodes) < 2:
            self._release_current()
            record.next_intersection = ""
            return

        ambulance_position = Point(ambulance_x, ambulance_y)

        edge_idx = max(
            0,
            min(record.current_node_idx, len(nodes) - 2),
        )

        # Find the first intersection ahead on the actual route.
        next_intersection = None

        for i in range(edge_idx + 1, len(nodes)):
            node_id = nodes[i]
            graph_node = self.graph.nodes.get(node_id)

            if graph_node and graph_node.kind == "intersection":
                next_intersection = (i, node_id)
                break

        if next_intersection is None:
            self._release_current()
            record.next_intersection = ""
            return

        node_idx, intersection_id = next_intersection

        # The previous route node identifies the incoming direction.
        from_node = nodes[node_idx - 1]

        record.next_intersection = intersection_id

        intersection = self.graph.nodes.get(intersection_id)

        if intersection is None:
            self._release_current()
            return

        distance = ambulance_position.distance_to(intersection.pos)

        lookahead_distance = min(
            self.MAX_LOOKAHEAD_DISTANCE,
            max(
                self.MIN_LOOKAHEAD_DISTANCE,
                max(0.0, amb_speed) * self.LOOKAHEAD_SECONDS,
            ),
        )

        # Do not leave a green override active far behind or ahead
        # of the ambulance.
        if distance > lookahead_distance:
            self._release_current()
            return

        same_movement = (
            self._current_emergency_intersection == intersection_id
            and self._current_emergency_from_node == from_node
        )

        if same_movement:
            return

        # Release the previous junction before activating the next one.
        self._release_current()

        # Activate priority for the ambulance's incoming movement.
        self.signal_network.activate_emergency(
            intersection_id,
            from_node,
            intersection_id,
        )

        self._current_emergency_intersection = intersection_id
        self._current_emergency_from_node = from_node

        record.signal_activations += 1

    def on_ambulance_reached_node(
        self,
        node_id: str,
        record: EmergencyRecord,
    ):
        """Record passed intersections and release their signal priority."""

        if node_id in ["J1", "J2", "J3", "J4", "J5"]:
            if node_id not in record.intersections_cleared:
                record.intersections_cleared.append(node_id)

            if node_id == self._current_emergency_intersection:
                self._release_current()


class EmergencyManager:
    """Top-level emergency workflow manager."""

    def __init__(
        self,
        graph: RoadGraph,
        signal_network: SignalNetwork,
        event_log_callback: Optional[Callable] = None,
    ):
        self.graph = graph
        self.signal_network = signal_network

        self.records: Dict[str, EmergencyRecord] = {}
        self.active_emergency: Optional[str] = None

        self.corridor = GreenCorridorCoordinator(
            signal_network,
            graph,
        )

        self._log = event_log_callback or (
            lambda *args, **kwargs: None
        )

    # ------------------------------------------------------------------
    # SOS trigger
    # ------------------------------------------------------------------

    def trigger_sos(
        self,
        ambulance_id: str,
        edge_id: str,
        edge_progress: float,
        congestion: Optional[Dict] = None,
    ) -> EmergencyRecord:
        """Calculate an ambulance route and start emergency coordination."""

        if self.active_emergency:
            existing = self.records.get(self.active_emergency)

            if existing and existing.ambulance_id == ambulance_id:
                return existing

            if existing:
                raise RuntimeError(
                    "Another emergency is already active. "
                    "Cancel or complete it before starting a new one."
                )

        record_id = f"EMR-{uuid.uuid4().hex[:8].upper()}"

        record = EmergencyRecord(
            id=record_id,
            ambulance_id=ambulance_id,
            start_time=time.time(),
        )

        self.records[record_id] = record
        self.active_emergency = record_id

        self._log(
            "sos_received",
            record_id,
            ambulance_id,
            "SOS received. Starting emergency workflow.",
        )

        record.stage = EmergencyStage.FINDING_HOSPITAL

        self._log(
            "finding_hospital",
            record_id,
            ambulance_id,
            "Finding nearest hospital.",
        )

        record.stage = EmergencyStage.CALCULATING_ROUTE

        route = calculate_route_from_edge(
            self.graph,
            edge_id,
            edge_progress,
            ambulance_id,
            congestion,
        )

        if not route.success:
            record.stage = EmergencyStage.FAILED
            record.end_time = time.time()
            record.completion_message = route.message

            self.active_emergency = None

            self._log(
                "route_failed",
                record_id,
                ambulance_id,
                route.message,
            )

            return record

        record.route = route
        record.hospital_id = route.to_hospital
        record.hospital_name = route.hospital_name
        record.eta_seconds = route.estimated_time

        self._log(
            "route_calculated",
            record_id,
            ambulance_id,
            (
                f"Route to {route.hospital_name}. "
                f"ETA {route.estimated_time:.0f}s."
            ),
        )

        record.stage = EmergencyStage.COORDINATING

        self._log(
            "coordinating_signals",
            record_id,
            ambulance_id,
            "Coordinating traffic signals along route.",
        )

        self.corridor.activate(record)

        self._log(
            "corridor_active",
            record_id,
            ambulance_id,
            f"Green corridor active. Route: {' → '.join(route.path_nodes)}",
        )

        record.stage = EmergencyStage.EN_ROUTE

        return record

    # ------------------------------------------------------------------
    # Simulation updates
    # ------------------------------------------------------------------

    def update(
        self,
        dt: float,
        ambulance_x: float,
        ambulance_y: float,
        ambulance_speed: float,
        ambulance_node_idx: int,
    ):
        """Update emergency timing and signal priority on every tick."""

        if not self.active_emergency:
            return

        record = self.records.get(self.active_emergency)

        if record is None or record.cancelled:
            return

        record.elapsed_seconds += dt

        if record.route:
            record.eta_seconds = max(
                0.0,
                record.route.estimated_time - record.elapsed_seconds,
            )

        record.current_node_idx = ambulance_node_idx

        # Recalculate signal priority as the ambulance moves.
        self.corridor.update(
            ambulance_x,
            ambulance_y,
            ambulance_speed,
        )

        # Complete only after the ambulance reaches the final route node.
        if (
            record.route
            and ambulance_node_idx >= len(record.route.path_nodes) - 1
        ):
            self._complete_emergency(record)

    def on_ambulance_node_reached(self, node_id: str):
        """Notify the coordinator when the ambulance reaches a route node."""

        if not self.active_emergency:
            return

        record = self.records.get(self.active_emergency)

        if record:
            self.corridor.on_ambulance_reached_node(
                node_id,
                record,
            )

    def _complete_emergency(self, record: EmergencyRecord):
        """Complete the emergency and release signal overrides."""

        record.stage = EmergencyStage.ARRIVED
        record.end_time = time.time()

        record.completion_message = (
            f"Ambulance reached {record.hospital_name} in "
            f"{record.elapsed_seconds:.0f}s. "
            f"Intersections cleared: {len(record.intersections_cleared)}. "
            f"Signal activations: {record.signal_activations}."
        )

        self.corridor.deactivate()
        self.active_emergency = None

        self._log(
            "hospital_reached",
            record.id,
            record.ambulance_id,
            record.completion_message,
        )

    # ------------------------------------------------------------------
    # Cancellation
    # ------------------------------------------------------------------

    def cancel_emergency(
        self,
        record_id: Optional[str] = None,
    ) -> bool:
        """Cancel an emergency and restore normal signal control."""

        rid = record_id or self.active_emergency

        if rid not in self.records:
            return False

        record = self.records[rid]

        record.cancelled = True
        record.stage = EmergencyStage.CANCELLED
        record.end_time = time.time()

        if not record.completion_message:
            record.completion_message = (
                "Emergency cancelled by operator."
            )

        if self.active_emergency == rid:
            self.corridor.deactivate()
            self.active_emergency = None

        self._log(
            "emergency_cancelled",
            rid,
            record.ambulance_id,
            "Emergency cancelled by operator.",
        )

        return True

    # ------------------------------------------------------------------
    # Queries
    # ------------------------------------------------------------------

    def active_record(self) -> Optional[EmergencyRecord]:
        if self.active_emergency:
            return self.records.get(self.active_emergency)

        return None

    def all_records(self) -> List[dict]:
        return [
            record.to_dict()
            for record in self.records.values()
        ]

    def to_dict(self) -> dict:
        active_record = self.active_record()

        return {
            "active": (
                active_record.to_dict()
                if active_record
                else None
            ),
            "total_emergencies": len(self.records),
        }