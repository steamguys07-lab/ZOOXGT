import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  CloudFog,
  CloudLightning,
  CloudRain,
  Copy,
  Crown,
  Map as MapIcon,
  Moon,
  Play,
  Send,
  SlidersHorizontal,
  Sun,
  Sunset,
  Trophy,
  UserPlus,
  Users,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import { resolveWorldDef } from '../shared/levels.ts';
import { setPreferredCircuitTrack } from '../game/circuitTrackPref.ts';
import {
  BotDifficulty,
  CAR_POWERUP_META,
  CarChaosSettings,
  CarConfig,
  CarPowerupKind,
  CharacterSkin,
  CircuitTimeOfDay,
  CircuitTrackId,
  CircuitWeather,
  DEFAULT_CARCHAOS_SETTINGS,
  FriendEntry,
  getAnimalDef,
  GraphicsQuality,
  HideSeekSettings,
  InfectionSettings,
  RoomMode,
  RoomState,
  TEAM_META,
  WorldId,
} from '../shared/types.ts';
import { CarGaragePanel } from './CarGaragePanel.tsx';
import { LobbyLineup3D } from './LobbyLineup3D.tsx';
import { SkinAvatar } from './SkinAvatar.tsx';
import { TrackPreviewImage } from './TrackPreviewImage.tsx';

interface LobbyViewProps {
  room: RoomState;
  localPlayerId: string;
  profileCar?: CarConfig;
  profileSkin?: CharacterSkin;
  coins?: number;
  unlockedCosmetics?: string[];
  quality?: GraphicsQuality;
  friends?: FriendEntry[];
  wsConnected?: boolean;
  onInviteFriend?: (playerId: string) => void;
  onUpdateCar?: (car: CarConfig) => Promise<void>;
  onUpdateSkin?: (skin: CharacterSkin) => Promise<void>;
  onUnlockItem?: (itemId: string) => Promise<void>;
  onSelectTeam: (teamId: number) => void;
  onUpdateConfig: (patch: {
    worldId?: WorldId;
    ropeLength?: number;
    mode?: RoomMode;
    isPublic?: boolean;
    infectionSettings?: Partial<InfectionSettings>;
    hideSeekSettings?: Partial<HideSeekSettings>;
    carChaosSettings?: Partial<CarChaosSettings>;
  }) => void;
  onToggleReady: () => void;
  onStartMatch: () => void;
  onLeave: () => void;
}

