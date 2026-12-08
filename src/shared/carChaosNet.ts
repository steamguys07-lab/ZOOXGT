import { setCircuitTrack } from './trackMap.ts';
import {
  DEFAULT_CAR_CONFIG,
  type CarBombKind,
  type CarBombState,
  type CarChaosMatchState,
  type CarChaosRaceFormat,
  type CarConfig,
  type CarItemBoxState,
  type CarLightningStrikeState,
  type CarPowerupKind,
  type CarProjectileKind,
  type CarProjectileState,
  type CarShockwaveState,
  type CarStandingEntry,
  type CharacterSkin,
  type CircuitTimeOfDay,
  type CircuitTrackId,
  type CircuitWeather,
  type GameEvent,
  type MatchSnapshot,
  type PlayerInput,
  type PlayerInputStep,
  type PlayerSimState,
} from './types.ts';

const STATUS_TO_CODE: Record<MatchSnapshot['status'], number> = {
  intro: 0,
  countdown: 1,
  playing: 2,
  finished: 3,
};

const CODE_TO_STATUS: MatchSnapshot['status'][] = ['intro', 'countdown', 'playing', 'finished'];

const POWERUP_TO_CODE: Record<CarPowerupKind, number> = {
  homing_missile: 0,
  bomb: 1,
  lightning: 2,
  turbo: 3,
  shockwave: 4,
  wrench: 5,
  shield: 6,
  triple_missile: 7,
  leader_missile: 8,
  oil_slick: 9,
  mud_trap: 10,
};

const CODE_TO_POWERUP: CarPowerupKind[] = [
  'homing_missile',
  'bomb',
  'lightning',
  'turbo',
  'shockwave',
  'wrench',
  'shield',
  'triple_missile',
  'leader_missile',
  'oil_slick',
  'mud_trap',
];

const PROJ_KIND_TO_CODE: Record<CarProjectileKind, number> = {
  homing_missile: 0,
  straight_rocket: 1,
  leader_missile: 2,
};

const CODE_TO_PROJ_KIND: CarProjectileKind[] = [
  'homing_missile',
  'straight_rocket',
  'leader_missile',
];

const BOMB_KIND_TO_CODE: Record<CarBombKind, number> = {
  bomb: 0,
  oil_slick: 1,
  mud_trap: 2,
};

const CODE_TO_BOMB_KIND: CarBombKind[] = [
  'bomb',
  'oil_slick',
  'mud_trap',
];

const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const r1 = (v: number): number => Math.round(v * 10) / 10;

export interface CarWireTail {
  d?: number;   // carDestroyedTimer
  h?: number;   // carHitTimer
  t?: number;   // carTurboTimer
  sh?: number;  // carShieldTimer
  sl?: number;  // carSlowTimer
  os?: number;  // carOilSpinTimer
  od?: number;  // carOilSpinDir (-1 | 1)
  rp?: number;  // carRepairTimer
  iv?: number;  // carInvulnTimer
  gs?: number;  // carGearShiftTimer
  i1?: number;  // heldItem code
  i2?: number;  // heldItem2 code
  fo?: number;  // finishOrder
  ft?: number;  // finishTimeMs
}

// Fixed-order tuple for ultra-compact CarChaos player telemetry (~110 bytes/car)
export type CarWireTuple = [
  string, // 0: playerId
  number, // 1: x
  number, // 2: y
  number, // 3: z
  number, // 4: vx
  number, // 5: vy
  number, // 6: vz
  number, // 7: yaw
  number, // 8: yawVel
  number, // 9: speed
  number, // 10: flags bitmask (grounded=1, connected=2, drifting=4, onMud=8, onShortcut=16, finished=32, eliminated=64)
  number, // 11: hp
  number, // 12: gear
  number, // 13: steerAngle
  number, // 14: pitch
  number, // 15: roll
  number, // 16: suspOffset
  number, // 17: suspVel
  number, // 18: slipRatio
  number, // 19: lap
  number, // 20: rank
  number, // 21: progress
  number, // 22: sampleHint
  number, // 23: lastInputSeq (ackStep)
  number, // 24: queueDepth (-1 for bots)
  CarWireTail?, // 25: optional rare non-zero timers/items/finish
];

