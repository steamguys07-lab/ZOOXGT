import React from 'react';
import {
  ArrowLeft,
  Check,
  Flag,
  Lock,
  Skull,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  BotDifficulty,
  CAR_POWERUP_META,
  CarChaosSettings,
  CarPowerupKind,
  HideSeekSettings,
  InfectionSettings,
  RoomMode,
  RoomState,
  WorldId,
} from '../shared/types.ts';

interface LobbyRulesScreenProps {
  room: RoomState;
  isHost: boolean;
  ccCfg: CarChaosSettings;
  maxBots: number;
  activeBots: number;
  onUpdateConfig: (patch: {
    worldId?: WorldId;
    ropeLength?: number;
    mode?: RoomMode;
    isPublic?: boolean;
    infectionSettings?: Partial<InfectionSettings>;
    hideSeekSettings?: Partial<HideSeekSettings>;
    carChaosSettings?: Partial<CarChaosSettings>;
  }) => void;
  onBack: () => void;
}

const POWERUP_KEYS: CarPowerupKind[] = [
  'homing_missile',
  'triple_missile',
  'leader_missile',
  'bomb',
  'oil_slick',
  'mud_trap',
  'lightning',
  'shockwave',
  'turbo',
  'shield',
  'wrench',
];

const OFFENSIVE_POWERUPS: CarPowerupKind[] = [
  'homing_missile',
  'triple_missile',
  'leader_missile',
  'bomb',
  'oil_slick',
  'mud_trap',
  'lightning',
  'shockwave',
];

const DIFFICULTY_OPTIONS: {
  id: BotDifficulty;
  label: string;
  hint: string;
}[] = [
  { id: 'easy', label: 'Facile', hint: 'Guida morbida' },
  { id: 'medium', label: 'Media', hint: 'Ritmo bilanciato' },
  { id: 'hard', label: 'Difficile', hint: 'Bolidi aggressivi' },
];

