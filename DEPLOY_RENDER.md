# Deploying FinalAI Live on Render

FinalAI includes a pre-configured `render.yaml` Blueprint at the project root that provisions both services automatically:
1. **`finalai-backend`** — FastAPI + WebSocket Python Web Service (`backend/`)
2. **`finalai-frontend`** — React + Vite Static Site (`frontend/`), automatically wired to the backend's public URL (`VITE_API_URL`)

---

## Option 1: One-Click Blueprint Deploy (Recommended)

### Step 1: Push this repository to GitHub
1. Create a new repository on GitHub (for example, `finalai-traffic-system`).
2. From `c:\Users\ayanb\OneDrive\Desktop\FPRoject\FinalAI`, run:
   ```powershell
   git remote add origin https://github.com/<YOUR-USERNAME>/<YOUR-REPO>.git
   git branch -M main
   git push -u origin main
   ```

### Step 2: Deploy Blueprint on Render
1. Sign in to [https://dashboard.render.com](https://dashboard.render.com).
2. Click **New +** → **Blueprint**.
3. Connect your GitHub account and select your `FinalAI` repository.
4. Render automatically detects `render.yaml` and shows both services:
   - `finalai-backend` (Python Web Service, Free plan)
   - `finalai-frontend` (Static Site, Free plan)
5. Click **Apply** / **Deploy Blueprint**.
6. Wait ~3–5 minutes for both builds to finish.
7. Open the `finalai-frontend` URL (e.g., `https://finalai-frontend.onrender.com`).

> **Note about Render Free Tier:** Free backend services sleep after 15 minutes of inactivity. When you open the frontend before your viva/demo, wait ~30–50 seconds for the backend to wake up (the connection dot at top-right turns green `CONNECTED` automatically).

---

## Option 2: Manual Setup on Render Dashboard

If you prefer creating the two services manually:

### A. Backend Web Service
- **Root Directory:** `backend`
- **Runtime:** `Python 3`
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/health`
- **Environment Variables:**
  - `PYTHON_VERSION` = `3.12.10`
  - `CORS_ORIGINS` = `*` (or your exact frontend URL `https://your-frontend.onrender.com`)

### B. Frontend Static Site
- **Root Directory:** `frontend`
- **Build Command:** `npm install && npm run build`
- **Publish Directory:** `dist`
- **Environment Variables:**
  - `NODE_VERSION` = `20.18.0`
  - `VITE_API_URL` = `https://<your-backend-service>.onrender.com`