export type BoxWireTuple = [number, number, number]; // [active 0|1, kindCode, respawnTimer]
export type ProjWireTuple = [string, string, string | null, number, number, number, number, number, number, number];
export type BombWireTuple = [string, string, number, number, number, number, number];
export type LightningWireTuple = [string, string, number, number, number, number, number, number, number];
export type ShockwaveWireTuple = [string, string, number, number, number, number, number, number, number];

export interface CarChaosWirePacket {
  // [tick, elapsedMs, serverTimeMs, simStep, statusCode, countdownSec, timeRemainingMs, finishCountdownMs (-1 if null), introElapsedMs, winnerPlayerId]
  h: [number, number, number, number, number, number, number, number, number, string | null];
  p: CarWireTuple[];
  b?: BoxWireTuple[];
  pr?: ProjWireTuple[];
  bm?: BombWireTuple[];
  lt?: LightningWireTuple[];
  sw?: ShockwaveWireTuple[];
  ev?: GameEvent[];
  n?: string;
  iv?: string[];
  ir?: number;
  ko?: [number, number, string | null]; // [knockoutTimerMs, knockoutRound, lastEliminatedName]
}

export interface CompactInputPacket {
  // [moveX, moveZ, seq, cameraYaw]
  m: [number, number, number, number];
  // [[seq, moveX, moveZ, flags (useItem=1, useItem2=2)], ...]
  s?: Array<[number, number, number, number]>;
  f?: number; // bitmask: useItem=1, useItem2=2
}

export interface CarChaosRosterEntry {
  playerId: string;
  username: string;
  teamId: number;
  slotIndex: number;
  skin: CharacterSkin;
  carConfig?: CarConfig;
  isBot?: boolean;
}

export interface CarChaosWireCache {
  totalLaps: number;
  introDurationMs: number;
  weather?: CircuitWeather;
  timeOfDay?: CircuitTimeOfDay;
  trackId?: CircuitTrackId;
  raceFormat?: CarChaosRaceFormat;
  knockoutIntervalSec?: number;
  roster: Map<string, CarChaosRosterEntry>;
  itemBoxes: CarItemBoxState[];
}

export function createCarChaosWireCache(): CarChaosWireCache {
  return {
    totalLaps: 3,
    introDurationMs: 6000,
    roster: new Map(),
    itemBoxes: [],
  };
}

export function updateWireCacheFromSnapshot(
  cache: CarChaosWireCache,
  snap: MatchSnapshot,
): void {
  if (!snap.carChaos) return;
  const cc = snap.carChaos;
  cache.totalLaps = cc.totalLaps;
  if (typeof cc.introDurationMs === 'number') cache.introDurationMs = cc.introDurationMs;
  if (cc.weather) cache.weather = cc.weather;
  if (cc.timeOfDay) cache.timeOfDay = cc.timeOfDay;
  if (cc.trackId) {
    cache.trackId = cc.trackId;
    setCircuitTrack(cc.trackId);
  }
  if (cc.raceFormat) cache.raceFormat = cc.raceFormat;
  if (typeof cc.knockoutIntervalSec === 'number') {
    cache.knockoutIntervalSec = cc.knockoutIntervalSec;
  }
  for (const p of snap.players) {
    const prev = cache.roster.get(p.playerId);
    cache.roster.set(p.playerId, {
      playerId: p.playerId,
      username: p.username,
      teamId: p.teamId,
      slotIndex: p.slotIndex,
      skin: p.skin || prev?.skin || { characterId: 'fox', bodyColor: '#F97316' },
      carConfig: p.carConfig || prev?.carConfig,
      isBot: p.isBot ?? prev?.isBot,
    });
  }
  if (cc.itemBoxes.length > 0) {
    cache.itemBoxes = cc.itemBoxes.map((b) => ({ ...b, pos: { ...b.pos } }));
  }
}

