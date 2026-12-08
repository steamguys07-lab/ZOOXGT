import { decalPreviewUrl } from '../game/carStyle.ts';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Car,
  Check,
  Coins,
  Disc,
  Flame,
  Lock,
  Palette,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  User,
} from 'lucide-react';
import {
  ANIMAL_CHARACTERS,
  CAR_BODY_COLORS,
  CAR_DECALS,
  CAR_MODELS,
  CAR_PAINT_FINISHES,
  CAR_RARITY_META,
  CAR_SPOILERS,
  CAR_TRAILS,
  CAR_WHEELS,
  CarConfig,
  CarDecalId,
  CarModelDef,
  CarModelId,
  CarPaintFinish,
  CarRarity,
  CarSpoilerId,
  CarTrailId,
  CarWheelId,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  findColorIdByHex,
  getAnimalDef,
  getCarModelDef,
  GraphicsQuality,
  normalizeCarConfig,
} from '../shared/types.ts';
import { useAnimalThumbnail, useCarThumbnail } from '../game/studioThumbnails.ts';
import { CarStudio3D, GarageFocusMode } from './CarStudio3D.tsx';

type GarageCategory = 'car' | 'driver' | 'color' | 'wheels' | 'style';

interface LockedPreviewState {
  car?: CarModelId;
  driver?: string;
  color?: string;
  finish?: CarPaintFinish;
  wheel?: CarWheelId;
  rim?: string;
  spoiler?: CarSpoilerId;
  decal?: CarDecalId;
  trail?: CarTrailId;
}

interface LockedCandidate {
  kind: keyof LockedPreviewState;
  itemId: string;
  value: string;
  name: string;
  price: number;
  rarity: CarRarity;
}

interface CarGaragePanelProps {
  carConfig?: CarConfig;
  skin?: CharacterSkin;
  coins?: number;
  unlockedCosmetics?: string[];
  quality?: GraphicsQuality;
  onSaveCar: (car: CarConfig) => Promise<void>;
  onUpdateSkin?: (skin: CharacterSkin) => Promise<void>;
  onUnlockItem?: (itemId: string) => Promise<void>;
  onClose?: () => void;
  title?: string;
}

const GARAGE_CATEGORIES: {
  id: GarageCategory;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'car', label: 'Auto', icon: Car },
  { id: 'driver', label: 'Pilota', icon: User },
  { id: 'color', label: 'Colore', icon: Palette },
  { id: 'wheels', label: 'Ruote', icon: Disc },
  { id: 'style', label: 'Stile', icon: Sparkles },
];

const StatDotsCell = React.memo(function StatDotsCell({
  label,
  value,
  dotColor,
}: {
  label: string;
  value: number;
  dotColor: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs compact-h:text-[10px]">
      <span className="font-bold text-sky-100/90 truncate">{label}</span>
      <div className="flex items-center gap-1 compact-h:gap-0.5 shrink-0">
        {[1, 2, 3, 4, 5].map((dot) => (
          <span
            key={dot}
            className="w-2 h-2 sm:w-2.5 sm:h-2.5 compact-h:w-1.5 compact-h:h-1.5 rounded-full border border-[#07153D]"
            style={{
              backgroundColor: dot <= value ? dotColor : 'rgba(15, 23, 42, 0.7)',
              boxShadow: dot <= value ? `0 0 6px ${dotColor}80` : 'none',
            }}
          />
        ))}
      </div>
    </div>
  );
});

const CarThumbnailImg = React.memo(function CarThumbnailImg({
  modelId,
  bodyColor,
  paintFinish,
  extra,
  className = 'w-20 h-12 object-contain',
}: {
  modelId: CarModelId;
  bodyColor: string;
  paintFinish: CarPaintFinish;
  extra?: Partial<CarConfig>;
  className?: string;
}) {
  const thumb = useCarThumbnail(modelId, bodyColor, paintFinish, extra);
  if (!thumb) {
    return (
      <div className={`${className} flex items-center justify-center`}>
        <Car className="w-6 h-6 text-sky-200/70" />
      </div>
    );
  }
  return <img src={thumb} alt={modelId} className={className} draggable={false} />;
});

const DriverThumbnailImg = React.memo(function DriverThumbnailImg({
  characterId,
  accentColor,
  name,
  className = 'w-14 h-14 object-contain',
}: {
  characterId: string;
  accentColor: string;
  name: string;
  className?: string;
}) {
  const thumb = useAnimalThumbnail(characterId);
  if (!thumb) {
    return (
      <div
        className={`${className} rounded-xl flex items-center justify-center font-display text-xs font-extrabold text-white`}
        style={{ backgroundColor: `${accentColor}44` }}
      >
        {name.slice(0, 2).toUpperCase()}
      </div>
    );
  }
  return <img src={thumb} alt={name} className={className} draggable={false} />;
});

