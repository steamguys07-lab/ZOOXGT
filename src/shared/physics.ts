import { resolveWorldDef } from './levels.ts';
import { TEAM_META } from './types.ts';
import type {
  CharacterSkin,
  DynamicObstacleState,
  GameEvent,
  GameMode,
  MatchSnapshot,
  ObstacleDef,
  PlayerInput,
  PlayerSimState,
  TeamSimState,
  Vec3,
  WorldDef,
  WorldId,
} from './types.ts';

const GRAVITY = -28;
const PLAYER_RADIUS = 0.52;
const PLAYER_HEIGHT = 1.45;
const ROPE_SEGMENTS = 8; // 9 nodes (0..8) for smooth wrapping around pillars and spinners

export interface PlayerInitConfig {
  playerId: string;
  username: string;
  teamId: number;
  slotIndex: number;
  skin: CharacterSkin;
}

interface TeamCrumbleRuntime {
  state: 'intact' | 'shaking' | 'fallen';
  timer: number;
}

interface InternalObstacleRuntime {
  def: ObstacleDef;
  pos: Vec3;
  prevPos: Vec3;
  vel: Vec3;
  angle: number;
  angularVel: number;
  active: boolean;
  crumbleState: 'intact' | 'shaking' | 'fallen';
  crumbleTimer: number;
  teamCrumble: Map<number, TeamCrumbleRuntime>;
  unlockedTeams: Set<number>;
  padActiveTeams: Set<number>;
}

export class PhysicsWorld {
  public world: WorldDef;
  public mode: GameMode;
  public tick = 0;
  public elapsedMs = 0;
  public status: 'countdown' | 'playing' | 'finished' = 'countdown';
  public countdownSec = 3;
  public winnerTeamId: number | null = null;
  public ropeLength: number;

  public players: PlayerSimState[] = [];
  public teams: TeamSimState[] = [];
  public obstacles: Map<string, InternalObstacleRuntime> = new Map();
  private inputs: Map<string, PlayerInput> = new Map();
  private events: GameEvent[] = [];
  private simTime = 0;
  private countdownTimer = 3.0;

  constructor(
    worldId: WorldId,
    mode: GameMode,
    playerConfigs: PlayerInitConfig[],
    customRopeLength?: number,
  ) {
    this.world = resolveWorldDef(worldId);
    this.mode = mode;
    this.ropeLength = customRopeLength ?? this.world.ropeLength;

    const teamIds = Array.from(new Set(playerConfigs.map((p) => p.teamId))).sort((a, b) => a - b);

    for (const def of this.world.obstacles) {
      const teamCrumble = new Map<number, TeamCrumbleRuntime>();
      if (def.kind === 'crumbling_tile') {
        for (const tId of teamIds) {
          teamCrumble.set(tId, { state: 'intact', timer: 0 });
        }
      }
      this.obstacles.set(def.id, {
        def,
        pos: { ...def.pos },
        prevPos: { ...def.pos },
        vel: { x: 0, y: 0, z: 0 },
        angle: 0,
        angularVel: 0,
        active: true,
        crumbleState: 'intact',
        crumbleTimer: 0,
        teamCrumble,
        unlockedTeams: new Set<number>(),
        padActiveTeams: new Set<number>(),
      });
    }

    for (const tId of teamIds) {
      const meta = TEAM_META[tId % TEAM_META.length];
      const teamMembers = playerConfigs.filter((p) => p.teamId === tId);
      const spawnBase = this.getSpawnBase(tId);
      const nodes: Vec3[] = [];
      if (teamMembers.length >= 2) {
        for (let i = 0; i <= ROPE_SEGMENTS; i++) {
          const f = i / ROPE_SEGMENTS;
          nodes.push({
            x: spawnBase.x - 1.0 + f * 2.0,
            y: spawnBase.y + 0.75,
            z: spawnBase.z,
          });
        }
      }
      this.teams.push({
        teamId: tId,
        name: meta.name,
        color: meta.color,
        ropeLength: this.ropeLength,
        ropeTension: 0,
        ropeNodes: nodes,
        checkpointIndex: 0,
        finished: false,
        finishTimeMs: null,
      });
    }

    for (const cfg of playerConfigs) {
      const spawn = this.getSpawnPosition(cfg.teamId, cfg.slotIndex, 0);
      this.players.push({
        playerId: cfg.playerId,
        username: cfg.username,
        teamId: cfg.teamId,
        slotIndex: cfg.slotIndex,
        skin: cfg.skin,
        pos: { ...spawn },
        vel: { x: 0, y: 0, z: 0 },
        yaw: 0,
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
      });
    }
  }

  private getSpawnBase(teamId: number): Vec3 {
    const offsets = [-9.0, -3.0, 3.0, 9.0];
    const x = offsets[teamId % offsets.length] ?? 0;
    return { x, y: 1.0, z: 8 };
  }

  private getCheckpointPosition(checkpointIndex: number): Vec3 {
    if (checkpointIndex <= 0) return { x: 0, y: 1.1, z: 8 };
    const cp = this.world.obstacles.find(
      (o) => o.kind === 'checkpoint' && o.checkpointIndex === checkpointIndex,
    );
    if (!cp) return { x: 0, y: 1.1, z: 8 };
    return { x: cp.pos.x, y: cp.pos.y + 0.4, z: cp.pos.z };
  }

  private getSpawnPosition(teamId: number, slotIndex: number, checkpointIndex: number): Vec3 {
    const base =
      checkpointIndex > 0
        ? this.getCheckpointPosition(checkpointIndex)
        : this.getSpawnBase(teamId);
    const isSoloMode = this.mode === 'training' || this.mode === 'timetrial';
    if (isSoloMode) {
      return {
        x: checkpointIndex > 0 ? base.x : 0,
        y: base.y,
        z: base.z,
      };
    }
    const teamShift = checkpointIndex > 0 ? (teamId - 1.5) * 2.4 : 0;
    return {
      x: base.x + teamShift + (slotIndex === 0 ? -0.95 : 0.95),
      y: base.y,
      z: base.z,
    };
  }

