import crypto from 'node:crypto';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';
import {
  decodeCompactInput,
  encodeCarChaosWireSnapshot,
} from '../src/shared/carChaosNet.ts';
import type { CompactInputPacket } from '../src/shared/carChaosNet.ts';
import {
  decodeInputPacket,
  encodeNetFrame,
  patchNetFrameAck,
  NET_SEND_EVERY_STEPS,
} from '../src/shared/netcode.ts';
import { CarChaosWorld, getBotCarModelForDifficulty } from '../src/shared/carChaosSim.ts';
import { normalizeCircuitTrackId } from '../src/shared/trackMap.ts';
import { HideSeekWorld } from '../src/shared/hideSeekSim.ts';
import { InfectionWorld } from '../src/shared/infectionSim.ts';
import { PhysicsWorld } from '../src/shared/physics.ts';
import type { PlayerInitConfig } from '../src/shared/physics.ts';
import {
  ANIMAL_CHARACTERS,
  CAR_BODY_COLORS,
  CAR_POWERUP_META,
  DEFAULT_CAR_CONFIG,
  DEFAULT_CARCHAOS_SETTINGS,
  DEFAULT_HIDESEEK_SETTINGS,
  DEFAULT_INFECTION_SETTINGS,
  TEAM_META,
  normalizeCarConfig,
} from '../src/shared/types.ts';
import type {
  BotDifficulty,
  CarChaosSettings,
  CarConfig,
  CarPowerupKind,
  CharacterSkin,
  CircuitTrackId,
  GameMode,
  HideSeekSettings,
  InfectionSettings,
  LobbyInviteEntry,
  PlayerInput,
  PlayerProfile,
  RoomMember,
  RoomMode,
  RoomState,
  RoomSummary,
  WorldId,
} from '../src/shared/types.ts';
import { storage } from './storage.ts';

function isInfectionMode(mode: RoomMode): boolean {
  return mode === 'infection4' || mode === 'infection6' || mode === 'infection8';
}

function isHideSeekMode(mode: RoomMode): boolean {
  return mode === 'hideseek4' || mode === 'hideseek6' || mode === 'hideseek8';
}

function isCarChaosMode(mode: RoomMode): boolean {
  return mode === 'carchaos4' || mode === 'carchaos6' || mode === 'carchaos8';
}

function isFreeForAllRoom(mode: RoomMode): boolean {
  return isInfectionMode(mode) || isHideSeekMode(mode) || isCarChaosMode(mode);
}

function getWorldForMode(mode: RoomMode): WorldId {
  if (isCarChaosMode(mode)) return 'circuit';
  if (isHideSeekMode(mode)) return 'complex';
  if (isInfectionMode(mode)) return 'lab';
  return 'island';
}

function getMaxPlayersForMode(mode: RoomMode): number {
  if (mode === 'infection4' || mode === 'hideseek4' || mode === 'carchaos4') return 4;
  if (mode === 'infection6' || mode === 'hideseek6' || mode === 'carchaos6') return 6;
  if (mode === 'infection8' || mode === 'hideseek8' || mode === 'carchaos8') return 8;
  return mode === 'race4' ? 8 : mode === 'race3' ? 6 : 4;
}

function getTeamCount(mode: RoomMode): number {
  return mode === 'race4' ? 4 : mode === 'race3' ? 3 : 2;
}

function parseRoomMode(raw: unknown, fallback: RoomMode = 'carchaos6'): RoomMode {
  if (raw === 'carchaos4' || raw === 'carchaos6' || raw === 'carchaos8') {
    return raw;
  }
  return fallback;
}

const VALID_POWERUPS = new Set<CarPowerupKind>(
  Object.keys(CAR_POWERUP_META) as CarPowerupKind[],
);

const VALID_WEATHER = new Set(['sunny', 'rain', 'storm', 'windy', 'foggy']);
const VALID_TIME_OF_DAY = new Set(['day', 'sunset', 'night']);

function sanitizeCarChaosSettings(
  current: CarChaosSettings,
  patch: Partial<CarChaosSettings> | undefined,
): CarChaosSettings {
  const next = { ...current, ...(patch || {}) };
  const laps = next.laps === 2 || next.laps === 5 ? next.laps : 3;
  const dur = next.durationMinutes === 3 || next.durationMinutes === 7 ? next.durationMinutes : 5;
  const botCount = Math.max(0, Math.min(7, Math.round(Number(next.botCount) || 0)));
  const botDifficulty: BotDifficulty =
    next.botDifficulty === 'easy' || next.botDifficulty === 'hard'
      ? next.botDifficulty
      : 'medium';
  const rawDisabled = Array.isArray(next.disabledPowerups) ? next.disabledPowerups : [];
  const disabledPowerups = Array.from(
    new Set(rawDisabled.filter((k): k is CarPowerupKind => VALID_POWERUPS.has(k))),
  );
  const weather =
    typeof next.weather === 'string' && VALID_WEATHER.has(next.weather)
      ? (next.weather as CarChaosSettings['weather'])
      : 'sunny';
  const timeOfDay =
    typeof next.timeOfDay === 'string' && VALID_TIME_OF_DAY.has(next.timeOfDay)
      ? (next.timeOfDay as CarChaosSettings['timeOfDay'])
      : 'day';
  const trackId: CarChaosSettings['trackId'] = normalizeCircuitTrackId(next.trackId);
  const raceFormat: CarChaosSettings['raceFormat'] =
    next.raceFormat === 'knockout' ? 'knockout' : 'standard';
  const knockoutIntervalSec: CarChaosSettings['knockoutIntervalSec'] =
    next.knockoutIntervalSec === 15 ||
    next.knockoutIntervalSec === 20 ||
    next.knockoutIntervalSec === 25 ||
    next.knockoutIntervalSec === 30
      ? next.knockoutIntervalSec
      : 20;
  return {
    laps,
    durationMinutes: dur,
    botCount,
    botDifficulty,
    disabledPowerups,
    weather,
    timeOfDay,
    trackId,
    raceFormat,
    knockoutIntervalSec,
  };
}

function sanitizeInfectionSettings(
  current: InfectionSettings,
  patch: Partial<InfectionSettings> | undefined,
): InfectionSettings {
  const next = { ...current, ...(patch || {}) };
  const dur = next.durationMinutes === 3 || next.durationMinutes === 7 ? next.durationMinutes : 5;
  const initInf = next.initialInfectedCount === 2 ? 2 : 1;
  return {
    durationMinutes: dur,
    initialInfectedCount: initInf,
    infectCooldownSec: Math.round(Math.min(20, Math.max(4, Number(next.infectCooldownSec) || 8))),
    survivorSpeed: Number(Math.min(1.35, Math.max(0.8, Number(next.survivorSpeed) || 1.0)).toFixed(2)),
    infectedSpeed: Number(Math.min(1.4, Math.max(0.8, Number(next.infectedSpeed) || 1.05)).toFixed(2)),
    toolCooldownSec: Math.round(Math.min(35, Math.max(10, Number(next.toolCooldownSec) || 20))),
    objectiveCount: Math.round(Math.min(6, Math.max(3, Number(next.objectiveCount) || 4))),
  };
}

function sanitizeHideSeekSettings(
  current: HideSeekSettings,
  patch: Partial<HideSeekSettings> | undefined,
): HideSeekSettings {
  const next = { ...current, ...(patch || {}) };
  const dur = next.durationMinutes === 3 || next.durationMinutes === 7 ? next.durationMinutes : 5;
  const hideSec = next.hideTimeSec === 10 || next.hideTimeSec === 20 ? next.hideTimeSec : 15;
  const seekers = next.initialSeekerCount === 2 ? 2 : 1;
  return {
    durationMinutes: dur,
    hideTimeSec: hideSec,
    seekerSpeed: Number(Math.min(1.4, Math.max(0.8, Number(next.seekerSpeed) || 1.06)).toFixed(2)),
    hiderSpeed: Number(Math.min(1.35, Math.max(0.8, Number(next.hiderSpeed) || 1.0)).toFixed(2)),
    seekerFlashlightRadius: Number(
      Math.min(14, Math.max(4.5, Number(next.seekerFlashlightRadius) || 8.5)).toFixed(1),
    ),
    hiderFlashlightRadius: Number(
      Math.min(14, Math.max(4.5, Number(next.hiderFlashlightRadius) || 8.5)).toFixed(1),
    ),
    lightIntensity: Number(Math.min(2.2, Math.max(0.6, Number(next.lightIntensity) || 1.35)).toFixed(2)),
    darknessIntensity: Number(
      Math.min(1.0, Math.max(0.6, Number(next.darknessIntensity) ?? 0.96)).toFixed(2),
    ),
    lightSoftness: Number(Math.min(1.0, Math.max(0.1, Number(next.lightSoftness) || 0.55)).toFixed(2)),
    captureCooldownSec: Math.round(Math.min(8, Math.max(1, Number(next.captureCooldownSec) || 3))),
    initialSeekerCount: seekers,
  };
}