export function encodeCarChaosWireSnapshot(
  snap: MatchSnapshot,
  includeBoxes: boolean,
  personalNotice?: string,
): CarChaosWirePacket {
  const cc = snap.carChaos!;
  const queueMap = cc.inputQueueDepth || {};
  const ackMap = cc.lastProcessedSeq || {};

  const pTuples: CarWireTuple[] = snap.players.map((pl) => {
    const flags =
      (pl.grounded ? 1 : 0) |
      (pl.connected ? 2 : 0) |
      (pl.carDrifting ? 4 : 0) |
      (pl.onMud ? 8 : 0) |
      (pl.carOnShortcut ? 16 : 0) |
      (pl.finished ? 32 : 0) |
      (pl.carEliminated ? 64 : 0);

    const tail: CarWireTail = {};
    let hasTail = false;
    if ((pl.carDestroyedTimer ?? 0) > 0) { tail.d = r2(pl.carDestroyedTimer!); hasTail = true; }
    if ((pl.carHitTimer ?? 0) > 0) { tail.h = r2(pl.carHitTimer!); hasTail = true; }
    if ((pl.carTurboTimer ?? 0) > 0) { tail.t = r3(pl.carTurboTimer!); hasTail = true; }
    if ((pl.carShieldTimer ?? 0) > 0) { tail.sh = r2(pl.carShieldTimer!); hasTail = true; }
    if ((pl.carSlowTimer ?? 0) > 0) { tail.sl = r3(pl.carSlowTimer!); hasTail = true; }
    if ((pl.carOilSpinTimer ?? 0) > 0) {
      tail.os = r3(pl.carOilSpinTimer!);
      tail.od = pl.carOilSpinDir ?? 1;
      hasTail = true;
    }
    if ((pl.carRepairTimer ?? 0) > 0) { tail.rp = r2(pl.carRepairTimer!); hasTail = true; }
    if ((pl.carInvulnTimer ?? 0) > 0) { tail.iv = r2(pl.carInvulnTimer!); hasTail = true; }
    if ((pl.carGearShiftTimer ?? 0) > 0) { tail.gs = r3(pl.carGearShiftTimer!); hasTail = true; }
    if (pl.carHeldItem) { tail.i1 = POWERUP_TO_CODE[pl.carHeldItem]; hasTail = true; }
    if (pl.carHeldItem2) { tail.i2 = POWERUP_TO_CODE[pl.carHeldItem2]; hasTail = true; }
    if (pl.carFinishOrder) { tail.fo = pl.carFinishOrder; hasTail = true; }
    if (pl.finishTimeMs !== null && pl.finishTimeMs !== undefined) {
      tail.ft = Math.round(pl.finishTimeMs);
      hasTail = true;
    }

    const qDepth = pl.isBot ? -1 : (queueMap[pl.playerId] ?? 0);
    const ackSeq = ackMap[pl.playerId] ?? pl.lastInputSeq ?? 0;

    const tuple: CarWireTuple = [
      pl.playerId,
      r3(pl.pos.x),
      r3(pl.pos.y),
      r3(pl.pos.z),
      r3(pl.vel.x),
      r3(pl.vel.y),
      r3(pl.vel.z),
      r3(pl.yaw),
      r3(pl.carYawVel ?? 0),
      r3(pl.carSpeed ?? 0),
      flags,
      Math.round(pl.carHp ?? 100),
      pl.carGear ?? 1,
      r3(pl.carSteer ?? 0),
      r3(pl.carPitch ?? 0),
      r3(pl.carRoll ?? 0),
      r3(pl.carSuspOffset ?? 0),
      r3(pl.carSuspVel ?? 0),
      r2(pl.carSlipRatio ?? 0),
      pl.carLap ?? 1,
      pl.carRank ?? 1,
      r3(pl.carProgress ?? 0),
      pl.carSampleHint ?? 0,
      ackSeq,
      qDepth,
    ];
    if (hasTail) tuple.push(tail);
    return tuple;
  });

  const pkt: CarChaosWirePacket = {
    h: [
      snap.tick,
      snap.elapsedMs,
      snap.serverTimeMs ?? snap.elapsedMs,
      cc.simStep ?? 0,
      STATUS_TO_CODE[snap.status],
      snap.countdownSec,
      cc.timeRemainingMs,
      cc.finishCountdownMs === null ? -1 : cc.finishCountdownMs,
      cc.introElapsedMs ?? 0,
      cc.winnerPlayerId,
    ],
    p: pTuples,
  };

  if (includeBoxes && cc.itemBoxes.length > 0) {
    pkt.b = cc.itemBoxes.map((b) => [
      b.active ? 1 : 0,
      POWERUP_TO_CODE[b.kind] ?? 0,
      r1(b.respawnTimer),
    ]);
  }
  if (cc.projectiles.length > 0) {
    pkt.pr = cc.projectiles.map((pr) => [
      pr.id,
      pr.ownerId,
      pr.targetId ?? null,
      r3(pr.pos.x),
      r3(pr.pos.y),
      r3(pr.pos.z),
      r3(pr.yaw),
      r1(pr.speed),
      r2(pr.life),
      PROJ_KIND_TO_CODE[pr.kind] ?? 0,
    ]);
  }
  if (cc.bombs.length > 0) {
    pkt.bm = cc.bombs.map((bm) => [
      bm.id,
      bm.ownerId,
      r3(bm.pos.x),
      r3(bm.pos.y),
      r3(bm.pos.z),
      r2(bm.armTimer),
      BOMB_KIND_TO_CODE[bm.kind || 'bomb'] ?? 0,
    ]);
  }
  if (cc.lightningStrikes.length > 0) {
    pkt.lt = cc.lightningStrikes.map((lt) => [
      lt.id,
      lt.ownerId,
      r3(lt.pos.x),
      r3(lt.pos.y),
      r3(lt.pos.z),
      lt.radius,
      r2(lt.warnTimer),
      r2(lt.activeTimer),
      lt.triggered ? 1 : 0,
    ]);
  }
  if (cc.shockwaves.length > 0) {
    pkt.sw = cc.shockwaves.map((sw) => [
      sw.id,
      sw.ownerId,
      r3(sw.pos.x),
      r3(sw.pos.y),
      r3(sw.pos.z),
      r2(sw.radius),
      sw.maxRadius,
      r2(sw.life),
      sw.maxLife,
    ]);
  }
  if (snap.events.length > 0) pkt.ev = snap.events;
  if (personalNotice) pkt.n = personalNotice;
  if (snap.status === 'intro') {
    if (cc.introSkipVotes && cc.introSkipVotes.length > 0) pkt.iv = cc.introSkipVotes;
    if (typeof cc.introSkipRequired === 'number') pkt.ir = cc.introSkipRequired;
  }
  if (cc.raceFormat === 'knockout') {
    pkt.ko = [
      Math.max(0, Math.round(cc.knockoutTimerMs ?? 0)),
      cc.knockoutRound ?? 1,
      cc.lastEliminatedName ?? null,
    ];
  }

  return pkt;
}

