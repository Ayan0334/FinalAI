// FinalAI — Interactive Node & Road Segment Inspector Drawer

import React from "react";
import { X, Camera, AlertTriangle, CheckCircle2, Activity, Navigation } from "lucide-react";
import type { SimulationState } from "../types/simulation";
import { MAP_NODES, type SelectedEdgePair } from "./RoadMap";

interface Props {
  state: SimulationState;
  selectedNodeId: string | null;
  selectedEdge: SelectedEdgePair | null;
  onSelectNode: (id: string | null) => void;
  onClose: () => void;
}

function compassLabel(fromId: string, toId: string): string {
  const a = MAP_NODES[fromId];
  const b = MAP_NODES[toId];
  if (!a || !b) return fromId;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX > absY * 1.8) return dx < 0 ? "West Approach" : "East Approach";
  if (absY > absX * 1.8) return dy < 0 ? "North Approach" : "South Approach";
  const ns = dy < 0 ? "North" : "South";
  const ew = dx < 0 ? "West" : "East";
  return `${ns}-${ew} Diagonal`;
}

const InspectorDrawer: React.FC<Props> = ({
  state,
  selectedNodeId,
  selectedEdge,
  onSelectNode,
  onClose,
}) => {
  if (!selectedNodeId && !selectedEdge) return null;

  // ── Render Intersection Node Inspector ────────────────────────────────────
  if (selectedNodeId) {
    const nodeMeta = MAP_NODES[selectedNodeId];
    const ctrl = state.signals?.[selectedNodeId];
    const camTele = state.camera_telemetry?.[selectedNodeId];
    const approaches = ctrl?.approaches ?? {};
    const approachKeys = Object.keys(approaches);

    const totalApproaching = approachKeys.reduce(
      (sum, k) => sum + (approaches[k]?.approaching ?? 0),
      0
    );
    const totalWaitWeighted = approachKeys.reduce(
      (sum, k) => sum + (approaches[k]?.avg_wait ?? 0) * (approaches[k]?.approaching ?? 0),
      0
    );
    const nodeAvgWait =
      totalApproaching > 0 ? (totalWaitWeighted / totalApproaching).toFixed(1) : "0.0";

    const isInadequate = !!ctrl?.signal_inadequate;
    const isEmergency = !!ctrl?.emergency_override;

    const totalLane1Sensed = Object.values(camTele?.approaches ?? {}).reduce(
      (s, a) => s + (a.lane1_sensed ?? 0),
      0
    );
    const totalLane2Sensed = Object.values(camTele?.approaches ?? {}).reduce(
      (s, a) => s + (a.lane2_sensed ?? 0),
      0
    );

    return (
      <div style={drawerStyle}>
        <div style={headerStyle}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#E2E8F0" }}>
              {selectedNodeId} Inspector
            </div>
            <div style={{ fontSize: 10, color: "#64748B" }}>
              {nodeMeta?.label ?? selectedNodeId}
            </div>
          </div>
          <button onClick={onClose} style={closeBtnStyle} title="Close Inspector">
            <X size={14} />
          </button>
        </div>

        {/* Quick node switcher */}
        <div style={{ display: "flex", gap: 4, padding: "8px 12px", borderBottom: "1px solid #1A2535" }}>
          {["J1", "J2", "J3", "J4", "J5"].map(id => {
            const c = state.signals?.[id];
            const active = id === selectedNodeId;
            return (
              <button
                key={id}
                onClick={() => onSelectNode(id)}
                style={{
                  flex: 1,
                  padding: "4px 0",
                  borderRadius: 4,
                  fontSize: 10,
                  fontWeight: 700,
                  cursor: "pointer",
                  background: active ? "#0C2D48" : "#0A111A",
                  border: `1px solid ${
                    c?.signal_inadequate ? "#F97316" : active ? "#38BDF8" : "#1E293B"
                  }`,
                  color: active ? "#38BDF8" : c?.signal_inadequate ? "#FBBF24" : "#64748B",
                }}
              >
                {id}
              </button>
            );
          })}
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
          {/* Signal Adequacy Status Banner */}
          <div style={{
            padding: "8px 10px",
            borderRadius: 6,
            background: isEmergency ? "#022C22" : isInadequate ? "#2E1304" : "#071E16",
            border: `1px solid ${isEmergency ? "#10B981" : isInadequate ? "#F97316" : "#059669"}`,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 10, fontWeight: 800 }}>
              {isInadequate ? (
                <>
                  <AlertTriangle size={13} color="#FB923C" />
                  <span style={{ color: "#FBBF24" }}>SIGNAL INADEQUATE (SHARED 2-LANE)</span>
                </>
              ) : (
                <>
                  <CheckCircle2 size={13} color="#34D399" />
                  <span style={{ color: "#34D399" }}>
                    {isEmergency ? "EMERGENCY GREEN PRIORITY" : "SIGNAL ADEQUATE"}
                  </span>
                </>
              )}
              <span style={{ marginLeft: "auto", color: "#CBD5E1" }}>
                {Math.round((ctrl?.adequacy_score ?? 1) * 100)}%
              </span>
            </div>
            {isInadequate && ctrl?.inadequacy_reason && (
              <div style={{ marginTop: 4, fontSize: 9.5, color: "#FED7AA", lineHeight: 1.35 }}>
                {ctrl.inadequacy_reason}
              </div>
            )}
            {ctrl?.adaptive_reason && (
              <div style={{ marginTop: 4, fontSize: 9.5, color: "#93C5FD", lineHeight: 1.35 }}>
                Signal Logic: <b style={{ color: "#E2E8F0" }}>{ctrl.adaptive_reason}</b>
              </div>
            )}
          </div>

          {/* Summary KPI Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>APPROACHING</div>
              <div style={metricVal}>{totalApproaching} veh</div>
            </div>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>AVG WAIT TIME</div>
              <div style={{ ...metricVal, color: Number(nodeAvgWait) > 8 ? "#FBBF24" : "#38BDF8" }}>
                {nodeAvgWait}s
              </div>
            </div>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>SIGNAL PHASE</div>
              <div style={metricVal}>
                P{ctrl?.current_phase ?? 0} • {(ctrl?.phase_state ?? "green").toUpperCase()}
              </div>
            </div>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>PHASE TIMER</div>
              <div style={metricVal}>
                {(ctrl?.phase_timer ?? 0).toFixed(1)}s / {(ctrl?.allocated_green ?? 15).toFixed(0)}s
              </div>
            </div>
          </div>

          {/* Per-Approach Breakdown */}
          <div>
            <div style={sectionHeader}>
              <Activity size={12} /> PER-APPROACH BREAKDOWN (SHARED 2-LANE)
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {approachKeys.map(frm => {
                const app = approaches[frm];
                const headState = ctrl?.signal_heads?.[`${frm}→${selectedNodeId}`]?.state ?? "red";
                const sev = app?.severity ?? "NORMAL";
                const sevColor =
                  sev === "CRITICAL / INADEQUATE"
                    ? "#FB923C"
                    : sev === "MODERATE"
                    ? "#FACC15"
                    : "#34D399";
                const queueVeh = app?.queued ?? 0;
                const queueMeters = (queueVeh * 6.5).toFixed(0);

                return (
                  <div
                    key={frm}
                    style={{
                      padding: "7px 9px",
                      borderRadius: 6,
                      background: "#0B131E",
                      border: `1px solid ${sev === "CRITICAL / INADEQUATE" ? "#9A3412" : "#1A293C"}`,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontWeight: 700, color: "#E2E8F0", fontSize: 10 }}>
                        {compassLabel(frm, selectedNodeId)} ({frm})
                      </span>
                      <span style={{
                        fontSize: 8.5, fontWeight: 800, padding: "1px 5px", borderRadius: 3,
                        background: headState === "green" ? "#052E16" : headState === "yellow" ? "#3B2800" : "#2D0A0A",
                        color: headState === "green" ? "#4ADE80" : headState === "yellow" ? "#FACC15" : "#F87171",
                      }}>
                        {headState.toUpperCase()}
                      </span>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4, fontSize: 9.5, color: "#94A3B8" }}>
                      <span>L1 (↑): <b style={{ color: "#E2E8F0" }}>{app?.lane1 ?? 0}</b> • L2 (↑→): <b style={{ color: "#FBBF24" }}>{app?.lane2 ?? 0}</b></span>
                      <span>Wait: <b style={{ color: "#7DD3FC" }}>{(app?.avg_wait ?? 0).toFixed(1)}s</b></span>
                    </div>

                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4, fontSize: 9 }}>
                      <span style={{ color: "#64748B" }}>
                        Queue: <b style={{ color: "#CBD5E1" }}>{queueVeh} veh</b> (~{queueMeters}m)
                      </span>
                      <span style={{ color: sevColor, fontWeight: 800, fontSize: 8.5 }}>
                        {sev}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Camera Sensor Stream Panel */}
          <div>
            <div style={sectionHeader}>
              <Camera size={12} color="#38BDF8" /> CAMERA SENSOR STREAM (AI VISION)
            </div>
            <div style={{
              padding: "7px 9px",
              borderRadius: 6,
              background: "#07111C",
              border: "1px solid #16304B",
              marginBottom: 6,
              fontSize: 9.5,
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", color: "#7DD3FC", fontWeight: 700 }}>
                <span>Lane 1 (↑): {totalLane1Sensed} vehicles sensed</span>
                <span>Lane 2 (↑→): {totalLane2Sensed} vehicles sensed</span>
              </div>
              <div style={{ fontSize: 9, color: "#64748B", marginTop: 2 }}>
                Live in FOV: <b style={{ color: "#00FFAA" }}>{camTele?.live_in_fov ?? 0}</b> • Total counted: <b style={{ color: "#E2E8F0" }}>{camTele?.total_sensed ?? 0}</b>
              </div>
            </div>

            <div style={{
              maxHeight: 145,
              overflowY: "auto",
              background: "#060D16",
              border: "1px solid #152232",
              borderRadius: 6,
              padding: "5px 8px",
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}>
              {(!camTele?.recent_detections || camTele.recent_detections.length === 0) ? (
                <div style={{ color: "#475569", fontSize: 9.5, padding: "8px 0", textAlign: "center" }}>
                  Waiting for vehicles to cross camera FOV cone...
                </div>
              ) : (
                camTele.recent_detections.map((ev, idx) => (
                  <div
                    key={`${ev.vehicle_id}-${ev.ts}-${idx}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 9,
                      padding: "2px 0",
                      borderBottom: "1px solid #0F1A26",
                    }}
                  >
                    <span style={{ color: "#00FFAA", fontWeight: 700 }}>
                      {ev.type.toUpperCase()} #{ev.vehicle_id.split("-").pop()}
                    </span>
                    <span style={{ color: "#94A3B8" }}>
                      {ev.approach} • L{ev.lane}
                    </span>
                    <span style={{ color: "#38BDF8", fontWeight: 700 }}>
                      {Math.round(ev.confidence * 100)}%
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Render Road Edge Segment Inspector ────────────────────────────────────
  if (selectedEdge) {
    const { a, b } = selectedEdge;
    const edgeFwdId = `E_${a}_${b}`;
    const edgeRevId = `E_${b}_${a}`;
    const edgeFwd = state.graph?.edges?.[edgeFwdId];
    const edgeRev = state.graph?.edges?.[edgeRevId];
    const teleFwd = state.analytics?.edge_telemetry?.[edgeFwdId];
    const teleRev = state.analytics?.edge_telemetry?.[edgeRevId];

    const renderDirCard = (
      title: string,
      edge: typeof edgeFwd,
      tele: typeof teleFwd
    ) => {
      if (!edge) return null;
      return (
        <div style={{
          padding: 9, borderRadius: 6, background: "#0B131E",
          border: "1px solid #1A293C", display: "flex", flexDirection: "column", gap: 4,
        }}>
          <div style={{ fontWeight: 700, color: "#38BDF8", fontSize: 10 }}>{title}</div>
          <div style={{ fontSize: 9.5, color: "#94A3B8" }}>
            Edge ID: <span style={{ color: "#CBD5E1" }}>{edge.id}</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 3 }}>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>VEHICLES / CAP</div>
              <div style={metricVal}>
                {tele?.vehicle_count ?? 0} / {tele?.capacity ?? 8}
              </div>
            </div>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>DENSITY</div>
              <div style={{ ...metricVal, color: (tele?.density_pct ?? 0) > 65 ? "#FB923C" : "#00FFAA" }}>
                {tele?.density_pct ?? 0}%
              </div>
            </div>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>AVG SPEED</div>
              <div style={metricVal}>{tele?.avg_speed ?? edge.speed_limit} px/s</div>
            </div>
            <div style={metricBoxStyle}>
              <div style={metricLabel}>SPEED LIMIT</div>
              <div style={metricVal}>{edge.speed_limit} px/s</div>
            </div>
          </div>
        </div>
      );
    };

    return (
      <div style={drawerStyle}>
        <div style={headerStyle}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#E2E8F0", display: "flex", alignItems: "center", gap: 6 }}>
              <Navigation size={13} color="#38BDF8" /> Road {a} ↔ {b}
            </div>
            <div style={{ fontSize: 10, color: "#64748B" }}>
              Bidirectional 2-Lane Corridor • {Math.round(edgeFwd?.length ?? edgeRev?.length ?? 0)} px
            </div>
          </div>
          <button onClick={onClose} style={closeBtnStyle} title="Close Inspector">
            <X size={14} />
          </button>
        </div>

        <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, overflowY: "auto" }}>
          {renderDirCard(`Direction ${a} → ${b}`, edgeFwd, teleFwd)}
          {renderDirCard(`Direction ${b} → ${a}`, edgeRev, teleRev)}
        </div>
      </div>
    );
  }

  return null;
};

const drawerStyle: React.CSSProperties = {
  width: 320,
  background: "#0A111B",
  borderLeft: "1px solid #1E2E42",
  display: "flex",
  flexDirection: "column",
  height: "100%",
  flexShrink: 0,
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 12px",
  borderBottom: "1px solid #1A2535",
  background: "#080E17",
};

const closeBtnStyle: React.CSSProperties = {
  background: "#132030",
  border: "1px solid #243850",
  borderRadius: 5,
  color: "#94A3B8",
  width: 26,
  height: 26,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
};

const metricBoxStyle: React.CSSProperties = {
  background: "#070D15",
  border: "1px solid #162333",
  borderRadius: 5,
  padding: "5px 7px",
};

const metricLabel: React.CSSProperties = {
  fontSize: 8.5,
  color: "#64748B",
  fontWeight: 700,
  letterSpacing: 0.5,
};

const metricVal: React.CSSProperties = {
  fontSize: 11.5,
  color: "#E2E8F0",
  fontWeight: 800,
  marginTop: 2,
};

const sectionHeader: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 5,
  fontSize: 9.5,
  fontWeight: 800,
  color: "#64748B",
  letterSpacing: 0.6,
  marginBottom: 6,
};

export default InspectorDrawer;
