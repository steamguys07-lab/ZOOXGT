import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Award,
  Bell,
  Bot,
  Check,
  Coins,
  Download,
  Lock,
  Pencil,
  RotateCw,
  Settings,
  Shirt,
  Smartphone,
  Trophy,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BattlePassScreen } from './components/BattlePassScreen.tsx';
import { BootLoading3D } from './components/BootLoading3D.tsx';
import { ControlLayoutEditor } from './components/ControlLayoutEditor.tsx';
import { CustomizeView } from './components/CustomizeView.tsx';
import { FriendsScreen } from './components/FriendsScreen.tsx';
import { GameView } from './components/GameView.tsx';
import { LobbyPanorama3D } from './components/LobbyPanorama3D.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { CIRCUIT_TRACK_META } from './components/MapPickerModal.tsx';
import { MapSelectScreen } from './components/MapSelectScreen.tsx';
import {
  PlayHubScreen,
  ProfileScreen,
  SettingsScreen,
} from './components/ModalsAndScreens.tsx';
import { SkinAvatar } from './components/SkinAvatar.tsx';
import { TrackPreviewImage } from './components/TrackPreviewImage.tsx';
import { soundEngine } from './game/audio.ts';
import {
  preloadAllAnimalAssets,
  preloadAnimalGlb,
} from './game/babylonAnimalCharacter.ts';
import { prewarmCarEnvironmentFaces } from './game/carEnvironment.ts';
import { getPreferredCircuitTrack, setPreferredCircuitTrack } from './game/circuitTrackPref.ts';
import { detectRecommendedQuality, isMobileDevice } from './game/qualityDetect.ts';
import {
  prewarmGarageThumbnails,
  setStudioThumbnailsPaused,
} from './game/studioThumbnails.ts';
import { setTrackPreviewPaused } from './game/trackPreviewCapture.ts';
import { useAppUpdater } from './hooks/useAppUpdater.ts';
import { useLandscapeLock } from './hooks/useLandscapeLock.ts';
import { usePWAInstall } from './hooks/usePWAInstall.ts';
import {
  api,
  ApiHttpError,
  ApiNetworkError,
  getStoredToken,
  GuestRestorePayload,
  MultiplayerClient,
  pingHealth,
  setAutoSessionRecoveredListener,
  setStoredToken,
  wakeServer,
} from './services/api.ts';
import {
  BATTLE_PASS_TIERS,
  BotDifficulty,
  CarChaosKnockoutIntervalSec,
  CarChaosRaceFormat,
  CarConfig,
  CarDecalId,
  CarModelId,
  CarPaintFinish,
  CarSpoilerId,
  CarTrailId,
  CarWheelId,
  CharacterSkin,
  CircuitTrackId,
  ControlLayout,
  DEFAULT_CAR_CONFIG,
  DEFAULT_CONTROL_LAYOUT,
  DEFAULT_SKIN,
  DriveControlStyle,
  FriendsStateSnapshot,
  GameMode,
  getAllCosmeticIds,
  getAnimalDef,
  getBattlePassPoints,
  getCosmeticCatalogEntry,
  getStarterCosmeticIds,
  GraphicsQuality,
  LobbyInviteEntry,
  MatchSnapshot,
  normalizeCarConfig,
  PlayerInput,
  PlayerProfile,
  RoomMode,
  RoomState,
  WorldId,
} from './shared/types.ts';

const CACHED_PROFILE_KEY = 'cc_cached_profile';
const PENDING_SYNC_KEY = 'cc_pending_guest_sync';
const CAR_CAM_SCALE_KEY = 'cc_car_cam_scale';
const CAR_CAM_SCALE_VICINA_MIGRATION_KEY = 'cc_cam_vicina_v1';

function loadCarCamScale(): number {
  try {
    const migrated = localStorage.getItem(CAR_CAM_SCALE_VICINA_MIGRATION_KEY) === '1';
    const raw = localStorage.getItem(CAR_CAM_SCALE_KEY);
    if (!migrated) {
      localStorage.setItem(CAR_CAM_SCALE_VICINA_MIGRATION_KEY, '1');
      if (raw === null || raw === '1' || raw === '1.0') {
        localStorage.setItem(CAR_CAM_SCALE_KEY, '0.8');
        return 0.8;
      }
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(Math.min(1.4, Math.max(0.8, parsed)) * 100) / 100;
    }
  } catch {
    // ignore
  }
  return 0.8;
}

function markPendingGuestSync(pending: boolean): void {
  try {
    if (pending) {
      localStorage.setItem(PENDING_SYNC_KEY, '1');
    } else {
      localStorage.removeItem(PENDING_SYNC_KEY);
    }
  } catch {
    // ignore
  }
}

function hasPendingGuestSync(): boolean {
  try {
    return localStorage.getItem(PENDING_SYNC_KEY) === '1';
  } catch {
    return false;
  }
}

function buildGuestRestorePayload(p: PlayerProfile): GuestRestorePayload {
  return {
    username: p.username,
    level: p.level,
    xp: p.xp,
    coins: p.coins,
    wins: p.wins,
    matchesPlayed: p.matchesPlayed,
    revives: p.revives,
    bestTimes: p.bestTimes,
    unlockedCosmetics: p.unlockedCosmetics,
    claimedPassTiers: p.claimedPassTiers,
    equippedSkin: p.equippedSkin,
    equippedCar: p.equippedCar,
  };
}

function ensureV3DefaultControls(): void {
  try {
    if (localStorage.getItem('cc_defaults_v3') !== '1') {
      localStorage.setItem('cc_quality', detectRecommendedQuality());
      localStorage.setItem('cc_drive_ctrl', 'arrows');
      localStorage.setItem('cc_ctrl_scale', '1.6');
      localStorage.setItem('cc_ctrl_layout', JSON.stringify(DEFAULT_CONTROL_LAYOUT));
      localStorage.setItem('cc_defaults_v3', '1');
    }
    if (localStorage.getItem('cc_quality_mobile_v4') !== '1') {
      localStorage.setItem('cc_quality_mobile_v4', '1');
      if (isMobileDevice() && localStorage.getItem('cc_quality') === 'high') {
        localStorage.setItem('cc_quality', detectRecommendedQuality());
      }
    }
  } catch {
    // ignore
  }
}

function loadCachedProfile(): PlayerProfile | null {
  try {
    const raw = localStorage.getItem(CACHED_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.username !== 'string') {
      return null;
    }
    const unlocked = Array.from(
      new Set([
        ...getStarterCosmeticIds(),
        ...(Array.isArray(parsed.unlockedCosmetics) ? parsed.unlockedCosmetics : []),
      ]),
    );
    const skinDef = parsed.equippedSkin?.characterId
      ? getAnimalDef(parsed.equippedSkin.characterId)
      : null;
    const skin = skinDef
      ? {
          characterId: skinDef.id,
          bodyColor: skinDef.accentColor,
        }
      : { ...DEFAULT_SKIN };
    let coins = typeof parsed.coins === 'number' ? parsed.coins : 2000;
    try {
      if (localStorage.getItem('cc_test_coins_2000') !== '1') {
        if (coins < 2000) coins = 2000;
        localStorage.setItem('cc_test_coins_2000', '1');
      }
    } catch {
      if (coins < 2000) coins = 2000;
    }
    let equippedCar = normalizeCarConfig(parsed.equippedCar);
    try {
      if (localStorage.getItem('cc_default_car_hyperion_v1') !== '1') {
        if (!parsed.equippedCar || parsed.equippedCar.modelId === 'race') {
          equippedCar = { ...equippedCar, modelId: DEFAULT_CAR_CONFIG.modelId };
        }
        localStorage.setItem('cc_default_car_hyperion_v1', '1');
      }
    } catch {
      // ignore storage errors
    }
    return {
      id: parsed.id,
      username: parsed.username,
      avatarColor: skin.bodyColor,
      level: typeof parsed.level === 'number' ? parsed.level : 1,
      xp: typeof parsed.xp === 'number' ? parsed.xp : 0,
      coins,
      wins: typeof parsed.wins === 'number' ? parsed.wins : 0,
      matchesPlayed: typeof parsed.matchesPlayed === 'number' ? parsed.matchesPlayed : 0,
      revives: typeof parsed.revives === 'number' ? parsed.revives : 0,
      bestTimes: parsed.bestTimes && typeof parsed.bestTimes === 'object' ? parsed.bestTimes : {},
      unlockedCosmetics: unlocked,
      claimedPassTiers: Array.isArray(parsed.claimedPassTiers) ? parsed.claimedPassTiers : [],
      equippedSkin: skin,
      equippedCar,
      isGuest: parsed.isGuest ?? true,
    };
  } catch {
    return null;
  }
}

function saveCachedProfile(p: PlayerProfile | null): void {
  if (!p) return;
  try {
    localStorage.setItem(CACHED_PROFILE_KEY, JSON.stringify(p));
  } catch {
    // ignore storage quota errors
  }
}

