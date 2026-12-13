"""
FinalAI — Traffic Analytics

Computes congestion scores, queue estimates, and vehicle statistics
from live simulation data.
"""
from __future__ import annotations
import math
from collections import defaultdict
from typing import Dict, List, Optional


class TrafficAnalytics:

    CONGESTION_THRESHOLDS = {
        "LOW":      0.25,
        "MODERATE": 0.55,
        "HIGH":     0.80,
    }

    def __init__(self, graph):
        self.graph = graph
        self._edge_vehicle_count: Dict[str, int] = defaultdict(int)
        self._edge_speed_sum: Dict[str, float] = defaultdict(float)
        self._intersection_congestion: Dict[str, float] = {}
        self._approach_metrics: Dict[str, Dict[str, dict]] = {}
        self._total_vehicles = 0
        self._avg_speed = 0.0
        self._avg_wait_time = 0.0
        self._throughput = 0
        self._inadequate_nodes_count = 0
        self._queue_spillover_pct = 0.0
        self._last_update = 0.0

    def compute_approach_metrics(self, vehicle_manager) -> Dict[str, Dict[str, dict]]:
        """Compute per-intersection, per-approach vehicle & lane telemetry."""
        metrics: Dict[str, Dict[str, dict]] = {}
        for iid in ["J1", "J2", "J3", "J4", "J5"]:
            metrics[iid] = {}
        for edge in self.graph.edges.values():
            if edge.to_node in metrics:
                metrics[edge.to_node][edge.from_node] = {
                    "edge_id": edge.id,
                    "approaching": 0,
                    "queued": 0,
                    "lane1": 0,
                    "lane2": 0,
                    "avg_wait": 0.0,
                    "wait_sum": 0.0,
                    "severity": "NORMAL",
                    "max_clearable": 8,
                }

        for v in vehicle_manager.vehicles.values():
            if v.current_edge_idx >= len(v.route_edges):
                continue
            eid = v.route_edges[v.current_edge_idx]
            edge = self.graph.edges.get(eid)
            if not edge or edge.to_node not in metrics:
                continue
            entry = metrics[edge.to_node].get(edge.from_node)
            if not entry:
                continue
            entry["approaching"] += 1
            if v.sub_lane == 2:
                entry["lane2"] += 1
            else:
                entry["lane1"] += 1
            if v.state in ("stopping", "stopped"):
                entry["queued"] += 1
            entry["wait_sum"] += v.wait_time

        for iid, app_map in metrics.items():
            for frm, entry in app_map.items():
                cnt = entry["approaching"]
                entry["avg_wait"] = round(entry["wait_sum"] / cnt, 1) if cnt > 0 else 0.0
                entry.pop("wait_sum", None)

        self._approach_metrics = metrics
        return metrics

    def update(self, vehicle_manager, signal_network, sim_time: float):
        """Recalculate analytics from current simulation state."""
        vehicles = list(vehicle_manager.vehicles.values())
        self._total_vehicles = len(vehicles)

        # Speed & wait time averages
        speeds = [v.speed for v in vehicles]
        self._avg_speed = sum(speeds) / len(speeds) if speeds else 0.0
        waits = [v.wait_time for v in vehicles if not v.is_ambulance]
        self._avg_wait_time = sum(waits) / len(waits) if waits else 0.0
        self._throughput = getattr(vehicle_manager, "total_throughput", 0)

        # Edge vehicle counts & speeds
        self._edge_vehicle_count.clear()
        self._edge_speed_sum.clear()
        for v in vehicles:
            if v.current_edge_idx < len(v.route_edges):
                eid = v.route_edges[v.current_edge_idx]
                self._edge_vehicle_count[eid] += 1
                self._edge_speed_sum[eid] += v.speed

        # Intersection congestion: ratio of approaching stopped vehicles
        for iid in ["J1", "J2", "J3", "J4", "J5"]:
            nearby = sum(
                1 for v in vehicles
                if v.current_edge_idx < len(v.route_edges)
                and self.graph.edges.get(v.route_edges[v.current_edge_idx], None) is not None
                and self.graph.edges[v.route_edges[v.current_edge_idx]].to_node == iid
                and v.state in ("stopping", "stopped")
            )
            self._intersection_congestion[iid] = min(1.0, nearby / 6.0)

        # Signal inadequacy & spillover KPIs
        inadequate_cnt = 0
        total_approaches = 0
        spillover_approaches = 0
        for ctrl in signal_network.controllers.values():
            if getattr(ctrl, "signal_inadequate", False):
                inadequate_cnt += 1
            for frm, head in ctrl.signal_heads.items():
                total_approaches += 1
                app_stat = ctrl.approach_stats.get(head.approach_from, {})
                if app_stat.get("queued", 0) >= 4 or app_stat.get("severity") == "CRITICAL / INADEQUATE":
                    spillover_approaches += 1
        self._inadequate_nodes_count = inadequate_cnt
        self._queue_spillover_pct = (
            round((spillover_approaches / total_approaches) * 100.0, 1)
            if total_approaches > 0 else 0.0
        )

        self._last_update = sim_time

    def edge_congestion(self) -> Dict[str, float]:
        """Return edge_id → penalty for routing."""
        result = {}
        for eid, cnt in self._edge_vehicle_count.items():
            edge = self.graph.edges.get(eid)
            if edge and edge.length > 0:
                # Capacity: roughly 1 vehicle per 40px
                cap = max(1, edge.length / 40)
                ratio = cnt / cap
                result[eid] = min(ratio * 0.5, 1.0)  # up to 100% penalty
        return result

    def congestion_label(self, score: float) -> str:
        if score < self.CONGESTION_THRESHOLDS["LOW"]:
            return "LOW"
        elif score < self.CONGESTION_THRESHOLDS["MODERATE"]:
            return "MODERATE"
        elif score < self.CONGESTION_THRESHOLDS["HIGH"]:
            return "HIGH"
        return "SEVERE"

    def overall_congestion(self) -> float:
        vals = list(self._intersection_congestion.values())
        return sum(vals) / len(vals) if vals else 0.0

    def edge_telemetry(self) -> Dict[str, dict]:
        """Return capacity, vehicle count, density, and avg speed per edge."""
        telemetry = {}
        for eid, edge in self.graph.edges.items():
            cnt = self._edge_vehicle_count.get(eid, 0)
            cap = max(2, int(edge.length / 32) * edge.lanes)
            avg_spd = round(self._edge_speed_sum.get(eid, 0.0) / cnt, 1) if cnt > 0 else edge.speed_limit
            density = round(min(100.0, (cnt / cap) * 100.0), 1)
            telemetry[eid] = {
                "vehicle_count": cnt,
                "capacity": cap,
                "avg_speed": avg_spd,
                "density_pct": density,
            }
        return telemetry

    def summary(self) -> dict:
        overall = self.overall_congestion()
        return {
            "total_vehicles": self._total_vehicles,
            "avg_speed": round(self._avg_speed, 1),
            "avg_wait_time": round(self._avg_wait_time, 1),
            "throughput": self._throughput,
            "inadequate_nodes_count": self._inadequate_nodes_count,
            "queue_spillover_pct": self._queue_spillover_pct,
            "overall_congestion": round(overall, 3),
            "congestion_label": self.congestion_label(overall),
            "intersection_congestion": {
                k: {
                    "score": round(v, 3),
                    "label": self.congestion_label(v),
                }
                for k, v in self._intersection_congestion.items()
            },
            "edge_vehicle_counts": dict(self._edge_vehicle_count),
            "edge_telemetry": self.edge_telemetry(),
        }
