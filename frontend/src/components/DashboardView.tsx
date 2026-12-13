// FinalAI — Clean, User-Friendly System Dashboard

import React, { useEffect, useState } from "react";
import {
  Camera,
  Clock,
  Download,
  AlertTriangle,
  CheckCircle2,
  Building2,
  Car,
  Siren,
  ArrowUpRight,
  Activity,
} from "lucide-react";
import type { SimulationState, VehicleType } from "../types/simulation";
import simulationService from "../services/api";
import { MAP_NODES } from "./RoadMap";

interface Props {
  state: SimulationState;
  onInspectNodeOnMap: (nodeId: string) => void;
  onToast: (msg: string) => void;
}

type DashSection = "overview" | "intersections" | "roads" | "history";

const INTERSECTIONS = ["J1", "J2", "J3", "J4", "J5"] as const;

const VEHICLE_META: { type: VehicleType; label: string; color: string }[] = [
  { type: "car", label: "Cars", color: "#3B82F6" },
  { type: "motorcycle", label: "Bikes", color: "#F59E0B" },
  { type: "bus", label: "Buses", color: "#10B981" },
  { type: "truck", label: "Trucks", color: "#8B5CF6" },
  { type: "ambulance", label: "Ambulances", color: "#EF4444" },
];

const DashboardView: React.FC<Props> = ({ state, onInspectNodeOnMap, onToast }) => {
  const [section, setSection] = useState<DashSection>("overview");
  const [events, setEvents] = useState<any[]>([]);
  const [emergencies, setEmergencies] = useState<any[]>([]);

  useEffect(() => {
    if (section !== "history") return;
    let disposed = false;
    const refresh = async () => {
      try {
        const [evs, ems] = await Promise.all([
          simulationService.getEvents(30),
          simulationService.getEmergencies(),
        ]);
        if (!disposed) {
          setEvents(Array.isArray(evs) ? evs : []);
          setEmergencies(Array.isArray(ems) ? ems : []);
        }
      } catch {
        // Keep last snapshot visible
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [section]);

  const analytics = state.analytics;
  const signals = state.signals;
  const camTele = state.camera_telemetry ?? {};

  const totalLiveFov = Object.values(camTele).reduce((s, n) => s + (n.live_in_fov ?? 0), 0);
  const totalCumulativeSensed = Object.values(camTele).reduce((s, n) => s + (n.total_sensed ?? 0), 0);
  const inadequateCount = analytics?.inadequate_nodes_count ?? 0;
  const avgWait = analytics?.avg_wait_time ?? 0;

  const typeCounts: Record<VehicleType, number> = {
    car: 0,
    motorcycle: 0,
    bus: 0,
    truck: 0,
    ambulance: 0,
  };
  for (const v of state.vehicles) {
    if (v.type in typeCounts) typeCounts[v.type] += 1;
  }
  const totalVeh = state.vehicles.length;

  const edgeEntries = Object.entries(analytics?.edge_telemetry ?? {})
    .map(([eid, tele]) => ({ eid, ...tele }))
    .filter(e => e.vehicle_count > 0 || e.density_pct > 0)
    .sort((a, b) => b.density_pct - a.density_pct || b.vehicle_count - a.vehicle_count);

  const hospitals = [
    state.hospitals?.H1 ?? {
      id: "H1",
      label: state.graph?.nodes?.H1?.label ?? "H1 — City Hospital",
      available: state.graph?.nodes?.H1?.available !== false,
    },
    state.hospitals?.H2 ?? {
      id: "H2",
      label: state.graph?.nodes?.H2?.label ?? "H2 — General Hospital",
      available: state.graph?.nodes?.H2?.available !== false,
    },
  ];

  const toggleHospital = async (hid: string, currentAvailable: boolean) => {
    try {
      const next = !currentAvailable;
      const res = await simulationService.setHospitalAvailability(hid, next);
      if (res.success) {
        onToast(`${hid} marked ${next ? "Online ✅" : "Offline ❌"}`);
      }
    } catch {
      onToast("⚠ Could not update hospital status");
    }
  };

  const em = state.emergency?.active;
  const emActive = !!em && !em.cancelled && em.stage !== "Hospital Reached";

  return (
    <div style={{
      flex: 1,
      overflowY: "auto",
      padding: "22px 28px",
      background: "#0B131E",
      display: "flex",
      flexDirection: "column",
      gap: 20,
    }}>
      {/* ── Header + Simple Section Switcher ── */}
      <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 12,
      }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: "#F1F5F9", margin: 0 }}>
            Traffic Control Overview
          </h2>
          <div style={{ fontSize: 12, color: "#64748B", marginTop: 3 }}>
            Real-time summary of camera detections, signal adjustments, and emergency routes
          </div>
        </div>

        <div style={{
          display: "flex",
          background: "#070D15",
          border: "1px solid #1E2E42",
          borderRadius: 10,
          padding: 4,
          gap: 4,
        }}>
          {(
            [
              ["overview", "Overview"],
              ["intersections", "Intersections (5)"],
              ["roads", "Hospitals & Roads"],
              ["history", "History & Logs"],
            ] as const
          ).map(([id, label]) => {
            const active = section === id;
            return (
              <button
                key={id}
                onClick={() => setSection(id)}
                style={{
                  padding: "7px 14px",
                  borderRadius: 7,
                  border: "none",
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  background: active ? "#0E3358" : "transparent",
                  color: active ? "#7DD3FC" : "#94A3B8",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: CLEAN OVERVIEW                                                   */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {section === "overview" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18, maxWidth: 1100 }}>
          {/* 4 Spacious KPI Cards */}
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 14,
          }}>
            <BigKpiCard
              icon={<Car size={18} color="#38BDF8" />}
              title="Active Traffic"
              value={`${totalVeh} vehicles`}
              subtitle={`Congestion: ${analytics?.congestion_label ?? "LOW"} • ${analytics?.avg_speed ?? 0} px/s`}
              accent="#38BDF8"
            />
            <BigKpiCard
              icon={<Clock size={18} color={avgWait > 8 ? "#FBBF24" : "#34D399"} />}
              title="Average Wait Time"
              value={`${avgWait.toFixed(1)} sec`}
              subtitle={
                state.control_mode === "fixed"
                  ? "Legacy Fixed Timing"
                  : "AI Adaptive Timing Active"
              }
              accent={avgWait > 8 ? "#FBBF24" : "#34D399"}
            />
            <BigKpiCard
              icon={<Camera size={18} color="#00FFAA" />}
              title="Camera Detections"
              value={`${totalLiveFov} in view`}
              subtitle={`${totalCumulativeSensed} vehicles counted so far`}
              accent="#00FFAA"
            />
            <BigKpiCard
              icon={<Siren size={18} color={emActive ? "#00FF88" : "#94A3B8"} />}
              title="Green Corridor"
              value={emActive ? `Active → ${em.hospital_id}` : em?.stage === "Hospital Reached" ? "Completed" : "Standby"}
              subtitle={
                emActive
                  ? `ETA ${Math.max(0, Math.round(em.eta_seconds))}s • ${em.stage}`
                  : "Place an ambulance & press SOS anytime"
              }
              accent={emActive ? "#00FF88" : "#CBD5E1"}
            />
          </div>

          {/* Plain-English Live System Summary */}
          <div style={{
            ...cardStyle,
            borderColor: inadequateCount > 0 ? "#C2410C" : "#1D354D",
            background: inadequateCount > 0 ? "rgba(67, 20, 7, 0.35)" : "#08121E",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 14,
          }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
              <div style={{
                padding: 10,
                borderRadius: 10,
                background: inadequateCount > 0 ? "#431407" : "#062B20",
              }}>
                {inadequateCount > 0 ? (
                  <AlertTriangle size={20} color="#FB923C" />
                ) : (
                  <Activity size={20} color="#34D399" />
                )}
              </div>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: "#F1F5F9" }}>
                  {state.status === "idle"
                    ? "Simulation is ready to start"
                    : inadequateCount > 0
                    ? `${inadequateCount} intersection${inadequateCount > 1 ? "s need" : " needs"} longer green time`
                    : "All 5 intersections are flowing smoothly"}
                </div>
                <div style={{ fontSize: 12, color: "#94A3B8", marginTop: 4, lineHeight: 1.5 }}>
                  {state.status === "idle"
                    ? "Press START in the left sidebar to populate vehicles and watch cameras adjust signals automatically."
                    : inadequateCount > 0
                    ? "Shared 2-lane queues built up under static/heavy load. Switch to AI Adaptive Signals or inspect the flagged node."
                    : `AI cameras are scanning incoming lanes and adjusting phase durations dynamically (${analytics?.throughput ?? 0} vehicles cleared).`}
                </div>
              </div>
            </div>

            <button
              onClick={() => setSection("intersections")}
              style={{
                padding: "8px 14px",
                borderRadius: 7,
                background: "#0E2942",
                border: "1px solid #25537B",
                color: "#7DD3FC",
                fontSize: 11.5,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              See All 5 Intersections →
            </button>
          </div>

          {/* Simple Segmented Vehicle Mix Bar */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#E2E8F0" }}>
                Vehicle Mix on the Road
              </div>
              <div style={{ fontSize: 11.5, color: "#64748B" }}>
                {totalVeh} active total
              </div>
            </div>

            <div style={{
              height: 14,
              borderRadius: 8,
              background: "#060B12",
              overflow: "hidden",
              display: "flex",
              gap: 2,
            }}>
              {totalVeh > 0 &&
                VEHICLE_META.map(vm => {
                  const pct = (typeCounts[vm.type] / totalVeh) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={vm.type}
                      title={`${vm.label}: ${typeCounts[vm.type]}`}
                      style={{
                        width: `${pct}%`,
                        background: vm.color,
                        transition: "width 0.3s ease",
                      }}
                    />
                  );
                })}
            </div>

            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 12 }}>
              {VEHICLE_META.map(vm => (
                <div key={vm.type} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: vm.color }} />
                  <span style={{ color: "#94A3B8" }}>{vm.label}:</span>
                  <b style={{ color: "#E2E8F0" }}>{typeCounts[vm.type]}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: INTERSECTIONS (CLEAN 5-CARD GRID)                                */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {section === "intersections" && (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
          gap: 14,
          maxWidth: 1150,
        }}>
          {INTERSECTIONS.map(id => {
            const ctrl = signals?.[id];
            const cong = analytics?.intersection_congestion?.[id];
            const cam = camTele[id];
            const isInadequate = !!ctrl?.signal_inadequate;
            const isEmergency = !!ctrl?.emergency_override;
            const phaseColor =
              ctrl?.phase_state === "green"
                ? "#34D399"
                : ctrl?.phase_state === "yellow"
                ? "#FACC15"
                : "#F87171";

            return (
              <div
                key={id}
                style={{
                  ...cardStyle,
                  borderColor: isEmergency ? "#00FF88" : isInadequate ? "#EA580C" : "#1A2B3E",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: "#F1F5F9" }}>{id}</div>
                    <div style={{ fontSize: 11, color: "#64748B" }}>
                      {MAP_NODES[id]?.label?.replace(`${id} — `, "")}
                    </div>
                  </div>
                  <button
                    onClick={() => onInspectNodeOnMap(id)}
                    style={{
                      display: "flex", alignItems: "center", gap: 4,
                      padding: "5px 10px", borderRadius: 6,
                      background: "#0E2238", border: "1px solid #244568",
                      color: "#7DD3FC", fontSize: 11, fontWeight: 700, cursor: "pointer",
                    }}
                  >
                    Focus on Map <ArrowUpRight size={12} />
                  </button>
                </div>

                <div style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 10px",
                  borderRadius: 7,
                  background: "#070D15",
                }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: phaseColor }}>
                    ● {(ctrl?.phase_state ?? "green").toUpperCase()} ({Math.max(0, Math.ceil(ctrl?.phase_remaining ?? 0))}s)
                  </span>
                  <span style={{ fontSize: 11, color: "#94A3B8" }}>
                    Phase {ctrl?.current_phase ?? 0} • {cong?.label ?? "LOW"}
                  </span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#94A3B8" }}>
                  <span>Cameras see: <b style={{ color: "#00FFAA" }}>{cam?.live_in_fov ?? 0} now</b></span>
                  <span>Counted: <b style={{ color: "#E2E8F0" }}>{cam?.total_sensed ?? 0}</b></span>
                </div>

                <div style={{
                  fontSize: 11,
                  color: isInadequate ? "#FED7AA" : "#93C5FD",
                  background: isInadequate ? "#2E1304" : "#07101B",
                  padding: "8px 10px",
                  borderRadius: 6,
                  lineHeight: 1.4,
                }}>
                  {isInadequate
                    ? ctrl?.inadequacy_reason
                    : ctrl?.adaptive_reason ?? "Monitoring traffic flow"}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: HOSPITALS & BUSIEST ROADS                                        */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {section === "roads" && (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
          gap: 18,
          maxWidth: 1100,
        }}>
          <div style={cardStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 14, fontWeight: 800, color: "#F1F5F9", marginBottom: 12 }}>
              <Building2 size={16} color="#34D399" /> Hospitals
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {hospitals.map(h => (
                <div
                  key={h.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 14px",
                    borderRadius: 8,
                    background: "#070E17",
                    border: `1px solid ${h.available ? "#064E3B" : "#7F1D1D"}`,
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#F1F5F9" }}>{h.label}</div>
                    <div style={{
                      fontSize: 11,
                      color: h.available ? "#34D399" : "#F87171",
                      display: "flex",
                      alignItems: "center",
                      gap: 5,
                      marginTop: 3,
                    }}>
                      {h.available ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                      {h.available ? "Online — Accepting Emergencies" : "Offline — Rerouting Enabled"}
                    </div>
                  </div>
                  <button
                    onClick={() => toggleHospital(h.id, h.available)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                      background: h.available ? "#2D0A0A" : "#052E16",
                      border: `1px solid ${h.available ? "#EF4444" : "#10B981"}`,
                      color: h.available ? "#FCA5A5" : "#6EE7B7",
                    }}
                  >
                    {h.available ? "Set Offline" : "Set Online"}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#F1F5F9", marginBottom: 12 }}>
              Busiest Active Roads
            </div>
            {edgeEntries.length === 0 ? (
              <div style={{ fontSize: 12, color: "#64748B", padding: "20px 0" }}>
                Start the simulation to see live traffic on road segments.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {edgeEntries.slice(0, 7).map(e => (
                  <div key={e.eid} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                      <span style={{ color: "#E2E8F0", fontWeight: 700 }}>
                        {e.eid.replace(/^E_/, "").replace(/_/g, " → ")}
                      </span>
                      <span style={{ color: "#94A3B8" }}>
                        {e.vehicle_count} veh • {Math.round(e.density_pct)}% full
                      </span>
                    </div>
                    <div style={{ height: 7, background: "#070C13", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{
                        height: "100%",
                        width: `${Math.min(100, e.density_pct)}%`,
                        background: e.density_pct > 65 ? "#FB923C" : e.density_pct > 35 ? "#FACC15" : "#34D399",
                      }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 4: MISSION HISTORY & LOGS                                           */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {section === "history" && (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))",
          gap: 18,
          maxWidth: 1150,
        }}>
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: "#F1F5F9" }}>
                Emergency Missions
              </div>
              <a
                href={simulationService.exportCsvUrl()}
                download="emergency_records.csv"
                style={{
                  display: "flex", alignItems: "center", gap: 5,
                  padding: "5px 10px", borderRadius: 6,
                  background: "#0E2238", border: "1px solid #244568",
                  color: "#7DD3FC", fontSize: 11, fontWeight: 700, textDecoration: "none",
                }}
              >
                <Download size={12} /> Export CSV
              </a>
            </div>
            {emergencies.length === 0 ? (
              <div style={{ color: "#64748B", fontSize: 12, padding: "16px 0" }}>
                No emergency missions recorded yet.
              </div>
            ) : (
              <div style={{ maxHeight: 320, overflowY: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
                  <thead>
                    <tr>
                      {["Hospital", "Distance", "Time", "Status"].map(h => (
                        <th key={h} style={thStyle}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {emergencies.slice(0, 12).map(r => (
                      <tr key={r.id}>
                        <td style={tdStyle}>{r.hospital_id || "—"}</td>
                        <td style={tdStyle}>{Math.round(r.distance ?? 0)} px</td>
                        <td style={tdStyle}>{Math.round(r.travel_time ?? 0)}s</td>
                        <td style={{
                          ...tdStyle,
                          fontWeight: 700,
                          color: r.status === "Completed"
                            ? "#34D399"
                            : r.status === "In progress"
                            ? "#FACC15"
                            : "#F87171",
                        }}>
                          {r.status ?? (r.cancelled ? "Cancelled" : "Completed")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#F1F5F9", marginBottom: 12 }}>
              Recent Activity
            </div>
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              {events.length === 0 ? (
                <div style={{ color: "#64748B", fontSize: 12, padding: "16px 0" }}>
                  No events recorded yet.
                </div>
              ) : (
                events.map(ev => (
                  <div
                    key={ev.id}
                    style={{
                      padding: "7px 0",
                      borderBottom: "1px solid #132030",
                      fontSize: 11.5,
                      color: "#CBD5E1",
                    }}
                  >
                    <span style={{ color: "#64748B", fontSize: 10.5 }}>
                      {new Date(ev.ts * 1000).toLocaleTimeString()}
                    </span>{" "}
                    — {ev.description}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const BigKpiCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  value: string;
  subtitle: string;
  accent: string;
}> = ({ icon, title, value, subtitle, accent }) => (
  <div style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 6 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5, fontWeight: 700, color: "#94A3B8" }}>
      {icon}
      <span>{title}</span>
    </div>
    <div style={{ fontSize: 24, fontWeight: 900, color: accent, marginTop: 2 }}>{value}</div>
    <div style={{ fontSize: 11, color: "#64748B" }}>{subtitle}</div>
  </div>
);

const cardStyle: React.CSSProperties = {
  background: "#08101A",
  border: "1px solid #1A2B3E",
  borderRadius: 12,
  padding: "16px 18px",
};

const thStyle: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 6px",
  color: "#64748B",
  borderBottom: "1px solid #1A2B3E",
  fontSize: 11,
};

const tdStyle: React.CSSProperties = {
  padding: "8px 6px",
  color: "#CBD5E1",
  borderBottom: "1px solid #121E2C",
};

export default DashboardView;
