import React, { useState } from 'react';
import { Check, Map as MapIcon, X } from 'lucide-react';
import { getPreferredCircuitTrack } from '../game/circuitTrackPref.ts';
import { WORLD_LIST } from '../shared/levels.ts';
import { CircuitTrackId, WorldId } from '../shared/types.ts';
import { TrackPreviewImage } from './TrackPreviewImage.tsx';

export const MAP_ARTWORK: Record<WorldId, string> = {
  complex: '/assets/aistudio/image_889ff161.png',
  circuit: '/src/assets/images/map_circuit_chaos_1796413462993.jpg',
  island: '/src/assets/images/map_volcano_1796326769237.jpg',
  lab: '/src/assets/images/map_city_1796326769709.jpg',
};

export interface CircuitTrackMeta {
  id: CircuitTrackId;
  name: string;
  subtitle: string;
  gradient: string;
  accentColor: string;
}

export const CIRCUIT_TRACK_META: Record<CircuitTrackId, CircuitTrackMeta> = {
  classic: {
    id: 'classic',
    name: 'Circuito Gran Premio',
    subtitle: 'Viadotti, scorciatoia & parabolica veloce',
    gradient: 'linear-gradient(135deg, #38BDF8 0%, #1D4ED8 100%)',
    accentColor: '#38BDF8',
  },
  ring: {
    id: 'ring',
    name: 'VELTRIX Ring',
    subtitle: 'Lago alpino, villaggio, chicane & tornanti',
    gradient: 'linear-gradient(135deg, #06B6D4 0%, #0F766E 100%)',
    accentColor: '#22D3EE',
  },
  candy: {
    id: 'candy',
    name: 'Candy World',
    subtitle: 'Caramelle, Donut Hairpin & Syrup Canyon',
    gradient: 'linear-gradient(135deg, #FF7EB6 0%, #7A3CFF 100%)',
    accentColor: '#FF7EB6',
  },
  rally: {
    id: 'rally',
    name: 'Mountain Descent',
    subtitle: 'Discesa alpina punto-a-punto, tornanti & sterrato',
    gradient: 'linear-gradient(135deg, #475569 0%, #1E293B 100%)',
    accentColor: '#E8532A',
  },
};

export const CIRCUIT_TRACK_LIST: CircuitTrackMeta[] = [
  CIRCUIT_TRACK_META.classic,
  CIRCUIT_TRACK_META.ring,
  CIRCUIT_TRACK_META.candy,
  CIRCUIT_TRACK_META.rally,
];

interface MapPickerModalProps {
  selectedWorldId?: WorldId;
  title?: string;
  actionLabel?: string;
  onSelect: (worldId: WorldId) => void;
  onClose: () => void;
}

export const MapPickerModal: React.FC<MapPickerModalProps> = ({
  selectedWorldId,
  title = 'Scegli Mappa',
  actionLabel,
  onSelect,
  onClose,
}) => {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  return (
    <div className="fixed inset-0 z-50 bg-black/78 flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-[820px] max-h-[90dvh] game-panel rounded-2xl overflow-hidden flex flex-col">
        <div className="game-panel-header px-4 py-2.5 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MapIcon className="w-5 h-5 text-amber-400 shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-extrabold uppercase tracking-wide text-stroke-sm truncate">
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="game-btn game-btn-red w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            aria-label="Chiudi"
          >
            <X className="w-4 h-4 stroke-[3]" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
          <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {WORLD_LIST.map((world) => {
              const isSelected = selectedWorldId === world.id;
              const imgSrc = MAP_ARTWORK[world.id];
              const isBroken = failedImages[world.id];

              return (
                <button
                  key={world.id}
                  type="button"
                  onClick={() => onSelect(world.id)}
                  className={`group relative rounded-2xl overflow-hidden border-[2.5px] text-left transition-transform active:scale-[0.98] flex flex-col bg-[#06133A] ${
                    isSelected
                      ? 'border-sky-300 ring-2 ring-sky-300 shadow-[0_5px_0_#07153D]'
                      : 'border-[#07153D] shadow-[0_4px_0_#07153D] hover:brightness-105'
                  }`}
                >
                  <div
                    className="relative w-full aspect-video overflow-hidden"
                    style={{
                      background: `linear-gradient(135deg, ${world.skyTop} 0%, ${world.themeColor} 100%)`,
                    }}
                  >
                    {world.id === 'circuit' ? (
                      <TrackPreviewImage
                        trackId={getPreferredCircuitTrack()}
                        alt={world.name}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : !isBroken ? (
                      <img
                        src={imgSrc}
                        alt={world.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [world.id]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-white/90">
                        <MapIcon className="w-8 h-8" />
                        <span className="font-display text-xs font-extrabold">{world.name}</span>
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-t from-[#07153D]/90 via-black/25 to-transparent" />

                    {isSelected && (
                      <span className="absolute top-2 right-2 px-2 py-0.5 rounded-lg bg-amber-300 border-2 border-[#07153D] text-[#07153D] font-display text-[10px] font-extrabold uppercase flex items-center gap-1 shadow-[0_2px_0_#07153D]">
                        <Check className="w-3 h-3 stroke-[3]" />
                        Attiva
                      </span>
                    )}

                    <div className="absolute bottom-2 left-2.5 right-2.5 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-extrabold text-white text-stroke-sm truncate">
                          {world.name}
                        </h3>
                        <p className="text-[11px] font-bold text-sky-100/90 truncate">
                          {world.subtitle}
                        </p>
                      </div>

                      {actionLabel && (
                        <span className="shrink-0 px-2.5 py-1 rounded-lg bg-gradient-to-b from-sky-400 to-blue-600 border-2 border-[#07153D] font-display text-[11px] font-extrabold uppercase text-white text-stroke-sm">
                          {actionLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