const WheelPreviewSvg = React.memo(function WheelPreviewSvg({
  wheelId,
  rimColor,
}: {
  wheelId: CarWheelId;
  rimColor: string;
}) {
  return (
    <svg viewBox="0 0 48 48" className="w-10 h-10 sm:w-11 sm:h-11 drop-shadow">
      {wheelId === 'truck' &&
        Array.from({ length: 10 }).map((_, idx) => {
          const ang = (idx / 10) * Math.PI * 2;
          return (
            <rect
              key={idx}
              x={22}
              y={1}
              width="4"
              height="4"
              rx="1"
              fill="#0F172A"
              transform={`rotate(${(ang * 180) / Math.PI} 24 24)`}
            />
          );
        })}

      <circle
        cx="24"
        cy="24"
        r={wheelId === 'truck' ? 20 : 19}
        fill={wheelId === 'dark' ? '#090D16' : '#1E293B'}
        stroke="#0F172A"
        strokeWidth="2.6"
      />

      <circle
        cx="24"
        cy="24"
        r={wheelId === 'future' ? 14 : wheelId === 'truck' ? 11.2 : 13.2}
        fill={wheelId === 'future' || wheelId === 'dark' ? '#0F172A' : '#334155'}
        stroke={rimColor}
        strokeWidth={wheelId === 'future' ? '2.6' : '2.2'}
      />

      {wheelId === 'racing' &&
        Array.from({ length: 5 }).map((_, idx) => {
          const deg = idx * 72;
          return (
            <g key={idx} transform={`rotate(${deg} 24 24)`}>
              <line x1="24" y1="24" x2="20" y2="11.5" stroke={rimColor} strokeWidth="2.1" strokeLinecap="round" />
              <line x1="24" y1="24" x2="28" y2="11.5" stroke={rimColor} strokeWidth="2.1" strokeLinecap="round" />
            </g>
          );
        })}

      {wheelId === 'default' && (
        <>
          {Array.from({ length: 6 }).map((_, idx) => {
            const ang = (idx / 6) * Math.PI * 2;
            return (
              <line
                key={idx}
                x1="24"
                y1="24"
                x2={24 + Math.cos(ang) * 12.2}
                y2={24 + Math.sin(ang) * 12.2}
                stroke={rimColor}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            );
          })}
          <circle cx="24" cy="24" r="6.8" fill="none" stroke="#E2E8F0" strokeWidth="1.4" />
        </>
      )}

      {wheelId === 'truck' && (
        <>
          {Array.from({ length: 5 }).map((_, idx) => {
            const ang = (idx / 5) * Math.PI * 2;
            return (
              <line
                key={idx}
                x1="24"
                y1="24"
                x2={24 + Math.cos(ang) * 10.6}
                y2={24 + Math.sin(ang) * 10.6}
                stroke={rimColor}
                strokeWidth="3.3"
                strokeLinecap="round"
              />
            );
          })}
          {Array.from({ length: 8 }).map((_, idx) => {
            const ang = (idx / 8) * Math.PI * 2;
            return (
              <circle
                key={`b${idx}`}
                cx={24 + Math.cos(ang) * 12.4}
                cy={24 + Math.sin(ang) * 12.4}
                r="1.2"
                fill="#E2E8F0"
              />
            );
          })}
        </>
      )}

      {wheelId === 'future' && (
        <>
          {Array.from({ length: 7 }).map((_, idx) => {
            const deg = idx * (360 / 7);
            return (
              <path
                key={idx}
                d="M24 24 Q28 17 31 12"
                fill="none"
                stroke={rimColor}
                strokeWidth="2.4"
                strokeLinecap="round"
                transform={`rotate(${deg} 24 24)`}
              />
            );
          })}
          <circle cx="24" cy="24" r="5.5" fill="none" stroke={rimColor} strokeWidth="1.8" />
        </>
      )}

      {wheelId === 'dark' &&
        Array.from({ length: 9 }).map((_, idx) => {
          const ang = (idx / 9) * Math.PI * 2;
          return (
            <line
              key={idx}
              x1="24"
              y1="24"
              x2={24 + Math.cos(ang) * 12.2}
              y2={24 + Math.sin(ang) * 12.2}
              stroke={rimColor}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          );
        })}

      {wheelId === 'aero_disc' && (
        <>
          <circle cx="24" cy="24" r="12" fill={rimColor} opacity="0.28" />
          <circle cx="24" cy="24" r="9.5" fill="none" stroke={rimColor} strokeWidth="2.4" strokeDasharray="7 4" />
        </>
      )}

      {wheelId === 'sawblade' &&
        Array.from({ length: 8 }).map((_, idx) => {
          const deg = idx * 45;
          return (
            <path
              key={idx}
              d="M24 24 L29 14 L22 11 Z"
              fill={rimColor}
              transform={`rotate(${deg} 24 24)`}
            />
          );
        })}

      {wheelId === 'holo_ring' && (
        <>
          <circle cx="24" cy="24" r="11" fill="none" stroke="#38BDF8" strokeWidth="2.8" />
          <circle cx="24" cy="24" r="7.5" fill="none" stroke={rimColor} strokeWidth="2.2" />
        </>
      )}

      {wheelId === 'offroad_spike' &&
        Array.from({ length: 8 }).map((_, idx) => {
          const ang = (idx / 8) * Math.PI * 2;
          return (
            <g key={idx}>
              <line
                x1="24"
                y1="24"
                x2={24 + Math.cos(ang) * 12}
                y2={24 + Math.sin(ang) * 12}
                stroke={rimColor}
                strokeWidth="2.5"
              />
              <circle cx={24 + Math.cos(ang) * 20} cy={24 + Math.sin(ang) * 20} r="2.2" fill="#FACC15" />
            </g>
          );
        })}

      <circle
        cx="24"
        cy="24"
        r="3.4"
        fill={wheelId === 'racing' ? '#EF4444' : wheelId === 'dark' ? '#1E293B' : '#F8FAFC'}
        stroke="#0F172A"
        strokeWidth="1.2"
      />
    </svg>
  );
});

const SpoilerPreviewSvg = React.memo(function SpoilerPreviewSvg({
  spoilerId,
}: {
  spoilerId: CarSpoilerId;
}) {
  if (spoilerId === 'none') {
    return (
      <div className="w-9 h-9 rounded-full border-2 border-dashed border-white/45 flex items-center justify-center text-[10px] font-extrabold text-white/75">
        OFF
      </div>
    );
  }
  if (spoilerId === 'ducktail') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <path
          d="M10 30 L54 30 L50 17 L14 17 Z"
          fill="#F59E0B"
          stroke="#0F172A"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <rect x="14" y="14" width="36" height="4" rx="1.5" fill="#FDE047" stroke="#0F172A" strokeWidth="1.6" />
      </svg>
    );
  }
  if (spoilerId === 'f1_triplane') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <rect x="18" y="18" width="5" height="19" rx="1.5" fill="#334155" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="41" y="18" width="5" height="19" rx="1.5" fill="#334155" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="30" y="12" width="4" height="22" rx="1.5" fill="#EF4444" stroke="#0F172A" strokeWidth="1.5" />
        <rect x="6" y="7" width="52" height="4.5" rx="1.5" fill="#F8FAFC" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="8" y="14" width="48" height="4.5" rx="1.5" fill="#EF4444" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="10" y="21" width="44" height="4.5" rx="1.5" fill="#38BDF8" stroke="#0F172A" strokeWidth="1.8" />
      </svg>
    );
  }
  if (spoilerId === 'monster_rack') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <path
          d="M13 35 L18 11 L46 11 L51 35"
          fill="none"
          stroke="#94A3B8"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="17" y="9" width="30" height="4.5" rx="2" fill="#1E293B" stroke="#0F172A" strokeWidth="1.6" />
        {[22, 29, 36, 43].map((cx) => (
          <circle key={cx} cx={cx} cy={9} r="3" fill="#FACC15" stroke="#0F172A" strokeWidth="1.4" />
        ))}
      </svg>
    );
  }
  if (spoilerId === 'cyber_wing') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <path d="M18 35 L23 15 M46 35 L41 15" stroke="#1E293B" strokeWidth="4.5" strokeLinecap="round" />
        <polygon
          points="5,11 59,11 53,20 11,20"
          fill="#0F172A"
          stroke="#22D3EE"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <line x1="12" y1="15.5" x2="52" y2="15.5" stroke="#00F5A0" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (spoilerId === 'halo_wing') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <rect x="20" y="21" width="5" height="15" rx="2" fill="#334155" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="39" y="21" width="5" height="15" rx="2" fill="#334155" stroke="#0F172A" strokeWidth="1.8" />
        <ellipse cx="21" cy="17" rx="11" ry="8" fill="none" stroke="#FACC15" strokeWidth="3.2" />
        <ellipse cx="43" cy="17" rx="11" ry="8" fill="none" stroke="#38BDF8" strokeWidth="3.2" />
        <circle cx="21" cy="17" r="3" fill="#FEF08A" />
        <circle cx="43" cy="17" r="3" fill="#BAE6FD" />
      </svg>
    );
  }
  if (spoilerId === 'jet_thrusters') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <rect x="13" y="13" width="14" height="16" rx="5" fill="#1E293B" stroke="#38BDF8" strokeWidth="2.2" />
        <rect x="37" y="13" width="14" height="16" rx="5" fill="#1E293B" stroke="#38BDF8" strokeWidth="2.2" />
        <polygon points="15,29 25,29 20,39" fill="#38BDF8" />
        <polygon points="39,29 49,29 44,39" fill="#38BDF8" />
        <rect x="25" y="19" width="14" height="4" fill="#94A3B8" />
      </svg>
    );
  }
  if (spoilerId === 'vortex_blades') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <polygon points="6,10 28,18 24,27 10,20" fill="#06B6D4" stroke="#0F172A" strokeWidth="1.8" />
        <polygon points="58,10 36,18 40,27 54,20" fill="#06B6D4" stroke="#0F172A" strokeWidth="1.8" />
        <rect x="26" y="20" width="12" height="14" rx="2" fill="#334155" />
      </svg>
    );
  }
  if (spoilerId === 'bat_fins') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <polygon points="8,32 14,7 28,22 36,22 50,7 56,32 42,27 22,27" fill="#0F172A" stroke="#EF4444" strokeWidth="2.2" strokeLinejoin="round" />
      </svg>
    );
  }
  if (spoilerId === 'plasma_arch') {
    return (
      <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
        <path d="M10 34 Q32 4 54 34" fill="none" stroke="#EC4899" strokeWidth="5.5" strokeLinecap="round" />
        <path d="M10 34 Q32 8 54 34" fill="none" stroke="#38BDF8" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 42" className="w-12 h-8 drop-shadow">
      <rect x="20" y="20" width="6" height="16" rx="2" fill="#334155" stroke="#0F172A" strokeWidth="2" />
      <rect x="38" y="20" width="6" height="16" rx="2" fill="#334155" stroke="#0F172A" strokeWidth="2" />
      <path
        d={
          spoilerId === 'street'
            ? 'M12 17 L52 17 L50 22 L14 22 Z'
            : spoilerId === 'gt_wing'
              ? 'M6 12 L58 12 L54 20 L10 20 Z'
              : 'M6 8 L58 8 L55 14 L9 14 Z'
        }
        fill={spoilerId === 'street' ? '#E2E8F0' : spoilerId === 'gt_wing' ? '#EF4444' : '#38BDF8'}
        stroke="#0F172A"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {spoilerId === 'turbo_blade' && (
        <rect x="10" y="17" width="44" height="5" rx="2" fill="#FACC15" stroke="#0F172A" strokeWidth="1.8" />
      )}
    </svg>
  );
});

