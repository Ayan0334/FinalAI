// FinalAI — Interactive Expandable SVG Road Map Component
// Reconstructs the 5-intersection diamond-hub topology with:
//   - Smooth Pan, Zoom & Click-to-Expand (Node / Road Inspector)
//   - Expandable Road Width scaling lanes, vehicles, and signal brackets
//   - Real-time AI Camera FOV cones, camera hardware mounts, and bounding-box scan overlays
//   - Shared 2-Lane Signal brackets & real-time Signal Inadequacy warning rings

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import type {
  Vehicle,
  IntersectionController,
  EmergencyRecord,
  SignalState,
  NodeCameraTelemetry,
} from "../types/simulation";

// ── Network coordinate constants (must match backend road_graph.py) ───────────
export const MAP_NODES: Record<string, { x: number; y: number; label: string; kind: string }> = {
  J1:   { x: 300, y: 265, label: "J1 — North-West Junction", kind: "intersection" },
  J2:   { x: 635, y: 265, label: "J2 — North-East Junction", kind: "intersection" },
  J3:   { x: 300, y: 450, label: "J3 — South-West Junction", kind: "intersection" },
  J4:   { x: 635, y: 450, label: "J4 — South-East Junction", kind: "intersection" },
  J5:   { x: 467, y: 357, label: "J5 — Central Diamond Hub", kind: "intersection" },
  J1_W: { x: 80,  y: 265, label: "West Corridor", kind: "endpoint" },
  J1_N: { x: 300, y: 80,  label: "North-West Arm", kind: "endpoint" },
  J2_E: { x: 860, y: 265, label: "East Corridor", kind: "endpoint" },
  J2_N: { x: 635, y: 80,  label: "North-East Arm", kind: "endpoint" },
  J3_W: { x: 80,  y: 450, label: "South-West Arm", kind: "endpoint" },
  J3_S: { x: 300, y: 640, label: "South-West Exit", kind: "endpoint" },
  J4_E: { x: 860, y: 450, label: "South-East Arm", kind: "endpoint" },
  J4_S: { x: 635, y: 640, label: "South-East Exit", kind: "endpoint" },
  H1:   { x: 880, y: 150, label: "H1 — City Hospital", kind: "hospital" },
  H2:   { x: 180, y: 620, label: "H2 — General Hospital", kind: "hospital" },
};

const ROAD_PAIRS: [string, string][] = [
  ["J1_W", "J1"], ["J1", "J1_N"],
  ["J2", "J2_E"], ["J2", "J2_N"],
  ["J3_W", "J3"], ["J3", "J3_S"],
  ["J4", "J4_E"], ["J4", "J4_S"],
  ["J1",  "J5"],  ["J2",  "J5"],
  ["J3",  "J5"],  ["J4",  "J5"],
  ["J2",  "H1"],
  ["J3",  "H2"],
];

const APPROACHES: Record<string, string[]> = {
  J1: ["J1_W", "J1_N", "J5"],
  J2: ["J2_E", "J2_N", "J5"],
  J3: ["J3_W", "J3_S", "J5"],
  J4: ["J4_E", "J4_S", "J5"],
  J5: ["J1", "J2", "J3", "J4"],
};

const BASE_W = 950;
const BASE_H = 700;

// ── Signal colours ────────────────────────────────────────────────────────────
const SIGNAL_COLOR: Record<string, string> = {
  green:  "#00FF88",
  yellow: "#FFD700",
  red:    "#FF3B3B",
};

function angle(ax: number, ay: number, bx: number, by: number) {
  return Math.atan2(by - ay, bx - ax);
}

export interface SelectedEdgePair {
  a: string;
  b: string;
}

export interface ViewLayers {
  cameras: boolean;
  detectionLabels: boolean;
  signalTimers: boolean;
  sharedLaneDetails: boolean;
  kpisBar: boolean;
}

interface Props {
  vehicles: Vehicle[];
  signals: Record<string, IntersectionController>;
  emergency: { active: EmergencyRecord | null };
  cameraTelemetry?: Record<string, NodeCameraTelemetry>;
  placementMode: boolean;
  roadWidthScale: number;
  layers: ViewLayers;
  selectedNodeId: string | null;
  selectedEdge: SelectedEdgePair | null;
  onRoadClick: (x: number, y: number) => void;
  onSelectNode: (nodeId: string | null) => void;
  onSelectEdge: (edge: SelectedEdgePair | null) => void;
}

