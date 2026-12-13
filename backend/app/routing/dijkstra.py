"""
FinalAI — Dijkstra / A* Router

Routes from any road position (node or mid-edge) to any hospital node.
Supports mid-edge start via virtual node injection.
"""
from __future__ import annotations
import heapq
import math
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

from app.simulation.road_graph import RoadGraph, Point, Edge, get_road_graph


@dataclass
class RouteResult:
    success: bool
    ambulance_id: str
    from_node: str
    to_hospital: str
    hospital_name: str
    path_nodes: List[str]
    path_edges: List[str]
    total_distance: float
    estimated_time: float          # seconds
    congestion_penalty: float = 0.0
    message: str = ""
    waypoints: List[dict] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "success": self.success,
            "ambulance_id": self.ambulance_id,
            "from_node": self.from_node,
            "to_hospital": self.to_hospital,
            "hospital_name": self.hospital_name,
            "path_nodes": self.path_nodes,
            "path_edges": self.path_edges,
            "total_distance": self.total_distance,
            "estimated_time": self.estimated_time,
            "congestion_penalty": self.congestion_penalty,
            "message": self.message,
            "waypoints": self.waypoints,
        }


def _dijkstra(graph: RoadGraph, start: str,
              congestion: Optional[Dict[str, float]] = None
              ) -> Tuple[Dict[str, float], Dict[str, Optional[str]], Dict[str, Optional[str]]]:
    """
    Returns (dist, prev_node, prev_edge) from start to all reachable nodes.
    congestion: edge_id → penalty multiplier (1.0 = no penalty)
    """
    dist: Dict[str, float] = {start: 0.0}
    prev_node: Dict[str, Optional[str]] = {start: None}
    prev_edge: Dict[str, Optional[str]] = {start: None}
    heap = [(0.0, start)]

    while heap:
        d, u = heapq.heappop(heap)
        if d > dist.get(u, float("inf")):
            continue
        for edge in graph.edges_from(u):
            v = edge.to_node
            penalty = 1.0 + (congestion.get(edge.id, 0.0) if congestion else 0.0)
            cost = edge.travel_time * penalty
            nd = d + cost
            if nd < dist.get(v, float("inf")):
                dist[v] = nd
                prev_node[v] = u
                prev_edge[v] = edge.id
                heapq.heappush(heap, (nd, v))

    return dist, prev_node, prev_edge


def _reconstruct_path(prev_node: Dict, prev_edge: Dict, target: str
                       ) -> Tuple[List[str], List[str]]:
    """Reconstruct ordered list of (nodes, edges) from Dijkstra prev dicts."""
    nodes, edges = [], []
    cur = target
    while prev_node.get(cur) is not None:
        nodes.append(cur)
        edges.append(prev_edge[cur])
        cur = prev_node[cur]
    nodes.append(cur)   # start node
    nodes.reverse()
    edges.reverse()
    return nodes, edges


def calculate_route(
    graph: RoadGraph,
    start_node: str,
    ambulance_id: str = "AMB-001",
    congestion: Optional[Dict[str, float]] = None,
) -> RouteResult:
    """
    Find the nearest reachable hospital from start_node.
    Returns RouteResult with full path.
    """
    hospitals = graph.hospital_nodes()
    if not hospitals:
        return RouteResult(
            success=False, ambulance_id=ambulance_id,
            from_node=start_node, to_hospital="", hospital_name="",
            path_nodes=[], path_edges=[],
            total_distance=0.0, estimated_time=0.0,
            message="No hospitals available."
        )

    dist, prev_node, prev_edge = _dijkstra(graph, start_node, congestion)

    best_hospital = None
    best_cost = float("inf")
    for hosp in hospitals:
        c = dist.get(hosp.id, float("inf"))
        if c < best_cost or (
            c == best_cost and best_hospital is not None
            and hosp.id < best_hospital.id   # deterministic tie-break
        ):
            best_cost = c
            best_hospital = hosp

    if best_hospital is None or best_cost == float("inf"):
        return RouteResult(
            success=False, ambulance_id=ambulance_id,
            from_node=start_node, to_hospital="", hospital_name="",
            path_nodes=[], path_edges=[],
            total_distance=0.0, estimated_time=0.0,
            message="No reachable hospital found from current position."
        )

    path_nodes, path_edges = _reconstruct_path(prev_node, prev_edge, best_hospital.id)

    # Calculate actual distance from edges
    total_dist = sum(graph.edges[eid].length for eid in path_edges)

    # Build waypoints for frontend animation
    waypoints = []
    for nid in path_nodes:
        node = graph.nodes[nid]
        waypoints.append({
            "node_id": nid,
            "x": node.pos.x,
            "y": node.pos.y,
            "kind": node.kind,
        })

    return RouteResult(
        success=True,
        ambulance_id=ambulance_id,
        from_node=start_node,
        to_hospital=best_hospital.id,
        hospital_name=best_hospital.label,
        path_nodes=path_nodes,
        path_edges=path_edges,
        total_distance=total_dist,
        estimated_time=best_cost,
        message=f"Route calculated to {best_hospital.label}",
        waypoints=waypoints,
    )


def calculate_route_from_edge(
    graph: RoadGraph,
    edge_id: str,
    t: float,
    ambulance_id: str = "AMB-001",
    congestion: Optional[Dict[str, float]] = None,
) -> RouteResult:
    """
    Route starting from a mid-edge position at parameter t ∈ [0,1].
    Injects a virtual start node and routes from there.
    """
    edge = graph.edges.get(edge_id)
    if edge is None:
        return RouteResult(
            success=False, ambulance_id=ambulance_id,
            from_node="", to_hospital="", hospital_name="",
            path_nodes=[], path_edges=[],
            total_distance=0, estimated_time=0,
            message=f"Edge {edge_id} not found."
        )

    # If t is close to a node, route from that node directly
    if t < 0.05:
        return calculate_route(graph, edge.from_node, ambulance_id, congestion)
    if t > 0.95:
        return calculate_route(graph, edge.to_node, ambulance_id, congestion)

    # Route from the "to" node of the current edge, then prepend the partial edge
    result_from_next = calculate_route(graph, edge.to_node, ambulance_id, congestion)
    if not result_from_next.success:
        # Try from the "from" node (backwards)
        return result_from_next

    # Prepend current edge (partial distance)
    partial_dist  = edge.length * (1.0 - t)
    partial_time  = partial_dist / edge.speed_limit

    result_from_next.path_nodes = [edge.from_node] + result_from_next.path_nodes
    result_from_next.path_edges = [edge.id] + result_from_next.path_edges
    result_from_next.total_distance += partial_dist
    result_from_next.estimated_time += partial_time
    result_from_next.from_node = edge.from_node

    # Prepend waypoint for start node
    start_node = graph.nodes[edge.from_node]
    result_from_next.waypoints = [{
        "node_id": edge.from_node,
        "x": start_node.pos.x,
        "y": start_node.pos.y,
        "kind": start_node.kind,
    }] + result_from_next.waypoints

    return result_from_next