function createLocalGuestProfile(): PlayerProfile {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return {
    id: `local_${Date.now().toString(36)}_${suffix}`,
    username: `Pilota_${suffix}`,
    avatarColor: DEFAULT_SKIN.bodyColor,
    level: 1,
    xp: 0,
    coins: 2000,
    wins: 0,
    matchesPlayed: 0,
    revives: 0,
    bestTimes: {},
    unlockedCosmetics: getStarterCosmeticIds(),
    claimedPassTiers: [],
    equippedSkin: { ...DEFAULT_SKIN },
    equippedCar: { ...DEFAULT_CAR_CONFIG },
    isGuest: true,
  };
}

class CanvasErrorBoundary extends React.Component<
  { children: React.ReactNode; onError?: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; onError?: () => void }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    if (this.state.hasError) {
      return <div className="absolute inset-0 game-backdrop" />;
    }
    return this.props.children;
  }
}

type Screen =
  | 'home'
  | 'play'
  | 'maps'
  | 'friends'
  | 'customize'
  | 'battlepass'
  | 'profile'
  | 'settings'
  | 'lobby'
  | 'playing';

function loadControlScale(): number {
  const raw = localStorage.getItem('cc_ctrl_scale');
  if (!raw) return 1.6;
  if (raw === 'small') return 0.85;
  if (raw === 'normal') return 1.0;
  if (raw === 'large') return 1.3;
  const parsed = Number(raw);
  if (Number.isFinite(parsed)) {
    return Math.min(1.6, Math.max(0.75, parsed));
  }
  return 1.6;
}

function loadControlLayout(): ControlLayout {
  try {
    const raw = localStorage.getItem('cc_ctrl_layout');
    if (!raw) return DEFAULT_CONTROL_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<ControlLayout>;
    if (
      parsed?.joystick &&
      typeof parsed.joystick.x === 'number' &&
      typeof parsed.joystick.y === 'number' &&
      parsed?.grab &&
      typeof parsed.grab.x === 'number' &&
      typeof parsed.grab.y === 'number' &&
      parsed?.jump &&
      typeof parsed.jump.x === 'number' &&
      typeof parsed.jump.y === 'number'
    ) {
      const powerup =
        parsed.powerup &&
        typeof parsed.powerup.x === 'number' &&
        typeof parsed.powerup.y === 'number'
          ? parsed.powerup
          : { x: parsed.joystick.x, y: Math.max(0.24, parsed.joystick.y - 0.28) };
      return {
        joystick: parsed.joystick,
        powerup,
        grab: parsed.grab,
        jump: parsed.jump,
      };
    }
  } catch {
    // fallback
  }
  return DEFAULT_CONTROL_LAYOUT;
}

