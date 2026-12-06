import {
  createInitialLabDoors,
  createInitialLabObjectives,
  getLabRoomAt,
  LAB_BLOCKS,
  LAB_BOUNDS,
  LAB_DEVICES,
} from './labMap.ts';
import type {
  CharacterSkin,
  GameEvent,
  GameMode,
  InfectionMatchState,
  InfectionSettings,
  LabDoorState,
  LabObjectiveState,
  LabRadarBlip,
  MatchSnapshot,
  PlayerInput,
  PlayerSimState,
  Vec3,
} from './types.ts';
import { DEFAULT_INFECTION_SETTINGS } from './types.ts';

const PLAYER_RADIUS = 0.52;
const BASE_SURVIVOR_SPEED = 7.8;
const BASE_INFECTED_SPEED = 8.1;
const INFECT_RANGE = 2.45;
const INFECT_BREAK_RANGE = 2.85;
const KNIFE_RANGE = 2.35;
const DEVICE_RANGE = 2.9;
const OBJECTIVE_CHANNEL_SEC = 1.4;
const POWER_CHANNEL_SEC = 1.1;

export interface InfectionPlayerInit {
  playerId: string;
  username: string;
  skin: CharacterSkin;
}

interface InternalPlayer extends PlayerSimState {
  trueRole: 'survivor' | 'infected';
  alive: boolean;
  escaped: boolean;
  infectCooldown: number;
  knifeCooldown: number;
  infectChannelTimer: number;
  infectChannelDuration: number;
  infectTargetId: string | null;
  interactTimer: number;
  interactTargetId: string | null;
  attackTimer: number;
  personalNotice: string;
  personalNoticeTimer: number;
}

export class InfectionWorld {
  public mode: GameMode = 'infection';
  public settings: InfectionSettings;
  public tick = 0;
  public elapsedMs = 0;
  public totalDurationMs: number;
  public timeRemainingMs: number;
  public status: 'countdown' | 'playing' | 'finished' = 'countdown';
  public countdownSec = 3;
  public winnerFaction: 'survivors' | 'infected' | null = null;
  public winReason = '';

  public players: InternalPlayer[] = [];
  public doors: LabDoorState[];
  public objectives: LabObjectiveState[];
  public exitUnlocked = false;

  public blackoutActive = false;
  public blackoutTimer = 0;
  private nextAutoBlackoutTimer = 42;
  private blackoutSabotageCooldown = 0;

  public radarActiveTimer = 0;
  public radarCooldown = 0;
  public doorLockCooldown = 0;

  private inputs: Map<string, PlayerInput> = new Map();
  private events: GameEvent[] = [];
  private simTime = 0;
  private countdownTimer = 3.0;
  private initialInfectedSet: Set<string> = new Set();