export const LobbyRulesScreen: React.FC<LobbyRulesScreenProps> = ({
  room,
  isHost,
  ccCfg,
  maxBots,
  activeBots,
  onUpdateConfig,
  onBack,
}) => {
  const disabledSet = new Set<CarPowerupKind>(ccCfg.disabledPowerups || []);
  const botDifficulty: BotDifficulty = ccCfg.botDifficulty || 'medium';
  const raceFormat = ccCfg.raceFormat || 'standard';
  const activeDiffMeta =
    DIFFICULTY_OPTIONS.find((opt) => opt.id === botDifficulty) || DIFFICULTY_OPTIONS[1];
  const enabledPowerupCount = POWERUP_KEYS.length - disabledSet.size;

  const togglePowerup = (kind: CarPowerupKind) => {
    if (!isHost) return;
    const next = new Set(disabledSet);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    onUpdateConfig({ carChaosSettings: { disabledPowerups: Array.from(next) } });
  };

  return (
    <div className="h-full w-full flex flex-col game-backdrop text-white overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 game-topbar px-safe px-2.5 sm:px-5 pt-safe compact-h:pt-1 pb-2 compact-h:pb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="game-btn game-btn-red w-10 h-9 sm:w-11 sm:h-10 compact-h:w-9 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
            aria-label="Indietro"
          >
            <ArrowLeft className="w-5 h-5 compact-h:w-4 compact-h:h-4 stroke-[3]" />
          </button>

          <div className="min-w-0 flex items-center gap-1.5 sm:gap-2">
            <SlidersHorizontal className="w-4 h-4 sm:w-5 sm:h-5 text-cyan-300 shrink-0" />
            <h1 className="font-display text-sm sm:text-xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md truncate">
              Regole Lobby
            </h1>
            <span className="hidden md:inline font-mono-num text-xs font-extrabold text-amber-300 shrink-0">
              · #{room.code}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="game-btn game-btn-green px-3 sm:px-4 h-9 sm:h-10 compact-h:h-8 rounded-xl font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase tracking-wide text-stroke-sm flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Check className="w-4 h-4 stroke-[3] shrink-0" />
          <span>Conferma</span>
        </button>
      </header>

      {/* Main Content: single smooth scroll on narrow portrait mobile, 2 balanced panels on landscape/tablet/desktop */}
      <div className="flex-1 min-h-0 px-safe px-2.5 sm:px-5 lg:px-7 py-2.5 sm:py-4 compact-h:py-1.5 pb-safe compact-h:pb-1.5 overflow-y-auto min-[680px]:overflow-hidden">
        <div className="w-full max-w-[1160px] mx-auto flex flex-col min-[680px]:h-full min-[680px]:min-h-0 gap-2.5 sm:gap-3.5 compact-h:gap-2">
          {!isHost && (
            <div className="shrink-0 rounded-xl border-2 border-amber-300/45 bg-[#06133A]/90 px-3 py-2 flex items-center gap-2 text-xs font-bold text-amber-200">
              <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>Solo il creatore della stanza può modificare queste impostazioni.</span>
            </div>
          )}

          <div className="flex-1 min-h-0 grid grid-cols-1 min-[680px]:grid-cols-2 gap-3 sm:gap-4 lg:gap-5 compact-h:gap-2.5">
            {/* Left Panel: Modalità di gioco, Giri/Durata & Bot CPU */}
            <section className="game-panel rounded-2xl overflow-hidden flex flex-col min-w-0 min-[680px]:min-h-0">
              <div className="game-panel-header px-3.5 py-2 compact-h:py-1.5 flex items-center justify-between gap-2 shrink-0">
                <h2 className="font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase tracking-wider text-stroke-sm">
                  Modalità &amp; Bot CPU
                </h2>
                <span className="font-mono-num text-[10px] sm:text-[11px] font-extrabold text-amber-300">
                  {raceFormat === 'knockout'
                    ? `KO ogni ${ccCfg.knockoutIntervalSec ?? 20}s`
                    : `${ccCfg.laps} Giri`}
                </span>
              </div>

              <div className="min-[680px]:flex-1 min-[680px]:min-h-0 min-[680px]:overflow-y-auto px-3 sm:px-4 py-2.5 sm:py-3 compact-h:py-2 space-y-2.5 sm:space-y-3 compact-h:space-y-2">
                {/* Modalità di gioco */}
                <div>
                  <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                    Modalità di gioco
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateConfig({ carChaosSettings: { raceFormat: 'standard' } })}
                      className={`game-btn py-1.5 compact-h:py-1 px-2 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        raceFormat === 'standard' ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      } disabled:opacity-60`}
                    >
                      <Flag className="w-3.5 h-3.5 shrink-0" />
                      <span>Gara Classica</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateConfig({ carChaosSettings: { raceFormat: 'knockout' } })}
                      className={`game-btn py-1.5 compact-h:py-1 px-2 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        raceFormat === 'knockout' ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      } disabled:opacity-60`}
                    >
                      <Skull className="w-3.5 h-3.5 shrink-0" />
                      <span>Eliminazione (KO)</span>
                    </button>
                  </div>
                </div>

                {/* Giri o Intervallo KO + Durata Massima */}
                <div className="border-t border-white/12 pt-2.5 compact-h:pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {raceFormat === 'knockout' ? (
                    <div>
                      <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] font-extrabold text-sky-200 mb-1.5">
                        <span className="uppercase tracking-wider">Elimina Ogni</span>
                        <span className="text-[10px] font-bold text-rose-300 truncate">
                          1 vincitore
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {([15, 20, 25, 30] as const).map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            disabled={!isHost}
                            onClick={() =>
                              onUpdateConfig({ carChaosSettings: { knockoutIntervalSec: sec } })
                            }
                            className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-mono-num text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                              (ccCfg.knockoutIntervalSec ?? 20) === sec
                                ? 'game-btn-yellow'
                                : 'bg-[#06133A]/85 text-white'
                            } disabled:opacity-60`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                        Numero di Giri
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {([2, 3, 5] as const).map((laps) => (
                          <button
                            key={laps}
                            type="button"
                            disabled={!isHost}
                            onClick={() => onUpdateConfig({ carChaosSettings: { laps } })}
                            className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                              ccCfg.laps === laps ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                            } disabled:opacity-60`}
                          >
                            {laps} Giri
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                      Durata Massima
                    </p>
                    <div className="grid grid-cols-3 gap-1.5">
                      {([3, 5, 7] as const).map((min) => (
                        <button
                          key={min}
                          type="button"
                          disabled={!isHost}
                          onClick={() =>
                            onUpdateConfig({ carChaosSettings: { durationMinutes: min } })
                          }
                          className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                            ccCfg.durationMinutes === min
                              ? 'game-btn-yellow'
                              : 'bg-[#06133A]/85 text-white'
                          } disabled:opacity-60`}
                        >
                          {min} Min
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Bot CPU Count */}
                <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                  <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-extrabold text-sky-200 mb-1.5">
                    <span className="uppercase tracking-wider">Bot CPU in Pista</span>
                    <span className="font-mono-num text-amber-300">
                      {activeBots} / {maxBots} slot liberi
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {Array.from({ length: maxBots + 1 }, (_, n) => n).map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ carChaosSettings: { botCount: n } })}
                        className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-[11px] font-extrabold text-stroke-sm whitespace-nowrap ${
                          activeBots === n ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        {n === 0 ? 'Nessuno' : `${n} Bot`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Difficoltà Bot */}
                <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                  <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-extrabold text-sky-200 mb-1.5">
                    <span className="uppercase tracking-wider">Difficoltà Bot</span>
                    <span className="font-semibold text-sky-100/85 truncate">
                      {activeDiffMeta.hint}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ carChaosSettings: { botDifficulty: opt.id } })}
                        className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                          botDifficulty === opt.id ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Right Panel: Oggetti & Armi in Pista */}
            <aside className="game-panel rounded-2xl overflow-hidden flex flex-col min-w-0 min-[680px]:min-h-0">
              <div className="game-panel-header px-3.5 py-2 compact-h:py-1.5 flex items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                  <h2 className="font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase tracking-wider text-stroke-sm truncate">
                    Oggetti &amp; Armi
                  </h2>
                </div>
                <span className="font-mono-num text-[10px] sm:text-[11px] font-extrabold text-amber-300 shrink-0">
                  {enabledPowerupCount}/{POWERUP_KEYS.length} Attivi
                </span>
              </div>

              <div className="min-[680px]:flex-1 min-[680px]:min-h-0 min-[680px]:overflow-y-auto px-3 sm:px-4 py-2.5 sm:py-3 compact-h:py-2 space-y-2.5 compact-h:space-y-2">
                {isHost && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200">
                      Preset Rapidi
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateConfig({
                            carChaosSettings: { disabledPowerups: OFFENSIVE_POWERUPS },
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#06133A] border border-sky-400/40 hover:border-sky-300 text-[10px] sm:text-[11px] font-extrabold text-sky-200 whitespace-nowrap"
                      >
                        Senza Armi
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateConfig({ carChaosSettings: { disabledPowerups: [] } })
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#06133A] border border-emerald-400/50 hover:border-emerald-300 text-[10px] sm:text-[11px] font-extrabold text-emerald-300 whitespace-nowrap"
                      >
                        Attiva Tutti
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-1.5 sm:gap-2">
                  {POWERUP_KEYS.map((kind) => {
                    const meta = CAR_POWERUP_META[kind];
                    const enabled = !disabledSet.has(kind);
                    return (
                      <button
                        key={kind}
                        type="button"
                        disabled={!isHost}
                        onClick={() => togglePowerup(kind)}
                        className={`px-2.5 py-2 compact-h:py-1.5 rounded-xl border-2 flex items-center justify-between gap-2 text-left transition-all ${
                          enabled
                            ? 'bg-[#081F5C]/95 border-[#38BDF8]/70 text-white'
                            : 'bg-slate-900/75 border-slate-700 text-slate-400 opacity-75'
                        } disabled:opacity-60`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: enabled ? meta.color : '#64748B' }}
                          />
                          <span
                            className={`font-display text-[11px] sm:text-xs font-extrabold truncate ${
                              !enabled ? 'line-through' : ''
                            }`}
                          >
                            {meta.name}
                          </span>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                            enabled ? 'bg-emerald-500/25 text-emerald-300' : 'bg-rose-500/25 text-rose-300'
                          }`}
                        >
                          {enabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
};
