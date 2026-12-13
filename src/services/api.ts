import {
  createCarChaosWireCache,
  decodeCarChaosWireSnapshot,
  updateWireCacheFromSnapshot,
} from '../shared/carChaosNet.ts';
import { decodeNetFrame, encodeInputPacket } from '../shared/netcode.ts';
import {
  CarConfig,
  CarRarity,
  CharacterSkin,
  CosmeticCategory,
  FriendSearchResult,
  FriendsStateSnapshot,
  GameMode,
  LeaderboardEntry,
  LobbyInviteEntry,
  MatchSnapshot,
  PlayerInput,
  PlayerProfile,
  RoomState,
  RoomSummary,
  WorldId,
} from '../shared/types.ts';

const TOKEN_KEY = 'chained_chaos_token';
const SERVER_URL_KEY = 'veltrix_server_url';
const LEGACY_SERVER_URL_KEY = 'zoox_server_url';

export function getConfiguredServerUrl(): string {
  try {
    return (
      localStorage.getItem(SERVER_URL_KEY) ||
      localStorage.getItem(LEGACY_SERVER_URL_KEY) ||
      ''
    )
      .trim()
      .replace(/\/$/, '');
  } catch {
    return '';
  }
}

export function setConfiguredServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/$/, '');
    if (clean) {
      localStorage.setItem(SERVER_URL_KEY, clean);
      localStorage.removeItem(LEGACY_SERVER_URL_KEY);
    } else {
      localStorage.removeItem(SERVER_URL_KEY);
      localStorage.removeItem(LEGACY_SERVER_URL_KEY);
    }
  } catch {
    // ignore
  }
}

export const DEFAULT_APK_SERVER_URL = 'https://zooxgtp.onrender.com';

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const { protocol, hostname, port } = window.location;
  // Capacitor Android/iOS serves from https://localhost or capacitor://localhost without a port
  return (
    (protocol === 'capacitor:' || hostname === 'localhost') &&
    !port &&
    typeof (window as unknown as { Capacitor?: unknown }).Capacitor !== 'undefined'
  );
}

function getHttpBase(): string {
  const custom = getConfiguredServerUrl();
  if (custom) return custom;
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SERVER_URL;
  if (envUrl) return envUrl.replace(/\/$/, '');
  if (isCapacitorNative()) return DEFAULT_APK_SERVER_URL;
  return '';
}

