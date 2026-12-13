// FinalAI — Main Application
// Clean, uncluttered default simulation view with "Choose What to See" layer controls.

import React, { useState, useEffect, useCallback, useRef } from "react";
import { SlidersHorizontal, Eye, Map as MapIcon, LayoutDashboard, Plus, Gauge } from "lucide-react";
import RoadMap, { type SelectedEdgePair, type ViewLayers } from "./components/RoadMap";
import ControlPanel from "./components/ControlPanel";
import StatusPanel from "./components/StatusPanel";
import SystemInsights from "./components/SystemInsights";
import InspectorDrawer from "./components/InspectorDrawer";
import DemoToolbar from "./components/DemoToolbar";
import MapLegend from "./components/MapLegend";
import DashboardView from "./components/DashboardView";
import simulationService from "./services/api";
import type { SimulationState } from "./types/simulation";
import "./App.css";

const DEFAULT_STATE: SimulationState = {
  status: "idle",
  sim_time: 0,
  tick: 0,
  control_mode: "adaptive",
  speed_multiplier: 1.0,
  vehicles: [],
  signals: {},
  emergency: { active: null, total_emergencies: 0 },
  ambulance: null,
  ambulance_placed: false,
  analytics: {
    total_vehicles: 0,
    avg_speed: 0,
    avg_wait_time: 0,
    throughput: 0,
    inadequate_nodes_count: 0,
    queue_spillover_pct: 0,
    overall_congestion: 0,
    congestion_label: "LOW",
    intersection_congestion: {},
    edge_vehicle_counts: {},
    edge_telemetry: {},
  },
  camera_telemetry: {},
  graph: null,
};

const JUNCTION_CYCLE = ["J1", "J2", "J3", "J4", "J5"];

