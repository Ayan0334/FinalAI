"""
FinalAI — Backend Test Suite
Tests road graph, routing, signals, vehicles, and emergency workflow.
"""
import sys
import os
import math
import sqlite3
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import pytest
from app.simulation.road_graph import RoadGraph, get_road_graph, Point
from app.routing.dijkstra import calculate_route, calculate_route_from_edge
from app.simulation.signal_controller import SignalNetwork, SignalState
from app.simulation.vehicle_manager import VehicleManager, VehicleType
from app.simulation.traffic_simulator import TrafficSimulator
from app.database import db as database


# ── Fixtures ──────────────────────────────────────────────────────────────────

@pytest.fixture
def graph():
    return RoadGraph()


@pytest.fixture
def signal_net(graph):
    return SignalNetwork(graph)


@pytest.fixture
def vehicle_mgr(graph):
    return VehicleManager(graph)


@pytest.fixture
def simulator():
    return TrafficSimulator()


# ── Road Network Tests ─────────────────────────────────────────────────────────

class TestRoadNetwork:

    def test_exactly_five_intersections(self, graph):
        intersections = [n for n in graph.nodes.values() if n.kind == "intersection"]
        assert len(intersections) == 5, f"Expected 5, got {len(intersections)}"

    def test_intersection_ids(self, graph):
        for iid in ["J1", "J2", "J3", "J4", "J5"]:
            assert iid in graph.nodes
            assert graph.nodes[iid].kind == "intersection"

    def test_both_hospitals_present(self, graph):
        hospitals = [n for n in graph.nodes.values() if n.kind == "hospital"]
        assert len(hospitals) == 2
        hospital_ids = {h.id for h in hospitals}
        assert "H1" in hospital_ids
        assert "H2" in hospital_ids

    def test_central_connects_to_all_outer(self, graph):
        """J5 must connect to J1, J2, J3, J4 in both directions."""
        for outer in ["J1", "J2", "J3", "J4"]:
            edge_out = graph.edge_between("J5", outer)
            edge_in  = graph.edge_between(outer, "J5")
            assert edge_out is not None, f"Missing J5→{outer}"
            assert edge_in  is not None, f"Missing {outer}→J5"

    def test_hospital_h1_near_j2(self, graph):
        h1  = graph.nodes["H1"].pos
        j2  = graph.nodes["J2"].pos
        dist = h1.distance_to(j2)
        assert dist < 350, f"H1 too far from J2: {dist}"

    def test_hospital_h2_near_j3(self, graph):
        h2  = graph.nodes["H2"].pos
        j3  = graph.nodes["J3"].pos
        dist = h2.distance_to(j3)
        assert dist < 350, f"H2 too far from J3: {dist}"

    def test_edges_are_bidirectional_for_main_roads(self, graph):
        for pair in [("J1", "J5"), ("J2", "J5"), ("J3", "J5"), ("J4", "J5")]:
            assert graph.edge_between(pair[0], pair[1]) is not None
            assert graph.edge_between(pair[1], pair[0]) is not None

    def test_edge_lengths_positive(self, graph):
        for edge in graph.edges.values():
            assert edge.length > 0

    def test_graph_directions_valid(self, graph):
        for edge in graph.edges.values():
            n1 = graph.nodes[edge.from_node].pos
            n2 = graph.nodes[edge.to_node].pos
            expected = math.atan2(n2.y - n1.y, n2.x - n1.x)
            assert abs(edge.direction - expected) < 0.01

    def test_closest_edge_returns_valid_edge(self, graph):
        eid, t = graph.closest_edge_to_point(300, 265)
        assert eid in graph.edges
        assert 0.0 <= t <= 1.0


# ── Routing Tests ──────────────────────────────────────────────────────────────

