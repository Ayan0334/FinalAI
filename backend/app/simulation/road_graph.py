"""
FinalAI — Road Graph Model

Defines the road network topology matching the reference drawing:
  J1 (upper-left), J2 (upper-right), J3 (lower-left), J4 (lower-right), J5 (central)
  Diagonal roads: J5↔J1, J5↔J2, J5↔J3, J5↔J4
  Outer arms: J1-W, J1-N, J2-E, J2-N→H1, J3-W, J3-S→H2, J4-E, J4-S
  Hospitals: H1 (upper-right beyond J2), H2 (lower-left below J3)
"""
from __future__ import annotations
import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

# ─── Coordinate system ───────────────────────────────────────────────────────
# SVG coordinates: x right, y down
# Viewport: 1000 × 700

@dataclass
class Point:
    x: float
    y: float

    def distance_to(self, other: "Point") -> float:
        return math.hypot(other.x - self.x, other.y - self.y)

    def lerp(self, other: "Point", t: float) -> "Point":
        return Point(self.x + (other.x - self.x) * t,
                     self.y + (other.y - self.y) * t)

    def to_dict(self) -> dict:
        return {"x": self.x, "y": self.y}


@dataclass
class Node:
    id: str
    pos: Point
    kind: str          # "intersection" | "hospital" | "endpoint"
    label: str = ""
    available: bool = True

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "pos": self.pos.to_dict(),
            "kind": self.kind,
            "label": self.label,
            "available": self.available,
        }


@dataclass
class Edge:
    id: str
    from_node: str
    to_node: str
    length: float          # pixels (used as distance unit)
    speed_limit: float     # px per second
    lanes: int = 2
    direction: float = 0.0 # radians, direction of travel from→to
    available: bool = True

    @property
    def travel_time(self) -> float:
        """Base travel time in seconds."""
        return self.length / self.speed_limit

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "from": self.from_node,
            "to": self.to_node,
            "length": self.length,
            "speed_limit": self.speed_limit,
            "lanes": self.lanes,
            "direction": self.direction,
            "available": self.available,
        }


