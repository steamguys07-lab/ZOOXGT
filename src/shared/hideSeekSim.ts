import {
  COMPLEX_BLOCKS,
  COMPLEX_BOUNDS,
  COMPLEX_HIDER_SPAWNS,
  COMPLEX_HIDING_SPOTS,
  COMPLEX_SEEKER_SPAWNS,
  createInitialComplexDoors,
  createInitialHidingSpots,
  getComplexRoomAt,
  hasComplexLineOfSight,
} from './complexMap.ts';
import type {
  CharacterSkin,
  GameEvent,
  GameMode,
  HideSeekDoorState,
  HideSeekMatchState,
  HideSeekPhase,
  HideSeekRole,
  HideSeekSettings,
  HidingSpotState,
  MatchSnapshot,
  PlayerInput,
  PlayerSimState,
  Vec3,
} from './types.ts';
import { DEFAULT_HIDESEEK_SETTINGS } from './types.ts';

const PLAYER_RADIUS = 0.44;
const BASE_HIDER_SPEED = 6.6;
const BASE_SEEKER_SPEED = 6.9;
const CAPTURE_RANGE = 2.35;
const HIDE_SPOT_RANGE = 2.15;
export const MAX_HIDE_STAY_SEC = 22;

export interface HideSeekPlayerInit {
  playerId: string;
  username: string;
  skin: CharacterSkin;
}

interface InternalHSPlayer extends PlayerSimState {
  trueRole: HideSeekRole;
  alive: boolean;
  hiddenSpotId: string | null;
  hideRemainingSec: number;
  entryPos: Vec3 | null;
  captureCooldown: number;
  flashlightRadius: number;
  visibleToSeeker: boolean;
  attackTimer: number;
  personalNotice: string;
  personalNoticeTimer: number;
  hideDebounce: boolean;
}

export class HideSeekWorld {
  public mode: GameMode = 'hideseek';
  public settings: HideSeekSettings;
  public tick = 0;
  public elapsedMs = 0;
  public totalDurationMs: number;
  public timeRemainingMs: number;
  public status: 'countdown' | 'playing' | 'finished' = 'playing';
  public phase: HideSeekPhase = 'hiding';
  public countdownSec = 0;
  public hideTimer: number;
  public winnerFaction: 'seeker' | 'hiders' | null = null;
  public winReason = '';

  public players: InternalHSPlayer[] = [];
  public doors: HideSeekDoorState[];
  public hidingSpots: HidingSpotState[];

  private inputs: Map<string, PlayerInput> = new Map();
  private events: GameEvent[] = [];
  private spotOccupants: Map<string, string> = new Map();