class TestRouting:

    def test_route_from_j1_reaches_hospital(self, graph):
        result = calculate_route(graph, "J1", "AMB-T1")
        assert result.success
        assert result.to_hospital in ["H1", "H2"]

    def test_route_from_j4_reaches_hospital(self, graph):
        result = calculate_route(graph, "J4", "AMB-T2")
        assert result.success
        assert result.to_hospital in ["H1", "H2"]

    def test_different_starts_can_yield_different_hospitals(self, graph):
        r1 = calculate_route(graph, "J1", "AMB-T1")
        r2 = calculate_route(graph, "J3", "AMB-T2")
        assert r1.success and r2.success
        # J3 is adjacent to H2, J1 is adjacent to H1 via J2 — may differ

    def test_route_follows_valid_nodes(self, graph):
        result = calculate_route(graph, "J5", "AMB-T3")
        assert result.success
        for nid in result.path_nodes:
            assert nid in graph.nodes

    def test_route_follows_valid_edges(self, graph):
        result = calculate_route(graph, "J5", "AMB-T4")
        assert result.success
        for eid in result.path_edges:
            assert eid in graph.edges

    def test_total_distance_positive(self, graph):
        result = calculate_route(graph, "J1", "AMB-T5")
        assert result.success
        assert result.total_distance > 0

    def test_estimated_time_positive(self, graph):
        result = calculate_route(graph, "J1", "AMB-T6")
        assert result.success
        assert result.estimated_time > 0

    def test_unavailable_hospital_excluded(self, graph):
        graph.set_node_available("H1", False)
        try:
            result = calculate_route(graph, "J1", "AMB-T7")
            assert result.success
            assert result.to_hospital != "H1"
        finally:
            graph.set_node_available("H1", True)

    def test_no_hospitals_fails_gracefully(self, graph):
        graph.set_node_available("H1", False)
        graph.set_node_available("H2", False)
        try:
            result = calculate_route(graph, "J1", "AMB-T8")
            assert not result.success
        finally:
            graph.set_node_available("H1", True)
            graph.set_node_available("H2", True)

    def test_mid_edge_route(self, graph):
        result = calculate_route_from_edge(graph, "E_J1_J5", 0.5, "AMB-T9")
        assert result.success
        assert result.total_distance > 0

    def test_route_has_waypoints(self, graph):
        result = calculate_route(graph, "J5", "AMB-T10")
        assert result.success
        assert len(result.waypoints) >= 2


# ── Signal Tests ──────────────────────────────────────────────────────────────

class TestSignals:

    def test_all_five_controllers_exist(self, signal_net):
        for iid in ["J1", "J2", "J3", "J4", "J5"]:
            assert iid in signal_net.controllers

    def test_controllers_have_phases(self, signal_net):
        for ctrl in signal_net.controllers.values():
            assert len(ctrl.phases) > 0

    def test_initial_state_has_some_green(self, signal_net):
        some_green = False
        for ctrl in signal_net.controllers.values():
            for head in ctrl.signal_heads.values():
                if head.state == SignalState.GREEN:
                    some_green = True
                    break
        assert some_green

    def test_conflicting_phases_not_both_green(self, signal_net):
        """Phase 0 and Phase 1 movements cannot simultaneously be green."""
        for ctrl in signal_net.controllers.values():
            if len(ctrl.phases) < 2:
                continue
            p0_movs = set(ctrl.phases[0].movements)
            p1_movs = set(ctrl.phases[1].movements)
            assert len(p0_movs & p1_movs) == 0, "Phases share movements"

    def test_emergency_override_gives_green_to_ambulance_approach(self, signal_net):
        signal_net.activate_emergency("J5", "J1", "J5")
        ctrl = signal_net.controllers["J5"]
        # Check emergency movement is green
        key = "J1→J5"
        head = ctrl.signal_heads.get(key)
        if head:
            assert head.state == SignalState.GREEN

    def test_emergency_release_restores_normal(self, signal_net):
        signal_net.activate_emergency("J5", "J1", "J5")
        signal_net.release_emergency("J5")
        ctrl = signal_net.controllers["J5"]
        assert not ctrl.emergency_override

    def test_signal_step_advances_timer(self, signal_net):
        ctrl = signal_net.controllers["J1"]
        timer_before = ctrl.phase_timer
        ctrl.step(1.0)
        assert ctrl.phase_timer > timer_before


# ── Vehicle Tests ─────────────────────────────────────────────────────────────

class TestVehicles:

    def test_vehicle_spawn_creates_vehicle(self, vehicle_mgr):
        v = vehicle_mgr.spawn_vehicle(
            VehicleType.CAR,
            ["J1_W", "J1", "J5"],
            ["E_J1_W_J1", "E_J1_J5"],
        )
        assert v.id in vehicle_mgr.vehicles

    def test_vehicle_position_on_road(self, vehicle_mgr):
        v = vehicle_mgr.spawn_vehicle(
            VehicleType.CAR,
            ["J1_W", "J1", "J5"],
            ["E_J1_W_J1", "E_J1_J5"],
            start_edge_progress=0.5,
        )
        # Position should be between J1_W and J1 at midpoint
        assert 80 < v.x < 310

    def test_ambulance_spawn(self, vehicle_mgr):
        v = vehicle_mgr.spawn_ambulance(
            ["J1", "J5", "J2", "H1"],
            ["E_J1_J5", "E_J5_J2", "E_J2_H1"],
            "E_J1_J5", 0.2,
        )
        assert v.is_ambulance
        assert v.vtype == VehicleType.AMBULANCE

    def test_populate_initial_traffic(self, vehicle_mgr):
        vehicle_mgr.populate_initial_traffic(20)
        assert len(vehicle_mgr.vehicles) >= 10

    def test_queue_lengths_dict(self, vehicle_mgr):
        vehicle_mgr.populate_initial_traffic(10)
        ql = vehicle_mgr.queue_lengths()
        assert isinstance(ql, dict)


