import React from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  CloudFog,
  CloudLightning,
  CloudRain,
  Flag,
  Map as MapIcon,
  Moon,
  Skull,
  Sun,
  Sunset,
  User,
  Wind,
} from 'lucide-react';
import {
  BotDifficulty,
  CarChaosKnockoutIntervalSec,
  CarChaosRaceFormat,
  CircuitTimeOfDay,
  CircuitTrackId,
  CircuitWeather,
  RoomMode,
} from '../shared/types.ts';
import { CIRCUIT_TRACK_LIST, CIRCUIT_TRACK_META } from './MapPickerModal.tsx';
import { TrackPreviewImage } from './TrackPreviewImage.tsx';

interface MapSelectScreenProps {
  selectedTrack: CircuitTrackId;
  mode?: 'solo_setup' | 'track_only';
  withBots?: boolean;
  botCount?: number;
  botDifficulty?: BotDifficulty;
  raceFormat?: CarChaosRaceFormat;
  knockoutIntervalSec?: CarChaosKnockoutIntervalSec;
  roomMode?: RoomMode;
  maxPlayers?: number;
  weather?: CircuitWeather;
  timeOfDay?: CircuitTimeOfDay;
  onChangeTrack: (trackId: CircuitTrackId) => void;
  onChangeWithBots?: (withBots: boolean) => void;
  onChangeBotCount?: (count: number) => void;
  onChangeBotDifficulty?: (difficulty: BotDifficulty) => void;
  onChangeRaceFormat?: (format: CarChaosRaceFormat) => void;
  onChangeKnockoutInterval?: (sec: CarChaosKnockoutIntervalSec) => void;
  onChangeRoomMode?: (mode: RoomMode) => void;
  onChangeWeather?: (weather: CircuitWeather) => void;
  onChangeTimeOfDay?: (timeOfDay: CircuitTimeOfDay) => void;
  onBack: () => void;
}

const DIFFICULTY_OPTIONS: {
  id: BotDifficulty;
  label: string;
  hint: string;
}[] = [
  { id: 'easy', label: 'Facile', hint: 'Guida morbida' },
  { id: 'medium', label: 'Media', hint: 'Ritmo bilanciato' },
  { id: 'hard', label: 'Difficile', hint: 'Bolidi aggressivi' },
];

const BOT_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const KO_INTERVALS: CarChaosKnockoutIntervalSec[] = [15, 20, 25, 30];

const ROOM_CAPACITY_OPTIONS: [RoomMode, string][] = [
  ['carchaos4', '4 Piloti'],
  ['carchaos6', '6 Piloti'],
  ['carchaos8', '8 Piloti'],
];

const WEATHER_OPTIONS: {
  id: CircuitWeather;
  label: string;
  Icon: typeof Sun;
}[] = [
  { id: 'sunny', label: 'Solare', Icon: Sun },
  { id: 'rain', label: 'Pioggia', Icon: CloudRain },
  { id: 'storm', label: 'Tempesta', Icon: CloudLightning },
  { id: 'windy', label: 'Vento', Icon: Wind },
  { id: 'foggy', label: 'Nebbia', Icon: CloudFog },
];

const TIME_OPTIONS: {
  id: CircuitTimeOfDay;
  label: string;
  Icon: typeof Sun;
}[] = [
  { id: 'day', label: 'Giorno', Icon: Sun },
  { id: 'sunset', label: 'Tramonto', Icon: Sunset },
  { id: 'night', label: 'Notte', Icon: Moon },
];

