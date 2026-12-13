// FinalAI — System Insights (collapsed analytics panel)

import React, { useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Download } from "lucide-react";
import type { SimulationState } from "../types/simulation";
import simulationService from "../services/api";

interface Props {
  state: SimulationState;
}

const SystemInsights: React.FC<Props> = ({ state }) => {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<any[]>([]);
  const [emergencies, setEmergencies] = useState<any[]>([]);

  useEffect(() => {
    if (!open) return;
    let disposed = false;
    const refresh = async () => {
      try {
        const [nextEvents, nextEmergencies] = await Promise.all([
          simulationService.getEvents(30),
          simulationService.getEmergencies(),
        ]);
        if (!disposed) {
          setEvents(Array.isArray(nextEvents) ? nextEvents : []);
          setEmergencies(Array.isArray(nextEmergencies) ? nextEmergencies : []);
        }
      } catch {
        // Keep the last successful snapshot visible if an update fails.
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [open]);

  const analytics = state.analytics;
  const signals   = state.signals;

  const INTERSECTIONS = ["J1", "J2", "J3", "J4", "J5"];

  return (
    <div style={{
      background: "#0A1018",
      borderTop: "1px solid #1A2530",
    }}>
      {/* Toggle header */}
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          width: "100%", display: "flex", alignItems: "center",
          justifyContent: "space-between",
          padding: "8px 16px",
          background: "none", border: "none", cursor: "pointer",
          color: "#4A6A8A", fontSize: 10, fontWeight: 700,
          letterSpacing: 1,
        }}
      >
        <span>⚙ SYSTEM INSIGHTS</span>
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {open && (
        <div style={{ padding: "0 16px 14px", display: "flex", gap: 20, flexWrap: "wrap", fontSize: 10 }}>

          {/* Intersection congestion */}
          <div style={sectionStyle}>
            <div style={headStyle}>INTERSECTION STATUS</div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {["ID", "Congestion", "Phase", "Emergency"].map(h => (
                    <th key={h} style={thStyle}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {INTERSECTIONS.map(id => {
                  const cong = analytics?.intersection_congestion?.[id];
                  const ctrl = signals?.[id];
                  return (
                    <tr key={id}>
                      <td style={tdStyle}>{id}</td>
                      <td style={{ ...tdStyle, color: congColor(cong?.label) }}>
                        {cong?.label ?? "—"} ({(cong?.score * 100 || 0).toFixed(0)}%)
                      </td>
                      <td style={tdStyle}>
                        P{ctrl?.current_phase ?? 0} — {ctrl?.phase_state ?? "?"}
                      </td>
                      <td style={{ ...tdStyle, color: ctrl?.emergency_override ? "#00FF88" : "#334" }}>
                        {ctrl?.emergency_override ? "🟢 PRIORITY" : "Normal"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Hospital availability */}
          <div style={sectionStyle}>
            <div style={headStyle}>HOSPITALS</div>
            {["H1", "H2"].map(hid => {
              const node = state.graph?.nodes?.[hid];
              return (
                <div key={hid} style={{ marginBottom: 4, color: node?.available !== false ? "#00CC66" : "#CC3333" }}>
                  {hid}: {node?.label ?? hid} — {node?.available !== false ? "✅ Available" : "❌ Unavailable"}
                </div>
              );
            })}
          </div>

          {/* Vehicle breakdown */}
          <div style={sectionStyle}>
            <div style={headStyle}>VEHICLE COUNTS</div>
            <div style={{ color: "#7AABCC" }}>Total: {analytics?.total_vehicles ?? 0}</div>
            <div style={{ color: "#7AABCC" }}>Avg Speed: {analytics?.avg_speed ?? 0} px/s</div>
            <div style={{ color: analytics?.congestion_label === "LOW" ? "#00FF88" :
                           analytics?.congestion_label === "MODERATE" ? "#FFD700" :
                           analytics?.congestion_label === "HIGH" ? "#FF8800" : "#FF3B3B" }}>
              Overall: {analytics?.congestion_label ?? "—"}
            </div>
          </div>

          {/* Emergency history */}
          <div style={{ ...sectionStyle, flex: 2 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={headStyle}>EMERGENCY RECORDS</div>
              <a href={simulationService.exportCsvUrl()} download="emergency_records.csv"
                 style={{ color: "#4AC8FF", display: "flex", alignItems: "center", gap: 4 }}>
                <Download size={11} /> CSV
              </a>
            </div>
            {emergencies.length === 0 ? (
              <div style={{ color: "#334" }}>No records yet.</div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    {["ID", "Ambulance", "Hospital", "Distance", "Time", "Status"].map(h => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {emergencies.slice(0, 8).map(r => (
                    <tr key={r.id}>
                      <td style={tdStyle}>{r.id.slice(0, 10)}</td>
                      <td style={tdStyle}>{r.ambulance_id}</td>
                      <td style={tdStyle}>{r.hospital_id}</td>
                      <td style={tdStyle}>{Math.round(r.distance ?? 0)} px</td>
                      <td style={tdStyle}>{Math.round(r.travel_time ?? 0)}s</td>
                      <td style={{ ...tdStyle, color: r.status === "Completed" ? "#00CC66" : r.status === "In progress" ? "#FFD700" : "#CC3333" }}>
                        {r.status ?? (r.cancelled ? "Cancelled" : "Completed")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Event log */}
          <div style={{ ...sectionStyle, flex: 1, minWidth: 260 }}>
            <div style={headStyle}>EVENT LOG</div>
            <div style={{ maxHeight: 140, overflowY: "auto" }}>
              {events.length === 0 ? (
                <div style={{ color: "#334" }}>No events yet.</div>
              ) : events.map(ev => (
                <div key={ev.id} style={{
                  padding: "2px 0", borderBottom: "1px solid #1A2530", color: "#5A7A8A",
                }}>
                  <span style={{ color: "#3A6070" }}>{new Date(ev.ts * 1000).toLocaleTimeString()}</span>{" "}
                  <span style={{ color: "#2A5090" }}>[{ev.event_type}]</span>{" "}
                  {ev.description}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function congColor(label?: string) {
  return { LOW:"#00FF88",MODERATE:"#FFD700",HIGH:"#FF8800",SEVERE:"#FF3B3B" }[label ?? ""] ?? "#888";
}

const sectionStyle: React.CSSProperties = {
  flex: 1, minWidth: 200,
  padding: "8px 10px", background: "#0D1820",
  borderRadius: 6, border: "1px solid #1A2530",
};
const headStyle: React.CSSProperties = {
  color: "#445566", fontWeight: 700, letterSpacing: 0.8, marginBottom: 6,
};
const thStyle: React.CSSProperties = {
  color: "#334455", padding: "2px 5px", textAlign: "left",
  borderBottom: "1px solid #1A2530",
};
const tdStyle: React.CSSProperties = {
  color: "#7A9ABB", padding: "2px 5px",
  borderBottom: "1px solid #141E2A",
};

export default SystemInsights;
