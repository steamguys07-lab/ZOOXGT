import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Biohazard,
  Car,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FastForward,
  Flag,
  Flame,
  Flashlight,
  Gauge,
  LogOut,
  Move,
  Radar,
  RotateCcw,
  Settings,
  Shield,
  Skull,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import { GameEngine } from '../game/GameEngine.ts';
import { soundEngine } from '../game/audio.ts';
import { setTrackPreviewPaused } from '../game/trackPreviewCapture.ts';
import { getActiveServerInfo } from '../services/api.ts';
import { INTRO_CAR_STEP_SEC, INTRO_TRACK_PHASE_SEC } from '../shared/carChaosSim.ts';
import { resolveWorldDef } from '../shared/levels.ts';
import {
  BotDifficulty,
  CAR_POWERUP_META,
  CarChaosKnockoutIntervalSec,
  CarChaosRaceFormat,
  CarConfig,
  CharacterSkin,
  ControlLayout,
  DriveControlStyle,
  GameMode,
  getCarModelDef,
  getIslandBiomeAtZ,
  GraphicsQuality,
  MatchSnapshot,
  PlayerInput,
  TEAM_META,
  WorldId,
} from '../shared/types.ts';
import { CarChaosMinimap } from './CarChaosMinimap.tsx';
import { HideSeekMinimap } from './HideSeekMinimap.tsx';
import { InfectionMinimap } from './InfectionMinimap.tsx';
import { MobileControls } from './MobileControls.tsx';
import { PodiumCeremony3D } from './PodiumCeremony3D.tsx';
import { RaceLoadingScreen } from './RaceLoadingScreen.tsx';

interface GameViewProps {
  mode: GameMode;
  worldId: WorldId;
  botCount?: number;
  botDifficulty?: BotDifficulty;
  raceFormat?: CarChaosRaceFormat;
  knockoutIntervalSec?: CarChaosKnockoutIntervalSec;
  localPlayerId: string;
  username: string;
  skin: CharacterSkin;
  carConfig?: CarConfig;
  quality: GraphicsQuality;
  controlScale: number;
  controlLayout: ControlLayout;
  driveControl: DriveControlStyle;
  carCamScale: number;
  initialSnapshot?: MatchSnapshot | null;
  subscribeSnapshot?: (cb: (snap: MatchSnapshot) => void) => () => void;
  onMatchSceneReady?: () => void;
  onSkipIntro?: () => void;
  isHost?: boolean;
  rewards?: { won: boolean; xpEarned: number; coinsEarned: number } | null;
  onQualityChange: (q: GraphicsQuality) => void;
  onControlScaleChange: (s: number) => void;
  onDriveControlChange: (d: DriveControlStyle) => void;
  onCarCamScaleChange: (s: number) => void;
  onOpenControlEditor: () => void;
  onSendInput?: (inp: PlayerInput) => void;
  getNetworkRttMs?: () => number;
  onTrainingFinish?: (worldId: WorldId, mode: GameMode, finishTimeMs: number, won: boolean) => void;
  onReturnLobby?: () => void;
  onExitToMenu: () => void;
}

