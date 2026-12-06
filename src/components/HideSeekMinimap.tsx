import React from 'react';
import { COMPLEX_BOUNDS, COMPLEX_CORRIDORS, COMPLEX_ROOMS } from '../shared/complexMap.ts';
import type { HideSeekMatchState, PlayerSimState } from '../shared/types.ts';

interface HideSeekMinimapProps {
  hideSeek: HideSeekMatchState;
  localPlayer?: PlayerSimState;
}

const SPAN_X = COMPLEX_BOUNDS.maxX - COMPLEX_BOUNDS.minX; // 58m
const SPAN_Z = COMPLEX_BOUNDS.maxZ - COMPLEX_BOUNDS.minZ; // 36m

function toPctX(val: number): number {
  return ((val - COMPLEX_BOUNDS.minX) / SPAN_X) * 100;
}

function toPctZ(val: number): number {
  return ((val - COMPLEX_BOUNDS.minZ) / SPAN_Z) * 100;
}

const HideSeekMinimapInner: React.FC<HideSeekMinimapProps> = ({
  hideSeek,
  localPlayer,
}) => {
  const isSeeker = localPlayer?.hsRole === 'seeker';
  const isAlive = localPlayer?.alive !== false;

  return (
    <div className="pointer-events-none relative w-[104px] h-[64px] sm:w-[136px] sm:h-[84px] md:w-[168px] md:h-[104px] compact-h:w-[100px] compact-h:h-[62px] rounded-xl bg-[#070B14]/76 border-2 border-[#1c0d06] shadow-[0_3px_0_#1c0d06] overflow-hidden">
      {/* Connecting Corridors */}
      {COMPLEX_CORRIDORS.map((c) => {
        const left = toPctX(c.minX);
        const top = toPctZ(c.minZ);
        const width = ((c.maxX - c.minX) / SPAN_X) * 100;
        const height = ((c.maxZ - c.minZ) / SPAN_Z) * 100;
        return (
          <div
            key={c.id}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: `${width}%`,
              height: `${height}%`,
            }}
            className="absolute border border-slate-900/70 bg-slate-600/75"
          />
        );
      })}

      {/* Compact Skeld Rooms Layout */}
      {COMPLEX_ROOMS.map((r) => {
        const left = toPctX(r.minX);
        const top = toPctZ(r.minZ);
        const width = ((r.maxX - r.minX) / SPAN_X) * 100;
        const height = ((r.maxZ - r.minZ) / SPAN_Z) * 100;
        return (
          <div
            key={r.id}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              width: `${width}%`,
              height: `${height}%`,
              backgroundColor: r.floorColor,
            }}
            className="absolute border border-slate-950/85 flex items-center justify-center"
          >
            <span className="text-[4.5px] sm:text-[6px] font-extrabold uppercase tracking-tighter text-white/75 select-none leading-none text-center px-0.5 truncate">
              {r.shortLabel}
            </span>
          </div>
        );
      })}

      {/* Doors */}
      {hideSeek.doors.map((d) => {
        const left = toPctX(d.pos.x);
        const top = toPctZ(d.pos.z);
        const bg =
          d.kind === 'lockdown'
            ? d.open
              ? '#10B981'
              : '#EF4444'
            : d.open
              ? '#38BDF8'
              : '#F97316';
        return (
          <div
            key={d.id}
            style={{ left: `${left}%`, top: `${top}%`, backgroundColor: bg }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-1.5 h-1 sm:w-2 sm:h-1.5 rounded-xs border border-black/70"
          />
        );
      })}

      {/* Static Hiding Spot Positions (ONLY shown to Hiders, without occupancy leaks) */}
      {!isSeeker &&
        hideSeek.hidingSpots.map((spot) => {
          const left = toPctX(spot.pos.x);
          const top = toPctZ(spot.pos.z);
          return (
            <div
              key={spot.id}
              style={{ left: `${left}%`, top: `${top}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full border border-black/80 ${
                spot.occupiedByMe ? 'bg-emerald-300 ring-1 ring-white' : 'bg-amber-300/70'
              }`}
            />
          );
        })}

      {/* Local Player Dot */}
      {localPlayer && (
        <div
          style={{
            left: `${toPctX(localPlayer.pos.x)}%`,
            top: `${toPctZ(localPlayer.pos.z)}%`,
          }}
          className={`absolute -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border-2 border-white shadow-sm ${
            !isAlive
              ? 'bg-slate-400'
              : isSeeker
                ? 'bg-rose-500'
                : 'bg-emerald-400'
          }`}
        />
      )}
    </div>
  );
};

export const HideSeekMinimap = React.memo(HideSeekMinimapInner);
