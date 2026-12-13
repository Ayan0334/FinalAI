// FinalAI — WebSocket Service

import type { SimulationState } from "../types/simulation";

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const rawApiBase = (env?.VITE_API_URL || env?.VITE_API_BASE_URL || "http://localhost:8000").trim();
const withProtocol = /^https?:\/\//i.test(rawApiBase)
  ? rawApiBase
  : rawApiBase.startsWith("localhost") || rawApiBase.startsWith("127.0.0.1")
  ? `http://${rawApiBase}`
  : `https://${rawApiBase}`;
const API_BASE = withProtocol.replace(/\/$/, "");
const WS_URL = `${API_BASE.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:")}/ws`;

type StateHandler = (state: SimulationState) => void;
type ErrorHandler = (err: string) => void;

class SimulationService {
  private ws: WebSocket | null = null;
  private onStateUpdate: StateHandler | null = null;
  private onError: ErrorHandler | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private connected = false;
  private cachedGraph: SimulationState["graph"] = null;
  private shouldReconnect = false;

  connect(onState: StateHandler, onError?: ErrorHandler) {
    this.onStateUpdate = onState;
    this.onError = onError || null;
    this.shouldReconnect = true;
    this._connect();

    // Fallback polling: polls /state every 200ms if WS is ever not receiving
    if (!this.pollInterval) {
      this.pollInterval = setInterval(async () => {
        if (!this.connected) {
          try {
            const res = await fetch(`${API_BASE}/state`);
            if (res.ok) {
              const data = await res.json() as SimulationState;
              if (data.graph) {
                this.cachedGraph = data.graph;
              } else if (this.cachedGraph) {
                data.graph = this.cachedGraph;
              }
              if (this.onStateUpdate) this.onStateUpdate(data);
            }
          } catch {
            // Ignore polling errors
          }
        }
      }, 250);
    }
  }

  private _connect() {
    if (!this.shouldReconnect) return;
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(WS_URL);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        this.connected = true;
        console.log("[FinalAI] WebSocket connected");
      };

      socket.onmessage = (evt) => {
        if (this.ws !== socket) return;
        try {
          const data = JSON.parse(evt.data) as SimulationState;
          if (data.graph) {
            this.cachedGraph = data.graph;
          } else if (this.cachedGraph) {
            data.graph = this.cachedGraph;
          }
          if (this.onStateUpdate) this.onStateUpdate(data);
        } catch (e) {
          console.error("[FinalAI] WS parse error", e);
        }
      };

      socket.onerror = () => {
        if (this.ws !== socket) return;
        this.connected = false;
        this.onError?.("WebSocket connection error");
      };

      socket.onclose = () => {
        if (this.ws === socket) this.ws = null;
        this.connected = false;
        if (!this.shouldReconnect) return;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this._connect();
        }, 2000);
      };
    } catch {
      this.connected = false;
      this.onError?.("Could not open WebSocket connection");
      if (this.shouldReconnect && !this.reconnectTimer) {
        this.reconnectTimer = setTimeout(() => {
          this.reconnectTimer = null;
          this._connect();
        }, 2000);
      }
    }
  }

  disconnect() {
    this.shouldReconnect = false;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    if (this.pollInterval) clearInterval(this.pollInterval);
    this.pollInterval = null;
    const socket = this.ws;
    this.ws = null;
    this.connected = false;
    if (socket) {
      // Avoid the close handler scheduling a reconnect during component cleanup.
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      try { socket.close(); } catch { /* already closed */ }
    }
  }

  isConnected() {
    return this.connected;
  }

  // ── REST API calls ────────────────────────────────────────────────────────

  private async _post(path: string, body?: object) {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async startSimulation() {
    return this._post("/simulation/start");
  }

  async pauseSimulation() {
    return this._post("/simulation/pause");
  }

  async resumeSimulation() {
    return this._post("/simulation/resume");
  }

  async resetSimulation() {
    return this._post("/simulation/reset");
  }

  async placeAmbulance(x: number, y: number) {
    return this._post("/ambulance/place", { x, y });
  }

  async triggerSOS() {
    return this._post("/ambulance/sos");
  }

  async cancelEmergency() {
    return this._post("/ambulance/cancel");
  }

  async autoDemo() {
    return this._post("/demo/auto");
  }

  async setControlMode(mode: "adaptive" | "fixed") {
    return this._post("/simulation/mode", { mode });
  }

  async setSpeed(speed: number) {
    return this._post("/simulation/speed", { speed });
  }

  async simulateBottleneck(intersectionId = "J5") {
    return this._post("/simulation/bottleneck", { intersection_id: intersectionId });
  }

  async increaseTrafficDensity(delta = 10) {
    return this._post("/simulation/traffic/increase", { delta });
  }

  async dispatchEmergencyDemo() {
    return this._post("/demo/emergency");
  }

  async setHospitalAvailability(hospitalId: string, available: boolean) {
    return this._post("/hospital/availability", { hospital_id: hospitalId, available });
  }

  async getEvents(limit = 50) {
    const res = await fetch(`${API_BASE}/events?limit=${limit}`);
    return res.json();
  }

  async getEmergencies() {
    const res = await fetch(`${API_BASE}/emergencies`);
    return res.json();
  }

  exportCsvUrl() {
    return `${API_BASE}/export/csv`;
  }
}

export const simulationService = new SimulationService();
export default simulationService;