  public setInput(playerId: string, input: PlayerInput): void {
    this.inputs.set(playerId, input);
  }

  public setPlayerConnected(playerId: string, connected: boolean): void {
    const p = this.players.find((pl) => pl.playerId === playerId);
    if (p) p.connected = connected;
  }

  public step(dt: number): MatchSnapshot {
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
      return this.getSnapshot();
    }

    if (this.status === 'finished') {
      this.simTime += clampedDt;
      for (const p of this.players) {
        if (p.teamId === this.winnerTeamId) {
          p.animState = 'victory';
        } else {
          p.animState = 'defeat';
        }
      }
      return this.getSnapshot();
    }

    this.simTime += clampedDt;
    this.elapsedMs += clampedDt * 1000;

    // 1. Update dynamic obstacles
    this.updateObstacles(clampedDt);

    // 2. Step each player
    for (const p of this.players) {
      this.stepPlayer(p, clampedDt);
    }

    // 3. Solve 3D Rope Physics per team (wrapping around pillars & spinners)
    for (const team of this.teams) {
      this.solveTeamRope(team, clampedDt);
    }

    // 4. Player-vs-Player soft collision separation
    this.solvePlayerCollisions();

    // 5. Check Hazards, Co-op Gates, Revive Pads, Checkpoints, Team Wipe, and Finish
    this.evaluateRules(clampedDt);

