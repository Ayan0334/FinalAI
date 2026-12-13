// FinalAI — Status Panel (live emergency indicators)

import React from "react";
import type { SimulationState, EmergencyStage } from "../types/simulation";

const STAGES: EmergencyStage[] = [
  "SOS Received",
  "Finding Nearest Hospital",
  "Calculating Route",
  "Coordinating Signals",
  "Green Corridor Active",
  "Ambulance En Route",
  "Hospital Reached",
];

interface Props {
  state: SimulationState;
}

const StatusPanel: React.FC<Props> = ({ state }) => {
  const em   = state.emergency?.active;
  const amb  = state.ambulance;
  const analytics = state.analytics;

  const currentStageIdx = em
    ? STAGES.indexOf(em.stage as EmergencyStage)
    : -1;

  const arrived = em?.stage === "Hospital Reached";
  const failed  = em?.stage === "Emergency Failed" || em?.stage === "Emergency Cancelled";

  return (
    <div style={{
      background: "#0D1520",
      borderTop: "1px solid #1E2A3A",
      padding: "10px 16px",
      display: "flex", gap: 20, flexWrap: "wrap",
      alignItems: "flex-start",
      fontSize: 11,
    }}>
      {/* Ambulance info */}
      <div style={cardStyle}>
        <div style={labelStyle}>🚑 AMBULANCE</div>
        <div style={{ color: amb ? "#4AC8FF" : "#3A5060", fontWeight: 700 }}>
          {amb ? `${amb.id} — ${Math.round(amb.speed)} px/s` : "Not placed"}
        </div>
      </div>

      {/* Hospital */}
      <div style={cardStyle}>
        <div style={labelStyle}>🏥 DESTINATION</div>
        <div style={{ color: em?.hospital_id ? "#00FF88" : "#3A5060", fontWeight: 700 }}>
          {em?.hospital_name || "—"}
        </div>
      </div>

      {/* ETA */}
      <div style={cardStyle}>
        <div style={labelStyle}>⏱ ETA</div>
        <div style={{ color: "#FFD700", fontWeight: 700, fontSize: 13 }}>
          {em && !arrived && !failed
            ? `${Math.max(0, Math.round(em.eta_seconds))}s`
            : "—"}
        </div>
      </div>

      {/* Progress stages */}
      {em && !failed && (
        <div style={{ flex: 1, minWidth: 340 }}>
          <div style={labelStyle}>📍 EMERGENCY PROGRESS</div>
          <div style={{ display: "flex", gap: 3, marginTop: 4, flexWrap: "wrap" }}>
            {STAGES.map((stage, i) => {
              const done   = i < currentStageIdx || arrived;
              const active = i === currentStageIdx && !arrived;
              return (
                <div key={stage} style={{
                  padding: "3px 7px", borderRadius: 4,
                  fontSize: 9, fontWeight: 700,
                  background: done   ? "#003820" :
                               active ? "#002040" : "#0A1018",
                  border: `1px solid ${done   ? "#00CC55" :
                                        active ? "#4AC8FF" : "#1E2A3A"}`,
                  color: done   ? "#00FF88" :
                          active ? "#4AC8FF" : "#2A3A4A",
                  transition: "all 0.3s",
                  position: "relative",
                }}>
                  {done && <span style={{ marginRight: 3 }}>✓</span>}
                  {active && <span style={{ marginRight: 3 }}>►</span>}
                  {stage}
                </div>
              );
            })}
          </div>
          {arrived && (
            <div style={{
              marginTop: 6, padding: "6px 10px", borderRadius: 5,
              background: "#001500", border: "1px solid #00FF88",
              color: "#00FF88", fontWeight: 700, fontSize: 10,
            }}>
              ✅ MISSION COMPLETE — {em.completion_message}
            </div>
          )}
        </div>
      )}

      {/* Quick stats */}
      <div style={cardStyle}>
        <div style={labelStyle}>📊 TRAFFIC</div>
        <div style={{ color: "#88AABB" }}>
          {analytics?.total_vehicles ?? 0} vehicles •{" "}
          <span style={{
            color: { LOW:"#00FF88",MODERATE:"#FFD700",HIGH:"#FF8800",SEVERE:"#FF3B3B" }[
              analytics?.congestion_label ?? "LOW"
            ] ?? "#888",
          }}>
            {analytics?.congestion_label ?? "—"}
          </span>
        </div>
        {em && (
          <div style={{ color: "#556677", marginTop: 2 }}>
            Intersections: {em.intersections_cleared.length} •
            Signal activations: {em.signal_activations}
          </div>
        )}
      </div>
    </div>
  );
};

const cardStyle: React.CSSProperties = {
  padding: "6px 10px",
  background: "#0A1018", borderRadius: 6,
  border: "1px solid #1A2530",
  minWidth: 110,
};
const labelStyle: React.CSSProperties = {
  color: "#445566", fontSize: 9, fontWeight: 700,
  letterSpacing: 0.8, marginBottom: 3,
};

export default StatusPanel;