interface ClientSession {
  ws: WebSocket;
  playerId: string;
  username: string;
  skin: CharacterSkin;
  carConfig: CarConfig;
  level: number;
  roomId: string | null;
}

interface ActiveRoom {
  roomId: string;
  code: string;
  hostId: string;
  isPublic: boolean;
  mode: RoomMode;
  maxPlayers: number;
  worldId: WorldId;
  ropeLength: number;
  status: 'lobby' | 'countdown' | 'playing' | 'finished';
  countdownSec: number;
  members: RoomMember[];
  infectionSettings: InfectionSettings;
  hideSeekSettings: HideSeekSettings;
  carChaosSettings: CarChaosSettings;
  sockets: Map<string, WebSocket>;
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
  sim: PhysicsWorld | null;
  infectionSim: InfectionWorld | null;
  hideSeekSim: HideSeekWorld | null;
  carChaosSim: CarChaosWorld | null;
  carBotIds: string[];
  matchReadyPlayers: Set<string>;
  matchReadyDeadlineMs: number;
  matchWaitingSync: boolean;
  flushPendingSyncTick?: () => void;
  introSkipVotes: Set<string>;
  loopTimer: ReturnType<typeof setInterval> | ReturnType<typeof setTimeout> | null;
  reviveCounts: Map<string, number>;
  rewardsGranted: boolean;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

interface StoredLobbyInvite extends LobbyInviteEntry {
  targetPlayerId: string;
  expiresAt: number;
}

export class MultiplayerManager {
  private wss: WebSocketServer;
  private sessions: Map<WebSocket, ClientSession> = new Map();
  private userSockets: Map<string, Set<WebSocket>> = new Map();
  private rooms: Map<string, ActiveRoom> = new Map();
  private codeToRoomId: Map<string, string> = new Map();
  private pendingInvites: Map<string, StoredLobbyInvite> = new Map();
  private aliveSockets: WeakSet<WebSocket> = new WeakSet();
  private missedHeartbeats: WeakMap<WebSocket, number> = new WeakMap();
  private lastActivityAt: WeakMap<WebSocket, number> = new WeakMap();
  private heartbeatTimer: ReturnType<typeof setInterval>;