const DecalPreviewSvg = React.memo(function DecalPreviewSvg({
  decalId,
  bodyColor,
}: {
  decalId: CarDecalId;
  bodyColor: string;
}) {
  if (decalId === 'none') {
    return (
      <div className="w-10 h-10 rounded-xl border-2 border-dashed border-white/45 flex items-center justify-center text-[9px] font-extrabold text-white/75">
        PULITA
      </div>
    );
  }
  const url = decalPreviewUrl(decalId, bodyColor, 96);
  return (
    <img
      src={url}
      alt=""
      draggable={false}
      className="w-10 h-10 rounded-xl border-2 border-[#07153D] shadow-md object-cover"
    />
  );
});

function trailPreviewBg(id: string, color: string, swatch?: string): string {
  if (swatch) return swatch;
  switch (id) {
    case 'rainbow':
      return 'linear-gradient(90deg,#EF4444,#FACC15,#22C55E,#38BDF8,#EC4899)';
    case 'fire':
      return 'linear-gradient(0deg,#EF4444,#F97316 50%,#FDE047)';
    case 'nitro_blue':
      return 'linear-gradient(0deg,#1D4ED8,#38BDF8 55%,#E0F2FE)';
    case 'electric':
      return 'repeating-linear-gradient(135deg,#FACC15 0 6px,#0F172A 6px 9px)';
    case 'sparks':
      return 'radial-gradient(circle at 30% 70%,#FFF 0 8%,transparent 9%),radial-gradient(circle at 70% 35%,#FFF 0 7%,transparent 8%),linear-gradient(0deg,#B45309,#FBBF24)';
    case 'toxic':
      return 'radial-gradient(circle at 35% 65%,#ECFCCB 0 12%,transparent 13%),radial-gradient(circle at 68% 35%,#ECFCCB 0 9%,transparent 10%),linear-gradient(0deg,#365314,#84CC16)';
    case 'ice':
      return 'linear-gradient(135deg,#FFFFFF,#A5F3FC 50%,#38BDF8)';
    default:
      return `radial-gradient(circle,#FFFFFF 15%,${color} 80%)`;
  }
}

function SectionHeading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-1.5 mb-1.5 px-0.5">
      <span
        className="h-3.5 w-1.5 rounded-sm"
        style={{ background: 'linear-gradient(180deg,#FACC15,#F97316 55%,#EF4444)' }}
      />
      <h3 className="font-display text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-amber-200">
        {label}
      </h3>
      <span
        className="flex-1 h-1.5 rounded-sm opacity-60"
        style={{
          backgroundImage: 'repeating-linear-gradient(90deg,#fff 0 5px,#07153D 5px 10px)',
        }}
      />
    </div>
  );
}

function LockedDivider({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <div className="col-span-full flex items-center gap-2 my-1">
      <span className="h-px flex-1 bg-white/18" />
      <span className="flex items-center gap-1 font-display text-[10px] font-extrabold uppercase tracking-wider text-amber-300">
        <Lock className="w-3 h-3" />
        Bloccati ({count})
      </span>
      <span className="h-px flex-1 bg-white/18" />
    </div>
  );
}

function LockedBadge({ price }: { price: number }) {
  return (
    <span
      className="absolute top-1 right-1 px-1 py-0.5 rounded-md bg-slate-950/92 border border-amber-300/80 flex items-center gap-0.5 shadow"
      title={`Bloccato (${price} monete)`}
    >
      <Lock className="w-2.5 h-2.5 text-amber-300 shrink-0" />
      <span className="font-mono-num text-[8px] font-extrabold text-amber-200 leading-none">
        {price}
      </span>
    </span>
  );
}

const CarGridCard = React.memo(function CarGridCard({
  model,
  isSelected,
  isEquipped,
  isOwned,
  onSelect,
}: {
  model: CarModelDef;
  isSelected: boolean;
  isEquipped: boolean;
  isOwned: boolean;
  onSelect: () => void;
}) {
  const rarityMeta = CAR_RARITY_META[model.rarity];
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`relative min-h-[68px] sm:min-h-[76px] compact-h:min-h-[62px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
        isSelected
          ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white shadow-[0_0_14px_rgba(250,204,21,0.35)]'
          : isOwned
            ? 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
            : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
      }`}
    >
      {isEquipped ? (
        <span
          className="absolute top-1 right-1 w-4 h-4 rounded-md bg-emerald-500 flex items-center justify-center shadow"
          title="Equipaggiata"
        >
          <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
        </span>
      ) : !isOwned ? (
        <LockedBadge price={model.price} />
      ) : null}

      <span
        className="self-start text-[7.5px] sm:text-[8px] font-display font-extrabold uppercase tracking-wide leading-none"
        style={{ color: rarityMeta.border }}
      >
        {rarityMeta.label}
      </span>

      <div className={`w-full px-1 flex items-center justify-center my-0.5 ${!isOwned ? 'opacity-55 grayscale-[25%]' : ''}`}>
        <CarThumbnailImg
          modelId={model.id}
          bodyColor={model.accentColor}
          paintFinish="gloss"
          className="w-full max-w-[78px] h-10 sm:h-11 compact-h:h-8 object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)]"
        />
      </div>

      <p className="font-display text-[10px] sm:text-[10.5px] compact-h:text-[9.5px] font-extrabold leading-tight truncate w-full">
        {model.name}
      </p>
    </button>
  );
});