function getWsUrl(): string {
  const base = getHttpBase();
  if (base) {
    return base.replace(/^http/i, 'ws') + '/ws';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export interface AppVersionInfo {
  appName: string;
  packageId: string;
  version: string;
  buildId: string;
  isDev?: boolean;
  apkUrl?: string | null;
  releaseNotes?: string;
}

export async function fetchAppVersion(): Promise<AppVersionInfo | null> {
  const base = getHttpBase();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${base}/api/app-version`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<AppVersionInfo>;
    if (!data || typeof data.version !== 'string') return null;
    return {
      appName: data.appName || 'VELTRIX',
      packageId: data.packageId || 'com.VELTRIX.com',
      version: data.version,
      buildId: data.buildId || data.version,
      isDev: Boolean(data.isDev),
      apkUrl: typeof data.apkUrl === 'string' ? data.apkUrl : null,
      releaseNotes: typeof data.releaseNotes === 'string' ? data.releaseNotes : '',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function getActiveServerInfo(): { url: string; label: string; isCustom: boolean } {
  const custom = getConfiguredServerUrl();
  if (custom) {
    try {
      return { url: custom, label: new URL(custom).host, isCustom: true };
    } catch {
      return { url: custom, label: custom, isCustom: true };
    }
  }
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SERVER_URL;
  if (envUrl) {
    const clean = envUrl.replace(/\/$/, '');
    try {
      return { url: clean, label: new URL(clean).host, isCustom: true };
    } catch {
      return { url: clean, label: clean, isCustom: true };
    }
  }
  if (isCapacitorNative()) {
    try {
      return { url: DEFAULT_APK_SERVER_URL, label: new URL(DEFAULT_APK_SERVER_URL).host, isCustom: false };
    } catch {
      return { url: DEFAULT_APK_SERVER_URL, label: DEFAULT_APK_SERVER_URL, isCustom: false };
    }
  }
  const host = typeof window !== 'undefined' ? window.location.host : 'locale';
  return { url: '', label: host || 'locale', isCustom: false };
}

export function getStoredToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

export class ApiNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiNetworkError';
  }
}

export class ApiHttpError extends Error {
  public status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
    this.status = status;
  }
}

export interface GuestRestorePayload {
  username?: string;
  level?: number;
  xp?: number;
  coins?: number;
  wins?: number;
  matchesPlayed?: number;
  revives?: number;
  bestTimes?: Partial<Record<WorldId, number>>;
  unlockedCosmetics?: string[];
  claimedPassTiers?: number[];
  equippedSkin?: Partial<CharacterSkin>;
  equippedCar?: Partial<CarConfig>;
}

export function isLocalNativeWithoutServer(): boolean {
  return false;
}

const CACHED_PROFILE_STORAGE_KEY = 'cc_cached_profile';

let autoSessionRecoveredListener: ((profile: PlayerProfile, token: string) => void) | null = null;
let inFlightGuestRecovery: Promise<string> | null = null;

export function setAutoSessionRecoveredListener(
  fn: ((profile: PlayerProfile, token: string) => void) | null,
): void {
  autoSessionRecoveredListener = fn;
}

function readCachedRestorePayload(): { username?: string; restoreProfile?: GuestRestorePayload } {
  try {
    const raw = localStorage.getItem(CACHED_PROFILE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      username: typeof parsed.username === 'string' ? parsed.username : undefined,
      restoreProfile: {
        username: parsed.username,
        level: parsed.level,
        xp: parsed.xp,
        coins: parsed.coins,
        wins: parsed.wins,
        matchesPlayed: parsed.matchesPlayed,
        revives: parsed.revives,
        bestTimes: parsed.bestTimes,
        unlockedCosmetics: parsed.unlockedCosmetics,
        claimedPassTiers: parsed.claimedPassTiers,
        equippedSkin: parsed.equippedSkin,
        equippedCar: parsed.equippedCar,
      },
    };
  } catch {
    return {};
  }
}

export async function recoverGuestSession(timeoutMs = 15000): Promise<string> {
  if (inFlightGuestRecovery) return inFlightGuestRecovery;
  inFlightGuestRecovery = (async () => {
    if (isLocalNativeWithoutServer()) {
      throw new ApiNetworkError('Server remoto non configurato per APK.');
    }
    const { username, restoreProfile } = readCachedRestorePayload();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${getHttpBase()}/api/auth/guest`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, restoreProfile }),
      });
      if (!res.ok) {
        throw new ApiHttpError(res.status, 'Errore connessione ospite.');
      }
      const data = (await res.json()) as { profile: PlayerProfile; token: string };
      setStoredToken(data.token);
      try {
        localStorage.setItem(CACHED_PROFILE_STORAGE_KEY, JSON.stringify(data.profile));
      } catch {
        // ignore
      }
      autoSessionRecoveredListener?.(data.profile, data.token);
      return data.token;
    } finally {
      window.clearTimeout(timer);
      inFlightGuestRecovery = null;
    }
  })();
  return inFlightGuestRecovery;
}

let inFlightWake: Promise<boolean> | null = null;

export async function pingHealth(timeoutMs = 8000): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getHttpBase()}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function wakeServer(maxWaitMs = 75000): Promise<boolean> {
  if (inFlightWake) return inFlightWake;
  inFlightWake = (async () => {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return false;
      }
      const remaining = deadline - Date.now();
      const attemptTimeout = Math.min(35000, Math.max(4000, remaining));
      const ok = await pingHealth(attemptTimeout);
      if (ok) return true;
      if (Date.now() >= deadline) break;
      await new Promise((r) => window.setTimeout(r, 2000));
    }
    return false;
  })().finally(() => {
    inFlightWake = null;
  });
  return inFlightWake;
}

