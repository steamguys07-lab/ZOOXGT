import React, { useMemo } from 'react';
import {
  CIRCUIT_ALT_MINIMAP_POINTS,
  CIRCUIT_BOUNDS,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_MINIMAP_POINTS,
  CIRCUIT_POINT_TO_POINT,
  CIRCUIT_SAMPLES,
  CIRCUIT_TRACK_ID,
} from '../shared/trackMap.ts';
import type { PlayerSimState } from '../shared/types.ts';

interface CarChaosMinimapProps {
  players: PlayerSimState[];
  localPlayerId: string;
}

const SVG_W = 180;
const SVG_H = 152;
const PAD = 12;

let SPAN_X = 1;
let SPAN_Z = 1;
let SCALE = 1;
let OFF_X = 0;
let OFF_Y = 0;

// La pista attiva puo' cambiare (Gran Premio / VELTRIX Ring): ricalcola la trasformazione a ogni render.
function refreshTransform(): void {
  SPAN_X = Math.max(1, CIRCUIT_BOUNDS.maxX - CIRCUIT_BOUNDS.minX);
  SPAN_Z = Math.max(1, CIRCUIT_BOUNDS.maxZ - CIRCUIT_BOUNDS.minZ);
  SCALE = Math.min((SVG_W - PAD * 2) / SPAN_X, (SVG_H - PAD * 2) / SPAN_Z);
  OFF_X = (SVG_W - SPAN_X * SCALE) * 0.5;
  OFF_Y = (SVG_H - SPAN_Z * SCALE) * 0.5;
}
refreshTransform();

function mapX(wx: number): number {
  return OFF_X + (wx - CIRCUIT_BOUNDS.minX) * SCALE;
}

function mapY(wz: number): number {
  return OFF_Y + (wz - CIRCUIT_BOUNDS.minZ) * SCALE;
}

const CarChaosMinimapInner: React.FC<CarChaosMinimapProps> = ({
  players,
  localPlayerId,
}) => {
  refreshTransform();
  const trackKey = CIRCUIT_TRACK_ID;
  const { pathD, altPathD, finishLine } = useMemo(() => {
    const pts = CIRCUIT_MINIMAP_POINTS.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`);
    const d = pts.length > 0 ? `M ${pts.join(' L ')}${CIRCUIT_POINT_TO_POINT ? '' : ' Z'}` : '';
    const altPts = CIRCUIT_ALT_MINIMAP_POINTS.map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.z).toFixed(1)}`);
    const altD = altPts.length > 0 ? `M ${altPts.join(' L ')}` : '';
    const sf = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX] || CIRCUIT_SAMPLES[0];
    const sx = mapX(sf.pos.x);
    const sy = mapY(sf.pos.z);
    const rx = sf.right.x * 5.5;
    const ry = sf.right.z * 5.5;
    return {
      pathD: d,
      altPathD: altD,
      finishLine: {
        x1: sx - rx,
        y1: sy - ry,
        x2: sx + rx,
        y2: sy + ry,
      },
    };
  }, [trackKey]);

  const localPlayer = players.find((p) => p.playerId === localPlayerId) || players[0];

  return (
    <div className="pointer-events-none relative w-[72px] h-[60px] min-[420px]:w-[82px] min-[420px]:h-[68px] compact-h:w-[78px] compact-h:h-[64px] md:w-[118px] md:h-[98px] rounded-xl bg-[#07153D]/72 border border-[#38BDF8]/55 shadow-[0_2px_8px_rgba(0,0,0,0.35)] overflow-hidden">
      <svg viewBox={`0 0 ${SVG_W} ${SVG_H}`} className="w-full h-full">
        {/* Alternate Canyon / Mud Branch */}
        {altPathD && (
          <>
            <path
              d={altPathD}
              fill="none"
              stroke="#0F172A"
              strokeWidth="10.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={altPathD}
              fill="none"
              stroke="#F59E0B"
              strokeOpacity="0.55"
              strokeWidth="8.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={altPathD}
              fill="none"
              stroke="#D97706"
              strokeWidth="5.2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Track outer curb */}
        <path
          d={pathD}
          fill="none"
          stroke="#0F172A"
          strokeWidth="11.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Track inner glowing border */}
        <path
          d={pathD}
          fill="none"
          stroke="#38BDF8"
          strokeOpacity="0.45"
          strokeWidth="9"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Asphalt ribbon */}
        <path
          d={pathD}
          fill="none"
          stroke="#CBD5E1"
          strokeWidth="5.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Start / Finish Marker */}
        <line
          x1={finishLine.x1}
          y1={finishLine.y1}
          x2={finishLine.x2}
          y2={finishLine.y2}
          stroke="#FACC15"
          strokeWidth="3.2"
          strokeLinecap="round"
        />

        {/* Opponent Dots */}
        {players.map((p) => {
          if (p.playerId === localPlayer?.playerId) return null;
          const cx = mapX(p.pos.x);
          const cy = mapY(p.pos.z);
          const color = p.carEliminated
            ? '#64748B'
            : p.carConfig?.bodyColor || p.skin?.bodyColor || '#F97316';
          return (
            <circle
              key={p.playerId}
              cx={cx}
              cy={cy}
              r={p.carEliminated ? 2.8 : 3.8}
              fill={color}
              fillOpacity={p.carEliminated ? 0.4 : 1}
              stroke="#0F172A"
              strokeOpacity={p.carEliminated ? 0.45 : 1}
              strokeWidth="1.6"
            />
          );
        })}

        {/* Local Player Directional Chevron */}
        {localPlayer && (
          <g
            opacity={localPlayer.carEliminated ? 0.35 : 1}
            transform={`translate(${mapX(localPlayer.pos.x).toFixed(1)}, ${mapY(localPlayer.pos.z).toFixed(1)}) rotate(${((Math.atan2(Math.sin(localPlayer.yaw), -Math.cos(localPlayer.yaw)) * 180) / Math.PI).toFixed(1)})`}
          >
            <circle r="6.8" fill="rgba(250, 204, 21, 0.28)" />
            <polygon
              points="0,-6.2 5,5.2 0,2.5 -5,5.2"
              fill="#FACC15"
              stroke="#0F172A"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </g>
        )}
      </svg>
    </div>
  );
};

export const CarChaosMinimap = React.memo(CarChaosMinimapInner);