  constructor(
    playerConfigs: InfectionPlayerInit[],
    settings: InfectionSettings = DEFAULT_INFECTION_SETTINGS,
  ) {
    this.settings = {
      durationMinutes: settings.durationMinutes || 5,
      initialInfectedCount: settings.initialInfectedCount === 2 ? 2 : 1,
      infectCooldownSec: Math.max(4, Math.min(20, settings.infectCooldownSec || 8)),
      survivorSpeed: Math.max(0.75, Math.min(1.4, settings.survivorSpeed || 1.0)),
      infectedSpeed: Math.max(0.75, Math.min(1.45, settings.infectedSpeed || 1.05)),
      toolCooldownSec: Math.max(8, Math.min(35, settings.toolCooldownSec || 20)),
      objectiveCount: Math.max(3, Math.min(6, settings.objectiveCount || 4)),
    };

    this.totalDurationMs = this.settings.durationMinutes * 60 * 1000;
    this.timeRemainingMs = this.totalDurationMs;

    this.doors = createInitialLabDoors();
    this.objectives = createInitialLabObjectives(this.settings.objectiveCount);

    // Pick random initial infected securely
    const indices = playerConfigs.map((_, idx) => idx);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const maxAllowedInfected = Math.max(1, playerConfigs.length - 1);
    const infectedNum = Math.min(this.settings.initialInfectedCount, maxAllowedInfected);
    for (let k = 0; k < infectedNum; k++) {
      this.initialInfectedSet.add(playerConfigs[indices[k]].playerId);
    }

    const total = Math.max(1, playerConfigs.length);
    playerConfigs.forEach((cfg, idx) => {
      const ang = (idx / total) * Math.PI * 2;
      const spawnRadius = 4.6;
      const sx = Math.cos(ang) * spawnRadius;
      const sz = Math.sin(ang) * spawnRadius;
      const isInf = this.initialInfectedSet.has(cfg.playerId);

      this.players.push({
        playerId: cfg.playerId,
        username: cfg.username,
        teamId: 0, // Shared neutral visual teamId so survivors never spot infected by color
        slotIndex: idx,
        skin: cfg.skin,
        pos: { x: sx, y: 0, z: sz },
        vel: { x: 0, y: 0, z: 0 },
        yaw: ang + Math.PI,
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
        trueRole: isInf ? 'infected' : 'survivor',
        alive: true,
        escaped: false,
        infectCooldown: isInf ? 4.0 : 0, // brief grace at start
        knifeCooldown: 0,
        infectChannelTimer: 0,
        infectChannelDuration: 1.0,
        infectTargetId: null,
        interactTimer: 0,
        interactTargetId: null,
        attackTimer: 0,
        personalNotice: isInf
          ? 'SEI L’INFETTO! Avvicinati e contagia tutti senza farti scoprire.'
          : 'SEI UN SOPRAVVISSUTO! Completa gli obiettivi. Diffida di tutti.',
        personalNoticeTimer: 5.5,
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

  private getAliveInfectedCount(): number {
    return this.players.filter((p) => p.alive && p.trueRole === 'infected').length;
  }

  private getAliveSurvivorsCount(): number {
    return this.players.filter((p) => p.alive && p.trueRole === 'survivor').length;
  }

  private getDynamicInfectDuration(): number {
    const infCount = this.getAliveInfectedCount();
    return Math.min(2.4, 1.0 + Math.max(0, infCount - 1) * 0.35);
  }

  private getDynamicInfectCooldown(): number {
    const infCount = this.getAliveInfectedCount();
    return this.settings.infectCooldownSec + Math.max(0, infCount - 2) * 1.5;
  }

  public step(dt: number): void {
    const clampedDt = Math.min(Math.max(dt, 0.005), 0.05);
    this.tick++;
    this.events = [];

    if (this.status === 'countdown') {
      this.countdownTimer -= clampedDt;
      this.countdownSec = Math.max(0, Math.ceil(this.countdownTimer));
      if (this.countdownTimer <= 0) {
        this.status = 'playing';
        this.countdownSec = 0;
      }
      return;
    }

    if (this.status === 'finished') {
      this.simTime += clampedDt;
      for (const p of this.players) {
        if (!p.alive) {
          p.animState = 'ko';
        } else {
          const won =
            (this.winnerFaction === 'survivors' && p.trueRole === 'survivor') ||
            (this.winnerFaction === 'infected' && p.trueRole === 'infected');
          p.animState = won ? 'victory' : 'defeat';
        }
      }
      return;
    }

    this.simTime += clampedDt;
    this.elapsedMs += clampedDt * 1000;
    this.timeRemainingMs = Math.max(0, this.totalDurationMs - this.elapsedMs);

    // Update global timers
    if (this.radarActiveTimer > 0) this.radarActiveTimer = Math.max(0, this.radarActiveTimer - clampedDt);
    if (this.radarCooldown > 0) this.radarCooldown = Math.max(0, this.radarCooldown - clampedDt);
    if (this.doorLockCooldown > 0) this.doorLockCooldown = Math.max(0, this.doorLockCooldown - clampedDt);
    if (this.blackoutSabotageCooldown > 0) {
      this.blackoutSabotageCooldown = Math.max(0, this.blackoutSabotageCooldown - clampedDt);
    }

    // Dynamic lab power / blackout cycle
    if (this.blackoutActive) {
      this.blackoutTimer -= clampedDt;
      if (this.blackoutTimer <= 0) {
        this.blackoutActive = false;
        this.nextAutoBlackoutTimer = 48;
        this.events.push({ type: 'power_restored' });
      }
    } else {
      this.nextAutoBlackoutTimer -= clampedDt;
      if (this.nextAutoBlackoutTimer <= 0) {
        this.triggerBlackout(28);
      }
    }

    // Update doors (automatic proximity + temporary security lock + exit door)
    this.updateDoors(clampedDt);

    // Step players movement + actions
    for (const p of this.players) {
      this.stepPlayer(p, clampedDt);
    }

    // Soft player separation
    this.solvePlayerCollisions();

    // Evaluate Contagion, Knife, Objectives, Exit & Win Conditions
    this.evaluateInfectionRules(clampedDt);
  }

  private triggerBlackout(duration: number): void {
    if (this.blackoutActive) return;
    this.blackoutActive = true;
    this.blackoutTimer = duration;
    this.blackoutSabotageCooldown = 35;
    this.events.push({ type: 'blackout' });
    for (const p of this.players) {
      if (p.alive) {
        p.personalNotice =
          p.trueRole === 'survivor'
            ? 'BLACKOUT! Ripara il Quadro Elettrico in Sala Generatori!'
            : 'BLACKOUT ATTIVO! Approfitta del buio per contagiare.';
        p.personalNoticeTimer = 4.0;
      }
    }
  }

  private updateDoors(dt: number): void {
    for (const d of this.doors) {
      if (d.lockedTimer > 0) d.lockedTimer = Math.max(0, d.lockedTimer - dt);
      if (d.cooldownTimer > 0) d.cooldownTimer = Math.max(0, d.cooldownTimer - dt);

      if (d.kind === 'exit') {
        d.open = this.exitUnlocked;
        continue;
      }

      if (d.lockedTimer > 0) {
        d.open = false;
        continue;
      }

      const near = this.players.some(
        (p) =>
          p.alive &&
          Math.abs(p.pos.x - d.pos.x) < d.size.x * 0.5 + 2.6 &&
          Math.abs(p.pos.z - d.pos.z) < d.size.z * 0.5 + 2.6,
      );
      d.open = near;
    }
  }

  private stepPlayer(p: InternalPlayer, dt: number): void {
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

    if (p.infectCooldown > 0) p.infectCooldown = Math.max(0, p.infectCooldown - dt);
    if (p.knifeCooldown > 0) p.knifeCooldown = Math.max(0, p.knifeCooldown - dt);
    if (p.attackTimer > 0) p.attackTimer = Math.max(0, p.attackTimer - dt);

    const input = this.inputs.get(p.playerId) ?? {
      moveX: 0,
      moveZ: 0,
      cameraYaw: 0,
      jump: false,
      roll: false,
      grab: false,
    };

    const len = Math.hypot(input.moveX, input.moveZ);
    const nx = len > 1 ? input.moveX / len : input.moveX;
    const nz = len > 1 ? input.moveZ / len : input.moveZ;

    const sinY = Math.sin(input.cameraYaw);
    const cosY = Math.cos(input.cameraYaw);
    const worldDirX = nx * cosY + nz * sinY;
    const worldDirZ = -nx * sinY + nz * cosY;

    const maxSpeed =
      p.trueRole === 'infected'
        ? BASE_INFECTED_SPEED * this.settings.infectedSpeed
        : BASE_SURVIVOR_SPEED * this.settings.survivorSpeed;

    const speedFactor = p.infectTargetId ? 0.72 : 1.0;
    const targetSpeed = maxSpeed * speedFactor;

    if (Math.hypot(worldDirX, worldDirZ) > 0.08) {
      p.vel.x += (worldDirX * targetSpeed - p.vel.x) * Math.min(1, 16 * dt);
      p.vel.z += (worldDirZ * targetSpeed - p.vel.z) * Math.min(1, 16 * dt);
      const targetYaw = Math.atan2(worldDirX, worldDirZ);
      let diff = targetYaw - p.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.yaw += diff * Math.min(1, 16 * dt);
    } else {
      p.vel.x *= Math.max(0, 1 - 14 * dt);
      p.vel.z *= Math.max(0, 1 - 14 * dt);
    }

    // Light hop if jump pressed (keeps playful character feel without breaking 2D lab walls)
    if (input.jump && p.grounded) {
      p.vel.y = 7.4;
      p.grounded = false;
      this.events.push({ type: 'jump', playerId: p.playerId, pos: { ...p.pos } });
    }
    if (!p.grounded) {
      p.vel.y += -26 * dt;
    }

    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    if (p.pos.y <= 0) {
      p.pos.y = 0;
      p.vel.y = 0;
      p.grounded = true;
    }

    this.resolveLabCollisions(p);

    const hSpeed = Math.hypot(p.vel.x, p.vel.z);
    if (p.attackTimer > 0) {
      p.animState = 'attack';
    } else if (!p.grounded) {
      p.animState = p.vel.y > 0.4 ? 'jump' : 'fall';
    } else if (hSpeed > 4.2) {
      p.animState = 'run';
    } else if (hSpeed > 0.5) {
      p.animState = 'walk';
    } else {
      p.animState = 'idle';
    }
  }

  private resolveLabCollisions(p: InternalPlayer): void {
    // Clamp inside outer bounds
    p.pos.x = Math.max(LAB_BOUNDS.minX + PLAYER_RADIUS, Math.min(LAB_BOUNDS.maxX - PLAYER_RADIUS, p.pos.x));
    p.pos.z = Math.max(LAB_BOUNDS.minZ + PLAYER_RADIUS, Math.min(LAB_BOUNDS.maxZ - PLAYER_RADIUS, p.pos.z));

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

    for (const b of LAB_BLOCKS) {
      collideAABB(b.pos.x, b.pos.z, b.size.x, b.size.z);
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
      if (!a.alive) continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const b = this.players[j];
        if (!b.alive) continue;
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

  private findNearestTarget(
    actor: InternalPlayer,
    maxRange: number,
    filterRole?: 'survivor' | 'infected',
  ): InternalPlayer | null {
    let best: InternalPlayer | null = null;
    let bestDist = maxRange;
    for (const other of this.players) {
      if (other.playerId === actor.playerId || !other.alive) continue;
      if (filterRole && other.trueRole !== filterRole) continue;
      const d = Math.hypot(other.pos.x - actor.pos.x, other.pos.z - actor.pos.z);
      if (d <= bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  private findNearbyDevice(p: InternalPlayer) {
    for (const dev of LAB_DEVICES) {
      const d = Math.hypot(dev.pos.x - p.pos.x, dev.pos.z - p.pos.z);
      if (d > DEVICE_RANGE) continue;

      if (dev.kind === 'objective') {
        const obj = this.objectives.find((o) => o.id === dev.id);
        if (!obj || !obj.active || obj.completed) continue;
        if (p.trueRole !== 'survivor') continue;
        return { dev, cooldown: 0 };
      }

      if (dev.kind === 'generator') {
        if (p.trueRole === 'survivor' && this.blackoutActive) {
          return { dev, cooldown: 0 };
        }
        if (p.trueRole === 'infected' && !this.blackoutActive) {
          return { dev, cooldown: Math.ceil(this.blackoutSabotageCooldown) };
        }
        continue;
      }

      if (dev.kind === 'radar') {
        return { dev, cooldown: Math.ceil(this.radarCooldown) };
      }

      if (dev.kind === 'door_lock') {
        return { dev, cooldown: Math.ceil(this.doorLockCooldown) };
      }

      if (dev.kind === 'exit') {
        if (p.trueRole === 'survivor' && this.exitUnlocked) {
          return { dev, cooldown: 0 };
        }
      }
    }
    return null;
  }

  private evaluateInfectionRules(dt: number): void {
    for (const p of this.players) {
      if (!p.alive) continue;
      const input = this.inputs.get(p.playerId);

      // 1. INFECTED CONTAGION MECHANIC (1s+ channel, single target, 8s cooldown)
      if (p.trueRole === 'infected') {
        if (p.infectTargetId) {
          const target = this.players.find((t) => t.playerId === p.infectTargetId);
          const stillValid =
            target &&
            target.alive &&
            target.trueRole === 'survivor' &&
            Math.hypot(target.pos.x - p.pos.x, target.pos.z - p.pos.z) <= INFECT_BREAK_RANGE;

          if (!stillValid) {
            p.infectTargetId = null;
            p.infectChannelTimer = 0;
          } else {
            p.infectChannelTimer += dt;
            if (p.infectChannelTimer >= p.infectChannelDuration) {
              // Complete secret contagion!
              target.trueRole = 'infected';
              target.infectCooldown = 4.0;
              target.knifeCooldown = 0;
              target.infectTargetId = null;
              target.infectChannelTimer = 0;
              target.interactTargetId = null;
              target.interactTimer = 0;
              target.personalNotice = 'SEI STATO CONTAGIATO! Ora fai parte degli Infetti!';
              target.personalNoticeTimer = 5.5;

              p.infectTargetId = null;
              p.infectChannelTimer = 0;
              p.infectCooldown = this.getDynamicInfectCooldown();

              this.events.push({
                type: 'infect',
                playerId: p.playerId,
                targetId: target.playerId,
                pos: { ...target.pos },
              });
            }
          }
        } else if (input?.infect && p.infectCooldown <= 0) {
          // Ensure no other infected is simultaneously infecting the exact same target
          const candidate = this.findNearestTarget(p, INFECT_RANGE, 'survivor');
          const alreadyBeingInfected =
            candidate &&
            this.players.some((o) => o.alive && o.infectTargetId === candidate.playerId);
          if (candidate && !alreadyBeingInfected) {
            p.infectTargetId = candidate.playerId;
            p.infectChannelTimer = 0;
            p.infectChannelDuration = this.getDynamicInfectDuration();
          }
        }
      }

      // 2. SURVIVOR KNIFE MECHANIC (Single close-range target, 20s cooldown)
      if (p.trueRole === 'survivor' && input?.knife && p.knifeCooldown <= 0) {
        const target = this.findNearestTarget(p, KNIFE_RANGE);
        if (target) {
          p.knifeCooldown = this.settings.toolCooldownSec;
          p.attackTimer = 0.45;
          p.animState = 'attack';
          target.alive = false;
          target.isKO = true;
          target.infectTargetId = null;
          target.infectChannelTimer = 0;
          target.interactTargetId = null;
          target.interactTimer = 0;
          target.personalNotice = 'SEI STATO ELIMINATO!';
          target.personalNoticeTimer = 5.0;

          this.events.push({
            type: 'knife',
            playerId: p.playerId,
            targetId: target.playerId,
            pos: { ...target.pos },
          });
        }
      }

      // 3. INTERACTIVE MAP DEVICES (Objectives, Generator, Radar, Door Lock, Exit)
      const nearInfo = this.findNearbyDevice(p);
      if (nearInfo && nearInfo.cooldown <= 0 && input?.interact) {
        const dev = nearInfo.dev;
        if (dev.kind === 'radar') {
          this.radarActiveTimer = 8.0;
          this.radarCooldown = 25.0;
          p.interactTimer = 0;
          p.interactTargetId = null;
          this.events.push({ type: 'radar', playerId: p.playerId, pos: { ...dev.pos } });
        } else if (dev.kind === 'door_lock') {
          this.doorLockCooldown = 20.0;
          for (const d of this.doors) {
            if (d.kind === 'lockable') d.lockedTimer = 8.0;
          }
          p.interactTimer = 0;
          p.interactTargetId = null;
          this.events.push({ type: 'door_lock', playerId: p.playerId, pos: { ...dev.pos } });
        } else if (dev.kind === 'exit') {
          p.escaped = true;
          this.winnerFaction = 'survivors';
          this.winReason = 'Obiettivi completati e fuga riuscita dall’Uscita di Emergenza!';
          this.status = 'finished';
          this.events.push({ type: 'escape', playerId: p.playerId, pos: { ...dev.pos } });
          return;
        } else {
          // Objective or Generator repair/sabotage channel
          if (p.interactTargetId !== dev.id) {
            p.interactTargetId = dev.id;
            p.interactTimer = 0;
          }
          p.interactTimer += dt;
          const reqSec = dev.kind === 'objective' ? OBJECTIVE_CHANNEL_SEC : POWER_CHANNEL_SEC;
          if (p.interactTimer >= reqSec) {
            p.interactTimer = 0;
            p.interactTargetId = null;

            if (dev.kind === 'objective') {
              const obj = this.objectives.find((o) => o.id === dev.id);
              if (obj && !obj.completed) {
                obj.completed = true;
                this.events.push({
                  type: 'objective',
                  playerId: p.playerId,
                  pos: { ...dev.pos },
                  label: obj.label,
                });
                const doneCount = this.objectives.filter((o) => o.active && o.completed).length;
                const reqCount = this.objectives.filter((o) => o.active).length;
                if (doneCount >= reqCount && !this.exitUnlocked) {
                  this.exitUnlocked = true;
                  for (const pl of this.players) {
                    if (pl.alive) {
                      pl.personalNotice =
                        pl.trueRole === 'survivor'
                          ? 'TUTTI GLI OBIETTIVI COMPLETATI! Corri all’Uscita di Emergenza!'
                          : 'I Sopravvissuti hanno aperto l’Uscita di Emergenza! Fermali!';
                      pl.personalNoticeTimer = 5.5;
                    }
                  }
                }
              }
            } else if (dev.kind === 'generator') {
              if (p.trueRole === 'survivor' && this.blackoutActive) {
                this.blackoutActive = false;
                this.blackoutTimer = 0;
                this.nextAutoBlackoutTimer = 50;
                this.events.push({ type: 'power_restored', playerId: p.playerId, pos: { ...dev.pos } });
              } else if (p.trueRole === 'infected' && !this.blackoutActive) {
                this.triggerBlackout(30);
              }
            }
          }
        }
      } else {
        p.interactTimer = 0;
        p.interactTargetId = null;
      }

      // Automatic escape trigger if survivor steps right onto unlocked extraction zone
      if (p.trueRole === 'survivor' && this.exitUnlocked) {
        const exitDev = LAB_DEVICES.find((d) => d.kind === 'exit');
        if (exitDev && Math.hypot(p.pos.x - exitDev.pos.x, p.pos.z - exitDev.pos.z) < 2.8) {
          p.escaped = true;
          this.winnerFaction = 'survivors';
          this.winReason = 'Obiettivi completati e fuga riuscita dall’Uscita di Emergenza!';
          this.status = 'finished';
          this.events.push({ type: 'escape', playerId: p.playerId, pos: { ...exitDev.pos } });
          return;
        }
      }
    }

    // Evaluate win conditions
    const aliveSurvivors = this.getAliveSurvivorsCount();
    if (aliveSurvivors === 0) {
      this.winnerFaction = 'infected';
      this.winReason = 'Tutti i sopravvissuti sono stati contagiati o eliminati!';
      this.status = 'finished';
      return;
    }

    if (this.timeRemainingMs <= 0) {
      if (aliveSurvivors > 0) {
        this.winnerFaction = 'survivors';
        this.winReason = 'Tempo scaduto: almeno un sopravvissuto ha resistito al contagio!';
      } else {
        this.winnerFaction = 'infected';
        this.winReason = 'Gli Infetti hanno impedito la fuga entro il tempo limite!';
      }
      this.status = 'finished';
    }
  }

  /**
   * Produces a privacy-filtered MatchSnapshot strictly tailored to `viewerId`.
   * Survivors NEVER receive the role or infection metadata of other living players.
   */
  public getSnapshotForPlayer(viewerId: string): MatchSnapshot {
    const viewer = this.players.find((p) => p.playerId === viewerId) || this.players[0];
    const viewerIsInfected = viewer?.trueRole === 'infected';
    const isFinished = this.status === 'finished';

    const aliveSurvivors = this.getAliveSurvivorsCount();
    const aliveInfected = this.getAliveInfectedCount();
    const eliminatedCount = this.players.filter((p) => !p.alive).length;
    const activeObjectives = this.objectives.filter((o) => o.active);
    const objectivesCompleted = activeObjectives.filter((o) => o.completed).length;

    const currentRoom = viewer ? getLabRoomAt(viewer.pos.x, viewer.pos.z) : getLabRoomAt(0, 0);

    let canInfectTarget = false;
    let canKnifeTarget = false;
    let nearbyDevice: InfectionMatchState['nearbyDevice'] = null;

    if (viewer && viewer.alive && this.status === 'playing') {
      if (viewerIsInfected) {
        canInfectTarget = Boolean(this.findNearestTarget(viewer, INFECT_RANGE, 'survivor'));
      } else {
        canKnifeTarget = Boolean(this.findNearestTarget(viewer, KNIFE_RANGE));
      }
      const near = this.findNearbyDevice(viewer);
      if (near) {
        nearbyDevice = {
          id: near.dev.id,
          kind: near.dev.kind,
          label:
            near.dev.kind === 'generator' && viewerIsInfected
              ? 'Sabota Luci'
              : near.dev.kind === 'generator'
                ? 'Ripara Elettricità'
                : near.dev.label,
          cooldown: near.cooldown,
        };
      }
    }

    // Minimap radar blips respecting Secret Identity rules
    const radarBlips: LabRadarBlip[] = [];
    if (this.radarActiveTimer > 0) {
      for (const p of this.players) {
        if (!p.alive || p.playerId === viewerId) continue;
        radarBlips.push({
          x: p.pos.x,
          z: p.pos.z,
          isInfected: p.trueRole === 'infected',
        });
      }
    } else if (viewerIsInfected) {
      // Infected always see fellow infected on the minimap
      for (const p of this.players) {
        if (!p.alive || p.playerId === viewerId || p.trueRole !== 'infected') continue;
        radarBlips.push({
          x: p.pos.x,
          z: p.pos.z,
          isInfected: true,
        });
      }
    }

    const revealedRoles: Record<string, 'survivor' | 'infected'> | undefined = isFinished
      ? Object.fromEntries(this.players.map((p) => [p.playerId, p.trueRole]))
      : undefined;

    const sanitizedPlayers: PlayerSimState[] = this.players.map((p) => {
      const isSelf = p.playerId === viewerId;
      let visibleRole: PlayerSimState['role'] = 'unknown';
      if (isFinished) {
        visibleRole = p.trueRole;
      } else if (isSelf) {
        visibleRole = p.trueRole;
      } else if (viewerIsInfected && p.trueRole === 'infected') {
        visibleRole = 'infected';
      }

      return {
        playerId: p.playerId,
        username: p.username,
        teamId: 0,
        slotIndex: p.slotIndex,
        skin: p.skin,
        pos: { ...p.pos },
        vel: { ...p.vel },
        yaw: p.yaw,
        grounded: p.grounded,
        onIce: false,
        onMud: false,
        isKO: !p.alive,
        koTimer: p.koTimer,
        animState: p.animState,
        rollCooldown: 0,
        grabbing: false,
        checkpointIndex: 0,
        finished: p.escaped,
        finishTimeMs: null,
        connected: p.connected,
        coyoteTimer: 0,
        jumpBuffer: 0,
        stumbleTimer: 0,
        role: visibleRole,
        alive: p.alive,
        escaped: p.escaped,
        infectCooldown: isSelf && viewerIsInfected ? Math.max(0, Number(p.infectCooldown.toFixed(1))) : undefined,
        knifeCooldown: isSelf && !viewerIsInfected ? Math.max(0, Number(p.knifeCooldown.toFixed(1))) : undefined,
        infectChannelProgress:
          isSelf && viewerIsInfected && p.infectTargetId
            ? Math.min(1, p.infectChannelTimer / Math.max(0.1, p.infectChannelDuration))
            : 0,
        infectTargetId: isSelf && viewerIsInfected ? p.infectTargetId : undefined,
        interactProgress:
          isSelf && p.interactTargetId
            ? Math.min(1, p.interactTimer / OBJECTIVE_CHANNEL_SEC)
            : 0,
        attackTimer: p.attackTimer,
      };
    });

    // Never leak private 'infect' event to survivors who weren't involved
    const sanitizedEvents = this.events.filter((ev) => {
      if (ev.type === 'infect') {
        return isFinished || viewerIsInfected || ev.targetId === viewerId;
      }
      return true;
    });

    return {
      tick: this.tick,
      elapsedMs: Math.round(this.elapsedMs),
      worldId: 'lab',
      mode: 'infection',
      status: this.status,
      countdownSec: this.countdownSec,
      players: sanitizedPlayers,
      teams: [],
      dynamicObstacles: [],
      events: sanitizedEvents,
      winnerTeamId: this.winnerFaction === 'survivors' ? 0 : this.winnerFaction === 'infected' ? 1 : null,
      infection: {
        timeRemainingMs: Math.round(this.timeRemainingMs),
        totalDurationMs: this.totalDurationMs,
        aliveSurvivors,
        aliveInfected,
        eliminatedCount,
        objectivesCompleted,
        objectivesRequired: activeObjectives.length,
        exitUnlocked: this.exitUnlocked,
        blackoutActive: this.blackoutActive,
        blackoutTimer: Math.max(0, Number(this.blackoutTimer.toFixed(1))),
        radarActiveTimer: Math.max(0, Number(this.radarActiveTimer.toFixed(1))),
        radarCooldown: Math.max(0, Number(this.radarCooldown.toFixed(1))),
        winnerFaction: this.winnerFaction,
        winReason: this.winReason,
        currentRoomName: currentRoom.name,
        objectives: this.objectives.map((o) => ({ ...o, pos: { ...o.pos } })),
        doors: this.doors.map((d) => ({ ...d, pos: { ...d.pos }, size: { ...d.size } })),
        radarBlips,
        canInfectTarget,
        canKnifeTarget,
        nearbyDevice,
        personalNotice: viewer?.personalNotice || undefined,
        revealedRoles,
      },
    };
  }

  public getFinalRoles(): { playerId: string; trueRole: 'survivor' | 'infected'; initialInfected: boolean; alive: boolean }[] {
    return this.players.map((p) => ({
      playerId: p.playerId,
      trueRole: p.trueRole,
      initialInfected: this.initialInfectedSet.has(p.playerId),
      alive: p.alive,
    }));
  }
}