async function apiFetch<T>(
  path: string,
  opts: ApiFetchOptions = {},
  _retried = false,
): Promise<T> {
  if (isLocalNativeWithoutServer()) {
    throw new ApiNetworkError('Server remoto non configurato per APK.');
  }

  const isAuthEndpoint = path.startsWith('/api/auth/');
  const isPublicEndpoint = path.startsWith('/api/leaderboards') || path.startsWith('/api/rooms');
  let token = getStoredToken();
  if (!token && !isAuthEndpoint && !isPublicEndpoint) {
    try {
      token = await recoverGuestSession(opts.timeoutMs ?? 5000);
    } catch {
      // fall through so standard network error handling applies
    }
  }

  const { timeoutMs = 8000, ...fetchOpts } = opts;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${getHttpBase()}${path}`, {
      ...fetchOpts,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(fetchOpts.headers || {}),
      },
    });
  } catch (err) {
    window.clearTimeout(timer);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiNetworkError('Timeout connessione al server.');
    }
    throw new ApiNetworkError('Impossibile contattare il server.');
  }
  window.clearTimeout(timer);

  const rawText = await res.text();
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new ApiNetworkError('Risposta non valida dal server.');
    }
  }

  if (
    !res.ok &&
    !_retried &&
    !isAuthEndpoint &&
    (res.status === 401 || data.code === 'session_refresh_needed')
  ) {
    try {
      await recoverGuestSession(timeoutMs);
      return await apiFetch<T>(path, opts, true);
    } catch {
      // ignore and surface below if recovery failed
    }
  }

  if (!res.ok) {
    throw new ApiHttpError(
      res.status,
      typeof data.error === 'string' ? data.error : 'Errore di rete.',
    );
  }
  return data as T;
}

export const api = {
  createGuest: (
    username?: string,
    restoreOrTimeout?: GuestRestorePayload | number,
    timeoutMs = 5000,
  ) => {
    const resolvedTimeout = typeof restoreOrTimeout === 'number' ? restoreOrTimeout : timeoutMs;
    const restoreProfile =
      restoreOrTimeout && typeof restoreOrTimeout === 'object' ? restoreOrTimeout : undefined;
    return apiFetch<{ profile: PlayerProfile; token: string }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ username, restoreProfile }),
      timeoutMs: resolvedTimeout,
    });
  },
  syncGuestProfile: (patch: GuestRestorePayload, timeoutMs = 5000) =>
    apiFetch<{ profile: PlayerProfile }>('/api/profile/guest-sync', {
      method: 'PUT',
      body: JSON.stringify(patch),
      timeoutMs,
    }),
  register: (username: string, password: string) =>
    apiFetch<{ profile: PlayerProfile; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  login: (username: string, password: string) =>
    apiFetch<{ profile: PlayerProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  getProfile: (timeoutMs = 5000) =>
    apiFetch<{ profile: PlayerProfile }>('/api/profile', { timeoutMs }),
  updateName: (username: string) =>
    apiFetch<{ profile: PlayerProfile }>('/api/profile/name', {
      method: 'PUT',
      body: JSON.stringify({ username }),
    }),
  updateSkin: (skin: CharacterSkin) =>
    apiFetch<{ profile: PlayerProfile }>('/api/profile/skin', {
      method: 'PUT',
      body: JSON.stringify({ skin }),
    }),
  updateCar: (car: CarConfig) =>
    apiFetch<{ profile: PlayerProfile }>('/api/profile/car', {
      method: 'PUT',
      body: JSON.stringify({ car }),
    }),
  unlockCosmetic: (itemId: string) =>
    apiFetch<{ profile: PlayerProfile }>('/api/profile/unlock', {
      method: 'POST',
      body: JSON.stringify({ itemId }),
    }),
  claimBattlePass: (tier: number) =>
    apiFetch<{
      profile: PlayerProfile;
      rewardType: 'coins' | 'cosmetic' | 'mystery_box';
      coinsGranted: number;
      unlockedItemId?: string;
      unlockedSkinId?: string;
      rewardCategory?: CosmeticCategory;
      rarity: CarRarity;
      label: string;
    }>('/api/battlepass/claim', {
      method: 'POST',
      body: JSON.stringify({ tier }),
    }),
  completeTraining: (worldId: WorldId, mode: GameMode, finishTimeMs: number | null, won?: boolean) =>
    apiFetch<{ profile: PlayerProfile; xpEarned: number; coinsEarned: number; won: boolean }>('/api/training/complete', {
      method: 'POST',
      body: JSON.stringify({ worldId, mode, finishTimeMs, won }),
    }),
  getLeaderboards: (worldId?: WorldId) =>
    apiFetch<{ entries: LeaderboardEntry[] }>(
      worldId ? `/api/leaderboards?worldId=${encodeURIComponent(worldId)}` : '/api/leaderboards',
    ),
  getPublicRooms: () => apiFetch<{ rooms: RoomSummary[] }>('/api/rooms'),
  getFriends: () => apiFetch<FriendsStateSnapshot>('/api/friends'),
  searchFriends: (q: string) =>
    apiFetch<{ results: FriendSearchResult[] }>(`/api/friends/search?q=${encodeURIComponent(q)}`),
  sendFriendRequest: (targetPlayerId: string) =>
    apiFetch<{ status: 'requested' | 'accepted' | 'already_friends'; requestId?: string }>(
      '/api/friends/request',
      {
        method: 'POST',
        body: JSON.stringify({ targetPlayerId }),
      },
    ),
  respondFriendRequest: (requestId: string, accept: boolean) =>
    apiFetch<{ accepted: boolean }>('/api/friends/respond', {
      method: 'POST',
      body: JSON.stringify({ requestId, accept }),
    }),
  cancelFriendRequest: (requestId: string) =>
    apiFetch<{ cancelled: boolean }>('/api/friends/cancel', {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    }),
  removeFriend: (friendId: string) =>
    apiFetch<{ removed: boolean }>(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    }),
};

export interface SocketHandlers {
  onAuthed?: (playerId: string) => void;
  onSessionRecovered?: (profile: PlayerProfile, token: string) => void;
  onRoomJoined?: (room: RoomState) => void;
  onRoomUpdate?: (room: RoomState) => void;
  onRoomLeft?: (reason?: string) => void;
  onConnectionIssue?: (reason: string) => void;
  onMatchStarted?: (snapshot: MatchSnapshot) => void;
  onMatchSync?: (info: { waiting: boolean; readyCount: number; totalCount: number }) => void;
  onSnapshot?: (snapshot: MatchSnapshot) => void;
  onMatchRewards?: (data: { profile: PlayerProfile; won: boolean; xpEarned: number; coinsEarned: number }) => void;
  onFriendsState?: (state: FriendsStateSnapshot) => void;
  onFriendPresence?: (ev: {
    playerId: string;
    online: boolean;
    inRoom?: boolean;
    username?: string;
    equippedSkin?: CharacterSkin;
    wins?: number;
    level?: number;
  }) => void;
  onLobbyInvite?: (invite: LobbyInviteEntry) => void;
  onLobbyInvitesSync?: (invites: LobbyInviteEntry[]) => void;
  onLobbyInviteRemoved?: (inviteId: string) => void;
  onInfoNotice?: (message: string) => void;
  onError?: (message: string) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private handlers: SocketHandlers = {};
  private snapshotListeners = new Set<(snapshot: MatchSnapshot) => void>();
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private shouldReconnect = true;
  private reconnectAttempt = 0;
  private lastMsgAt = 0;
  private lastPingIntervalAt = 0;
  private lastPingSentAt = 0;
  private pingSeq = 0;
  private badRttCount = 0;
  private rttSamples: number[] = [];
  private warmupTimers: number[] = [];
  private carChaosWireCache = createCarChaosWireCache();
  public rttMs = 45;

  private handleBrowserOnline = (): void => {
    this.lastMsgAt = performance.now();
    this.reconnectNow();
  };

  private handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.lastMsgAt = performance.now();
      this.lastPingIntervalAt = this.lastMsgAt;
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        this.reconnectNow();
      }
    }
  };

  private handleBrowserOffline = (): void => {
    this.badRttCount = 0;
    this.handlers.onConnectionChange?.(false);
    this.handlers.onConnectionIssue?.('Connessione internet assente.');
    const cur = this.ws;
    this.ws = null;
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    try {
      cur?.close();
    } catch {
      // ignore
    }
    this.scheduleReconnect();
  };

  public connect(handlers: SocketHandlers): void {
    this.handlers = handlers;
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.badRttCount = 0;
    if (typeof window !== 'undefined') {
      window.removeEventListener('offline', this.handleBrowserOffline);
      window.addEventListener('offline', this.handleBrowserOffline);
      window.removeEventListener('online', this.handleBrowserOnline);
      window.addEventListener('online', this.handleBrowserOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    this.openSocket();
  }

  public reconnectNow(): void {
    if (!this.shouldReconnect) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    this.reconnectAttempt = 0;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    if (this.ws) {
      const stale = this.ws;
      this.ws = null;
      try {
        stale.close();
      } catch {
        // ignore
      }
    }
    this.openSocket();
  }

  public subscribeSnapshot(listener: (snapshot: MatchSnapshot) => void): () => void {
    const wasEmpty = this.snapshotListeners.size === 0;
    this.snapshotListeners.add(listener);
    if (wasEmpty && this.ws && this.ws.readyState === WebSocket.OPEN && this.rttSamples.length < 3) {
      const targetWs = this.ws;
      const tid = window.setTimeout(() => {
        if (this.ws !== targetWs || targetWs.readyState !== WebSocket.OPEN) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        const now = performance.now();
        this.lastPingSentAt = now;
        this.send({ type: 'ping', t: now, seq: ++this.pingSeq, rttMs: Math.round(this.rttMs) });
      }, 500);
      this.warmupTimers.push(tid);
    }
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  private clearWarmupTimers(): void {
    for (const id of this.warmupTimers) {
      clearTimeout(id);
    }
    this.warmupTimers = [];
  }

  private clearTimers(): void {
    this.clearWarmupTimers();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect || this.reconnectTimer !== null) return;
    const delayMs = Math.min(3500, 350 * Math.pow(2, Math.min(4, this.reconnectAttempt)));
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delayMs + Math.round(Math.random() * 150));
  }

  private openSocket(): void {
    if (isLocalNativeWithoutServer()) {
      this.handlers.onConnectionChange?.(false);
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(getWsUrl());
    } catch {
      this.handlers.onConnectionChange?.(false);
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.lastMsgAt = performance.now();

    if (this.connectTimeoutTimer !== null) {
      clearTimeout(this.connectTimeoutTimer);
    }
    this.connectTimeoutTimer = window.setTimeout(() => {
      this.connectTimeoutTimer = null;
      if (this.ws === ws && ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    }, 12000);

    const sendWsAuth = () => {
      if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
      const token = getStoredToken();
      const { username, restoreProfile } = readCachedRestorePayload();
      this.send({ type: 'auth', token, username, restoreProfile });
    };

    ws.onopen = () => {
      if (this.ws !== ws) return;
      if (this.connectTimeoutTimer !== null) {
        clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = null;
      }
      const openNow = performance.now();
      this.lastMsgAt = openNow;
      this.lastPingIntervalAt = openNow;
      this.lastPingSentAt = openNow;
      this.badRttCount = 0;
      this.rttSamples = [];
      this.clearWarmupTimers();
      this.handlers.onConnectionChange?.(true);
      sendWsAuth();
      if (this.pingTimer !== null) clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        const now = performance.now();
        const intervalDelta = now - this.lastPingIntervalAt;
        this.lastPingIntervalAt = now;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          this.lastMsgAt = now;
          return;
        }
        // If the device JS thread froze (e.g. mobile GPU shader compilation), do not treat that as network loss
        if (intervalDelta > 4500) {
          this.lastMsgAt = now;
        }
        const inMatch = this.snapshotListeners.size > 0;
        const staleLimit = inMatch ? 12000 : 35000;
        if (now - this.lastMsgAt > staleLimit) {
          this.handlers.onConnectionIssue?.('Connessione al server interrotta.');
          try {
            ws.close();
          } catch {
            // ignore
          }
          return;
        }
        const pingIntervalMs = inMatch ? 4000 : 15000;
        if (now - this.lastPingSentAt >= pingIntervalMs) {
          this.lastPingSentAt = now;
          this.pingSeq += 1;
          this.send({ type: 'ping', t: now, seq: this.pingSeq, rttMs: Math.round(this.rttMs) });
        }
      }, 2000);
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.lastMsgAt = performance.now();
      if (typeof ev.data !== 'string') {
        const frame = decodeNetFrame(ev.data as ArrayBuffer | Uint8Array);
        if (frame && this.snapshotListeners.size > 0) {
          const fakeSnap = {
            netOnly: true,
            netFrame: frame,
            tick: frame.simStep,
          } as unknown as MatchSnapshot;
          this.snapshotListeners.forEach((fn) => fn(fakeSnap));
        }
        return;
      }
      try {
        const msg = JSON.parse(ev.data);
        switch (msg.type) {
          case 'pong': {
            if (typeof msg.t === 'number') {
              if (typeof document !== 'undefined' && document.visibilityState === 'hidden') break;
              const sample = Math.max(4, Math.min(5000, performance.now() - msg.t));
              if (sample < 2500) {
                const wasFirst = this.rttSamples.length === 0;
                this.rttSamples.push(sample);
                if (this.rttSamples.length > 8) this.rttSamples.shift();
                const sorted = [...this.rttSamples].sort((a, b) => a - b);
                // 25th-percentile rejects positive JS frame-queue / shader-compile spikes while tracking real RTT
                const qIdx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.25));
                const filtered = sorted[qIdx];
                this.rttMs =
                  this.rttSamples.length <= 2 || filtered < this.rttMs * 0.75
                    ? filtered
                    : this.rttMs * 0.6 + filtered * 0.4;
                if (wasFirst && sample > 150 && this.ws === ws && ws.readyState === WebSocket.OPEN) {
                  const confirmTid = window.setTimeout(() => {
                    if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
                    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                    const now = performance.now();
                    this.lastPingSentAt = now;
                    this.send({ type: 'ping', t: now, seq: ++this.pingSeq, rttMs: Math.round(this.rttMs) });
                  }, 900);
                  this.warmupTimers.push(confirmTid);
                }
              }
              if (sample >= 1200 && this.rttMs >= 900) {
                this.badRttCount += 1;
                if (this.badRttCount >= 6) {
                  this.badRttCount = 0;
                  this.handlers.onConnectionIssue?.('Connessione troppo lenta o instabile.');
                }
              } else if (sample < 1100) {
                this.badRttCount = 0;
              }
            }
            break;
          }
          case 'guest_recovered':
            if (typeof msg.token === 'string' && msg.profile) {
              setStoredToken(msg.token);
              try {
                localStorage.setItem(CACHED_PROFILE_STORAGE_KEY, JSON.stringify(msg.profile));
              } catch {
                // ignore
              }
              autoSessionRecoveredListener?.(msg.profile, msg.token);
              this.handlers.onSessionRecovered?.(msg.profile, msg.token);
            }
            break;
          case 'auth_required':
            sendWsAuth();
            break;
          case 'authed':
            this.reconnectAttempt = 0;
            this.clearWarmupTimers();
            {
              const tid = window.setTimeout(() => {
                if (this.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                const now = performance.now();
                this.lastPingSentAt = now;
                this.send({ type: 'ping', t: now, seq: ++this.pingSeq, rttMs: Math.round(this.rttMs) });
              }, 1400);
              this.warmupTimers.push(tid);
            }
            this.handlers.onAuthed?.(msg.playerId);
            break;
          case 'room_joined':
            this.handlers.onRoomJoined?.(msg.room);
            break;
          case 'room_update':
            this.handlers.onRoomUpdate?.(msg.room);
            break;
          case 'room_left':
            this.handlers.onRoomLeft?.(typeof msg.reason === 'string' ? msg.reason : undefined);
            break;
          case 'match_started':
            this.carChaosWireCache = createCarChaosWireCache();
            if (msg.snapshot?.carChaos) {
              updateWireCacheFromSnapshot(this.carChaosWireCache, msg.snapshot);
            }
            if (this.snapshotListeners.size > 0 && msg.snapshot) {
              this.snapshotListeners.forEach((fn) => fn(msg.snapshot));
            }
            this.handlers.onMatchStarted?.(msg.snapshot);
            break;
          case 'match_sync':
            this.handlers.onMatchSync?.({
              waiting: Boolean(msg.waiting),
              readyCount: Number(msg.readyCount) || 0,
              totalCount: Math.max(1, Number(msg.totalCount) || 1),
            });
            break;
          case 'snapshot':
            if (msg.snapshot?.carChaos) {
              updateWireCacheFromSnapshot(this.carChaosWireCache, msg.snapshot);
            }
            this.snapshotListeners.forEach((fn) => fn(msg.snapshot));
            this.handlers.onSnapshot?.(msg.snapshot);
            break;
          case 'cs_snap':
            if (msg.d) {
              const snap = decodeCarChaosWireSnapshot(msg.d, this.carChaosWireCache);
              this.snapshotListeners.forEach((fn) => fn(snap));
              this.handlers.onSnapshot?.(snap);
            }
            break;
          case 'match_rewards':
            this.handlers.onMatchRewards?.(msg);
            break;
          case 'friends_state':
            this.handlers.onFriendsState?.(msg.state);
            break;
          case 'friend_presence':
            this.handlers.onFriendPresence?.(msg);
            break;
          case 'lobby_invite':
            this.handlers.onLobbyInvite?.(msg.invite);
            break;
          case 'lobby_invites_sync':
            this.handlers.onLobbyInvitesSync?.(msg.invites || []);
            break;
          case 'lobby_invite_removed':
            this.handlers.onLobbyInviteRemoved?.(msg.inviteId);
            break;
          case 'info_notice':
            this.handlers.onInfoNotice?.(msg.message);
            break;
          case 'error':
            if (
              typeof msg.message === 'string' &&
              /sessione non valida|non autenticat|autenticazione richiesta/i.test(msg.message)
            ) {
              void recoverGuestSession().then(() => sendWsAuth()).catch(() => {});
              break;
            }
            this.handlers.onError?.(msg.message);
            break;
        }
      } catch {
        // ignore
      }
    };

    ws.onerror = () => {
      if (this.ws !== ws) return;
      try {
        ws.close();
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearWarmupTimers();
      if (this.pingTimer !== null) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.connectTimeoutTimer !== null) {
        clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = null;
      }
      this.handlers.onConnectionChange?.(false);
      this.scheduleReconnect();
    };
  }

  public send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public sendInput(input: PlayerInput): void {
    if (input.steps !== undefined) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(encodeInputPacket(input.steps, input.netInterpMs ?? 0));
      }
      return;
    }
    this.send({ type: 'input', input });
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    this.clearTimers();
    if (typeof window !== 'undefined') {
      window.removeEventListener('offline', this.handleBrowserOffline);
      window.removeEventListener('online', this.handleBrowserOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    const cur = this.ws;
    this.ws = null;
    cur?.close();
  }
}