export function decodeCarChaosWireSnapshot(
  pkt: CarChaosWirePacket,
  cache: CarChaosWireCache,
): MatchSnapshot {
  const [
    tick,
    elapsedMs,
    serverTimeMs,
    simStep,
    statusCode,
    countdownSec,
    timeRemainingMs,
    finishCountdownRaw,
    introElapsedMs,
    winnerPlayerId,
  ] = pkt.h;
  const status = CODE_TO_STATUS[statusCode] || 'playing';
  const lastProcessedSeq: Record<string, number> = {};
  const inputQueueDepth: Record<string, number> = {};

  const players: PlayerSimState[] = pkt.p.map((row) => {
    const playerId = row[0];
    const meta = cache.roster.get(playerId);
    const flags = row[10];
    const tail = row[25];
    const destroyedTimer = tail?.d ?? 0;
    const finished = (flags & 32) !== 0;
    const eliminated = (flags & 64) !== 0;
    const finishTimeMs = tail?.ft ?? null;
    const ackSeq = row[23];
    const qDepth = row[24];
    lastProcessedSeq[playerId] = ackSeq;
    if (qDepth >= 0) inputQueueDepth[playerId] = qDepth;

    return {
      playerId,
      username: meta?.username || playerId,
      teamId: meta?.teamId ?? 0,
      slotIndex: meta?.slotIndex ?? 0,
      skin: meta?.skin || { characterId: 'fox', bodyColor: '#F97316' },
      pos: { x: row[1], y: row[2], z: row[3] },
      vel: { x: row[4], y: row[5], z: row[6] },
      yaw: row[7],
      grounded: (flags & 1) !== 0,
      onIce: false,
      onMud: (flags & 8) !== 0,
      isKO: destroyedTimer > 0,
      koTimer: destroyedTimer,
      animState: 'idle',
      rollCooldown: 0,
      grabbing: false,
      checkpointIndex: row[19],
      finished,
      finishTimeMs,
      connected: (flags & 2) !== 0,
      coyoteTimer: 0,
      jumpBuffer: 0,
      stumbleTimer: tail?.h ?? 0,
      carConfig: meta?.carConfig,
      carHp: row[11],
      carMaxHp: 100,
      carSpeed: row[9],
      carGear: row[12],
      carSteer: row[13],
      carDrifting: (flags & 4) !== 0,
      carTurboTimer: tail?.t ?? 0,
      carShieldTimer: tail?.sh ?? 0,
      carSlowTimer: tail?.sl ?? 0,
      carOilSpinTimer: tail?.os ?? 0,
      carOilSpinDir: tail?.od ?? 1,
      carHitTimer: tail?.h ?? 0,
      carRepairTimer: tail?.rp ?? 0,
      carDestroyedTimer: destroyedTimer,
      carInvulnTimer: tail?.iv ?? 0,
      carHeldItem: tail?.i1 !== undefined ? (CODE_TO_POWERUP[tail.i1] ?? null) : null,
      carHeldItem2: tail?.i2 !== undefined ? (CODE_TO_POWERUP[tail.i2] ?? null) : null,
      carLap: row[19],
      carRank: row[20],
      carProgress: row[21],
      carFinished: finished,
      carEliminated: eliminated || undefined,
      carFinishTimeMs: finishTimeMs,
      carFinishOrder: tail?.fo,
      isBot: meta?.isBot || undefined,
      carPitch: row[14],
      carRoll: row[15],
      carSuspOffset: row[16],
      carSlipRatio: row[18],
      carYawVel: row[8],
      carGearShiftTimer: tail?.gs ?? 0,
      carSuspVel: row[17],
      carOnShortcut: (flags & 16) !== 0,
      carSampleHint: row[22],
      lastInputSeq: ackSeq,
    };
  });

  if (pkt.b && cache.itemBoxes.length === pkt.b.length) {
    for (let i = 0; i < pkt.b.length; i++) {
      const [active, kindCode, respawn] = pkt.b[i];
      cache.itemBoxes[i].active = active === 1;
      cache.itemBoxes[i].kind = CODE_TO_POWERUP[kindCode] || cache.itemBoxes[i].kind;
      cache.itemBoxes[i].respawnTimer = respawn;
    }
  }

  const standings: CarStandingEntry[] = [...players]
    .sort((a, b) => (a.carRank ?? 99) - (b.carRank ?? 99))
    .map((pl) => ({
      playerId: pl.playerId,
      username: pl.username,
      rank: pl.carRank ?? 1,
      lap: pl.carLap ?? 1,
      finished: pl.finished,
      eliminated: Boolean(pl.carEliminated),
      finishTimeMs: pl.finishTimeMs,
      carHp: pl.carHp ?? 100,
      destroyed: (pl.carDestroyedTimer ?? 0) > 0,
      carModelId: pl.carConfig?.modelId || DEFAULT_CAR_CONFIG.modelId,
      bodyColor: pl.carConfig?.bodyColor || DEFAULT_CAR_CONFIG.bodyColor,
      carConfig: pl.carConfig,
      skin: pl.skin,
    }));

  const projectiles: CarProjectileState[] = (pkt.pr || []).map((pr) => ({
    id: pr[0],
    kind: CODE_TO_PROJ_KIND[pr[9] ?? 0] ?? 'homing_missile',
    ownerId: pr[1],
    targetId: pr[2],
    pos: { x: pr[3], y: pr[4], z: pr[5] },
    yaw: pr[6],
    speed: pr[7],
    life: pr[8],
  }));

  const bombs: CarBombState[] = (pkt.bm || []).map((bm) => ({
    id: bm[0],
    kind: CODE_TO_BOMB_KIND[bm[6] ?? 0] ?? 'bomb',
    ownerId: bm[1],
    pos: { x: bm[2], y: bm[3], z: bm[4] },
    armTimer: bm[5],
  }));

  const lightningStrikes: CarLightningStrikeState[] = (pkt.lt || []).map((lt) => ({
    id: lt[0],
    ownerId: lt[1],
    pos: { x: lt[2], y: lt[3], z: lt[4] },
    radius: lt[5],
    warnTimer: lt[6],
    activeTimer: lt[7],
    triggered: lt[8] === 1,
  }));

  const shockwaves: CarShockwaveState[] = (pkt.sw || []).map((sw) => ({
    id: sw[0],
    ownerId: sw[1],
    pos: { x: sw[2], y: sw[3], z: sw[4] },
    radius: sw[5],
    maxRadius: sw[6],
    life: sw[7],
    maxLife: sw[8],
  }));

  const carChaos: CarChaosMatchState = {
    totalLaps: cache.totalLaps,
    timeRemainingMs,
    finishCountdownMs: finishCountdownRaw < 0 ? null : finishCountdownRaw,
    winnerPlayerId,
    raceFormat: pkt.ko ? 'knockout' : (cache.raceFormat || 'standard'),
    knockoutIntervalSec: cache.knockoutIntervalSec,
    knockoutTimerMs: pkt.ko ? pkt.ko[0] : undefined,
    knockoutRound: pkt.ko ? pkt.ko[1] : undefined,
    lastEliminatedName: pkt.ko ? pkt.ko[2] : undefined,
    introElapsedMs,
    introDurationMs: cache.introDurationMs,
    introSkipVotes: pkt.iv,
    introSkipRequired: pkt.ir,
    itemBoxes: cache.itemBoxes,
    projectiles,
    bombs,
    lightningStrikes,
    shockwaves,
    standings,
    weather: cache.weather,
    timeOfDay: cache.timeOfDay,
    trackId: cache.trackId,
    personalNotice: pkt.n,
    lastProcessedSeq,
    simStep,
    inputQueueDepth,
  };

  return {
    tick,
    elapsedMs,
    serverTimeMs,
    worldId: 'circuit',
    mode: 'carchaos',
    status,
    countdownSec,
    players,
    teams: [],
    dynamicObstacles: [],
    events: pkt.ev || [],
    winnerTeamId: null,
    carChaos,
  };
}