class RoadGraph:
    """Directed weighted road graph with bi-directional edges."""

    def __init__(self):
        self.nodes: Dict[str, Node] = {}
        self.edges: Dict[str, Edge] = {}
        self._adj: Dict[str, List[str]] = {}   # node_id → list of edge_ids leaving it
        self._build()

    # ── Construction ──────────────────────────────────────────────────────────

    def _build(self):
        """Build the road network from the reference drawing."""
        # ── Nodes ──
        raw_nodes = {
            # Five primary intersections
            "J1": (300, 265, "intersection", "J1"),
            "J2": (635, 265, "intersection", "J2"),
            "J3": (300, 450, "intersection", "J3"),
            "J4": (635, 450, "intersection", "J4"),
            "J5": (467, 357, "intersection", "J5"),
            # Outer road endpoints (dead-ends / map edges)
            "J1_W": (80, 265, "endpoint", ""),
            "J1_N": (300, 80, "endpoint",  ""),
            "J2_E": (860, 265, "endpoint", ""),
            "J2_N": (635, 80, "endpoint",  ""),
            "J3_W": (80, 450, "endpoint",  ""),
            "J3_S": (300, 640, "endpoint", ""),
            "J4_E": (860, 450, "endpoint", ""),
            "J4_S": (635, 640, "endpoint", ""),
            # Hospitals
            "H1":  (880, 150, "hospital", "H1 — City Hospital"),
            "H2":  (180, 620, "hospital", "H2 — General Hospital"),
        }
        for nid, (x, y, kind, label) in raw_nodes.items():
            self.nodes[nid] = Node(nid, Point(x, y), kind, label)
            self._adj[nid] = []

        # ── Edges (bidirectional — one edge each direction) ──
        FAST = 120.0   # px/s — outer arms / diagonals
        MED  = 90.0    # px/s — near intersection
        HOSP = 80.0    # px/s — hospital approach

        raw_edges = [
            # Outer arms — each direction
            ("J1_W",  "J1",   MED),
            ("J1",    "J1_W", MED),
            ("J1",    "J1_N", MED),
            ("J1_N",  "J1",   MED),
            ("J2",    "J2_E", MED),
            ("J2_E",  "J2",   MED),
            ("J2",    "J2_N", MED),
            ("J2_N",  "J2",   MED),
            ("J3_W",  "J3",   MED),
            ("J3",    "J3_W", MED),
            ("J3",    "J3_S", MED),
            ("J3_S",  "J3",   MED),
            ("J4",    "J4_E", MED),
            ("J4_E",  "J4",   MED),
            ("J4",    "J4_S", MED),
            ("J4_S",  "J4",   MED),
            # Diagonal links — J5 hub
            ("J1",    "J5",   FAST),
            ("J5",    "J1",   FAST),
            ("J2",    "J5",   FAST),
            ("J5",    "J2",   FAST),
            ("J3",    "J5",   FAST),
            ("J5",    "J3",   FAST),
            ("J4",    "J5",   FAST),
            ("J5",    "J4",   FAST),
            # Hospital approaches
            ("J2",    "H1",   HOSP),
            ("H1",    "J2",   HOSP),
            ("J3",    "H2",   HOSP),
            ("H2",    "J3",   HOSP),
        ]

        for i, (frm, to, spd) in enumerate(raw_edges):
            p1 = self.nodes[frm].pos
            p2 = self.nodes[to].pos
            length = p1.distance_to(p2)
            angle  = math.atan2(p2.y - p1.y, p2.x - p1.x)
            eid    = f"E_{frm}_{to}"
            edge   = Edge(eid, frm, to, length, spd, direction=angle)
            self.edges[eid] = edge
            self._adj[frm].append(eid)

    # ── Accessors ─────────────────────────────────────────────────────────────

    def get_node(self, nid: str) -> Optional[Node]:
        return self.nodes.get(nid)

    def get_edge(self, eid: str) -> Optional[Edge]:
        return self.edges.get(eid)

    def edges_from(self, nid: str) -> List[Edge]:
        return [self.edges[eid] for eid in self._adj.get(nid, [])
                if self.edges[eid].available and
                   self.nodes[self.edges[eid].to_node].available]

    def neighbors(self, nid: str) -> List[str]:
        return [e.to_node for e in self.edges_from(nid)]

    def hospital_nodes(self) -> List[Node]:
        return [n for n in self.nodes.values() if n.kind == "hospital" and n.available]

    def intersection_nodes(self) -> List[Node]:
        return [n for n in self.nodes.values() if n.kind == "intersection"]

    def edge_between(self, frm: str, to: str) -> Optional[Edge]:
        eid = f"E_{frm}_{to}"
        return self.edges.get(eid)

    def closest_node_to(self, x: float, y: float,
                         kinds: Optional[List[str]] = None) -> Optional[str]:
        pt = Point(x, y)
        best_id, best_d = None, float("inf")
        for nid, node in self.nodes.items():
            if kinds and node.kind not in kinds:
                continue
            d = pt.distance_to(node.pos)
            if d < best_d:
                best_d = d
                best_id = nid
        return best_id

    def closest_edge_to_point(self, x: float, y: float
                               ) -> Tuple[Optional[str], float]:
        """Return (edge_id, t) where t∈[0,1] is progress along edge."""
        pt = Point(x, y)
        best_eid, best_t, best_d = None, 0.0, float("inf")
        for eid, edge in self.edges.items():
            if not edge.available:
                continue
            n1 = self.nodes[edge.from_node].pos
            n2 = self.nodes[edge.to_node].pos
            dx = n2.x - n1.x
            dy = n2.y - n1.y
            L2 = dx*dx + dy*dy
            if L2 < 1e-6:
                continue
            t = max(0.0, min(1.0, ((pt.x-n1.x)*dx + (pt.y-n1.y)*dy) / L2))
            px = n1.x + t*dx
            py = n1.y + t*dy
            d  = math.hypot(pt.x - px, pt.y - py)
            if d < best_d:
                best_d  = d
                best_eid = eid
                best_t   = t
        return best_eid, best_t

    def point_on_edge(self, eid: str, t: float) -> Point:
        edge = self.edges[eid]
        n1 = self.nodes[edge.from_node].pos
        n2 = self.nodes[edge.to_node].pos
        return n1.lerp(n2, t)

    def cameras_dict(self) -> List[dict]:
        """Return camera sensor metadata mounted on every intersection approach."""
        cameras: List[dict] = []
        inter_r = 31.0
        for edge in self.edges.values():
            dest = self.nodes.get(edge.to_node)
            src = self.nodes.get(edge.from_node)
            if not dest or not src or dest.kind != "intersection":
                continue
            fov_range = min(135.0, edge.length * 0.62)
            stop_offset = inter_r + 15.0
            end_prog = max(0.1, 1.0 - (stop_offset - 8.0) / max(1.0, edge.length))
            start_prog = max(0.05, 1.0 - (stop_offset + fov_range) / max(1.0, edge.length))
            mount_prog = max(0.1, 1.0 - stop_offset / max(1.0, edge.length))
            mount_pt = src.pos.lerp(dest.pos, mount_prog)
            cameras.append({
                "id": f"CAM_{edge.from_node}_{edge.to_node}",
                "intersection_id": edge.to_node,
                "approach_from": edge.from_node,
                "edge_id": edge.id,
                "mount_x": round(mount_pt.x, 2),
                "mount_y": round(mount_pt.y, 2),
                "direction": round(edge.direction, 4),
                "fov_range": round(fov_range, 1),
                "fov_start_progress": round(start_prog, 4),
                "fov_end_progress": round(end_prog, 4),
                "shared_lanes": edge.lanes,
                "lane_movements": ["↑", "↑→"],
            })
        return cameras

    def to_dict(self) -> dict:
        return {
            "nodes": {nid: n.to_dict() for nid, n in self.nodes.items()},
            "edges": {eid: e.to_dict() for eid, e in self.edges.items()},
            "cameras": self.cameras_dict(),
        }

    def set_node_available(self, nid: str, available: bool):
        if nid in self.nodes:
            self.nodes[nid].available = available

    def set_edge_available(self, eid: str, available: bool):
        if eid in self.edges:
            self.edges[eid].available = available


# Singleton instance shared across backend modules
_graph_instance: Optional[RoadGraph] = None


def get_road_graph() -> RoadGraph:
    global _graph_instance
    if _graph_instance is None:
        _graph_instance = RoadGraph()
    return _graph_instance
