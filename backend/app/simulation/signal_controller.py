"""
FinalAI — Traffic Signal Controller

Implements adaptive signal control per intersection.
Supports emergency priority pre-emption for green corridor.
"""
from __future__ import annotations
import asyncio
import math
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Dict, List, Optional, Set, Tuple


class SignalState(str, Enum):
    RED    = "red"
    YELLOW = "yellow"
    GREEN  = "green"


@dataclass
class Phase:
    """A signal phase: which movements get green simultaneously."""
    id: str
    movements: List[str]    # list of "from_node→to_node" movement IDs
    min_green: float = 15.0
    max_green: float = 60.0
    yellow_time: float = 3.0
    all_red_time: float = 1.0


@dataclass
class SignalHead:
    """One signal head controlling one approach."""
    approach_from: str     # node from which traffic approaches
    approach_to: str       # intersection node
    state: SignalState = SignalState.RED
    time_in_state: float = 0.0


@dataclass
class IntersectionController:
    """
    Manages all signal heads at one intersection.
    Uses two-phase scheme: perpendicular movements alternate.
    """
    intersection_id: str
    signal_heads: Dict[str, SignalHead] = field(default_factory=dict)
    phases: List[Phase] = field(default_factory=list)
    current_phase_idx: int = 0
    phase_timer: float = 0.0
    phase_state: str = "green"   # green | yellow | all_red
    emergency_override: bool = False
    emergency_movement: Optional[str] = None   # "from→to" locked green
    queue_lengths: Dict[str, float] = field(default_factory=dict)
    control_mode: str = "adaptive"             # "adaptive" | "fixed"
    approach_stats: Dict[str, dict] = field(default_factory=dict)
    signal_inadequate: bool = False
    adequacy_score: float = 1.0
    inadequacy_reason: str = ""
    inadequate_approaches: List[str] = field(default_factory=list)
    allocated_green: float = 15.0
    adaptive_reason: str = "Camera monitoring (base 12s)"
    _elapsed: float = 0.0

    # ── Step ──────────────────────────────────────────────────────────────────

    def step(self, dt: float):
        self._elapsed += dt
        self.phase_timer += dt

        if self.emergency_override:
            self._step_emergency(dt)
        else:
            self._step_adaptive(dt)

        for head in self.signal_heads.values():
            head.time_in_state += dt

    def _step_adaptive(self, dt: float):
        if not self.phases:
            return
        phase = self.phases[self.current_phase_idx]

        if self.phase_state == "green":
            if self.control_mode == "fixed":
                # Legacy Fixed Mode: static short split regardless of shared 2-lane buildup
                effective_green = 10.0
                self.adaptive_reason = "Fixed 10s split (cameras ignored)"
            else:
                # Hybrid AI Adaptive Mode: extend green dynamically using sensed queue + approach counts
                demand = self._phase_demand(phase)
                effective_green = min(
                    phase.max_green,
                    max(phase.min_green, phase.min_green + demand * 28.0),
                )
                sensed_on_phase = sum(
                    self.approach_stats.get(mov.split("→")[0], {}).get("approaching", 0)
                    for mov in phase.movements
                )
                # Early phase cut if current approaches are empty and opposing phase has a queue
                other_idx = (self.current_phase_idx + 1) % len(self.phases)
                other_demand = self._phase_demand(self.phases[other_idx]) if len(self.phases) > 1 else 0.0
                if self.phase_timer >= 6.0 and demand == 0.0 and other_demand > 0.15:
                    effective_green = self.phase_timer
                    self.adaptive_reason = "Early switch (0 waiting → serving cross queue)"
                elif effective_green > phase.min_green + 2.0:
                    self.adaptive_reason = (
                        f"AI extended to {int(round(effective_green))}s ({sensed_on_phase} sensed)"
                    )
                else:
                    self.adaptive_reason = f"Base {int(phase.min_green)}s (camera monitoring)"

            self.allocated_green = effective_green
            if self.phase_timer >= effective_green:
                self._transition_to_yellow()

        elif self.phase_state == "yellow":
            if self.phase_timer >= phase.yellow_time:
                self._transition_to_all_red()

        elif self.phase_state == "all_red":
            if self.phase_timer >= phase.all_red_time:
                self._advance_phase()

    def _step_emergency(self, dt: float):
        """Hold emergency movement green, everything else red."""
        self.adaptive_reason = f"Emergency Green Corridor ({self.emergency_movement})"
        for head in self.signal_heads.values():
            mov = f"{head.approach_from}→{head.approach_to}"
            if mov == self.emergency_movement:
                head.state = SignalState.GREEN
            else:
                head.state = SignalState.RED

    def _transition_to_yellow(self):
        phase = self.phases[self.current_phase_idx]
        for head in self.signal_heads.values():
            mov = f"{head.approach_from}→{head.approach_to}"
            if mov in phase.movements and head.state == SignalState.GREEN:
                head.state = SignalState.YELLOW
        self.phase_state = "yellow"
        self.phase_timer = 0.0

    def _transition_to_all_red(self):
        for head in self.signal_heads.values():
            head.state = SignalState.RED
        self.phase_state = "all_red"
        self.phase_timer = 0.0

    def _advance_phase(self):
        self.current_phase_idx = (self.current_phase_idx + 1) % len(self.phases)
        self._activate_phase(self.current_phase_idx)

    def _activate_phase(self, idx: int):
        phase = self.phases[idx]
        for head in self.signal_heads.values():
            mov = f"{head.approach_from}→{head.approach_to}"
            head.state = SignalState.GREEN if mov in phase.movements else SignalState.RED
            head.time_in_state = 0.0
        self.phase_state = "green"
        self.phase_timer = 0.0

    def _phase_demand(self, phase: Phase) -> float:
        total = 0.0
        for mov in phase.movements:
            frm = mov.split("→")[0]
            ql = self.queue_lengths.get(frm, 0.0)
            sensed = self.approach_stats.get(frm, {}).get("approaching", 0)
            total += max(ql, sensed * 0.85)
        return min(total / 8.0, 1.0)

    def evaluate_adequacy(self):
        """Detect shared 2-lane signal inadequacy when demand exceeds phase clearance."""
        if self.emergency_override:
            self.signal_inadequate = False
            self.adequacy_score = 1.0
            self.inadequacy_reason = ""
            self.inadequate_approaches = []
            return

        active_phase = self.phases[self.current_phase_idx] if self.phases else None
        if self.control_mode == "fixed":
            base_green = 10.0
        elif active_phase:
            base_green = max(active_phase.min_green, self.allocated_green)
        else:
            base_green = 15.0

        # Shared 2-lane saturation flow drops due to turning blockage (~0.55 veh/s)
        max_clearable = max(4, int(base_green * 0.55))

        worst_load = 0.0
        worst_frm = ""
        inadequate_list: List[str] = []

        for head_key, head in self.signal_heads.items():
            frm = head.approach_from
            stats = self.approach_stats.get(frm, {})
            queued = float(self.queue_lengths.get(frm, 0.0))
            approaching = float(stats.get("approaching", 0))
            avg_wait = float(stats.get("avg_wait", 0.0))
            load = max(queued, approaching)

            is_inadequate = (
                (load >= 5 and load > max_clearable)
                or (self.control_mode == "fixed" and queued >= 4 and avg_wait >= 8.0)
            )
            if is_inadequate:
                inadequate_list.append(frm)
                severity = "CRITICAL / INADEQUATE"
                if load > worst_load:
                    worst_load = load
                    worst_frm = frm
            elif load >= 3 or avg_wait >= 6.0:
                severity = "MODERATE"
            else:
                severity = "NORMAL"

            if frm in self.approach_stats:
                self.approach_stats[frm]["severity"] = severity
                self.approach_stats[frm]["max_clearable"] = max_clearable

        self.inadequate_approaches = inadequate_list
        if inadequate_list:
            self.signal_inadequate = True
            self.adequacy_score = round(
                max(0.15, min(0.85, max_clearable / max(1.0, worst_load))), 2
            )
            self.inadequacy_reason = (
                f"Inadequate Phase: {int(worst_load)} vehicles queued across 2 shared lanes "
                f"({worst_frm}→{self.intersection_id}); {int(base_green)}s green clears max {max_clearable}"
            )
        else:
            self.signal_inadequate = False
            self.adequacy_score = 1.0
            self.inadequacy_reason = ""

    # ── Emergency priority ────────────────────────────────────────────────────

    def activate_emergency(self, from_node: str, to_node: str):
        """Pre-empt signals: give green to the ambulance approach."""
        self.emergency_override = True
        self.emergency_movement = f"{from_node}→{to_node}"
        self._step_emergency(0)

    def release_emergency(self):
        """Restore normal adaptive control."""
        self.emergency_override = False
        self.emergency_movement = None
        # Resume from current phase
        if self.phases:
            self._activate_phase(self.current_phase_idx)

    # ── Queries ───────────────────────────────────────────────────────────────

    def state_for_approach(self, from_node: str) -> SignalState:
        key = f"{from_node}→{self.intersection_id}"
        head = self.signal_heads.get(key)
        return head.state if head else SignalState.GREEN

    def all_states(self) -> Dict[str, str]:
        return {k: v.state.value for k, v in self.signal_heads.items()}

    def to_dict(self) -> dict:
        remaining = 0.0
        if self.phases:
            p = self.phases[self.current_phase_idx]
            target = (
                self.allocated_green if self.phase_state == "green"
                else p.yellow_time if self.phase_state == "yellow"
                else p.all_red_time
            )
            remaining = max(0.0, target - self.phase_timer)

        return {
            "intersection_id": self.intersection_id,
            "current_phase": self.current_phase_idx,
            "phase_state": self.phase_state,
            "phase_timer": round(self.phase_timer, 1),
            "phase_remaining": round(remaining, 1),
            "allocated_green": round(self.allocated_green, 1),
            "adaptive_reason": self.adaptive_reason,
            "control_mode": self.control_mode,
            "emergency_override": self.emergency_override,
            "emergency_movement": self.emergency_movement,
            "signal_inadequate": self.signal_inadequate,
            "adequacy_score": self.adequacy_score,
            "inadequacy_reason": self.inadequacy_reason,
            "inadequate_approaches": list(self.inadequate_approaches),
            "approaches": dict(self.approach_stats),
            "signal_heads": {
                k: {
                    "approach_from": v.approach_from,
                    "approach_to": v.approach_to,
                    "state": v.state.value,
                    "time_in_state": round(v.time_in_state, 1),
                }
                for k, v in self.signal_heads.items()
            },
            "queue_lengths": {k: round(v, 1) for k, v in self.queue_lengths.items()},
        }