const App: React.FC = () => {
  const [simState, setSimState] = useState<SimulationState>(DEFAULT_STATE);
  const [connected, setConnected] = useState(false);
  const [placementMode, setPlacementMode] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [densityIndex, setDensityIndex] = useState(0);

  // Visual inspection & progressive disclosure states
  const [activeTab, setActiveTab] = useState<"simulation" | "dashboard">("simulation");
  const [roadWidthScale, setRoadWidthScale] = useState(1.0);
  const [layers, setLayers] = useState<ViewLayers>({
    cameras: true,
    detectionLabels: false,
    signalTimers: true,
    sharedLaneDetails: false,
    kpisBar: false,
  });
  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<SelectedEdgePair | null>(null);

  const stateRef = useRef(simState);
  stateRef.current = simState;

  const toast = useCallback((msg: string, duration = 3000) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), duration);
  }, []);

  useEffect(() => {
    simulationService.connect(
      state => {
        setSimState(state);
        setConnected(true);
        if (state.ambulance_placed && placementMode) {
          setPlacementMode(false);
        }
      },
      err => {
        setConnected(false);
        console.error(err);
      }
    );
    return () => simulationService.disconnect();
  }, []); // eslint-disable-line

  const handleStart = useCallback(async () => {
    try {
      if (simState.status === "paused") await simulationService.resumeSimulation();
      else await simulationService.startSimulation();
    } catch {
      toast("⚠ Could not connect to backend");
    }
  }, [simState.status, toast]);

  const handlePause = useCallback(async () => {
    try {
      await simulationService.pauseSimulation();
    } catch {
      toast("⚠ Could not pause");
    }
  }, [toast]);

  const handlePauseResume = useCallback(async () => {
    if (simState.status === "running") {
      await handlePause();
    } else {
      await handleStart();
    }
  }, [simState.status, handlePause, handleStart]);

  const handleAddAmbulance = useCallback(() => {
    if (simState.status === "idle") {
      simulationService.startSimulation().catch(() => {});
    }
    setPlacementMode(true);
    toast("🚑 Click anywhere on a road to place the ambulance. Press Esc to cancel.");
  }, [simState.status, toast]);

  const handleCancelPlacement = useCallback(() => {
    setPlacementMode(false);
    toast("Placement cancelled.");
  }, [toast]);

  const handleRoadClick = useCallback(
    async (x: number, y: number) => {
      if (!placementMode) return;
      try {
        const result = await simulationService.placeAmbulance(x, y);
        if (result.success) {
          setPlacementMode(false);
          toast(`✅ ${result.message}`);
        } else {
          toast(`⚠ ${result.message}`);
        }
      } catch {
        toast("⚠ Failed to place ambulance. Is the server running?");
      }
    },
    [placementMode, toast]
  );

  const handleSOS = useCallback(async () => {
    try {
      const result = await simulationService.triggerSOS();
      if (result.success) {
        toast(`🚨 ${result.message}`, 5000);
      } else {
        toast(`⚠ ${result.message}`);
      }
    } catch {
      toast("⚠ SOS failed. Is the server running?");
    }
  }, [toast]);

  const handleReset = useCallback(async () => {
    setPlacementMode(false);
    setDensityIndex(0);
    try {
      await simulationService.resetSimulation();
      toast("🔄 Simulation reset.");
    } catch {
      toast("⚠ Reset failed.");
    }
  }, [toast]);

  const handleAutoDemo = useCallback(async () => {
    setPlacementMode(false);
    toast("🎬 Starting automatic demo...", 4000);
    try {
      const result = await simulationService.autoDemo();
      if (result.success) {
        toast(`🚀 Auto demo running: ${result.message}`, 5000);
      } else {
        toast(`⚠ Demo: ${result.message}`);
      }
    } catch {
      toast("⚠ Demo failed.");
    }
  }, [toast]);

  const handleModeSwitch = useCallback(
    async (mode: "adaptive" | "fixed") => {
      try {
        await simulationService.setControlMode(mode);
        toast(
          mode === "fixed"
            ? "⚠ Switched to Legacy Fixed Mode (Static Shared 2-Lane Splits)"
            : "🤖 Switched to Hybrid AI Adaptive Mode (Camera-Driven Extensions)"
        );
      } catch {
        toast("⚠ Could not change signal mode");
      }
    },
    [toast]
  );

  const handleSpeedChange = useCallback(
    async (speed: number) => {
      try {
        await simulationService.setSpeed(speed);
        toast(`🐢 Simulation speed set to ${speed}x`, 2000);
      } catch {
        toast("⚠ Could not change playback speed");
      }
    },
    [toast]
  );

  const handleIncreaseTraffic = useCallback(async () => {
    try {
      const target = selectedNodeId || JUNCTION_CYCLE[densityIndex % JUNCTION_CYCLE.length];
      setDensityIndex(prev => prev + 1);
      const res = await simulationService.simulateBottleneck(target);
      if (res.success) {
        toast(`🚗 Added +${res.spawned} vehicles near ${target}`, 3500);
      } else {
        toast(`⚠ ${res.message}`);
      }
    } catch {
      toast("⚠ Could not increase traffic density");
    }
  }, [selectedNodeId, densityIndex, toast]);

  const handleSimulateBottleneck = useCallback(async () => {
    try {
      const target = selectedNodeId || "J5";
      const res = await simulationService.simulateBottleneck(target);
      if (res.success) {
        setSelectedEdge(null);
        setSelectedNodeId(target);
        setLayers(prev => ({ ...prev, sharedLaneDetails: true, kpisBar: true }));
        toast(`🚧 Spawned ${res.spawned} vehicles approaching ${target} shared 2-lane signals`, 4000);
      }
    } catch {
      toast("⚠ Failed to simulate bottleneck");
    }
  }, [selectedNodeId, toast]);

  const handleDispatchEmergency = useCallback(async () => {
    try {
      const res = await simulationService.dispatchEmergencyDemo();
      if (res.success) {
        toast(`🚨 ${res.message}`, 5000);
      } else {
        toast(`⚠ ${res.message}`);
      }
    } catch {
      toast("⚠ Emergency dispatch failed");
    }
  }, [toast]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (placementMode) handleCancelPlacement();
        else if (layersMenuOpen) setLayersMenuOpen(false);
        else if (legendOpen) setLegendOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [placementMode, layersMenuOpen, legendOpen, handleCancelPlacement]);

  const toggleLayer = (key: keyof ViewLayers) => {
    setLayers(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const controlMode = simState.control_mode ?? "adaptive";
  const currentSpeed = simState.speed_multiplier ?? 1.0;
  const inadequateCount = simState.analytics?.inadequate_nodes_count ?? 0;
  const avgWait = simState.analytics?.avg_wait_time ?? 0;
  const throughput = simState.analytics?.throughput ?? 0;
  const spilloverPct = simState.analytics?.queue_spillover_pct ?? 0;
  const totalSensedLive = Object.values(simState.camera_telemetry ?? {}).reduce(
    (s, n) => s + (n.live_in_fov ?? 0),
    0
  );

  const showKpiStrip = layers.kpisBar || controlMode === "fixed" || inadequateCount > 0;
  const showEmergencyBar = simState.ambulance_placed || !!simState.emergency?.active;
  const hasSelection = Boolean(selectedNodeId || selectedEdge);

  return (
    <div style={{
      height: "100vh",
      width: "100vw",
      display: "flex",
      flexDirection: "column",
      background: "#0D1520",
      color: "#C0D0E0",
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
      overflow: "hidden",
    }}>
      {/* ── Clean Top Bar ── */}
      <div style={{
        display: "flex",
        alignItems: "center",
        padding: "7px 14px",
        borderBottom: "1px solid #1A2A3A",
        background: "#0A1018",
        flexShrink: 0,
        gap: 10,
        flexWrap: "wrap",
        position: "relative",
        zIndex: 60,
      }}>
        <div style={{
          fontSize: 16, fontWeight: 900, color: "#00FF88",
          letterSpacing: 2, textShadow: "0 0 10px #00FF8844",
        }}>
          FINAL<span style={{ color: "#4AC8FF" }}>AI</span>
        </div>

        {/* Workspace Tab Switch: Live Simulation vs Dashboard */}
        <div style={{
          display: "flex",
          background: "#070C13",
          border: "1px solid #1E2E42",
          borderRadius: 7,
          padding: 2,
          gap: 3,
        }}>
          <button
            onClick={() => setActiveTab("simulation")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "4px 10px",
              borderRadius: 5,
              border: "none",
              fontSize: 10,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
              background: activeTab === "simulation" ? "#0C2D48" : "transparent",
              color: activeTab === "simulation" ? "#7DD3FC" : "#64748B",
            }}
          >
            <MapIcon size={12} />
            Live Simulation
          </button>
          <button
            onClick={() => setActiveTab("dashboard")}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "4px 10px",
              borderRadius: 5,
              border: "none",
              fontSize: 10,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
              background: activeTab === "dashboard" ? "#0C2D48" : "transparent",
              color: activeTab === "dashboard" ? "#7DD3FC" : "#64748B",
            }}
          >
            <LayoutDashboard size={12} />
            Dashboard
          </button>
        </div>

        {/* Mode Switch */}
        <div style={{
          display: "flex",
          background: "#070C13",
          border: "1px solid #1E2E42",
          borderRadius: 7,
          padding: 2,
          gap: 3,
        }}>
          <button
            onClick={() => handleModeSwitch("adaptive")}
            style={{
              padding: "4px 10px",
              borderRadius: 5,
              border: "none",
              fontSize: 10,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
              background: controlMode === "adaptive" ? "#064E3B" : "transparent",
              color: controlMode === "adaptive" ? "#6EE7B7" : "#64748B",
            }}
          >
            AI Adaptive Signals
          </button>
          <button
            onClick={() => handleModeSwitch("fixed")}
            style={{
              padding: "4px 10px",
              borderRadius: 5,
              border: "none",
              fontSize: 10,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
              background: controlMode === "fixed" ? "#7C2D12" : "transparent",
              color: controlMode === "fixed" ? "#FDBA74" : "#64748B",
            }}
          >
            Fixed Baseline
          </button>
        </div>

        {/* Quick Traffic Density Button */}
        <button
          onClick={handleIncreaseTraffic}
          title="Spawn more vehicles across road segments"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 5,
            padding: "5px 10px",
            borderRadius: 6,
            background: "#132A1E",
            border: "1px solid #1F5138",
            color: "#6EE7B7",
            fontSize: 10,
            fontWeight: 700,
            cursor: "pointer",
            fontFamily: "inherit",
          }}
        >
          <Plus size={12} />
          Traffic Density
        </button>

        {/* Quick Speed Presets (0.5x Slow Motion vs 1x Normal) */}
        <div style={{
          display: "flex",
          alignItems: "center",
          background: "#070C13",
          border: "1px solid #1E2E42",
          borderRadius: 7,
          padding: 2,
          gap: 2,
        }}>
          <span style={{ display: "flex", alignItems: "center", gap: 3, padding: "0 6px", fontSize: 9, color: "#64748B" }}>
            <Gauge size={11} />
            SPD
          </span>
          {[0.5, 1.0].map(spd => (
            <button
              key={spd}
              onClick={() => handleSpeedChange(spd)}
              style={{
                padding: "3px 7px",
                borderRadius: 5,
                border: "none",
                fontSize: 9.5,
                fontWeight: 700,
                cursor: "pointer",
                fontFamily: "inherit",
                background: Math.abs(currentSpeed - spd) < 0.05 ? "#1E3A5F" : "transparent",
                color: Math.abs(currentSpeed - spd) < 0.05 ? "#7DD3FC" : "#64748B",
              }}
            >
              {spd}x
            </button>
          ))}
        </div>

        {/* Choose What to See Popover Trigger */}
        <div style={{ position: "relative" }}>
          <button
            onClick={() => setLayersMenuOpen(v => !v)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              padding: "5px 11px",
              borderRadius: 6,
              background: layersMenuOpen ? "#0C2D48" : "#0F1A28",
              border: `1px solid ${layersMenuOpen ? "#38BDF8" : "#243850"}`,
              color: "#7DD3FC",
              fontSize: 10,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            <SlidersHorizontal size={12} />
            Choose What to See
          </button>

          {layersMenuOpen && (
            <div style={{
              position: "absolute",
              top: "calc(100% + 6px)",
              left: 0,
              width: 280,
              background: "rgba(8, 15, 25, 0.98)",
              border: "1px solid #243B55",
              borderRadius: 10,
              padding: 12,
              boxShadow: "0 14px 36px rgba(0,0,0,0.7)",
              display: "flex",
              flexDirection: "column",
              gap: 8,
              zIndex: 100,
            }}>
              <div style={{ fontSize: 9.5, fontWeight: 800, color: "#64748B", letterSpacing: 0.7 }}>
                DISPLAY LAYERS
              </div>

              {(
                [
                  ["cameras", "AI Cameras & FOV Cones", "Show stop-line cameras & vehicle scan boxes"],
                  ["signalTimers", "Signal Timers & +AI Cue", "Show live phase countdowns at intersections"],
                  ["detectionLabels", "Vehicle ID & % Labels", "Show CAR #ID • 98% & CAM node pills"],
                  ["sharedLaneDetails", "Shared 2-Lane Brackets", "Show coupled 2-lane brackets & ↑/↑→ arrows"],
                  ["kpisBar", "Comparison KPI Strip", "Show Avg Wait, Throughput & Spillover bar"],
                ] as const
              ).map(([key, title, desc]) => (
                <label
                  key={key}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 8,
                    cursor: "pointer",
                    padding: "4px 6px",
                    borderRadius: 5,
                    background: layers[key] ? "rgba(14, 116, 144, 0.14)" : "transparent",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={() => toggleLayer(key)}
                    style={{ marginTop: 2, accentColor: "#38BDF8", cursor: "pointer" }}
                  />
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: "#E2E8F0" }}>{title}</div>
                    <div style={{ fontSize: 8.5, color: "#64748B", marginTop: 1 }}>{desc}</div>
                  </div>
                </label>
              ))}

              <hr style={{ border: "none", borderTop: "1px solid #1E2E42", margin: "2px 0" }} />

              <div style={{ fontSize: 9.5, fontWeight: 800, color: "#64748B", letterSpacing: 0.7 }}>
                INSPECT SPECIFIC INTERSECTION
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                {JUNCTION_CYCLE.map(nid => (
                  <button
                    key={nid}
                    onClick={() => {
                      setSelectedEdge(null);
                      setSelectedNodeId(nid);
                      setLayersMenuOpen(false);
                    }}
                    style={{
                      flex: 1,
                      padding: "4px 0",
                      borderRadius: 4,
                      fontSize: 10,
                      fontWeight: 700,
                      cursor: "pointer",
                      background: selectedNodeId === nid ? "#0C2D48" : "#0F172A",
                      border: `1px solid ${selectedNodeId === nid ? "#38BDF8" : "#243850"}`,
                      color: selectedNodeId === nid ? "#7DD3FC" : "#94A3B8",
                    }}
                  >
                    {nid}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Compact Telemetry Summary */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 10, color: "#94A3B8" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <Eye size={12} color="#00FFAA" />
            In FOV: <b style={{ color: "#00FFAA" }}>{totalSensedLive}</b>
          </span>
          <span>
            Wait: <b style={{ color: avgWait > 8 ? "#FBBF24" : "#38BDF8" }}>{avgWait.toFixed(1)}s</b>
          </span>
        </div>

        {/* Connection + Clock */}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{
            width: 7, height: 7, borderRadius: "50%",
            background: connected ? "#00FF88" : "#FF3B3B",
            boxShadow: connected ? "0 0 6px #00FF88" : "0 0 6px #FF3B3B",
          }} />
          <span style={{ fontSize: 9, color: connected ? "#00CC55" : "#CC3333" }}>
            {connected ? "LIVE" : "OFFLINE"}
          </span>
          <span style={{ fontSize: 9, color: "#475569" }}>
            T+{Math.floor(simState.sim_time)}s
          </span>
        </div>
      </div>

      {/* ── Optional Live Comparison KPI Strip ── */}
      {showKpiStrip && (
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "5px 14px",
          background: "#070E17",
          borderBottom: "1px solid #162436",
          flexShrink: 0,
          flexWrap: "wrap",
        }}>
          <div style={kpiPillStyle}>
            <span style={kpiLbl}>MODE</span>
            <span style={{ ...kpiVal, color: controlMode === "fixed" ? "#FB923C" : "#34D399" }}>
              {controlMode === "fixed" ? "LEGACY FIXED" : "HYBRID AI ADAPTIVE"}
            </span>
          </div>
          <div style={kpiPillStyle}>
            <span style={kpiLbl}>AVG WAIT</span>
            <span style={{ ...kpiVal, color: avgWait > 8 ? "#FBBF24" : "#38BDF8" }}>
              {avgWait.toFixed(1)}s
            </span>
          </div>
          <div style={kpiPillStyle}>
            <span style={kpiLbl}>THROUGHPUT</span>
            <span style={{ ...kpiVal, color: "#34D399" }}>{throughput} veh</span>
          </div>
          <div style={{
            ...kpiPillStyle,
            borderColor: inadequateCount > 0 ? "#EA580C" : "#16304B",
            background: inadequateCount > 0 ? "#2A1004" : "#08121E",
          }}>
            <span style={kpiLbl}>INADEQUATE NODES</span>
            <span style={{ ...kpiVal, color: inadequateCount > 0 ? "#FB923C" : "#34D399" }}>
              {inadequateCount}
            </span>
          </div>
          <div style={kpiPillStyle}>
            <span style={kpiLbl}>QUEUE SPILLOVER</span>
            <span style={{ ...kpiVal, color: spilloverPct > 30 ? "#FB923C" : "#CBD5E1" }}>
              {spilloverPct.toFixed(0)}%
            </span>
          </div>
        </div>
      )}

      {/* ── Main workspace ── */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", minHeight: 0 }}>
        {/* Left: Core Primary Controls */}
        <ControlPanel
          state={simState}
          placementMode={placementMode}
          onStart={handleStart}
          onPause={handlePause}
          onAddAmbulance={handleAddAmbulance}
          onSOS={handleSOS}
          onReset={handleReset}
          onAutoDemo={handleAutoDemo}
          onCancelPlacement={handleCancelPlacement}
          onIncreaseTraffic={handleIncreaseTraffic}
          onSpeedChange={handleSpeedChange}
        />

        {/* Center / Right Content based on Active Tab */}
        {activeTab === "dashboard" ? (
          <DashboardView
            state={simState}
            onInspectNodeOnMap={nodeId => {
              setSelectedEdge(null);
              setSelectedNodeId(nodeId);
              setActiveTab("simulation");
            }}
            onToast={toast}
          />
        ) : (
          <>
            {/* Center: Spacious Simulation Map + Collapsed Secondary Drawers */}
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
              <div style={{ flex: 1, minHeight: 0, overflow: "hidden", position: "relative" }}>
                <RoadMap
                  vehicles={simState.vehicles}
                  signals={simState.signals}
                  emergency={simState.emergency}
                  cameraTelemetry={simState.camera_telemetry}
                  placementMode={placementMode}
                  roadWidthScale={roadWidthScale}
                  layers={layers}
                  selectedNodeId={selectedNodeId}
                  selectedEdge={selectedEdge}
                  onRoadClick={handleRoadClick}
                  onSelectNode={setSelectedNodeId}
                  onSelectEdge={setSelectedEdge}
                />
                <MapLegend open={legendOpen} onClose={() => setLegendOpen(false)} />
              </div>

              {/* Emergency Progress Strip appears smoothly when an ambulance/emergency is active */}
              {showEmergencyBar && <StatusPanel state={simState} />}

              {/* Presentation & Bottleneck Tools */}
              <DemoToolbar
                state={simState}
                roadWidthScale={roadWidthScale}
                showAiDetections={layers.cameras}
                legendOpen={legendOpen}
                onRoadWidthChange={setRoadWidthScale}
                onToggleAiDetections={() => toggleLayer("cameras")}
                onToggleLegend={() => setLegendOpen(v => !v)}
                onSimulateBottleneck={handleSimulateBottleneck}
                onDispatchEmergency={handleDispatchEmergency}
                onReset={handleReset}
                onPauseResume={handlePauseResume}
                onSpeedChange={handleSpeedChange}
              />

              {/* System Insights */}
              <SystemInsights state={simState} />
            </div>

            {/* Right: On-Demand Node / Edge Inspector Drawer (shown when a junction/road is selected) */}
            {hasSelection && (
              <InspectorDrawer
                state={simState}
                selectedNodeId={selectedNodeId}
                selectedEdge={selectedEdge}
                onSelectNode={id => {
                  setSelectedEdge(null);
                  setSelectedNodeId(id);
                }}
                onClose={() => {
                  setSelectedNodeId(null);
                  setSelectedEdge(null);
                }}
              />
            )}
          </>
        )}
      </div>

      {toastMsg && (
        <div style={{
          position: "fixed", bottom: 20, left: "50%",
          transform: "translateX(-50%)",
          background: "#0D2040", border: "1px solid #2A4060",
          color: "#88BBDD", padding: "10px 18px",
          borderRadius: 8, fontSize: 12, fontWeight: 600,
          boxShadow: "0 4px 20px #00000080",
          animation: "fadeIn 0.2s ease",
          maxWidth: 520, textAlign: "center",
          zIndex: 9999,
        }}>
          {toastMsg}
        </div>
      )}

      {!connected && (
        <div style={{
          position: "fixed", top: 44, right: 16,
          background: "#200000", border: "1px solid #CC3333",
          color: "#FF6666", padding: "8px 14px",
          borderRadius: 6, fontSize: 11, zIndex: 9000,
        }}>
          ⚠ Connecting to backend... (on Render Free tier, initial wake-up takes ~30–50s)
        </div>
      )}
    </div>
  );
};

const kpiPillStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 5,
  padding: "2px 8px",
  borderRadius: 5,
  background: "#08121E",
  border: "1px solid #16304B",
};

const kpiLbl: React.CSSProperties = {
  fontSize: 8.5,
  color: "#64748B",
  fontWeight: 700,
};

const kpiVal: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 800,
};

export default App;