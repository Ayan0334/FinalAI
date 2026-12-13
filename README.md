# FINALAI — AI-POWERED SMART TRAFFIC MANAGEMENT SYSTEM WITH EMERGENCY GREEN CORRIDOR

## Final-Year Engineering Project

FINALAI is a real-time, interactive smart traffic management system featuring adaptive traffic signal control and dynamic emergency green corridor scheduling. It faithfully reproduces the five-intersection diamond-hub topology with two hospitals and coordinates traffic signals to rapidly guide ambulances to reachable emergency care facilities.

---

## 🌟 Key Features

1. **Exact Reference Road Topology**:
   - Primary 5 intersections: `J1` (Upper-Left), `J2` (Upper-Right), `J3` (Lower-Left), `J4` (Lower-Right), and `J5` (Central Diamond Hub).
   - Bi-directional diagonal connectivity between `J5` and each outer intersection.
   - Dedicated outer arms: North and West arms for `J1`, North and East for `J2`, South and West for `J3`, South and East for `J4`.
   - Two operational hospitals: `H1` (beyond `J2` upper-right) and `H2` (beyond `J3` lower-left).

2. **Full Dynamic Simulation Engine**:
   - Backend-authoritative physics and kinematics: cars, motorcycles, buses, trucks, and ambulances.
   - Intelligent driver behavior: safe gap following, intersection queue forming, signal deceleration, and emergency vehicle yielding.
   - Adaptive signal phase control adjusting dynamically based on real-time intersection queue demand.

3. **Autonomous Green Corridor & Dijkstra Routing**:
   - Graph-based pathfinding with mid-edge virtual projection.
   - Automatically selects the nearest reachable hospital based on edge travel times and live congestion costs.
   - Pre-emptive signal phase locking for incoming emergency vehicles while holding conflicting movements safely at red.
   - Post-emergency restoration of standard adaptive traffic cycles.

4. **Streamlined UI & College Professor Demonstration**:
   - 4 clean primary controls: `START / PAUSE`, `ADD AMBULANCE`, `SOS — CREATE GREEN CORRIDOR`, and `RESET`.
   - One-click `WATCH AUTOMATIC DEMO` button for completely automated end-to-end presentation.
   - Collapsible `SYSTEM INSIGHTS` with live intersection metrics, vehicle statistics, event audit trail, and CSV export.

---

## 🚀 Quick Start Guide

### Prerequisites
- Python 3.10+
- Node.js 18+ & npm

### Automated Launch (Windows)
Double-click `start.bat` in the project root or run:
```bash
./start.bat
```

### Manual Launch

#### 1. Backend (FastAPI + WebSockets)
```bash
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```
API Documentation will be live at: [http://localhost:8000/docs](http://localhost:8000/docs)

#### 2. Frontend (React + TypeScript + Vite)
```bash
cd frontend
npm install
npm run dev
```
Open your browser to: [http://localhost:5173](http://localhost:5173). If the backend runs on another host or port, set `VITE_API_BASE_URL` in the frontend environment (for example, `http://localhost:8000`).

---

## 🧪 Running Automated Tests

Run the complete backend regression test suite covering road graph geometry, bidirectional routing, hospital selection, traffic signals, vehicle movement, and emergency lifecycle:

```bash
cd backend
python -m pytest tests/test_all.py -v
```

Run the full test command to verify the current suite after changes.

---

## 👨‍🏫 Live Demonstration Workflow for Evaluators

1. **Start the System**:
   - Click `START` to begin the simulation. Observe cars, buses, trucks, and motorcycles populating the lanes and waiting at red signals across all five intersections.
2. **Add Ambulance**:
   - Click `ADD AMBULANCE`.
   - Click anywhere on any road or diagonal link. The ambulance snaps precisely to the valid lane and aligns with the road heading.
3. **Trigger SOS**:
   - Click `SOS — CREATE GREEN CORRIDOR`.
   - The system automatically evaluates both `H1` and `H2`, calculates the shortest congestion-aware route, pre-empts traffic signals, illuminates the pulsing green corridor path, and guides the emergency vehicle safely through intersections.
4. **Completion & Insights**:
   - Once the ambulance arrives at the hospital gate, the mission completion banner displays travel stats, signal priorities are released, and normal traffic flow resumes.
   - Expand `SYSTEM INSIGHTS` at the bottom to review intersection congestion, queue lengths, live event logs, and download the emergency audit report as a CSV.
