import React from 'react';
import { LAB_BOUNDS, LAB_DEVICES, LAB_ROOMS } from '../shared/labMap.ts';
import type { InfectionMatchState, PlayerSimState } from '../shared/types.ts';

interface InfectionMinimapProps {
  infection: InfectionMatchState;
  localPlayer?: PlayerSimState;
}

const WORLD_SPAN = LAB_BOUNDS.maxX - LAB_BOUNDS.minX;

function toPct(val: number, min: number): number {
  return ((val - min) / WORLD_SPAN) * 100;
}

const InfectionMinimapInner: React.FC<InfectionMinimapProps> = ({
  infection,
  localPlayer,
}) => {
  const isLocalInfected = localPlayer?.role === 'infected';

  return (
    <div className="pointer-events-none relative w-[86px] h-[86px] sm:w-[110px] sm:h-[110px] md:w-[132px] md:h-[132px] compact-h:w-[82px] compact-h:h-[82px] rounded-xl bg-[#0F172A]/76 border-2 border-[#1c0d06] shadow-[0_3px_0_#1c0d06] overflow-hidden">
      {/* 9 Rooms Layout */}
      {LAB_ROOMS.map((r) => {
        const left = toPct(r.minX, LAB_BOUNDS.minX);
        const top = toPct(r.minZ, LAB_BOUNDS.minZ);
        const width = ((r.maxX - r.minX) / WORLD_SPAN) * 100;
        const height = ((r.maxZ - r.minZ) / WORLD_SPAN) * 100;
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
            className="absolute border border-slate-900/80 flex items-center justify-center"
          >
            <span className="text-[6px] sm:text-[7px] font-extrabold uppercase tracking-tighter text-white/55 select-none">
              {r.shortLabel}
            </span>
          </div>
        );
      })}

      {/* Doors */}
      {infection.doors.map((d) => {
        const left = toPct(d.pos.x, LAB_BOUNDS.minX);
        const top = toPct(d.pos.z, LAB_BOUNDS.minZ);
        const bg =
          d.lockedTimer > 0
            ? '#EF4444'
            : d.kind === 'exit'
              ? infection.exitUnlocked
                ? '#10B981'
                : '#EF4444'
              : d.open
                ? '#38BDF8'
                : '#F97316';
        return (
          <div
            key={d.id}
            style={{
              left: `${left}%`,
              top: `${top}%`,
              backgroundColor: bg,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-2 h-1 sm:w-2.5 sm:h-1.5 rounded-xs border border-black/70"
          />
        );
      })}

      {/* Active Objectives & Exit Beacon */}
      {infection.objectives
        .filter((o) => o.active)
        .map((o) => {
          const left = toPct(o.pos.x, LAB_BOUNDS.minX);
          const top = toPct(o.pos.z, LAB_BOUNDS.minZ);
          return (
            <div
              key={o.id}
              style={{ left: `${left}%`, top: `${top}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-xs border border-black rotate-45 ${
                o.completed ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
              }`}
            />
          );
        })}

      {/* Utility Stations (Radar, Power, Exit) */}
      {LAB_DEVICES.filter((d) => d.kind === 'exit' || d.kind === 'generator' || d.kind === 'radar').map(
        (d) => {
          const left = toPct(d.pos.x, LAB_BOUNDS.minX);
          const top = toPct(d.pos.z, LAB_BOUNDS.minZ);
          const color =
            d.kind === 'exit'
              ? infection.exitUnlocked
                ? '#10B981'
                : '#EF4444'
              : d.kind === 'generator'
                ? '#FACC15'
                : '#818CF8';
          return (
            <div
              key={d.id}
              style={{ left: `${left}%`, top: `${top}%`, backgroundColor: color }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full border border-black"
            />
          );
        },
      )}

      {/* Privacy-Filtered Blips (Fellow Infected for Infected; All Blips ONLY while Security Radar Active) */}
      {infection.radarBlips.map((b, idx) => {
        const left = toPct(b.x, LAB_BOUNDS.minX);
        const top = toPct(b.z, LAB_BOUNDS.minZ);
        const isInfBlip = (isLocalInfected || infection.radarActiveTimer > 0) && b.isInfected;
        return (
          <div
            key={idx}
            style={{ left: `${left}%`, top: `${top}%` }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full border border-white ${
              isInfBlip ? 'bg-rose-500 animate-pulse' : 'bg-sky-400'
            }`}
          />
        );
      })}

      {/* Local Player Dot */}
      {localPlayer && (
        <div
          style={{
            left: `${toPct(localPlayer.pos.x, LAB_BOUNDS.minX)}%`,
            top: `${toPct(localPlayer.pos.z, LAB_BOUNDS.minZ)}%`,
          }}
          className={`absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-white shadow-sm ${
            localPlayer.alive === false
              ? 'bg-slate-400'
              : isLocalInfected
                ? 'bg-rose-500'
                : 'bg-emerald-400'
          }`}
        />
      )}

      {/* Radar Sweep Ring */}
      {infection.radarActiveTimer > 0 && (
        <div className="absolute inset-0 border-2 border-indigo-400/70 rounded-2xl animate-pulse pointer-events-none" />
      )}
    </div>
  );
};

export const InfectionMinimap = React.memo(InfectionMinimapInner);