const DriverGridCard = React.memo(function DriverGridCard({
  animal,
  isSelected,
  isEquipped,
  isOwned,
  onSelect,
}: {
  animal: (typeof ANIMAL_CHARACTERS)[number];
  isSelected: boolean;
  isEquipped: boolean;
  isOwned: boolean;
  onSelect: () => void;
}) {
  const rarityMeta = CAR_RARITY_META[animal.rarity];
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`relative min-h-[68px] sm:min-h-[76px] compact-h:min-h-[62px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
        isSelected
          ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white shadow-[0_0_14px_rgba(250,204,21,0.35)]'
          : isOwned
            ? 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
            : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
      }`}
    >
      {isEquipped ? (
        <span
          className="absolute top-1 right-1 w-4 h-4 rounded-md bg-emerald-500 flex items-center justify-center shadow"
          title="Equipaggiato"
        >
          <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
        </span>
      ) : !isOwned ? (
        <LockedBadge price={animal.price} />
      ) : null}

      <span
        className="self-start text-[7.5px] sm:text-[8px] font-display font-extrabold uppercase tracking-wide leading-none"
        style={{ color: rarityMeta.border }}
      >
        {rarityMeta.label}
      </span>

      <div className={`pt-0.5 flex items-center justify-center ${!isOwned ? 'opacity-55' : ''}`}>
        <DriverThumbnailImg
          characterId={animal.id}
          accentColor={animal.accentColor}
          name={animal.name}
          className="w-10 h-10 sm:w-11 sm:h-11 compact-h:w-9 compact-h:h-9 object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)]"
        />
      </div>

      <p className="font-display text-[10px] sm:text-[10.5px] compact-h:text-[9.5px] font-extrabold leading-tight truncate w-full">
        {animal.name.split(' ')[0]}
      </p>
    </button>
  );
});

