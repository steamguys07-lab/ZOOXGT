import React from 'react';
import { Bot, Check, Flag, Skull, User, X } from 'lucide-react';
import {
  BotDifficulty,
  CarChaosKnockoutIntervalSec,
  CarChaosRaceFormat,
  CircuitTrackId,
} from '../shared/types.ts';
import { CIRCUIT_TRACK_META } from './MapPickerModal.tsx';
import { TrackPreviewImage } from './TrackPreviewImage.tsx';

interface SoloSetupModalProps {
  selectedTrack: CircuitTrackId;
  withBots: boolean;
  botCount: number;
  botDifficulty: BotDifficulty;
  raceFormat: CarChaosRaceFormat;
  knockoutIntervalSec: CarChaosKnockoutIntervalSec;
  onChangeTrack: (trackId: CircuitTrackId) => void;
  onChangeWithBots: (withBots: boolean) => void;
  onChangeBotCount: (count: number) => void;
  onChangeBotDifficulty: (difficulty: BotDifficulty) => void;
  onChangeRaceFormat: (format: CarChaosRaceFormat) => void;
  onChangeKnockoutInterval: (sec: CarChaosKnockoutIntervalSec) => void;
  onClose: () => void;
}

const DIFFICULTY_OPTIONS: {
  id: BotDifficulty;
  label: string;
  hint: string;
}[] = [
  { id: 'easy', label: 'Facile', hint: 'Auto più lente e guida morbida' },
  { id: 'medium', label: 'Media', hint: 'Auto bilanciate e ritmo medio' },
  { id: 'hard', label: 'Difficile', hint: 'Bolidi veloci e guida aggressiva' },
];