const LobbyViewInner: React.FC<LobbyViewProps> = ({
  room,
  localPlayerId,
  profileCar,
  profileSkin,
  coins,
  unlockedCosmetics,
  quality,
  friends = [],
  wsConnected = true,
  onInviteFriend,
  onUpdateCar,
  onUpdateSkin,
  onUnlockItem,
  onSelectTeam,
  onUpdateConfig,
  onToggleReady,
  onStartMatch,
  onLeave,
}) => {
  const [copied, setCopied] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [showGarageModal, setShowGarageModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [recentlyInvited, setRecentlyInvited] = useState<Record<string, boolean>>({});

  const isHost = room.hostId === localPlayerId;
  const localMember = room.members.find((m) => m.playerId === localPlayerId);
  const isCarChaos =
    room.mode === 'carchaos4' ||
    room.mode === 'carchaos6' ||
    room.mode === 'carchaos8' ||
    room.worldId === 'circuit';
  const isFreeForAll = isCarChaos;
  const teamCount = room.mode === 'race4' ? 4 : room.mode === 'race3' ? 3 : 2;
  const teams = Array.from({ length: teamCount }, (_, i) => i);
  const worldDef = resolveWorldDef(room.worldId);
  const ccCfg = room.carChaosSettings || DEFAULT_CARCHAOS_SETTINGS;
  const activeTrackId: CircuitTrackId =
    ccCfg.trackId === 'candy' ? 'candy' : ccCfg.trackId === 'ring' ? 'ring' : 'classic';
  const activeTrackName =
    activeTrackId === 'candy'
      ? 'Candy World'
      : activeTrackId === 'ring'
        ? 'Zoox Ring'
        : worldDef.name;
  const activeTrackDesc =
    activeTrackId === 'candy'
      ? 'Candy World · Donut Hairpin & Syrup Canyon'
      : activeTrackId === 'ring'
        ? 'Zoox Ring · Lago, Villaggio & Tornanti'
        : 'Circuito Gran Premio · Rampe & Potenziamenti';
  const handleSelectTrack = (tId: CircuitTrackId) => {
    if (!isHost) return;
    setPreferredCircuitTrack(tId);
    onUpdateConfig({ carChaosSettings: { trackId: tId } });
  };
  const maxBots = Math.max(0, room.maxPlayers - room.members.length);
  const activeBots = isCarChaos ? Math.min(maxBots, Math.max(0, ccCfg.botCount ?? 0)) : 0;
  const totalParticipants = room.members.length + activeBots;
  const disabledSet = new Set<CarPowerupKind>(ccCfg.disabledPowerups || []);
  const botDifficulty: BotDifficulty = ccCfg.botDifficulty || 'medium';
  const weather: CircuitWeather = ccCfg.weather || 'sunny';
  const timeOfDay: CircuitTimeOfDay = ccCfg.timeOfDay || 'day';
  const weatherLabel: Record<CircuitWeather, string> = {
    sunny: 'Solare',
    rain: 'Pioggia',
    storm: 'Tempesta',
    windy: 'Vento',
    foggy: 'Nebbia',
  };
  const timeLabel: Record<CircuitTimeOfDay, string> = {
    day: 'Giorno',
    sunset: 'Tramonto',
    night: 'Notte',
  };

  const powerupKeys: CarPowerupKind[] = [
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

  const togglePowerup = (kind: CarPowerupKind) => {
    if (!isHost) return;
    const next = new Set(disabledSet);
    if (next.has(kind)) next.delete(kind);
    else next.add(kind);
    onUpdateConfig({ carChaosSettings: { disabledPowerups: Array.from(next) } });
  };

  const copyInvite = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className={`relative h-full w-full flex flex-col text-white overflow-hidden ${
        isFreeForAll
          ? 'bg-gradient-to-b from-[#1D4ED8] via-[#12369A] to-[#081A52]'
          : 'game-backdrop'
      }`}
    >
      {/* Full-bleed 3D Garage-matched Lineup Stage behind Private Room HUD */}
      {isFreeForAll && !showGarageModal && (
        <div className="absolute inset-0 z-0">
          <LobbyLineup3D
            members={room.members}
            hostId={room.hostId}
            localPlayerId={localPlayerId}
            quality={quality}
          />
        </div>
      )}

      {/* Top Bar */}
      <header className="relative z-20 shrink-0 px-safe px-2.5 sm:px-5 pt-safe pb-1.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onLeave}
          className="game-btn game-btn-red w-10 h-9 sm:w-12 sm:h-10 rounded-xl flex items-center justify-center shrink-0"
          aria-label="Esci dalla stanza"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 stroke-[3]" />
        </button>

        <button
          type="button"
          onClick={copyInvite}
          className="game-btn game-btn-yellow px-3 sm:px-3.5 py-1.5 rounded-xl font-mono-num text-xs sm:text-base font-extrabold text-stroke-sm flex items-center gap-1.5 sm:gap-2"
        >
          <span>{room.code}</span>
          {copied ? <Check className="w-4 h-4 stroke-[3]" /> : <Copy className="w-4 h-4" />}
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!room.isPublic && onInviteFriend && (
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="game-btn game-btn-green px-2.5 sm:px-3 h-9 sm:h-10 rounded-xl font-display text-xs sm:text-sm font-extrabold text-stroke-sm flex items-center gap-1.5"
              aria-label="Invita Amici"
            >
              <UserPlus className="w-4 h-4 stroke-[2.6]" />
              <span className="hidden sm:inline">Invita</span>
            </button>
          )}
          {isFreeForAll && onUpdateCar && (
            <button
              type="button"
              onClick={() => setShowGarageModal(true)}
              className="game-btn game-btn-blue px-2.5 sm:px-3 h-9 sm:h-10 rounded-xl font-display text-xs sm:text-sm font-extrabold text-stroke-sm flex items-center gap-1.5"
            >
              <Wrench className="w-4 h-4 stroke-[2.6]" />
              <span className="hidden sm:inline">Garage</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowDetails(true)}
            className="game-btn game-btn-cyan px-2.5 sm:px-3 h-9 sm:h-10 rounded-xl font-display text-xs sm:text-sm font-extrabold text-stroke-sm flex items-center gap-1.5 shrink-0"
            aria-label="Impostazioni Lobby"
          >
            <SlidersHorizontal className="w-4 h-4 stroke-[2.6]" />
            <span className="hidden sm:inline">Regole</span>
          </button>
        </div>
      </header>

      {/* Compact Room Summary Strip */}
      <div className="pointer-events-none relative z-20 shrink-0 px-safe px-2.5 sm:px-6 pt-0.5 flex items-center justify-between gap-2 max-w-[920px] w-full mx-auto">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 min-w-0">
          <div className="rounded-full border-2 border-[#38BDF8]/70 bg-[#071645]/95 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-extrabold flex items-center gap-1.5 sm:gap-2 shadow min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
              style={{
                backgroundColor:
                  activeTrackId === 'candy'
                    ? '#FF7EB6'
                    : activeTrackId === 'ring'
                      ? '#38BDF8'
                      : worldDef.themeColor,
              }}
            />
            <span className="truncate max-w-[140px] sm:max-w-[200px]">{activeTrackName}</span>
            <span className="hidden md:inline text-sky-300/80">
              · {ccCfg.raceFormat === 'knockout'
                ? `Eliminazione ${ccCfg.knockoutIntervalSec ?? 20}s`
                : `${ccCfg.laps} Giri`}{' '}
              · {weatherLabel[weather]} · {timeLabel[timeOfDay]}
            </span>
          </div>
          {isHost && isCarChaos && (
            <div className="rounded-full border-2 border-[#38BDF8]/65 bg-[#071645]/95 p-0.5 flex items-center gap-0.5 shadow">
              {(
                [
                  ['classic', 'Gran Premio'],
                  ['ring', 'Zoox Ring'],
                  ['candy', 'Candy World'],
                ] as const
              ).map(([tId, lbl]) => (
                <button
                  key={tId}
                  type="button"
                  onClick={() => handleSelectTrack(tId)}
                  className={`px-2 sm:px-2.5 py-0.5 rounded-full font-display text-[10px] sm:text-[11px] font-extrabold transition-colors ${
                    activeTrackId === tId
                      ? 'bg-amber-400 text-[#06133A]'
                      : 'text-sky-100/85 hover:bg-white/10'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-full border-2 border-[#38BDF8]/70 bg-[#071645]/95 px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-extrabold flex items-center gap-1.5 shadow shrink-0">
          <Users className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span className="font-mono-num">
            {room.members.length}/{room.maxPlayers}
            {activeBots > 0 && <span className="text-amber-300"> (+{activeBots} Bot)</span>}
            <span className="hidden min-[380px]:inline"> · Stanza Privata</span>
          </span>
        </div>
      </div>

      {/* Main Lobby Content */}
      <div
        className={`relative z-10 flex-1 min-h-0 ${
          isFreeForAll ? 'pointer-events-none' : 'overflow-y-auto px-3 sm:px-6 py-3'
        }`}
      >
        {isFreeForAll ? (
          <div className="h-full w-full" />
        ) : (
          <div className="max-w-[880px] mx-auto grid grid-cols-1 min-[560px]:grid-cols-2 gap-3 sm:gap-4">
            {teams.map((tId) => {
              const meta = TEAM_META[tId % TEAM_META.length];
              const members = room.members.filter((m) => m.teamId === tId);
              const isMine = localMember?.teamId === tId;
              const isFull = members.length >= 2;

              return (
                <section
                  key={tId}
                  className={`game-panel rounded-2xl overflow-hidden ${
                    isMine ? 'ring-2 ring-amber-300' : ''
                  }`}
                >
                  <div className="game-panel-header px-3 py-1.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/70 shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                      <span className="font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm">
                        {meta.name}
                      </span>
                    </div>

                    {!isMine && !isFull && (
                      <button
                        type="button"
                        onClick={() => onSelectTeam(tId)}
                        className="game-btn game-btn-yellow px-2.5 py-0.5 rounded-lg font-display text-[10px] font-extrabold uppercase text-stroke-sm"
                      >
                        Scegli
                      </button>
                    )}
                    {isMine && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-500 text-white font-display text-[10px] font-extrabold uppercase">
                        Tua
                      </span>
                    )}
                  </div>

                  <div className="p-2.5 grid grid-cols-2 gap-2">
                    {[0, 1].map((slot) => {
                      const mb = members[slot];
                      if (!mb) {
                        return (
                          <div
                            key={slot}
                            className="h-12 rounded-xl border-2 border-dashed border-sky-200/35 bg-[#06133A]/50 flex items-center justify-center text-[11px] font-bold text-sky-100/75"
                          >
                            Libero
                          </div>
                        );
                      }
                      const animal = getAnimalDef(mb.skin?.characterId);
                      return (
                        <div
                          key={mb.playerId}
                          className="h-12 px-2 rounded-xl bg-[#06133A]/85 border-2 border-[#07153D] flex items-center gap-2"
                        >
                          <div
                            className="w-8 h-8 rounded-lg border-2 border-[#07153D] flex items-center justify-center text-white font-display font-extrabold text-[11px] shrink-0 text-stroke-sm"
                            style={{ backgroundColor: animal.accentColor }}
                          >
                            {animal.name.slice(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="text-xs font-extrabold truncate text-white">
                                {mb.username}
                              </span>
                              {mb.playerId === room.hostId && (
                                <Crown className="w-3 h-3 text-amber-300 shrink-0" />
                              )}
                            </div>
                            <p className="text-[10px] font-bold text-sky-100 truncate">
                              {animal.name} ·{' '}
                              <span className={mb.ready ? 'text-emerald-300' : 'text-sky-200/70'}>
                                {mb.ready ? 'Pronto' : 'Attesa'}
                              </span>
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Action Bar */}
      <div className="relative z-20 shrink-0 px-safe px-3 sm:px-6 pt-1 pb-safe">
        <div className="max-w-[540px] mx-auto flex items-center gap-2.5 sm:gap-3 pb-1">
          <button
            type="button"
            onClick={onToggleReady}
            className={`game-btn flex-1 py-2 sm:py-3 compact-h:py-1.5 rounded-xl font-display text-sm sm:text-base font-extrabold uppercase text-stroke-sm ${
              localMember?.ready ? 'game-btn-green' : 'game-btn-cyan'
            }`}
          >
            {localMember?.ready ? 'Pronto ✓' : 'Sono Pronto'}
          </button>

          {isHost && (
            <button
              type="button"
              disabled={totalParticipants < 2}
              onClick={onStartMatch}
              className="game-btn game-btn-yellow flex-[1.2] py-2 sm:py-3 compact-h:py-1.5 rounded-xl font-display text-sm sm:text-base font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Inizia</span>
            </button>
          )}
        </div>
      </div>

      {/* Lobby Settings Modal */}
      {showDetails && (
        <div className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-[480px] game-panel rounded-2xl overflow-hidden max-h-[88dvh] flex flex-col">
            <div className="game-panel-header px-4 py-2.5 flex items-center justify-between">
              <h3 className="font-display text-base sm:text-lg font-extrabold uppercase text-stroke-sm">
                Impostazioni Partita
              </h3>
              <button
                type="button"
                onClick={() => setShowDetails(false)}
                className="game-btn game-btn-red w-8 h-8 rounded-lg flex items-center justify-center"
              >
                <X className="w-4 h-4 stroke-[3]" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 overflow-y-auto">
              {!isHost && (
                <p className="text-xs font-bold text-amber-200 bg-[#06133A]/85 border-2 border-[#07153D] rounded-xl px-3 py-2">
                  Solo il creatore della stanza può modificare queste impostazioni.
                </p>
              )}

              <div>
                <p className="text-xs font-extrabold text-sky-100 mb-1.5">Capienza Stanza</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['carchaos4', '4 Piloti'],
                      ['carchaos6', '6 Piloti'],
                      ['carchaos8', '8 Piloti'],
                    ] as [RoomMode, string][]
                  ).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      disabled={!isHost}
                      onClick={() =>
                        onUpdateConfig({ mode: m, worldId: 'circuit' })
                      }
                      className={`game-btn py-2 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
                        room.mode === m ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      } disabled:opacity-60`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-extrabold text-sky-100 mb-1.5">Mappa di Gara</p>
                <div className="w-full rounded-xl border-2 border-[#07153D] bg-[#06133A]/85 p-2 flex items-center gap-3 text-left mb-2">
                  <div
                    className="w-16 h-10 rounded-lg border border-[#07153D] overflow-hidden shrink-0"
                    style={{
                      background: `linear-gradient(135deg, ${worldDef.skyTop} 0%, ${
                        activeTrackId === 'candy'
                          ? '#FF7EB6'
                          : activeTrackId === 'ring'
                            ? '#38BDF8'
                            : worldDef.themeColor
                      } 100%)`,
                    }}
                  >
                    <TrackPreviewImage
                      trackId={activeTrackId}
                      alt={activeTrackName}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-extrabold uppercase text-sky-300 flex items-center gap-1">
                      <MapIcon className="w-3 h-3 text-amber-300" />
                      {activeTrackDesc}
                    </p>
                    <p className="font-display text-sm font-extrabold text-white truncate">
                      {activeTrackName}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['classic', 'Gran Premio'],
                      ['ring', 'Zoox Ring'],
                      ['candy', 'Candy World'],
                    ] as const
                  ).map(([tId, tLbl]) => (
                    <button
                      key={tId}
                      type="button"
                      disabled={!isHost}
                      onClick={() => handleSelectTrack(tId)}
                      className={`game-btn py-1.5 px-1 rounded-lg font-display text-[11px] font-extrabold text-stroke-sm ${
                        activeTrackId === tId ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      } disabled:opacity-60`}
                    >
                      {tLbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <p className="text-xs font-extrabold text-sky-100 mb-1.5">Formato Gara</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['standard', 'Gara Classica'],
                        ['knockout', 'Eliminazione (KO)'],
                      ] as const
                    ).map(([fmt, lbl]) => (
                      <button
                        key={fmt}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ carChaosSettings: { raceFormat: fmt } })}
                        className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
                          (ccCfg.raceFormat || 'standard') === fmt
                            ? 'game-btn-yellow'
                            : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {ccCfg.raceFormat === 'knockout' ? (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-xs font-extrabold text-sky-100">Eliminazione Ultimo Ogni</p>
                      <span className="text-[10px] font-bold text-rose-300">
                        Finché resta 1 solo vincitore
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {([15, 20, 25, 30] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          disabled={!isHost}
                          onClick={() =>
                            onUpdateConfig({ carChaosSettings: { knockoutIntervalSec: sec } })
                          }
                          className={`game-btn py-1.5 rounded-lg font-mono-num text-xs font-extrabold text-stroke-sm ${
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
                    <p className="text-xs font-extrabold text-sky-100 mb-1.5">Numero di Giri</p>
                    <div className="grid grid-cols-3 gap-2">
                      {([2, 3, 5] as const).map((laps) => (
                        <button
                          key={laps}
                          type="button"
                          disabled={!isHost}
                          onClick={() => onUpdateConfig({ carChaosSettings: { laps } })}
                          className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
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
                  <p className="text-xs font-extrabold text-sky-100 mb-1.5">Durata Massima</p>
                  <div className="grid grid-cols-3 gap-2">
                    {([3, 5, 7] as const).map((min) => (
                      <button
                        key={min}
                        type="button"
                        disabled={!isHost}
                        onClick={() =>
                          onUpdateConfig({ carChaosSettings: { durationMinutes: min } })
                        }
                        className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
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

                {/* Bot CPU Count & Difficulty */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <p className="text-xs font-extrabold text-sky-100">Bot CPU in Pista</p>
                    <span className="font-mono-num text-[11px] font-extrabold text-amber-300">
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
                        className={`game-btn py-1.5 rounded-lg font-display text-[11px] font-extrabold text-stroke-sm ${
                          activeBots === n ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        {n === 0 ? 'Nessuno' : `${n} Bot`}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-xs font-extrabold text-sky-100">Difficoltà Bot</p>
                    <p className="text-[10px] font-bold text-sky-200/90 truncate">
                      {botDifficulty === 'easy'
                        ? 'Auto più lente e guida morbida'
                        : botDifficulty === 'hard'
                          ? 'Bolidi veloci e guida aggressiva'
                          : 'Auto bilanciate e ritmo medio'}
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['easy', 'Facile'],
                        ['medium', 'Media'],
                        ['hard', 'Difficile'],
                      ] as [BotDifficulty, string][]
                    ).map(([diff, lbl]) => (
                      <button
                        key={diff}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ carChaosSettings: { botDifficulty: diff } })}
                        className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
                          botDifficulty === diff ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>


                {/* Weather & Time of Day */}
                <div>
                  <p className="text-xs font-extrabold text-sky-100 mb-1.5">Meteo in Pista</p>
                  <div className="grid grid-cols-3 min-[420px]:grid-cols-5 gap-1.5">
                    {(
                      [
                        ['sunny', 'Solare', Sun],
                        ['rain', 'Pioggia', CloudRain],
                        ['storm', 'Tempesta', CloudLightning],
                        ['windy', 'Vento', Wind],
                        ['foggy', 'Nebbia', CloudFog],
                      ] as const
                    ).map(([wKey, wLbl, IconComp]) => (
                      <button
                        key={wKey}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ carChaosSettings: { weather: wKey } })}
                        className={`game-btn py-1.5 px-1 rounded-lg font-display text-[11px] font-extrabold text-stroke-sm flex flex-col items-center justify-center gap-0.5 ${
                          weather === wKey ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        <span>{wLbl}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-extrabold text-sky-100 mb-1.5">Momento della Giornata</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['day', 'Giorno', Sun],
                        ['sunset', 'Tramonto', Sunset],
                        ['night', 'Notte', Moon],
                      ] as const
                    ).map(([tKey, tLbl, IconComp]) => (
                      <button
                        key={tKey}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ carChaosSettings: { timeOfDay: tKey } })}
                        className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 ${
                          timeOfDay === tKey ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                        } disabled:opacity-60`}
                      >
                        <IconComp className="w-3.5 h-3.5" />
                        <span>{tLbl}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Weapon & Powerup Toggles */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-xs font-extrabold text-sky-100">Oggetti &amp; Armi in Pista</p>
                    {isHost && (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateConfig({
                              carChaosSettings: {
                                disabledPowerups: [
                                  'homing_missile',
                                  'triple_missile',
                                  'leader_missile',
                                  'bomb',
                                  'oil_slick',
                                  'mud_trap',
                                  'lightning',
                                  'shockwave',
                                ],
                              },
                            })
                          }
                          className="px-2 py-0.5 rounded bg-[#06133A] border border-sky-400/40 text-[10px] font-extrabold text-sky-200"
                        >
                          Senza Armi
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateConfig({ carChaosSettings: { disabledPowerups: [] } })}
                          className="px-2 py-0.5 rounded bg-[#06133A] border border-emerald-400/50 text-[10px] font-extrabold text-emerald-300"
                        >
                          Attiva Tutti
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {powerupKeys.map((kind) => {
                      const meta = CAR_POWERUP_META[kind];
                      const enabled = !disabledSet.has(kind);
                      return (
                        <button
                          key={kind}
                          type="button"
                          disabled={!isHost}
                          onClick={() => togglePowerup(kind)}
                          className={`px-2.5 py-1.5 rounded-xl border-2 flex items-center justify-between gap-2 text-left transition-all ${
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
                              className={`font-display text-[11px] font-extrabold truncate ${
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
              </div>

              <button
                type="button"
                onClick={() => setShowDetails(false)}
                className="game-btn game-btn-yellow w-full py-2.5 rounded-xl font-display font-extrabold uppercase text-sm text-stroke-sm"
              >
                Fatto
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invite Friends Modal Inside Private Lobby */}
      {showInviteModal && onInviteFriend && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-[440px] game-panel rounded-2xl overflow-hidden max-h-[85dvh] flex flex-col">
            <div className="game-panel-header px-4 py-2.5 flex items-center justify-between">
              <h3 className="font-display text-sm sm:text-base font-extrabold uppercase text-stroke-sm flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-emerald-300" />
                <span>Invita Amici · #{room.code}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="game-btn game-btn-red w-8 h-8 rounded-lg flex items-center justify-center"
              >
                <X className="w-4 h-4 stroke-[3]" />
              </button>
            </div>

            <div className="p-3 sm:p-4 space-y-2 overflow-y-auto">
              {friends.length === 0 ? (
                <p className="text-xs font-bold text-sky-100/85 text-center py-4">
                  Non hai ancora aggiunto amici. Aggiungili dalla sezione Amici nella Home!
                </p>
              ) : (
                friends.map((friend) => {
                  const inThisRoom = room.members.some((m) => m.playerId === friend.playerId);
                  const sent = Boolean(recentlyInvited[friend.playerId]);
                  return (
                    <div
                      key={friend.playerId}
                      className="rounded-xl bg-[#06133A]/90 border-2 border-[#07153D] p-2.5 flex items-center gap-2.5"
                    >
                      <SkinAvatar
                        skin={friend.equippedSkin}
                        online={friend.online}
                        showStatusDot
                        sizeClass="w-10 h-10"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-sm font-extrabold truncate text-white">
                          {friend.username}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] font-bold">
                          <span className={friend.online ? 'text-emerald-300' : 'text-slate-400'}>
                            {friend.online ? 'Online' : 'Offline'}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-yellow-300 font-mono-num">
                            <Trophy className="w-3 h-3" /> {friend.wins}
                          </span>
                        </div>
                      </div>
                      {inThisRoom ? (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/25 border border-emerald-400/60 font-display text-[11px] font-extrabold text-emerald-200">
                          In Lobby
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!friend.online || !wsConnected}
                          onClick={() => {
                            onInviteFriend(friend.playerId);
                            setRecentlyInvited((prev) => ({ ...prev, [friend.playerId]: true }));
                          }}
                          className={`game-btn px-3 py-1.5 rounded-xl font-display text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1 disabled:opacity-40 ${
                            sent ? 'game-btn-green' : 'game-btn-yellow'
                          }`}
                        >
                          {sent ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Send className="w-3.5 h-3.5" />}
                          <span>{sent ? 'Inviato' : 'Invita'}</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Car Garage Modal Inside Car Chaos Lobby */}
      {showGarageModal && onUpdateCar && (
        <div className="fixed inset-0 z-50 bg-black/85">
          <CarGaragePanel
            carConfig={profileCar || localMember?.carConfig}
            skin={profileSkin || localMember?.skin}
            coins={coins}
            unlockedCosmetics={unlockedCosmetics}
            quality={quality}
            onSaveCar={onUpdateCar}
            onUpdateSkin={onUpdateSkin}
            onUnlockItem={onUnlockItem}
            onClose={() => setShowGarageModal(false)}
            title="GARAGE AUTO"
          />
        </div>
      )}
    </div>
  );
};

export const LobbyView = React.memo(LobbyViewInner);
