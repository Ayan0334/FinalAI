// FinalAI — Clean, User-Friendly Primary Control Sidebar

import React from "react";
import { Play, Pause, Truck, AlertTriangle, RotateCcw, Zap, PlusCircle } from "lucide-react";
import type { SimulationState } from "../types/simulation";

interface Props {
  state: SimulationState;
  placementMode: boolean;
  onStart: () => void;
  onPause: () => void;
  onIncreaseTraffic: () => void;
  onSpeedChange: (speed: number) => void;
  onAddAmbulance: () => void;
  onSOS: () => void;
  onReset: () => void;
  onAutoDemo: () => void;
  onCancelPlacement: () => void;
}

const ControlPanel: React.FC<Props> = ({
  state,
  placementMode,
  onStart,
  onPause,
  onIncreaseTraffic,
  onSpeedChange,
  onAddAmbulance,
  onSOS,
  onReset,
  onAutoDemo,
  onCancelPlacement,
}) => {
  const isRunning = state.status === "running";
  const isPaused = state.status === "paused";
  const hasAmb = state.ambulance_placed;
  const hasActive = !!state.emergency?.active && !state.emergency.active.cancelled;
  const arrived = state.emergency?.active?.stage === "Hospital Reached";
  const speed = state.speed_multiplier ?? 1.0;
  const vehCount = state.analytics?.total_vehicles ?? 0;
  const maxTraffic = (state.target_vehicle_count ?? 24) >= 64;

  return (
    <div style={{
      display: "flex",
      flexDirection: "column",
      gap: 10,
      padding: "14px 12px",
      background: "linear-gradient(180deg, #0C1522 0%, #0F1A29 100%)",
      borderRight: "1px solid #1C2B3D",
      width: 218,
      flexShrink: 0,
      overflowY: "auto",
    }}>
      {/* Section 1: Simulation & Traffic */}
      <div style={sectionLabelStyle}>SIMULATION</div>

      <button
        onClick={isRunning ? onPause : onStart}
        style={{
          ...btnStyle,
          background: isRunning ? "#1A3224" : "#064E3B",
          border: `1px solid ${isRunning ? "#10B981" : "#34D399"}`,
          color: "#6EE7B7",
        }}
      >
        {isRunning ? <Pause size={14} /> : <Play size={14} />}
        {isRunning ? "PAUSE" : isPaused ? "RESUME" : "START SIMULATION"}
      </button>

      {/* Increase Traffic Density Button */}
      <button
        onClick={onIncreaseTraffic}
        disabled={maxTraffic}
        title="Add +10 vehicles across the road network"
        style={{
          ...btnStyle,
          background: maxTraffic ? "#0F172A" : "#0C2D48",
          border: `1px solid ${maxTraffic ? "#1E293B" : "#38BDF8"}`,
          color: maxTraffic ? "#475569" : "#7DD3FC",
          opacity: maxTraffic ? 0.6 : 1,
        }}
      >
        <PlusCircle size={14} />
        {maxTraffic ? "MAX DENSITY (64)" : "+ INCREASE TRAFFIC"}
      </button>

      {/* Speed Selector */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span style={{ fontSize: 9.5, color: "#64748B", fontWeight: 700 }}>SPEED</span>
        <div style={{
          display: "flex",
          flex: 1,
          background: "#070C13",
          border: "1px solid #1A293B",
          borderRadius: 6,
          padding: 2,
          gap: 2,
        }}>
          {[0.5, 1.0, 2.0].map(sp => {
            const active = Math.abs(speed - sp) < 0.05;
            return (
              <button
                key={sp}
                onClick={() => onSpeedChange(sp)}
                style={{
                  flex: 1,
                  padding: "4px 0",
                  borderRadius: 4,
                  border: "none",
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  background: active ? "#1E40AF" : "transparent",
                  color: active ? "#FFFFFF" : "#64748B",
                }}
              >
                {sp === 1 ? "1x" : `${sp}x`}
              </button>
            );
          })}
        </div>
      </div>

      <hr style={{ border: "none", borderTop: "1px solid #1A2838", margin: "2px 0" }} />

      {/* Section 2: Emergency Green Corridor */}
      <div style={sectionLabelStyle}>EMERGENCY CORRIDOR</div>

      {placementMode ? (
        <button
          onClick={onCancelPlacement}
          style={{
            ...btnStyle,
            background: "#3B1800",
            border: "1px solid #F97316",
            color: "#FDBA74",
          }}
        >
          ✕ CANCEL PLACEMENT
        </button>
      ) : (
        <button
          onClick={onAddAmbulance}
          disabled={hasActive && !arrived}
          style={{
            ...btnStyle,
            background: hasAmb ? "#122438" : "#0E1926",
            border: `1px solid ${hasAmb ? "#38BDF8" : "#27415C"}`,
            color: hasAmb ? "#7DD3FC" : "#93C5FD",
            opacity: hasActive && !arrived ? 0.45 : 1,
          }}
        >
          <Truck size={14} />
          {hasAmb ? "REPOSITION AMB." : "ADD AMBULANCE"}
        </button>
      )}

      <button
        onClick={onSOS}
        disabled={!hasAmb || hasActive}
        style={{
          ...btnStyle,
          background: hasAmb && !hasActive ? "#7F1D1D" : "#181018",
          border: `1px solid ${hasAmb && !hasActive ? "#EF4444" : "#3B1824"}`,
          color: hasAmb && !hasActive ? "#FCA5A5" : "#6B3344",
          fontWeight: 800,
          opacity: !hasAmb || hasActive ? 0.45 : 1,
          animation: hasAmb && !hasActive ? "sosPulse 2s infinite" : "none",
        }}
      >
        <AlertTriangle size={14} />
        SOS — GREEN CORRIDOR
      </button>

      <button
        onClick={onAutoDemo}
        style={{
          ...btnStyle,
          background: "linear-gradient(135deg, #0D1E3A, #162B52)",
          border: "1px solid #3B82F6",
          color: "#93C5FD",
          fontSize: 10,
        }}
      >
        <Zap size={12} />
        WATCH AUTO DEMO
      </button>

      <button
        onClick={onReset}
        style={{
          ...btnStyle,
          background: "#111824",
          border: "1px solid #283548",
          color: "#94A3B8",
        }}
      >
        <RotateCcw size={13} />
        RESET
      </button>

      {/* Live Status Card */}
      <div style={{
        marginTop: "auto",
        padding: "10px 11px",
        background: "#08101A",
        borderRadius: 8,
        border: "1px solid #1A293B",
        display: "flex",
        flexDirection: "column",
        gap: 5,
        fontSize: 10.5,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748B" }}>Status</span>
          <span style={{
            color: isRunning ? "#34D399" : isPaused ? "#FBBF24" : "#94A3B8",
            fontWeight: 800,
          }}>
            {state.status.toUpperCase()}
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748B" }}>Vehicles</span>
          <span style={{ color: "#E2E8F0", fontWeight: 700 }}>{vehCount}</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748B" }}>Density</span>
          <span style={{
            fontWeight: 800,
            color:
              {
                LOW: "#34D399",
                MODERATE: "#FBBF24",
                HIGH: "#FB923C",
                SEVERE: "#EF4444",
              }[state.analytics?.congestion_label ?? "LOW"] ?? "#94A3B8",
          }}>
            {state.analytics?.congestion_label ?? "LOW"}
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <span style={{ color: "#64748B" }}>Avg Wait</span>
          <span style={{ color: "#7DD3FC", fontWeight: 700 }}>
            {(state.analytics?.avg_wait_time ?? 0).toFixed(1)}s
          </span>
        </div>
      </div>

      <style>{`
        @keyframes sosPulse {
          0%, 100% { box-shadow: 0 0 6px #FF3B3B55; }
          50% { box-shadow: 0 0 18px #FF3B3BAA; }
        }
      `}</style>
    </div>
  );
};

const sectionLabelStyle: React.CSSProperties = {
  fontSize: 9.5,
  fontWeight: 800,
  color: "#64748B",
  letterSpacing: 0.9,
};

const btnStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
  padding: "9px 10px",
  borderRadius: 8,
  cursor: "pointer",
  fontSize: 10.5,
  fontWeight: 700,
  fontFamily: "inherit",
  letterSpacing: 0.4,
  transition: "all 0.15s",
  width: "100%",
};

export default ControlPanel;