export default function App() {
  ensureV3DefaultControls();
  const [screen, setScreen] = useState<Screen>('home');
  const [profile, setProfile] = useState<PlayerProfile | null>(() => loadCachedProfile());
  const [loadingProfile, setLoadingProfile] = useState<boolean>(() => !loadCachedProfile());
  const [homeSceneReady, setHomeSceneReady] = useState(false);
  const [bootAssetsReady, setBootAssetsReady] = useState(false);
  const [bootOverlayMounted, setBootOverlayMounted] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const wakeInFlightRef = useRef<Promise<boolean> | null>(null);

  const [room, setRoom] = useState<RoomState | null>(null);
  const [matchInitialSnap, setMatchInitialSnap] = useState<MatchSnapshot | null>(null);
  const [matchSync, setMatchSync] = useState<{ waiting: boolean; readyCount: number; totalCount: number } | null>(null);
  const [trainingConfig, setTrainingConfig] = useState<{
    worldId: WorldId;
    mode: GameMode;
    botCount?: number;
    botDifficulty?: BotDifficulty;
    raceFormat?: CarChaosRaceFormat;
    knockoutIntervalSec?: CarChaosKnockoutIntervalSec;
  } | null>(null);
  const [rewards, setRewards] = useState<{ won: boolean; xpEarned: number; coinsEarned: number } | null>(null);
  const [toastQueue, setToastQueue] = useState<Array<{ id: string; message: string }>>([]);
  const [friendsState, setFriendsState] = useState<FriendsStateSnapshot>({
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
  });
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [lobbyInvites, setLobbyInvites] = useState<LobbyInviteEntry[]>([]);
  const [popupFriendReqIds, setPopupFriendReqIds] = useState<string[]>([]);

  const [quality, setQuality] = useState<GraphicsQuality>(() => {
    const saved = localStorage.getItem('cc_quality');
    if (saved === 'low' || saved === 'medium' || saved === 'high') {
      return saved;
    }
    return detectRecommendedQuality();
  });
  const [driveControl, setDriveControl] = useState<DriveControlStyle>(
    () => (localStorage.getItem('cc_drive_ctrl') === 'joystick' ? 'joystick' : 'arrows'),
  );
  const [controlScale, setControlScale] = useState<number>(loadControlScale);
  const [controlLayout, setControlLayout] = useState<ControlLayout>(loadControlLayout);
  const [carCamScale, setCarCamScale] = useState<number>(loadCarCamScale);
  const [showControlEditor, setShowControlEditor] = useState(false);
  const [soloTrack, setSoloTrack] = useState<CircuitTrackId>(() => getPreferredCircuitTrack());
  const [soloWithBots, setSoloWithBots] = useState(true);
  const [soloBotCount, setSoloBotCount] = useState<number>(8);
  const [soloBotDifficulty, setSoloBotDifficulty] = useState<BotDifficulty>(() => {
    const saved = localStorage.getItem('cc_solo_bot_diff');
    return saved === 'easy' || saved === 'medium' || saved === 'hard' ? saved : 'medium';
  });
  const [soloRaceFormat, setSoloRaceFormat] = useState<CarChaosRaceFormat>(() =>
    localStorage.getItem('cc_solo_fmt') === 'knockout' ? 'knockout' : 'standard',
  );
  const [soloKnockoutInterval, setSoloKnockoutInterval] = useState<CarChaosKnockoutIntervalSec>(20);

  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const pwa = usePWAInstall();
  const updater = useAppUpdater();
  const landscape = useLandscapeLock();
  const mpRef = useRef<MultiplayerClient | null>(null);
  const profileRef = useRef<PlayerProfile | null>(profile);
  profileRef.current = profile;
  const screenRef = useRef<Screen>(screen);
  screenRef.current = screen;
  const roomRef = useRef<RoomState | null>(null);
  roomRef.current = room;
  const matchDropKickTimerRef = useRef<number | null>(null);
  const knownIncomingReqIdsRef = useRef<Set<string> | null>(null);
  const knownFriendIdsRef = useRef<Set<string> | null>(null);
  const skinSaveSeqRef = useRef(0);
  const skinSaveInFlightRef = useRef(false);
  const queuedSkinSaveRef = useRef<{ skin: CharacterSkin; seq: number } | null>(null);
  const carSaveSeqRef = useRef(0);
  const carSaveInFlightRef = useRef(false);
  const queuedCarSaveRef = useRef<{ car: CarConfig; seq: number } | null>(null);

  const commitProfile = (updater: (prev: PlayerProfile | null) => PlayerProfile | null) => {
    setProfile((prev) => {
      const next = updater(prev);
      profileRef.current = next;
      if (next) saveCachedProfile(next);
      return next;
    });
  };

  const dismissToast = useCallback((id: string) => {
    setToastQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback((msg: string) => {
    const id = `n_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToastQueue((prev) => [...prev.slice(-2), { id, message: msg }]);
    window.setTimeout(() => {
      setToastQueue((cur) => cur.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  useEffect(() => {
    const unlockAudio = () => {
      soundEngine.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('pointerup', unlockAudio, { passive: true });
    window.addEventListener('touchend', unlockAudio, { passive: true });
    window.addEventListener('click', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('pointerup', unlockAudio);
      window.removeEventListener('touchend', unlockAudio);
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    if (screen !== 'playing') {
      soundEngine.stopCarEngine();
      soundEngine.startMenuMusic();
    }
  }, [screen]);

  useEffect(() => {
    let alive = true;
    prewarmCarEnvironmentFaces();
    void Promise.race([
      preloadAllAnimalAssets(),
      new Promise<void>((res) => window.setTimeout(res, 1400)),
    ]).then(() => {
      if (alive) setBootAssetsReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (profile) {
      saveCachedProfile(profile);
      void preloadAnimalGlb(profile.equippedSkin?.characterId || 'fox');
    }
  }, [profile]);

  // Flush cached profile synchronously on app close / background / Android WebView lifecycle changes
  useEffect(() => {
    const flushProfile = () => {
      if (profileRef.current) saveCachedProfile(profileRef.current);
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushProfile();
    };
    window.addEventListener('pagehide', flushProfile);
    window.addEventListener('beforeunload', flushProfile);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', flushProfile);
      window.removeEventListener('beforeunload', flushProfile);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  const wakeAndReconnect = useCallback(async (): Promise<boolean> => {
    if (wakeInFlightRef.current) return wakeInFlightRef.current;
    const p = (async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return false;
      }
      setServerWaking(true);
      try {
        const awake = await wakeServer(75000);
        if (!awake) return false;
        const latest = profileRef.current;
        if (!latest || latest.id.startsWith('local_') || !getStoredToken()) {
          try {
            const g = await api.createGuest(
              latest?.username,
              latest ? buildGuestRestorePayload(latest) : undefined,
              25000,
            );
            setStoredToken(g.token);
            markPendingGuestSync(false);
            commitProfile(() => g.profile);
          } catch {
            // ignore transient race; next tick or WS auth will recover
          }
        } else {
          mpRef.current?.reconnectNow();
        }
        return true;
      } finally {
        setServerWaking(false);
        wakeInFlightRef.current = null;
      }
    })();
    wakeInFlightRef.current = p;
    return p;
  }, [commitProfile]);

  useEffect(() => {
    let active = true;

    const forceFallbackTimer = window.setTimeout(() => {
      if (!active) return;
      setProfile((cur) => {
        if (cur) return cur;
        const local = loadCachedProfile() || createLocalGuestProfile();
        saveCachedProfile(local);
        return local;
      });
      setLoadingProfile(false);
      // Keep waking Render in the background if cold-starting (>2.5s)
      void wakeAndReconnect();
    }, 2500);

    const init = async () => {
      try {
        const token = getStoredToken();
        const cached = loadCachedProfile();
        const restorePayload = cached ? buildGuestRestorePayload(cached) : undefined;
        if (token) {
          try {
            const res = await api.getProfile(6000);
            let finalProfile = res.profile;
            if (hasPendingGuestSync() && cached && res.profile.isGuest) {
              try {
                const synced = await api.syncGuestProfile(buildGuestRestorePayload(cached), 6000);
                finalProfile = synced.profile;
                markPendingGuestSync(false);
              } catch {
                // Keep pending flag for next attempt if transient
              }
            } else {
              markPendingGuestSync(false);
            }
            if (active) {
              commitProfile(() => finalProfile);
            }
            return;
          } catch (err) {
            const isTransientUnavailable =
              err instanceof ApiNetworkError ||
              (err instanceof ApiHttpError && err.status >= 500);
            if (isTransientUnavailable) {
              if (cached && active) commitProfile(() => cached);
              void wakeAndReconnect();
              return;
            }
            // Token expired or server storage restarted: recreate guest session while preserving local progress
            const g = await api.createGuest(cached?.username, restorePayload, 8000);
            setStoredToken(g.token);
            markPendingGuestSync(false);
            if (active) {
              commitProfile(() => g.profile);
            }
            return;
          }
        } else {
          const g = await api.createGuest(cached?.username, restorePayload, 6000);
          setStoredToken(g.token);
          markPendingGuestSync(false);
          if (active) {
            commitProfile(() => g.profile);
          }
          return;
        }
      } catch {
        if (!active) return;
        setProfile((cur) => {
          if (cur) return cur;
          const fallback = loadCachedProfile() || createLocalGuestProfile();
          saveCachedProfile(fallback);
          return fallback;
        });
        void wakeAndReconnect();
      } finally {
        window.clearTimeout(forceFallbackTimer);
        if (active) setLoadingProfile(false);
      }
    };

    init();
    return () => {
      active = false;
      window.clearTimeout(forceFallbackTimer);
    };
  }, [commitProfile, wakeAndReconnect]);

  // If booted in local offline mode, wake Render & upgrade silently while preserving all progress
  useEffect(() => {
    if (!profile || !profile.id.startsWith('local_')) return;
    let cancelled = false;

    const trySyncOnline = async () => {
      const latest = profileRef.current;
      if (!latest || !latest.id.startsWith('local_')) return;
      try {
        const awake = await wakeAndReconnect();
        if (!awake || cancelled) return;
        const stillLocal = profileRef.current;
        if (!stillLocal || !stillLocal.id.startsWith('local_')) return;
        const g = await api.createGuest(
          stillLocal.username,
          buildGuestRestorePayload(stillLocal),
          25000,
        );
        if (cancelled) return;
        setStoredToken(g.token);
        markPendingGuestSync(false);
        if (!cancelled) {
          commitProfile(() => g.profile);
        }
      } catch {
        // stay in local offline mode until server finishes waking
      }
    };

    void trySyncOnline();
    const onOnline = () => {
      void trySyncOnline();
    };
    window.addEventListener('online', onOnline);
    const retryTimer = window.setInterval(() => {
      if (navigator.onLine !== false) void trySyncOnline();
    }, 15000);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
      window.clearInterval(retryTimer);
    };
  }, [profile?.id, commitProfile, wakeAndReconnect]);

  // Keep Render warm while app is open in foreground, and auto-wake if WS is disconnected
  useEffect(() => {
    if (!profile) return;
    const keepAliveTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void pingHealth(10000);
      }
    }, 4 * 60 * 1000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false && !wsConnected) {
        void wakeAndReconnect();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(keepAliveTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [profile, wsConnected, wakeAndReconnect]);

  // If authenticated profile is disconnected from WS (e.g. Render slept), wake via HTTP /api/health
  useEffect(() => {
    if (!profile || profile.id.startsWith('local_') || wsConnected) return;
    const t = window.setTimeout(() => {
      if (navigator.onLine !== false) {
        void wakeAndReconnect();
      }
    }, 2500);
    return () => window.clearTimeout(t);
  }, [profile?.id, wsConnected, wakeAndReconnect]);

  useEffect(() => {
    setAutoSessionRecoveredListener((recoveredProfile) => {
      commitProfile(() => recoveredProfile);
      markPendingGuestSync(false);
    });
    return () => {
      setAutoSessionRecoveredListener(null);
    };
  }, [commitProfile]);

  const applyFriendsSnapshot = useCallback(
    (state: FriendsStateSnapshot, notifyNewEvents: boolean) => {
      if (knownIncomingReqIdsRef.current === null) {
        knownIncomingReqIdsRef.current = new Set(state.incomingRequests.map((r) => r.id));
        if (state.incomingRequests.length > 0 && notifyNewEvents) {
          setPopupFriendReqIds(state.incomingRequests.map((r) => r.id));
        }
      } else {
        const addedReqIds: string[] = [];
        for (const req of state.incomingRequests) {
          if (!knownIncomingReqIdsRef.current.has(req.id)) {
            addedReqIds.push(req.id);
          }
        }
        knownIncomingReqIdsRef.current = new Set(state.incomingRequests.map((r) => r.id));
        if (addedReqIds.length > 0 && notifyNewEvents) {
          setPopupFriendReqIds((prev) => Array.from(new Set([...addedReqIds, ...prev])));
        }
      }

      if (knownFriendIdsRef.current === null) {
        knownFriendIdsRef.current = new Set(state.friends.map((f) => f.playerId));
      } else {
        if (notifyNewEvents) {
          for (const f of state.friends) {
            if (!knownFriendIdsRef.current.has(f.playerId)) {
              showToast(`${f.username} è ora tuo amico!`);
            }
          }
        }
        knownFriendIdsRef.current = new Set(state.friends.map((f) => f.playerId));
      }

      const validReqIds = new Set(state.incomingRequests.map((r) => r.id));
      setPopupFriendReqIds((prev) => prev.filter((id) => validReqIds.has(id)));
      setFriendsState(state);
    },
    [showToast],
  );

  const refreshFriends = useCallback(async () => {
    const cur = profileRef.current;
    if (!cur || cur.id.startsWith('local_') || !getStoredToken()) return;
    setFriendsLoading(true);
    try {
      const state = await api.getFriends();
      applyFriendsSnapshot(state, false);
    } catch {
      // ignore transient network errors during background sync
    } finally {
      setFriendsLoading(false);
    }
  }, [applyFriendsSnapshot]);

  useEffect(() => {
    if (!profile || profile.id.startsWith('local_') || !getStoredToken()) return;
    knownIncomingReqIdsRef.current = null;
    knownFriendIdsRef.current = null;
    const client = new MultiplayerClient();
    mpRef.current = client;

    const clearMatchDropTimer = () => {
      if (matchDropKickTimerRef.current !== null) {
        clearTimeout(matchDropKickTimerRef.current);
        matchDropKickTimerRef.current = null;
      }
    };

    const kickFromRoomOnDrop = (reason: string, notifyServer = false) => {
      clearMatchDropTimer();
      const activeRoom = roomRef.current;
      if (!activeRoom) return;
      if (notifyServer) {
        client.send({ type: 'leave_room' });
      }
      roomRef.current = null;
      setRoom(null);
      setMatchInitialSnap(null);
      if (screenRef.current === 'lobby' || screenRef.current === 'playing') {
        soundEngine.stopCarEngine();
        setScreen('home');
      }
      showToast(reason);
    };

    const scheduleDropKick = (reason: string, delayMs: number) => {
      if (!roomRef.current || matchDropKickTimerRef.current !== null) return;
      matchDropKickTimerRef.current = window.setTimeout(() => {
        matchDropKickTimerRef.current = null;
        if (!roomRef.current) return;
        if (screenRef.current === 'lobby' || screenRef.current === 'playing') {
          kickFromRoomOnDrop(reason, false);
        }
      }, delayMs);
    };

    client.connect({
      onConnectionChange: (conn) => {
        setWsConnected(conn);
        if (conn) {
          clearMatchDropTimer();
          return;
        }
        if (roomRef.current) {
          if (screenRef.current === 'lobby') {
            scheduleDropKick('Connessione persa o assente: disconnesso dalla lobby.', 15000);
          } else if (screenRef.current === 'playing') {
            scheduleDropKick('Connessione persa: partita interrotta.', 8500);
          }
        }
      },
      onConnectionIssue: (reason) => {
        if (!roomRef.current) return;
        if (screenRef.current === 'lobby') {
          scheduleDropKick(`${reason} Disconnesso dalla lobby.`, 15000);
        } else if (screenRef.current === 'playing' && reason === 'Connessione internet assente.') {
          scheduleDropKick('Connessione internet assente: rimosso dalla partita.', 6000);
        }
      },
      onSessionRecovered: (recoveredProfile) => {
        commitProfile(() => recoveredProfile);
        markPendingGuestSync(false);
      },
      onAuthed: () => {
        void refreshFriends();
        const params = new URLSearchParams(window.location.search);
        const inviteCode = params.get('room');
        if (inviteCode) {
          window.history.replaceState({}, '', window.location.pathname);
          client.send({ type: 'join_code', code: inviteCode.toUpperCase() });
        }
      },
      onRoomJoined: (r) => {
        clearMatchDropTimer();
        setRoom(r);
        setMatchSync(null);
        setRewards(null);
        if (r.status === 'lobby') setScreen('lobby');
      },
      onRoomUpdate: (r) => {
        setRoom(r);
        if (r.status === 'lobby') {
          setMatchInitialSnap(null);
          setMatchSync(null);
          setScreen('lobby');
        }
      },
      onRoomLeft: (reason) => {
        clearMatchDropTimer();
        setRoom(null);
        setMatchInitialSnap(null);
        setMatchSync(null);
        soundEngine.stopCarEngine();
        setScreen('home');
        if (reason) showToast(reason);
      },
      onMatchStarted: (snap) => {
        if (screenRef.current !== 'playing') {
          setStudioThumbnailsPaused(true);
          setTrackPreviewPaused(true);
          if (profileRef.current?.equippedSkin?.characterId) {
            void preloadAnimalGlb(profileRef.current.equippedSkin.characterId);
          }
          for (const p of snap.players) {
            if (p.skin?.characterId) {
              void preloadAnimalGlb(p.skin.characterId);
            }
          }
          setRewards(null);
          const totalPlayers = Math.max(
            1,
            roomRef.current?.members.filter((m) => m.connected).length ??
              snap.players.filter((p) => !p.isBot && p.connected).length,
          );
          setMatchSync({ waiting: true, readyCount: 0, totalCount: totalPlayers });
          setMatchInitialSnap(snap);
          setScreen('playing');
        }
      },
      onMatchSync: (info) => {
        setMatchSync(info);
      },
      onMatchRewards: (data) => {
        commitProfile(() => data.profile);
        setRewards({ won: data.won, xpEarned: data.xpEarned, coinsEarned: data.coinsEarned });
      },
      onFriendsState: (state) => {
        applyFriendsSnapshot(state, true);
      },
      onFriendPresence: (ev) => {
        setFriendsState((prev) => {
          const updatePerson = <T extends { playerId: string; online: boolean; username: string; equippedSkin: CharacterSkin; wins: number; level: number }>(
            list: T[],
          ) =>
            list.map((item) => {
              if (item.playerId !== ev.playerId) return item;
              return {
                ...item,
                online: ev.online,
                ...('inRoom' in item ? { inRoom: ev.inRoom } : {}),
                username: ev.username ?? item.username,
                equippedSkin: ev.equippedSkin ?? item.equippedSkin,
                wins: typeof ev.wins === 'number' ? ev.wins : item.wins,
                level: typeof ev.level === 'number' ? ev.level : item.level,
              };
            });

          const nextFriends = updatePerson(prev.friends).sort((a, b) => {
            if (a.online !== b.online) return a.online ? -1 : 1;
            if (b.wins !== a.wins) return b.wins - a.wins;
            return a.username.localeCompare(b.username);
          });

          return {
            friends: nextFriends,
            incomingRequests: updatePerson(prev.incomingRequests),
            outgoingRequests: updatePerson(prev.outgoingRequests),
          };
        });
      },
      onLobbyInvite: (inv) => {
        setLobbyInvites((prev) => {
          const filtered = prev.filter((x) => x.id !== inv.id && x.roomId !== inv.roomId);
          return [inv, ...filtered].slice(0, 6);
        });
      },
      onLobbyInvitesSync: (list) => {
        setLobbyInvites(list);
      },
      onLobbyInviteRemoved: (inviteId) => {
        setLobbyInvites((prev) => prev.filter((x) => x.id !== inviteId));
      },
      onInfoNotice: (msg) => showToast(msg),
      onError: (msg) => showToast(msg),
    });

    return () => {
      clearMatchDropTimer();
      client.disconnect();
      mpRef.current = null;
    };
  }, [profile?.id, refreshFriends, applyFriendsSnapshot, showToast]);

  const subscribeMatchSnapshot = useCallback((listener: (snap: MatchSnapshot) => void) => {
    if (!mpRef.current) return () => {};
    return mpRef.current.subscribeSnapshot(listener);
  }, []);

  const handleMatchSceneReady = useCallback(() => {
    mpRef.current?.send({ type: 'match_ready' });
  }, []);

  const handleSkipIntro = useCallback(() => {
    mpRef.current?.send({ type: 'skip_intro' });
  }, []);

  const handleSendMatchInput = useCallback((inp: PlayerInput) => {
    mpRef.current?.sendInput(inp);
  }, []);

  const getNetworkRttMs = useCallback(() => mpRef.current?.rttMs ?? 45, []);

  const syncServerSessionProfile = () => {
    const token = getStoredToken();
    if (token) {
      mpRef.current?.send({ type: 'refresh_profile', token });
    }
  };

  const handleUpdateName = async (newName: string) => {
    const clean = newName.trim().slice(0, 18);
    if (clean.length < 2) {
      throw new Error('Il nome deve avere almeno 2 caratteri.');
    }
    const current = profileRef.current;
    if (current?.id.startsWith('local_')) {
      markPendingGuestSync(true);
      commitProfile((prev) => (prev ? { ...prev, username: clean } : prev));
      return;
    }
    try {
      const res = await api.updateName(clean);
      commitProfile(() => res.profile);
      syncServerSessionProfile();
    } catch (err) {
      if (err instanceof ApiNetworkError && profileRef.current) {
        markPendingGuestSync(true);
        commitProfile((prev) => (prev ? { ...prev, username: clean } : prev));
        return;
      }
      throw err;
    }
  };

  const handleUpdateSkin = async (skin: CharacterSkin) => {
    const def = getAnimalDef(skin.characterId);
    const normalizedSkin: CharacterSkin = { characterId: def.id, bodyColor: def.accentColor };
    const seq = ++skinSaveSeqRef.current;

    commitProfile((prev) =>
      prev
        ? {
            ...prev,
            avatarColor: normalizedSkin.bodyColor,
            equippedSkin: normalizedSkin,
          }
        : prev,
    );

    const current = profileRef.current;
    if (current?.id.startsWith('local_')) {
      markPendingGuestSync(true);
      return;
    }

    queuedSkinSaveRef.current = { skin: normalizedSkin, seq };
    if (skinSaveInFlightRef.current) return;

    skinSaveInFlightRef.current = true;
    try {
      while (queuedSkinSaveRef.current) {
        const job = queuedSkinSaveRef.current;
        queuedSkinSaveRef.current = null;
        try {
          const res = await api.updateSkin(job.skin);
          if (job.seq === skinSaveSeqRef.current) {
            commitProfile(() => res.profile);
            syncServerSessionProfile();
          }
        } catch (err) {
          if (err instanceof ApiNetworkError && profileRef.current) {
            markPendingGuestSync(true);
            return;
          }
          if (job.seq === skinSaveSeqRef.current) {
            throw err;
          }
        }
      }
    } finally {
      skinSaveInFlightRef.current = false;
    }
  };

  const handleUpdateCar = async (car: CarConfig) => {
    const normalized = normalizeCarConfig(car);
    const seq = ++carSaveSeqRef.current;

    commitProfile((prev) => (prev ? { ...prev, equippedCar: normalized } : prev));

    const current = profileRef.current;
    if (current?.id.startsWith('local_')) {
      markPendingGuestSync(true);
      return;
    }

    queuedCarSaveRef.current = { car: normalized, seq };
    if (carSaveInFlightRef.current) return;

    carSaveInFlightRef.current = true;
    try {
      while (queuedCarSaveRef.current) {
        const job = queuedCarSaveRef.current;
        queuedCarSaveRef.current = null;
        try {
          const res = await api.updateCar(job.car);
          if (job.seq === carSaveSeqRef.current) {
            commitProfile(() => res.profile);
            syncServerSessionProfile();
          }
        } catch (err) {
          if (err instanceof ApiNetworkError && profileRef.current) {
            markPendingGuestSync(true);
            return;
          }
          if (job.seq === carSaveSeqRef.current) {
            throw err;
          }
        }
      }
    } finally {
      carSaveInFlightRef.current = false;
    }
  };

  const handleUnlockItem = async (itemId: string) => {
    const unlockLocally = () => {
      const current = profileRef.current;
      if (!current) return;
      const entry = getCosmeticCatalogEntry(itemId);
      if (!entry) throw new Error('Elemento non valido.');
      if (current.unlockedCosmetics.includes(itemId)) return;
      if (current.coins < entry.price) {
        throw new Error('Monete insufficienti.');
      }
      markPendingGuestSync(true);
      commitProfile((prev) => {
        if (!prev) return prev;
        if (prev.unlockedCosmetics.includes(itemId)) return prev;
        return {
          ...prev,
          coins: Math.max(0, prev.coins - entry.price),
          unlockedCosmetics: [...prev.unlockedCosmetics, itemId],
        };
      });
    };

    if (profileRef.current?.id.startsWith('local_')) {
      unlockLocally();
      return;
    }
    try {
      const res = await api.unlockCosmetic(itemId);
      commitProfile(() => res.profile);
    } catch (err) {
      if (err instanceof ApiNetworkError) {
        unlockLocally();
        return;
      }
      throw err;
    }
  };

  const handleEquipUnlockedItem = async (itemId: string) => {
    const entry = getCosmeticCatalogEntry(itemId);
    if (!entry) return;
    if (entry.category === 'animal') {
      const def = getAnimalDef(entry.value);
      await handleUpdateSkin({ characterId: def.id, bodyColor: def.accentColor });
      return;
    }
    const baseCar = normalizeCarConfig(profileRef.current?.equippedCar);
    const nextCar: CarConfig = { ...baseCar };
    if (entry.category === 'car') nextCar.modelId = entry.value as CarModelId;
    else if (entry.category === 'color') nextCar.bodyColor = entry.value;
    else if (entry.category === 'rim') nextCar.rimColor = entry.value;
    else if (entry.category === 'finish') nextCar.paintFinish = entry.value as CarPaintFinish;
    else if (entry.category === 'wheel') nextCar.wheelId = entry.value as CarWheelId;
    else if (entry.category === 'spoiler') nextCar.spoilerId = entry.value as CarSpoilerId;
    else if (entry.category === 'decal') nextCar.decalId = entry.value as CarDecalId;
    else if (entry.category === 'trail') nextCar.trailId = entry.value as CarTrailId;
    await handleUpdateCar(nextCar);
  };

  const handleCreateRoom = (mode: RoomMode, worldId: WorldId, isPublic: boolean) => {
    soundEngine.unlock();
    mpRef.current?.send({
      type: 'create_room',
      mode,
      worldId,
      isPublic,
      ropeLength: 7.5,
      trackId: getPreferredCircuitTrack(),
    });
  };

  const handleJoinCode = (code: string) => {
    soundEngine.unlock();
    mpRef.current?.send({ type: 'join_code', code: code.toUpperCase() });
  };

  const handleInviteFriend = useCallback(
    (targetPlayerId: string) => {
      soundEngine.unlock();
      if (!wsConnected || !mpRef.current) {
        showToast('Connessione multiplayer non attiva.');
        return;
      }
      mpRef.current.send({
        type: 'invite_friend',
        targetPlayerId,
        createIfNeeded: !room,
        mode: 'carchaos6',
        trackId: getPreferredCircuitTrack(),
      });
    },
    [wsConnected, room],
  );

  const handleRespondLobbyInvite = useCallback((inviteId: string, accept: boolean) => {
    soundEngine.unlock();
    setLobbyInvites((prev) => prev.filter((x) => x.id !== inviteId));
    mpRef.current?.send({ type: 'respond_lobby_invite', inviteId, accept });
  }, []);

  const handleRespondFriendPopup = useCallback(
    async (requestId: string, accept: boolean) => {
      soundEngine.unlock();
      setPopupFriendReqIds((prev) => prev.filter((id) => id !== requestId));
      try {
        await api.respondFriendRequest(requestId, accept);
        await refreshFriends();
        showToast(accept ? 'Amico aggiunto!' : 'Richiesta rifiutata.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Errore gestione richiesta.');
      }
    },
    [refreshFriends, showToast],
  );

  const handleStartTraining = (
    worldId: WorldId = 'circuit',
    mode: GameMode = 'carchaos',
    botCount = 8,
    botDifficulty: BotDifficulty = soloBotDifficulty,
    raceFormat: CarChaosRaceFormat = soloRaceFormat,
    knockoutIntervalSec: CarChaosKnockoutIntervalSec = soloKnockoutInterval,
  ) => {
    soundEngine.unlock();
    setStudioThumbnailsPaused(true);
    setTrackPreviewPaused(true);
    if (profileRef.current?.equippedSkin?.characterId) {
      void preloadAnimalGlb(profileRef.current.equippedSkin.characterId);
    }
    setRewards(null);
    setTrainingConfig({
      worldId,
      mode,
      botCount,
      botDifficulty,
      raceFormat,
      knockoutIntervalSec,
    });
    setScreen('playing');
  };

  const handleTrainingFinish = async (
    worldId: WorldId,
    mode: GameMode,
    finishTimeMs: number,
    won: boolean,
  ) => {
    const applyOfflineReward = () => {
      if (!profileRef.current) return;
      const xpEarned = won ? 35 : 15;
      const coinsEarned = won ? 40 : 15;
      markPendingGuestSync(true);
      commitProfile((prev) => {
        if (!prev) return prev;
        const nextXp = prev.xp + xpEarned;
        const nextLevel = 1 + Math.floor(nextXp / 100);
        const validTime = typeof finishTimeMs === 'number' && finishTimeMs > 1000 ? Math.round(finishTimeMs) : null;
        const prevBest = prev.bestTimes?.[worldId];
        const nextBestTimes =
          validTime && (!prevBest || validTime < prevBest)
            ? { ...(prev.bestTimes || {}), [worldId]: validTime }
            : prev.bestTimes;
        return {
          ...prev,
          xp: nextXp,
          level: nextLevel,
          coins: prev.coins + coinsEarned,
          wins: prev.wins + (won ? 1 : 0),
          matchesPlayed: prev.matchesPlayed + 1,
          bestTimes: nextBestTimes,
        };
      });
      setRewards({ won, xpEarned, coinsEarned });
    };

    if (profileRef.current?.id.startsWith('local_')) {
      applyOfflineReward();
      return;
    }

    try {
      const res = await api.completeTraining(worldId, mode, finishTimeMs, won);
      commitProfile(() => res.profile);
      setRewards({
        won: res.won,
        xpEarned: res.xpEarned,
        coinsEarned: res.coinsEarned,
      });
    } catch {
      applyOfflineReward();
    }
  };

  const handleScaleChange = (next: number) => {
    const clamped = Math.min(1.6, Math.max(0.75, next));
    setControlScale(clamped);
    localStorage.setItem('cc_ctrl_scale', String(clamped));
  };

  const handleDriveControlChange = (next: DriveControlStyle) => {
    setDriveControl(next);
    localStorage.setItem('cc_drive_ctrl', next);
  };

  const handleCarCamScaleChange = (next: number) => {
    const clamped = Math.round(Math.min(1.4, Math.max(0.8, next)) * 100) / 100;
    setCarCamScale(clamped);
    try {
      localStorage.setItem(CAR_CAM_SCALE_KEY, String(clamped));
    } catch {
      // ignore
    }
  };

  const handleSaveLayout = (next: ControlLayout) => {
    setControlLayout(next);
    localStorage.setItem('cc_ctrl_layout', JSON.stringify(next));
    setShowControlEditor(false);
    showToast('Posizione comandi salvata!');
  };

  const bootReady =
    !loadingProfile &&
    Boolean(profile) &&
    bootAssetsReady &&
    (screen !== 'home' || homeSceneReady);

  useEffect(() => {
    if (!bootReady || screen !== 'home' || !profile) return;
    const t = window.setTimeout(() => {
      prewarmGarageThumbnails(
        profile.equippedSkin?.characterId,
        profile.equippedCar?.modelId,
      );
    }, 280);
    return () => window.clearTimeout(t);
  }, [bootReady, screen, profile?.id]);

  useEffect(() => {
    if (!bootReady || !bootOverlayMounted) return;
    const t = window.setTimeout(() => {
      setBootOverlayMounted(false);
    }, 260);
    return () => clearTimeout(t);
  }, [bootReady, bootOverlayMounted]);

  if (loadingProfile || !profile) {
    return (
      <CanvasErrorBoundary>
        <BootLoading3D />
      </CanvasErrorBoundary>
    );
  }

  const equippedAnimal = getAnimalDef(profile.equippedSkin?.characterId);
  const passPoints = getBattlePassPoints(profile);
  const claimedSet = new Set(profile.claimedPassTiers || []);
  const claimableCount = BATTLE_PASS_TIERS.filter(
    (t) => passPoints >= t.pointsRequired && !claimedSet.has(t.tier),
  ).length;
  const nextTier =
    BATTLE_PASS_TIERS.find((t) => passPoints < t.pointsRequired) ||
    BATTLE_PASS_TIERS[BATTLE_PASS_TIERS.length - 1];
  const passPct = Math.min(
    100,
    Math.round((passPoints / Math.max(1, nextTier.pointsRequired)) * 100),
  );

  return (
    <div className="w-full h-full relative overflow-hidden bg-[#0B2268] text-white">
      {bootOverlayMounted && (
        <CanvasErrorBoundary onError={() => setBootOverlayMounted(false)}>
          <BootLoading3D exiting={bootReady} />
        </CanvasErrorBoundary>
      )}
      {/* Compact Right-Side Slide-In Notifications (Lobby Invites, Friend Requests, App Updates & Notices) */}
      {(toastQueue.length > 0 ||
        (screen !== 'playing' &&
          (lobbyInvites.length > 0 ||
            popupFriendReqIds.length > 0 ||
            (updater.isNativeApk && updater.updateAvailable && !updater.dismissedBanner)))) && (
        <div className="fixed top-12 sm:top-14 right-2 sm:right-4 z-[65] flex flex-col items-end gap-2 pointer-events-none w-[min(78vw,300px)] sm:w-[300px]">
          {/* Native APK Update Banner (Install Over Existing App Without Uninstalling) */}
          {screen !== 'playing' && updater.isNativeApk && updater.updateAvailable && !updater.dismissedBanner && (
            <div className="pointer-events-auto notify-slide-in w-full game-panel rounded-2xl p-2.5 border-2 border-cyan-300 shadow-[0_5px_0_#07153D] flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-display text-xs font-extrabold text-amber-300 text-stroke-sm flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                    <span>
                      Nuovo APK VELTRIX {updater.remoteVersion ? `v${updater.remoteVersion}` : 'pronto'}!
                    </span>
                  </p>
                  <p className="text-[10.5px] font-bold text-sky-100 leading-snug mt-0.5">
                    Scarica e installa il nuovo APK sopra quello attuale senza disinstallare: i tuoi dati restano salvati.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={updater.dismissBanner}
                  className="text-sky-200/80 hover:text-white shrink-0"
                  aria-label="Chiudi avviso aggiornamento APK"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.6]" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={updater.updating}
                  onClick={() => void updater.applyUpdate()}
                  className="game-btn game-btn-green flex-1 py-1.5 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1 disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 stroke-[2.8]" />
                  <span>{updater.updating ? 'Download...' : 'Scarica APK'}</span>
                </button>
                <button
                  type="button"
                  onClick={updater.dismissBanner}
                  className="game-btn game-btn-blue px-3 py-1.5 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm"
                >
                  Dopo
                </button>
              </div>
            </div>
          )}
          {/* Incoming Private Lobby Invite Popups */}
          {screen !== 'playing' &&
            lobbyInvites.slice(0, 2).map((inv) => (
              <div
                key={`inv_${inv.id}`}
                className="pointer-events-auto notify-slide-in w-full game-panel rounded-2xl p-2 sm:p-2.5 border-2 border-amber-300 shadow-[0_5px_0_#07153D] flex flex-col gap-2"
              >
                <div className="flex items-center gap-2">
                  <SkinAvatar
                    skin={inv.fromSkin}
                    online
                    showStatusDot
                    sizeClass="w-9 h-9"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-xs font-extrabold truncate text-white text-stroke-sm">
                      {inv.fromUsername} ti invita in stanza!
                    </p>
                    <div className="flex items-center gap-2 text-[10px] font-bold text-sky-200">
                      <span className="text-amber-300 font-mono-num font-extrabold">
                        Lobby #{inv.roomCode}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-yellow-300 font-mono-num">
                        <Trophy className="w-3 h-3" /> {inv.fromWins}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleRespondLobbyInvite(inv.id, true)}
                    className="game-btn game-btn-green flex-1 py-1 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Accetta</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondLobbyInvite(inv.id, false)}
                    className="game-btn game-btn-red flex-1 py-1 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1"
                  >
                    <X className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Rifiuta</span>
                  </button>
                </div>
              </div>
            ))}

          {/* Incoming Friend Request Popups */}
          {screen !== 'playing' &&
            friendsState.incomingRequests
              .filter((r) => popupFriendReqIds.includes(r.id))
              .slice(0, 2)
              .map((req) => (
                <div
                  key={`fr_${req.id}`}
                  className="pointer-events-auto notify-slide-in w-full game-panel rounded-2xl p-2 sm:p-2.5 border-2 border-emerald-400 shadow-[0_5px_0_#07153D] flex flex-col gap-2"
                >
                  <div className="flex items-center gap-2">
                    <SkinAvatar
                      skin={req.equippedSkin}
                      online={req.online}
                      showStatusDot
                      sizeClass="w-9 h-9"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-xs font-extrabold truncate text-white text-stroke-sm flex items-center gap-1">
                        <UserPlus className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                        <span className="truncate">{req.username}</span>
                      </p>
                      <p className="text-[10px] font-bold text-sky-200">
                        Richiesta di amicizia
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleRespondFriendPopup(req.id, true)}
                      className="game-btn game-btn-green flex-1 py-1 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Accetta</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRespondFriendPopup(req.id, false)}
                      className="game-btn game-btn-red flex-1 py-1 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm flex items-center justify-center gap-1"
                    >
                      <X className="w-3.5 h-3.5 stroke-[3]" />
                      <span>Rifiuta</span>
                    </button>
                  </div>
                </div>
              ))}

          {/* Compact Right-Side System / Request / Action Notifications */}
          {toastQueue.map((item) => (
            <div
              key={item.id}
              className="pointer-events-auto notify-slide-in max-w-full game-panel rounded-xl px-3 py-2 border-2 border-sky-300/80 shadow-[0_4px_0_#07153D] flex items-center gap-2"
            >
              <Bell className="w-4 h-4 text-amber-300 shrink-0" />
              <span className="font-display text-[11px] sm:text-xs font-extrabold text-white text-stroke-sm leading-snug break-words flex-1">
                {item.message}
              </span>
              <button
                type="button"
                onClick={() => dismissToast(item.id)}
                className="text-sky-200/80 hover:text-white shrink-0"
                aria-label="Chiudi notifica"
              >
                <X className="w-3.5 h-3.5 stroke-[2.6]" />
              </button>
            </div>
          ))}
        </div>
      )}

      {screen === 'friends' && (
        <FriendsScreen
          wsConnected={wsConnected}
          serverWaking={serverWaking}
          isLocalOfflineProfile={profile.id.startsWith('local_')}
          friends={friendsState.friends}
          incomingRequests={friendsState.incomingRequests}
          outgoingRequests={friendsState.outgoingRequests}
          lobbyInvites={lobbyInvites}
          currentRoom={room}
          loading={friendsLoading}
          onRefreshFriends={refreshFriends}
          onRetryConnect={() => void wakeAndReconnect()}
          onInviteFriend={handleInviteFriend}
          onRespondLobbyInvite={handleRespondLobbyInvite}
          onNotice={showToast}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'customize' && (
        <CustomizeView
          profile={profile}
          quality={quality}
          onUpdateSkin={handleUpdateSkin}
          onUpdateCar={handleUpdateCar}
          onUnlockItem={handleUnlockItem}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'battlepass' && (
        <BattlePassScreen
          profile={profile}
          onProfileChange={(p, offline) => {
            if (offline) {
              markPendingGuestSync(true);
            }
            commitProfile(() => p);
          }}
          onEquipItem={handleEquipUnlockedItem}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'play' && (
        <PlayHubScreen
          wsConnected={wsConnected}
          onCreateRoom={handleCreateRoom}
          onJoinCode={handleJoinCode}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'maps' && (
        <MapSelectScreen
          selectedTrack={soloTrack}
          withBots={soloWithBots}
          botCount={soloBotCount}
          botDifficulty={soloBotDifficulty}
          raceFormat={soloRaceFormat}
          knockoutIntervalSec={soloKnockoutInterval}
          onChangeTrack={(trackId) => {
            setSoloTrack(trackId);
            setPreferredCircuitTrack(trackId);
          }}
          onChangeWithBots={(withBots) => setSoloWithBots(withBots)}
          onChangeBotCount={(cnt) => setSoloBotCount(cnt)}
          onChangeBotDifficulty={(diff) => {
            setSoloBotDifficulty(diff);
            localStorage.setItem('cc_solo_bot_diff', diff);
          }}
          onChangeRaceFormat={(fmt) => {
            setSoloRaceFormat(fmt);
            localStorage.setItem('cc_solo_fmt', fmt);
          }}
          onChangeKnockoutInterval={(sec) => setSoloKnockoutInterval(sec)}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'profile' && (
        <ProfileScreen
          profile={profile}
          quality={quality}
          onUpdateName={handleUpdateName}
          onProfileChange={(p, newToken) => {
            if (newToken) {
              setStoredToken(newToken);
              markPendingGuestSync(false);
            }
            commitProfile(() => p);
            syncServerSessionProfile();
          }}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'settings' && (
        <SettingsScreen
          quality={quality}
          controlScale={controlScale}
          driveControl={driveControl}
          carCamScale={carCamScale}
          updater={updater}
          onQualityChange={(q) => {
            setQuality(q);
            localStorage.setItem('cc_quality', q);
          }}
          onControlScaleChange={handleScaleChange}
          onDriveControlChange={handleDriveControlChange}
          onCarCamScaleChange={handleCarCamScaleChange}
          onOpenControlEditor={() => setShowControlEditor(true)}
          onBack={() => setScreen('home')}
        />
      )}

      {screen === 'lobby' && room && (
        <LobbyView
          room={room}
          localPlayerId={profile.id}
          profileCar={profile.equippedCar}
          profileSkin={profile.equippedSkin}
          coins={profile.coins}
          unlockedCosmetics={profile.unlockedCosmetics}
          quality={quality}
          friends={friendsState.friends}
          wsConnected={wsConnected}
          onInviteFriend={handleInviteFriend}
          onUpdateCar={handleUpdateCar}
          onUpdateSkin={handleUpdateSkin}
          onUnlockItem={handleUnlockItem}
          onSelectTeam={(teamId) => mpRef.current?.send({ type: 'select_team', teamId })}
          onUpdateConfig={(patch) => mpRef.current?.send({ type: 'update_room_config', ...patch })}
          onToggleReady={() => mpRef.current?.send({ type: 'toggle_ready' })}
          onStartMatch={() => mpRef.current?.send({ type: 'start_match' })}
          onLeave={() => mpRef.current?.send({ type: 'leave_room' })}
        />
      )}

      {screen === 'playing' && (trainingConfig || matchInitialSnap) && (
        <GameView
          mode={trainingConfig ? trainingConfig.mode : matchInitialSnap!.mode}
          worldId={trainingConfig ? trainingConfig.worldId : matchInitialSnap!.worldId}
          botCount={trainingConfig?.botCount ?? 8}
          botDifficulty={trainingConfig?.botDifficulty ?? soloBotDifficulty}
          raceFormat={trainingConfig?.raceFormat ?? soloRaceFormat}
          knockoutIntervalSec={trainingConfig?.knockoutIntervalSec ?? soloKnockoutInterval}
          localPlayerId={profile.id}
          username={profile.username}
          skin={profile.equippedSkin}
          carConfig={profile.equippedCar}
          quality={quality}
          controlScale={controlScale}
          controlLayout={controlLayout}
          driveControl={driveControl}
          carCamScale={carCamScale}
          initialSnapshot={matchInitialSnap}
          matchSync={matchSync}
          subscribeSnapshot={subscribeMatchSnapshot}
          onMatchSceneReady={handleMatchSceneReady}
          onSkipIntro={handleSkipIntro}
          isHost={room?.hostId === profile.id}
          rewards={rewards}
          onQualityChange={(q) => {
            setQuality(q);
            localStorage.setItem('cc_quality', q);
          }}
          onControlScaleChange={handleScaleChange}
          onDriveControlChange={handleDriveControlChange}
          onCarCamScaleChange={handleCarCamScaleChange}
          onOpenControlEditor={() => setShowControlEditor(true)}
          onSendInput={handleSendMatchInput}
          getNetworkRttMs={getNetworkRttMs}
          onTrainingFinish={handleTrainingFinish}
          onReturnLobby={() => mpRef.current?.send({ type: 'return_lobby' })}
          onExitToMenu={() => {
            soundEngine.stopCarEngine();
            soundEngine.startMenuMusic();
            if (room) mpRef.current?.send({ type: 'leave_room' });
            setTrainingConfig(null);
            setMatchInitialSnap(null);
            setMatchSync(null);
            setScreen('home');
          }}
        />
      )}

      {screen === 'home' && (
        <div className="relative w-full h-full overflow-hidden">
          {/* Interactive Car + Seated Driver Sunset 3D Stage */}
          <CanvasErrorBoundary onError={() => setHomeSceneReady(true)}>
            <LobbyPanorama3D
              skin={profile.equippedSkin}
              carConfig={profile.equippedCar}
              quality={quality}
              onReady={() => setHomeSceneReady(true)}
            />
          </CanvasErrorBoundary>

          {/* Clean Adaptive Mobile HUD Overlay */}
          <div className="pointer-events-none relative z-10 w-full h-full flex flex-col justify-between px-safe pt-safe pb-safe">
            {/* Floating Top Icons Only (NO background bar strip, NO title) */}
            <div className="px-2 sm:px-5 pt-0.5 sm:pt-1 flex items-center justify-between gap-1.5 sm:gap-2">
              {/* Top-Left Floating Profile Badge */}
              <button
                type="button"
                onClick={() => setScreen('profile')}
                className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 bg-[#06133A]/90 border-2 border-[#38BDF8]/80 rounded-xl px-2 py-1 shadow-[0_3px_0_#07153D] active:translate-y-0.5 transition-transform min-w-0 max-w-[48vw]"
              >
                <div
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border-2 border-[#07153D] flex items-center justify-center font-display text-[11px] font-extrabold text-white text-stroke-sm shrink-0"
                  style={{ backgroundColor: equippedAnimal.accentColor }}
                >
                  {equippedAnimal.name.slice(0, 2).toUpperCase()}
                </div>

                <div className="text-left leading-none min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="font-display text-xs sm:text-sm font-extrabold truncate max-w-[88px] sm:max-w-[140px] text-stroke-sm">
                      {profile.username}
                    </span>
                    <Pencil className="w-3 h-3 text-sky-300 shrink-0" />
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono-num font-extrabold text-amber-300">
                    <span>Lv.{profile.level}</span>
                    <span className="text-sky-300/70">·</span>
                    <span className="text-sky-100 truncate">
                      {equippedAnimal.name.split(' ')[0]}
                    </span>
                  </div>
                </div>
              </button>

              {/* Top-Right Floating Coins, Wins & Backgroundless Settings Icon */}
              <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <div className="game-badge-dark rounded-full px-2 sm:px-3 py-1 flex items-center gap-1 sm:gap-1.5">
                  <Coins className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400 shrink-0" />
                  <span className="font-mono-num text-xs sm:text-sm font-extrabold">
                    {profile.coins}
                  </span>
                </div>

                <div className="game-badge-dark rounded-full px-2.5 sm:px-3 py-1 hidden min-[400px]:flex items-center gap-1.5">
                  <Trophy className="w-4 h-4 text-yellow-300 shrink-0" />
                  <span className="font-mono-num text-xs sm:text-sm font-extrabold">
                    {profile.wins}
                  </span>
                </div>

                {!pwa.isInstalled && pwa.isInstallable && (
                  <button
                    type="button"
                    onClick={() => pwa.install()}
                    className="game-btn game-btn-green w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center"
                    aria-label="Installa App"
                  >
                    <Download className="w-4 h-4 stroke-[2.8]" />
                  </button>
                )}

                {!pwa.isInstalled && pwa.isIOS && (
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(true)}
                    className="game-btn game-btn-cyan px-2 h-8 sm:h-9 rounded-xl font-display text-xs font-extrabold text-stroke-sm"
                  >
                    iOS
                  </button>
                )}

                {/* Pure Settings Gear Icon (No Background Box) */}
                <button
                  type="button"
                  onClick={() => setScreen('settings')}
                  className="w-9 h-9 sm:w-10 sm:h-10 bg-transparent border-0 shadow-none flex items-center justify-center active:scale-90 transition-transform"
                  aria-label="Impostazioni"
                >
                  <Settings className="w-6 h-6 sm:w-7 sm:h-7 text-white drop-shadow-[0_2px_2px_rgba(7,21,61,0.95)] stroke-[2.5]" />
                </button>
              </div>
            </div>

            {/* Left-Middle Vertically Centered Stack: Amici ABOVE Armadietto */}
            <div className="pointer-events-auto absolute left-[max(0.5rem,env(safe-area-inset-left))] sm:left-[max(1.25rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 z-20 flex flex-col items-start gap-2 sm:gap-3 compact-h:gap-1.5">
              {/* Square Amici Button (TOP) */}
              <button
                type="button"
                onClick={() => setScreen('friends')}
                className="relative game-btn game-btn-green w-[74px] h-[74px] sm:w-[88px] sm:h-[88px] compact-h:w-[58px] compact-h:h-[58px] rounded-2xl p-1.5 flex flex-col items-center justify-center gap-1 sm:gap-1.5 shrink-0"
                aria-label="Amici"
              >
                {(friendsState.incomingRequests.length + lobbyInvites.length) > 0 && (
                  <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-full bg-rose-500 border-2 border-[#07153D] font-mono-num text-[10px] font-extrabold text-white shadow-[0_2px_0_#07153D]">
                    {friendsState.incomingRequests.length + lobbyInvites.length}
                  </span>
                )}
                <Users className="w-7 h-7 sm:w-9 sm:h-9 compact-h:w-5 compact-h:h-5 text-white drop-shadow-[0_2px_0_#07153D] shrink-0 stroke-[2.4]" />
                <span className="font-display text-[9px] sm:text-[10.5px] compact-h:text-[8px] font-extrabold uppercase tracking-tight text-stroke-sm leading-none whitespace-nowrap">
                  Amici
                </span>
              </button>

              {/* Square Armadietto Button (BELOW Amici) */}
              <button
                type="button"
                onClick={() => setScreen('customize')}
                className="game-btn game-btn-cyan w-[74px] h-[74px] sm:w-[88px] sm:h-[88px] compact-h:w-[58px] compact-h:h-[58px] rounded-2xl p-1.5 flex flex-col items-center justify-center gap-1 sm:gap-1.5 shrink-0"
                aria-label="Armadietto"
              >
                <Shirt className="w-7 h-7 sm:w-9 sm:h-9 compact-h:w-5 compact-h:h-5 text-white drop-shadow-[0_2px_0_#07153D] shrink-0 stroke-[2.4]" />
                <span className="font-display text-[9px] sm:text-[10.5px] compact-h:text-[8px] font-extrabold uppercase tracking-tight text-stroke-sm leading-none whitespace-nowrap">
                  Armadietto
                </span>
              </button>
            </div>

            {/* Right-Middle Vertically Centered: Lobby Privata (styled identically to Amici / Armadietto) */}
            <div className="pointer-events-auto absolute right-[max(0.5rem,env(safe-area-inset-right))] sm:right-[max(1.25rem,env(safe-area-inset-right))] top-1/2 -translate-y-1/2 z-20 flex flex-col items-end">
              <button
                type="button"
                onClick={() => {
                  soundEngine.unlock();
                  setScreen('play');
                }}
                className="game-btn game-btn-blue w-[74px] h-[74px] sm:w-[88px] sm:h-[88px] compact-h:w-[58px] compact-h:h-[58px] rounded-2xl p-1.5 flex flex-col items-center justify-center gap-1 sm:gap-1.5 shrink-0"
                aria-label="Lobby Privata"
              >
                <Lock className="w-7 h-7 sm:w-9 sm:h-9 compact-h:w-5 compact-h:h-5 text-white drop-shadow-[0_2px_0_#07153D] shrink-0 stroke-[2.4]" />
                <span className="font-display text-[8px] sm:text-[9.5px] compact-h:text-[7px] font-extrabold uppercase tracking-tighter text-stroke-sm leading-none whitespace-nowrap">
                  Lobby Privata
                </span>
              </button>
            </div>

            {/* Bottom Corners: Left (Battle Pass) & Right (Tall Map Button + Spacing + GIOCA) */}
            <div className="mt-auto px-2 sm:px-5 pb-1.5 sm:pb-3 compact-h:pb-1 flex items-end justify-between gap-2 sm:gap-4">
              {/* Bottom-Left: Battle Pass Widget */}
              <div className="pointer-events-auto flex flex-col items-start min-w-0 max-w-[49vw]">

                {/* Battle Pass Widget */}
                <button
                  type="button"
                  onClick={() => setScreen('battlepass')}
                  className="relative game-panel rounded-2xl px-2 min-[380px]:px-2.5 sm:px-3 py-1.5 sm:py-2 w-[clamp(134px,42vw,210px)] text-left active:scale-[0.98] transition-transform"
                >
                  {claimableCount > 0 && (
                    <span className="absolute -top-2 -right-2 px-1.5 py-0.5 rounded-full bg-emerald-400 border-2 border-[#07153D] font-mono-num text-[10px] font-extrabold text-[#07153D] shadow-[0_2px_0_#07153D]">
                      {claimableCount}!
                    </span>
                  )}

                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1 font-display text-[11px] sm:text-sm font-extrabold uppercase text-sky-200 text-stroke-sm whitespace-nowrap">
                      <Award className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 shrink-0" />
                      Battle Pass
                    </span>
                    <span className="font-mono-num text-[10px] sm:text-xs font-extrabold text-white">
                      {passPoints}/{nextTier.pointsRequired}
                    </span>
                  </div>

                  <div className="mt-1 sm:mt-1.5 h-2 sm:h-2.5 w-full rounded-full bg-[#06133A] border border-[#07153D] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-400 to-amber-300 rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(8, passPct)}%` }}
                    />
                  </div>
                </button>
              </div>

              {/* Bottom-Right Stack: Tall Full-Bleed Map Preview Button -> Gap -> Hero GIOCA */}
              <div className="pointer-events-auto flex flex-col items-end gap-3 sm:gap-4 compact-h:gap-2 shrink-0">
                {/* Tall Rectangular Map Button with Full-Background Track Photo & Bottom Info */}
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    setScreen('maps');
                  }}
                  style={{ background: CIRCUIT_TRACK_META[soloTrack].gradient }}
                  className="group relative rounded-2xl overflow-hidden border-[2.5px] border-[#07153D] shadow-[0_5px_0_#07153D] active:translate-y-0.5 transition-all hover:brightness-105 w-[184px] sm:w-[244px] compact-h:w-[172px] h-[94px] sm:h-[126px] compact-h:h-[68px] text-left shrink-0"
                  aria-label="Scegli mappa e bot"
                >
                  <TrackPreviewImage
                    trackId={soloTrack}
                    alt={CIRCUIT_TRACK_META[soloTrack].name}
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#06133A]/95 via-[#06133A]/35 to-transparent" />
                  <div className="absolute bottom-0 left-0 right-0 px-2.5 sm:px-3 py-1.5 sm:py-2 compact-h:py-1 leading-tight">
                    <p className="font-display text-xs sm:text-sm compact-h:text-[10.5px] font-extrabold text-white text-stroke-sm truncate">
                      {CIRCUIT_TRACK_META[soloTrack].name}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-[10px] sm:text-[11px] compact-h:text-[8.5px] font-extrabold uppercase text-amber-300 truncate">
                      {soloWithBots ? (
                        <>
                          <Bot className="w-3 h-3 shrink-0" />
                          <span>
                            Con {soloBotCount} Bot ·{' '}
                            {soloBotDifficulty === 'easy'
                              ? 'Facile'
                              : soloBotDifficulty === 'hard'
                                ? 'Difficile'
                                : 'Media'}
                            {soloRaceFormat === 'knockout' ? ` · KO ${soloKnockoutInterval}s` : ''}
                          </span>
                        </>
                      ) : (
                        <>
                          <User className="w-3 h-3 text-cyan-300 shrink-0" />
                          <span className="text-cyan-300">Da Solo</span>
                        </>
                      )}
                    </p>
                  </div>
                </button>

                {/* Hero GIOCA Button */}
                <button
                  type="button"
                  onClick={() =>
                    handleStartTraining(
                      'circuit',
                      soloWithBots ? 'carchaos' : 'solo_no_bots',
                      soloWithBots ? soloBotCount : 0,
                      soloBotDifficulty,
                      soloWithBots ? soloRaceFormat : 'standard',
                      soloKnockoutInterval,
                    )
                  }
                  className="game-btn game-btn-yellow rounded-2xl px-8 sm:px-12 py-3.5 sm:py-4.5 compact-h:py-2.5 min-w-[184px] sm:min-w-[244px] compact-h:min-w-[172px] font-display text-xl sm:text-3xl compact-h:text-lg font-extrabold uppercase tracking-wider text-stroke-md flex items-center justify-center shrink-0"
                >
                  <span>GIOCA</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Drag-and-Drop Touch Control Layout Editor */}
      {showControlEditor && (
        <ControlLayoutEditor
          layout={controlLayout}
          scale={controlScale}
          driveControl={driveControl}
          onChangeScale={handleScaleChange}
          onSave={handleSaveLayout}
          onClose={() => setShowControlEditor(false)}
        />
      )}

      {/* iOS Safari Install Guide */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-[360px] game-panel rounded-2xl overflow-hidden">
            <div className="game-panel-header px-4 py-2.5 text-center">
              <h3 className="font-display text-lg font-extrabold uppercase text-stroke-sm">
                Installa su iOS
              </h3>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-sm font-bold text-white leading-relaxed">
                1. Tocca <strong>Condividi</strong> in Safari.
                <br />
                2. Tocca <strong>Aggiungi alla schermata Home</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="game-btn game-btn-yellow w-full py-2.5 rounded-xl font-display font-extrabold text-sm uppercase text-stroke-sm"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Mobile Landscape Default Prompt when opened in portrait */}
      {landscape.shouldPromptRotate && (
        <div className="fixed inset-0 z-[120] game-backdrop flex flex-col items-center justify-center p-6 text-center">
          <div className="w-full max-w-[340px] game-panel rounded-2xl overflow-hidden">
            <div className="game-panel-header px-4 py-2.5 flex items-center justify-center gap-2">
              <RotateCw className="w-4 h-4 text-amber-300" />
              <h3 className="font-display text-base font-extrabold uppercase tracking-wide text-stroke-sm">
                Schermo Orizzontale
              </h3>
            </div>
            <div className="p-5 flex flex-col items-center gap-3.5">
              <div className="w-16 h-16 rounded-2xl bg-[#06133A] border-2 border-[#38BDF8]/60 flex items-center justify-center shadow-[0_3px_0_#07153D]">
                <Smartphone className="w-9 h-9 text-amber-300 rotate-90 transition-transform" />
              </div>
              <p className="text-sm font-bold text-sky-100 leading-snug">
                Ruota il dispositivo in orizzontale per visualizzare correttamente piste, comandi e garage.
              </p>
              {landscape.canLockFullscreen && (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    void landscape.enterLandscapeMode();
                  }}
                  className="game-btn game-btn-yellow w-full py-2.5 px-4 rounded-xl font-display font-extrabold text-sm uppercase tracking-wide text-stroke-sm flex items-center justify-center gap-2"
                >
                  <RotateCw className="w-4 h-4 stroke-[2.8]" />
                  <span>Attiva Orizzontale</span>
                </button>
              )}
              <button
                type="button"
                onClick={landscape.dismiss}
                className="text-xs font-extrabold uppercase tracking-wide text-sky-300/80 hover:text-white py-1"
              >
                Continua comunque
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
