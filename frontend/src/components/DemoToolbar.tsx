// FinalAI — Collapsible Demo & Presentation Controls Toolbar

import React, { useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Siren,
  Layers,
  Eye,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  AlertOctagon,
} from "lucide-react";
import type { SimulationState } from "../types/simulation";

interface Props {
  state: SimulationState;
  roadWidthScale: number;
  showAiDetections: boolean;
  legendOpen: boolean;
  onRoadWidthChange: (val: number) => void;
  onToggleAiDetections: () => void;
  onToggleLegend: () => void;
  onSimulateBottleneck: () => void;
  onDispatchEmergency: () => void;
  onReset: () => void;
  onPauseResume: () => void;
  onSpeedChange: (speed: number) => void;
}

const DemoToolbar: React.FC<Props> = ({
  state,
  roadWidthScale,
  showAiDetections,
  legendOpen,
  onRoadWidthChange,
  onToggleAiDetections,
  onToggleLegend,
  onSimulateBottleneck,
  onDispatchEmergency,
  onReset,
  onPauseResume,
  onSpeedChange,
}) => {
  const [collapsed, setCollapsed] = useState(true);
  const isRunning = state.status === "running";
  const speed = state.speed_multiplier ?? 1.0;

  return (
    <div style={{
      background: "#080F18",
      borderTop: "1px solid #1A2A3C",
      padding: collapsed ? "4px 14px" : "7px 14px",
      display: "flex",
      flexDirection: "column",
      gap: 6,
      flexShrink: 0,
    }}>
      {/* Top toggle row */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <button
          onClick={() => setCollapsed(c => !c)}
          style={{
            background: "none",
            border: "none",
            color: "#7DD3FC",
            fontSize: 9.5,
            fontWeight: 800,
            letterSpacing: 0.8,
            display: "flex",
            alignItems: "center",
            gap: 5,
            cursor: "pointer",
          }}
        >
          <span>🎬 DEMO & PRESENTATION CONTROLS</span>
          {collapsed ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>

        {/* Always-accessible quick visual & legend toggles */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 9.5, color: "#94A3B8" }}>
            <Layers size={12} color="#38BDF8" />
            <span>Road Width ({roadWidthScale.toFixed(1)}x)</span>
            <input
              type="range"
              min={1.0}
              max={2.0}
              step={0.1}
              value={roadWidthScale}
              onChange={e => onRoadWidthChange(parseFloat(e.target.value))}
              style={{ width: 72, accentColor: "#38BDF8", cursor: "pointer" }}
            />
          </label>

          <button
            onClick={onToggleAiDetections}
            style={{
              ...chipBtnStyle,
              background: showAiDetections ? "#042F2E" : "#0F172A",
              borderColor: showAiDetections ? "#00FFAA" : "#243447",
              color: showAiDetections ? "#00FFAA" : "#64748B",
            }}
          >
            <Eye size={11} />
            Cameras {showAiDetections ? "ON" : "OFF"}
          </button>

          <button
            onClick={onToggleLegend}
            style={{
              ...chipBtnStyle,
              background: legendOpen ? "#0C2D48" : "#0F172A",
              borderColor: legendOpen ? "#38BDF8" : "#243447",
              color: legendOpen ? "#7DD3FC" : "#94A3B8",
            }}
          >
            <HelpCircle size={11} />
            ? Legend
          </button>
        </div>
      </div>

      {/* Collapsible Scenario + Playback Bar */}
      {!collapsed && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          {/* Scenario triggers */}
          <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
            <button
              onClick={onSimulateBottleneck}
              style={{
                ...actionBtnStyle,
                background: "#2B1405",
                borderColor: "#F97316",
                color: "#FDBA74",
              }}
            >
              <AlertOctagon size={12} />
              Simulate 2-Lane Bottleneck
            </button>

            <button
              onClick={onDispatchEmergency}
              style={{
                ...actionBtnStyle,
                background: "#2A0810",
                borderColor: "#EF4444",
                color: "#FCA5A5",
              }}
            >
              <Siren size={12} />
              Dispatch Emergency Ambulance
            </button>

            <button
              onClick={onReset}
              style={{
                ...actionBtnStyle,
                background: "#111927",
                borderColor: "#334155",
                color: "#94A3B8",
              }}
            >
              <RotateCcw size={11} />
              Reset Simulation
            </button>
          </div>

          {/* Playback + Speed controls */}
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              onClick={onPauseResume}
              style={{
                ...actionBtnStyle,
                background: isRunning ? "#1E293B" : "#052E16",
                borderColor: isRunning ? "#F59E0B" : "#10B981",
                color: isRunning ? "#FCD34D" : "#6EE7B7",
              }}
            >
              {isRunning ? <Pause size={11} /> : <Play size={11} />}
              {isRunning ? "Pause" : "Resume"}
            </button>

            <div style={{
              display: "flex",
              background: "#0B131E",
              border: "1px solid #1E2E42",
              borderRadius: 5,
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
                      padding: "3px 7px",
                      borderRadius: 4,
                      border: "none",
                      fontSize: 9.5,
                      fontWeight: 700,
                      cursor: "pointer",
                      background: active ? "#1D4ED8" : "transparent",
                      color: active ? "#FFFFFF" : "#64748B",
                    }}
                  >
                    {sp === 1 ? "1x" : `${sp}x`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const chipBtnStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 5,
  padding: "3px 8px",
  borderRadius: 5,
  border: "1px solid #243447",
  fontSize: 9.5,
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "inherit",
};

const actionBtnStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 5,
  padding: "5px 10px",
  borderRadius: 6,
  border: "1px solid",
  fontSize: 10,
  fontWeight: 700,
  cursor: "pointer",
  fontFamily: "inherit",
};

export default DemoToolbar;