class SignalNetwork:
    """Manages all five intersection controllers."""

    def __init__(self, graph):
        self.controllers: Dict[str, IntersectionController] = {}
        self.control_mode: str = "adaptive"
        self._build_controllers(graph)

    def _build_controllers(self, graph):
        """Build controller for each primary intersection."""
        from app.simulation.road_graph import RoadGraph

        intersection_ids = ["J1", "J2", "J3", "J4", "J5"]

        for iid in intersection_ids:
            ctrl = IntersectionController(intersection_id=iid)

            # Find all approach edges (edges arriving at this intersection)
            approaches = []
            for edge in graph.edges.values():
                if edge.to_node == iid and edge.from_node in graph.nodes:
                    approaches.append(edge.from_node)

            # Build signal heads
            for frm in approaches:
                key = f"{frm}→{iid}"
                ctrl.signal_heads[key] = SignalHead(frm, iid)

            # Build two-phase scheme
            # Phase 0: subset A of approaches get green
            # Phase 1: subset B gets green
            # For each intersection decide which approaches conflict
            if approaches:
                mid = max(1, len(approaches) // 2)
                phase0_movements = [f"{a}→{iid}" for a in approaches[:mid]]
                phase1_movements = [f"{a}→{iid}" for a in approaches[mid:]]

                ctrl.phases = [
                    Phase("P0", phase0_movements, 12, 45, 3.0, 1.0),
                    Phase("P1", phase1_movements, 12, 45, 3.0, 1.0),
                ]
                # Start phase 0 green
                ctrl._activate_phase(0)

            self.controllers[iid] = ctrl

    def set_control_mode(self, mode: str):
        """Switch all controllers between 'adaptive' and 'fixed' mode."""
        resolved = "fixed" if mode == "fixed" else "adaptive"
        self.control_mode = resolved
        for ctrl in self.controllers.values():
            ctrl.control_mode = resolved
            ctrl.evaluate_adequacy()

    def step(self, dt: float, queue_lengths: Dict[str, float],
             approach_metrics: Optional[Dict[str, Dict[str, dict]]] = None):
        """Advance all controllers by dt seconds."""
        for ctrl in self.controllers.values():
            ctrl.control_mode = self.control_mode
            # Reset queue lengths cleanly for approaches not in queue_lengths
            for key in list(ctrl.queue_lengths.keys()):
                ctrl.queue_lengths[key] = 0.0
            for approach, ql in queue_lengths.items():
                parts = approach.split("→")
                if len(parts) == 2 and parts[1] == ctrl.intersection_id:
                    ctrl.queue_lengths[parts[0]] = ql
            if approach_metrics and ctrl.intersection_id in approach_metrics:
                ctrl.approach_stats = approach_metrics[ctrl.intersection_id]
            ctrl.step(dt)
            ctrl.evaluate_adequacy()

    def get_state(self, intersection_id: str, approach_from: str) -> SignalState:
        ctrl = self.controllers.get(intersection_id)
        if ctrl:
            return ctrl.state_for_approach(approach_from)
        return SignalState.GREEN

    def activate_emergency(self, intersection_id: str,
                           from_node: str, to_node: str):
        ctrl = self.controllers.get(intersection_id)
        if ctrl:
            ctrl.activate_emergency(from_node, to_node)

    def release_emergency(self, intersection_id: str):
        ctrl = self.controllers.get(intersection_id)
        if ctrl:
            ctrl.release_emergency()

    def to_dict(self) -> dict:
        return {iid: ctrl.to_dict()
                for iid, ctrl in self.controllers.items()}
