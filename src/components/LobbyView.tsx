import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Map as MapIcon,
  Play,
  Send,
  SlidersHorizontal,
  Trophy,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { setPreferredCircuitTrack } from '../game/circuitTrackPref.ts';
import {
  CarChaosSettings,
  CarConfig,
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
import { LobbyRulesScreen } from './LobbyRulesScreen.tsx';
import { CIRCUIT_TRACK_META } from './MapPickerModal.tsx';
import { MapSelectScreen } from './MapSelectScreen.tsx';
import { SkinAvatar } from './SkinAvatar.tsx';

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
  const [showMapSelect, setShowMapSelect] = useState(false);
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
  const ccCfg = room.carChaosSettings || DEFAULT_CARCHAOS_SETTINGS;
  const activeTrackId: CircuitTrackId =
    ccCfg.trackId && ccCfg.trackId in CIRCUIT_TRACK_META ? ccCfg.trackId : 'classic';
  const activeTrackMeta = CIRCUIT_TRACK_META[activeTrackId];
  const activeTrackName = activeTrackMeta.name;
  const handleSelectTrack = (tId: CircuitTrackId) => {
    if (!isHost) return;
    setPreferredCircuitTrack(tId);
    onUpdateConfig({ carChaosSettings: { trackId: tId } });
  };
  const maxBots = Math.max(0, room.maxPlayers - room.members.length);
  const activeBots = isCarChaos ? Math.min(maxBots, Math.max(0, ccCfg.botCount ?? 0)) : 0;
  const totalParticipants = room.members.length + activeBots;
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

  const copyInvite = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (showDetails) {
    return (
      <LobbyRulesScreen
        room={room}
        isHost={isHost}
        ccCfg={ccCfg}
        maxBots={maxBots}
        activeBots={activeBots}
        onUpdateConfig={onUpdateConfig}
        onBack={() => setShowDetails(false)}
      />
    );
  }

  if (showMapSelect && isHost && isCarChaos) {
    return (
      <MapSelectScreen
        mode="track_only"
        selectedTrack={activeTrackId}
        roomMode={room.mode}
        maxPlayers={room.maxPlayers}
        weather={weather}
        timeOfDay={timeOfDay}
        onChangeTrack={handleSelectTrack}
        onChangeRoomMode={(mode) => onUpdateConfig({ mode, worldId: 'circuit' })}
        onChangeWeather={(nextWeather) =>
          onUpdateConfig({ carChaosSettings: { weather: nextWeather } })
        }
        onChangeTimeOfDay={(nextTime) =>
          onUpdateConfig({ carChaosSettings: { timeOfDay: nextTime } })
        }
        onBack={() => setShowMapSelect(false)}
      />
    );
  }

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
              style={{ backgroundColor: activeTrackMeta.accentColor }}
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
            <button
              type="button"
              onClick={() => setShowMapSelect(true)}
              className="game-btn game-btn-blue px-2.5 py-1 rounded-full font-display text-[10px] sm:text-[11px] font-extrabold text-stroke-sm flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <MapIcon className="w-3 h-3 text-amber-300 shrink-0" />
              <span>Scegli Circuito</span>
            </button>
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