export function encodeCompactInput(input: PlayerInput): CompactInputPacket {
  const flags = (input.useItem ? 1 : 0) | (input.useItem2 ? 2 : 0);
  const pkt: CompactInputPacket = {
    m: [r3(input.moveX || 0), r3(input.moveZ || 0), input.seq || 0, r2(input.cameraYaw || 0)],
  };
  if (flags) pkt.f = flags;
  if (input.steps && input.steps.length > 0) {
    pkt.s = input.steps.map((st) => [
      st.seq,
      r3(st.moveX),
      r3(st.moveZ),
      (st.useItem ? 1 : 0) | (st.useItem2 ? 2 : 0),
    ]);
  }
  return pkt;
}

export function decodeCompactInput(pkt: CompactInputPacket): PlayerInput {
  const [moveX, moveZ, seq, cameraYaw] = pkt.m;
  const f = pkt.f ?? 0;
  const steps: PlayerInputStep[] | undefined = pkt.s
    ? pkt.s.map((st) => ({
        seq: st[0],
        moveX: st[1],
        moveZ: st[2],
        ...(st[3] & 1 ? { useItem: true } : {}),
        ...(st[3] & 2 ? { useItem2: true } : {}),
      }))
    : undefined;
  return {
    seq,
    moveX,
    moveZ,
    cameraYaw,
    jump: false,
    roll: false,
    grab: false,
    useItem: (f & 1) !== 0,
    useItem2: (f & 2) !== 0,
    steps,
  };
}