export const MapSelectScreen: React.FC<MapSelectScreenProps> = ({
  selectedTrack,
  mode = 'solo_setup',
  withBots = true,
  botCount = 8,
  botDifficulty = 'medium',
  raceFormat = 'standard',
  knockoutIntervalSec = 20,
  roomMode = 'carchaos8',
  maxPlayers = 8,
  weather = 'sunny',
  timeOfDay = 'day',
  onChangeTrack,
  onChangeWithBots,
  onChangeBotCount,
  onChangeBotDifficulty,
  onChangeRaceFormat,
  onChangeKnockoutInterval,
  onChangeRoomMode,
  onChangeWeather,
  onChangeTimeOfDay,
  onBack,
}) => {
  const activeMeta = CIRCUIT_TRACK_META[selectedTrack] ?? CIRCUIT_TRACK_LIST[0];
  const activeDiffMeta =
    DIFFICULTY_OPTIONS.find((opt) => opt.id === botDifficulty) || DIFFICULTY_OPTIONS[1];
  const showSetupPanel = mode === 'solo_setup';
  const showRoomAndEnvPanel =
    !showSetupPanel && Boolean(onChangeRoomMode || onChangeWeather || onChangeTimeOfDay);
  const hasRightPanel = showSetupPanel || showRoomAndEnvPanel;

  const handleSelectTrack = (trackId: CircuitTrackId) => {
    onChangeTrack(trackId);
    if (!hasRightPanel) {
      onBack();
    }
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
            <MapIcon className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
            <h1 className="font-display text-sm sm:text-xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md truncate">
              {showSetupPanel ? 'Circuiti & Modalità' : 'Scegli Circuito'}
            </h1>
            <span className="hidden md:inline font-mono-num text-xs font-extrabold text-sky-200/80 shrink-0">
              · {CIRCUIT_TRACK_LIST.length} Piste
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

      {/* Main Content: single smooth vertical flow on small portrait phones, clean split columns on landscape/tablet/desktop */}
      <div className="flex-1 min-h-0 px-safe px-2.5 sm:px-5 lg:px-7 py-2.5 sm:py-4 compact-h:py-1.5 pb-safe compact-h:pb-1.5 overflow-y-auto min-[620px]:overflow-hidden">
        <div
          className={`w-full max-w-[1280px] mx-auto grid gap-3 sm:gap-4 lg:gap-5 compact-h:gap-2.5 min-[620px]:h-full min-[620px]:min-h-0 ${
            hasRightPanel
              ? 'grid-cols-1 min-[620px]:grid-cols-[minmax(0,1.25fr)_minmax(265px,1fr)] min-[960px]:grid-cols-[minmax(0,1.45fr)_minmax(320px,1fr)]'
              : 'grid-cols-1'
          }`}
        >
          {/* Left / Primary Section: Compact Scalable Track Grid */}
          <section className="min-w-0 min-[620px]:min-h-0 flex flex-col">
            <div className="shrink-0 flex items-baseline justify-between gap-3 px-0.5 mb-1.5 sm:mb-2 compact-h:mb-1">
              <h2 className="font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase tracking-wider text-sky-100 text-stroke-sm">
                Seleziona Pista
              </h2>
              <p className="text-[11px] sm:text-xs font-bold text-amber-300 truncate">
                Attiva: {activeMeta.name}
              </p>
            </div>

            <div className="min-[620px]:flex-1 min-[620px]:min-h-0 min-[620px]:overflow-y-auto pr-0.5 pb-1">
              <div
                className={`grid gap-2 sm:gap-3 compact-h:gap-2 ${
                  hasRightPanel
                    ? 'grid-cols-1 min-[360px]:grid-cols-2 min-[740px]:grid-cols-3 xl:grid-cols-4'
                    : 'grid-cols-1 min-[380px]:grid-cols-2 min-[640px]:grid-cols-3 min-[960px]:grid-cols-4 xl:grid-cols-5'
                }`}
              >
                {CIRCUIT_TRACK_LIST.map((track) => {
                  const isSelected = selectedTrack === track.id;

                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => handleSelectTrack(track.id)}
                      aria-pressed={isSelected}
                      className={`group relative rounded-xl sm:rounded-2xl overflow-hidden border-[2.5px] text-left transition-all active:scale-[0.98] bg-[#06133A] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                        isSelected
                          ? 'border-amber-300 ring-2 ring-amber-300/75 shadow-[0_4px_0_#07153D]'
                          : 'border-[#07153D] shadow-[0_3px_0_#07153D] hover:border-sky-300/80 hover:brightness-105'
                      }`}
                    >
                      <div
                        className="relative w-full aspect-[16/10] compact-h:aspect-[16/9] overflow-hidden"
                        style={{ background: track.gradient }}
                      >
                        <TrackPreviewImage
                          trackId={track.id}
                          alt={track.name}
                          className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />

                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06133A]/95 via-[#06133A]/20 to-transparent" />

                        {isSelected && (
                          <span
                            aria-hidden="true"
                            className="absolute top-1.5 right-1.5 w-6 h-6 rounded-lg bg-amber-300 border-2 border-[#07153D] text-[#07153D] flex items-center justify-center shadow-[0_2px_0_#07153D]"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </span>
                        )}

                        <div className="absolute bottom-0 left-0 right-0 px-2 sm:px-2.5 py-1.5 sm:py-2 compact-h:py-1 leading-tight">
                          <h3 className="font-display text-xs sm:text-sm compact-h:text-[11px] font-extrabold text-white text-stroke-sm truncate">
                            {track.name}
                          </h3>
                          <p className="mt-0.5 text-[10px] sm:text-[11px] compact-h:hidden font-semibold text-sky-100/85 truncate">
                            {track.subtitle}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Right Section: Solo Setup Panel */}
          {showSetupPanel && (
            <aside className="game-panel rounded-2xl overflow-hidden flex flex-col min-w-0 min-[620px]:min-h-0">
              {/* Selected Track Header */}
              <div className="game-panel-header px-3.5 py-2 compact-h:py-1.5 flex items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/70 shrink-0"
                    style={{ backgroundColor: activeMeta.accentColor }}
                  />
                  <h2 className="font-display text-sm sm:text-base compact-h:text-xs font-extrabold tracking-wide text-stroke-sm truncate">
                    {activeMeta.name}
                  </h2>
                </div>
                <span className="font-display text-[10px] sm:text-[11px] font-extrabold uppercase text-amber-300 shrink-0">
                  Impostazioni
                </span>
              </div>

              {/* Scrollable Controls */}
              <div className="min-[620px]:flex-1 min-[620px]:min-h-0 min-[620px]:overflow-y-auto px-3 sm:px-4 py-2.5 sm:py-3 compact-h:py-2 space-y-2.5 sm:space-y-3 compact-h:space-y-2">
                {/* Active Track Subtitle */}
                <p className="text-[11px] sm:text-xs compact-h:hidden font-bold text-sky-100/90 leading-snug">
                  {activeMeta.subtitle}
                </p>

                {/* Mode Segmented Toggle */}
                <div>
                  <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                    Partecipanti
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onChangeWithBots?.(true)}
                      className={`game-btn rounded-xl px-2.5 py-2 compact-h:py-1.5 flex items-center gap-2 text-left whitespace-nowrap ${
                        withBots ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
                      }`}
                    >
                      <Bot className="w-4 h-4 shrink-0 text-amber-300" />
                      <span className="font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase text-stroke-sm truncate">
                        Con i Bot
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onChangeWithBots?.(false)}
                      className={`game-btn rounded-xl px-2.5 py-2 compact-h:py-1.5 flex items-center gap-2 text-left whitespace-nowrap ${
                        !withBots ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
                      }`}
                    >
                      <User className="w-4 h-4 shrink-0 text-cyan-300" />
                      <span className="font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase text-stroke-sm truncate">
                        Da Solo
                      </span>
                    </button>
                  </div>
                </div>

                {withBots ? (
                  <>
                    {/* Bot Count */}
                    <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                      <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-extrabold text-sky-200 mb-1.5">
                        <span className="uppercase tracking-wider">Numero Bot</span>
                        <span className="font-mono-num text-amber-300">{botCount} Bot</span>
                      </div>
                      <div className="grid grid-cols-4 min-[380px]:grid-cols-8 gap-1 sm:gap-1.5">
                        {BOT_COUNTS.map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => onChangeBotCount?.(cnt)}
                            className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-mono-num text-xs sm:text-sm font-extrabold text-stroke-sm ${
                              botCount === cnt ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                            }`}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Bot Difficulty */}
                    <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-extrabold text-sky-200 mb-1.5">
                        <span className="uppercase tracking-wider">Difficoltà</span>
                        <span className="font-semibold text-sky-100/85 truncate">
                          {activeDiffMeta.hint}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                        {DIFFICULTY_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onChangeBotDifficulty?.(opt.id)}
                            className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                              botDifficulty === opt.id
                                ? 'game-btn-yellow'
                                : 'bg-[#06133A]/85 text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Modalità di gioco */}
                    <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] font-extrabold text-sky-200 mb-1.5">
                        <span className="uppercase tracking-wider">Modalità di gioco</span>
                        <span className="font-semibold text-sky-100/85 truncate">
                          {raceFormat === 'knockout'
                            ? `KO ogni ${knockoutIntervalSec}s`
                            : '3 Giri'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                        <button
                          type="button"
                          onClick={() => onChangeRaceFormat?.('standard')}
                          className={`game-btn py-1.5 compact-h:py-1 px-2 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${
                            raceFormat === 'standard'
                              ? 'game-btn-yellow'
                              : 'bg-[#06133A]/85 text-white'
                          }`}
                        >
                          <Flag className="w-3.5 h-3.5 shrink-0" />
                          <span>Classica</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeRaceFormat?.('knockout')}
                          className={`game-btn py-1.5 compact-h:py-1 px-2 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${
                            raceFormat === 'knockout'
                              ? 'game-btn-yellow'
                              : 'bg-[#06133A]/85 text-white'
                          }`}
                        >
                          <Skull className="w-3.5 h-3.5 shrink-0" />
                          <span>Eliminazione</span>
                        </button>
                      </div>

                      {raceFormat === 'knockout' && (
                        <div className="grid grid-cols-4 gap-1.5 mt-2">
                          {KO_INTERVALS.map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => onChangeKnockoutInterval?.(sec)}
                              className={`game-btn py-1 rounded-lg font-mono-num text-[11px] sm:text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                                knockoutIntervalSec === sec
                                  ? 'game-btn-yellow'
                                  : 'bg-[#06133A]/85 text-white'
                              }`}
                            >
                              {sec}s
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="border-t border-white/12 pt-3 text-xs font-bold text-sky-100/90 leading-relaxed">
                    Pista libera senza avversari: ideale per provare traiettorie, drift e scorciatoie su {activeMeta.name}.
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* Right Section: Private Lobby Room Capacity & Environment Panel */}
          {showRoomAndEnvPanel && (
            <aside className="game-panel rounded-2xl overflow-hidden flex flex-col min-w-0 min-[620px]:min-h-0">
              <div className="game-panel-header px-3.5 py-2 compact-h:py-1.5 flex items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-white/70 shrink-0"
                    style={{ backgroundColor: activeMeta.accentColor }}
                  />
                  <h2 className="font-display text-sm sm:text-base compact-h:text-xs font-extrabold tracking-wide text-stroke-sm truncate">
                    Stanza &amp; Ambiente
                  </h2>
                </div>
                <span className="font-mono-num text-[10px] sm:text-[11px] font-extrabold text-amber-300 shrink-0">
                  Max {maxPlayers} Piloti
                </span>
              </div>

              <div className="min-[620px]:flex-1 min-[620px]:min-h-0 min-[620px]:overflow-y-auto px-3 sm:px-4 py-2.5 sm:py-3 compact-h:py-2 space-y-2.5 sm:space-y-3 compact-h:space-y-2">
                <p className="text-[11px] sm:text-xs compact-h:hidden font-bold text-sky-100/90 leading-snug">
                  {activeMeta.name} — {activeMeta.subtitle}
                </p>

                {/* Capienza Stanza */}
                {onChangeRoomMode && (
                  <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                    <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                      Capienza Stanza
                    </p>
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      {ROOM_CAPACITY_OPTIONS.map(([m, lbl]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeRoomMode(m)}
                          className={`game-btn py-1.5 sm:py-2 compact-h:py-1 rounded-lg font-display text-xs sm:text-sm compact-h:text-xs font-extrabold text-stroke-sm whitespace-nowrap ${
                            roomMode === m ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Meteo in Pista */}
                {onChangeWeather && (
                  <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                    <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                      Meteo in Pista
                    </p>
                    <div className="grid grid-cols-3 min-[420px]:grid-cols-5 gap-1.5">
                      {WEATHER_OPTIONS.map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeWeather(id)}
                          className={`game-btn py-1.5 compact-h:py-1 px-1 rounded-lg font-display text-[11px] font-extrabold text-stroke-sm flex flex-col items-center justify-center gap-0.5 whitespace-nowrap ${
                            weather === id ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Momento della Giornata */}
                {onChangeTimeOfDay && (
                  <div className="border-t border-white/12 pt-2.5 compact-h:pt-2">
                    <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-sky-200 mb-1.5">
                      Momento della Giornata
                    </p>
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      {TIME_OPTIONS.map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeTimeOfDay(id)}
                          className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-xs compact-h:text-[11px] font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 whitespace-nowrap ${
                            timeOfDay === id ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
};