const CarGaragePanelInner: React.FC<CarGaragePanelProps> = ({
  carConfig,
  skin,
  coins,
  unlockedCosmetics = [],
  quality,
  onSaveCar,
  onUpdateSkin,
  onUnlockItem,
  onClose,
  title = 'GARAGE',
}) => {
  const savedNormalized = normalizeCarConfig(carConfig || DEFAULT_CAR_CONFIG);
  const savedSkin: CharacterSkin = skin || { characterId: 'fox', bodyColor: '#F97316' };
  const [draft, setDraft] = useState<CarConfig>(savedNormalized);
  const [draftSkin, setDraftSkin] = useState<CharacterSkin>(savedSkin);
  const [lockedPreview, setLockedPreview] = useState<LockedPreviewState>({});
  const [focusedLocked, setFocusedLocked] = useState<LockedCandidate | null>(null);
  const [activeCategory, setActiveCategory] = useState<GarageCategory>('car');
  const [styleSubFocus, setStyleSubFocus] = useState<'spoiler' | 'decal' | 'trail'>('spoiler');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const activeSavesRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(normalizeCarConfig(carConfig || DEFAULT_CAR_CONFIG));
  }, [
    carConfig?.modelId,
    carConfig?.bodyColor,
    carConfig?.paintFinish,
    carConfig?.wheelId,
    carConfig?.rimColor,
    carConfig?.spoilerId,
    carConfig?.decalId,
    carConfig?.trailId,
  ]);

  useEffect(() => {
    if (skin?.characterId) {
      setDraftSkin({ characterId: skin.characterId, bodyColor: skin.bodyColor });
    }
  }, [skin?.characterId, skin?.bodyColor]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const unlockedSet = new Set(unlockedCosmetics);

  const isOwned = (itemId: string, price: number) => price <= 0 || unlockedSet.has(itemId);

  const previewCarModel = getCarModelDef(lockedPreview.car ?? draft.modelId);
  const previewCarOwned = isOwned(previewCarModel.id, previewCarModel.price);

  const previewDriverDef = getAnimalDef(lockedPreview.driver ?? draftSkin.characterId);
  const previewDriverOwned = isOwned(previewDriverDef.id, previewDriverDef.price);

  const displayCarConfig: CarConfig = {
    ...draft,
    modelId: previewCarModel.id,
    bodyColor: lockedPreview.color ?? draft.bodyColor,
    paintFinish: lockedPreview.finish ?? draft.paintFinish,
    wheelId: lockedPreview.wheel ?? draft.wheelId,
    rimColor: lockedPreview.rim ?? draft.rimColor,
    spoilerId: lockedPreview.spoiler ?? draft.spoilerId,
    decalId: lockedPreview.decal ?? draft.decalId,
    trailId: lockedPreview.trail ?? draft.trailId,
  };

  const displaySkin: CharacterSkin = {
    characterId: previewDriverDef.id,
    bodyColor: previewDriverDef.accentColor,
  };

  const showToastNotice = (text: string) => {
    setNotice(text);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice((cur) => (cur === text ? '' : cur));
    }, 1400);
  };

  const autoSaveCar = async (next: CarConfig) => {
    setDraft(next);
    activeSavesRef.current += 1;
    setSaving(true);
    setErrorMsg('');
    try {
      await onSaveCar(next);
      showToastNotice('Salvato');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore salvataggio');
    } finally {
      activeSavesRef.current = Math.max(0, activeSavesRef.current - 1);
      if (activeSavesRef.current === 0) setSaving(false);
    }
  };

  const clearLockedKind = (kind: keyof LockedPreviewState) => {
    setLockedPreview((prev) => {
      if (!(kind in prev)) return prev;
      const copy = { ...prev };
      delete copy[kind];
      return copy;
    });
    setFocusedLocked((prev) => (prev?.kind === kind ? null : prev));
  };

  const setLockedCandidate = (cand: LockedCandidate) => {
    setErrorMsg('');
    setLockedPreview((prev) => ({ ...prev, [cand.kind]: cand.value }));
    setFocusedLocked(cand);
  };

  const handleSelectCarModel = (model: CarModelDef) => {
    setErrorMsg('');
    if (!isOwned(model.id, model.price)) {
      setLockedCandidate({
        kind: 'car',
        itemId: model.id,
        value: model.id,
        name: model.name,
        price: model.price,
        rarity: model.rarity,
      });
      return;
    }
    clearLockedKind('car');
    void autoSaveCar({ ...draft, modelId: model.id });
  };

  const handleSelectDriver = async (animalId: string) => {
    setErrorMsg('');
    const def = getAnimalDef(animalId);
    if (!isOwned(def.id, def.price)) {
      setLockedCandidate({
        kind: 'driver',
        itemId: def.id,
        value: def.id,
        name: def.name,
        price: def.price,
        rarity: def.rarity,
      });
      return;
    }
    const nextSkin: CharacterSkin = { characterId: def.id, bodyColor: def.accentColor };
    setDraftSkin(nextSkin);
    clearLockedKind('driver');
    if (!onUpdateSkin) return;
    activeSavesRef.current += 1;
    setSaving(true);
    try {
      await onUpdateSkin(nextSkin);
      showToastNotice(`${def.name.split(' ')[0]} equipaggiato`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore salvataggio');
    } finally {
      activeSavesRef.current = Math.max(0, activeSavesRef.current - 1);
      if (activeSavesRef.current === 0) setSaving(false);
    }
  };

  const handleSelectBodyColor = (c: (typeof CAR_BODY_COLORS)[number]) => {
    const itemId = `color:${c.id}`;
    if (!isOwned(itemId, c.price)) {
      setLockedCandidate({
        kind: 'color',
        itemId,
        value: c.hex,
        name: `Vernice ${c.name}`,
        price: c.price,
        rarity: c.rarity,
      });
      return;
    }
    clearLockedKind('color');
    void autoSaveCar({ ...draft, bodyColor: c.hex });
  };

  const handleSelectFinish = (fin: (typeof CAR_PAINT_FINISHES)[number]) => {
    const itemId = `finish:${fin.id}`;
    if (!isOwned(itemId, fin.price)) {
      setLockedCandidate({
        kind: 'finish',
        itemId,
        value: fin.id,
        name: `Finitura ${fin.name}`,
        price: fin.price,
        rarity: fin.rarity,
      });
      return;
    }
    clearLockedKind('finish');
    void autoSaveCar({ ...draft, paintFinish: fin.id });
  };

  const handleSelectWheel = (w: (typeof CAR_WHEELS)[number]) => {
    const itemId = `wheel:${w.id}`;
    if (!isOwned(itemId, w.price)) {
      setLockedCandidate({
        kind: 'wheel',
        itemId,
        value: w.id,
        name: `Ruote ${w.name}`,
        price: w.price,
        rarity: w.rarity,
      });
      return;
    }
    clearLockedKind('wheel');
    void autoSaveCar({ ...draft, wheelId: w.id });
  };

  const handleSelectRimColor = (c: (typeof CAR_BODY_COLORS)[number]) => {
    const itemId = `rim:${c.id}`;
    const price = c.rimPrice ?? c.price;
    if (!isOwned(itemId, price)) {
      setLockedCandidate({
        kind: 'rim',
        itemId,
        value: c.hex,
        name: `Cerchi ${c.name}`,
        price,
        rarity: c.rarity,
      });
      return;
    }
    clearLockedKind('rim');
    void autoSaveCar({ ...draft, rimColor: c.hex });
  };

  const handleSelectSpoiler = (sp: (typeof CAR_SPOILERS)[number]) => {
    setStyleSubFocus('spoiler');
    const itemId = `spoiler:${sp.id}`;
    if (!isOwned(itemId, sp.price)) {
      setLockedCandidate({
        kind: 'spoiler',
        itemId,
        value: sp.id,
        name: `Alettone ${sp.name}`,
        price: sp.price,
        rarity: sp.rarity,
      });
      return;
    }
    clearLockedKind('spoiler');
    void autoSaveCar({ ...draft, spoilerId: sp.id });
  };

  const handleSelectDecal = (dc: (typeof CAR_DECALS)[number]) => {
    setStyleSubFocus('decal');
    const itemId = `decal:${dc.id}`;
    if (!isOwned(itemId, dc.price)) {
      setLockedCandidate({
        kind: 'decal',
        itemId,
        value: dc.id,
        name: `Adesivo ${dc.name}`,
        price: dc.price,
        rarity: dc.rarity,
      });
      return;
    }
    clearLockedKind('decal');
    void autoSaveCar({ ...draft, decalId: dc.id });
  };

  const handleSelectTrail = (tr: (typeof CAR_TRAILS)[number]) => {
    setStyleSubFocus('trail');
    const itemId = `trail:${tr.id}`;
    if (!isOwned(itemId, tr.price)) {
      setLockedCandidate({
        kind: 'trail',
        itemId,
        value: tr.id,
        name: `Scia ${tr.name}`,
        price: tr.price,
        rarity: tr.rarity,
      });
      return;
    }
    clearLockedKind('trail');
    void autoSaveCar({ ...draft, trailId: tr.id });
  };

  const fallbackCandidate: LockedCandidate | null = !previewCarOwned
    ? {
        kind: 'car',
        itemId: previewCarModel.id,
        value: previewCarModel.id,
        name: previewCarModel.name,
        price: previewCarModel.price,
        rarity: previewCarModel.rarity,
      }
    : !previewDriverOwned
      ? {
          kind: 'driver',
          itemId: previewDriverDef.id,
          value: previewDriverDef.id,
          name: previewDriverDef.name,
          price: previewDriverDef.price,
          rarity: previewDriverDef.rarity,
        }
      : null;

  const activeLockedCandidate: LockedCandidate | null =
    focusedLocked && !isOwned(focusedLocked.itemId, focusedLocked.price)
      ? focusedLocked
      : fallbackCandidate;

  const handleBuyCandidate = async () => {
    if (!activeLockedCandidate || !onUnlockItem) return;
    setErrorMsg('');
    if (coins !== undefined && coins < activeLockedCandidate.price) {
      setErrorMsg(`Servono ${activeLockedCandidate.price} monete!`);
      return;
    }
    setSaving(true);
    try {
      await onUnlockItem(activeLockedCandidate.itemId);
      const { kind, value, name } = activeLockedCandidate;
      clearLockedKind(kind);
      if (kind === 'driver') {
        if (onUpdateSkin) {
          const def = getAnimalDef(value);
          const nextSkin = { characterId: def.id, bodyColor: def.accentColor };
          setDraftSkin(nextSkin);
          await onUpdateSkin(nextSkin);
        }
      } else {
        const nextCar: CarConfig = { ...draft };
        if (kind === 'car') nextCar.modelId = value as CarModelId;
        else if (kind === 'color') nextCar.bodyColor = value;
        else if (kind === 'finish') nextCar.paintFinish = value as CarPaintFinish;
        else if (kind === 'wheel') nextCar.wheelId = value as CarWheelId;
        else if (kind === 'rim') nextCar.rimColor = value;
        else if (kind === 'spoiler') nextCar.spoilerId = value as CarSpoilerId;
        else if (kind === 'decal') nextCar.decalId = value as CarDecalId;
        else if (kind === 'trail') nextCar.trailId = value as CarTrailId;
        setDraft(nextCar);
        await onSaveCar(nextCar);
      }
      showToastNotice(`${name} sbloccato!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Errore acquisto');
    } finally {
      setSaving(activeSavesRef.current > 0);
    }
  };

  const resetCar = () => {
    setLockedPreview({});
    setFocusedLocked(null);
    void autoSaveCar(DEFAULT_CAR_CONFIG);
  };

  const rarityMeta = CAR_RARITY_META[previewCarModel.rarity];
  const visibleCategories = GARAGE_CATEGORIES.filter(
    (c) => c.id !== 'driver' || Boolean(onUpdateSkin),
  );

  // Partition each cosmetic list into Unlocked first and Locked second
  const ownedCars = CAR_MODELS.filter((m) => isOwned(m.id, m.price));
  const lockedCars = CAR_MODELS.filter((m) => !isOwned(m.id, m.price));

  const ownedDrivers = ANIMAL_CHARACTERS.filter((a) => isOwned(a.id, a.price));
  const lockedDrivers = ANIMAL_CHARACTERS.filter((a) => !isOwned(a.id, a.price));

  const ownedColors = CAR_BODY_COLORS.filter((c) => isOwned(`color:${c.id}`, c.price));
  const lockedColors = CAR_BODY_COLORS.filter((c) => !isOwned(`color:${c.id}`, c.price));

  const ownedFinishes = CAR_PAINT_FINISHES.filter((f) => isOwned(`finish:${f.id}`, f.price));
  const lockedFinishes = CAR_PAINT_FINISHES.filter((f) => !isOwned(`finish:${f.id}`, f.price));

  const ownedWheels = CAR_WHEELS.filter((w) => isOwned(`wheel:${w.id}`, w.price));
  const lockedWheels = CAR_WHEELS.filter((w) => !isOwned(`wheel:${w.id}`, w.price));

  const ownedRims = CAR_BODY_COLORS.filter((c) => isOwned(`rim:${c.id}`, c.rimPrice ?? c.price));
  const lockedRims = CAR_BODY_COLORS.filter((c) => !isOwned(`rim:${c.id}`, c.rimPrice ?? c.price));

  const ownedSpoilers = CAR_SPOILERS.filter((s) => isOwned(`spoiler:${s.id}`, s.price));
  const lockedSpoilers = CAR_SPOILERS.filter((s) => !isOwned(`spoiler:${s.id}`, s.price));

  const ownedDecals = CAR_DECALS.filter((d) => isOwned(`decal:${d.id}`, d.price));
  const lockedDecals = CAR_DECALS.filter((d) => !isOwned(`decal:${d.id}`, d.price));

  const ownedTrails = CAR_TRAILS.filter((t) => isOwned(`trail:${t.id}`, t.price));
  const lockedTrails = CAR_TRAILS.filter((t) => !isOwned(`trail:${t.id}`, t.price));

  const selectedColorId = findColorIdByHex(displayCarConfig.bodyColor);
  const selectedRimId = findColorIdByHex(displayCarConfig.rimColor);

  const garageFocusMode: GarageFocusMode =
    activeCategory === 'driver'
      ? 'driver'
      : activeCategory === 'color'
        ? 'color'
        : activeCategory === 'wheels'
          ? 'wheels'
          : activeCategory === 'style' && styleSubFocus === 'trail'
            ? 'trail'
            : 'auto';

  return (
    <div className="relative h-full w-full flex flex-col bg-[#081A52] text-white overflow-hidden select-none">
      {/* FULL-SCREEN 3D GARAGE STUDIO STAGE */}
      <div className="absolute inset-0 z-0">
        <CarStudio3D
          carConfig={displayCarConfig}
          skin={displaySkin}
          previewMotion={activeCategory === 'style' && styleSubFocus === 'trail'}
          focusMode={garageFocusMode}
          quality={quality}
        />
      </div>

      {/* TOP BAR OVERLAY */}
      <header className="relative z-20 shrink-0 pt-safe px-3 sm:px-5 pt-2 compact-h:pt-1 pb-1 flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="game-btn game-btn-red w-9 h-9 sm:w-10 sm:h-10 compact-h:w-8 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
              aria-label="Indietro"
            >
              <ArrowLeft className="w-5 h-5 compact-h:w-4 compact-h:h-4 stroke-[3]" />
            </button>
          )}

          <div className="-skew-x-6 bg-[#06184D]/85 border-2 border-[#38BDF8] px-3 sm:px-3.5 compact-h:px-2.5 py-0.5 sm:py-1 rounded-lg shadow shrink-0">
            <h2 className="font-display text-sm sm:text-base compact-h:text-xs font-extrabold uppercase tracking-wider text-white">
              {title}
            </h2>
          </div>

          {(saving || notice || errorMsg) && (
            <div>
              {errorMsg ? (
                <div className="px-2.5 py-1 rounded-lg bg-rose-600 border-2 border-white font-display text-[10px] sm:text-[11px] font-extrabold text-white shadow-lg">
                  {errorMsg}
                </div>
              ) : (
                <div className="px-2.5 py-1 rounded-lg bg-emerald-500 border-2 border-white font-display text-[10px] sm:text-[11px] font-extrabold text-[#052e16] flex items-center gap-1 shadow-lg">
                  <Check className="w-3 h-3 stroke-[3]" />
                  <span>{saving ? 'Salvataggio...' : notice}</span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={resetCar}
            className="game-btn game-btn-blue px-2.5 sm:px-3 h-8 sm:h-9 compact-h:h-8 rounded-xl font-display text-[11px] sm:text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1"
            title="Ripristina configurazione base"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          {coins !== undefined && (
            <div className="game-badge-dark rounded-full px-2.5 sm:px-3 h-8 sm:h-9 compact-h:h-8 flex items-center gap-1.5 font-mono-num text-xs font-extrabold">
              <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{coins}</span>
            </div>
          )}
        </div>
      </header>

      {/* OVERLAID WORKSPACE */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col sm:flex-row items-stretch gap-2 sm:gap-3 px-2.5 sm:px-5 pb-safe pb-2 sm:pb-3 compact-h:pb-1.5 overflow-hidden pointer-events-none">
        {/* LEFT/CENTER: OPEN DRAGGABLE 3D VIEW + BOTTOM EMBEDDED CAR INFO */}
        <section className="flex-1 min-w-0 min-h-0 flex flex-col justify-end pointer-events-none">
          <div className="pointer-events-auto mx-auto w-full max-w-[460px] compact-h:max-w-[400px] rounded-2xl bg-[#06133A]/78 border border-[#38BDF8]/40 px-2.5 sm:px-3.5 py-1.5 sm:py-2 compact-h:py-1.5 shadow-[0_4px_14px_rgba(0,0,0,0.4)]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1 mb-1 border-b border-white/15">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase tracking-wide text-white truncate">
                  {activeLockedCandidate && activeLockedCandidate.kind !== 'car'
                    ? activeLockedCandidate.name
                    : previewCarModel.name}
                </span>
                {(() => {
                  const badgeRarity = activeLockedCandidate
                    ? CAR_RARITY_META[activeLockedCandidate.rarity]
                    : rarityMeta;
                  return (
                    <span
                      className="px-1.5 sm:px-2 py-0.5 rounded-md font-display text-[8.5px] sm:text-[9.5px] font-extrabold uppercase tracking-wide shrink-0"
                      style={{
                        backgroundColor: badgeRarity.bg,
                        color: badgeRarity.text,
                        border: `1.5px solid ${badgeRarity.border}`,
                        boxShadow: `0 0 8px ${badgeRarity.glow}`,
                      }}
                    >
                      {badgeRarity.label}
                    </span>
                  );
                })()}
                {previewCarModel.isHover && (
                  <span className="px-1.5 py-0.5 rounded-md bg-cyan-500/25 border border-cyan-300/70 font-display text-[8px] sm:text-[9px] font-extrabold uppercase text-cyan-200 shrink-0">
                    Volante
                  </span>
                )}
                {activeLockedCandidate && <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
              </div>

              {activeLockedCandidate && (
                <button
                  type="button"
                  disabled={saving || !onUnlockItem}
                  onClick={() => void handleBuyCandidate()}
                  className="game-btn game-btn-yellow px-2.5 py-1 rounded-lg font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center gap-1 disabled:opacity-60 shrink-0"
                >
                  <ShoppingBag className="w-3 h-3 shrink-0" />
                  <span>Acquista · {activeLockedCandidate.price}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-3 gap-y-0.5">
              <StatDotsCell label="Velocità" value={previewCarModel.stats.speed} dotColor="#FACC15" />
              <StatDotsCell label="Tenuta" value={previewCarModel.stats.grip} dotColor="#4ADE80" />
              <StatDotsCell label="Difficoltà" value={previewCarModel.stats.difficulty} dotColor="#FB7185" />
              <StatDotsCell label="Accelerazione" value={previewCarModel.stats.acceleration} dotColor="#38BDF8" />
            </div>
          </div>
        </section>

        {/* RIGHT SIDE: SLIM COMPACT CUSTOMIZATION PANEL OVER FULL-SCREEN 3D STAGE */}
        <aside className="pointer-events-auto h-[38%] sm:h-full w-full sm:w-[228px] md:w-[264px] lg:w-[304px] compact-h:w-[220px] shrink-0 flex flex-col min-h-0 rounded-2xl bg-[#06133A]/62 border border-[#38BDF8]/30 p-1.5 sm:p-2 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
          {/* CATEGORY TABS */}
          <nav
            aria-label="Categorie personalizzazione Garage"
            className="shrink-0 grid grid-cols-5 gap-1 pb-1.5 compact-h:pb-1"
            style={{
              gridTemplateColumns: `repeat(${visibleCategories.length}, minmax(0, 1fr))`,
            }}
          >
            {visibleCategories.map((cat) => {
              const Icon = cat.icon;
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat.id);
                    if (cat.id !== 'style') {
                      setStyleSubFocus('spoiler');
                    }
                  }}
                  className={`min-h-[34px] sm:min-h-[38px] compact-h:min-h-[30px] rounded-lg px-0.5 py-1 flex flex-col items-center justify-center gap-0.5 transition-transform active:scale-95 whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-[#07153D] shadow-[0_2px_0_#B45309] ring-1 ring-white/80'
                      : 'bg-[#081A52]/80 hover:bg-[#102C7A] text-sky-100 border border-[#38BDF8]/30'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-display text-[8px] sm:text-[8.5px] font-extrabold uppercase leading-none">
                    {cat.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* OPEN SCROLLABLE OPTIONS GRID */}
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pr-0.5 space-y-2.5">
            {activeCategory === 'car' && (
              <div className="grid grid-cols-3 sm:grid-cols-2 gap-1.5">
                {ownedCars.map((m) => (
                  <CarGridCard
                    key={m.id}
                    model={m}
                    isSelected={previewCarModel.id === m.id}
                    isEquipped={draft.modelId === m.id && !lockedPreview.car}
                    isOwned
                    onSelect={() => handleSelectCarModel(m)}
                  />
                ))}
                <LockedDivider count={lockedCars.length} />
                {lockedCars.map((m) => (
                  <CarGridCard
                    key={m.id}
                    model={m}
                    isSelected={previewCarModel.id === m.id}
                    isEquipped={false}
                    isOwned={false}
                    onSelect={() => handleSelectCarModel(m)}
                  />
                ))}
              </div>
            )}

            {activeCategory === 'driver' && (
              <div className="grid grid-cols-3 sm:grid-cols-2 gap-1.5">
                {ownedDrivers.map((a) => (
                  <DriverGridCard
                    key={a.id}
                    animal={a}
                    isSelected={previewDriverDef.id === a.id}
                    isEquipped={draftSkin.characterId === a.id && !lockedPreview.driver}
                    isOwned
                    onSelect={() => void handleSelectDriver(a.id)}
                  />
                ))}
                <LockedDivider count={lockedDrivers.length} />
                {lockedDrivers.map((a) => (
                  <DriverGridCard
                    key={a.id}
                    animal={a}
                    isSelected={previewDriverDef.id === a.id}
                    isEquipped={false}
                    isOwned={false}
                    onSelect={() => void handleSelectDriver(a.id)}
                  />
                ))}
              </div>
            )}

            {activeCategory === 'color' && (
              <>
                <div>
                  <SectionHeading label="Colore Carrozzeria" />
                  <div className="grid grid-cols-4 sm:grid-cols-3 gap-1.5">
                    {ownedColors.map((c) => {
                      const isSel = selectedColorId === c.id;
                      const isEq = findColorIdByHex(draft.bodyColor) === c.id && !lockedPreview.color;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectBodyColor(c)}
                          className={`relative min-h-[56px] sm:min-h-[60px] compact-h:min-h-[52px] rounded-xl p-1 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <span
                            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border-2 border-[#07153D] shadow-inner relative overflow-hidden"
                            style={{ background: c.swatch || c.hex }}
                          >
                            <span className="absolute inset-x-0 top-0 h-2.5 bg-white/25" />
                          </span>
                          <span className="font-display text-[8.5px] sm:text-[9px] font-extrabold leading-tight truncate w-full">
                            {c.name}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedColors.length} />
                    {lockedColors.map((c) => {
                      const isSel = selectedColorId === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleSelectBodyColor(c)}
                          className={`relative min-h-[56px] sm:min-h-[60px] compact-h:min-h-[52px] rounded-xl p-1 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={c.price} />
                          <span
                            className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border-2 border-[#07153D] shadow-inner relative overflow-hidden opacity-75"
                            style={{ background: c.swatch || c.hex }}
                          >
                            <span className="absolute inset-x-0 top-0 h-2.5 bg-white/25" />
                          </span>
                          <span className="font-display text-[8.5px] sm:text-[9px] font-extrabold leading-tight truncate w-full">
                            {c.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <SectionHeading label="Finitura Vernice" />
                  <div className="grid grid-cols-3 sm:grid-cols-2 gap-1.5">
                    {ownedFinishes.map((fin) => {
                      const isSel = displayCarConfig.paintFinish === fin.id;
                      const isEq = draft.paintFinish === fin.id && !lockedPreview.finish;
                      return (
                        <button
                          key={fin.id}
                          type="button"
                          onClick={() => handleSelectFinish(fin)}
                          className={`relative min-h-[58px] sm:min-h-[62px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <span
                            className="w-8 h-8 rounded-lg border-2 border-[#07153D] shadow-inner"
                            style={{
                              backgroundColor: displayCarConfig.bodyColor,
                              backgroundImage: fin.previewCss,
                            }}
                          />
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {fin.name}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedFinishes.length} />
                    {lockedFinishes.map((fin) => {
                      const isSel = displayCarConfig.paintFinish === fin.id;
                      return (
                        <button
                          key={fin.id}
                          type="button"
                          onClick={() => handleSelectFinish(fin)}
                          className={`relative min-h-[58px] sm:min-h-[62px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={fin.price} />
                          <span
                            className="w-8 h-8 rounded-lg border-2 border-[#07153D] shadow-inner opacity-75"
                            style={{
                              backgroundColor: displayCarConfig.bodyColor,
                              backgroundImage: fin.previewCss,
                            }}
                          />
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {fin.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {activeCategory === 'wheels' && (
              <>
                {previewCarModel.isHover && (
                  <div className="px-2.5 py-1.5 rounded-xl bg-cyan-950/85 border border-cyan-400/50 text-[10px] font-bold text-cyan-100 leading-snug">
                    Questa auto volante non usa ruote: fluttua con propulsori antigravità!
                  </div>
                )}
                <div>
                  <SectionHeading label="Modello Ruote" />
                  <div className="grid grid-cols-3 sm:grid-cols-2 gap-1.5">
                    {ownedWheels.map((w) => {
                      const isSel = displayCarConfig.wheelId === w.id;
                      const isEq = draft.wheelId === w.id && !lockedPreview.wheel;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => handleSelectWheel(w)}
                          className={`relative min-h-[62px] sm:min-h-[66px] compact-h:min-h-[56px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <WheelPreviewSvg wheelId={w.id} rimColor={displayCarConfig.rimColor} />
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {w.name}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedWheels.length} />
                    {lockedWheels.map((w) => {
                      const isSel = displayCarConfig.wheelId === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => handleSelectWheel(w)}
                          className={`relative min-h-[62px] sm:min-h-[66px] compact-h:min-h-[56px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={w.price} />
                          <div className="opacity-70">
                            <WheelPreviewSvg wheelId={w.id} rimColor={displayCarConfig.rimColor} />
                          </div>
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {w.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <SectionHeading label="Colore Cerchi" />
                  <div className="grid grid-cols-4 sm:grid-cols-3 gap-1.5">
                    {ownedRims.map((c) => {
                      const isSel = selectedRimId === c.id;
                      const isEq = findColorIdByHex(draft.rimColor) === c.id && !lockedPreview.rim;
                      return (
                        <button
                          key={`rim_${c.id}`}
                          type="button"
                          onClick={() => handleSelectRimColor(c)}
                          aria-label={`Colore cerchi ${c.name}`}
                          className={`relative min-h-[54px] sm:min-h-[58px] compact-h:min-h-[50px] rounded-xl p-1 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <span
                            className="w-7 h-7 rounded-full border-2 border-[#07153D] shadow-inner"
                            style={{ background: c.swatch || c.hex }}
                          />
                          <span className="font-display text-[8.5px] font-extrabold leading-tight truncate w-full">
                            {c.name.split(' ')[0]}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedRims.length} />
                    {lockedRims.map((c) => {
                      const isSel = selectedRimId === c.id;
                      return (
                        <button
                          key={`rim_${c.id}`}
                          type="button"
                          onClick={() => handleSelectRimColor(c)}
                          aria-label={`Colore cerchi ${c.name}`}
                          className={`relative min-h-[54px] sm:min-h-[58px] compact-h:min-h-[50px] rounded-xl p-1 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={c.rimPrice ?? c.price} />
                          <span
                            className="w-7 h-7 rounded-full border-2 border-[#07153D] shadow-inner opacity-75"
                            style={{ background: c.swatch || c.hex }}
                          />
                          <span className="font-display text-[8.5px] font-extrabold leading-tight truncate w-full">
                            {c.name.split(' ')[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {activeCategory === 'style' && (
              <>
                <div>
                  <SectionHeading label="Alettone" />
                  <div className="grid grid-cols-2 gap-1.5">
                    {ownedSpoilers.map((sp) => {
                      const isSel = displayCarConfig.spoilerId === sp.id;
                      const isEq = draft.spoilerId === sp.id && !lockedPreview.spoiler;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => handleSelectSpoiler(sp)}
                          className={`relative min-h-[60px] sm:min-h-[64px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <SpoilerPreviewSvg spoilerId={sp.id} />
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {sp.name}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedSpoilers.length} />
                    {lockedSpoilers.map((sp) => {
                      const isSel = displayCarConfig.spoilerId === sp.id;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          onClick={() => handleSelectSpoiler(sp)}
                          className={`relative min-h-[60px] sm:min-h-[64px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={sp.price} />
                          <div className="opacity-70">
                            <SpoilerPreviewSvg spoilerId={sp.id} />
                          </div>
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {sp.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <SectionHeading label="Adesivi" />
                  <div className="grid grid-cols-3 sm:grid-cols-2 gap-1.5">
                    {ownedDecals.map((dc) => {
                      const isSel = displayCarConfig.decalId === dc.id;
                      const isEq = draft.decalId === dc.id && !lockedPreview.decal;
                      return (
                        <button
                          key={dc.id}
                          type="button"
                          onClick={() => handleSelectDecal(dc)}
                          className={`relative min-h-[60px] sm:min-h-[64px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <DecalPreviewSvg decalId={dc.id} bodyColor={displayCarConfig.bodyColor} />
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {dc.name}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedDecals.length} />
                    {lockedDecals.map((dc) => {
                      const isSel = displayCarConfig.decalId === dc.id;
                      return (
                        <button
                          key={dc.id}
                          type="button"
                          onClick={() => handleSelectDecal(dc)}
                          className={`relative min-h-[60px] sm:min-h-[64px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={dc.price} />
                          <div className="opacity-70">
                            <DecalPreviewSvg decalId={dc.id} bodyColor={displayCarConfig.bodyColor} />
                          </div>
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {dc.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <SectionHeading label="Scia Turbo" />
                  <div className="grid grid-cols-3 sm:grid-cols-2 gap-1.5">
                    {ownedTrails.map((tr) => {
                      const isSel = displayCarConfig.trailId === tr.id;
                      const isEq = draft.trailId === tr.id && !lockedPreview.trail;
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => handleSelectTrail(tr)}
                          className={`relative min-h-[60px] sm:min-h-[64px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#081A52]/75 hover:bg-[#102C7A]/85 text-white ring-1 ring-white/15'
                          }`}
                        >
                          {isEq && (
                            <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-md bg-emerald-500 flex items-center justify-center shadow">
                              <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                            </span>
                          )}
                          <div
                            className="w-9 h-9 rounded-xl border-2 border-[#07153D] flex items-center justify-center shadow-lg"
                            style={{ background: trailPreviewBg(tr.id, tr.color, tr.swatch) }}
                          >
                            <Flame className="w-4 h-4 text-white drop-shadow-[0_1px_0_#07153D]" />
                          </div>
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {tr.name}
                          </span>
                        </button>
                      );
                    })}
                    <LockedDivider count={lockedTrails.length} />
                    {lockedTrails.map((tr) => {
                      const isSel = displayCarConfig.trailId === tr.id;
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => handleSelectTrail(tr)}
                          className={`relative min-h-[60px] sm:min-h-[64px] compact-h:min-h-[54px] rounded-xl p-1.5 flex flex-col items-center justify-between text-center transition-all active:scale-95 ${
                            isSel
                              ? 'bg-sky-400/28 ring-2 ring-amber-300 text-white'
                              : 'bg-[#051033]/85 hover:bg-[#081A52] text-slate-300 ring-1 ring-white/15'
                          }`}
                        >
                          <LockedBadge price={tr.price} />
                          <div
                            className="w-9 h-9 rounded-xl border-2 border-[#07153D] flex items-center justify-center shadow-lg opacity-75"
                            style={{ background: trailPreviewBg(tr.id, tr.color, tr.swatch) }}
                          >
                            <Flame className="w-4 h-4 text-white drop-shadow-[0_1px_0_#07153D]" />
                          </div>
                          <span className="font-display text-[9px] font-extrabold leading-tight truncate w-full">
                            {tr.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};

export const CarGaragePanel = React.memo(CarGaragePanelInner);