  constructor(
    playerConfigs: HideSeekPlayerInit[],
    settings: HideSeekSettings = DEFAULT_HIDESEEK_SETTINGS,
  ) {
    const hideSec =
      settings.hideTimeSec === 10 || settings.hideTimeSec === 20 ? settings.hideTimeSec : 15;
    const durMin =
      settings.durationMinutes === 3 || settings.durationMinutes === 7
        ? settings.durationMinutes
        : 5;

    this.settings = {
      durationMinutes: durMin,
      hideTimeSec: hideSec,
      seekerSpeed: Math.max(0.75, Math.min(1.45, Number(settings.seekerSpeed) || 1.06)),
      hiderSpeed: Math.max(0.75, Math.min(1.4, Number(settings.hiderSpeed) || 1.0)),
      seekerFlashlightRadius: Math.max(4.5, Math.min(14, Number(settings.seekerFlashlightRadius) || 8.5)),
      hiderFlashlightRadius: Math.max(4.5, Math.min(14, Number(settings.hiderFlashlightRadius) || 8.5)),
      lightIntensity: Math.max(0.6, Math.min(2.2, Number(settings.lightIntensity) || 1.35)),
      darknessIntensity: Math.max(0.6, Math.min(1.0, Number(settings.darknessIntensity) ?? 0.96)),
      lightSoftness: Math.max(0.1, Math.min(1.0, Number(settings.lightSoftness) || 0.55)),
      captureCooldownSec: Math.max(1, Math.min(8, Number(settings.captureCooldownSec) || 3)),
      initialSeekerCount: settings.initialSeekerCount === 2 ? 2 : 1,
    };

    this.hideTimer = this.settings.hideTimeSec;
    this.totalDurationMs = this.settings.durationMinutes * 60 * 1000;
    this.timeRemainingMs = this.totalDurationMs;

    this.doors = createInitialComplexDoors();
    this.hidingSpots = createInitialHidingSpots();

    const indices = playerConfigs.map((_, idx) => idx);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const maxSeekers = Math.max(1, playerConfigs.length - 1);
    const seekerCount = Math.min(this.settings.initialSeekerCount, maxSeekers);
    const seekerSet = new Set<string>();
    for (let i = 0; i < seekerCount; i++) {
      seekerSet.add(playerConfigs[indices[i]].playerId);
    }

    let seekerIdx = 0;
    let hiderIdx = 0;

    playerConfigs.forEach((cfg, idx) => {
      const isSeeker = seekerSet.has(cfg.playerId);
      const spawn = isSeeker
        ? COMPLEX_SEEKER_SPAWNS[seekerIdx++ % COMPLEX_SEEKER_SPAWNS.length]
        : COMPLEX_HIDER_SPAWNS[hiderIdx++ % COMPLEX_HIDER_SPAWNS.length];

      this.players.push({
        playerId: cfg.playerId,
        username: cfg.username,
        teamId: isSeeker ? 0 : 1,
        slotIndex: idx,
        skin: cfg.skin,
        pos: { x: spawn.x, y: 0, z: spawn.z },
        vel: { x: 0, y: 0, z: 0 },
        yaw: isSeeker ? 0 : Math.PI,
        grounded: true,
        onIce: false,
        onMud: false,
        isKO: false,
        koTimer: 0,
        animState: 'idle',
        rollCooldown: 0,
        grabbing: false,
        checkpointIndex: 0,
        finished: false,
        finishTimeMs: null,
        connected: true,
        coyoteTimer: 0,
        jumpBuffer: 0,
        stumbleTimer: 0,
        trueRole: isSeeker ? 'seeker' : 'hider',
        hsRole: isSeeker ? 'seeker' : 'hider',
        alive: true,
        hiddenSpotId: null,
        hideRemainingSec: MAX_HIDE_STAY_SEC,
        hideMaxSec: MAX_HIDE_STAY_SEC,
        entryPos: null,
        captureCooldown: 0,
        flashlightRadius: isSeeker
          ? this.settings.seekerFlashlightRadius
          : this.settings.hiderFlashlightRadius,
        visibleToSeeker: false,
        attackTimer: 0,
        personalNotice: isSeeker
          ? `SEI IL CERCATORE! Attendi ${this.settings.hideTimeSec}s prima della caccia.`
          : `NASCONDITI! Hai ${this.settings.hideTimeSec} secondi prima che esca il Cercatore!`,
        personalNoticeTimer: 5.5,
        hideDebounce: false,
      });
    });
  }

  public setInput(playerId: string, input: PlayerInput): void {
    this.inputs.set(playerId, input);
  }

