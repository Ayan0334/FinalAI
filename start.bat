@echo off
echo ========================================================
echo   Starting FinalAI Traffic System
echo ========================================================

start "FinalAI Backend" cmd /k "cd /d %~dp0backend && python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload"
start "FinalAI Frontend" cmd /k "cd /d %~dp0frontend && npm run dev"

echo Backend launching at http://localhost:8000
echo Frontend launching at http://localhost:5173
echo.
echo Open http://localhost:5173 in your browser to view the application.
