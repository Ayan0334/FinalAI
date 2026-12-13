// FinalAI — Visual Map Legend Overlay

import React from "react";
import { X, HelpCircle } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

const MapLegend: React.FC<Props> = ({ open, onClose }) => {
  if (!open) return null;

  const items = [
    {
      swatch: <span style={{ ...dotStyle, background: "#38BDF8", boxShadow: "0 0 8px #38BDF8" }} />,
      title: "AI Camera & FOV Detection Cone",
      desc: "Mounted at every stop line. Projects a radar/vision cone down both incoming lanes and flashes emerald when counting vehicles.",
    },
    {
      swatch: (
        <span style={{
          display: "inline-block", width: 16, height: 10,
          border: "1.5px dashed #00FFAA", background: "rgba(0,255,170,0.12)", borderRadius: 2,
        }} />
      ),
      title: "Live Bounding Box & Confidence",
      desc: "Appears as vehicles enter the camera FOV cone with live class ID and AI detection confidence (94%–99%).",
    },
    {
      swatch: (
        <span style={{
          display: "inline-block", width: 18, height: 6,
          borderTop: "2px solid #94A3B8", borderLeft: "2px solid #94A3B8", borderRight: "2px solid #94A3B8",
        }} />
      ),
      title: "Shared 2-Lane Signal Bracket",
      desc: "One signal head coupled across Lane 1 (↑ Straight) and Lane 2 (↑→ Straight + Right) — showing why static splits starve dual-lane queues.",
    },
    {
      swatch: <span style={{ ...dotStyle, background: "transparent", border: "2px solid #FF8800" }} />,
      title: "⚠ Signal Inadequacy Ring",
      desc: "Pulses around any node where queued vehicles across 2 shared lanes exceed what the current green phase can clear.",
    },
    {
      swatch: <span style={{ ...dotStyle, background: "#00FF88", boxShadow: "0 0 8px #00FF88" }} />,
      title: "Emergency Green Corridor",
      desc: "Dijkstra shortest-cost path to the nearest operational hospital with lookahead green-light pre-emption along approaching junctions.",
    },
  ];

  return (
    <div style={{
      position: "absolute",
      bottom: 44,
      left: 14,
      width: 340,
      background: "rgba(8, 14, 23, 0.96)",
      border: "1px solid #243B55",
      borderRadius: 10,
      padding: 12,
      boxShadow: "0 10px 30px rgba(0,0,0,0.65)",
      zIndex: 50,
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, fontWeight: 800, color: "#7DD3FC" }}>
          <HelpCircle size={13} /> VISUAL SYSTEM LEGEND
        </div>
        <button
          onClick={onClose}
          style={{
            background: "#132030", border: "1px solid #243850", borderRadius: 4,
            color: "#94A3B8", width: 22, height: 22, display: "flex",
            alignItems: "center", justifyContent: "center", cursor: "pointer",
          }}
        >
          <X size={12} />
        </button>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {items.map(it => (
          <div key={it.title} style={{ display: "flex", gap: 9, alignItems: "flex-start" }}>
            <div style={{ width: 22, display: "flex", justifyContent: "center", paddingTop: 3, flexShrink: 0 }}>
              {it.swatch}
            </div>
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: "#E2E8F0" }}>{it.title}</div>
              <div style={{ fontSize: 9, color: "#94A3B8", lineHeight: 1.35, marginTop: 1 }}>
                {it.desc}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const dotStyle: React.CSSProperties = {
  display: "inline-block",
  width: 11,
  height: 11,
  borderRadius: "50%",
};

export default MapLegend;