  constructor(server: http.Server) {
    this.wss = new WebSocketServer({ server, path: '/ws', perMessageDeflate: false });
    this.wss.on('connection', (ws, req) => this.onConnection(ws, req));
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      for (const [invId, inv] of this.pendingInvites.entries()) {
        if (inv.expiresAt <= now || !this.rooms.has(inv.roomId)) {
          this.pendingInvites.delete(invId);
          this.sendToPlayer(inv.targetPlayerId, { type: 'lobby_invite_removed', inviteId: invId });
        }
      }
      for (const client of this.wss.clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        const lastSeen = this.lastActivityAt.get(client) ?? 0;
        if (now - lastSeen < 15000) {
          this.aliveSockets.add(client);
          this.missedHeartbeats.set(client, 0);
          continue;
        }
        if (!this.aliveSockets.has(client)) {
          const misses = (this.missedHeartbeats.get(client) ?? 0) + 1;
          if (misses >= 2) {
            client.terminate();
            continue;
          }
          this.missedHeartbeats.set(client, misses);
        } else {
          this.missedHeartbeats.set(client, 0);
        }
        this.aliveSockets.delete(client);
        try {
          client.ping();
        } catch {
          client.terminate();
        }
      }
    }, 15000);
    this.wss.on('close', () => {
      clearInterval(this.heartbeatTimer);
    });
  }

  public isPlayerOnline(playerId: string): boolean {
    const set = this.userSockets.get(playerId);
    if (!set || set.size === 0) return false;
    for (const sock of set) {
      if (sock.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  public isPlayerInRoom(playerId: string): boolean {
    const set = this.userSockets.get(playerId);
    if (!set) return false;
    for (const sock of set) {
      const sess = this.sessions.get(sock);
      if (sess?.roomId) return true;
    }
    return false;
  }

  public sendToPlayer(playerId: string, payload: unknown): boolean {
    const set = this.userSockets.get(playerId);
    if (!set || set.size === 0) return false;
    const encoded = JSON.stringify(payload);
    let sent = false;
    for (const sock of set) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(encoded);
        sent = true;
      }
    }
    return sent;
  }

  public notifyFriendsUpdated(playerIds: string[]): void {
    const seen = new Set<string>();
    for (const pid of playerIds) {
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      if (!this.isPlayerOnline(pid)) continue;
      const state = storage.getFriendsState(
        pid,
        (id) => this.isPlayerOnline(id),
        (id) => this.isPlayerInRoom(id),
      );
      this.sendToPlayer(pid, { type: 'friends_state', state });
    }
  }

  public notifyFriendsPresence(playerId: string, online: boolean): void {
    const friendIds = storage.getFriendIds(playerId);
    if (friendIds.length === 0) return;
    const basic = storage.getUserBasicById(playerId);
    if (!basic) return;
    const payload = {
      type: 'friend_presence',
      playerId,
      online,
      inRoom: online && this.isPlayerInRoom(playerId),
      username: basic.username,
      equippedSkin: basic.equippedSkin,
      wins: basic.wins,
      level: basic.level,
    };
    for (const fid of friendIds) {
      if (this.isPlayerOnline(fid)) {
        this.sendToPlayer(fid, payload);
      }
    }
  }

  private getPendingInvitesForPlayer(playerId: string): LobbyInviteEntry[] {
    const now = Date.now();
    const out: LobbyInviteEntry[] = [];
    for (const [invId, inv] of this.pendingInvites.entries()) {
      if (inv.expiresAt <= now || !this.rooms.has(inv.roomId)) {
        this.pendingInvites.delete(invId);
        continue;
      }
      const room = this.rooms.get(inv.roomId);
      if (!room || room.status !== 'lobby') {
        this.pendingInvites.delete(invId);
        continue;
      }
      if (inv.targetPlayerId === playerId) {
        out.push({
          id: inv.id,
          roomId: inv.roomId,
          roomCode: inv.roomCode,
          worldId: inv.worldId,
          mode: inv.mode,
          fromPlayerId: inv.fromPlayerId,
          fromUsername: inv.fromUsername,
          fromSkin: inv.fromSkin,
          fromWins: inv.fromWins,
          createdAt: inv.createdAt,
        });
      }
    }
    return out;
  }

  private clearRoomInvites(roomId: string): void {
    for (const [invId, inv] of this.pendingInvites.entries()) {
      if (inv.roomId === roomId) {
        this.pendingInvites.delete(invId);
        this.sendToPlayer(inv.targetPlayerId, { type: 'lobby_invite_removed', inviteId: invId });
      }
    }
  }

  public getPublicRooms(): RoomSummary[] {
    const out: RoomSummary[] = [];
    for (const r of this.rooms.values()) {
      if (r.isPublic && r.status === 'lobby' && r.members.length < r.maxPlayers) {
        out.push({
          roomId: r.roomId,
          code: r.code,
          worldId: r.worldId,
          mode: r.mode,
          playerCount: r.members.length,
          maxPlayers: r.maxPlayers,
          status: r.status,
        });
      }
    }
    return out;
  }

  private onConnection(ws: WebSocket, req?: http.IncomingMessage): void {
    const sock = req?.socket as { setNoDelay?: (noDelay?: boolean) => void } | undefined;
    sock?.setNoDelay?.(true);
    this.aliveSockets.add(ws);
    this.missedHeartbeats.set(ws, 0);
    this.lastActivityAt.set(ws, Date.now());

    ws.on('pong', () => {
      this.aliveSockets.add(ws);
      this.missedHeartbeats.set(ws, 0);
      this.lastActivityAt.set(ws, Date.now());
    });

    ws.on('message', (raw, isBinary) => {
      this.aliveSockets.add(ws);
      this.missedHeartbeats.set(ws, 0);
      this.lastActivityAt.set(ws, Date.now());
      if (isBinary) {
        this.handleBinaryInput(ws, raw as Buffer);
        return;
      }
      try {
        const msg = JSON.parse(String(raw));
        this.handleMessage(ws, msg);
      } catch {
        // ignore malformed json
      }
    });

    ws.on('error', () => {
      // ignore socket transport reset errors
    });

    ws.on('close', () => {
      this.aliveSockets.delete(ws);
      this.handleDisconnect(ws);
    });
  }

  /** Compact tick-addressed input packets (client -> server). Empty packet = heartbeat. */
  private handleBinaryInput(ws: WebSocket, raw: Buffer): void {
    const session = this.sessions.get(ws);
    if (!session || !session.roomId) return;
    const room = this.rooms.get(session.roomId);
    const sim = room?.carChaosSim;
    if (!room || !sim || room.status !== 'playing') return;
    const pkt = decodeInputPacket(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    if (!pkt) return;
    sim.setPlayerInterpDelay(session.playerId, pkt.interpMs);
    if (pkt.steps.length === 0) {
      sim.touchPlayerInput(session.playerId);
      return;
    }
    sim.setInput(session.playerId, { moveX: 0, moveZ: 0, steps: pkt.steps } as PlayerInput);
  }

  private send(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcastRoom(room: ActiveRoom, payload: { type: string; [k: string]: unknown }): void {
    const encoded = JSON.stringify(payload);
    const isSnap = payload.type === 'snapshot' || payload.type === 'cs_snap';
    for (const ws of room.sockets.values()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      if (isSnap && ws.bufferedAmount > 64 * 1024) continue;
      ws.send(encoded);
    }
  }

  private toRoomState(room: ActiveRoom): RoomState {
    return {
      roomId: room.roomId,
      code: room.code,
      hostId: room.hostId,
      isPublic: room.isPublic,
      mode: room.mode,
      maxPlayers: room.maxPlayers,
      worldId: room.worldId,
      ropeLength: room.ropeLength,
      status: room.status,
      countdownSec: room.countdownSec,
      members: room.members,
      infectionSettings: room.infectionSettings,
      hideSeekSettings: room.hideSeekSettings,
      carChaosSettings: room.carChaosSettings,
    };
  }

  private handleMessage(ws: WebSocket, msg: Record<string, unknown>): void {
    const type = String(msg.type || '');

    if (type === 'ping') {
      const s = this.sessions.get(ws);
      if (s && s.roomId && typeof msg.rttMs === 'number') {
        const rm = this.rooms.get(s.roomId);
        rm?.carChaosSim?.setPlayerRtt(s.playerId, msg.rttMs);
      }
      this.send(ws, {
        type: 'pong',
        t: msg.t,
        seq: msg.seq,
        serverNow: Date.now(),
      });
      return;
    }

    if (type === 'auth') {
      const token = String(msg.token || '');
      const profile: PlayerProfile | null = storage.getUserByToken(token);
      if (!profile) {
        this.send(ws, { type: 'error', message: 'Sessione non valida.' });
        return;
      }

      const wasOnline = this.isPlayerOnline(profile.id);
      const session: ClientSession = {
        ws,
        playerId: profile.id,
        username: profile.username,
        skin: profile.equippedSkin,
        carConfig: normalizeCarConfig(profile.equippedCar || DEFAULT_CAR_CONFIG),
        level: profile.level,
        roomId: null,
      };
      this.sessions.set(ws, session);
      let sockSet = this.userSockets.get(profile.id);
      if (!sockSet) {
        sockSet = new Set();
        this.userSockets.set(profile.id, sockSet);
      }
      sockSet.add(ws);

      this.send(ws, { type: 'authed', playerId: profile.id });
      const pending = this.getPendingInvitesForPlayer(profile.id);
      if (pending.length > 0) {
        this.send(ws, { type: 'lobby_invites_sync', invites: pending });
      }
      if (!wasOnline) {
        this.notifyFriendsPresence(profile.id, true);
      }

      for (const room of this.rooms.values()) {
        const existingMember = room.members.find((m) => m.playerId === profile.id);
        if (existingMember) {
          this.reconnectToRoom(session, room, existingMember);
          break;
        }
      }
      return;
    }

    const session = this.sessions.get(ws);
    if (!session) {
      this.send(ws, { type: 'error', message: 'Autenticazione richiesta.' });
      return;
    }

    if (type === 'refresh_profile') {
      const token = String(msg.token || '');
      const profile = storage.getUserByToken(token);
      if (profile) {
        session.username = profile.username;
        session.skin = profile.equippedSkin;
        session.carConfig = normalizeCarConfig(profile.equippedCar || DEFAULT_CAR_CONFIG);
        session.level = profile.level;
        const r = session.roomId ? this.rooms.get(session.roomId) : undefined;
        if (r) {
          const mb = r.members.find((m) => m.playerId === session.playerId);
          if (mb) {
            mb.username = profile.username;
            mb.skin = profile.equippedSkin;
            mb.carConfig = session.carConfig;
            mb.level = profile.level;
            this.broadcastRoom(r, { type: 'room_update', room: this.toRoomState(r) });
          }
        }
        this.notifyFriendsPresence(session.playerId, true);
      }
      return;
    }

    if (type === 'create_room') {
      this.leaveCurrentRoom(session);
      const mode = parseRoomMode(msg.mode, 'carchaos6');
      const isPublic = Boolean(msg.isPublic);
      const worldId: WorldId = getWorldForMode(mode);
      const ropeLength = Number(msg.ropeLength) || 7.5;
      const trackId = normalizeCircuitTrackId(msg.trackId);
      const room = this.createRoom(session, { mode, isPublic, worldId, ropeLength, trackId });
      this.send(ws, { type: 'room_joined', room: this.toRoomState(room) });
      this.notifyFriendsPresence(session.playerId, true);
      return;
    }

    if (type === 'join_code') {
      const code = String(msg.code || '').trim().toUpperCase();
      const roomId = this.codeToRoomId.get(code);
      if (!roomId) {
        this.send(ws, { type: 'error', message: `Stanza ${code} non trovata.` });
        return;
      }
      const room = this.rooms.get(roomId);
      if (!room) {
        this.send(ws, { type: 'error', message: 'Stanza non più attiva.' });
        return;
      }
      this.joinRoom(session, room);
      this.notifyFriendsPresence(session.playerId, true);
      return;
    }

    if (type === 'quick_match') {
      this.leaveCurrentRoom(session);
      const mode = parseRoomMode(msg.mode, 'carchaos6');
      const worldId: WorldId = getWorldForMode(mode);
      const trackId = normalizeCircuitTrackId(msg.trackId);

      let target: ActiveRoom | undefined;
      for (const r of this.rooms.values()) {
        if (r.isPublic && r.status === 'lobby' && r.mode === mode && r.members.length < r.maxPlayers) {
          target = r;
          break;
        }
      }

      if (!target) {
        target = this.createRoom(session, { mode, isPublic: true, worldId, ropeLength: 7.5, trackId });
        this.send(ws, { type: 'room_joined', room: this.toRoomState(target) });
      } else {
        this.joinRoom(session, target);
      }
      this.notifyFriendsPresence(session.playerId, true);
      return;
    }

    if (type === 'leave_room') {
      this.leaveCurrentRoom(session);
      this.send(ws, { type: 'room_left' });
      this.notifyFriendsPresence(session.playerId, true);
      return;
    }

    if (type === 'invite_friend') {
      const targetPlayerId = typeof msg.targetPlayerId === 'string' ? msg.targetPlayerId.trim() : '';
      if (!targetPlayerId || !storage.areFriends(session.playerId, targetPlayerId)) {
        this.send(ws, { type: 'error', message: 'Puoi invitare solo amici aggiunti.' });
        return;
      }
      if (!this.isPlayerOnline(targetPlayerId)) {
        this.send(ws, { type: 'error', message: 'Il tuo amico è attualmente offline.' });
        return;
      }

      let targetRoom = session.roomId ? this.rooms.get(session.roomId) : undefined;
      if (!targetRoom) {
        if (!msg.createIfNeeded) {
          this.send(ws, { type: 'error', message: 'Entra in una lobby privata per invitare amici.' });
          return;
        }
        const mode = parseRoomMode(msg.mode, 'carchaos6');
        const trackId = normalizeCircuitTrackId(msg.trackId);
        targetRoom = this.createRoom(session, {
          mode,
          isPublic: false,
          worldId: getWorldForMode(mode),
          ropeLength: 7.5,
          trackId,
        });
        this.send(ws, { type: 'room_joined', room: this.toRoomState(targetRoom) });
        this.notifyFriendsPresence(session.playerId, true);
      }

      if (targetRoom.status !== 'lobby') {
        this.send(ws, { type: 'error', message: 'La gara è già iniziata.' });
        return;
      }
      if (targetRoom.isPublic) {
        this.send(ws, { type: 'error', message: 'Gli inviti diretti sono disponibili solo nelle lobby private.' });
        return;
      }
      if (targetRoom.members.some((m) => m.playerId === targetPlayerId)) {
        this.send(ws, { type: 'error', message: 'Questo amico è già nella tua lobby.' });
        return;
      }
      if (targetRoom.members.length >= targetRoom.maxPlayers) {
        this.send(ws, { type: 'error', message: 'La lobby privata è al completo.' });
        return;
      }

      for (const [oldId, oldInv] of this.pendingInvites.entries()) {
        if (
          oldInv.roomId === targetRoom.roomId &&
          oldInv.fromPlayerId === session.playerId &&
          oldInv.targetPlayerId === targetPlayerId
        ) {
          this.pendingInvites.delete(oldId);
        }
      }

      const senderInfo = storage.getUserBasicById(session.playerId);
      const targetInfo = storage.getUserBasicById(targetPlayerId);
      const inviteId = `inv_${crypto.randomUUID().slice(0, 10)}`;
      const invite: StoredLobbyInvite = {
        id: inviteId,
        roomId: targetRoom.roomId,
        roomCode: targetRoom.code,
        worldId: targetRoom.worldId,
        mode: targetRoom.mode,
        fromPlayerId: session.playerId,
        fromUsername: session.username,
        fromSkin: session.skin,
        fromWins: senderInfo?.wins ?? 0,
        createdAt: Date.now(),
        targetPlayerId,
        expiresAt: Date.now() + 2 * 60_000,
      };
      this.pendingInvites.set(inviteId, invite);

      const publicInvite: LobbyInviteEntry = {
        id: invite.id,
        roomId: invite.roomId,
        roomCode: invite.roomCode,
        worldId: invite.worldId,
        mode: invite.mode,
        fromPlayerId: invite.fromPlayerId,
        fromUsername: invite.fromUsername,
        fromSkin: invite.fromSkin,
        fromWins: invite.fromWins,
        createdAt: invite.createdAt,
      };
      this.sendToPlayer(targetPlayerId, { type: 'lobby_invite', invite: publicInvite });
      this.send(ws, {
        type: 'invite_sent',
        targetPlayerId,
        targetUsername: targetInfo?.username || 'Amico',
        roomCode: targetRoom.code,
      });
      return;
    }

    if (type === 'respond_lobby_invite') {
      const inviteId = typeof msg.inviteId === 'string' ? msg.inviteId.trim() : '';
      const accept = Boolean(msg.accept);
      const inv = this.pendingInvites.get(inviteId);
      if (!inv || inv.targetPlayerId !== session.playerId) {
        this.send(ws, { type: 'lobby_invite_removed', inviteId });
        if (accept) {
          this.send(ws, { type: 'error', message: 'Invito non più valido o scaduto.' });
        }
        return;
      }
      this.pendingInvites.delete(inviteId);
      this.sendToPlayer(session.playerId, { type: 'lobby_invite_removed', inviteId });

      if (!accept) {
        this.sendToPlayer(inv.fromPlayerId, {
          type: 'lobby_invite_declined',
          targetUsername: session.username,
        });
        return;
      }

      if (inv.expiresAt <= Date.now()) {
        this.send(ws, { type: 'error', message: 'Invito scaduto.' });
        return;
      }
      const targetRoom = this.rooms.get(inv.roomId);
      if (!targetRoom || targetRoom.status !== 'lobby') {
        this.send(ws, { type: 'error', message: 'La lobby non è più disponibile o la gara è iniziata.' });
        return;
      }
      this.joinRoom(session, targetRoom);
      this.notifyFriendsPresence(session.playerId, true);
      return;
    }

    const room = session.roomId ? this.rooms.get(session.roomId) : undefined;
    if (!room) return;

    if (type === 'select_team') {
      if (room.status !== 'lobby' || isFreeForAllRoom(room.mode)) return;
      const teamId = Number(msg.teamId);
      const maxTeams = getTeamCount(room.mode);
      if (teamId < 0 || teamId >= maxTeams) return;
      const countInTeam = room.members.filter((m) => m.teamId === teamId).length;
      if (countInTeam >= 2) {
        this.send(ws, { type: 'error', message: 'Squadra già al completo (2 giocatori).' });
        return;
      }
      const m = room.members.find((mb) => mb.playerId === session.playerId);
      if (m) {
        m.teamId = teamId;
        m.ready = false;
        this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
      }
      return;
    }

    if (type === 'update_room_config') {
      if (room.hostId !== session.playerId || room.status !== 'lobby') return;
      if (typeof msg.isPublic === 'boolean') room.isPublic = msg.isPublic;
      if (msg.ropeLength) room.ropeLength = Math.min(9, Math.max(4.5, Number(msg.ropeLength)));

      if (msg.mode) {
        const nextMode = parseRoomMode(msg.mode, room.mode);
        room.mode = nextMode;
        room.maxPlayers = getMaxPlayersForMode(nextMode);
        room.worldId = getWorldForMode(nextMode);
        if (!isFreeForAllRoom(nextMode)) {
          const maxTeams = getTeamCount(nextMode);
          for (const m of room.members) {
            if (m.teamId >= maxTeams) {
              m.teamId = this.assignBestTeam(room);
            }
          }
        }
      }

      if (msg.infectionSettings && typeof msg.infectionSettings === 'object') {
        room.infectionSettings = sanitizeInfectionSettings(
          room.infectionSettings,
          msg.infectionSettings as Partial<InfectionSettings>,
        );
      }

      if (msg.hideSeekSettings && typeof msg.hideSeekSettings === 'object') {
        room.hideSeekSettings = sanitizeHideSeekSettings(
          room.hideSeekSettings,
          msg.hideSeekSettings as Partial<HideSeekSettings>,
        );
      }

      if (msg.carChaosSettings && typeof msg.carChaosSettings === 'object') {
        room.carChaosSettings = sanitizeCarChaosSettings(
          room.carChaosSettings,
          msg.carChaosSettings as Partial<CarChaosSettings>,
        );
      }

      this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
      return;
    }

    if (type === 'toggle_ready') {
      if (room.status !== 'lobby') return;
      const m = room.members.find((mb) => mb.playerId === session.playerId);
      if (m) {
        m.ready = !m.ready;
        this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });

        const effectiveBots = isCarChaosMode(room.mode)
          ? Math.min(room.maxPlayers - room.members.length, room.carChaosSettings.botCount || 0)
          : 0;
        if (room.members.length + effectiveBots >= 2 && room.members.every((mb) => mb.ready)) {
          if (room.members.length + effectiveBots === room.maxPlayers) {
            this.startMatch(room);
          }
        }
      }
      return;
    }

    if (type === 'start_match') {
      if (room.hostId !== session.playerId || room.status !== 'lobby') return;
      const effectiveBots = isCarChaosMode(room.mode)
        ? Math.min(room.maxPlayers - room.members.length, room.carChaosSettings.botCount || 0)
        : 0;
      if (room.members.length + effectiveBots < 2) {
        this.send(ws, {
          type: 'error',
          message: 'Servono almeno 2 piloti (reali o Bot CPU) per avviare la gara.',
        });
        return;
      }
      this.startMatch(room);
      return;
    }

    if (type === 'return_lobby') {
      if (room.hostId !== session.playerId) return;
      this.resetToLobby(room);
      return;
    }

    if (type === 'match_ready' && room.status === 'playing') {
      const added = !room.matchReadyPlayers.has(session.playerId);
      room.matchReadyPlayers.add(session.playerId);
      const released = this.evaluateRoomMatchReady(room);
      if (released) {
        room.flushPendingSyncTick?.();
      } else {
        if (added) {
          this.broadcastMatchSync(room);
        } else {
          this.sendMatchSyncTo(ws, room);
        }
      }
      return;
    }

    if (
      type === 'skip_intro' &&
      room.status === 'playing' &&
      room.carChaosSim &&
      room.carChaosSim.status === 'intro'
    ) {
      if (!room.members.some((m) => m.playerId === session.playerId)) return;
      room.introSkipVotes.add(session.playerId);
      if (!this.evaluateIntroSkip(room)) {
        this.broadcastIntroVoteSnapshot(room, false);
      }
      return;
    }

    if ((type === 'cs_in' || type === 'input') && room.status === 'playing') {
      const inp =
        type === 'cs_in'
          ? msg.d
            ? decodeCompactInput(msg.d as CompactInputPacket)
            : null
          : (msg.input as PlayerInput);
      if (inp) {
        if (room.carChaosSim) {
          room.carChaosSim.setInput(session.playerId, inp);
        } else if (room.hideSeekSim) {
          room.hideSeekSim.setInput(session.playerId, inp);
        } else if (room.infectionSim) {
          room.infectionSim.setInput(session.playerId, inp);
        } else if (room.sim) {
          room.sim.setInput(session.playerId, inp);
        }
      }
      return;
    }
  }

  private createRoom(
    host: ClientSession,
    opts: { mode: RoomMode; isPublic: boolean; worldId: WorldId; ropeLength: number; trackId?: CircuitTrackId },
  ): ActiveRoom {
    let code = generateRoomCode();
    while (this.codeToRoomId.has(code)) code = generateRoomCode();
    const roomId = `rm_${code}`;

    const room: ActiveRoom = {
      roomId,
      code,
      hostId: host.playerId,
      isPublic: opts.isPublic,
      mode: opts.mode,
      maxPlayers: getMaxPlayersForMode(opts.mode),
      worldId: getWorldForMode(opts.mode),
      ropeLength: opts.ropeLength,
      status: 'lobby',
      countdownSec: 0,
      members: [
        {
          playerId: host.playerId,
          username: host.username,
          teamId: 0,
          ready: false,
          connected: true,
          skin: host.skin,
          carConfig: host.carConfig,
          level: host.level,
        },
      ],
      infectionSettings: { ...DEFAULT_INFECTION_SETTINGS },
      hideSeekSettings: { ...DEFAULT_HIDESEEK_SETTINGS },
      carChaosSettings: { ...DEFAULT_CARCHAOS_SETTINGS, trackId: opts.trackId || 'classic' },
      sockets: new Map([[host.playerId, host.ws]]),
      disconnectTimers: new Map(),
      sim: null,
      infectionSim: null,
      hideSeekSim: null,
      carChaosSim: null,
      carBotIds: [],
      matchReadyPlayers: new Set(),
      matchReadyDeadlineMs: 0,
      matchWaitingSync: false,
      introSkipVotes: new Set(),
      loopTimer: null,
      reviveCounts: new Map(),
      rewardsGranted: false,
    };

    host.roomId = roomId;
    this.rooms.set(roomId, room);
    this.codeToRoomId.set(code, roomId);
    return room;
  }

  private assignBestTeam(room: ActiveRoom): number {
    if (isFreeForAllRoom(room.mode)) return 0;
    const maxTeams = getTeamCount(room.mode);
    const counts = new Array(maxTeams).fill(0);
    for (const m of room.members) {
      if (m.teamId >= 0 && m.teamId < maxTeams) counts[m.teamId]++;
    }
    let best = 0;
    for (let i = 1; i < maxTeams; i++) {
      if (counts[i] < counts[best]) best = i;
    }
    return best;
  }

  private joinRoom(session: ClientSession, room: ActiveRoom): void {
    const existing = room.members.find((m) => m.playerId === session.playerId);
    if (existing) {
      this.reconnectToRoom(session, room, existing);
      return;
    }

    if (room.status !== 'lobby') {
      this.send(session.ws, { type: 'error', message: 'La partita in questa stanza è già iniziata.' });
      return;
    }
    if (room.members.length >= room.maxPlayers) {
      this.send(session.ws, { type: 'error', message: 'Stanza al completo.' });
      return;
    }

    this.leaveCurrentRoom(session);
    const teamId = this.assignBestTeam(room);
    room.members.push({
      playerId: session.playerId,
      username: session.username,
      teamId,
      ready: false,
      connected: true,
      skin: session.skin,
      carConfig: session.carConfig,
      level: session.level,
    });
    room.sockets.set(session.playerId, session.ws);
    session.roomId = room.roomId;

    this.send(session.ws, { type: 'room_joined', room: this.toRoomState(room) });
    this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
  }

  private reconnectToRoom(session: ClientSession, room: ActiveRoom, member: RoomMember): void {
    const timer = room.disconnectTimers.get(session.playerId);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(session.playerId);
    }
    member.connected = true;
    member.username = session.username;
    member.skin = session.skin;
    member.carConfig = session.carConfig;
    member.level = session.level;
    room.sockets.set(session.playerId, session.ws);
    session.roomId = room.roomId;
    if (room.carChaosSim) {
      room.carChaosSim.setPlayerConnected(session.playerId, true);
    } else if (room.hideSeekSim) {
      room.hideSeekSim.setPlayerConnected(session.playerId, true);
    } else if (room.infectionSim) {
      room.infectionSim.setPlayerConnected(session.playerId, true);
    } else if (room.sim) {
      room.sim.setPlayerConnected(session.playerId, true);
    }
    this.send(session.ws, { type: 'room_joined', room: this.toRoomState(room) });
    if (room.carChaosSim) {
      if (!room.matchWaitingSync && (room.carChaosSim.status !== 'intro' || room.carChaosSim.introElapsedMs > 0)) {
        room.matchReadyPlayers.add(session.playerId);
      }
      const snap = this.attachIntroSkipMeta(
        room,
        room.carChaosSim.getSnapshot(session.playerId, true, false),
      );
      this.send(session.ws, {
        type: 'match_started',
        snapshot: snap,
      });
      this.sendMatchSyncTo(session.ws, room);
      if (room.matchWaitingSync) {
        this.broadcastMatchSync(room);
      }
    } else if (room.hideSeekSim) {
      if (!room.matchWaitingSync) {
        room.matchReadyPlayers.add(session.playerId);
      }
      this.send(session.ws, {
        type: 'match_started',
        snapshot: room.hideSeekSim.getSnapshotForPlayer(session.playerId),
      });
      this.sendMatchSyncTo(session.ws, room);
      if (room.matchWaitingSync) {
        this.broadcastMatchSync(room);
      }
    } else if (room.infectionSim) {
      if (!room.matchWaitingSync) {
        room.matchReadyPlayers.add(session.playerId);
      }
      this.send(session.ws, {
        type: 'match_started',
        snapshot: room.infectionSim.getSnapshotForPlayer(session.playerId),
      });
      this.sendMatchSyncTo(session.ws, room);
      if (room.matchWaitingSync) {
        this.broadcastMatchSync(room);
      }
    } else if (room.sim) {
      if (!room.matchWaitingSync) {
        room.matchReadyPlayers.add(session.playerId);
      }
      this.send(session.ws, {
        type: 'match_started',
        snapshot: room.sim.getSnapshot(),
      });
      this.sendMatchSyncTo(session.ws, room);
      if (room.matchWaitingSync) {
        this.broadcastMatchSync(room);
      }
    }
    this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
  }

  private leaveCurrentRoom(session: ClientSession): void {
    if (!session.roomId) return;
    const room = this.rooms.get(session.roomId);
    session.roomId = null;
    if (!room) return;

    room.sockets.delete(session.playerId);
    room.introSkipVotes.delete(session.playerId);
    room.members = room.members.filter((m) => m.playerId !== session.playerId);

    if (room.members.length === 0) {
      this.destroyRoom(room);
      return;
    }

    if (room.hostId === session.playerId) {
      room.hostId = room.members[0].playerId;
    }
    this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
    if (room.status === 'playing' && room.matchWaitingSync) {
      if (this.evaluateRoomMatchReady(room)) {
        room.flushPendingSyncTick?.();
      } else {
        this.broadcastMatchSync(room);
      }
    }
    if (room.status === 'playing' && room.carChaosSim?.status === 'intro') {
      if (!this.evaluateIntroSkip(room)) {
        this.broadcastIntroVoteSnapshot(room, false);
      }
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    const session = this.sessions.get(ws);
    if (!session) return;
    this.sessions.delete(ws);

    const sockSet = this.userSockets.get(session.playerId);
    if (sockSet) {
      sockSet.delete(ws);
      if (sockSet.size === 0) {
        this.userSockets.delete(session.playerId);
        this.notifyFriendsPresence(session.playerId, false);
      }
    }

    if (!session.roomId) return;
    const room = this.rooms.get(session.roomId);
    if (!room) return;

    const member = room.members.find((m) => m.playerId === session.playerId);
    if (!member) return;

    // Crucial: if the player already reconnected with a newer WebSocket, never let the old socket clobber it
    const activeSocket = room.sockets.get(session.playerId);
    if (activeSocket && activeSocket !== ws) {
      return;
    }

    member.connected = false;
    room.introSkipVotes.delete(session.playerId);
    if (activeSocket === ws) {
      room.sockets.delete(session.playerId);
    }
    if (room.carChaosSim) {
      room.carChaosSim.setPlayerConnected(session.playerId, false);
    } else if (room.hideSeekSim) {
      room.hideSeekSim.setPlayerConnected(session.playerId, false);
    } else if (room.infectionSim) {
      room.infectionSim.setPlayerConnected(session.playerId, false);
    } else if (room.sim) {
      room.sim.setPlayerConnected(session.playerId, false);
    }
    this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
    if (room.status === 'playing' && room.matchWaitingSync) {
      if (this.evaluateRoomMatchReady(room)) {
        room.flushPendingSyncTick?.();
      } else {
        this.broadcastMatchSync(room);
      }
    }
    if (room.status === 'playing' && room.carChaosSim?.status === 'intro') {
      if (!this.evaluateIntroSkip(room)) {
        this.broadcastIntroVoteSnapshot(room, false);
      }
    }

    const graceMs = room.status === 'playing' ? 90_000 : 45_000;
    const timer = setTimeout(() => {
      room.disconnectTimers.delete(session.playerId);
      const stillDisconnected = room.members.find(
        (m) => m.playerId === session.playerId && !m.connected,
      );
      if (stillDisconnected) {
        room.members = room.members.filter((m) => m.playerId !== session.playerId);
        if (room.members.length === 0) {
          this.destroyRoom(room);
        } else {
          if (room.hostId === session.playerId) {
            room.hostId = room.members[0].playerId;
          }
          this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
        }
      }
    }, graceMs);
    room.disconnectTimers.set(session.playerId, timer);
  }

  private startMatch(room: ActiveRoom): void {
    if (room.loopTimer) {
      clearTimeout(room.loopTimer);
      clearInterval(room.loopTimer);
      room.loopTimer = null;
    }

    this.clearRoomInvites(room.roomId);
    room.status = 'playing';
    room.rewardsGranted = false;
    room.reviveCounts.clear();

    if (isCarChaosMode(room.mode)) {
      room.worldId = 'circuit';
      room.sim = null;
      room.infectionSim = null;
      room.hideSeekSim = null;

      const requestedBots = Math.max(
        0,
        Math.min(room.maxPlayers - room.members.length, room.carChaosSettings.botCount || 0),
      );
      const botNames = ['TurboBot', 'ApexAI', 'DrifterX', 'NitroBot', 'Veloce99', 'CyberFox', 'FlashBot'];
      const botIds: string[] = [];
      const participants: Array<{
        playerId: string;
        username: string;
        skin: CharacterSkin;
        carConfig: CarConfig;
        isBot?: boolean;
      }> = room.members.map((m) => ({
        playerId: m.playerId,
        username: m.username,
        skin: m.skin,
        carConfig: normalizeCarConfig(m.carConfig),
      }));

      const difficulty = room.carChaosSettings.botDifficulty || 'medium';
      for (let b = 0; b < requestedBots; b++) {
        const botId = `carbot_${b}`;
        botIds.push(botId);
        const animal = ANIMAL_CHARACTERS[(b * 3 + 1) % ANIMAL_CHARACTERS.length];
        const modelId = getBotCarModelForDifficulty(b, difficulty);
        const col = CAR_BODY_COLORS[(b * 3 + 2) % CAR_BODY_COLORS.length];
        participants.push({
          playerId: botId,
          username: `${botNames[b % botNames.length]} (CPU)`,
          skin: { characterId: animal.id, bodyColor: animal.accentColor },
          carConfig: normalizeCarConfig({
            modelId,
            bodyColor: col.hex,
            paintFinish: b % 2 === 0 ? 'gloss' : 'metallic',
            wheelId: b % 3 === 0 ? 'future' : 'racing',
            rimColor: col.hex,
            spoilerId: b % 2 === 0 ? 'gt_wing' : 'cyber_wing',
            decalId: b % 2 === 0 ? 'stripes' : 'flames',
            trailId: b % 2 === 0 ? 'nitro_blue' : 'fire',
          }),
          isBot: true,
        });
      }
      room.carBotIds = botIds;

      room.carChaosSim = new CarChaosWorld(participants, room.carChaosSettings, true);
      room.matchReadyPlayers.clear();
      room.matchWaitingSync = true;
      room.matchReadyDeadlineMs = Date.now() + (room.sockets.size > 0 ? 45_000 : 2_500);
      room.introSkipVotes.clear();

      const initSnap = this.attachIntroSkipMeta(
        room,
        room.carChaosSim.getSnapshot(undefined, true),
      );
      const initPayload = JSON.stringify({ type: 'match_started', snapshot: initSnap });
      for (const ws of room.sockets.values()) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(initPayload);
        }
      }
      this.broadcastMatchSync(room);

      // Server loop: ~60 Hz, drift-corrected. Physics is fixed-step inside the sim (60 Hz);
      // binary state frames go out every NET_SEND_EVERY_STEPS physics steps (30 Hz, uniform in
      // sim time) with "latest state wins" back-pressure; the heavy JSON snapshot (HUD, items,
      // standings, events) is sent at 10 Hz or immediately when an event happens.
      const LOOP_MS = 1000 / 60;
      const FRAME_BACKLOG_BYTES = 12 * 1024;
      const JSON_BACKLOG_BYTES = 48 * 1024;
      let lastTickTime = performance.now();
      let nextTickAt = lastTickTime + LOOP_MS;
      let lastBroadcastStatus: string = room.carChaosSim.status;
      let lastSentStep = 0;
      let lastBotAiStep = -2;
      let lastJsonAt = 0;
      let lastKeyframeAt = 0;
      let lastSyncBroadcastAt = performance.now();

      const scheduleNext = () => {
        if (!room.carChaosSim || room.status === 'lobby') return;
        const delay = Math.max(1, Math.round(nextTickAt - performance.now()));
        room.loopTimer = setTimeout(safeTick, delay);
      };

      const safeTick = () => {
        try {
          runCarTick();
        } catch (err) {
          console.error('[CarChaos loop error]', err);
          nextTickAt = performance.now() + LOOP_MS;
          scheduleNext();
        }
      };

      const runCarTick = () => {
        const sim = room.carChaosSim;
        if (!sim) return;

        // Hold intro progression at t=0 until all connected players finish scene/shader loading
        let forceIntroStartBroadcast = false;
        if (room.matchWaitingSync && sim.status === 'intro' && sim.introElapsedMs === 0) {
          const allReady = this.evaluateRoomMatchReady(room);
          const nowSync = performance.now();
          if (!allReady && Date.now() < room.matchReadyDeadlineMs) {
            if (nowSync - lastSyncBroadcastAt >= 650) {
              lastSyncBroadcastAt = nowSync;
              this.broadcastMatchSync(room);
            }
            lastTickTime = nowSync;
            nextTickAt = nowSync + 25;
            scheduleNext();
            return;
          }
          room.matchWaitingSync = false;
          room.matchReadyDeadlineMs = 0;
          room.flushPendingSyncTick = undefined;
          this.broadcastMatchSync(room);
          forceIntroStartBroadcast = true;
          lastTickTime = nowSync - 16;
          nextTickAt = nowSync + LOOP_MS;
        } else if (!room.matchWaitingSync && sim.status === 'intro' && sim.introElapsedMs === 0) {
          const nowSync = performance.now();
          room.flushPendingSyncTick = undefined;
          forceIntroStartBroadcast = true;
          lastTickTime = nowSync - 16;
          nextTickAt = nowSync + LOOP_MS;
        }

        const now = performance.now();
        const stepDt = Math.min(0.067, Math.max(0.001, (now - lastTickTime) / 1000));
        lastTickTime = now;
        nextTickAt += LOOP_MS;
        if (now - nextTickAt > 100) {
          nextTickAt = now + LOOP_MS;
        }

        if (room.carBotIds.length > 0 && sim.status === 'playing' && sim.simStep - lastBotAiStep >= 2) {
          lastBotAiStep = sim.simStep;
          sim.stepBotDrivers(room.carBotIds, difficulty);
        }

        const adv = sim.advanceTick(stepDt);
        const curStatus = sim.status;
        const statusChanged = curStatus !== lastBroadcastStatus;

        // ---- fast channel: binary state frames at 30 Hz, latest-wins under back-pressure
        if (curStatus === 'playing' && sim.simStep - lastSentStep >= NET_SEND_EVERY_STEPS) {
          lastSentStep = sim.simStep;
          const base = encodeNetFrame(sim.getNetFrame());
          for (const [playerId, ws] of room.sockets.entries()) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            if (ws.bufferedAmount > FRAME_BACKLOG_BYTES) continue;
            const copy = Buffer.from(base);
            const ack = sim.getPlayerAck(playerId);
            patchNetFrameAck(copy, ack.ackSeq, ack.queueDepth, ack.lateCount);
            ws.send(copy, { binary: true });
          }
        }

        // ---- slow channel: compact cs_snap wire (full keyframe JSON on status changes / every 5s)
        const isKeyframe =
          statusChanged || adv.finishedNow || forceIntroStartBroadcast || now - lastKeyframeAt > 5000;
        const hasCriticalEvents = adv.hasEvents || statusChanged || adv.finishedNow || forceIntroStartBroadcast;
        const jsonInterval = curStatus === 'playing' ? 100 : curStatus === 'finished' ? 250 : 50;
        if (hasCriticalEvents || isKeyframe || now - lastJsonAt >= jsonInterval) {
          lastJsonAt = now;
          if (isKeyframe) lastKeyframeAt = now;
          const { snapshot: baseSnap, includeBoxes } = sim.flushSnapshot(isKeyframe, !isKeyframe);
          this.attachIntroSkipMeta(room, baseSnap);
          lastBroadcastStatus = baseSnap.status;
          if (baseSnap.carChaos) {
            baseSnap.carChaos.personalNotice = undefined;
          }
          const baseWire = isKeyframe ? null : encodeCarChaosWireSnapshot(baseSnap, includeBoxes);
          let sharedEncoded: string | null = null;
          for (const [playerId, ws] of room.sockets.entries()) {
            if (ws.readyState !== WebSocket.OPEN) continue;
            if (!hasCriticalEvents && !isKeyframe && ws.bufferedAmount > JSON_BACKLOG_BYTES) continue;
            const notice = sim.getPlayerNotice(playerId);
            if (!notice) {
              if (sharedEncoded === null) {
                sharedEncoded = isKeyframe
                  ? JSON.stringify({ type: 'snapshot', snapshot: baseSnap })
                  : JSON.stringify({ type: 'cs_snap', d: baseWire });
              }
              ws.send(sharedEncoded);
            } else if (isKeyframe) {
              this.send(ws, {
                type: 'snapshot',
                snapshot: {
                  ...baseSnap,
                  carChaos: baseSnap.carChaos ? { ...baseSnap.carChaos, personalNotice: notice } : undefined,
                },
              });
            } else {
              this.send(ws, {
                type: 'cs_snap',
                d: { ...baseWire!, n: notice },
              });
            }
          }
        }

        if (sim.status === 'finished' && !room.rewardsGranted) {
          room.rewardsGranted = true;
          room.status = 'finished';
          this.grantCarChaosRewards(room);
        }

        scheduleNext();
      };

      room.flushPendingSyncTick = () => {
        if (!room.carChaosSim || room.status === 'lobby') return;
        if (room.loopTimer) {
          clearTimeout(room.loopTimer);
          room.loopTimer = null;
        }
        room.flushPendingSyncTick = undefined;
        safeTick();
      };

      scheduleNext();
      return;
    }

    if (isHideSeekMode(room.mode)) {
      room.worldId = 'complex';
      room.sim = null;
      room.infectionSim = null;
      room.carChaosSim = null;
      room.hideSeekSim = new HideSeekWorld(
        room.members.map((m) => ({
          playerId: m.playerId,
          username: m.username,
          skin: m.skin,
        })),
        room.hideSeekSettings,
      );

      room.matchReadyPlayers.clear();
      room.matchWaitingSync = true;
      room.matchReadyDeadlineMs = Date.now() + (room.sockets.size > 0 ? 45_000 : 2_500);

      for (const [playerId, ws] of room.sockets.entries()) {
        this.send(ws, {
          type: 'match_started',
          snapshot: room.hideSeekSim.getSnapshotForPlayer(playerId),
        });
      }
      this.broadcastMatchSync(room);

      const TICK_MS = 1000 / 30;
      let lastSyncAt = Date.now();
      room.loopTimer = setInterval(() => {
        if (!room.hideSeekSim) return;
        if (room.matchWaitingSync) {
          const now = Date.now();
          if (!this.evaluateRoomMatchReady(room) && now < room.matchReadyDeadlineMs) {
            if (now - lastSyncAt >= 650) {
              lastSyncAt = now;
              this.broadcastMatchSync(room);
            }
            return;
          }
          room.matchWaitingSync = false;
          room.matchReadyDeadlineMs = 0;
          this.broadcastMatchSync(room);
        }
        room.hideSeekSim.step(TICK_MS / 1000);

        for (const [playerId, ws] of room.sockets.entries()) {
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= 64 * 1024) {
            this.send(ws, {
              type: 'snapshot',
              snapshot: room.hideSeekSim.getSnapshotForPlayer(playerId),
            });
          }
        }

        if (room.hideSeekSim.status === 'finished' && !room.rewardsGranted) {
          room.rewardsGranted = true;
          room.status = 'finished';
          this.grantHideSeekRewards(room);
        }
      }, TICK_MS);
      return;
    }

    if (isInfectionMode(room.mode)) {
      room.worldId = 'lab';
      room.sim = null;
      room.hideSeekSim = null;
      room.infectionSim = new InfectionWorld(
        room.members.map((m) => ({
          playerId: m.playerId,
          username: m.username,
          skin: m.skin,
        })),
        room.infectionSettings,
      );
      room.matchReadyPlayers.clear();
      room.matchWaitingSync = true;
      room.matchReadyDeadlineMs = Date.now() + (room.sockets.size > 0 ? 45_000 : 2_500);

      for (const [playerId, ws] of room.sockets.entries()) {
        this.send(ws, {
          type: 'match_started',
          snapshot: room.infectionSim.getSnapshotForPlayer(playerId),
        });
      }
      this.broadcastMatchSync(room);

      const TICK_MS = 1000 / 30;
      let lastSyncAt = Date.now();
      room.loopTimer = setInterval(() => {
        if (!room.infectionSim) return;
        if (room.matchWaitingSync) {
          const now = Date.now();
          if (!this.evaluateRoomMatchReady(room) && now < room.matchReadyDeadlineMs) {
            if (now - lastSyncAt >= 650) {
              lastSyncAt = now;
              this.broadcastMatchSync(room);
            }
            return;
          }
          room.matchWaitingSync = false;
          room.matchReadyDeadlineMs = 0;
          this.broadcastMatchSync(room);
        }
        room.infectionSim.step(TICK_MS / 1000);

        for (const [playerId, ws] of room.sockets.entries()) {
          if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= 64 * 1024) {
            this.send(ws, {
              type: 'snapshot',
              snapshot: room.infectionSim.getSnapshotForPlayer(playerId),
            });
          }
        }

        if (room.infectionSim.status === 'finished' && !room.rewardsGranted) {
          room.rewardsGranted = true;
          room.status = 'finished';
          this.grantInfectionRewards(room);
        }
      }, TICK_MS);
      return;
    }

    // Classic race mode
    room.infectionSim = null;
    room.hideSeekSim = null;
    room.carChaosSim = null;
    const teamSlots = new Map<number, number>();
    const configs: PlayerInitConfig[] = room.members.map((m) => {
      const slot = teamSlots.get(m.teamId) ?? 0;
      teamSlots.set(m.teamId, slot + 1);
      return {
        playerId: m.playerId,
        username: m.username,
        teamId: m.teamId,
        slotIndex: slot,
        skin: m.skin,
      };
    });

    const mode: GameMode = room.mode;
    room.sim = new PhysicsWorld(room.worldId, mode, configs, room.ropeLength);
    room.matchReadyPlayers.clear();
    room.matchWaitingSync = true;
    room.matchReadyDeadlineMs = Date.now() + (room.sockets.size > 0 ? 45_000 : 2_500);

    this.broadcastRoom(room, {
      type: 'match_started',
      snapshot: room.sim.getSnapshot(),
    });
    this.broadcastMatchSync(room);

    const TICK_MS = 1000 / 30;
    let lastSyncAt = Date.now();
    room.loopTimer = setInterval(() => {
      if (!room.sim) return;
      if (room.matchWaitingSync) {
        const now = Date.now();
        if (!this.evaluateRoomMatchReady(room) && now < room.matchReadyDeadlineMs) {
          if (now - lastSyncAt >= 650) {
            lastSyncAt = now;
            this.broadcastMatchSync(room);
          }
          return;
        }
        room.matchWaitingSync = false;
        room.matchReadyDeadlineMs = 0;
        this.broadcastMatchSync(room);
      }
      const snap = room.sim.step(TICK_MS / 1000);
      for (const ev of snap.events) {
        if (ev.type === 'revive' && ev.teamId !== undefined) {
          for (const m of room.members) {
            if (m.teamId === ev.teamId && m.playerId !== ev.playerId) {
              room.reviveCounts.set(m.playerId, (room.reviveCounts.get(m.playerId) ?? 0) + 1);
            }
          }
        }
      }

      this.broadcastRoom(room, { type: 'snapshot', snapshot: snap });

      if (snap.status === 'finished' && !room.rewardsGranted) {
        room.rewardsGranted = true;
        room.status = 'finished';
        this.grantMatchRewards(room, snap.winnerTeamId);
      }
    }, TICK_MS);
  }

  private grantHideSeekRewards(room: ActiveRoom): void {
    if (!room.hideSeekSim) return;
    const winner = room.hideSeekSim.winnerFaction;
    const finalRoles = room.hideSeekSim.getFinalRoles();
    const roleMap = new Map(finalRoles.map((r) => [r.playerId, r]));

    for (const m of room.members) {
      const info = roleMap.get(m.playerId);
      const won =
        (winner === 'seeker' && info?.trueRole === 'seeker') ||
        (winner === 'hiders' && info?.trueRole === 'hider');
      const xpEarned = won ? 140 : 60;
      const coinsEarned = won ? 120 : 45;

      const updated = storage.recordMatchReward(m.playerId, {
        won,
        xpEarned,
        coinsEarned,
      });
      const ws = room.sockets.get(m.playerId);
      if (ws && updated) {
        this.send(ws, {
          type: 'match_rewards',
          profile: updated,
          won,
          xpEarned,
          coinsEarned,
        });
      }
    }
  }

  private grantInfectionRewards(room: ActiveRoom): void {
    if (!room.infectionSim) return;
    const winner = room.infectionSim.winnerFaction;
    const finalRoles = room.infectionSim.getFinalRoles();
    const roleMap = new Map(finalRoles.map((r) => [r.playerId, r]));

    for (const m of room.members) {
      const info = roleMap.get(m.playerId);
      const won =
        (winner === 'survivors' && info?.trueRole === 'survivor') ||
        (winner === 'infected' && info?.trueRole === 'infected');
      const xpEarned = won ? 140 : 60;
      const coinsEarned = won ? 120 : 45;

      const updated = storage.recordMatchReward(m.playerId, {
        won,
        xpEarned,
        coinsEarned,
      });
      const ws = room.sockets.get(m.playerId);
      if (ws && updated) {
        this.send(ws, {
          type: 'match_rewards',
          profile: updated,
          won,
          xpEarned,
          coinsEarned,
        });
      }
    }
  }

  private grantMatchRewards(room: ActiveRoom, winnerTeamId: number | null): void {
    if (!room.sim) return;
    const winTeam = room.sim.teams.find((t) => t.teamId === winnerTeamId);
    const winPlayers = room.members.filter((m) => m.teamId === winnerTeamId);

    if (winTeam && winTeam.finishTimeMs) {
      const meta = TEAM_META[winTeam.teamId % TEAM_META.length];
      storage.addLeaderboardEntry({
        worldId: room.worldId,
        mode: room.mode,
        teamName: meta.name,
        playerNames: winPlayers.map((p) => p.username),
        timeMs: winTeam.finishTimeMs,
      });
    }

    for (const m of room.members) {
      const won = m.teamId === winnerTeamId;
      const xpEarned = won ? 140 : 60;
      const coinsEarned = won ? 120 : 45;
      const revives = room.reviveCounts.get(m.playerId) ?? 0;
      const teamFinish = room.sim.teams.find((t) => t.teamId === m.teamId)?.finishTimeMs ?? null;
      const updated = storage.recordMatchReward(m.playerId, {
        won,
        xpEarned,
        coinsEarned,
        revives,
        worldId: won ? room.worldId : undefined,
        finishTimeMs: won ? teamFinish : null,
      });
      const ws = room.sockets.get(m.playerId);
      if (ws && updated) {
        this.send(ws, {
          type: 'match_rewards',
          profile: updated,
          won,
          xpEarned,
          coinsEarned,
        });
      }
    }
  }

  private grantCarChaosRewards(room: ActiveRoom): void {
    if (!room.carChaosSim) return;
    const standings = room.carChaosSim.getStandings();
    const byId = new Map(standings.map((s) => [s.playerId, s]));
    const first = standings.find((s) => !s.playerId.startsWith('carbot_')) || standings[0];
    if (first && first.finished && first.finishTimeMs && !first.playerId.startsWith('carbot_')) {
      const modeLabel =
        room.carChaosSettings.raceFormat === 'knockout'
          ? `VELTRIX GP Eliminazione (${room.carChaosSettings.knockoutIntervalSec}s)`
          : `VELTRIX GP (${room.carChaosSettings.laps} Giri)`;
      storage.addLeaderboardEntry({
        worldId: 'circuit',
        mode: modeLabel,
        teamName: 'Gran Premio Arcade',
        playerNames: [first.username],
        timeMs: first.finishTimeMs,
      });
    }

    for (const m of room.members) {
      const entry = byId.get(m.playerId);
      const rank = entry?.rank ?? room.members.length;
      const won = rank === 1;
      const xpEarned = won ? 150 : rank === 2 ? 105 : 65;
      const coinsEarned = won ? 130 : rank === 2 ? 85 : 50;

      const updated = storage.recordMatchReward(m.playerId, {
        won,
        xpEarned,
        coinsEarned,
        worldId: entry?.finished ? 'circuit' : undefined,
        finishTimeMs: entry?.finishTimeMs ?? null,
      });
      const ws = room.sockets.get(m.playerId);
      if (ws && updated) {
        this.send(ws, {
          type: 'match_rewards',
          profile: updated,
          won,
          xpEarned,
          coinsEarned,
        });
      }
      if (updated) {
        this.notifyFriendsPresence(m.playerId, this.isPlayerOnline(m.playerId));
      }
    }
  }

  private resetToLobby(room: ActiveRoom): void {
    if (room.loopTimer) {
      clearTimeout(room.loopTimer);
      clearInterval(room.loopTimer);
      room.loopTimer = null;
    }
    room.sim = null;
    room.infectionSim = null;
    room.hideSeekSim = null;
    room.carChaosSim = null;
    room.carBotIds = [];
    room.matchReadyPlayers.clear();
    room.matchReadyDeadlineMs = 0;
    room.matchWaitingSync = false;
    room.flushPendingSyncTick = undefined;
    room.introSkipVotes.clear();
    room.status = 'lobby';
    for (const m of room.members) m.ready = false;
    this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
  }

  private getMatchSyncStatus(room: ActiveRoom): { waiting: boolean; readyCount: number; totalCount: number } {
    let totalCount = 0;
    let readyCount = 0;
    for (const [pid, ws] of room.sockets.entries()) {
      if (ws.readyState === WebSocket.OPEN) {
        totalCount++;
        if (room.matchReadyPlayers.has(pid)) {
          readyCount++;
        }
      }
    }
    return {
      waiting: room.matchWaitingSync,
      readyCount,
      totalCount: Math.max(totalCount, room.members.length > 0 && totalCount === 0 ? room.members.length : totalCount),
    };
  }

  private sendMatchSyncTo(ws: WebSocket, room: ActiveRoom): void {
    const status = this.getMatchSyncStatus(room);
    this.send(ws, {
      type: 'match_sync',
      waiting: status.waiting,
      readyCount: status.readyCount,
      totalCount: status.totalCount,
    });
  }

  private broadcastMatchSync(room: ActiveRoom): void {
    const status = this.getMatchSyncStatus(room);
    const payload = JSON.stringify({
      type: 'match_sync',
      waiting: status.waiting,
      readyCount: status.readyCount,
      totalCount: status.totalCount,
    });
    for (const ws of room.sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  private getIntroSkipVoteState(room: ActiveRoom): { voters: string[]; required: number } {
    const activeIds = new Set<string>();
    for (const m of room.members) {
      if (room.sockets.has(m.playerId)) {
        activeIds.add(m.playerId);
      }
    }
    const voters: string[] = [];
    for (const pid of room.introSkipVotes) {
      if (activeIds.has(pid)) voters.push(pid);
    }
    return { voters, required: activeIds.size };
  }

  private attachIntroSkipMeta<T extends { status: string; carChaos?: { introSkipVotes?: string[]; introSkipRequired?: number } }>(
    room: ActiveRoom,
    snap: T,
  ): T {
    if (snap.status === 'intro' && snap.carChaos) {
      const { voters, required } = this.getIntroSkipVoteState(room);
      snap.carChaos.introSkipVotes = voters;
      snap.carChaos.introSkipRequired = Math.max(1, required);
    }
    return snap;
  }

  private broadcastIntroVoteSnapshot(room: ActiveRoom, asKeyframe: boolean): void {
    if (!room.carChaosSim) return;
    const baseSnap = this.attachIntroSkipMeta(
      room,
      room.carChaosSim.getSnapshot(undefined, asKeyframe, !asKeyframe, false),
    );
    const payload = asKeyframe
      ? JSON.stringify({ type: 'snapshot', snapshot: baseSnap })
      : JSON.stringify({
          type: 'cs_snap',
          d: encodeCarChaosWireSnapshot(baseSnap, false),
        });
    for (const ws of room.sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  private evaluateRoomMatchReady(room: ActiveRoom): boolean {
    if (room.status !== 'playing' || !room.matchWaitingSync) {
      return false;
    }
    let openCount = 0;
    let readyCount = 0;
    for (const [pid, ws] of room.sockets.entries()) {
      if (ws.readyState === WebSocket.OPEN) {
        openCount++;
        if (room.matchReadyPlayers.has(pid)) {
          readyCount++;
        }
      }
    }
    const allReady = openCount > 0 && readyCount >= openCount;
    if (allReady) {
      room.matchWaitingSync = false;
      room.matchReadyDeadlineMs = 0;
      this.broadcastMatchSync(room);
      return true;
    }
    return false;
  }

  private evaluateIntroSkip(room: ActiveRoom): boolean {
    if (room.status !== 'playing' || !room.carChaosSim || room.carChaosSim.status !== 'intro') {
      return false;
    }
    const { voters, required } = this.getIntroSkipVoteState(room);
    if (required > 0 && voters.length >= required) {
      room.matchWaitingSync = false;
      room.matchReadyDeadlineMs = 0;
      room.carChaosSim.skipIntro();
      this.broadcastMatchSync(room);
      this.broadcastIntroVoteSnapshot(room, true);
      return true;
    }
    return false;
  }

  private destroyRoom(room: ActiveRoom): void {
    this.clearRoomInvites(room.roomId);
    room.flushPendingSyncTick = undefined;
    if (room.loopTimer) {
      clearTimeout(room.loopTimer);
      clearInterval(room.loopTimer);
      room.loopTimer = null;
    }
    for (const t of room.disconnectTimers.values()) clearTimeout(t);
    this.rooms.delete(room.roomId);
    this.codeToRoomId.delete(room.code);
  }

  public close(): void {
    clearInterval(this.heartbeatTimer);
    for (const room of Array.from(this.rooms.values())) {
      this.destroyRoom(room);
    }
    for (const client of this.wss.clients) {
      try {
        client.terminate();
      } catch {
        // ignore
      }
    }
    try {
      this.wss.close();
    } catch {
      // ignore
    }
  }
}