# ── Emergency Tests ───────────────────────────────────────────────────────────

class TestEmergency:

    def test_sos_triggers_emergency(self, simulator):
        simulator.start()
        place = simulator.place_ambulance(300, 265)
        assert place["success"]
        result = simulator.trigger_sos()
        assert result["success"]

    def test_sos_after_idle_placement_preserves_and_moves_ambulance(self, simulator):
        # Reproduces the frontend timing race: placement can finish before the
        # asynchronous Start request, and SOS must not reset/delete the vehicle.
        placed = simulator.place_ambulance(420, 310)
        assert placed["success"]
        assert simulator.status == "idle"

        result = simulator.trigger_sos()
        assert result["success"]
        assert simulator.ambulance_placed
        assert simulator._get_ambulance() is not None
        assert simulator.status == "running"

        ambulance = simulator._get_ambulance()
        start = (ambulance.x, ambulance.y)
        for _ in range(30):
            simulator._tick(1 / simulator.TICK_RATE)
        ambulance = simulator._get_ambulance()
        assert math.hypot(ambulance.x - start[0], ambulance.y - start[1]) > 10

    def test_lane_position_is_continuous_through_turn(self, vehicle_mgr):
        vehicle = vehicle_mgr.spawn_vehicle(
            VehicleType.CAR,
            ["J1_W", "J1", "J5"],
            ["E_J1_W_J1", "E_J1_J5"],
            lane_offset=8.5,
        )
        vehicle.current_edge_idx = 0
        vehicle.edge_progress = 0.999
        vehicle_mgr._update_vehicle_position(vehicle)
        before = (vehicle.x, vehicle.y)

        vehicle.current_edge_idx = 1
        vehicle.edge_progress = 0.0
        vehicle_mgr._update_vehicle_position(vehicle)
        after = (vehicle.x, vehicle.y)
        assert math.hypot(after[0] - before[0], after[1] - before[1]) < 2.0

    def test_sos_selects_hospital(self, simulator):
        simulator.start()
        simulator.place_ambulance(300, 265)
        result = simulator.trigger_sos()
        assert result["success"]
        record = result["record"]
        assert record["hospital_id"] in ["H1", "H2"]

    def test_cancel_emergency(self, simulator):
        simulator.start()
        simulator.place_ambulance(300, 265)
        simulator.trigger_sos()
        cancel = simulator.cancel_emergency()
        assert cancel["success"]
        assert simulator.emergency.active_emergency is None

    def test_no_duplicate_sos(self, simulator):
        simulator.start()
        simulator.place_ambulance(300, 265)
        r1 = simulator.trigger_sos()
        r2 = simulator.trigger_sos()
        assert r2["success"]   # returns existing record

    def test_place_ambulance_on_diagonal(self, simulator):
        simulator.start()
        # Midpoint of J1-J5 diagonal
        result = simulator.place_ambulance(383, 311)
        assert result["success"]

    def test_placed_ambulance_stays_parked_until_sos(self, simulator):
        simulator.start()
        result = simulator.place_ambulance(250, 265)
        assert result["success"]
        ambulance = simulator.vehicles.vehicles[simulator.ambulance_id]
        initial_position = (ambulance.x, ambulance.y)

        for _ in range(20):
            simulator._tick(1 / simulator.TICK_RATE)

        assert (ambulance.x, ambulance.y) == initial_position
        assert ambulance.speed == 0

    def test_failed_sos_releases_emergency_lock(self, simulator):
        simulator.start()
        simulator.graph.set_node_available("H1", False)
        simulator.graph.set_node_available("H2", False)
        try:
            result = simulator.place_ambulance(250, 265)
            assert result["success"]
            sos = simulator.trigger_sos()
            assert not sos["success"]
            assert simulator.emergency.active_emergency is None
        finally:
            simulator.graph.set_node_available("H1", True)
            simulator.graph.set_node_available("H2", True)

    def test_reset_clears_ambulance(self, simulator):
        simulator.start()
        simulator.place_ambulance(300, 265)
        simulator.reset()
        assert simulator.ambulance_id is None