  public setPlayerConnected(playerId: string, connected: boolean): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (p) p.connected = connected;
  }

  public step(dt: number): void {
    const clampedDt = Math.min(Math.max(dt, 0.005), 0.05);
    this.tick++;
    this.events = [];

    if (this.phase === 'finished') {
      for (const p of this.players) {
        if (!p.alive) {
          p.animState = 'ko';
        } else {
          const won =
            (this.winnerFaction === 'seeker' && p.trueRole === 'seeker') ||
            (this.winnerFaction === 'hiders' && p.trueRole === 'hider');
          p.animState = won ? 'victory' : 'defeat';
        }
      }
      return;
    }

    for (const spot of this.hidingSpots) {
      if (spot.animTimer > 0) spot.animTimer = Math.max(0, spot.animTimer - clampedDt);
      if (spot.cooldownTimer > 0) spot.cooldownTimer = Math.max(0, spot.cooldownTimer - clampedDt);
    }

    if (this.phase === 'hiding') {
      this.hideTimer = Math.max(0, this.hideTimer - clampedDt);
      if (this.hideTimer <= 0) {
        this.phase = 'hunting';
        this.events.push({ type: 'hunt_start' });
        for (const p of this.players) {
          if (p.alive) {
            p.personalNotice =
              p.trueRole === 'seeker'
                ? 'CACCIA INIZIATA! Esplora con la torcia e cattura tutti!'
                : 'IL CERCATORE È LIBERO! Attento alla sua torcia!';
            p.personalNoticeTimer = 4.5;
          }
        }
      }
    } else if (this.phase === 'hunting') {
      this.elapsedMs += clampedDt * 1000;
      this.timeRemainingMs = Math.max(0, this.totalDurationMs - this.elapsedMs);
    }

    this.updateDoors();

    for (const p of this.players) {
      this.stepPlayer(p, clampedDt);
    }

    this.solvePlayerCollisions();
    this.evaluateHideSeekRules(clampedDt);
  }

  private updateDoors(): void {
    for (const d of this.doors) {
      if (d.kind === 'lockdown') {
        d.open = this.phase !== 'hiding';
        continue;
      }
      d.open = this.players.some(
        (p) =>
          p.alive &&
          !p.hiddenSpotId &&
          Math.abs(p.pos.x - d.pos.x) < d.size.x * 0.5 + 2.0 &&
          Math.abs(p.pos.z - d.pos.z) < d.size.z * 0.5 + 2.0,
      );
    }
  }

  private stepPlayer(p: InternalHSPlayer, dt: number): void {
    if (p.personalNoticeTimer > 0) {
      p.personalNoticeTimer = Math.max(0, p.personalNoticeTimer - dt);
      if (p.personalNoticeTimer === 0) p.personalNotice = '';
    }

    if (!p.alive) {
      p.animState = 'ko';
      p.vel.x = 0;
      p.vel.z = 0;
      return;
    }

    if (p.captureCooldown > 0) p.captureCooldown = Math.max(0, p.captureCooldown - dt);
    if (p.attackTimer > 0) p.attackTimer = Math.max(0, p.attackTimer - dt);

    if (p.hiddenSpotId) {
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      p.animState = 'idle';
      return;
    }

    const input = this.inputs.get(p.playerId);
    const len = input ? Math.hypot(input.moveX, input.moveZ) : 0;
    const nx = input && len > 1 ? input.moveX / len : input?.moveX || 0;
    const nz = input && len > 1 ? input.moveZ / len : input?.moveZ || 0;

    // Fixed 90° Top-Down orientation (cameraYaw = 0: W = -Z Up, D = +X Right)
    const worldDirX = nx;
    const worldDirZ = nz;

    const maxSpeed =
      p.trueRole === 'seeker'
        ? BASE_SEEKER_SPEED * this.settings.seekerSpeed
        : BASE_HIDER_SPEED * this.settings.hiderSpeed;

    if (Math.hypot(worldDirX, worldDirZ) > 0.08) {
      p.vel.x += (worldDirX * maxSpeed - p.vel.x) * Math.min(1, 16 * dt);
      p.vel.z += (worldDirZ * maxSpeed - p.vel.z) * Math.min(1, 16 * dt);
      const targetYaw = Math.atan2(worldDirX, worldDirZ);
      let diff = targetYaw - p.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.yaw += diff * Math.min(1, 16 * dt);
    } else {
      p.vel.x *= Math.max(0, 1 - 14 * dt);
      p.vel.z *= Math.max(0, 1 - 14 * dt);
    }

    p.pos.x += p.vel.x * dt;
    p.pos.y = 0;
    p.pos.z += p.vel.z * dt;
    p.grounded = true;

    this.resolveComplexCollisions(p);

    const hSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (p.attackTimer > 0) {
      p.animState = 'attack';
    } else if (hSpeed > 3.8) {
      p.animState = 'run';
    } else if (hSpeed > 0.4) {
      p.animState = 'walk';
    } else {
      p.animState = 'idle';
    }
  }

  private resolveComplexCollisions(p: InternalHSPlayer): void {
    p.pos.x = Math.max(
      COMPLEX_BOUNDS.minX + PLAYER_RADIUS,
      Math.min(COMPLEX_BOUNDS.maxX - PLAYER_RADIUS, p.pos.x),
    );
    p.pos.z = Math.max(
      COMPLEX_BOUNDS.minZ + PLAYER_RADIUS,
      Math.min(COMPLEX_BOUNDS.maxZ - PLAYER_RADIUS, p.pos.z),
    );

    const collideAABB = (cx: number, cz: number, sx: number, sz: number) => {
      const halfX = sx * 0.5 + PLAYER_RADIUS;
      const halfZ = sz * 0.5 + PLAYER_RADIUS;
      const dx = p.pos.x - cx;
      const dz = p.pos.z - cz;
      if (Math.abs(dx) < halfX && Math.abs(dz) < halfZ) {
        const overlapX = halfX - Math.abs(dx);
        const overlapZ = halfZ - Math.abs(dz);
        if (overlapX < overlapZ) {
          p.pos.x += (dx >= 0 ? 1 : -1) * overlapX;
          p.vel.x = 0;
        } else {
          p.pos.z += (dz >= 0 ? 1 : -1) * overlapZ;
          p.vel.z = 0;
        }
      }
    };

    for (const b of COMPLEX_BLOCKS) {
      collideAABB(b.pos.x, b.pos.z, b.size.x, b.size.z);
    }

    for (const hs of COMPLEX_HIDING_SPOTS) {
      collideAABB(hs.pos.x, hs.pos.z, hs.size.x, hs.size.z);
    }

    for (const d of this.doors) {
      if (!d.open) {
        collideAABB(d.pos.x, d.pos.z, d.size.x, d.size.z);
      }
    }
  }

  private solvePlayerCollisions(): void {
    const minDist = PLAYER_RADIUS * 1.8;
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i];
      if (!a.alive || a.hiddenSpotId) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive || b.hiddenSpotId) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < minDist && d > 0.001) {
          const nx = dx / d;
          const nz = dz / d;
          const push = (minDist - d) * 0.5;
          a.pos.x -= nx * push;
          a.pos.z -= nz * push;
          b.pos.x += nx * push;
          b.pos.z += nz * push;
        }
      }
    }
  }

  private findNearbyHidingSpot(p: InternalHSPlayer): HidingSpotState | null {
    let best: HidingSpotState | null = null;
    let bestDist = HIDE_SPOT_RANGE;
    for (const spot of this.hidingSpots) {
      const d = Math.hypot(spot.pos.x - p.pos.x, spot.pos.z - p.pos.z);
      if (d <= bestDist) {
        bestDist = d;
        best = spot;
      }
    }
    return best;
  }

  private enterHidingSpot(p: InternalHSPlayer, spot: HidingSpotState): void {
    p.entryPos = { ...p.pos };
    p.hiddenSpotId = spot.id;
    p.hideRemainingSec = MAX_HIDE_STAY_SEC;
    p.pos = { x: spot.pos.x, y: 0, z: spot.pos.z };
    p.vel = { x: 0, y: 0, z: 0 };
    spot.occupied = true;
    spot.animTimer = 0.6;
    this.spotOccupants.set(spot.id, p.playerId);
    this.events.push({ type: 'hide_enter', playerId: p.playerId, pos: { ...spot.pos } });
  }

  private exitHidingSpot(p: InternalHSPlayer, forced = false): void {
    if (!p.hiddenSpotId) return;
    const spot = this.hidingSpots.find((s) => s.id === p.hiddenSpotId);
    if (spot) {
      spot.occupied = false;
      spot.animTimer = 0.6;
      spot.cooldownTimer = forced ? 4.5 : 1.5;
      this.spotOccupants.delete(spot.id);
    }
    if (p.entryPos) {
      p.pos = { ...p.entryPos };
    } else if (spot) {
      const def = COMPLEX_HIDING_SPOTS.find((d) => d.id === spot.id);
      const rot = def?.rotY || 0;
      p.pos = {
        x: spot.pos.x + Math.sin(rot) * 1.4,
        y: 0,
        z: spot.pos.z + Math.cos(rot) * 1.4,
      };
    }
    p.entryPos = null;
    p.hiddenSpotId = null;
    p.hideRemainingSec = MAX_HIDE_STAY_SEC;
    this.resolveComplexCollisions(p);
    if (forced) {
      p.personalNotice = 'Troppo tempo nello stesso nascondiglio! Cambia posizione!';
      p.personalNoticeTimer = 3.5;
    }
    this.events.push({ type: 'hide_exit', playerId: p.playerId, pos: { ...p.pos } });
  }

  private findClosestCapturableHider(seeker: InternalHSPlayer): InternalHSPlayer | null {
    let best: InternalHSPlayer | null = null;
    let bestDist = CAPTURE_RANGE;
    for (const h of this.players) {
      if (!h.alive || h.trueRole !== 'hider' || h.hiddenSpotId) continue;
      const d = Math.hypot(h.pos.x - seeker.pos.x, h.pos.z - seeker.pos.z);
      if (d <= bestDist && hasComplexLineOfSight(seeker.pos.x, seeker.pos.z, h.pos.x, h.pos.z, this.doors)) {
        bestDist = d;
        best = h;
      }
    }
    return best;
  }

  private evaluateHideSeekRules(dt: number): void {
    for (const p of this.players) {
      if (!p.alive || p.trueRole !== 'hider') continue;
      const input = this.inputs.get(p.playerId);
      const wantHideToggle = Boolean(input?.hide);
      const wantExit = Boolean(input?.exitHide);

      if (p.hiddenSpotId) {
        if (this.phase === 'hunting') {
          p.hideRemainingSec = Math.max(0, p.hideRemainingSec - dt);
        }
        if (p.hideRemainingSec <= 0) {
          this.exitHidingSpot(p, true);
        } else if (wantExit || (wantHideToggle && !p.hideDebounce)) {
          this.exitHidingSpot(p, false);
        }
      } else if (wantHideToggle && !p.hideDebounce) {
        const spot = this.findNearbyHidingSpot(p);
        if (spot && !spot.occupied && spot.cooldownTimer <= 0) {
          this.enterHidingSpot(p, spot);
        }
      }
      p.hideDebounce = wantHideToggle;
    }

    const seekers = this.players.filter((p) => p.alive && p.trueRole === 'seeker');
    for (const p of this.players) {
      if (p.trueRole !== 'hider' || !p.alive || p.hiddenSpotId || this.phase !== 'hunting') {
        p.visibleToSeeker = false;
        continue;
      }
      let seen = false;
      for (const s of seekers) {
        const dist = Math.hypot(p.pos.x - s.pos.x, p.pos.z - s.pos.z);
        if (
          dist <= s.flashlightRadius &&
          hasComplexLineOfSight(s.pos.x, s.pos.z, p.pos.x, p.pos.z, this.doors)
        ) {
          seen = true;
          break;
        }
      }
      p.visibleToSeeker = seen;
    }

    if (this.phase === 'hunting') {
      for (const s of seekers) {
        const input = this.inputs.get(s.playerId);
        if (input?.capture && s.captureCooldown <= 0) {
          const target = this.findClosestCapturableHider(s);
          if (target) {
            s.captureCooldown = this.settings.captureCooldownSec;
            s.attackTimer = 0.45;
            s.animState = 'attack';
            target.alive = false;
            target.isKO = true;
            target.hiddenSpotId = null;
            target.entryPos = null;
            target.visibleToSeeker = false;
            target.personalNotice = 'SEI STATO TROVATO!';
            target.personalNoticeTimer = 6.0;

            this.events.push({
              type: 'capture',
              playerId: s.playerId,
              targetId: target.playerId,
              pos: { ...target.pos },
              label: target.username,
            });
          }
        }
      }
    }

    const aliveHiders = this.players.filter((p) => p.trueRole === 'hider' && p.alive).length;
    if (aliveHiders === 0) {
      this.winnerFaction = 'seeker';
      this.winReason = 'Il Cercatore ha catturato tutti i giocatori nascosti!';
      this.phase = 'finished';
      this.status = 'finished';
      return;
    }

    if (this.phase === 'hunting' && this.timeRemainingMs <= 0) {
      this.winnerFaction = 'hiders';
      this.winReason = 'Tempo scaduto! I giocatori rimasti nascosti hanno vinto!';
      this.phase = 'finished';
      this.status = 'finished';
    }
  }

  /**
   * Symmetric visibility-filtered snapshot per viewer:
   * - BOTH Seekers and Hiders only see other players who are unhidden, within THAT viewer's flashlight radius,
   *   and inside unbroken wall/door line-of-sight!
   * - Hidden players have their flashlight OFF, so they see nobody outside while hidden.
   * - Eliminated spectators and post-match players see remaining active players.
   */
  public getSnapshotForPlayer(viewerId: string): MatchSnapshot {
    const viewer = this.players.find((p) => p.playerId === viewerId) || this.players[0];
    const isFinished = this.phase === 'finished';
    const viewerIsSeeker = viewer?.trueRole === 'seeker';
    const viewerAlive = viewer?.alive !== false;

    const totalHiders = this.players.filter((p) => p.trueRole === 'hider').length;
    const aliveHiders = this.players.filter((p) => p.trueRole === 'hider' && p.alive).length;
    const capturedCount = totalHiders - aliveHiders;
    const seekerCount = this.players.filter((p) => p.trueRole === 'seeker').length;

    const currentRoom = viewer ? getComplexRoomAt(viewer.pos.x, viewer.pos.z) : getComplexRoomAt(0, 0);

    let canCaptureTarget = false;
    let nearbyHidingSpot: HideSeekMatchState['nearbyHidingSpot'] = null;

    if (viewer && viewerAlive && this.phase !== 'finished') {
      if (viewerIsSeeker && this.phase === 'hunting') {
        canCaptureTarget = Boolean(this.findClosestCapturableHider(viewer));
      } else if (!viewerIsSeeker && !viewer.hiddenSpotId) {
        const near = this.findNearbyHidingSpot(viewer);
        if (near) {
          nearbyHidingSpot = {
            id: near.id,
            kind: near.kind,
            label: near.label,
            occupied: near.occupied,
            cooldown: Math.ceil(near.cooldownTimer),
          };
        }
      }
    }

    const revealedRoles: Record<string, HideSeekRole> | undefined = isFinished
      ? Object.fromEntries(this.players.map((p) => [p.playerId, p.trueRole]))
      : undefined;

    const visiblePlayers: PlayerSimState[] = [];
    for (const p of this.players) {
      const isSelf = p.playerId === viewerId;

      if (!isFinished && !isSelf) {
        // Hidden or eliminated players are never shown to alive players
        if (!p.alive || p.hiddenSpotId) {
          continue;
        }
        // Alive viewers (BOTH Seeker & Hider) only see others inside their own flashlight + unbroken LOS!
        if (viewerAlive && viewer) {
          if (viewer.hiddenSpotId) {
            continue; // Flashlight is off while hiding
          }
          if (viewerIsSeeker && this.phase === 'hiding') {
            continue;
          }
          const dist = Math.hypot(p.pos.x - viewer.pos.x, p.pos.z - viewer.pos.z);
          if (
            dist > viewer.flashlightRadius ||
            !hasComplexLineOfSight(viewer.pos.x, viewer.pos.z, p.pos.x, p.pos.z, this.doors)
          ) {
            continue;
          }
        }
      }

      const hideMesh = Boolean(p.hiddenSpotId);

      visiblePlayers.push({
        playerId: p.playerId,
        username: p.username,
        teamId: p.trueRole === 'seeker' ? 0 : 1,
        slotIndex: p.slotIndex,
        skin: p.skin,
        pos: { ...p.pos },
        vel: { ...p.vel },
        yaw: p.yaw,
        grounded: p.grounded,
        onIce: false,
        onMud: false,
        isKO: !p.alive,
        koTimer: 0,
        animState: p.animState,
        rollCooldown: 0,
        grabbing: false,
        checkpointIndex: 0,
        finished: isFinished,
        finishTimeMs: null,
        connected: p.connected,
        coyoteTimer: 0,
        jumpBuffer: 0,
        stumbleTimer: 0,
        hsRole: p.trueRole,
        alive: p.alive,
        hiddenSpotId: isSelf || !viewerIsSeeker ? (hideMesh ? p.hiddenSpotId : null) : null,
        hideRemainingSec: isSelf ? Number(p.hideRemainingSec.toFixed(1)) : undefined,
        hideMaxSec: MAX_HIDE_STAY_SEC,
        captureCooldown:
          isSelf && viewerIsSeeker ? Math.max(0, Number(p.captureCooldown.toFixed(1))) : undefined,
        flashlightRadius: p.flashlightRadius,
        visibleToSeeker: p.visibleToSeeker,
        attackTimer: p.attackTimer,
      });
    }

    // Filter events strictly by viewer's flashlight range + LOS so remote events don't leak positions
    const sanitizedEvents = this.events.filter((ev) => {
      if (isFinished || !viewerAlive || !viewer) return true;
      if (ev.type === 'hide_enter' || ev.type === 'hide_exit') {
        if (viewerIsSeeker) return false;
        if (ev.pos && viewer) {
          const d = Math.hypot(ev.pos.x - viewer.pos.x, ev.pos.z - viewer.pos.z);
          return d <= viewer.flashlightRadius;
        }
      }
      return true;
    });

    const sanitizedSpots: HidingSpotState[] = this.hidingSpots.map((s) => ({
      ...s,
      pos: { ...s.pos },
      occupied: viewerIsSeeker && !isFinished ? false : s.occupied,
      occupiedByMe: this.spotOccupants.get(s.id) === viewerId,
    }));

    return {
      tick: this.tick,
      elapsedMs: Math.round(this.elapsedMs),
      worldId: 'complex',
      mode: 'hideseek',
      status: this.status,
      countdownSec: 0,
      players: visiblePlayers,
      teams: [],
      dynamicObstacles: [],
      events: sanitizedEvents,
      winnerTeamId: this.winnerFaction === 'seeker' ? 0 : this.winnerFaction === 'hiders' ? 1 : null,
      hideSeek: {
        phase: this.phase,
        hideCountdownSec: Math.ceil(this.hideTimer),
        timeRemainingMs: Math.round(this.timeRemainingMs),
        totalDurationMs: this.totalDurationMs,
        aliveHiders,
        capturedCount,
        totalHiders,
        seekerCount,
        winnerFaction: this.winnerFaction,
        winReason: this.winReason,
        currentRoomName: currentRoom.name,
        flashlightRadius: viewer?.flashlightRadius ?? this.settings.hiderFlashlightRadius,
        lightIntensity: this.settings.lightIntensity,
        darknessIntensity: this.settings.darknessIntensity,
        lightSoftness: this.settings.lightSoftness,
        doors: this.doors.map((d) => ({ ...d, pos: { ...d.pos }, size: { ...d.size } })),
        hidingSpots: sanitizedSpots,
        canCaptureTarget,
        nearbyHidingSpot,
        personalNotice: viewer?.personalNotice || undefined,
        revealedRoles,
      },
    };
  }

  public getFinalRoles(): { playerId: string; trueRole: HideSeekRole; alive: boolean }[] {
    return this.players.map((p) => ({
      playerId: p.playerId,
      trueRole: p.trueRole,
      alive: p.alive,
    }));
  }
}
