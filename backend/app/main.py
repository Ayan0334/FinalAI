"""
FinalAI — FastAPI Application
Provides REST endpoints and WebSocket for real-time simulation updates.
"""
from __future__ import annotations
import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel

from app.simulation.traffic_simulator import TrafficSimulator
from app.database import db


# ── Globals ───────────────────────────────────────────────────────────────────

sim = TrafficSimulator(event_log_callback=None)
ws_clients: Set[WebSocket] = set()


def _event_log(event_type: str, record_id: str, vehicle_id: str, description: str):
    db.log_event(event_type, record_id, vehicle_id, description)
    # The SOS endpoint initially stores an in-progress snapshot. Replace it with
    # the final record when an emergency completes, is cancelled, or fails.
    if record_id and event_type in {"hospital_reached", "emergency_cancelled", "route_failed"}:
        try:
            record = sim.emergency.records.get(record_id)
            if record is not None:
                db.save_emergency_record(record.to_dict())
        except Exception:
            # Logging must never break the simulation loop.
            pass


sim._log = _event_log
sim.emergency._log = _event_log


async def _broadcast(state: dict):
    global ws_clients
    if not ws_clients:
        return
    msg = json.dumps(state, default=str)
    disconnected = set()
    for ws in list(ws_clients):
        try:
            await ws.send_text(msg)
        except Exception:
            disconnected.add(ws)
    ws_clients -= disconnected


sim.set_broadcast(_broadcast)


# ── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()
    task = asyncio.create_task(sim.run_loop())
    yield
    task.cancel()


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="FinalAI Traffic Management API",
    version="1.0.0",
    lifespan=lifespan,
)

