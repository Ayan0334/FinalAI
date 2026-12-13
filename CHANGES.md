# FinalAI — Fixes Applied

This package contains the existing FinalAI project with targeted reliability fixes.

## Fixes

- Kept an ambulance stationary after placement until SOS is triggered.
- Fixed an SOS/start race where starting from IDLE could reset the placed ambulance, leaving only the green corridor visible.
- Ensured an emergency ambulance can move past ordinary traffic instead of being blocked by a simulated leader on the same road.
- Added smooth Bezier lane connectors at junction turns so vehicles do not visibly jump between lane sides after crossing roundabouts/intersections.
- Widened the road surfaces and junction pads, and moved vehicle lane offsets to match the wider lanes.
- Continued sending simulation state while idle or paused, so PAUSE, RESUME, and RESET are reflected in the UI.
- Corrected responsive SVG map click conversion so ambulance placement coordinates match the visible road map.
- Made WebSocket connection cleanup/reconnect more reliable and added `VITE_API_BASE_URL` support for a backend on a different host or port.
- Persisted completed, failed, and cancelled emergency outcomes, and displayed an accurate status in System Insights.
- Marked unfinished database records as interrupted on application startup, since the simulator cannot resume a mission after a process restart.
- Made failed SOS routing release the emergency lock so a user can reposition the ambulance and retry.
- Added regression tests for these issues and for upgrading an older SQLite database schema.
- Kept the frontend TypeScript check clean after widening the road drawing and adjusting lane geometry.

## Run on Windows

1. Install Python 3.10+ and Node.js 18+.
2. Run `start.bat` from this folder.
3. Open `http://localhost:5173` in your browser.

If dependencies are not installed, run `pip install -r backend/requirements.txt` and `npm install` inside `frontend/` first.

## Verification

- Backend tests: `46 passed`.
- TypeScript project check: passed with `node node_modules/typescript/bin/tsc -b`.
- A full Vite bundle was not re-created in the Linux review environment because the uploaded `node_modules` contained Windows-specific Rollup binaries. `node_modules` is intentionally excluded from this ZIP; install dependencies on the target computer using the included `package-lock.json` before running the app.