function formatCarZoomLabel(scale: number): string {
  if (Math.abs(scale - 0.8) <= 0.04) return 'Vicina';
  if (Math.abs(scale - 1.0) <= 0.04) return 'Normale';
  if (Math.abs(scale - 1.28) <= 0.04) return 'Ampia';
  return `${Math.round(scale * 100)}%`;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const GameView: React.FC<GameViewProps> = ({
  mode,
  worldId,
  botCount = 8,
  botDifficulty = 'medium',
  raceFormat = 'standard',
  knockoutIntervalSec = 20,
  localPlayerId,
  username,
  skin,
  carConfig,
  quality,
  controlScale,
  controlLayout,
  driveControl,
  carCamScale,
  initialSnapshot,
  subscribeSnapshot,
  onMatchSceneReady,
  onSkipIntro,
  isHost,
  rewards,
  onQualityChange,
  onControlScaleChange,
  onDriveControlChange,
  onCarCamScaleChange,
  onOpenControlEditor,
  onSendInput,
  getNetworkRttMs,
  onTrainingFinish,
  onReturnLobby,
  onExitToMenu,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const carCamScaleRef = useRef(carCamScale);
  carCamScaleRef.current = carCamScale;
  const [sceneReady, setSceneReady] = useState(false);
  const [loadProgress, setLoadProgress] = useState(8);
  const [hudSnap, setHudSnap] = useState<MatchSnapshot | null>(initialSnapshot || null);
  const [activeId, setActiveId] = useState(localPlayerId);
  const [showSettings, setShowSettings] = useState(false);
  const [carCamOrbited, setCarCamOrbited] = useState(false);
  const [carFinishPhase, setCarFinishPhase] = useState<'none' | 'arrival' | 'spectate'>('none');
  const [spectatedCarName, setSpectatedCarName] = useState('');
  const [localSkipVoted, setLocalSkipVoted] = useState(false);
  const [musicVol, setMusicVol] = useState(soundEngine.musicVolume);
  const [sfxVol, setSfxVol] = useState(soundEngine.sfxVolume);
  const [pingMs, setPingMs] = useState<number | null>(() =>
    getNetworkRttMs ? Math.max(1, Math.round(getNetworkRttMs())) : null,
  );
  const lastCamOrbitedRef = useRef(false);
  const lastFinishPhaseRef = useRef<'none' | 'arrival' | 'spectate'>('none');
  const lastSpecNameRef = useRef('');
  const latestBufferedSnapRef = useRef<MatchSnapshot | null>(initialSnapshot || null);

  const isLocalMode =
    mode === 'training' ||
    mode === 'timetrial' ||
    mode === 'solo_race' ||
    mode === 'solo_no_bots' ||
    (mode === 'infection' && !initialSnapshot) ||
    (mode === 'hideseek' && !initialSnapshot) ||
    (mode === 'carchaos' && !initialSnapshot);
  const isSoloTraining = mode === 'training';

  // Pause background track preview snapshot generation while match/loading screen is mounted
  useEffect(() => {
    setTrackPreviewPaused(true);
    return () => {
      setTrackPreviewPaused(false);
    };
  }, []);

  // Reset loading state when starting a new match
  useEffect(() => {
    setSceneReady(false);
    setLoadProgress(8);
    setLocalSkipVoted(false);
  }, [
    worldId,
    mode,
    botCount,
    botDifficulty,
    raceFormat,
    knockoutIntervalSec,
    localPlayerId,
    isLocalMode,
  ]);

  // Keep latest multiplayer snapshot fresh while scene initializes
  useEffect(() => {
    latestBufferedSnapRef.current = initialSnapshot || null;
    if (isLocalMode || !subscribeSnapshot) return;
    return subscribeSnapshot((snap) => {
      latestBufferedSnapRef.current = snap;
    });
  }, [isLocalMode, subscribeSnapshot, initialSnapshot]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    setSceneReady(false);

    const engine = new GameEngine(container, quality, {
      onLoadProgress: (pct) => {
        setLoadProgress(pct);
      },
      onSceneReady: () => {
        setLoadProgress(100);
        setSceneReady(true);
        if (!isLocalMode) {
          onMatchSceneReady?.();
        }
      },
      onHudUpdate: (snap, activePlayer) => {
        setHudSnap(snap);
        setActiveId((prev) => (prev === activePlayer ? prev : activePlayer));
        const orb = engine.isCarCameraOrbited();
        if (orb !== lastCamOrbitedRef.current) {
          lastCamOrbitedRef.current = orb;
          setCarCamOrbited(orb);
        }
        const fPhase = engine.getCarFinishCamPhase();
        if (fPhase !== lastFinishPhaseRef.current) {
          lastFinishPhaseRef.current = fPhase;
          setCarFinishPhase(fPhase);
        }
        const sp = engine.getCarSpectateTarget(snap);
        const spName = sp ? sp.username : '';
        if (spName !== lastSpecNameRef.current) {
          lastSpecNameRef.current = spName;
          setSpectatedCarName(spName);
        }
      },
      onLocalFinish: (snap) => {
        if (onTrainingFinish) {
          const localPl = snap.players.find((p) => p.playerId === localPlayerId) || snap.players[0];
          let won = true;
          if (snap.carChaos) {
            won = (localPl?.carRank ?? 9) === 1;
          } else if (snap.hideSeek) {
            won =
              (snap.hideSeek.winnerFaction === 'seeker' && localPl?.hsRole === 'seeker') ||
              (snap.hideSeek.winnerFaction === 'hiders' && localPl?.hsRole === 'hider');
          } else if (snap.infection) {
            won =
              (snap.infection.winnerFaction === 'survivors' && localPl?.role === 'survivor') ||
              (snap.infection.winnerFaction === 'infected' && localPl?.role === 'infected');
          } else if (localPl) {
            won = snap.winnerTeamId === localPl.teamId;
          }
          onTrainingFinish(snap.worldId, snap.mode, snap.elapsedMs, won);
        }
      },
    });
    engineRef.current = engine;
    engine.setCarCameraScale(carCamScaleRef.current);

    let unsubscribe: (() => void) | undefined;
    if (isLocalMode) {
      engine.startLocalTraining(
        worldId,
        mode,
        localPlayerId,
        username,
        skin,
        carConfig,
        botCount,
        botDifficulty,
        raceFormat,
        knockoutIntervalSec,
      );
    } else if (initialSnapshot && onSendInput) {
      if (subscribeSnapshot) {
        unsubscribe = subscribeSnapshot((snap) => {
          if (getNetworkRttMs) {
            engine.setNetworkRttMs(getNetworkRttMs());
          }
          engine.pushServerSnapshot(snap);
        });
      }
      if (getNetworkRttMs) {
        engine.setNetworkRttMs(getNetworkRttMs());
      }
      engine.startMultiplayerMatch(
        latestBufferedSnapRef.current || initialSnapshot,
        localPlayerId,
        onSendInput,
      );
    }

    return () => {
      unsubscribe?.();
      engine.dispose();
      engineRef.current = null;
    };
  }, [
    worldId,
    mode,
    botCount,
    botDifficulty,
    raceFormat,
    knockoutIntervalSec,
    localPlayerId,
    isLocalMode,
    subscribeSnapshot,
    onMatchSceneReady,
    getNetworkRttMs,
  ]);

  useEffect(() => {
    engineRef.current?.applyQualitySettings(quality);
  }, [quality]);

  useEffect(() => {
    engineRef.current?.setCarCameraScale(carCamScale);
  }, [carCamScale]);

  useEffect(() => {
    if (isLocalMode || !getNetworkRttMs) {
      setPingMs(null);
      return;
    }
    const update = () => {
      const val = getNetworkRttMs();
      if (Number.isFinite(val) && val > 0) {
        setPingMs(Math.max(1, Math.round(val)));
        engineRef.current?.setNetworkRttMs(val);
      }
    };
    update();
    const id = window.setInterval(update, 2500);
    return () => window.clearInterval(id);
  }, [isLocalMode, getNetworkRttMs]);

  const restartTraining = () => {
    if (!engineRef.current) return;
    setSceneReady(false);
    engineRef.current.startLocalTraining(
      worldId,
      mode,
      localPlayerId,
      username,
      skin,
      carConfig,
      botCount,
      botDifficulty,
      raceFormat,
      knockoutIntervalSec,
    );
  };

  const handleCycleSpectator = (dir: 1 | -1) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.cycleSpectateTarget(dir);
    const sp = engine.getCarSpectateTarget(hudSnap);
    if (sp) {
      lastSpecNameRef.current = sp.username;
      setSpectatedCarName(sp.username);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSettings || carFinishPhase !== 'spectate') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleCycleSpectator(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleCycleSpectator(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSettings, carFinishPhase, hudSnap]);

  const worldDef = resolveWorldDef(worldId);
  const totalCheckpoints = worldDef.obstacles.filter((o) => o.kind === 'checkpoint').length;
  const localPlayer = hudSnap?.players.find((p) => p.playerId === activeId) || hudSnap?.players[0];
  const localTeam = hudSnap?.teams.find((t) => localPlayer && t.teamId === localPlayer.teamId);
  const currentBiome = getIslandBiomeAtZ(localPlayer?.pos.z ?? 8);
  const cc = hudSnap?.carChaos;
  const isCarChaos = Boolean(cc);
  const inf = !isCarChaos ? hudSnap?.infection : undefined;
  const isInfection = Boolean(inf);
  const hs = !isCarChaos ? hudSnap?.hideSeek : undefined;
  const isHideSeek = Boolean(hs);

  const rankedTeams = [...(hudSnap?.teams || [])].sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    const aPlayers = hudSnap?.players.filter((p) => p.teamId === a.teamId) || [];
    const bPlayers = hudSnap?.players.filter((p) => p.teamId === b.teamId) || [];
    const aAvgZ = aPlayers.reduce((s, p) => s + p.pos.z, 0) / Math.max(1, aPlayers.length);
    const bAvgZ = bPlayers.reduce((s, p) => s + p.pos.z, 0) / Math.max(1, bPlayers.length);
    return aAvgZ - bAvgZ;
  });

  const localRank = localTeam ? rankedTeams.findIndex((t) => t.teamId === localTeam.teamId) + 1 : 1;

  const isLocalInfected = localPlayer?.role === 'infected';
  const isLocalSeeker = localPlayer?.hsRole === 'seeker';
  const isLocalAlive = localPlayer?.alive !== false;
  const objPct = inf
    ? Math.round((inf.objectivesCompleted / Math.max(1, inf.objectivesRequired)) * 100)
    : 0;
  const hidePct =
    localPlayer?.hiddenSpotId && localPlayer?.hideMaxSec
      ? Math.max(
          0,
          Math.min(100, Math.round(((localPlayer.hideRemainingSec || 0) / localPlayer.hideMaxSec) * 100)),
        )
      : 0;

  const carHp = Math.max(0, Math.round(localPlayer?.carHp ?? 100));
  const carMaxHp = Math.max(1, Math.round(localPlayer?.carMaxHp ?? 100));
  const carHpPct = Math.max(0, Math.min(100, Math.round((carHp / carMaxHp) * 100)));
  const carKmh = Math.round(Math.abs(localPlayer?.carSpeed ?? 0) * 3.6);
  const rawGear = localPlayer?.carGear ?? 1;
  const carGearLabel = rawGear < 0 ? 'R' : `${Math.max(1, Math.min(6, rawGear))}ª`;
  const carRank = localPlayer?.carRank ?? 1;
  const carLap = localPlayer?.carLap ?? 1;
  const carHeldMeta = localPlayer?.carHeldItem ? CAR_POWERUP_META[localPlayer.carHeldItem] : null;
  const carHeldMeta2 = localPlayer?.carHeldItem2 ? CAR_POWERUP_META[localPlayer.carHeldItem2] : null;

  let incomingMissileDist: number | null = null;
  if (
    isCarChaos &&
    cc &&
    hudSnap?.status === 'playing' &&
    localPlayer &&
    (localPlayer.carDestroyedTimer ?? 0) <= 0
  ) {
    const fwdX = Math.sin(localPlayer.yaw);
    const fwdZ = Math.cos(localPlayer.yaw);
    for (const proj of cc.projectiles) {
      if (
        (proj.kind !== 'homing_missile' && proj.kind !== 'leader_missile') ||
        proj.ownerId === activeId ||
        (proj.targetId && proj.targetId !== activeId)
      ) {
        continue;
      }
      const toMissileX = proj.pos.x - localPlayer.pos.x;
      const toMissileZ = proj.pos.z - localPlayer.pos.z;
      const dist = Math.hypot(toMissileX, toMissileZ);
      if (dist > 115) continue;
      const invDist = 1 / Math.max(0.05, dist);
      const carDot = (toMissileX * fwdX + toMissileZ * fwdZ) * invDist;
      const mFwdX = Math.sin(proj.yaw);
      const mFwdZ = Math.cos(proj.yaw);
      const missileDot = (-toMissileX * mFwdX - toMissileZ * mFwdZ) * invDist;
      const isRearThreat =
        (proj.targetId === activeId && carDot < 0.25) ||
        (!proj.targetId && carDot < 0.1 && missileDot > 0.3);
      if (isRearThreat && (incomingMissileDist === null || dist < incomingMissileDist)) {
        incomingMissileDist = dist;
      }
    }
  }
  const missileWarnClass =
    incomingMissileDist === null
      ? ''
      : incomingMissileDist < 22
        ? 'missile-warn-crit'
        : incomingMissileDist < 46
          ? 'missile-warn-fast'
          : incomingMissileDist < 82
            ? 'missile-warn-med'
            : 'missile-warn-slow';

  const activeServer = !isLocalMode ? getActiveServerInfo() : null;
  const pingBadge =
    !isLocalMode && pingMs !== null ? (
      <div
        title={`Ping: ${pingMs} ms (${activeServer?.label ?? 'locale'})`}
        className={`rounded-lg border border-[#38BDF8]/40 bg-[#06133A]/75 px-1.5 py-0.5 font-mono-num text-[9.5px] sm:text-[10.5px] font-extrabold flex items-center gap-0.5 leading-none shrink-0 ${
          pingMs <= 120 ? 'text-emerald-300' : pingMs <= 240 ? 'text-amber-300' : 'text-rose-400'
        }`}
      >
        <Wifi className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
        <span>{pingMs}ms</span>
      </div>
    ) : null;

  const isIntro = hudSnap?.status === 'intro';
  const sortedIntroPlayers =
    isIntro && hudSnap
      ? [...hudSnap.players].sort((a, b) => a.slotIndex - b.slotIndex)
      : [];
  const introElapsedSec = (cc?.introElapsedMs ?? 0) / 1000;
  const introTrackPhase = INTRO_TRACK_PHASE_SEC;
  const introCarStep = INTRO_CAR_STEP_SEC;
  const introCarsEnd = introTrackPhase + Math.max(1, sortedIntroPlayers.length) * introCarStep;
  const activeIntroIdx =
    isIntro && introElapsedSec >= introTrackPhase && introElapsedSec < introCarsEnd
      ? Math.min(
          sortedIntroPlayers.length - 1,
          Math.floor((introElapsedSec - introTrackPhase) / introCarStep),
        )
      : -1;
  const activeIntroDriver = activeIntroIdx >= 0 ? sortedIntroPlayers[activeIntroIdx] : null;
  const activeIntroCarModel = activeIntroDriver
    ? getCarModelDef(activeIntroDriver.carConfig?.modelId)
    : null;

  const introSkipVotes = cc?.introSkipVotes ?? [];
  const fallbackHumanCount = hudSnap
    ? Math.max(1, hudSnap.players.filter((p) => !p.isBot && p.connected).length)
    : 1;
  const introSkipRequired = Math.max(1, cc?.introSkipRequired ?? fallbackHumanCount);
  const hasVotedSkipIntro = localSkipVoted || introSkipVotes.includes(localPlayerId);
  const introSkipCount =
    hasVotedSkipIntro && !introSkipVotes.includes(localPlayerId)
      ? Math.min(introSkipRequired, introSkipVotes.length + 1)
      : introSkipVotes.length;

  useEffect(() => {
    if (!isIntro && localSkipVoted) {
      setLocalSkipVoted(false);
    }
  }, [isIntro, localSkipVoted]);

  const isWaitingSync =
    !isLocalMode &&
    sceneReady &&
    Boolean(cc) &&
    isIntro &&
    (cc?.introElapsedMs ?? 0) <= 0;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0F172A] text-white">
      {/* Isolated WebGL mount container */}
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {/* Pre-intro Animated Equipped Car Loading Screen */}
      <RaceLoadingScreen
        visible={!sceneReady || isWaitingSync}
        carConfig={carConfig}
        skin={skin}
        quality={quality}
        externalProgress={sceneReady ? 100 : loadProgress}
        statusLabel={isWaitingSync ? 'Sincronizzazione piloti...' : 'Caricamento'}
        onCancel={onExitToMenu}
      />

      {/* TOP HUD */}
      {isIntro && isCarChaos && cc ? (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col justify-between">
          {/* Top Cinema Letterbox Bar */}
          <div className="w-full h-7 sm:h-11 bg-black/92 border-b border-white/10 flex items-center justify-between px-3 sm:px-6">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span className="font-display text-[11px] sm:text-xs font-extrabold uppercase tracking-widest text-amber-300">
                ZOOX GRAND PRIX · PRESENTAZIONE PILOTI
              </span>
            </div>
            <span className="font-mono-num text-[10px] sm:text-xs font-bold text-sky-200/80">
              {sortedIntroPlayers.length}{' '}
              {sortedIntroPlayers.length === 1 ? 'PILOTA' : 'PILOTI'} IN GRIGLIA
            </span>
          </div>

          {/* Bottom Cinema Letterbox Bar + Live Driver Lower-Third + Skip Intro (Solo vs Bot ONLY) */}
          <div className="relative w-full">
            <div className="px-3 sm:px-6 pb-2 sm:pb-3 flex items-end justify-between gap-3">
              {introElapsedSec < introTrackPhase ? (
                <div className="rounded-xl bg-[#06133A]/90 border-2 border-amber-400/80 px-3.5 py-2 shadow-lg">
                  <p className="font-display text-[10px] sm:text-xs font-extrabold uppercase tracking-widest text-amber-300">
                    {cc.trackId === 'candy'
                      ? 'Candy World'
                      : cc.trackId === 'ring'
                        ? 'Zoox Ring'
                        : 'Circuito Gran Premio'}
                  </p>
                  <p className="font-display text-sm sm:text-lg font-extrabold text-white text-stroke-sm">
                    Linea di Partenza
                  </p>
                </div>
              ) : activeIntroDriver && activeIntroCarModel ? (
                <div className="rounded-xl bg-[#06133A]/92 border-2 border-[#38BDF8]/80 px-3.5 py-2 shadow-lg flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-8 rounded-full border border-white/60 shrink-0"
                    style={{ backgroundColor: activeIntroDriver.carConfig?.bodyColor || '#F97316' }}
                  />
                  <div>
                    <p className="font-mono-num text-[10px] sm:text-xs font-extrabold uppercase tracking-wider text-sky-300">
                      GRIGLIA #{activeIntroIdx + 1}/{sortedIntroPlayers.length}
                      {activeIntroDriver.playerId === activeId ? ' · IL TUO BOLIDE' : ''}
                    </p>
                    <p className="font-display text-sm sm:text-lg font-extrabold text-white text-stroke-sm leading-tight">
                      {activeIntroDriver.username}{' '}
                      <span className="text-amber-300 text-xs sm:text-sm font-bold">
                        · {activeIntroCarModel.name}
                      </span>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#06133A]/92 border-2 border-emerald-400/80 px-3.5 py-2 shadow-lg">
                  <p className="font-display text-[10px] sm:text-xs font-extrabold uppercase tracking-widest text-emerald-300">
                    Tutti Schierati al Traguardo
                  </p>
                  <p className="font-display text-sm sm:text-lg font-extrabold text-white text-stroke-sm">
                    Pronti al Via!
                  </p>
                </div>
              )}

              {(isLocalMode || Boolean(onSkipIntro)) && (
                <button
                  type="button"
                  disabled={!isLocalMode && hasVotedSkipIntro}
                  onClick={() => {
                    if (isLocalMode) {
                      engineRef.current?.skipCarChaosIntro();
                    } else if (!hasVotedSkipIntro && onSkipIntro) {
                      setLocalSkipVoted(true);
                      onSkipIntro();
                    }
                  }}
                  className={`pointer-events-auto game-btn px-3.5 sm:px-4 py-2 rounded-xl font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide text-stroke-sm flex items-center gap-1.5 shrink-0 ${
                    !isLocalMode && hasVotedSkipIntro
                      ? 'game-btn-green cursor-default'
                      : 'game-btn-yellow'
                  }`}
                >
                  <FastForward className="w-4 h-4 stroke-[2.8]" />
                  {isLocalMode || introSkipRequired <= 1 ? (
                    <span>Salta Intro</span>
                  ) : hasVotedSkipIntro ? (
                    <span>
                      In attesa ({introSkipCount}/{introSkipRequired})
                    </span>
                  ) : (
                    <span>
                      Salta Intro ({introSkipCount}/{introSkipRequired})
                    </span>
                  )}
                </button>
              )}
            </div>
            <div className="w-full h-7 sm:h-11 bg-black/92 border-t border-white/10" />
          </div>
        </div>
      ) : isCarChaos && cc ? (
        <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 pt-safe px-2 sm:px-3.5 flex items-start justify-between gap-1.5">
          {/* Top-Left: Compact Position, Lap, Timer & Slim Translucent Integrità/Speed Strip */}
          <div className="flex flex-col gap-1 max-w-[54vw]">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1">
              {/* Rank Pill */}
              <div className="rounded-lg border-[1.5px] border-[#06133A] px-1.5 sm:px-2 py-0.5 bg-amber-400 text-[#06133A] shadow-[0_2px_0_#06133A] flex items-center gap-1 font-display text-[10px] sm:text-xs font-extrabold uppercase">
                <Trophy className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                <span className="font-mono-num">
                  {carRank}°/{Math.max(1, cc.standings.length)}
                </span>
              </div>

              {/* Lap Pill */}
              <div className="rounded-lg border border-[#38BDF8]/45 bg-[#06133A]/75 px-1.5 sm:px-2 py-0.5 font-display text-[10px] sm:text-xs font-extrabold text-sky-200 flex items-center gap-1">
                <Flag className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-amber-300 shrink-0" />
                <span className="font-mono-num">
                  <span className="hidden md:inline">Giro </span>
                  {cc.raceFormat === 'knockout' ? carLap : `${carLap}/${cc.totalLaps}`}
                </span>
              </div>

              {/* Knockout Countdown Pill */}
              {cc.raceFormat === 'knockout' && (
                <div
                  className={`rounded-lg border px-1.5 sm:px-2 py-0.5 font-mono-num text-[10px] sm:text-xs font-extrabold flex items-center gap-1 ${
                    (cc.knockoutTimerMs ?? 99999) <= 5000
                      ? 'bg-rose-700/90 border-rose-300 text-white animate-pulse'
                      : 'bg-[#06133A]/85 border-rose-400/65 text-rose-200'
                  }`}
                >
                  <Skull className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-rose-300 shrink-0" />
                  <span>
                    KO {Math.max(0, Math.ceil((cc.knockoutTimerMs ?? 0) / 1000))}s
                  </span>
                </div>
              )}

              {/* Elapsed Race Time */}
              <div className="rounded-full border border-[#38BDF8]/40 bg-[#06133A]/75 px-1.5 sm:px-2 py-0.5 font-mono-num text-[10px] sm:text-xs font-extrabold text-amber-300">
                {formatMs(hudSnap?.elapsedMs || 0)}
              </div>

              {pingBadge}
            </div>

            {/* Slim Translucent Integrity + Speedometer Strip */}
            <div className="rounded-lg bg-[#06133A]/72 border border-[#38BDF8]/40 px-2 py-1 w-[138px] min-[420px]:w-[154px] compact-h:w-[146px] md:w-[186px] space-y-0.5">
              <div className="flex items-center justify-between gap-1.5 text-[9.5px] sm:text-[10px] font-extrabold leading-none">
                <span className="text-sky-100 flex items-center gap-1">
                  <Car className="w-3 h-3 text-amber-300 shrink-0" />
                  <span className="font-mono-num text-white">{carHp}</span>
                  <span className="hidden md:inline text-sky-200/70 font-mono-num">/{carMaxHp}</span>
                </span>
                <span className="text-sky-200 flex items-center gap-1 font-mono-num">
                  <Gauge className="w-2.5 h-2.5 text-sky-300 shrink-0" />
                  <span>{carKmh} km/h</span>
                  <span className="px-1 py-0.2 rounded bg-sky-400/20 border border-sky-300/40 text-amber-300 text-[8.5px] leading-none font-extrabold">
                    {carGearLabel}
                  </span>
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-black/55 border border-black/70 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    carHpPct > 55 ? 'bg-emerald-400' : carHpPct > 25 ? 'bg-amber-400' : 'bg-rose-500 animate-pulse'
                  }`}
                  style={{ width: `${Math.max(3, carHpPct)}%` }}
                />
              </div>

              {((localPlayer?.carTurboTimer ?? 0) > 0 ||
                (localPlayer?.carShieldTimer ?? 0) > 0 ||
                (localPlayer?.carSlowTimer ?? 0) > 0 ||
                (localPlayer?.carOilSpinTimer ?? 0) > 0 ||
                (localPlayer?.carRepairTimer ?? 0) > 0) && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {(localPlayer?.carTurboTimer ?? 0) > 0 && (
                    <span className="px-1 py-0.2 rounded bg-sky-500/85 text-white text-[8px] font-extrabold flex items-center gap-0.5">
                      <Flame className="w-2 h-2" />
                      TURBO
                    </span>
                  )}
                  {(localPlayer?.carShieldTimer ?? 0) > 0 && (
                    <span className="px-1 py-0.2 rounded bg-cyan-600/85 text-white text-[8px] font-extrabold flex items-center gap-0.5">
                      <Shield className="w-2 h-2" />
                      SCUDO
                    </span>
                  )}
                  {(localPlayer?.carSlowTimer ?? 0) > 0 && (
                    <span className="px-1 py-0.2 rounded bg-purple-600/85 text-white text-[8px] font-extrabold">
                      LENTO
                    </span>
                  )}
                  {(localPlayer?.carOilSpinTimer ?? 0) > 0 && (
                    <span className="px-1 py-0.2 rounded bg-cyan-800/95 text-cyan-100 text-[8px] font-extrabold">
                      SLIP!
                    </span>
                  )}
                  {(localPlayer?.carRepairTimer ?? 0) > 0 && (
                    <span className="px-1 py-0.2 rounded bg-emerald-600/85 text-white text-[8px] font-extrabold flex items-center gap-0.5">
                      <Wrench className="w-2 h-2" />
                      +HP
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Held Powerup Pills (Dual Slots) */}
            {(carHeldMeta || carHeldMeta2) && (
              <div className="flex flex-wrap items-center gap-1">
                {carHeldMeta && (
                  <div
                    className="rounded-lg border-[1.5px] border-[#06133A] px-2 py-0.5 shadow-[0_2px_0_#06133A] w-fit flex items-center gap-1 text-[9.5px] sm:text-[10.5px] font-extrabold"
                    style={{ backgroundColor: carHeldMeta.color }}
                  >
                    <span className="text-white text-stroke-sm">{carHeldMeta.name}</span>
                  </div>
                )}
                {carHeldMeta2 && (
                  <div
                    className="rounded-lg border-[1.5px] border-[#06133A] px-2 py-0.5 shadow-[0_2px_0_#06133A] w-fit flex items-center gap-1 text-[9.5px] sm:text-[10.5px] font-extrabold"
                    style={{ backgroundColor: carHeldMeta2.color }}
                  >
                    <span className="text-white text-stroke-sm">{carHeldMeta2.name}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Top-Right: Centra + Visuale + Settings + Ultra-Compact Standings & Minimap */}
          <div className="flex flex-col items-end gap-1 shrink-0">
            <div className="pointer-events-auto flex items-center gap-1">
              {carCamOrbited && (
                <button
                  type="button"
                  onClick={() => {
                    engineRef.current?.resetCarCamera();
                    setCarCamOrbited(false);
                  }}
                  className="game-btn game-btn-cyan px-1.5 h-7 sm:h-8 rounded-lg font-display text-[10px] sm:text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1"
                  aria-label="Centra Visuale"
                >
                  <RotateCcw className="w-3 h-3 stroke-[2.6]" />
                  <span className="hidden min-[380px]:inline">Centra</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const res = engineRef.current?.cycleCarCameraZoom();
                  if (res) onCarCamScaleChange(res.scale);
                }}
                className="game-btn game-btn-blue px-2 h-7 sm:h-8 rounded-lg font-display text-[10px] sm:text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1"
                aria-label="Cambia visuale telecamera"
                title="Aumenta o cambia distanza visuale auto"
              >
                <Eye className="w-3 h-3 stroke-[2.6]" />
                <span>{formatCarZoomLabel(carCamScale)}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="game-btn game-btn-blue w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center"
                aria-label="Impostazioni"
              >
                <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5]" />
              </button>
            </div>

            <div className="flex flex-col-reverse min-[400px]:flex-row items-end min-[400px]:items-start justify-end gap-1 sm:gap-1.5">
              <div className="flex flex-col gap-0.5 rounded-lg bg-[#06133A]/72 border border-[#38BDF8]/40 px-1.5 py-1 w-[92px] sm:w-[108px] md:w-[132px]">
                <span className="font-display text-[7px] md:text-[8px] font-extrabold uppercase tracking-wider text-sky-300 leading-none mb-0.5">
                  Classifica
                </span>
                {cc.standings.slice(0, 4).map((st, idx) => {
                  const isMe = st.playerId === activeId;
                  const rowVisibility =
                    idx === 3
                      ? 'hidden md:flex compact-h:hidden'
                      : 'flex';
                  return (
                    <div
                      key={st.playerId}
                      className={`${rowVisibility} items-center justify-between gap-1 text-[8.5px] md:text-[9.5px] leading-tight font-extrabold ${
                        isMe ? 'text-amber-300' : 'text-white/95'
                      }`}
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="font-mono-num w-2.5 shrink-0">{st.rank}°</span>
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: st.bodyColor }}
                        />
                        <span className="truncate">{st.username}</span>
                      </div>
                      <span
                        className={`font-mono-num text-[7.5px] md:text-[8.5px] shrink-0 ${
                          st.eliminated ? 'text-rose-400' : 'text-sky-200'
                        }`}
                      >
                        {st.eliminated ? 'KO' : st.finished ? 'FIN' : `G${st.lap}`}
                      </span>
                    </div>
                  );
                })}
              </div>

              <CarChaosMinimap
                players={hudSnap?.players || []}
                localPlayerId={activeId}
              />
            </div>
          </div>
        </div>
      ) : isHideSeek && hs ? (
        <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 pt-safe px-2.5 sm:px-4 flex items-start justify-between gap-2">
          {/* Top-Left: Role + Phase/Match Clock + Remaining Hiders + Room + Hiding Bar */}
          <div className="flex flex-col gap-1.5 max-w-[60vw]">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
              {/* Role Pill */}
              <div
                className={`rounded-xl border-2 border-[#06133A] px-2.5 py-1 shadow-[0_3px_0_#06133A] flex items-center gap-1.5 font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm ${
                  !isLocalAlive
                    ? 'bg-slate-700 text-slate-200'
                    : isLocalSeeker
                      ? 'bg-rose-600 text-white'
                      : 'bg-emerald-600 text-white'
                }`}
              >
                {!isLocalAlive ? (
                  <Skull className="w-4 h-4 shrink-0" />
                ) : isLocalSeeker ? (
                  <Flashlight className="w-4 h-4 shrink-0" />
                ) : (
                  <EyeOff className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {!isLocalAlive ? 'Trovato' : isLocalSeeker ? 'Cercatore' : 'Nascosto'}
                </span>
              </div>

              {/* Phase or Match Countdown Clock */}
              <div
                className={`game-badge-dark rounded-full px-2.5 py-1 font-mono-num text-xs sm:text-sm font-extrabold ${
                  hs.phase === 'hiding'
                    ? 'text-sky-300'
                    : hs.timeRemainingMs <= 30_000
                      ? 'text-rose-400 animate-pulse'
                      : 'text-amber-300'
                }`}
              >
                {hs.phase === 'hiding'
                  ? `-${hs.hideCountdownSec}s`
                  : formatCountdownMs(hs.timeRemainingMs)}
              </div>

              {pingBadge}
            </div>

            {/* Remaining Hiders & Current Room */}
            <div className="game-badge-dark rounded-xl px-2.5 py-1 flex flex-wrap items-center gap-2 text-[10px] sm:text-xs font-extrabold w-fit">
              <span className="text-emerald-300 font-mono-num">
                Nascosti: {hs.aliveHiders}/{hs.totalHiders}
              </span>
              <span className="hidden min-[420px]:inline text-white/30">·</span>
              <span className="hidden min-[420px]:inline text-sky-200 truncate max-w-[160px]">
                {hs.currentRoomName}
              </span>
            </div>

            {/* Anti-Camp Hiding Spot Timer Bar */}
            {localPlayer?.hiddenSpotId && (
              <div className="game-badge-dark rounded-xl px-2.5 py-1.5 w-[184px] sm:w-[228px]">
                <div className="flex items-center justify-between text-[10px] font-extrabold mb-1">
                  <span className="text-sky-200">Nascosto (Torcia spenta)</span>
                  <span
                    className={`font-mono-num ${
                      (localPlayer.hideRemainingSec || 0) <= 5 ? 'text-rose-300 animate-pulse' : 'text-amber-300'
                    }`}
                  >
                    {Math.ceil(localPlayer.hideRemainingSec || 0)}s/{localPlayer.hideMaxSec || 22}s
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-black/50 border border-black/80 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      (localPlayer.hideRemainingSec || 0) <= 5 ? 'bg-rose-400' : 'bg-sky-400'
                    }`}
                    style={{ width: `${Math.max(4, hidePct)}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Top-Right: Settings + Hide & Seek Minimap */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="pointer-events-auto game-btn game-btn-blue w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center"
              aria-label="Impostazioni"
            >
              <Settings className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[2.5]" />
            </button>

            <HideSeekMinimap hideSeek={hs} localPlayer={localPlayer} />
          </div>
        </div>
      ) : isInfection && inf ? (
        <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 pt-safe px-2.5 sm:px-4 flex items-start justify-between gap-2">
          {/* Top-Left: Private Role + Timer + Alive Counts + Objectives Progress */}
          <div className="flex flex-col gap-1.5 max-w-[62vw]">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
              {/* Private Role Pill (Never leaks to others) */}
              <div
                className={`rounded-xl border-2 border-[#06133A] px-2.5 py-1 shadow-[0_3px_0_#06133A] flex items-center gap-1.5 font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm ${
                  !isLocalAlive
                    ? 'bg-slate-700 text-slate-200'
                    : isLocalInfected
                      ? 'bg-rose-600 text-white'
                      : 'bg-emerald-600 text-white'
                }`}
              >
                {!isLocalAlive ? (
                  <Skull className="w-4 h-4 shrink-0" />
                ) : isLocalInfected ? (
                  <Biohazard className="w-4 h-4 shrink-0" />
                ) : (
                  <Shield className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {!isLocalAlive ? 'Eliminato' : isLocalInfected ? 'Infetto' : 'Sopravvissuto'}
                </span>
              </div>

              {/* Match Countdown Timer */}
              <div
                className={`game-badge-dark rounded-full px-2.5 py-1 font-mono-num text-xs sm:text-sm font-extrabold ${
                  inf.timeRemainingMs <= 30_000 ? 'text-rose-400 animate-pulse' : 'text-amber-300'
                }`}
              >
                {formatCountdownMs(inf.timeRemainingMs)}
              </div>

              {pingBadge}
            </div>

            {/* Alive Counts & Current Room */}
            <div className="game-badge-dark rounded-xl px-2.5 py-1 flex flex-wrap items-center gap-2 text-[10px] sm:text-xs font-extrabold w-fit">
              <span className="text-emerald-300 font-mono-num">
                Sopravv: {inf.aliveSurvivors}
              </span>
              <span className="text-white/30">·</span>
              <span className="text-rose-400 font-mono-num">
                Infetti: {inf.aliveInfected}
              </span>
              <span className="hidden min-[420px]:inline text-white/30">·</span>
              <span className="hidden min-[420px]:inline text-sky-200 truncate max-w-[150px]">
                {inf.currentRoomName}
              </span>
            </div>

            {/* Shared Objectives Bar */}
            <div className="game-badge-dark rounded-xl px-2.5 py-1.5 w-[176px] sm:w-[220px]">
              <div className="flex items-center justify-between text-[10px] font-extrabold mb-1">
                <span className={inf.exitUnlocked ? 'text-emerald-300' : 'text-amber-200'}>
                  {inf.exitUnlocked ? 'USCITA SBLOCCATA!' : 'Obiettivi'}
                </span>
                <span className="font-mono-num text-white">
                  {inf.objectivesCompleted}/{inf.objectivesRequired}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-black/50 border border-black/80 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    inf.exitUnlocked ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  style={{ width: `${Math.max(5, objPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Top-Right: Settings + Minimap */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="pointer-events-auto game-btn game-btn-blue w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center"
              aria-label="Impostazioni"
            >
              <Settings className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[2.5]" />
            </button>

            <InfectionMinimap infection={inf} localPlayer={localPlayer} />
          </div>
        </div>
      ) : (
        <div className="pointer-events-none absolute top-0 left-0 right-0 z-30 pt-safe px-3 sm:px-5 flex items-start justify-between gap-2">
          <div className="pointer-events-auto game-badge-dark rounded-full px-3.5 py-1.5 flex items-center gap-2.5 max-w-[78vw]">
            <span className="font-mono-num text-xs sm:text-sm font-extrabold text-white shrink-0">
              {formatMs(hudSnap?.elapsedMs || 0)}
            </span>
            {pingBadge}
            <span className="w-0.5 h-3.5 bg-white/30 shrink-0" />
            <span className="font-display text-xs sm:text-sm font-extrabold text-amber-300 text-stroke-sm shrink-0">
              {isSoloTraining ? 'Allenamento' : `${localRank}°/${Math.max(1, rankedTeams.length)}`}
            </span>
            <span className="hidden min-[390px]:inline w-0.5 h-3.5 bg-white/30 shrink-0" />
            <span className="hidden min-[390px]:inline font-display text-[11px] sm:text-xs font-extrabold text-sky-200 truncate">
              {currentBiome.name}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="pointer-events-auto game-btn game-btn-blue w-10 h-10 rounded-xl flex items-center justify-center"
            aria-label="Impostazioni"
          >
            <Settings className="w-5 h-5 stroke-[2.5]" />
          </button>
        </div>
      )}

      {/* Car Chaos Dynamic Alerts (Finish Grace Countdown, Demolition, Personal Notice) */}
      {isCarChaos && cc && hudSnap?.status === 'playing' && (
        <div className="pointer-events-none absolute top-[62px] md:top-[96px] compact-h:top-[52px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 w-[90vw] max-w-[420px]">
          {cc.finishCountdownMs !== null && (
            <div className="px-4 py-1.5 rounded-2xl bg-[#07153D]/92 border-2 border-amber-400 shadow-lg text-center">
              <p className="font-display text-[11px] sm:text-xs font-extrabold uppercase text-amber-200 text-stroke-sm">
                Primo arrivato! Chiusura gara tra {Math.max(0, Math.ceil(cc.finishCountdownMs / 1000))}s
              </p>
            </div>
          )}

          {(localPlayer?.carDestroyedTimer ?? 0) > 0 && (
            <div className="px-4 py-2 rounded-2xl bg-rose-900/92 border-2 border-rose-400 shadow-lg text-center">
              <p className="font-display text-xs sm:text-sm font-extrabold uppercase text-white">
                AUTO DISTRUTTA! Ritorno in pista tra {Math.ceil(localPlayer?.carDestroyedTimer ?? 1)}s
              </p>
            </div>
          )}

          {cc.raceFormat === 'knockout' &&
            !localPlayer?.finished &&
            !localPlayer?.carEliminated &&
            (() => {
              const aliveCount = cc.standings.filter((s) => !s.eliminated).length;
              const koLeftSec = Math.max(0, Math.ceil((cc.knockoutTimerMs ?? 0) / 1000));
              if (aliveCount <= 1 || carRank < aliveCount || koLeftSec > 8) return null;
              return (
                <div className="px-4 py-1.5 rounded-2xl bg-rose-900/95 border-2 border-rose-300 shadow-lg text-center animate-pulse">
                  <p className="font-display text-xs sm:text-sm font-extrabold uppercase text-white">
                    SEI ULTIMO! ELIMINAZIONE TRA {koLeftSec}s!
                  </p>
                </div>
              );
            })()}

          {cc.personalNotice && !(localPlayer?.finished && cc.personalNotice.includes('Posto!')) && (
            <div
              className={`px-3.5 py-1.5 rounded-xl border-2 font-display text-[11px] sm:text-xs font-extrabold text-center shadow-lg ${
                /a segno|ha colpito|scivolato sulla tua|finito nella tua/i.test(cc.personalNotice)
                  ? 'bg-emerald-950/92 border-emerald-400 text-emerald-100'
                  : /parato il tuo|parato la tua|evitato il tuo|resistito al tuo/i.test(cc.personalNotice)
                    ? 'bg-amber-950/92 border-amber-400 text-amber-100'
                    : 'bg-[#07153D]/90 border-sky-400 text-sky-200'
              }`}
            >
              {cc.personalNotice}
            </div>
          )}
        </div>
      )}

      {/* Finished / Eliminated Spectator Non-Blocking Side Arrows & Slim Bottom Info */}
      {isCarChaos &&
        cc &&
        hudSnap?.status === 'playing' &&
        (localPlayer?.finished || localPlayer?.carEliminated) && (
        <>
          {carFinishPhase === 'spectate' &&
            hudSnap.players.some(
              (pl) => !pl.finished && !pl.carEliminated && pl.playerId !== activeId,
            ) && (
              <>
                <button
                  type="button"
                  onClick={() => handleCycleSpectator(-1)}
                  aria-label="Giocatore precedente"
                  className="pointer-events-auto fixed left-[max(0.75rem,env(safe-area-inset-left))] sm:left-12 md:left-20 lg:left-28 top-1/2 -translate-y-1/2 z-30 game-btn game-btn-blue w-11 h-14 sm:w-12 sm:h-16 rounded-2xl flex items-center justify-center shadow-xl"
                >
                  <ChevronLeft className="w-7 h-7 stroke-[3]" />
                </button>
                <button
                  type="button"
                  onClick={() => handleCycleSpectator(1)}
                  aria-label="Giocatore successivo"
                  className="pointer-events-auto fixed right-[max(0.75rem,env(safe-area-inset-right))] sm:right-12 md:right-20 lg:right-28 top-1/2 -translate-y-1/2 z-30 game-btn game-btn-blue w-11 h-14 sm:w-12 sm:h-16 rounded-2xl flex items-center justify-center shadow-xl"
                >
                  <ChevronRight className="w-7 h-7 stroke-[3]" />
                </button>
              </>
            )}

          <div className="pointer-events-none fixed bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[90vw]">
            <div
              className={`px-3.5 py-1.5 rounded-full border-2 shadow-lg flex items-center gap-2 whitespace-nowrap ${
                localPlayer.carEliminated && !localPlayer.finished
                  ? 'bg-rose-950/92 border-rose-400 text-white'
                  : (localPlayer.carRank ?? 9) === 1
                    ? 'bg-gradient-to-r from-amber-400/95 to-amber-500/95 border-yellow-200 text-[#06133A]'
                    : 'bg-[#07153D]/92 border-emerald-400 text-white'
              }`}
            >
              {localPlayer.carEliminated && !localPlayer.finished ? (
                <Skull className="w-4 h-4 shrink-0 text-rose-400" />
              ) : (
                <Trophy
                  className={`w-4 h-4 shrink-0 ${
                    (localPlayer.carRank ?? 9) === 1 ? 'text-[#06133A]' : 'text-amber-300'
                  }`}
                />
              )}
              <span className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide">
                {localPlayer.carEliminated && !localPlayer.finished
                  ? `Eliminato (${localPlayer.carRank}° Posto)`
                  : `${localPlayer.carRank}° Posto`}
              </span>
              <span className="opacity-50">·</span>
              <span
                className={`font-display text-[11px] sm:text-xs font-extrabold truncate max-w-[48vw] ${
                  localPlayer.carEliminated && !localPlayer.finished
                    ? 'text-rose-200'
                    : (localPlayer.carRank ?? 9) === 1
                      ? 'text-[#06133A]/85'
                      : 'text-sky-200'
                }`}
              >
                {carFinishPhase === 'arrival'
                  ? localPlayer.carEliminated && !localPlayer.finished
                    ? 'Fuori Gara'
                    : 'Parcheggio Automatico'
                  : spectatedCarName
                    ? `Spettatore: ${spectatedCarName}`
                    : 'Attesa Altri Piloti'}
              </span>
            </div>
          </div>
        </>
      )}

      {/* Incoming Rear Homing Missile Warning Dot (Bottom Center) */}
      {isCarChaos && incomingMissileDist !== null && (
        <div
          aria-live="polite"
          aria-label="Missile in arrivo da dietro"
          className="pointer-events-none fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1"
        >
          <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-red-500 border-[3px] border-white ${missileWarnClass}`} />
          <span className="px-2 py-0.5 rounded-full bg-red-950/90 border border-red-400/80 font-mono-num text-[10px] font-extrabold text-red-100 leading-none">
            {Math.max(1, Math.round(incomingMissileDist))}m
          </span>
        </div>
      )}

      {/* Hide & Seek Dynamic Banners: Hiding Phase Countdown, Personal Notice & Spectator */}
      {isHideSeek && hs && hudSnap?.status === 'playing' && (
        <div className="pointer-events-none absolute top-[96px] md:top-[120px] compact-h:top-[64px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 w-[92vw] max-w-[430px]">
          {hs.phase === 'hiding' && (
            <div className="px-4 py-2 rounded-2xl bg-[#07153D]/92 border-2 border-amber-400 shadow-lg text-center">
              <p className="font-display text-[11px] sm:text-xs font-extrabold uppercase text-amber-200 text-stroke-sm">
                {isLocalSeeker
                  ? 'Sei il Cercatore! Attendi nella capsula...'
                  : 'Nasconditi! Il cercatore esce tra'}
              </p>
              <p className="font-mono-num text-2xl sm:text-3xl font-extrabold text-white leading-tight mt-0.5">
                {hs.hideCountdownSec}s
              </p>
            </div>
          )}

          {hs.personalNotice && (
            <div className="px-3.5 py-1.5 rounded-xl bg-[#07153D]/90 border-2 border-sky-400 font-display text-[11px] sm:text-xs font-extrabold text-sky-200 text-center shadow-lg">
              {hs.personalNotice}
            </div>
          )}

          {!isLocalAlive && (
            <div className="pointer-events-auto px-4 py-2 rounded-2xl bg-slate-900/92 border-2 border-rose-500 flex items-center gap-3 shadow-lg">
              <div className="text-left">
                <p className="font-display text-xs font-extrabold uppercase text-rose-300">
                  SEI STATO TROVATO!
                </p>
                <p className="text-[10px] font-bold text-slate-300">
                  Modalità Spettatore
                </p>
              </div>
              <button
                type="button"
                onClick={() => engineRef.current?.cycleSpectateTarget()}
                className="game-btn game-btn-blue px-2.5 py-1.5 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center gap-1"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Cambia Visuale</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Infection Dynamic Alerts (Private Notice, Blackout, Radar) */}
      {isInfection && inf && hudSnap?.status === 'playing' && (
        <div className="pointer-events-none absolute top-[110px] md:top-[132px] compact-h:top-[68px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 w-[90vw] max-w-[400px]">
          {inf.personalNotice && (
            <div className="px-3.5 py-1.5 rounded-xl bg-[#07153D]/90 border-2 border-amber-400 font-display text-[11px] sm:text-xs font-extrabold text-amber-200 text-center shadow-lg">
              {inf.personalNotice}
            </div>
          )}

          {inf.blackoutActive && (
            <div className="px-3 py-1 rounded-full bg-rose-700/90 border-2 border-[#06133A] flex items-center gap-1.5 font-display text-[11px] font-extrabold text-white animate-pulse">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>BLACKOUT ({Math.ceil(inf.blackoutTimer)}s)</span>
            </div>
          )}

          {inf.radarActiveTimer > 0 && (
            <div className="px-3 py-1 rounded-full bg-indigo-700/90 border-2 border-[#06133A] flex items-center gap-1.5 font-display text-[11px] font-extrabold text-white">
              <Radar className="w-3.5 h-3.5" />
              <span>RADAR ATTIVO ({Math.ceil(inf.radarActiveTimer)}s)</span>
            </div>
          )}
        </div>
      )}

      {/* Countdown Overlay (Bare 3, 2, 1, VIA! numbers) */}
      {hudSnap?.status === 'countdown' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4">
          <p className="font-display text-7xl sm:text-8xl font-extrabold text-amber-300 leading-none text-stroke-lg drop-shadow-[0_6px_0_#07153D] animate-bounce">
            {hudSnap.countdownSec > 0 ? hudSnap.countdownSec : 'VIA!'}
          </p>
        </div>
      )}

      {/* Touch & Keyboard Controls */}
      {sceneReady &&
        hudSnap &&
        (hudSnap.status === 'countdown' || hudSnap.status === 'playing') &&
        !(isCarChaos && (localPlayer?.finished || localPlayer?.carEliminated)) && (
        <MobileControls
          engineRef={engineRef}
          controlScale={controlScale}
          controlLayout={controlLayout}
          driveControl={driveControl}
          hudSnap={hudSnap}
          localPlayerId={activeId}
          mode={mode}
          worldId={worldId}
        />
      )}

      {/* In-Game Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-40 bg-black/65 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-[400px] game-panel rounded-2xl overflow-hidden max-h-[88dvh] flex flex-col">
            <div className="game-panel-header px-4 py-2.5 flex items-center justify-between">
              <h2 className="font-display text-base sm:text-lg font-extrabold uppercase text-stroke-sm">
                Impostazioni
              </h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="game-btn game-btn-red w-8 h-8 rounded-lg flex items-center justify-center"
              >
                <X className="w-4 h-4 stroke-[3]" />
              </button>
            </div>

            <div className="p-4 space-y-3.5 overflow-y-auto">

              <div className="space-y-2.5">
                <div>
                  <div className="flex items-center justify-between text-xs font-extrabold mb-1">
                    <span>Volume Musica</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = musicVol > 0 ? 0 : 0.45;
                          setMusicVol(next);
                          soundEngine.setMusicVolume(next);
                        }}
                        className="px-2 py-0.5 rounded bg-[#07153D] border border-[#38BDF8]/60 text-[10px] font-extrabold text-sky-100 flex items-center gap-1"
                      >
                        {musicVol > 0 ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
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
                    className="w-full accent-amber-300"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-extrabold mb-1">
                    <span>Volume Effetti</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = sfxVol > 0 ? 0 : 0.75;
                          setSfxVol(next);
                          soundEngine.setSfxVolume(next);
                        }}
                        className="px-2 py-0.5 rounded bg-[#07153D] border border-[#38BDF8]/60 text-[10px] font-extrabold text-sky-100 flex items-center gap-1"
                      >
                        {sfxVol > 0 ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                        {sfxVol > 0 ? 'Attivo' : 'Muto'}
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
                    className="w-full accent-yellow-300"
                  />
                </div>
              </div>

              <div>
                <p className="text-xs font-extrabold text-sky-100 mb-1.5">Stile di Guida</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['joystick', 'Levette'],
                      ['arrows', 'Frecce (Sx/Dx)'],
                    ] as [DriveControlStyle, string][]
                  ).map(([d, lbl]) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => onDriveControlChange(d)}
                      className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
                        driveControl === d ? 'game-btn-yellow' : 'bg-[#07153D]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-extrabold mb-1.5">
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
                  className="w-full accent-amber-300"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowSettings(false);
                  onOpenControlEditor();
                }}
                className="game-btn game-btn-blue w-full py-2 rounded-xl font-display font-extrabold text-xs uppercase text-stroke-sm flex items-center justify-center gap-2"
              >
                <Move className="w-4 h-4" />
                <span>Sposta Comandi</span>
              </button>

              <div>
                <div className="flex justify-between text-xs font-extrabold mb-1.5">
                  <span className="text-sky-100 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-sky-300" />
                    Visuale Macchina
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
                <div className="grid grid-cols-3 gap-1.5 mt-1.5">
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
                      className={`game-btn py-1 rounded-lg font-display text-[10px] font-extrabold text-stroke-sm ${
                        Math.abs(carCamScale - val) <= 0.04
                          ? 'game-btn-yellow'
                          : 'bg-[#07153D]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-extrabold text-sky-100 mb-1.5">Grafica 3D</p>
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
                      className={`game-btn py-1.5 rounded-lg font-display text-xs font-extrabold text-stroke-sm ${
                        quality === q ? 'game-btn-yellow' : 'bg-[#07153D]/85 text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={onExitToMenu}
                className="game-btn game-btn-red w-full py-2.5 rounded-xl font-display font-extrabold text-sm uppercase text-stroke-sm flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Esci dalla Partita
              </button>
            </div>
          </div>
        </div>
      )}

      {/* End-of-Match Podium / Hide & Seek / Infection Reveal Overlay */}
      {hudSnap?.status === 'finished' && (
        isCarChaos && cc ? (
          <div className="fixed inset-0 z-40 game-backdrop flex flex-col overflow-hidden text-white select-none">
            {/* Compact Full-Screen Podium Header */}
            <header className="shrink-0 pt-safe px-3 sm:px-5 pt-2 compact-h:pt-1 pb-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-400 border-2 border-[#06133A] shadow-[0_2px_0_#06133A] flex items-center justify-center shrink-0">
                  <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-[#06133A] stroke-[2.6]" />
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="font-display text-sm sm:text-lg compact-h:text-sm font-extrabold uppercase text-stroke-sm truncate">
                    {carRank === 1 ? 'Vittoria! 1° Posto!' : `Classifica Finale · ${carRank}° Posto`}
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-[#07153D]/85 border border-[#38BDF8]/45 font-mono-num text-[11px] sm:text-xs font-extrabold text-amber-300 shrink-0">
                    {formatMs(hudSnap.elapsedMs)}
                  </span>
                </div>
              </div>

              {rewards && (
                <div className="px-2.5 sm:px-3 py-1 rounded-xl bg-[#07153D]/90 border-2 border-amber-300 text-xs sm:text-sm font-extrabold font-mono-num text-amber-300 shrink-0">
                  +{rewards.coinsEarned} Monete
                </div>
              )}
            </header>

            {/* Split Body: Left Top-3 3D Podium | Right Non-Scrolling Standings + Action Buttons */}
            <div className="flex-1 min-h-0 grid grid-cols-[1.15fr_0.95fr] sm:grid-cols-[1.3fr_1fr] gap-2 sm:gap-4 px-2.5 sm:px-5 pb-safe pb-2.5 sm:pb-4 overflow-hidden">
              {/* Left Panel: 3D Top-3 Podium */}
              <div className="relative min-h-0 rounded-2xl overflow-hidden bg-[#07153D] border-2 border-[#38BDF8]/55 shadow-[0_6px_24px_rgba(0,0,0,0.45)]">
                <PodiumCeremony3D
                  standings={cc.standings}
                  players={hudSnap.players}
                  localPlayerId={activeId}
                  quality={quality}
                />
              </div>

              {/* Right Panel: Standings + Rigioca / Torna al Menu (Zero Vertical Scroll) */}
              <aside className="game-panel rounded-2xl flex flex-col justify-between min-h-0 overflow-hidden p-2 sm:p-3.5 gap-1.5 sm:gap-2">
                <div className="flex items-center justify-between px-1 shrink-0">
                  <span className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-wider text-sky-200">
                    Classifica
                  </span>
                  <span className="font-mono-num text-[10px] sm:text-xs font-extrabold text-sky-300/80">
                    {cc.standings.length} Piloti
                  </span>
                </div>

                <div className="flex-1 min-h-0 flex flex-col justify-start gap-1 overflow-hidden">
                  {cc.standings.map((st) => {
                    const isMe = st.playerId === activeId;
                    const carModel = getCarModelDef(st.carModelId);
                    const rankTone =
                      st.rank === 1
                        ? 'text-amber-300'
                        : st.rank === 2
                          ? 'text-slate-200'
                          : st.rank === 3
                            ? 'text-orange-300'
                            : 'text-sky-300';
                    return (
                      <div
                        key={st.playerId}
                        className={`flex-1 min-h-0 max-h-11 flex items-center justify-between gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-lg sm:rounded-xl bg-[#07153D]/90 border ${
                          isMe
                            ? 'border-amber-300 shadow-[0_0_10px_rgba(250,204,21,0.22)]'
                            : 'border-[#1E3A8A]/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                          <span className={`font-display text-xs sm:text-sm font-extrabold w-5 shrink-0 ${rankTone}`}>
                            {st.rank}°
                          </span>
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/70 shrink-0"
                            style={{ backgroundColor: st.bodyColor }}
                          />
                          <div className="min-w-0 flex items-baseline gap-1.5">
                            <span className="text-[11px] sm:text-xs font-extrabold text-white truncate">
                              {st.username}
                              {isMe && <span className="ml-1 text-[9px] text-amber-300">(Tu)</span>}
                            </span>
                            <span className="hidden lg:inline text-[10px] font-bold text-sky-200/70 truncate">
                              {carModel.name}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`font-mono-num text-[10px] sm:text-[11px] font-extrabold shrink-0 ${
                            st.eliminated
                              ? 'text-rose-400'
                              : st.finished
                                ? 'text-emerald-300'
                                : 'text-sky-200'
                          }`}
                        >
                          {st.eliminated
                            ? 'ELIM.'
                            : st.finished && st.finishTimeMs
                              ? formatMs(st.finishTimeMs)
                              : cc.raceFormat === 'knockout'
                                ? `G${st.lap}`
                                : `G${st.lap}/${cc.totalLaps}`}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="shrink-0 flex items-center gap-2 pt-0.5">
                  {isLocalMode ? (
                    <button
                      type="button"
                      onClick={restartTraining}
                      className="game-btn game-btn-yellow flex-1 py-2 compact-h:py-1.5 rounded-xl font-display font-extrabold text-xs sm:text-sm uppercase text-stroke-sm flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      <span>Rigioca</span>
                    </button>
                  ) : (
                    isHost &&
                    onReturnLobby && (
                      <button
                        type="button"
                        onClick={onReturnLobby}
                        className="game-btn game-btn-yellow flex-1 py-2 compact-h:py-1.5 rounded-xl font-display font-extrabold text-xs sm:text-sm uppercase text-stroke-sm flex items-center justify-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        <span>Lobby</span>
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={onExitToMenu}
                    className="game-btn game-btn-blue flex-1 py-2 compact-h:py-1.5 rounded-xl font-display font-extrabold text-xs sm:text-sm uppercase text-stroke-sm"
                  >
                    Torna al Menu
                  </button>
                </div>
              </aside>
            </div>
          </div>
        ) : (
        <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-[460px] game-panel rounded-2xl overflow-hidden max-h-[88dvh] flex flex-col">
            <div className="game-panel-header px-4 py-2.5 flex items-center justify-center gap-2">
              {isHideSeek && hs ? (
                hs.winnerFaction === 'seeker' ? (
                  <Flashlight className="w-5 h-5 text-rose-400" />
                ) : (
                  <EyeOff className="w-5 h-5 text-emerald-400" />
                )
              ) : isInfection && inf ? (
                inf.winnerFaction === 'infected' ? (
                  <Biohazard className="w-5 h-5 text-rose-400" />
                ) : (
                  <Shield className="w-5 h-5 text-emerald-400" />
                )
              ) : (
                <Trophy className="w-5 h-5 text-amber-400" />
              )}
              <h2 className="font-display text-lg font-extrabold uppercase text-stroke-sm">
                {isHideSeek && hs
                  ? hs.winnerFaction === 'seeker'
                    ? 'Vittoria Cercatore!'
                    : 'Vittoria Nascosti!'
                  : isInfection && inf
                    ? inf.winnerFaction === 'infected'
                      ? 'Vittoria Infetti!'
                      : 'Vittoria Sopravvissuti!'
                    : isSoloTraining
                      ? 'Percorso Completato!'
                      : hudSnap.winnerTeamId === localPlayer?.teamId
                        ? 'Vittoria!'
                        : 'Gara Terminata'}
              </h2>
            </div>

            <div className="p-4 space-y-3 text-center overflow-y-auto">
              {isHideSeek && hs ? (
                <>
                  <p className="text-xs font-bold text-sky-100 leading-snug">
                    {hs.winReason}
                  </p>

                  {/* Hide & Seek Stats Summary */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-xl bg-[#07153D]/85 border-2 border-[#06133A] p-2">
                      <p className="text-[10px] font-bold text-rose-200 uppercase">Catturati</p>
                      <p className="font-mono-num text-sm font-extrabold text-white">
                        {hs.capturedCount}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#07153D]/85 border-2 border-[#06133A] p-2">
                      <p className="text-[10px] font-bold text-emerald-200 uppercase">Sopravvissuti</p>
                      <p className="font-mono-num text-sm font-extrabold text-white">
                        {hs.aliveHiders}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#07153D]/85 border-2 border-[#06133A] p-2">
                      <p className="text-[10px] font-bold text-amber-200 uppercase">Durata</p>
                      <p className="font-mono-num text-sm font-extrabold text-amber-300">
                        {formatCountdownMs(hudSnap.elapsedMs)}
                      </p>
                    </div>
                  </div>

                  {/* Players & Roles Summary */}
                  <div className="space-y-1.5 text-left">
                    {hudSnap.players.map((p) => {
                      const trueRole = hs.revealedRoles?.[p.playerId] || p.hsRole || 'hider';
                      const seekerRole = trueRole === 'seeker';
                      return (
                        <div
                          key={p.playerId}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#07153D]/85 border-2 border-[#06133A]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                seekerRole ? 'bg-rose-500' : 'bg-emerald-400'
                              }`}
                            />
                            <span className="text-xs font-extrabold text-white truncate">
                              {p.username}
                            </span>
                            {p.playerId === activeId && (
                              <span className="text-[10px] font-bold text-amber-300">(Tu)</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {!seekerRole && (
                              <span
                                className={`text-[10px] font-bold ${
                                  p.alive === false ? 'text-rose-300' : 'text-emerald-300'
                                }`}
                              >
                                {p.alive === false ? 'Catturato' : 'Salvo'}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md font-display text-[10px] font-extrabold uppercase ${
                                seekerRole
                                  ? 'bg-rose-600/85 text-white'
                                  : 'bg-emerald-600/85 text-white'
                              }`}
                            >
                              {seekerRole ? 'Cercatore' : 'Nascosto'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : isInfection && inf ? (
                <>
                  <p className="text-xs font-bold text-sky-100 leading-snug">
                    {inf.winReason}
                  </p>
                  <div className="space-y-1.5 text-left">
                    {hudSnap.players.map((p) => {
                      const trueRole = inf.revealedRoles?.[p.playerId] || p.role;
                      const infRole = trueRole === 'infected';
                      return (
                        <div
                          key={p.playerId}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#07153D]/85 border-2 border-[#06133A]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                infRole ? 'bg-rose-500' : 'bg-emerald-400'
                              }`}
                            />
                            <span className="text-xs font-extrabold text-white truncate">
                              {p.username}
                            </span>
                            {p.playerId === activeId && (
                              <span className="text-[10px] font-bold text-amber-300">(Tu)</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {p.alive === false && (
                              <span className="text-[10px] font-bold text-slate-300">Eliminato</span>
                            )}
                            {p.escaped && (
                              <span className="text-[10px] font-bold text-emerald-300">Fuggito</span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md font-display text-[10px] font-extrabold uppercase ${
                                infRole
                                  ? 'bg-rose-600/80 text-white'
                                  : 'bg-emerald-600/80 text-white'
                              }`}
                            >
                              {infRole ? 'Infetto' : 'Sopravvissuto'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-xs font-bold text-sky-100">
                    {worldDef.name} ·{' '}
                    <span className="font-mono-num text-amber-300">{formatMs(hudSnap.elapsedMs)}</span>
                  </p>

                  {!isSoloTraining && (
                    <div className="space-y-2 text-left">
                      {rankedTeams.map((t, idx) => {
                        const meta = TEAM_META[t.teamId % TEAM_META.length];
                        const members = hudSnap.players.filter((p) => p.teamId === t.teamId);
                        return (
                          <div
                            key={t.teamId}
                            className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#07153D]/85 border-2 border-[#06133A]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="font-display text-base font-extrabold text-amber-300 w-5 text-stroke-sm">
                                {idx + 1}°
                              </span>
                              <span
                                className="w-3 h-3 rounded-full border border-white/70 shrink-0"
                                style={{ backgroundColor: meta.color }}
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-extrabold truncate text-white">{meta.name}</p>
                                <p className="text-[10px] font-bold text-sky-100 truncate">
                                  {members.map((m) => m.username).join(' & ')}
                                </p>
                              </div>
                            </div>
                            <span className="font-mono-num text-xs font-extrabold text-emerald-300 shrink-0">
                              {t.finishTimeMs
                                ? formatMs(t.finishTimeMs)
                                : `${t.checkpointIndex}/${totalCheckpoints}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {rewards && (
                <div className="py-1.5 px-4 rounded-xl bg-[#07153D]/85 border-2 border-[#06133A] text-sm font-extrabold font-mono-num text-amber-300">
                  +{rewards.coinsEarned} Monete
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                {isLocalMode ? (
                  <button
                    type="button"
                    onClick={restartTraining}
                    className="game-btn game-btn-yellow flex-1 py-2.5 rounded-xl font-display font-extrabold text-sm uppercase text-stroke-sm flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Rigioca
                  </button>
                ) : (
                  isHost &&
                  onReturnLobby && (
                    <button
                      type="button"
                      onClick={onReturnLobby}
                      className="game-btn game-btn-yellow flex-1 py-2.5 rounded-xl font-display font-extrabold text-sm uppercase text-stroke-sm flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-4 h-4" />
                      Lobby
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={onExitToMenu}
                  className="game-btn game-btn-blue flex-1 py-2.5 rounded-xl font-display font-extrabold text-sm uppercase text-stroke-sm"
                >
                  Home
                </button>
              </div>
            </div>
          </div>
        </div>
        )
      )}
    </div>
  );
};