raw_origins = os.getenv("CORS_ORIGINS", "*").strip()
allowed_origins = (
    ["*"] if raw_origins == "*"
    else [o.strip() for o in raw_origins.split(",") if o.strip()]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── WebSocket ─────────────────────────────────────────────────────────────────

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    global ws_clients
    await websocket.accept()
    ws_clients.add(websocket)
    try:
        full = sim.get_full_state()
        await websocket.send_text(json.dumps(full, default=str))
        while True:
            # Receive data or wait for disconnect without closing immediately
            try:
                data = await websocket.receive_text()
            except Exception:
                break
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        ws_clients.discard(websocket)


# ── REST Endpoints ─────────────────────────────────────────────────────────────

@app.get("/")
def root():
    return {
        "service": "FinalAI Smart Traffic Management API",
        "status": "ok",
        "health": "/health",
        "docs": "/docs",
    }


@app.get("/health")
def health():
    return {"status": "ok", "sim_status": sim.status, "sim_time": sim.sim_time}


@app.get("/state")
def get_state():
    return sim.get_full_state()


@app.post("/simulation/start")
def start_simulation():
    sim.start()
    return {"success": True, "status": sim.status}


@app.post("/simulation/pause")
def pause_simulation():
    sim.pause()
    return {"success": True, "status": sim.status}


@app.post("/simulation/resume")
def resume_simulation():
    sim.resume()
    return {"success": True, "status": sim.status}


@app.post("/simulation/reset")
def reset_simulation():
    sim.reset(keep_history=True)
    return {"success": True, "status": sim.status}


class ControlModeRequest(BaseModel):
    mode: str


@app.post("/simulation/mode")
def set_control_mode(req: ControlModeRequest):
    if req.mode not in ("adaptive", "fixed"):
        raise HTTPException(400, "Mode must be 'adaptive' or 'fixed'")
    mode = sim.set_control_mode(req.mode)
    return {"success": True, "control_mode": mode}


class SpeedRequest(BaseModel):
    speed: float


@app.post("/simulation/speed")
def set_speed_multiplier(req: SpeedRequest):
    speed = sim.set_speed_multiplier(req.speed)
    return {"success": True, "speed_multiplier": speed}


class BottleneckRequest(BaseModel):
    intersection_id: str = "J5"


@app.post("/simulation/bottleneck")
def simulate_bottleneck(req: BottleneckRequest = BottleneckRequest()):
    if req.intersection_id not in ("J1", "J2", "J3", "J4", "J5"):
        raise HTTPException(400, "Invalid intersection_id")
    return sim.simulate_bottleneck(req.intersection_id)


class TrafficDensityRequest(BaseModel):
    delta: int = 10


@app.post("/simulation/traffic/increase")
def increase_traffic_density(req: TrafficDensityRequest = TrafficDensityRequest()):
    return sim.increase_traffic_density(req.delta)


# ── Ambulance ─────────────────────────────────────────────────────────────────

class PlaceAmbulanceRequest(BaseModel):
    x: float
    y: float


@app.post("/ambulance/place")
def place_ambulance(req: PlaceAmbulanceRequest):
    if sim.status != "running":
        sim.start()
    result = sim.place_ambulance(req.x, req.y)
    return result


@app.post("/ambulance/sos")
def trigger_sos():
    result = sim.trigger_sos()
    if result.get("success") and result.get("record"):
        # Persist emergency
        try:
            db.save_emergency_record(result["record"])
        except Exception:
            pass
    return result


@app.post("/ambulance/cancel")
def cancel_emergency():
    result = sim.cancel_emergency()
    return result


# ── Hospital ──────────────────────────────────────────────────────────────────

class HospitalAvailabilityRequest(BaseModel):
    hospital_id: str
    available: bool


@app.post("/hospital/availability")
def set_hospital_availability(req: HospitalAvailabilityRequest):
    node = sim.graph.get_node(req.hospital_id)
    if node is None or node.kind != "hospital":
        raise HTTPException(404, "Hospital not found")
    sim.graph.set_node_available(req.hospital_id, req.available)
    return {"success": True, "hospital_id": req.hospital_id, "available": req.available}


# ── Analytics & History ────────────────────────────────────────────────────────

@app.get("/analytics")
def get_analytics():
    return sim.analytics.summary()


@app.get("/events")
def get_events(limit: int = 50):
    return db.get_events(limit)


@app.get("/emergencies")
def get_emergencies():
    return db.get_emergency_records()


@app.get("/export/csv")
def export_csv():
    csv_data = db.export_csv()
    return PlainTextResponse(csv_data, media_type="text/csv",
                             headers={"Content-Disposition":
                                      "attachment; filename=emergency_records.csv"})


# ── Demo ───────────────────────────────────────────────────────────────────────

@app.post("/demo/emergency")
def dispatch_emergency_demo():
    """One-click emergency dispatch: place ambulance if needed and trigger SOS."""
    if sim.status != "running":
        sim.start()
    if not sim.ambulance_placed or sim.ambulance_id is None:
        place_res = sim.place_ambulance(185, 265)
        if not place_res.get("success"):
            return {"success": False, "message": place_res.get("message", "Could not place ambulance.")}
    sos_res = sim.trigger_sos()
    if sos_res.get("success") and sos_res.get("record"):
        try:
            db.save_emergency_record(sos_res["record"])
        except Exception:
            pass
    return sos_res


@app.post("/demo/auto")
async def auto_demo():
    """Trigger a complete automatic demonstration."""
    # Reset and start
    sim.reset(keep_history=True)
    sim.start()
    await asyncio.sleep(2.0)   # let traffic populate

    # Place ambulance at a deterministic position (J1 arm)
    result = sim.place_ambulance(200, 265)
    if not result["success"]:
        return {"success": False, "message": "Could not place ambulance for demo."}

    await asyncio.sleep(1.0)

    # Trigger SOS
    sos_result = sim.trigger_sos()
    return {
        "success": sos_result.get("success", False),
        "message": sos_result.get("message", ""),
        "record": sos_result.get("record"),
    }


# ── __init__ files ─────────────────────────────────────────────────────────────