export const SoloSetupModal: React.FC<SoloSetupModalProps> = ({
  selectedTrack,
  withBots,
  botCount,
  botDifficulty,
  raceFormat,
  knockoutIntervalSec,
  onChangeTrack,
  onChangeWithBots,
  onChangeBotCount,
  onChangeBotDifficulty,
  onChangeRaceFormat,
  onChangeKnockoutInterval,
  onClose,
}) => {
  const tracks: CircuitTrackId[] = ['classic', 'ring', 'candy'];
  const botCounts = [1, 2, 3, 4, 5, 6, 7, 8];
  const koIntervals: CarChaosKnockoutIntervalSec[] = [15, 20, 25, 30];
  const activeDiffMeta =
    DIFFICULTY_OPTIONS.find((opt) => opt.id === botDifficulty) || DIFFICULTY_OPTIONS[1];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/78 flex items-center justify-center p-2.5 sm:p-5 px-safe pt-safe pb-safe"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[780px] max-h-[calc(100dvh-1.5rem)] game-panel rounded-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-Right Close X only (no header title bar) */}
        <div className="w-full flex items-center justify-end px-2.5 sm:px-3.5 pt-2 sm:pt-2.5 pb-0.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="game-btn game-btn-red w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
            aria-label="Chiudi"
          >
            <X className="w-4 h-4 stroke-[3]" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 pt-1 sm:px-4 sm:pb-4 sm:pt-1.5 space-y-3">
          {/* Track Selection */}
          <div className="grid grid-cols-1 min-[520px]:grid-cols-3 gap-2.5 sm:gap-3">
            {tracks.map((trackId) => {
              const meta = CIRCUIT_TRACK_META[trackId];
              const isSelected = selectedTrack === trackId;

              return (
                <button
                  key={trackId}
                  type="button"
                  onClick={() => onChangeTrack(trackId)}
                  className={`group relative rounded-2xl overflow-hidden border-[2.5px] text-left transition-transform active:scale-[0.98] flex flex-col bg-[#06133A] ${
                    isSelected
                      ? 'border-amber-300 ring-2 ring-amber-300 shadow-[0_5px_0_#07153D]'
                      : 'border-[#07153D] shadow-[0_4px_0_#07153D] hover:brightness-105'
                  }`}
                >
                  <div
                    className="relative w-full aspect-video overflow-hidden"
                    style={{ background: meta.gradient }}
                  >
                    <TrackPreviewImage
                      trackId={trackId}
                      alt={meta.name}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />

                    <div className="absolute inset-0 bg-gradient-to-t from-[#07153D]/95 via-black/15 to-transparent" />

                    {isSelected && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-lg bg-amber-300 border-2 border-[#07153D] text-[#07153D] font-display text-[10px] font-extrabold uppercase flex items-center gap-1 shadow-[0_2px_0_#07153D]">
                        <Check className="w-3 h-3 stroke-[3]" />
                        Attiva
                      </span>
                    )}

                    <div className="absolute bottom-2 left-2.5 right-2.5">
                      <h3 className="font-display text-sm sm:text-base font-extrabold text-white text-stroke-sm truncate">
                        {meta.name}
                      </h3>
                      <p className="text-[11px] font-bold text-sky-100/90 truncate">
                        {meta.subtitle}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Mode Selection: Con i Bot vs Da Solo senza Bot */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChangeWithBots(true)}
              className={`game-btn rounded-xl p-2.5 flex items-center gap-2.5 text-left ${
                withBots ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-[#06133A]/80 border-2 border-[#07153D] flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4 text-amber-300" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm truncate">
                  Con i Bot
                </p>
                <p className="text-[10px] sm:text-[11px] font-bold text-white/90 truncate">
                  Sfida {botCount} bot ({activeDiffMeta.label})
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onChangeWithBots(false)}
              className={`game-btn rounded-xl p-2.5 flex items-center gap-2.5 text-left ${
                !withBots ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-[#06133A]/80 border-2 border-[#07153D] flex items-center justify-center shrink-0">
                <User className="w-4 h-4 text-cyan-300" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm truncate">
                  Da Solo
                </p>
                <p className="text-[10px] sm:text-[11px] font-bold text-white/90 truncate">
                  Pista libera senza bot
                </p>
              </div>
            </button>
          </div>

          {/* Bot Count, Difficulty & Race Format when playing with bots */}
          {withBots && (
            <div className="space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-xs font-extrabold text-sky-100 mb-1.5">
                  <span className="uppercase tracking-wide">Quanti Bot in Partita</span>
                  <span className="font-mono-num text-amber-300">{botCount} Bot</span>
                </div>
                <div className="grid grid-cols-8 gap-1.5">
                  {botCounts.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => onChangeBotCount(cnt)}
                      className={`game-btn py-1.5 rounded-lg font-mono-num text-xs sm:text-sm font-extrabold text-stroke-sm ${
                        botCount === cnt ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-sky-100 mb-1.5">
                  <span className="uppercase tracking-wide">Difficoltà Bot</span>
                  <span className="text-[11px] font-bold text-sky-200/90 truncate">
                    {activeDiffMeta.hint}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {DIFFICULTY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeBotDifficulty(opt.id)}
                      className={`game-btn py-1.5 rounded-lg font-display text-xs sm:text-sm font-extrabold text-stroke-sm ${
                        botDifficulty === opt.id ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-sky-100 mb-1.5">
                  <span className="uppercase tracking-wide">Formato Gara</span>
                  <span className="text-[11px] font-bold text-sky-200/90 truncate">
                    {raceFormat === 'knockout'
                      ? `Ultimo eliminato ogni ${knockoutIntervalSec}s`
                      : 'Corsa classica su 3 giri'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeRaceFormat('standard')}
                    className={`game-btn py-1.5 px-2 rounded-lg font-display text-xs sm:text-sm font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 ${
                      raceFormat === 'standard' ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                    }`}
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Gara Classica</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeRaceFormat('knockout')}
                    className={`game-btn py-1.5 px-2 rounded-lg font-display text-xs sm:text-sm font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 ${
                      raceFormat === 'knockout' ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                    }`}
                  >
                    <Skull className="w-3.5 h-3.5" />
                    <span>Eliminazione (KO)</span>
                  </button>
                </div>

                {raceFormat === 'knockout' && (
                  <div className="grid grid-cols-4 gap-1.5 mt-2">
                    {koIntervals.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onChangeKnockoutInterval(sec)}
                        className={`game-btn py-1 rounded-lg font-mono-num text-xs font-extrabold text-stroke-sm ${
                          knockoutIntervalSec === sec
                            ? 'game-btn-yellow'
                            : 'bg-[#06133A]/85 text-white'
                        }`}
                      >
                        Ogni {sec}s
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="game-btn game-btn-green w-full py-2.5 rounded-xl font-display text-sm sm:text-base font-extrabold uppercase tracking-wide text-stroke-sm"
          >
            Conferma
          </button>
        </div>
      </div>
    </div>
  );
};