const RoadMap: React.FC<Props> = ({
  vehicles,
  signals,
  emergency,
  cameraTelemetry,
  placementMode,
  roadWidthScale,
  layers,
  selectedNodeId,
  selectedEdge,
  onRoadClick,
  onSelectNode,
  onSelectEdge,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  // Camera state in SVG map space
  const [camera, setCamera] = useState({ cx: BASE_W / 2, cy: BASE_H / 2, zoom: 1.0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startCx: number;
    startCy: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, startCx: BASE_W / 2, startCy: BASE_H / 2, moved: false });

  // Dynamic geometry scaled by Expand Road Width slider
  const roadWidth = 34 * roadWidthScale;
  const halfRoad = roadWidth / 2;
  const lane1Offset = 6.2 * roadWidthScale;
  const lane2Offset = 11.2 * roadWidthScale;
  const interR = 31 + (roadWidthScale - 1) * 12;
  const spriteScale = 1 + (roadWidthScale - 1) * 0.38;

  // Focus smoothly when user clicks a node or edge
  const focusOnPoint = useCallback((x: number, y: number, targetZoom = 1.85) => {
    setCamera(prev => ({
      cx: x,
      cy: y,
      zoom: Math.max(prev.zoom, targetZoom),
    }));
  }, []);

  const resetView = useCallback(() => {
    setCamera({ cx: BASE_W / 2, cy: BASE_H / 2, zoom: 1.0 });
  }, []);

  const zoomBy = useCallback((factor: number) => {
    setCamera(prev => ({
      ...prev,
      zoom: Math.min(3.5, Math.max(0.85, Number((prev.zoom * factor).toFixed(2)))),
    }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "0" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [resetView]);

  const toMapCoords = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(matrix.inverse());
  }, []);

  const handleWheel = useCallback((e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const pt = toMapCoords(e.clientX, e.clientY);
    setCamera(prev => {
      const nextZoom = Math.min(3.5, Math.max(0.85, prev.zoom * factor));
      if (!pt || nextZoom === prev.zoom) return { ...prev, zoom: nextZoom };
      const ratio = prev.zoom / nextZoom;
      return {
        cx: pt.x + (prev.cx - pt.x) * ratio,
        cy: pt.y + (prev.cy - pt.y) * ratio,
        zoom: nextZoom,
      };
    });
  }, [toMapCoords]);

  const handleMouseDown = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (placementMode || e.button !== 0) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startCx: camera.cx,
      startCy: camera.cy,
      moved: false,
    };
  }, [placementMode, camera.cx, camera.cy]);

  const handleMouseMove = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 4) {
      d.moved = true;
    }
    if (!d.moved || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const viewW = BASE_W / camera.zoom;
    const viewH = BASE_H / camera.zoom;
    const scaleX = viewW / Math.max(1, rect.width);
    const scaleY = viewH / Math.max(1, rect.height);
    setCamera(prev => ({
      ...prev,
      cx: Math.max(50, Math.min(BASE_W - 50, d.startCx - dx * scaleX)),
      cy: Math.max(50, Math.min(BASE_H - 50, d.startCy - dy * scaleY)),
    }));
  }, [camera.zoom]);

  const handleMouseUp = useCallback(() => {
    dragRef.current.active = false;
  }, []);

  const handleSvgClick = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    if (!placementMode) return;
    const mapPoint = toMapCoords(e.clientX, e.clientY);
    if (mapPoint) onRoadClick(mapPoint.x, mapPoint.y);
  }, [placementMode, toMapCoords, onRoadClick]);

  const route = emergency.active?.route;
  const pathNodes = route?.path_nodes ?? [];
  const active =
    !!emergency.active &&
    !emergency.active.cancelled &&
    emergency.active.stage !== "Hospital Reached";

  const corridorPath = (() => {
    if (!active || pathNodes.length < 2) return "";
    const pts = pathNodes.map(nid => MAP_NODES[nid]).filter(Boolean);
    if (pts.length < 2) return "";
    return pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  })();

  function getSignalState(intersectionId: string, fromNode: string): SignalState {
    const ctrl = signals[intersectionId];
    if (!ctrl) return "red";
    const key = `${fromNode}→${intersectionId}`;
    return (ctrl.signal_heads[key]?.state as SignalState) ?? "red";
  }

  // ── Render AI Camera Cones, Shared 2-Lane Signal Brackets & Stop Lines ────
  function renderApproachInfrastructure() {
    const elements: React.ReactNode[] = [];
    const INTERSECTIONS = ["J1", "J2", "J3", "J4", "J5"];

    for (const iid of INTERSECTIONS) {
      const inter = MAP_NODES[iid];
      const ctrl = signals[iid];
      const inadequateSet = new Set(ctrl?.inadequate_approaches ?? []);
      const camTele = cameraTelemetry?.[iid];
      const approaches = APPROACHES[iid] || [];

      for (const fromId of approaches) {
        const from = MAP_NODES[fromId];
        if (!from) continue;

        const a = angle(from.x, from.y, inter.x, inter.y);
        const edgeLen = Math.hypot(inter.x - from.x, inter.y - from.y);
        const dist = interR + 15;
        const sx = inter.x - Math.cos(a) * dist;
        const sy = inter.y - Math.sin(a) * dist;

        // Left-hand traffic lateral normal matches vehicle_manager.py: (+sin(a), -cos(a))
        const lx = Math.sin(a);
        const ly = -Math.cos(a);

        const state = getSignalState(iid, fromId);
        const col = SIGNAL_COLOR[state] ?? "#666";
        const emBlink = state === "green" && ctrl?.emergency_override;
        const isInadequate = inadequateSet.has(fromId);
        const appPulse = (camTele?.approaches?.[fromId]?.pulse ?? 0) > 0.05;

        const fovLen = Math.min(130, edgeLen * 0.58);
        const backX = sx - Math.cos(a) * fovLen;
        const backY = sy - Math.sin(a) * fovLen;
        const camX = sx + lx * (halfRoad + 7);
        const camY = sy + ly * (halfRoad + 7);

        const p1x = sx + lx * 1.5;
        const p1y = sy + ly * 1.5;
        const p2x = sx + lx * (halfRoad + 2);
        const p2y = sy + ly * (halfRoad + 2);
        const p3x = backX + lx * (halfRoad + 5);
        const p3y = backY + ly * (halfRoad + 5);
        const p4x = backX + lx * 0.5;
        const p4y = backY + ly * 0.5;

        const brInnerX = sx + lx * 2.5;
        const brInnerY = sy + ly * 2.5;
        const brOuterX = sx + lx * (halfRoad + 3);
        const brOuterY = sy + ly * (halfRoad + 3);
        const brMidX = (brInnerX + brOuterX) / 2;
        const brMidY = (brInnerY + brOuterY) / 2;
        const sigHeadX = sx + lx * (halfRoad + 13);
        const sigHeadY = sy + ly * (halfRoad + 13);

        const arrBaseX = sx - Math.cos(a) * 18;
        const arrBaseY = sy - Math.sin(a) * 18;
        const deg = (a * 180) / Math.PI;
        const showSharedDetail =
          layers.sharedLaneDetails || roadWidthScale >= 1.35 || camera.zoom >= 1.5 || isInadequate;

        elements.push(
          <g key={`infra-${iid}-${fromId}`}>
            {isInadequate && (
              <polygon
                points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`}
                fill="rgba(255, 136, 0, 0.24)"
                stroke="#FF8800"
                strokeWidth={1.2}
                strokeDasharray="6,4"
              >
                <animate
                  attributeName="opacity"
                  values="0.85;0.35;0.85"
                  dur="0.9s"
                  repeatCount="indefinite"
                />
              </polygon>
            )}

            {layers.cameras && (
              <polygon
                points={`${camX},${camY} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`}
                fill={appPulse ? "rgba(0, 255, 170, 0.18)" : "rgba(56, 189, 248, 0.07)"}
                stroke={appPulse ? "#00FFAA" : "rgba(56, 189, 248, 0.22)"}
                strokeWidth={appPulse ? 1.1 : 0.6}
                strokeDasharray="4,4"
                style={{ pointerEvents: "none" }}
              />
            )}

            <line
              x1={sx + lx * 1.5}
              y1={sy + ly * 1.5}
              x2={sx + lx * (halfRoad - 1)}
              y2={sy + ly * (halfRoad - 1)}
              stroke="#E2E8F0"
              strokeWidth={2.0}
            />

            {showSharedDetail && (
              <>
                <g
                  transform={`translate(${arrBaseX + lx * (lane1Offset * 0.95)},${
                    arrBaseY + ly * (lane1Offset * 0.95)
                  }) rotate(${deg})`}
                  style={{ pointerEvents: "none" }}
                >
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fontSize={7 * Math.min(1.4, spriteScale)}
                    fill="#94A3B8"
                    fontWeight="bold"
                  >
                    ↑
                  </text>
                </g>
                <g
                  transform={`translate(${arrBaseX + lx * (lane2Offset * 1.05)},${
                    arrBaseY + ly * (lane2Offset * 1.05)
                  }) rotate(${deg})`}
                  style={{ pointerEvents: "none" }}
                >
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fontSize={6.5 * Math.min(1.4, spriteScale)}
                    fill="#F59E0B"
                    fontWeight="bold"
                  >
                    ↑→
                  </text>
                </g>

                {/* Coupled / Shared 2-Lane Signal Bracket */}
                <line
                  x1={brInnerX}
                  y1={brInnerY}
                  x2={brOuterX}
                  y2={brOuterY}
                  stroke={isInadequate ? "#FF8800" : "#64748B"}
                  strokeWidth={2}
                  strokeLinecap="round"
                />
                <circle cx={brInnerX} cy={brInnerY} r={1.8} fill="#94A3B8" />
                <circle cx={brMidX} cy={brMidY} r={1.8} fill="#94A3B8" />
              </>
            )}

            <line
              x1={brOuterX}
              y1={brOuterY}
              x2={sigHeadX}
              y2={sigHeadY}
              stroke="#475569"
              strokeWidth={1.4}
            />

            <g transform={`translate(${sigHeadX},${sigHeadY})`}>
              <rect
                x={-6 * Math.min(1.35, spriteScale)}
                y={-8.5 * Math.min(1.35, spriteScale)}
                width={12 * Math.min(1.35, spriteScale)}
                height={17 * Math.min(1.35, spriteScale)}
                rx={3}
                fill="#0B111A"
                stroke={isInadequate ? "#FF8800" : "#4A5568"}
                strokeWidth={isInadequate ? 1.5 : 1}
              />
              <circle
                cx={0}
                cy={0}
                r={5 * Math.min(1.35, spriteScale)}
                fill={col}
                opacity={emBlink ? 1 : 0.96}
                style={{ filter: `drop-shadow(0 0 4px ${col})` }}
              >
                {emBlink && (
                  <animate
                    attributeName="opacity"
                    values="1;0.3;1"
                    dur="0.6s"
                    repeatCount="indefinite"
                  />
                )}
              </circle>
              {showSharedDetail && (camera.zoom >= 1.4 || layers.sharedLaneDetails) && (
                <g transform="translate(0, 14)">
                  <rect
                    x={-26}
                    y={-5}
                    width={52}
                    height={10}
                    rx={2.5}
                    fill="#09131E"
                    stroke={isInadequate ? "#FF8800" : "#334155"}
                    strokeWidth={0.8}
                  />
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fontSize={5.5}
                    fontWeight="bold"
                    fill={isInadequate ? "#FBBF24" : "#94A3B8"}
                  >
                    SHARED 2-LANE
                  </text>
                </g>
              )}
            </g>

            {/* Mounted AI Camera Hardware Icon */}
            {layers.cameras && (
              <g
                transform={`translate(${camX},${camY}) rotate(${deg + 180})`}
                style={{ pointerEvents: "none" }}
              >
                <rect
                  x={-4.5}
                  y={-3}
                  width={8}
                  height={6}
                  rx={1.5}
                  fill={appPulse ? "#042F2E" : "#0F172A"}
                  stroke={appPulse ? "#00FFAA" : "#38BDF8"}
                  strokeWidth={1}
                />
                <polygon
                  points="3.5,-2 7,-3.5 7,3.5 3.5,2"
                  fill={appPulse ? "#00FFAA" : "#38BDF8"}
                  opacity={0.85}
                />
                <circle cx={-1.2} cy={0} r={1.2} fill={appPulse ? "#00FFAA" : "#38BDF8"} />
              </g>
            )}
          </g>
        );
      }
    }
    return elements;
  }

  // ── Vehicle + AI Bounding-Box Rendering ───────────────────────────────────
  function renderVehicle(v: Vehicle) {
    const key = `v-${v.id}`;
    const deg = (v.angle * 180) / Math.PI;
    const isAmb = v.is_ambulance;

    const vx = v.x + Math.sin(v.angle) * v.lane_offset * (roadWidthScale - 1);
    const vy = v.y - Math.cos(v.angle) * v.lane_offset * (roadWidthScale - 1);
    const w = v.width * spriteScale;
    const h = v.height * spriteScale;
    const showBox = Boolean(v.is_detected && layers.cameras);
    const showLabel = Boolean(showBox && (layers.detectionLabels || camera.zoom >= 1.55));
    const confPct = Math.round((v.confidence ?? 0.96) * 100);
    const shortId = v.id.split("-").pop() ?? v.id;
    const isBraking = v.state === "stopped" || v.state === "stopping";

    return (
      <g key={key} transform={`translate(${vx},${vy})`}>
        <g transform={`rotate(${deg})`}>
          {/* Soft drop shadow */}
          <rect
            x={-w / 2 + 1}
            y={-h / 2 + 1.5}
            width={w}
            height={h}
            rx={isAmb ? 3.5 : 2.5}
            fill="rgba(0,0,0,0.42)"
          />

          {/* Distinct vehicle silhouettes by type */}
          {v.type === "truck" ? (
            <>
              {/* Trailer bed */}
              <rect
                x={-w / 2}
                y={-h / 2}
                width={w * 0.68}
                height={h}
                rx={2}
                fill="#7C3AED"
                stroke="#4C1D95"
                strokeWidth={0.9}
              />
              {/* Tractor cab */}
              <rect
                x={w * 0.2}
                y={-h / 2 + 0.8}
                width={w * 0.3}
                height={h - 1.6}
                rx={2}
                fill={v.color}
                stroke="#1E1B4B"
                strokeWidth={0.9}
              />
            </>
          ) : v.type === "bus" ? (
            <>
              <rect
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                rx={3}
                fill={v.color}
                stroke="#14532D"
                strokeWidth={1}
              />
              {/* Bus roof AC units + window band */}
              <rect
                x={-w / 2 + 4 * spriteScale}
                y={-h / 2 + 2.2}
                width={w - 11 * spriteScale}
                height={h - 4.4}
                rx={1.5}
                fill="rgba(15, 23, 42, 0.32)"
              />
              <rect
                x={-4 * spriteScale}
                y={-h / 2 + 3}
                width={6 * spriteScale}
                height={h - 6}
                rx={1}
                fill="#E2E8F0"
                opacity={0.75}
              />
            </>
          ) : v.type === "motorcycle" ? (
            <>
              <rect
                x={-w / 2}
                y={-h / 2 + 1}
                width={w}
                height={h - 2}
                rx={h / 2}
                fill={v.color}
                stroke="#78350F"
                strokeWidth={0.8}
              />
              {/* Rider helmet */}
              <circle cx={-1} cy={0} r={h * 0.36} fill="#E2E8F0" stroke="#0F172A" strokeWidth={0.7} />
            </>
          ) : (
            <>
              {/* Sedan Car or Ambulance body */}
              <rect
                x={-w / 2}
                y={-h / 2}
                width={w}
                height={h}
                rx={isAmb ? 3.5 : 2.8}
                fill={isAmb ? "#FFFFFF" : v.color}
                stroke={isAmb ? "#EF4444" : "#0F172A"}
                strokeWidth={isAmb ? 1.8 : 0.9}
              />
              {/* Roof cabin */}
              {!isAmb && (
                <rect
                  x={-w * 0.18}
                  y={-h / 2 + 2}
                  width={w * 0.42}
                  height={h - 4}
                  rx={1.5}
                  fill="rgba(255,255,255,0.18)"
                />
              )}
            </>
          )}

          {/* Front windshield */}
          <rect
            x={w / 2 - 6 * spriteScale}
            y={-h / 2 + 2}
            width={4.5 * spriteScale}
            height={Math.max(3, h - 4)}
            rx={1}
            fill="rgba(125, 211, 252, 0.7)"
          />

          {/* Headlights */}
          <circle cx={w / 2 - 1} cy={-h / 2 + 2.2} r={1.4 * spriteScale} fill="#FEF9C3" opacity={0.95} />
          <circle cx={w / 2 - 1} cy={h / 2 - 2.2} r={1.4 * spriteScale} fill="#FEF9C3" opacity={0.95} />

          {/* Red brake taillights when slowing/stopped */}
          {isBraking && (
            <>
              <circle cx={-w / 2 + 1} cy={-h / 2 + 2.2} r={1.5 * spriteScale} fill="#EF4444" />
              <circle cx={-w / 2 + 1} cy={h / 2 - 2.2} r={1.5 * spriteScale} fill="#EF4444" />
            </>
          )}

          {isAmb && (
            <>
              <text
                x={-1}
                y={2.8}
                textAnchor="middle"
                fontSize={8.5 * spriteScale}
                fill="#EF4444"
                fontWeight="bold"
              >
                +
              </text>
              <circle cx={-w / 2 + 3.5} cy={-h / 2 + 2.5} r={2.4 * spriteScale}>
                <animate
                  attributeName="fill"
                  values="#FF3B3B;#0066FF;#FF3B3B"
                  dur="0.5s"
                  repeatCount="indefinite"
                />
              </circle>
              <circle cx={-w / 2 + 3.5} cy={h / 2 - 2.5} r={2.4 * spriteScale}>
                <animate
                  attributeName="fill"
                  values="#0066FF;#FF3B3B;#0066FF"
                  dur="0.5s"
                  repeatCount="indefinite"
                />
              </circle>
            </>
          )}

          {showBox && (
            <rect
              x={-w / 2 - 3}
              y={-h / 2 - 3}
              width={w + 6}
              height={h + 6}
              rx={2}
              fill="rgba(0, 255, 170, 0.08)"
              stroke={isAmb ? "#FF4D6D" : "#00FFAA"}
              strokeWidth={1.2}
              strokeDasharray="4,2"
            />
          )}
        </g>

        {showLabel && (
          <g transform={`translate(0, ${-Math.max(w, h) / 2 - 8})`} style={{ pointerEvents: "none" }}>
            <rect
              x={-26}
              y={-9}
              width={52}
              height={11}
              rx={2.5}
              fill="rgba(6, 17, 29, 0.9)"
              stroke={isAmb ? "#FF4D6D" : "#00FFAA"}
              strokeWidth={0.7}
            />
            <text
              x={0}
              y={-1.5}
              textAnchor="middle"
              fontSize={5.5}
              fontWeight="bold"
              fill={isAmb ? "#FF8FA3" : "#00FFAA"}
            >
              {v.type.toUpperCase().slice(0, 3)} #{shortId.slice(-3)} • {confPct}%
            </text>
          </g>
        )}
      </g>
    );
  }

  const viewW = BASE_W / camera.zoom;
  const viewH = BASE_H / camera.zoom;
  const viewX = camera.cx - viewW / 2;
  const viewY = camera.cy - viewH / 2;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <svg
        ref={svgRef}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        width="100%"
        height="100%"
        style={{
          cursor: placementMode ? "crosshair" : "grab",
          background: "#0F1923",
          display: "block",
          userSelect: "none",
        }}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onClick={handleSvgClick}
      >
        <defs>
          <linearGradient id="roadGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2A2A2A" />
            <stop offset="100%" stopColor="#1E1E1E" />
          </linearGradient>
          <filter id="corridorGlow">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="hospGlow">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* ── Background grid ── */}
        <rect x={-300} y={-300} width={1600} height={1300} fill="#0D1520" />
        {Array.from({ length: 24 }, (_, i) => (
          <line
            key={`gx${i}`}
            x1={i * 50 - 100}
            y1={-100}
            x2={i * 50 - 100}
            y2={850}
            stroke="#141E2A"
            strokeWidth={1}
          />
        ))}
        {Array.from({ length: 18 }, (_, i) => (
          <line
            key={`gy${i}`}
            x1={-100}
            y1={i * 50 - 100}
            x2={1100}
            y2={i * 50 - 100}
            stroke="#141E2A"
            strokeWidth={1}
          />
        ))}

        {/* ── Decorative Smart-City Zone Blocks (non-drivable backdrop) ── */}
        <g style={{ pointerEvents: "none" }} opacity={0.85}>
          {/* North-West Tech Park */}
          <rect x={90} y={80} width={145} height={120} rx={12} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={108} y={98} width={52} height={38} rx={4} fill="#142334" />
          <rect x={170} y={98} width={48} height={82} rx={4} fill="#122030" />
          <rect x={108} y={146} width={52} height={36} rx={8} fill="#0E2822" stroke="#134E4A" strokeWidth={0.8} />

          {/* Civic Central North Plaza */}
          <rect x={365} y={82} width={205} height={122} rx={12} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={385} y={102} width={75} height={46} rx={4} fill="#142334" />
          <rect x={475} y={102} width={75} height={46} rx={4} fill="#142334" />
          <rect x={385} y={158} width={165} height={28} rx={6} fill="#0E2822" stroke="#134E4A" strokeWidth={0.8} />

          {/* North-East District (strictly above J2-H1 road) */}
          <rect x={685} y={76} width={115} height={72} rx={10} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={700} y={90} width={38} height={42} rx={4} fill="#142334" />
          <rect x={748} y={90} width={38} height={42} rx={4} fill="#122030" />

          {/* West Commercial Zone */}
          <rect x={88} y={312} width={145} height={92} rx={10} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={105} y={328} width={50} height={60} rx={4} fill="#142334" />
          <rect x={165} y={328} width={52} height={60} rx={6} fill="#0E2822" stroke="#134E4A" strokeWidth={0.8} />

          {/* East Commercial Zone */}
          <rect x={700} y={312} width={155} height={92} rx={10} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={718} y={328} width={56} height={60} rx={4} fill="#142334" />
          <rect x={784} y={328} width={54} height={60} rx={4} fill="#122030" />

          {/* South Metro Block */}
          <rect x={365} y={505} width={205} height={120} rx={12} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={385} y={522} width={80} height={44} rx={4} fill="#142334" />
          <rect x={475} y={522} width={75} height={84} rx={4} fill="#122030" />
          <rect x={385} y={574} width={80} height={32} rx={6} fill="#0E2822" stroke="#134E4A" strokeWidth={0.8} />

          {/* South-East District */}
          <rect x={695} y={505} width={155} height={120} rx={12} fill="#0F1B29" stroke="#182A3F" strokeWidth={1} />
          <rect x={715} y={524} width={55} height={80} rx={4} fill="#142334" />
          <rect x={780} y={524} width={52} height={80} rx={4} fill="#122030" />
        </g>

        {/* ── Road surfaces (clickable to inspect segment capacity & speed) ── */}
        {ROAD_PAIRS.map(([a, b]) => {
          const na = MAP_NODES[a],
            nb = MAP_NODES[b];
          if (!na || !nb) return null;
          const ang = angle(na.x, na.y, nb.x, nb.y);
          const len = Math.hypot(nb.x - na.x, nb.y - na.y);
          const isEdgeSelected =
            selectedEdge &&
            ((selectedEdge.a === a && selectedEdge.b === b) ||
              (selectedEdge.a === b && selectedEdge.b === a));

          return (
            <g
              key={`road-${a}-${b}`}
              transform={`translate(${na.x},${na.y}) rotate(${(ang * 180) / Math.PI})`}
              style={{ cursor: placementMode ? "crosshair" : "pointer" }}
              onClick={e => {
                if (placementMode || dragRef.current.moved) return;
                e.stopPropagation();
                onSelectNode(null);
                onSelectEdge({ a, b });
                focusOnPoint((na.x + nb.x) / 2, (na.y + nb.y) / 2, 1.45);
              }}
            >
              <rect
                x={0}
                y={-halfRoad}
                width={len}
                height={roadWidth}
                fill="url(#roadGrad)"
                stroke={isEdgeSelected ? "#38BDF8" : "none"}
                strokeWidth={isEdgeSelected ? 2 : 0}
              />
              <line
                x1={0}
                y1={-halfRoad}
                x2={len}
                y2={-halfRoad}
                stroke={isEdgeSelected ? "#38BDF8" : "#3A4050"}
                strokeWidth={isEdgeSelected ? 2 : 1.5}
              />
              <line
                x1={0}
                y1={halfRoad}
                x2={len}
                y2={halfRoad}
                stroke={isEdgeSelected ? "#38BDF8" : "#3A4050"}
                strokeWidth={isEdgeSelected ? 2 : 1.5}
              />
              <line
                x1={0}
                y1={-halfRoad * 0.5}
                x2={len}
                y2={-halfRoad * 0.5}
                stroke="#334155"
                strokeWidth={0.8}
                strokeDasharray="6,8"
                opacity={roadWidthScale > 1.05 ? 0.85 : 0.4}
              />
              <line
                x1={0}
                y1={halfRoad * 0.5}
                x2={len}
                y2={halfRoad * 0.5}
                stroke="#334155"
                strokeWidth={0.8}
                strokeDasharray="6,8"
                opacity={roadWidthScale > 1.05 ? 0.85 : 0.4}
              />
              <line
                x1={0}
                y1={0}
                x2={len}
                y2={0}
                stroke="#64748B"
                strokeWidth={1.2}
                strokeDasharray="12,10"
              />
              {Array.from({ length: Math.max(1, Math.floor(len / 90)) }, (_, i) => {
                const px = 45 + i * 90;
                if (px > len - 35) return null;
                return (
                  <g key={`fwd-${i}`} transform={`translate(${px},${-lane1Offset})`}>
                    <path d="M -6,-3.5 L 4,0 L -6,3.5 Z" fill="#6A7890" opacity={0.8} />
                  </g>
                );
              })}
              {Array.from({ length: Math.max(1, Math.floor(len / 90)) }, (_, i) => {
                const px = 75 + i * 90;
                if (px > len - 20) return null;
                return (
                  <g key={`rev-${i}`} transform={`translate(${px},${lane1Offset})`}>
                    <path d="M 6,-3.5 L -4,0 L 6,3.5 Z" fill="#6A7890" opacity={0.8} />
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* ── Green corridor highlight ── */}
        {active && corridorPath && (
          <>
            <path
              d={corridorPath}
              fill="none"
              stroke="#00FF88"
              strokeWidth={Math.max(16, roadWidth - 6)}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.18}
              filter="url(#corridorGlow)"
            />
            <path
              d={corridorPath}
              fill="none"
              stroke="#00FF88"
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="20,12"
              opacity={0.9}
              filter="url(#corridorGlow)"
            >
              <animate
                attributeName="stroke-dashoffset"
                from="0"
                to="-32"
                dur="0.8s"
                repeatCount="indefinite"
              />
            </path>
          </>
        )}

        {/* ── Intersection circles, inadequacy warning rings & sensed pills ── */}
        {["J1", "J2", "J3", "J4", "J5"].map(id => {
          const n = MAP_NODES[id];
          const ctrl = signals[id];
          const hasEmergency = ctrl?.emergency_override;
          const isInadequate = !!ctrl?.signal_inadequate;
          const isSelected = selectedNodeId === id;
          const camTele = cameraTelemetry?.[id];
          const sensedLive = camTele?.live_in_fov ?? 0;
          const sensedTotal = camTele?.total_sensed ?? 0;

          return (
            <g
              key={`inter-${id}`}
              style={{ cursor: placementMode ? "crosshair" : "pointer" }}
              onClick={e => {
                if (placementMode || dragRef.current.moved) return;
                e.stopPropagation();
                onSelectEdge(null);
                onSelectNode(id);
                focusOnPoint(n.x, n.y, 1.85);
              }}
            >
              {hasEmergency && (
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={interR + 8}
                  fill="none"
                  stroke="#00FF88"
                  strokeWidth={2}
                  opacity={0.6}
                >
                  <animate
                    attributeName="r"
                    values={`${interR}; ${interR + 14}; ${interR}`}
                    dur="1s"
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="opacity"
                    values="0.8;0;0.8"
                    dur="1s"
                    repeatCount="indefinite"
                  />
                </circle>
              )}

              {isInadequate && !hasEmergency && (
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={interR + 7}
                  fill="none"
                  stroke="#FF6B00"
                  strokeWidth={2.5}
                >
                  <animate
                    attributeName="r"
                    values={`${interR + 2}; ${interR + 14}; ${interR + 2}`}
                    dur="1.1s"
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="opacity"
                    values="0.95;0.15;0.95"
                    dur="1.1s"
                    repeatCount="indefinite"
                  />
                </circle>
              )}

              {isSelected && (
                <circle
                  cx={n.x}
                  cy={n.y}
                  r={interR + 4}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  strokeDasharray="5,3"
                />
              )}

              <circle
                cx={n.x}
                cy={n.y}
                r={interR}
                fill="#252B35"
                stroke={
                  hasEmergency
                    ? "#00FF88"
                    : isInadequate
                    ? "#FF8800"
                    : isSelected
                    ? "#38BDF8"
                    : "#3A4455"
                }
                strokeWidth={hasEmergency || isInadequate || isSelected ? 2.5 : 1.5}
              />
              <circle
                cx={n.x}
                cy={n.y}
                r={interR * 0.45}
                fill="none"
                stroke="#4A5560"
                strokeWidth={1}
              />
              <text
                x={n.x}
                y={n.y + 4}
                textAnchor="middle"
                fontSize={10}
                fill="#CBD5E1"
                fontWeight="bold"
              >
                {id}
              </text>

              {/* Clean live Signal Timer / AI Adaptation indicator */}
              {layers.signalTimers && ctrl && (
                <g transform={`translate(${n.x}, ${n.y + interR + 12})`} style={{ pointerEvents: "none" }}>
                  <rect
                    x={-28}
                    y={-6}
                    width={56}
                    height={12}
                    rx={3}
                    fill="#07111C"
                    stroke={
                      hasEmergency
                        ? "#00FF88"
                        : ctrl.phase_state === "green" && (ctrl.allocated_green ?? 12) > 15
                        ? "#10B981"
                        : "#1E3A5F"
                    }
                    strokeWidth={0.8}
                  />
                  <text
                    x={0}
                    y={2.5}
                    textAnchor="middle"
                    fontSize={6.5}
                    fontWeight="bold"
                    fill={
                      hasEmergency
                        ? "#00FF88"
                        : ctrl.phase_state === "yellow"
                        ? "#FACC15"
                        : ctrl.phase_state === "all_red"
                        ? "#F87171"
                        : (ctrl.allocated_green ?? 12) > 15
                        ? "#34D399"
                        : "#93C5FD"
                    }
                  >
                    {hasEmergency
                      ? "CORRIDOR"
                      : `P${ctrl.current_phase} ${Math.max(0, Math.ceil(ctrl.phase_remaining ?? 0))}s${
                          (ctrl.allocated_green ?? 12) > 15 && ctrl.control_mode !== "fixed" ? " +AI" : ""
                        }`}
                  </text>
                </g>
              )}

              {/* Live Sensed Count Pill (only shown when Detection Labels or zoomed in) */}
              {(layers.detectionLabels || camera.zoom >= 1.4) && (
                <g transform={`translate(${n.x + interR + 6}, ${n.y - interR + 2})`}>
                  <rect
                    x={0}
                    y={-8}
                    width={56}
                    height={15}
                    rx={4}
                    fill="#071320"
                    stroke={sensedLive > 0 ? "#00FFAA" : "#1E3A5F"}
                    strokeWidth={0.9}
                  />
                  <text x={28} y={2} textAnchor="middle" fontSize={7} fontWeight="bold" fill="#7DD3FC">
                    CAM {sensedLive}/{sensedTotal}
                  </text>
                </g>
              )}

              {/* Inadequate badge above node */}
              {isInadequate && !hasEmergency && (layers.sharedLaneDetails || ctrl?.control_mode === "fixed" || isSelected) && (
                <g transform={`translate(${n.x}, ${n.y - interR - 14})`}>
                  <rect
                    x={-54}
                    y={-8}
                    width={108}
                    height={14}
                    rx={3.5}
                    fill="#3B1500"
                    stroke="#FF8800"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={1.5}
                    textAnchor="middle"
                    fontSize={6.5}
                    fontWeight="bold"
                    fill="#FBBF24"
                  >
                    ⚠ SIGNAL INADEQUATE
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {renderApproachInfrastructure()}

        {/* ── Hospitals ── */}
        {[
          { id: "H1", x: MAP_NODES.H1.x, y: MAP_NODES.H1.y, label: "H1 — City Hospital" },
          { id: "H2", x: MAP_NODES.H2.x, y: MAP_NODES.H2.y, label: "H2 — General Hospital" },
        ].map(h => {
          const isTarget = emergency.active?.hospital_id === h.id;
          return (
            <g key={h.id} filter={isTarget ? "url(#hospGlow)" : undefined}>
              {isTarget && (
                <circle
                  cx={h.x}
                  cy={h.y}
                  r={34}
                  fill="none"
                  stroke="#00FF88"
                  strokeWidth={2}
                  opacity={0.7}
                >
                  <animate attributeName="r" values="30;42;30" dur="1.2s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.7;0.1;0.7" dur="1.2s" repeatCount="indefinite" />
                </circle>
              )}
              <rect
                x={h.x - 20}
                y={h.y - 22}
                width={40}
                height={34}
                rx={4}
                fill="#102030"
                stroke={isTarget ? "#00FF88" : "#00CC66"}
                strokeWidth={isTarget ? 2.5 : 1.5}
              />
              <rect x={h.x - 3} y={h.y - 16} width={6} height={20} rx={1} fill="#FF3B3B" />
              <rect x={h.x - 10} y={h.y - 9} width={20} height={6} rx={1} fill="#FF3B3B" />
              <text x={h.x} y={h.y + 22} textAnchor="middle" fontSize={9} fill="#00CC66" fontWeight="bold">
                {h.id}
              </text>
              <text x={h.x} y={h.y + 34} textAnchor="middle" fontSize={8} fill="#559977">
                {h.label}
              </text>
            </g>
          );
        })}

        {vehicles.map(v => renderVehicle(v))}

        {placementMode && (
          <text
            x={475}
            y={36}
            textAnchor="middle"
            fontSize={13}
            fill="#FFD700"
            fontWeight="bold"
            style={{ pointerEvents: "none" }}
          >
            🚑 Click anywhere on a road to place the ambulance
          </text>
        )}
      </svg>

      {active && (
        <div style={{
          position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)",
          background: "rgba(0, 26, 0, 0.92)", border: "1px solid #00FF88",
          color: "#00FF88", padding: "5px 16px", borderRadius: 6,
          fontSize: 11, fontWeight: 800, letterSpacing: 0.6, pointerEvents: "none",
          boxShadow: "0 0 14px rgba(0,255,136,0.28)",
        }}>
          🚨 EMERGENCY GREEN CORRIDOR ACTIVE 🚨
        </div>
      )}

      {emergency.active?.stage === "Hospital Reached" && (
        <div style={{
          position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)",
          background: "rgba(0, 21, 0, 0.95)", border: "1.5px solid #00FF88",
          color: "#00FF88", padding: "6px 16px", borderRadius: 6,
          fontSize: 11, fontWeight: 800, pointerEvents: "none",
        }}>
          ✅ MISSION COMPLETE — AMBULANCE REACHED {emergency.active.hospital_name}
        </div>
      )}

      {/* ── Zoom & Pan Controls Overlay (Top-Right) ── */}
      <div style={{
        position: "absolute", top: 10, right: 12,
        display: "flex", flexDirection: "column", gap: 4,
        background: "rgba(10, 16, 24, 0.9)",
        border: "1px solid #1E3048", borderRadius: 8, padding: 5,
      }}>
        <button onClick={() => zoomBy(1.2)} title="Zoom In" style={zoomBtnStyle}>
          <ZoomIn size={14} />
        </button>
        <button onClick={() => zoomBy(0.83)} title="Zoom Out" style={zoomBtnStyle}>
          <ZoomOut size={14} />
        </button>
        <button onClick={resetView} title="Fit Network to Screen" style={zoomBtnStyle}>
          <Maximize2 size={13} />
        </button>
        <div style={{ fontSize: 9, textAlign: "center", color: "#64748B", paddingTop: 2 }}>
          {camera.zoom.toFixed(1)}x
        </div>
      </div>

      {/* ── Helpful micro-hint at bottom-left ── */}
      <div style={{
        position: "absolute", bottom: 8, left: 12,
        fontSize: 9, color: "#64748B", background: "rgba(10,16,24,0.75)",
        padding: "3px 8px", borderRadius: 4, border: "1px solid #182536",
        pointerEvents: "none",
      }}>
        Click any node (J1–J5) or road segment to inspect • Scroll to zoom • Drag to pan
      </div>
    </div>
  );
};

const zoomBtnStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#121E2E",
  border: "1px solid #243B55",
  borderRadius: 5,
  color: "#93C5FD",
  cursor: "pointer",
};

export default RoadMap;
