import React, { useState } from 'react';
import {
  ArrowLeft,
  Car,
  Coins,
  Eye,
  Flag,
  Gamepad2,
  Globe,
  Monitor,
  Move,
  Trophy,
  Users,
  Volume2,
  Wrench,
} from 'lucide-react';
import { soundEngine } from '../game/audio.ts';
import {
  api,
  DEFAULT_APK_SERVER_URL,
  getConfiguredServerUrl,
  setConfiguredServerUrl,
} from '../services/api.ts';
import {
  CarConfig,
  CharacterSkin,
  DriveControlStyle,
  getAnimalDef,
  GraphicsQuality,
  PlayerProfile,
  RoomMode,
  WorldId,
} from '../shared/types.ts';
import { CarGaragePanel } from './CarGaragePanel.tsx';
import { CharacterStudio3D } from './CharacterStudio3D.tsx';
import { MAP_ARTWORK } from './MapPickerModal.tsx';

export const PlayHubScreen: React.FC<{
  wsConnected: boolean;
  serverWaking?: boolean;
  profile?: PlayerProfile;
  quality?: GraphicsQuality;
  onUpdateCar?: (car: CarConfig) => Promise<void>;
  onUpdateSkin?: (skin: CharacterSkin) => Promise<void>;
  onUnlockItem?: (itemId: string) => Promise<void>;
  onStartCarChaosSolo?: () => void;
  onCreateRoom: (mode: RoomMode, worldId: WorldId, isPublic: boolean) => void;
  onJoinCode: (code: string) => void;
  onRetryConnect?: () => void;
  onBack: () => void;
}> = ({
  wsConnected,
  serverWaking = false,
  profile,
  quality,
  onUpdateCar,
  onUpdateSkin,
  onUnlockItem,
  onStartCarChaosSolo,
  onCreateRoom,
  onJoinCode,
  onRetryConnect,
  onBack,
}) => {
  const [code, setCode] = useState('');
  const [carRoomMode, setCarRoomMode] = useState<RoomMode>('carchaos6');
  const [showGarageModal, setShowGarageModal] = useState(false);

  return (
    <div className="h-full w-full flex flex-col game-backdrop text-white overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 game-topbar px-safe px-2.5 sm:px-5 pt-safe compact-h:pt-1 pb-2 compact-h:pb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="game-btn game-btn-red w-10 h-9 sm:w-12 sm:h-10 compact-h:w-9 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
          aria-label="Indietro"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 compact-h:w-4 compact-h:h-4 stroke-[3]" />
        </button>

        <h1 className="font-display text-sm sm:text-xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md flex items-center gap-1.5 sm:gap-2 min-w-0 truncate">
          <Car className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0" />
          <span className="truncate">ZOOX · Corse</span>
        </h1>

        <button
          type="button"
          onClick={() => {
            if (!wsConnected) onRetryConnect?.();
          }}
          disabled={wsConnected}
          className="text-right leading-tight shrink-0 min-w-[52px] sm:min-w-[68px] disabled:cursor-default"
        >
          <p className="font-display text-[10px] sm:text-xs font-extrabold text-stroke-sm">
            Stato
          </p>
          <p
            className={`font-display text-[10px] sm:text-xs font-extrabold text-stroke-sm ${
              wsConnected
                ? 'text-amber-300'
                : serverWaking
                  ? 'text-sky-300 animate-pulse'
                  : 'text-rose-300 underline decoration-dotted'
            }`}
          >
            {wsConnected ? 'Online' : serverWaking ? 'Avvio...' : 'Offline'}
          </p>
        </button>
      </header>

      {/* Main 2-Column Responsive Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto px-safe px-3 sm:px-6 py-3 sm:py-4 compact-h:py-1.5 pb-safe compact-h:pb-1.5 flex items-start justify-center">
        <div className="w-full max-w-[820px] grid grid-cols-1 min-[560px]:grid-cols-2 gap-3.5 sm:gap-5 compact-h:gap-2.5 items-stretch my-0 min-[560px]:my-auto">
          {/* Left Card: Crea Stanza ZOOX */}
          <section className="game-panel rounded-2xl overflow-hidden flex flex-col">
            <div className="game-panel-header py-2 compact-h:py-1 px-3 text-center">
              <h2 className="font-display text-base sm:text-lg compact-h:text-sm font-extrabold tracking-wide text-stroke-sm">
                Crea Stanza · ZOOX
              </h2>
            </div>

            <div className="p-3.5 sm:p-4 compact-h:p-2.5 flex-1 flex flex-col justify-between gap-2.5 compact-h:gap-1.5">
              <p className="text-xs sm:text-[13px] font-bold text-sky-50/95 text-center leading-snug compact-h:hidden">
                Sfida altri piloti sul Circuito Gran Premio tra rampe, turbo e potenziamenti!
              </p>

              {/* Max Drivers */}
              <div className="grid grid-cols-3 gap-2 compact-h:gap-1.5">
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
                    onClick={() => setCarRoomMode(m)}
                    className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-[11px] sm:text-xs compact-h:text-[10px] font-extrabold text-stroke-sm ${
                      carRoomMode === m ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-sky-100'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Circuito Gran Premio Banner */}
              <div className="w-full rounded-xl border-2 border-[#07153D] bg-[#06133A]/85 p-2 compact-h:p-1.5 flex items-center gap-3 compact-h:gap-2 text-left shadow-[0_3px_0_#07153D]">
                <div
                  className="w-16 h-10 compact-h:w-12 compact-h:h-8 rounded-lg border border-[#07153D] overflow-hidden shrink-0 flex items-center justify-center"
                  style={{
                    background: 'linear-gradient(135deg, #38BDF8 0%, #1D4ED8 100%)',
                  }}
                >
                  <img
                    src={MAP_ARTWORK.circuit}
                    alt="Circuito Gran Premio"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] compact-h:text-[9px] font-extrabold uppercase tracking-wider text-sky-300 flex items-center gap-1">
                    <Flag className="w-3 h-3 text-amber-300 shrink-0" />
                    3 Giri · Rampe, Turbo &amp; Armi
                  </p>
                  <p className="font-display text-sm compact-h:text-xs font-extrabold text-white truncate text-stroke-sm">
                    Circuito Gran Premio
                  </p>
                </div>
              </div>

              <div className="space-y-2 compact-h:space-y-1.5">
                <button
                  type="button"
                  disabled={!wsConnected}
                  onClick={() => onCreateRoom(carRoomMode, 'circuit', false)}
                  className="game-btn game-btn-yellow w-full py-2.5 compact-h:py-1.5 rounded-xl font-display text-sm sm:text-base compact-h:text-xs font-extrabold tracking-wide text-stroke-sm flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Users className="w-4 h-4 compact-h:w-3.5 compact-h:h-3.5 shrink-0" />
                  <span>Crea Stanza Online</span>
                </button>

                <div className="grid grid-cols-2 gap-2 compact-h:gap-1.5">
                  {onStartCarChaosSolo && (
                    <button
                      type="button"
                      onClick={onStartCarChaosSolo}
                      className="game-btn game-btn-blue py-2 compact-h:py-1.5 rounded-xl font-display text-xs compact-h:text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1.5"
                    >
                      <Flag className="w-3.5 h-3.5 shrink-0" />
                      <span>Solo vs CPU</span>
                    </button>
                  )}

                  {onUpdateCar && (
                    <button
                      type="button"
                      onClick={() => setShowGarageModal(true)}
                      className="game-btn game-btn-cyan py-2 compact-h:py-1.5 rounded-xl font-display text-xs compact-h:text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1.5"
                    >
                      <Wrench className="w-3.5 h-3.5 shrink-0" />
                      <span>Garage Auto</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Right Card: Unisciti con Codice */}
          <section className="game-panel rounded-2xl overflow-hidden flex flex-col">
            <div className="game-panel-header py-2 compact-h:py-1 px-3 text-center">
              <h2 className="font-display text-base sm:text-lg compact-h:text-sm font-extrabold tracking-wide text-stroke-sm">
                Unisciti con Codice
              </h2>
            </div>

            <div className="p-3.5 sm:p-4 compact-h:p-2.5 flex-1 flex flex-col items-center justify-between gap-3 compact-h:gap-1.5 text-center">
              <div className="w-full flex flex-col items-center gap-2 compact-h:gap-1.5 pt-1 compact-h:pt-0">
                <p className="font-display text-sm sm:text-base compact-h:text-xs font-extrabold text-amber-300 text-stroke-sm">
                  Inserisci codice stanza
                </p>

                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  maxLength={6}
                  placeholder="Codice:"
                  className="w-full max-w-[240px] px-3.5 py-2.5 compact-h:py-1.5 rounded-xl bg-[#06133A]/85 border-2 border-[#07153D] font-mono-num text-base sm:text-lg compact-h:text-sm font-extrabold uppercase tracking-widest text-white placeholder:text-sky-200/60 text-center focus:outline-none focus:ring-2 focus:ring-sky-300"
                />
              </div>

              <p className="text-[11px] sm:text-xs font-bold text-sky-50/90 max-w-[240px] leading-snug compact-h:hidden">
                Inserisci il codice condiviso da un amico per entrare subito in gara su ZOOX.
              </p>

              <button
                type="button"
                disabled={!wsConnected || code.trim().length < 4}
                onClick={() => onJoinCode(code.trim())}
                className="game-btn game-btn-yellow w-full max-w-[210px] py-2.5 compact-h:py-1.5 rounded-xl font-display text-base sm:text-lg compact-h:text-sm font-extrabold tracking-wide text-stroke-sm disabled:opacity-50"
              >
                Entra
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* Quick Car Garage Modal */}
      {showGarageModal && onUpdateCar && (
        <div className="fixed inset-0 z-50 bg-black/85">
          <CarGaragePanel
            carConfig={profile?.equippedCar}
            skin={profile?.equippedSkin}
            coins={profile?.coins}
            unlockedCosmetics={profile?.unlockedCosmetics}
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

export const ProfileScreen: React.FC<{
  profile: PlayerProfile;
  quality?: GraphicsQuality;
  onUpdateName: (username: string) => Promise<void>;
  onProfileChange: (p: PlayerProfile, newToken?: string) => void;
  onBack: () => void;
}> = ({ profile, onUpdateName, onProfileChange, onBack }) => {
  const [nameInput, setNameInput] = useState(profile.username);
  const [authUser, setAuthUser] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [msg, setMsg] = useState('');

  const animal = getAnimalDef(profile.equippedSkin?.characterId);

  const saveName = async () => {
    setMsg('');
    try {
      await onUpdateName(nameInput);
      setMsg('Nome salvato!');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Errore');
    }
  };

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    try {
      const res =
        authMode === 'register'
          ? await api.register(authUser, authPass)
          : await api.login(authUser, authPass);
      onProfileChange(res.profile, res.token);
      setMsg(authMode === 'register' ? 'Account salvato!' : 'Accesso completato!');
      setAuthPass('');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Errore autenticazione');
    }
  };

  return (
    <div className="h-full w-full flex flex-col game-backdrop text-white overflow-hidden">
      <header className="shrink-0 game-topbar px-safe px-3 sm:px-5 pt-safe compact-h:pt-1 pb-2 compact-h:pb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="game-btn game-btn-red w-10 h-9 sm:w-12 sm:h-10 compact-h:w-9 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
          aria-label="Indietro"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 compact-h:w-4 compact-h:h-4 stroke-[3]" />
        </button>

        <h1 className="font-display text-lg sm:text-2xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md">
          Profilo
        </h1>

        <div className="w-10 sm:w-12" />
      </header>

      <div className="flex-1 min-h-0 overflow-hidden px-safe px-2 min-[420px]:px-4 sm:px-6 py-2 sm:py-4 compact-h:py-1.5 pb-safe compact-h:pb-1.5 flex items-stretch justify-center">
        <div className="w-full max-w-[960px] h-full grid grid-cols-[minmax(112px,35%)_1fr] min-[480px]:grid-cols-[minmax(150px,36%)_1fr] sm:grid-cols-[220px_1fr] md:grid-cols-[280px_1fr] lg:grid-cols-[330px_1fr] gap-2 min-[420px]:gap-3.5 sm:gap-5 compact-h:gap-2.5 items-stretch">
          {/* Left: Cardless 3D Pilot Viewer directly over blue screen backdrop */}
          <div className="relative min-w-0 h-full min-h-[180px] compact-h:min-h-0 flex items-center justify-center bg-transparent">
            <CharacterStudio3D skin={profile.equippedSkin} />
          </div>

          {/* Right: Giocatore Card stacked ABOVE Account Card */}
          <div className="min-w-0 h-full overflow-y-auto no-scrollbar flex flex-col justify-start md:justify-center gap-2 min-[420px]:gap-3 sm:gap-4 compact-h:gap-2 py-0.5">
            {/* Stats & Name Card */}
            <section className="game-panel rounded-2xl overflow-hidden flex flex-col shrink-0">
              <div className="game-panel-header py-1.5 sm:py-2 compact-h:py-1 px-2.5 sm:px-3 text-center">
                <h2 className="font-display text-xs min-[420px]:text-sm sm:text-base compact-h:text-xs font-extrabold text-stroke-sm">
                  Giocatore
                </h2>
              </div>

              <div className="p-2 min-[420px]:p-3 sm:p-4 compact-h:p-2 flex flex-col gap-2 min-[420px]:gap-2.5 sm:gap-3 compact-h:gap-1.5">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm min-[420px]:text-base sm:text-xl compact-h:text-sm font-extrabold truncate text-stroke-sm">
                      {profile.username}
                    </h3>
                    <p className="text-[10px] min-[420px]:text-[11px] sm:text-xs compact-h:text-[10px] font-bold text-sky-100 truncate">
                      {animal.name} · {animal.tagline}
                    </p>
                  </div>
                  <div className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg bg-[#06133A]/85 border border-sky-400/40 font-mono-num text-[10px] sm:text-xs font-extrabold text-amber-300 shrink-0">
                    Lv.{profile.level}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 sm:gap-2 compact-h:gap-1 text-center">
                  <div className="p-1.5 min-[420px]:p-2 compact-h:p-1 rounded-xl bg-[#06133A]/80 border-2 border-[#07153D] min-w-0">
                    <div className="flex items-center justify-center gap-0.5 sm:gap-1 text-emerald-300 font-mono-num text-xs min-[420px]:text-sm sm:text-base compact-h:text-xs font-extrabold">
                      <Trophy className="w-3 h-3 sm:w-4 sm:h-4 compact-h:w-3 compact-h:h-3 shrink-0" />
                      <span>{profile.wins}</span>
                    </div>
                    <p className="text-[9px] min-[420px]:text-[10px] sm:text-[11px] compact-h:text-[9px] font-bold text-sky-100 truncate">
                      Vittorie
                    </p>
                  </div>

                  <div className="p-1.5 min-[420px]:p-2 compact-h:p-1 rounded-xl bg-[#06133A]/80 border-2 border-[#07153D] min-w-0">
                    <div className="flex items-center justify-center gap-0.5 sm:gap-1 text-amber-300 font-mono-num text-xs min-[420px]:text-sm sm:text-base compact-h:text-xs font-extrabold">
                      <Coins className="w-3 h-3 sm:w-4 sm:h-4 compact-h:w-3 compact-h:h-3 shrink-0" />
                      <span>{profile.coins}</span>
                    </div>
                    <p className="text-[9px] min-[420px]:text-[10px] sm:text-[11px] compact-h:text-[9px] font-bold text-sky-100 truncate">
                      Monete
                    </p>
                  </div>

                  <div className="p-1.5 min-[420px]:p-2 compact-h:p-1 rounded-xl bg-[#06133A]/80 border-2 border-[#07153D] min-w-0">
                    <p className="font-mono-num text-xs min-[420px]:text-sm sm:text-base compact-h:text-xs font-extrabold text-white">
                      {profile.matchesPlayed}
                    </p>
                    <p className="text-[9px] min-[420px]:text-[10px] sm:text-[11px] compact-h:text-[9px] font-bold text-sky-100 truncate">
                      Partite
                    </p>
                  </div>
                </div>

                <div className="flex gap-1.5 sm:gap-2 min-w-0">
                  <input
                    type="text"
                    value={nameInput}
                    maxLength={18}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="flex-1 min-w-0 px-2.5 sm:px-3 py-1.5 sm:py-2 compact-h:py-1 rounded-xl bg-[#06133A]/85 border-2 border-[#07153D] text-xs sm:text-sm compact-h:text-xs font-bold text-white placeholder:text-sky-200/60"
                    placeholder="Nome giocatore"
                  />
                  <button
                    type="button"
                    onClick={saveName}
                    className="game-btn game-btn-yellow px-2.5 sm:px-4 py-1.5 sm:py-2 compact-h:py-1 rounded-xl font-display font-extrabold text-[11px] sm:text-xs uppercase text-stroke-sm shrink-0 whitespace-nowrap"
                  >
                    Salva
                  </button>
                </div>
              </div>
            </section>

            {/* Account Save / Sync Card */}
            <form onSubmit={submitAuth} className="game-panel rounded-2xl overflow-hidden flex flex-col shrink-0">
              <div className="game-panel-header py-1.5 sm:py-2 compact-h:py-1 px-2.5 sm:px-3 flex items-center justify-between gap-2">
                <h2 className="font-display text-xs min-[420px]:text-sm sm:text-base compact-h:text-xs font-extrabold text-stroke-sm">
                  Account (Opzionale)
                </h2>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAuthMode('register')}
                    className={`px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-extrabold whitespace-nowrap ${
                      authMode === 'register'
                        ? 'bg-sky-400 text-[#07153D]'
                        : 'bg-[#0B2268] text-sky-200'
                    }`}
                  >
                    Nuovo
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode('login')}
                    className={`px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-extrabold whitespace-nowrap ${
                      authMode === 'login'
                        ? 'bg-sky-400 text-[#07153D]'
                        : 'bg-[#0B2268] text-sky-200'
                    }`}
                  >
                    Accedi
                  </button>
                </div>
              </div>

              <div className="p-2 min-[420px]:p-3 sm:p-4 compact-h:p-2 flex flex-col gap-2 compact-h:gap-1.5">
                <p className="text-[10px] sm:text-[11px] font-bold text-sky-200/85 compact-h:hidden">
                  Non serve registrarsi per giocare: progressi, auto e monete vengono salvati automaticamente sul dispositivo.
                </p>
                <div className="grid grid-cols-1 min-[560px]:grid-cols-2 gap-1.5 sm:gap-2 compact-h:gap-1.5">
                  <input
                    type="text"
                    value={authUser}
                    onChange={(e) => setAuthUser(e.target.value)}
                    placeholder="Username"
                    className="w-full min-w-0 px-2.5 sm:px-3 py-1.5 sm:py-2 compact-h:py-1 rounded-xl bg-[#06133A]/85 border-2 border-[#07153D] text-xs sm:text-sm compact-h:text-xs font-bold text-white placeholder:text-sky-200/60"
                    required
                  />
                  <input
                    type="password"
                    value={authPass}
                    onChange={(e) => setAuthPass(e.target.value)}
                    placeholder="Password (min. 4 caratteri)"
                    className="w-full min-w-0 px-2.5 sm:px-3 py-1.5 sm:py-2 compact-h:py-1 rounded-xl bg-[#06133A]/85 border-2 border-[#07153D] text-xs sm:text-sm compact-h:text-xs font-bold text-white placeholder:text-sky-200/60"
                    required
                  />
                </div>

                {msg && <p className="text-[11px] sm:text-xs font-extrabold text-emerald-300">{msg}</p>}

                <button
                  type="submit"
                  className="game-btn game-btn-yellow w-full py-1.5 sm:py-2.5 compact-h:py-1.5 rounded-xl font-display font-extrabold text-xs sm:text-sm compact-h:text-xs uppercase text-stroke-sm"
                >
                  {authMode === 'register' ? 'Registra Account' : 'Accedi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};

export const SettingsScreen: React.FC<{
  quality: GraphicsQuality;
  controlScale: number;
  driveControl: DriveControlStyle;
  carCamScale: number;
  onQualityChange: (q: GraphicsQuality) => void;
  onControlScaleChange: (s: number) => void;
  onDriveControlChange: (d: DriveControlStyle) => void;
  onCarCamScaleChange: (s: number) => void;
  onOpenControlEditor: () => void;
  onBack: () => void;
}> = ({
  quality,
  controlScale,
  driveControl,
  carCamScale,
  onQualityChange,
  onControlScaleChange,
  onDriveControlChange,
  onCarCamScaleChange,
  onOpenControlEditor,
  onBack,
}) => {
  const [musicVol, setMusicVol] = useState(soundEngine.musicVolume);
  const [sfxVol, setSfxVol] = useState(soundEngine.sfxVolume);
  const [serverUrl, setServerUrl] = useState(() => getConfiguredServerUrl());
  const [serverSavedMsg, setServerSavedMsg] = useState('');
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { Capacitor?: unknown }).Capacitor !== 'undefined';

  return (
    <div className="h-full w-full flex flex-col game-backdrop text-white overflow-hidden">
      <header className="shrink-0 game-topbar px-safe px-3 sm:px-5 pt-safe compact-h:pt-1 pb-2 compact-h:pb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="game-btn game-btn-red w-10 h-9 sm:w-12 sm:h-10 compact-h:w-9 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
          aria-label="Indietro"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 compact-h:w-4 compact-h:h-4 stroke-[3]" />
        </button>

        <h1 className="font-display text-lg sm:text-2xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md">
          Impostazioni
        </h1>

        <div className="w-10 sm:w-12" />
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-safe px-3 sm:px-6 py-3 sm:py-4 compact-h:py-2 pb-safe">
        <div className="w-full max-w-[640px] mx-auto flex flex-col gap-3.5 sm:gap-4 compact-h:gap-2.5">
          {/* Block 1: Audio */}
          <section className="game-panel rounded-2xl overflow-hidden flex flex-col">
            <div className="game-panel-header py-2 compact-h:py-1.5 px-4 flex items-center justify-center gap-2">
              <Volume2 className="w-4 h-4 text-sky-300 shrink-0" />
              <h2 className="font-display text-base compact-h:text-sm font-extrabold uppercase tracking-wide text-stroke-sm">
                Audio
              </h2>
            </div>

            <div className="p-3.5 sm:p-4 compact-h:p-3 space-y-3.5 compact-h:space-y-2.5">
              <div>
                <div className="flex justify-between items-center text-xs font-extrabold mb-1.5 compact-h:mb-1">
                  <span>Volume Musica</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = musicVol > 0 ? 0 : 0.45;
                        setMusicVol(next);
                        soundEngine.setMusicVolume(next);
                      }}
                      className="px-2 py-0.5 rounded bg-[#06133A] border border-sky-400/50 text-[10px] text-sky-200"
                    >
                      {musicVol > 0 ? 'Attiva' : 'Muto'}
                    </button>
                    <span className="font-mono-num text-amber-300 w-9 text-right">
                      {Math.round(musicVol * 100)}%
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={musicVol}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setMusicVol(v);
                    soundEngine.setMusicVolume(v);
                  }}
                  className="w-full accent-sky-400"
                />
              </div>

              <div>
                <div className="flex justify-between items-center text-xs font-extrabold mb-1.5 compact-h:mb-1">
                  <span>Volume Effetti</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = sfxVol > 0 ? 0 : 0.7;
                        setSfxVol(next);
                        soundEngine.setSfxVolume(next);
                      }}
                      className="px-2 py-0.5 rounded bg-[#06133A] border border-sky-400/50 text-[10px] text-sky-200"
                    >
                      {sfxVol > 0 ? 'Attivi' : 'Muto'}
                    </button>
                    <span className="font-mono-num text-yellow-200 w-9 text-right">
                      {Math.round(sfxVol * 100)}%
                    </span>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={sfxVol}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setSfxVol(v);
                    soundEngine.setSfxVolume(v);
                  }}
                  className="w-full accent-amber-300"
                />
              </div>
            </div>
          </section>

          {/* Block 2: Grafica */}
          <section className="game-panel rounded-2xl overflow-hidden flex flex-col">
            <div className="game-panel-header py-2 compact-h:py-1.5 px-4 flex items-center justify-center gap-2">
              <Monitor className="w-4 h-4 text-sky-300 shrink-0" />
              <h2 className="font-display text-base compact-h:text-sm font-extrabold uppercase tracking-wide text-stroke-sm">
                Grafica
              </h2>
            </div>

            <div className="p-3.5 sm:p-4 compact-h:p-3 space-y-4 compact-h:space-y-2.5">
              <div>
                <p className="text-xs font-extrabold text-sky-100 mb-1.5 compact-h:mb-1">Qualità 3D</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['low', 'Bassa'],
                      ['medium', 'Media'],
                      ['high', 'Alta'],
                    ] as [GraphicsQuality, string][]
                  ).map(([q, lbl]) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onQualityChange(q)}
                      className={`game-btn py-2 compact-h:py-1.5 rounded-lg font-display text-xs compact-h:text-[11px] font-extrabold text-stroke-sm ${
                        quality === q ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-extrabold mb-1.5 compact-h:mb-1">
                  <span className="text-sky-100 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-sky-300" />
                    Visuale Macchina (Gameplay)
                  </span>
                  <span className="font-mono-num text-amber-300">
                    {Math.round(carCamScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.4}
                  step={0.01}
                  value={carCamScale}
                  onChange={(e) => onCarCamScaleChange(Number(e.target.value))}
                  className="w-full accent-sky-400"
                />
                <div className="grid grid-cols-3 gap-1.5 mt-2 compact-h:mt-1">
                  {(
                    [
                      [0.8, 'Vicina'],
                      [1.0, 'Normale'],
                      [1.28, 'Ampia'],
                    ] as [number, string][]
                  ).map(([val, lbl]) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => onCarCamScaleChange(val)}
                      className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-[11px] compact-h:text-[10px] font-extrabold text-stroke-sm ${
                        Math.abs(carCamScale - val) <= 0.04
                          ? 'game-btn-yellow'
                          : 'bg-[#06133A]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Block 3: Comandi */}
          <section className="game-panel rounded-2xl overflow-hidden flex flex-col">
            <div className="game-panel-header py-2 compact-h:py-1.5 px-4 flex items-center justify-center gap-2">
              <Gamepad2 className="w-4 h-4 text-amber-300 shrink-0" />
              <h2 className="font-display text-base compact-h:text-sm font-extrabold uppercase tracking-wide text-stroke-sm">
                Comandi
              </h2>
            </div>

            <div className="p-3.5 sm:p-4 compact-h:p-3 space-y-4 compact-h:space-y-2.5">
              <div>
                <p className="text-xs font-extrabold text-sky-100 mb-1.5 compact-h:mb-1">
                  Stile di Guida
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['joystick', 'Levette (Joystick)'],
                      ['arrows', 'Frecce (Sx / Dx)'],
                    ] as [DriveControlStyle, string][]
                  ).map(([d, lbl]) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => onDriveControlChange(d)}
                      className={`game-btn py-2 compact-h:py-1.5 px-2 rounded-lg font-display text-[11px] font-extrabold text-stroke-sm ${
                        driveControl === d ? 'game-btn-yellow' : 'bg-[#06133A]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-extrabold mb-1.5 compact-h:mb-1">
                  <span className="text-sky-100">Grandezza Comandi</span>
                  <span className="font-mono-num text-amber-300">
                    {Math.round(controlScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.6}
                  step={0.05}
                  value={controlScale}
                  onChange={(e) => onControlScaleChange(Number(e.target.value))}
                  className="w-full accent-sky-400"
                />
                <div className="grid grid-cols-3 gap-1.5 mt-2 compact-h:mt-1">
                  {[
                    [1.0, 'Normali'],
                    [1.3, 'Grandi'],
                    [1.6, 'Massimo'],
                  ].map(([val, lbl]) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => onControlScaleChange(Number(val))}
                      className={`game-btn py-1.5 compact-h:py-1 rounded-lg font-display text-[11px] compact-h:text-[10px] font-extrabold text-stroke-sm ${
                        Math.abs(controlScale - Number(val)) < 0.06
                          ? 'game-btn-yellow'
                          : 'bg-[#06133A]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenControlEditor}
                className="game-btn game-btn-blue w-full py-2.5 compact-h:py-2 rounded-xl font-display text-xs sm:text-sm compact-h:text-xs font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-2"
              >
                <Move className="w-4 h-4 stroke-[2.6]" />
                <span>Sposta Comandi</span>
              </button>
            </div>
          </section>

          {(isCapacitorNative || Boolean(serverUrl)) && (
            <section className="game-panel rounded-2xl overflow-hidden flex flex-col">
              <div className="game-panel-header py-2 compact-h:py-1.5 px-4 flex items-center justify-center gap-2">
                <Globe className="w-4 h-4 text-emerald-300 shrink-0" />
                <h2 className="font-display text-base compact-h:text-sm font-extrabold uppercase tracking-wide text-stroke-sm">
                  Server Online (APK)
                </h2>
              </div>

              <div className="p-3.5 sm:p-4 compact-h:p-3 space-y-2.5">
                <p className="text-[11px] font-bold text-sky-100/85">
                  Inserisci l&apos;URL HTTPS del server ZOOX (es. Cloud Run, Render o Railway) per giocare online dall&apos;APK.
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={serverUrl}
                    onChange={(e) => {
                      setServerUrl(e.target.value);
                      setServerSavedMsg('');
                    }}
                    placeholder={DEFAULT_APK_SERVER_URL}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#06133A]/85 border-2 border-[#07153D] text-xs font-mono-num text-white placeholder:text-sky-200/50"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = serverUrl.trim();
                      if (clean && !/^https?:\/\//i.test(clean)) {
                        setServerSavedMsg('Usa un URL valido (https://...)');
                        return;
                      }
                      setConfiguredServerUrl(clean);
                      setServerSavedMsg('Salvato! Riavvia l’app per riconnetterti.');
                    }}
                    className="game-btn game-btn-yellow px-3.5 py-2 rounded-xl font-display text-xs font-extrabold uppercase text-stroke-sm shrink-0"
                  >
                    Salva
                  </button>
                </div>
                {serverSavedMsg && (
                  <p className="text-[11px] font-extrabold text-emerald-300">{serverSavedMsg}</p>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