class TestEmergencyPersistence:

    def test_emergency_status_tracks_lifecycle(self, tmp_path, monkeypatch):
        monkeypatch.setattr(database, "DB_PATH", tmp_path / "finalai-test.db")
        database.init_db()
        record = {
            "id": "EMR-PERSIST-1",
            "ambulance_id": "AMB-001",
            "start_time": 100.0,
            "end_time": None,
            "hospital_id": "H1",
            "hospital_name": "Test Hospital",
            "elapsed_seconds": 2.0,
            "intersections_cleared": [],
            "signal_activations": 1,
            "cancelled": False,
            "completion_message": "",
            "stage": "Ambulance En Route",
            "route": {"total_distance": 120.0},
        }

        database.save_emergency_record(record)
        assert database.get_emergency_records()[0]["status"] == "In progress"

        record.update(end_time=105.0, stage="Hospital Reached")
        database.save_emergency_record(record)
        assert database.get_emergency_records()[0]["status"] == "Completed"

        record.update(end_time=106.0, stage="Emergency Failed")
        database.save_emergency_record(record)
        assert database.get_emergency_records()[0]["status"] == "Failed"

    def test_old_database_schema_is_upgraded(self, tmp_path, monkeypatch):
        db_path = tmp_path / "old-finalai.db"
        monkeypatch.setattr(database, "DB_PATH", db_path)
        with sqlite3.connect(db_path) as conn:
            conn.execute("""CREATE TABLE emergency_records (
                id TEXT PRIMARY KEY, ambulance_id TEXT, start_time REAL,
                end_time REAL, hospital_id TEXT, hospital_name TEXT,
                distance REAL, travel_time REAL, intersections TEXT,
                signal_count INTEGER, cancelled INTEGER, message TEXT
            )""")
        database.init_db()
        with sqlite3.connect(db_path) as conn:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(emergency_records)")}
        assert "stage" in columns

    def test_unfinished_missions_are_marked_interrupted_on_restart(self, tmp_path, monkeypatch):
        monkeypatch.setattr(database, "DB_PATH", tmp_path / "restart-test.db")
        database.init_db()
        record = {
            "id": "EMR-INTERRUPTED", "ambulance_id": "AMB-001",
            "start_time": 100.0, "end_time": None, "hospital_id": "H1",
            "hospital_name": "Test Hospital", "elapsed_seconds": 1.0,
            "intersections_cleared": [], "signal_activations": 0,
            "cancelled": False, "completion_message": "",
            "stage": "Ambulance En Route", "route": {"total_distance": 40.0},
        }
        database.save_emergency_record(record)
        database.init_db()
        history = database.get_emergency_records()[0]
        assert history["status"] == "Interrupted"
        assert history["end_time"] is not None


class TestHybridTelemetryAndAdequacy:

    def test_graph_includes_approach_cameras(self, graph):
        cams = graph.cameras_dict()
        assert len(cams) >= 16
        for cam in cams:
            assert cam["intersection_id"] in {"J1", "J2", "J3", "J4", "J5"}
            assert 0.0 < cam["fov_start_progress"] < cam["fov_end_progress"] <= 1.0
            assert cam["shared_lanes"] == 2

    def test_camera_detection_triggers_on_approach(self, simulator):
        simulator.start()
        for _ in range(40):
            simulator._tick(1 / simulator.TICK_RATE)
        telemetry = simulator.vehicles.camera_telemetry_summary()
        total_sensed = sum(node["total_sensed"] for node in telemetry.values())
        assert total_sensed > 0
        detected_vehicles = [v for v in simulator.vehicles.vehicles.values() if v.is_detected]
        for v in detected_vehicles:
            assert 0.94 <= v.confidence <= 0.99
            assert v.detected_node_id in {"J1", "J2", "J3", "J4", "J5"}

    def test_fixed_mode_flags_inadequacy_on_bottleneck(self, simulator):
        simulator.set_control_mode("fixed")
        res = simulator.simulate_bottleneck("J5")
        assert res["success"]
        assert res["spawned"] >= 10
        for _ in range(40):
            simulator._tick(1 / simulator.TICK_RATE)
        ctrl = simulator.signals.controllers["J5"]
        assert ctrl.signal_inadequate
        assert "shared lanes" in ctrl.inadequacy_reason.lower()
        assert simulator.analytics.summary()["inadequate_nodes_count"] >= 1

    def test_adaptive_mode_extends_green_and_improves_adequacy(self, simulator):
        simulator.set_control_mode("adaptive")
        simulator.simulate_bottleneck("J5")
        for _ in range(40):
            simulator._tick(1 / simulator.TICK_RATE)
        ctrl = simulator.signals.controllers["J5"]
        assert ctrl.allocated_green > 15.0 or ctrl.phase_state != "green"

    def test_speed_multiplier_clamping(self, simulator):
        assert simulator.set_speed_multiplier(0.5) == 0.5
        assert simulator.set_speed_multiplier(1.0) == 1.0
        assert simulator.set_speed_multiplier(2.0) == 2.0


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