    return this.getSnapshot();
  }

  private updateObstacles(dt: number): void {
    for (const rt of this.obstacles.values()) {
      const def = rt.def;
      rt.prevPos.x = rt.pos.x;
      rt.prevPos.y = rt.pos.y;
      rt.prevPos.z = rt.pos.z;

      const phase = def.phase ?? 0;

      if (def.kind === 'moving_platform' || def.kind === 'moving_wall' || def.kind === 'cannon_ball') {
        const range = def.moveRange ?? 4;
        const speed = def.moveSpeed ?? 1.5;
        const offset = Math.sin(this.simTime * speed + phase) * range;
        rt.pos.x = def.pos.x + (def.moveAxis === 'x' ? offset : 0);
        rt.pos.y = def.pos.y + (def.moveAxis === 'y' ? offset : 0);
        rt.pos.z = def.pos.z + (def.moveAxis === 'z' ? offset : 0);
        if (def.kind === 'cannon_ball') {
          rt.angle += Math.cos(this.simTime * speed + phase) * speed * dt * 2.5;
        }
      } else if (def.kind === 'spinner' || def.kind === 'roller') {
        rt.angle += (def.spinSpeed ?? 2) * dt;
      } else if (def.kind === 'pendulum') {
        const swing = Math.sin(this.simTime * (def.spinSpeed ?? 2) + phase) * (def.swingAngle ?? 0.85);
        rt.angle = swing;
        const arm = def.armLength ?? 4.5;
        rt.pos.x = def.pos.x + Math.sin(swing) * arm;
        rt.pos.y = def.pos.y - Math.cos(swing) * arm;
        rt.pos.z = def.pos.z;
      } else if (
        def.kind === 'disappearing_platform' ||
        def.kind === 'laser' ||
        def.kind === 'auto_door' ||
        def.kind === 'geyser'
      ) {
        const period = def.cyclePeriod ?? 4;
        const ratio = def.activeRatio ?? 0.55;
        const mod = (((this.simTime + phase) % period) + period) % period;
        rt.active = mod / period < ratio;
      } else if (def.kind === 'sway_bridge') {
        // Weight-driven lateral bridge oscillation
        let torque = 0;
        const halfX = def.size.x * 0.5 + 0.35;
        const halfZ = def.size.z * 0.5 + 0.35;
        const surfY = rt.pos.y + def.size.y * 0.5;
        for (const p of this.players) {
          if (p.isKO || !p.grounded) continue;
          const dx = p.pos.x - rt.pos.x;
          const dz = p.pos.z - rt.pos.z;
          if (Math.abs(dx) < halfX && Math.abs(dz) < halfZ && Math.abs(p.pos.y - surfY) < 1.8) {
            torque += -dx * 1.15;
          }
        }
        const spring = -rt.angle * 3.8;
        const damp = -rt.angularVel * 2.4;
        rt.angularVel += (torque + spring + damp) * dt;
        rt.angle = Math.max(-0.36, Math.min(0.36, rt.angle + rt.angularVel * dt));
      } else if (def.kind === 'crumbling_tile') {
        // Step per-team independent crumble state
        for (const entry of rt.teamCrumble.values()) {
          if (entry.state === 'shaking') {
            entry.timer -= dt;
            if (entry.timer <= 0) {
              entry.state = 'fallen';
              entry.timer = 3.0;
            }
          } else if (entry.state === 'fallen') {
            entry.timer -= dt;
            if (entry.timer <= 0) {
              entry.state = 'intact';
              entry.timer = 0;
            }
          }
        }
        // Fallback single-state mirror for team 0
        const t0 = rt.teamCrumble.get(0);
        if (t0) {
          rt.crumbleState = t0.state;
          rt.crumbleTimer = t0.timer;
          rt.active = true;
        }
      }

      rt.vel.x = (rt.pos.x - rt.prevPos.x) / dt;
      rt.vel.y = (rt.pos.y - rt.prevPos.y) / dt;
      rt.vel.z = (rt.pos.z - rt.prevPos.z) / dt;
    }
  }

  private stepPlayer(p: PlayerSimState, dt: number): void {
    const input = this.inputs.get(p.playerId) ?? {
      moveX: 0,
      moveZ: 0,
      cameraYaw: 0,
      jump: false,
      roll: false,
      grab: false,
    };

    p.grabbing = input.grab;
    if (p.rollCooldown > 0) p.rollCooldown -= dt;
    if (p.stumbleTimer > 0) p.stumbleTimer -= dt;

    const team = this.teams.find((t) => t.teamId === p.teamId);
    const partner = this.players.find(
      (o) => o.teamId === p.teamId && o.playerId !== p.playerId,
    );
    const draggingKO = Boolean(partner && partner.isKO && !p.isKO);

    if (p.isKO) {
      p.koTimer += dt;
      const friction = p.grounded ? 7.5 : 0.6;
      p.vel.x *= Math.max(0, 1 - friction * dt);
      p.vel.z *= Math.max(0, 1 - friction * dt);
      p.vel.y += GRAVITY * dt;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;
      this.resolveObstacleCollisions(p, dt);
      p.animState = 'ko';
      return;
    }

    const len = Math.hypot(input.moveX, input.moveZ);
    const nx = len > 1 ? input.moveX / len : input.moveX;
    const nz = len > 1 ? input.moveZ / len : input.moveZ;

    const sinY = Math.sin(input.cameraYaw);
    const cosY = Math.cos(input.cameraYaw);
    const worldDirX = nx * cosY + nz * sinY;
    const worldDirZ = -nx * sinY + nz * cosY;

    const maxSpeed = p.onMud ? 4.9 : draggingKO ? 5.6 : 8.8;
    const accel = p.grounded ? (p.onIce ? 8.5 : p.onMud ? 22 : 36) : 14;
    const friction = p.grounded ? (p.onIce ? 1.4 : p.onMud ? 15 : 11) : 0.8;

    if (Math.hypot(worldDirX, worldDirZ) > 0.08) {
      p.vel.x += worldDirX * accel * dt;
      p.vel.z += worldDirZ * accel * dt;
      const hSpeed = Math.hypot(p.vel.x, p.vel.z);
      if (hSpeed > maxSpeed && p.stumbleTimer <= 0) {
        const cap = maxSpeed + (hSpeed - maxSpeed) * Math.max(0, 1 - 6 * dt);
        p.vel.x = (p.vel.x / hSpeed) * cap;
        p.vel.z = (p.vel.z / hSpeed) * cap;
      }
      const targetYaw = Math.atan2(worldDirX, worldDirZ);
      let diff = targetYaw - p.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.yaw += diff * Math.min(1, 14 * dt);
    } else {
      p.vel.x *= Math.max(0, 1 - friction * dt);
      p.vel.z *= Math.max(0, 1 - friction * dt);
    }

    if (p.grounded) p.coyoteTimer = 0.12;
    else p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);

    if (input.jump) p.jumpBuffer = 0.14;
    else p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);

    if (p.jumpBuffer > 0 && p.coyoteTimer > 0) {
      p.vel.y = p.onMud ? 9.6 : draggingKO ? 9.0 : 11.4;
      p.grounded = false;
      p.coyoteTimer = 0;
      p.jumpBuffer = 0;
      this.events.push({ type: 'jump', playerId: p.playerId, pos: { ...p.pos } });
    }

    if (input.roll && p.rollCooldown <= 0) {
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      p.vel.x += fx * (draggingKO ? 5.5 : 8.5);
      p.vel.z += fz * (draggingKO ? 5.5 : 8.5);
      if (p.grounded) p.vel.y = 4.2;
      p.rollCooldown = 1.1;
      p.stumbleTimer = 0.35;
      p.animState = 'roll';
    }

    p.vel.y += GRAVITY * dt;
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;
    p.pos.z += p.vel.z * dt;

    p.grounded = false;
    p.onIce = false;
    p.onMud = false;

    this.resolveObstacleCollisions(p, dt);

    const hSpeed = Math.hypot(p.vel.x, p.vel.z);
    const highTension = team && team.ropeTension > 0.72;
    if (p.stumbleTimer > 0 && p.rollCooldown > 0.75) {
      p.animState = 'roll';
    } else if (!p.grounded) {
      p.animState = p.vel.y > 0.5 ? 'jump' : 'fall';
    } else if (p.onIce && hSpeed > 2.2) {
      p.animState = 'slide';
    } else if ((draggingKO || highTension) && hSpeed > 0.6) {
      p.animState = 'drag';
    } else if (hSpeed > 4.2) {
      p.animState = 'run';
    } else if (hSpeed > 0.5) {
      p.animState = 'walk';
    } else {
      p.animState = 'idle';
    }
  }

  private resolveObstacleCollisions(p: PlayerSimState, dt: number): void {
    for (const rt of this.obstacles.values()) {
      const def = rt.def;

      if (
        def.kind === 'checkpoint' ||
        def.kind === 'finish' ||
        def.kind === 'revive_pad' ||
        def.kind === 'coop_pad'
      ) {
        continue;
      }

      if (def.kind === 'coop_door') {
        if (rt.unlockedTeams.has(p.teamId)) continue;
      }

      if (def.kind === 'crumbling_tile') {
        const entry = rt.teamCrumble.get(p.teamId);
        if (entry && entry.state === 'fallen') continue;
      }

      if (def.kind === 'geyser') {
        const halfX = def.size.x * 0.5 + PLAYER_RADIUS * 0.6;
        const halfY = def.size.y * 0.5;
        const halfZ = def.size.z * 0.5 + PLAYER_RADIUS * 0.6;
        const dx = p.pos.x - rt.pos.x;
        const dz = p.pos.z - rt.pos.z;
        if (Math.abs(dx) < halfX && Math.abs(dz) < halfZ) {
          const topY = rt.pos.y + halfY;
          if (rt.active && !p.isKO && p.pos.y >= topY - 0.8 && p.pos.y <= topY + 2.2) {
            p.vel.y = def.bounceForce ?? 19.0;
            p.grounded = false;
            this.events.push({ type: 'bounce', playerId: p.playerId, pos: { ...p.pos } });
          } else if (p.pos.y >= topY - 0.45 && p.pos.y <= topY + 0.35 && p.vel.y <= 1.2) {
            p.pos.y = topY;
            p.vel.y = 0;
            p.grounded = true;
          }
        }
        continue;
      }

      if (!rt.active) continue;

      if (def.kind === 'fan') {
        const halfX = def.size.x * 0.5;
        const halfY = def.size.y * 0.5;
        const halfZ = def.size.z * 0.5;
        if (
          Math.abs(p.pos.x - rt.pos.x) <= halfX &&
          p.pos.y >= rt.pos.y - halfY &&
          p.pos.y <= rt.pos.y + halfY &&
          Math.abs(p.pos.z - rt.pos.z) <= halfZ
        ) {
          const fd = def.forceDir ?? { x: 10, y: 0, z: 0 };
          p.vel.x += fd.x * dt;
          p.vel.y += fd.y * dt;
          p.vel.z += fd.z * dt;
        }
        continue;
      }

      if (def.kind === 'laser') {
        const halfX = def.size.x * 0.5 + PLAYER_RADIUS * 0.6;
        const halfY = def.size.y * 0.5 + 0.3;
        const halfZ = def.size.z * 0.5 + PLAYER_RADIUS * 0.6;
        if (
          Math.abs(p.pos.x - rt.pos.x) <= halfX &&
          p.pos.y + PLAYER_HEIGHT * 0.5 >= rt.pos.y - halfY &&
          p.pos.y <= rt.pos.y + halfY &&
          Math.abs(p.pos.z - rt.pos.z) <= halfZ
        ) {
          if (!p.isKO) {
            this.knockOutPlayer(p, { x: 0, y: 5, z: 4 });
          }
        }
        continue;
      }

      if (def.kind === 'pillar') {
        const rad = def.size.x * 0.5 + PLAYER_RADIUS;
        const halfY = def.size.y * 0.5;
        const topY = rt.pos.y + halfY;
        const botY = rt.pos.y - halfY;
        const dx = p.pos.x - rt.pos.x;
        const dz = p.pos.z - rt.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < rad && p.pos.y + PLAYER_HEIGHT > botY && p.pos.y < topY - 0.15) {
          if (d > 0.001) {
            const nx = dx / d;
            const nz = dz / d;
            p.pos.x = rt.pos.x + nx * rad;
            p.pos.z = rt.pos.z + nz * rad;
            const vn = p.vel.x * nx + p.vel.z * nz;
            if (vn < 0) {
              p.vel.x -= nx * vn;
              p.vel.z -= nz * vn;
            }
          } else {
            p.pos.x += rad;
          }
        } else if (d < rad * 0.9 && p.pos.y >= topY - 0.35 && p.pos.y <= topY + 0.3 && p.vel.y <= 1.0) {
          p.pos.y = topY;
          p.vel.y = 0;
          p.grounded = true;
        }
        continue;
      }

      if (def.kind === 'spinner') {
        const beamLen = def.size.x * 0.5;
        const beamHalfThick = def.size.z * 0.5 + PLAYER_RADIUS;
        if (Math.abs(p.pos.y + 0.5 - rt.pos.y) < 0.95) {
          const dx = p.pos.x - rt.pos.x;
          const dz = p.pos.z - rt.pos.z;
          // Right-handed Y rotation inverse transform
          const cosA = Math.cos(rt.angle);
          const sinA = Math.sin(rt.angle);
          const localX = dx * cosA - dz * sinA;
          const localZ = dx * sinA + dz * cosA;
          if (Math.abs(localX) <= beamLen && Math.abs(localZ) <= beamHalfThick) {
            const spinDir = (def.spinSpeed ?? 2) >= 0 ? 1 : -1;
            const radialSign = localX >= 0 ? 1 : -1;
            const pushSign = spinDir * radialSign;
            const worldPushX = -sinA * pushSign * 11;
            const worldPushZ = -cosA * pushSign * 11;
            p.vel.x = worldPushX;
            p.vel.z = worldPushZ;
            p.vel.y = Math.max(p.vel.y, 4.5);
            p.stumbleTimer = 0.35;
            this.events.push({ type: 'hit', playerId: p.playerId, pos: { ...p.pos } });
          }
        }
        continue;
      }

      if (def.kind === 'pendulum' || def.kind === 'cannon_ball') {
        const hitR = def.size.x * 0.5 + PLAYER_RADIUS;
        const dy = p.pos.y + PLAYER_HEIGHT * 0.45 - rt.pos.y;
        const dx = p.pos.x - rt.pos.x;
        const dz = p.pos.z - rt.pos.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < hitR && dist > 0.001) {
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          const push = hitR - dist + 0.05;
          p.pos.x += nx * push;
          p.pos.z += nz * push;
          p.vel.x += nx * 12 + rt.vel.x * 0.9;
          p.vel.y = Math.max(p.vel.y, 6.2 + ny * 3);
          p.vel.z += nz * 12 + rt.vel.z * 0.9;
          p.stumbleTimer = 0.45;
          this.events.push({ type: 'hit', playerId: p.playerId, pos: { ...p.pos } });
        }
        continue;
      }

      if (def.kind === 'roller') {
        const halfX = def.size.x * 0.5 + PLAYER_RADIUS;
        const halfY = def.size.y * 0.5;
        const halfZ = def.size.z * 0.5 + PLAYER_RADIUS;
        if (
          Math.abs(p.pos.x - rt.pos.x) <= halfX &&
          p.pos.y <= rt.pos.y + halfY + 0.25 &&
          p.pos.y + PLAYER_HEIGHT >= rt.pos.y - halfY &&
          Math.abs(p.pos.z - rt.pos.z) <= halfZ
        ) {
          const fd = def.forceDir ?? { x: 0, y: 0, z: 7 };
          p.vel.z += fd.z * dt * 4;
          p.vel.y = Math.max(p.vel.y, 4.5);
        }
        continue;
      }

      // Box-like surfaces & obstacles
      const halfX = def.size.x * 0.5 + PLAYER_RADIUS * 0.72;
      const halfY = def.size.y * 0.5;
      const halfZ = def.size.z * 0.5 + PLAYER_RADIUS * 0.72;

      const dx = p.pos.x - rt.pos.x;
      const dz = p.pos.z - rt.pos.z;

      if (Math.abs(dx) < halfX && Math.abs(dz) < halfZ) {
        const tiltZ = def.kind === 'sway_bridge' ? rt.angle : (def.tiltZ ?? 0);
        const tiltX = def.tiltX ?? 0;
        const clampedDx = Math.max(-def.size.x * 0.5, Math.min(def.size.x * 0.5, dx));
        const clampedDz = Math.max(-def.size.z * 0.5, Math.min(def.size.z * 0.5, dz));
        const slopeOffset =
          clampedDx * Math.sin(tiltZ) + clampedDz * Math.sin(tiltX);
        const topY = rt.pos.y + halfY + slopeOffset;
        const botY = rt.pos.y - halfY + slopeOffset;

        const snapDown = Math.abs(tiltX) > 0.05 || Math.abs(tiltZ) > 0.05 ? 0.82 : 0.58;
        if (p.pos.y >= topY - snapDown && p.pos.y <= topY + 0.44 && p.vel.y <= 1.8) {
          p.pos.y = topY;
          p.vel.y = 0;
          p.grounded = true;

          p.pos.x += rt.vel.x * dt;
          p.pos.z += rt.vel.z * dt;

          if (Math.abs(tiltZ) > 0.04) {
            p.vel.x += -Math.sin(tiltZ) * 9.5 * dt;
          }
          if (Math.abs(tiltX) > 0.04) {
            p.vel.z += -Math.sin(tiltX) * 7.0 * dt;
          }

          if (def.kind === 'conveyor') {
            const fd = def.forceDir ?? { x: 0, y: 0, z: -5 };
            p.pos.x += fd.x * dt;
            p.pos.z += fd.z * dt;
          }

          if (def.kind === 'mud_zone') {
            p.onMud = true;
          }

          if (def.kind === 'ice_zone' || def.kind === 'slide_ramp') {
            p.onIce = true;
            if (def.kind === 'slide_ramp') {
              p.vel.z -= 5.5 * dt;
            }
          }

          if (def.kind === 'trampoline' && !p.isKO) {
            p.vel.y = def.bounceForce ?? 17;
            p.grounded = false;
            this.events.push({ type: 'bounce', playerId: p.playerId, pos: { ...p.pos } });
          }

          if (def.kind === 'crumbling_tile') {
            let entry = rt.teamCrumble.get(p.teamId);
            if (!entry) {
              entry = { state: 'intact', timer: 0 };
              rt.teamCrumble.set(p.teamId, entry);
            }
            if (entry.state === 'intact') {
              entry.state = 'shaking';
              entry.timer = 0.72;
            }
          }
        } else if (p.pos.y + PLAYER_HEIGHT > botY && p.pos.y < topY - 0.45) {
          const overlapX = halfX - Math.abs(dx);
          const overlapZ = halfZ - Math.abs(dz);
          if (overlapX < overlapZ) {
            const sign = dx >= 0 ? 1 : -1;
            p.pos.x += sign * overlapX;
            p.vel.x = rt.vel.x;
          } else {
            const sign = dz >= 0 ? 1 : -1;
            p.pos.z += sign * overlapZ;
            p.vel.z = rt.vel.z;
          }
        }
      }
    }
  }

  private solveTeamRope(team: TeamSimState, dt: number): void {
    const members = this.players.filter((p) => p.teamId === team.teamId);
    if (members.length < 2) {
      team.ropeTension = 0;
      team.ropeNodes = [];
      return;
    }

    const p0 = members[0];
    const p1 = members[1];

    const a0 = { x: p0.pos.x, y: p0.pos.y + 0.72, z: p0.pos.z };
    const a1 = { x: p1.pos.x, y: p1.pos.y + 0.72, z: p1.pos.z };

    const dx = a1.x - a0.x;
    const dy = a1.y - a0.y;
    const dz = a1.z - a0.z;
    const directDist = Math.hypot(dx, dy, dz);
    const maxLen = team.ropeLength;

    // Ensure node array matches ROPE_SEGMENTS + 1
    if (team.ropeNodes.length !== ROPE_SEGMENTS + 1) {
      team.ropeNodes = [];
      for (let i = 0; i <= ROPE_SEGMENTS; i++) {
        const t = i / ROPE_SEGMENTS;
        team.ropeNodes.push({
          x: a0.x + dx * t,
          y: a0.y + dy * t,
          z: a0.z + dz * t,
        });
      }
    }

    team.ropeNodes[0] = a0;
    team.ropeNodes[ROPE_SEGMENTS] = a1;

    // Step interior rope nodes with gravity sag + obstacle/pillar/spinner collisions (wrapping!)
    const slack = Math.max(0, maxLen - directDist);
    for (let i = 1; i < ROPE_SEGMENTS; i++) {
      const t = i / ROPE_SEGMENTS;
      const node = team.ropeNodes[i];
      const lineX = a0.x + dx * t;
      const lineY = a0.y + dy * t - Math.sin(t * Math.PI) * slack * 0.36;
      const lineZ = a0.z + dz * t;

      // Gently guide toward catenary when unobstructed, while preserving wrapped positions around pillars
      node.x += (lineX - node.x) * Math.min(1, 10 * dt);
      node.y += (lineY - node.y) * Math.min(1, 14 * dt);
      node.z += (lineZ - node.z) * Math.min(1, 10 * dt);
    }

    // Distance relaxation + obstacle/pillar/spinner collision passes
    const segTarget = Math.max(directDist, maxLen * 0.94) / ROPE_SEGMENTS;
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 1; i < ROPE_SEGMENTS; i++) {
        const node = team.ropeNodes[i];
        this.collideRopeNode(node);
      }

      for (let i = 0; i < ROPE_SEGMENTS; i++) {
        const nA = team.ropeNodes[i];
        const nB = team.ropeNodes[i + 1];
        const sdx = nB.x - nA.x;
        const sdy = nB.y - nA.y;
        const sdz = nB.z - nA.z;
        const sdist = Math.hypot(sdx, sdy, sdz);
        if (sdist > segTarget && sdist > 0.001) {
          const diff = (sdist - segTarget) / sdist;
          if (i > 0) {
            nA.x += sdx * diff * 0.5;
            nA.y += sdy * diff * 0.5;
            nA.z += sdz * diff * 0.5;
          }
          if (i + 1 < ROPE_SEGMENTS) {
            nB.x -= sdx * diff * 0.5;
            nB.y -= sdy * diff * 0.5;
            nB.z -= sdz * diff * 0.5;
          }
        }
      }
    }

    // Compute true wrapped polyline arc length
    let polylineLen = 0;
    for (let i = 0; i < ROPE_SEGMENTS; i++) {
      const nA = team.ropeNodes[i];
      const nB = team.ropeNodes[i + 1];
      polylineLen += Math.hypot(nB.x - nA.x, nB.y - nA.y, nB.z - nA.z);
    }

    const effectiveDist = Math.max(directDist, polylineLen);
    team.ropeTension = Math.min(1.5, effectiveDist / maxLen);

    // Afferra: holding Grab pulls teammate toward you along the rope
    const p0Pulling = p0.grabbing && !p0.isKO && directDist > 1.35;
    const p1Pulling = p1.grabbing && !p1.isKO && directDist > 1.35;

    if ((p0Pulling || p1Pulling) && directDist > 0.001) {
      const nx = dx / directDist;
      const ny = dy / directDist;
      const nz = dz / directDist;
      const pullAccel = 26;
      if (p0Pulling) {
        p1.vel.x -= nx * pullAccel * dt;
        p1.vel.y -= ny * pullAccel * dt;
        p1.vel.z -= nz * pullAccel * dt;
        if (a1.y < a0.y + 0.35) {
          p1.vel.y += 14 * dt;
        }
        p1.pos.x -= nx * Math.min(0.18, 3.8 * dt);
        p1.pos.z -= nz * Math.min(0.18, 3.8 * dt);
      }
      if (p1Pulling) {
        p0.vel.x += nx * pullAccel * dt;
        p0.vel.y += ny * pullAccel * dt;
        p0.vel.z += nz * pullAccel * dt;
        if (a0.y < a1.y + 0.35) {
          p0.vel.y += 14 * dt;
        }
        p0.pos.x += nx * Math.min(0.18, 3.8 * dt);
        p0.pos.z += nz * Math.min(0.18, 3.8 * dt);
      }
    }

    if (effectiveDist > maxLen && directDist > 0.001) {
      // Pull each player along their adjacent wrapped rope tangent (falls back to direct line)
      const nFirst = team.ropeNodes[1];
      const nLast = team.ropeNodes[ROPE_SEGMENTS - 1];
      let d0x = nFirst.x - a0.x;
      let d0y = nFirst.y - a0.y;
      let d0z = nFirst.z - a0.z;
      let d0Len = Math.hypot(d0x, d0y, d0z);
      if (d0Len < 0.05) {
        d0x = dx;
        d0y = dy;
        d0z = dz;
        d0Len = directDist;
      }

      let d1x = a1.x - nLast.x;
      let d1y = a1.y - nLast.y;
      let d1z = a1.z - nLast.z;
      let d1Len = Math.hypot(d1x, d1y, d1z);
      if (d1Len < 0.05) {
        d1x = dx;
        d1y = dy;
        d1z = dz;
        d1Len = directDist;
      }

      const nx0 = d0x / d0Len;
      const ny0 = d0y / d0Len;
      const nz0 = d0z / d0Len;
      const nx1 = d1x / d1Len;
      const ny1 = d1y / d1Len;
      const nz1 = d1z / d1Len;

      const stretch = effectiveDist - maxLen;

      let w0 = p0.isKO ? 0.28 : p1.isKO ? 0.72 : 0.5;
      if (p0Pulling && !p1Pulling) w0 = 0.22;
      else if (p1Pulling && !p0Pulling) w0 = 0.78;
      const w1 = 1 - w0;

      const corr = Math.min(stretch, 1.2) * 0.65;
      p0.pos.x += nx0 * corr * w0;
      p0.pos.y += ny0 * corr * w0;
      p0.pos.z += nz0 * corr * w0;

      p1.pos.x -= nx1 * corr * w1;
      p1.pos.y -= ny1 * corr * w1;
      p1.pos.z -= nz1 * corr * w1;

      const nx = dx / directDist;
      const ny = dy / directDist;
      const nz = dz / directDist;
      const relAlong =
        (p1.vel.x - p0.vel.x) * nx +
        (p1.vel.y - p0.vel.y) * ny +
        (p1.vel.z - p0.vel.z) * nz;

      const springForce = stretch * 16;
      const dampFactor = Math.min(0.4, 6 * dt);
      const dampForce = relAlong > 0 ? relAlong * dampFactor : 0;
      const impulse = Math.min(4.0, springForce * dt + dampForce);

      p0.vel.x += nx0 * impulse * w0;
      p0.vel.y += ny0 * impulse * w0;
      p0.vel.z += nz0 * impulse * w0;

      p1.vel.x -= nx1 * impulse * w1;
      p1.vel.y -= ny1 * impulse * w1;
      p1.vel.z -= nz1 * impulse * w1;
    }
  }

  private collideRopeNode(node: Vec3): void {
    for (const rt of this.obstacles.values()) {
      if (!rt.active) continue;
      const k = rt.def.kind;

      if (k === 'pillar') {
        const rad = rt.def.size.x * 0.5 + 0.16;
        const hy = rt.def.size.y * 0.5;
        if (node.y >= rt.pos.y - hy && node.y <= rt.pos.y + hy + 0.3) {
          const pdx = node.x - rt.pos.x;
          const pdz = node.z - rt.pos.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd < rad) {
            if (pd > 0.001) {
              node.x = rt.pos.x + (pdx / pd) * rad;
              node.z = rt.pos.z + (pdz / pd) * rad;
            } else {
              node.x = rt.pos.x + rad;
            }
          }
        }
        continue;
      }

      if (k === 'spinner') {
        if (Math.abs(node.y - rt.pos.y) < 0.65) {
          const beamLen = rt.def.size.x * 0.5;
          const beamHalfThick = rt.def.size.z * 0.5 + 0.16;
          const sdx = node.x - rt.pos.x;
          const sdz = node.z - rt.pos.z;
          const cosA = Math.cos(rt.angle);
          const sinA = Math.sin(rt.angle);
          const localX = sdx * cosA - sdz * sinA;
          const localZ = sdx * sinA + sdz * cosA;
          if (Math.abs(localX) <= beamLen && Math.abs(localZ) <= beamHalfThick) {
            const signZ = localZ >= 0 ? 1 : -1;
            const pushedLocalZ = signZ * (beamHalfThick + 0.04);
            node.x = rt.pos.x + (localX * cosA + pushedLocalZ * sinA);
            node.z = rt.pos.z + (-localX * sinA + pushedLocalZ * cosA);
          }
        }
        continue;
      }

      if (
        k !== 'platform' &&
        k !== 'ice_zone' &&
        k !== 'mud_zone' &&
        k !== 'conveyor' &&
        k !== 'sway_bridge' &&
        k !== 'moving_platform' &&
        k !== 'wall' &&
        k !== 'auto_door'
      ) {
        continue;
      }

      const hx = rt.def.size.x * 0.5;
      const hy = rt.def.size.y * 0.5;
      const hz = rt.def.size.z * 0.5;
      if (
        Math.abs(node.x - rt.pos.x) < hx &&
        Math.abs(node.z - rt.pos.z) < hz &&
        node.y < rt.pos.y + hy + 0.08 &&
        node.y > rt.pos.y - hy
      ) {
        node.y = rt.pos.y + hy + 0.08;
      }
    }
  }

  private solvePlayerCollisions(): void {
    const minDist = PLAYER_RADIUS * 1.9;
    for (let i = 0; i < this.players.length; i++) {
      for (let j = i + 1; j < this.players.length; j++) {
        const a = this.players[i];
        const b = this.players[j];
        if (Math.abs(a.pos.y - b.pos.y) > 1.2) continue;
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

  private knockOutPlayer(p: PlayerSimState, impulse: Vec3): void {
    if (p.isKO) return;
    p.isKO = true;
    p.koTimer = 0;
    p.vel.x += impulse.x;
    p.vel.y = Math.max(p.vel.y, impulse.y);
    p.vel.z += impulse.z;
    p.animState = 'ko';
    this.events.push({ type: 'ko', playerId: p.playerId, teamId: p.teamId, pos: { ...p.pos } });
  }

  private evaluateRules(dt: number): void {
    // Hazard fall checks
    for (const p of this.players) {
      if (p.pos.y < this.world.hazardY && !p.isKO) {
        this.knockOutPlayer(p, { x: 0, y: 0, z: 0 });
      }
    }

    // Clear active coop pad indicators before recomputing for this tick
    const coopPadsByDoor = new Map<string, InternalObstacleRuntime[]>();
    const coopDoorsById = new Map<string, InternalObstacleRuntime>();
    for (const rt of this.obstacles.values()) {
      if (rt.def.kind === 'coop_pad' && rt.def.doorId) {
        rt.padActiveTeams.clear();
        const arr = coopPadsByDoor.get(rt.def.doorId) || [];
        arr.push(rt);
        coopPadsByDoor.set(rt.def.doorId, arr);
      } else if (rt.def.kind === 'coop_door' && rt.def.doorId) {
        coopDoorsById.set(rt.def.doorId, rt);
      }
    }

    // Team-level recovery, co-op doors, checkpoints, revives, and finish
    for (const team of this.teams) {
      const members = this.players.filter((p) => p.teamId === team.teamId);
      if (members.length === 0) continue;

      const allKOOrFallen = members.every(
        (m) => m.isKO && (m.pos.y < this.world.hazardY + 2 || m.koTimer > 2.2),
      );
      const anyWayTooLow = members.some((m) => m.pos.y < this.world.hazardY - 14);

      if (allKOOrFallen || (members.every((m) => m.isKO) && members.some((m) => m.koTimer > 1.5)) || anyWayTooLow) {
        members.forEach((m, idx) => {
          const sp = this.getSpawnPosition(team.teamId, idx, team.checkpointIndex);
          m.pos = { ...sp };
          m.vel = { x: 0, y: 0, z: 0 };
          m.isKO = false;
          m.koTimer = 0;
          m.animState = 'idle';
        });
        continue;
      }

      // Checkpoints & Revive Pads
      for (const m of members) {
        for (const rt of this.obstacles.values()) {
          const def = rt.def;
          if (def.kind === 'checkpoint' && def.checkpointIndex !== undefined) {
            if (
              Math.abs(m.pos.x - def.pos.x) < def.size.x * 0.5 &&
              Math.abs(m.pos.z - def.pos.z) < def.size.z * 0.5 &&
              Math.abs(m.pos.y - def.pos.y) < 3.5
            ) {
              if (def.checkpointIndex > team.checkpointIndex) {
                team.checkpointIndex = def.checkpointIndex;
                for (const mate of members) {
                  mate.checkpointIndex = team.checkpointIndex;
                  if (mate.isKO) {
                    mate.isKO = false;
                    mate.koTimer = 0;
                    mate.pos = this.getSpawnPosition(team.teamId, mate.slotIndex, team.checkpointIndex);
                    mate.vel = { x: 0, y: 0, z: 0 };
                  }
                }
                this.events.push({
                  type: 'checkpoint',
                  teamId: team.teamId,
                  pos: { ...def.pos },
                });
              }
            }
          } else if (def.kind === 'revive_pad') {
            if (
              Math.abs(m.pos.x - def.pos.x) < def.size.x * 0.5 + 0.6 &&
              Math.abs(m.pos.z - def.pos.z) < def.size.z * 0.5 + 0.6 &&
              Math.abs(m.pos.y - def.pos.y) < 2.5
            ) {
              for (const mate of members) {
                if (mate.isKO) {
                  mate.isKO = false;
                  mate.koTimer = 0;
                  mate.vel.y = 4.5;
                  this.events.push({
                    type: 'revive',
                    playerId: mate.playerId,
                    teamId: team.teamId,
                    pos: { ...mate.pos },
                  });
                }
              }
            }
          }
        }
      }

      // Co-op Twin-Pad Doors (independent per team!)
      for (const [doorId, pads] of coopPadsByDoor.entries()) {
        const doorRt = coopDoorsById.get(doorId);
        if (!doorRt) continue;
        let pressedCount = 0;
        for (const pad of pads) {
          const isPressed = members.some(
            (m) =>
              !m.isKO &&
              Math.abs(m.pos.x - pad.pos.x) < pad.def.size.x * 0.5 + 0.55 &&
              Math.abs(m.pos.z - pad.pos.z) < pad.def.size.z * 0.5 + 0.55 &&
              Math.abs(m.pos.y - pad.pos.y) < 2.2,
          );
          if (isPressed) {
            pad.padActiveTeams.add(team.teamId);
            pressedCount++;
          }
        }
        const needed = members.length <= 1 ? 1 : pads.length;
        if (pressedCount >= needed && !doorRt.unlockedTeams.has(team.teamId)) {
          doorRt.unlockedTeams.add(team.teamId);
          this.events.push({
            type: 'checkpoint',
            teamId: team.teamId,
            pos: { ...doorRt.pos },
          });
        }
      }

      // Auto-revive KO'd partner when pulled close on solid ground or after recovery timer
      if (members.length === 2) {
        const [a, b] = members;
        const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, a.pos.z - b.pos.z);
        if (!a.isKO && b.isKO && b.pos.y > this.world.hazardY + 1 && (d < 2.2 || b.koTimer > 2.4)) {
          b.isKO = false;
          b.koTimer = 0;
          b.vel.y = 5.0;
          this.events.push({ type: 'revive', playerId: b.playerId, teamId: team.teamId, pos: { ...b.pos } });
        } else if (!b.isKO && a.isKO && a.pos.y > this.world.hazardY + 1 && (d < 2.2 || a.koTimer > 2.4)) {
          a.isKO = false;
          a.koTimer = 0;
          a.vel.y = 5.0;
          this.events.push({ type: 'revive', playerId: a.playerId, teamId: team.teamId, pos: { ...a.pos } });
        }
      }

      // Finish check: BOTH team members must reach the finish zone alive!
      const finishDef = this.world.obstacles.find((o) => o.kind === 'finish');
      if (finishDef && !team.finished) {
        const allInside = members.every(
          (m) =>
            !m.isKO &&
            Math.abs(m.pos.x - finishDef.pos.x) < finishDef.size.x * 0.5 &&
            Math.abs(m.pos.z - finishDef.pos.z) < finishDef.size.z * 0.5 &&
            Math.abs(m.pos.y - finishDef.pos.y) < 4.5,
        );
        if (allInside) {
          team.finished = true;
          team.finishTimeMs = Math.round(this.elapsedMs);
          for (const m of members) {
            m.finished = true;
            m.finishTimeMs = team.finishTimeMs;
          }
          this.events.push({ type: 'finish', teamId: team.teamId, pos: { ...finishDef.pos } });
          if (this.winnerTeamId === null) {
            this.winnerTeamId = team.teamId;
            this.status = 'finished';
          }
        }
      }
    }
    void dt;
  }

  public getSnapshot(): MatchSnapshot {
    const dynamicObstacles: DynamicObstacleState[] = [];
    for (const rt of this.obstacles.values()) {
      const k = rt.def.kind;
      if (
        k === 'moving_platform' ||
        k === 'moving_wall' ||
        k === 'cannon_ball' ||
        k === 'pendulum' ||
        k === 'spinner' ||
        k === 'roller' ||
        k === 'crumbling_tile' ||
        k === 'disappearing_platform' ||
        k === 'laser' ||
        k === 'auto_door' ||
        k === 'sway_bridge' ||
        k === 'geyser' ||
        k === 'coop_door' ||
        k === 'coop_pad'
      ) {
        let teamCrumble: Record<number, 'intact' | 'shaking' | 'fallen'> | undefined;
        if (k === 'crumbling_tile') {
          teamCrumble = {};
          for (const [tId, val] of rt.teamCrumble.entries()) {
            teamCrumble[tId] = val.state;
          }
        }
        dynamicObstacles.push({
          id: rt.def.id,
          crumbleState: rt.crumbleState,
          crumbleTimer: rt.crumbleTimer,
          teamCrumble,
          unlockedTeams: k === 'coop_door' ? Array.from(rt.unlockedTeams) : undefined,
          padActiveTeams: k === 'coop_pad' ? Array.from(rt.padActiveTeams) : undefined,
          posOffset: {
            x: rt.pos.x - rt.def.pos.x,
            y: rt.pos.y - rt.def.pos.y,
            z: rt.pos.z - rt.def.pos.z,
          },
          angle: rt.angle,
          active: rt.active,
        });
      }
    }

    return {
      tick: this.tick,
      elapsedMs: Math.round(this.elapsedMs),
      worldId: this.world.id,
      mode: this.mode,
      status: this.status,
      countdownSec: this.countdownSec,
      players: this.players.map((p) => ({
        ...p,
        pos: { ...p.pos },
        vel: { ...p.vel },
      })),
      teams: this.teams.map((t) => ({
        ...t,
        ropeNodes: t.ropeNodes.map((n) => ({ ...n })),
      })),
      dynamicObstacles,
      events: this.events,
      winnerTeamId: this.winnerTeamId,
    };
  }
}
