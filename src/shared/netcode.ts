/**
 * VELTRIX netcode (CarChaos multiplayer)
 * -----------------------------------------------------------------------------
 * Shared by server and client. Pure TypeScript, no DOM / Babylon / Node deps.
 *
 *  - Compact binary protocol (state frames server->client, input packets client->server)
 *  - SnapshotInterpolator : entity interpolation on the *simulation* timeline with an
 *                           adaptive jitter buffer, clock sync, bounded dead-reckoning
 *                           and smooth blend-back (remote cars never freeze / vanish)
 *  - CarPredictor         : client-side prediction + server reconciliation by exact
 *                           replay of un-acked inputs, with decaying visual error
 *
 * Time model: authoritative time is `simStep * CAR_FIXED_DT` (60 Hz fixed-step physics).
 * Every network sample is stamped with the sim step it describes, never with wall-clock
 * time, so uneven packet arrival cannot create uneven motion.
 */
import {
  CAR_FIXED_DT,
  resolveCarBodyPair,
  stepCarPhysicsKinematics,
} from './carChaosSim.ts';
import type { CarKinematicsState, RemoteCarProxyState } from './carChaosSim.ts';
import { CIRCUIT_RAMPS, isForkJunctionOpen, projectToCircuit } from './trackMap.ts';
import { DEFAULT_CAR_CONFIG, getCarPhysicsSpec } from './types.ts';
import type { CarConfig, MatchSnapshot, PlayerInput, PlayerInputStep, PlayerSimState } from './types.ts';

function clampCarToTrackBounds(r: RemoteCarProxyState): void {
  const proj = projectToCircuit(r.pos.x, r.pos.z, r.onShortcut, r.sampleHint);
  r.onShortcut = proj.onShortcut;
  r.sampleHint = proj.sample.idx;
  const maxLat = Math.max(1.5, proj.halfWidth - 1.05);
  const sideSign = proj.signedLateral >= 0 ? 1 : -1;
  if (proj.absLateral > maxLat && !isForkJunctionOpen(proj.onShortcut, proj.sample.idx, sideSign)) {
    r.pos.x = proj.sample.pos.x + proj.sample.right.x * sideSign * maxLat;
    r.pos.z = proj.sample.pos.z + proj.sample.right.z * sideSign * maxLat;
  }
}

function sampleRampFloorAt(x: number, z: number, y: number, vy: number): { onRamp: boolean; floorY: number } {
  let onRamp = false;
  let floorY = -Infinity;
  for (const ramp of CIRCUIT_RAMPS) {
    const rFwdX = Math.sin(ramp.yaw);
    const rFwdZ = Math.cos(ramp.yaw);
    const rRightX = -rFwdZ;
    const rRightZ = rFwdX;
    const dx = x - ramp.pos.x;
    const dz = z - ramp.pos.z;
    const localFwd = dx * rFwdX + dz * rFwdZ;
    const localRight = dx * rRightX + dz * rRightZ;
    if (
      Math.abs(localRight) <= ramp.width * 0.58 &&
      localFwd >= -ramp.length * 0.56 &&
      localFwd <= ramp.length * 0.56 &&
      y <= ramp.pos.y + 1.85 &&
      vy <= 3.5
    ) {
      const u = Math.max(0, Math.min(1, (localFwd + ramp.length * 0.5) / ramp.length));
      onRamp = true;
      floorY = Math.max(floorY, ramp.pos.y + 0.04 + u * 1.48);
    }
  }
  return { onRamp, floorY };
}

export const NET_STEP_DT = CAR_FIXED_DT;
/** State frames are sent every N physics steps (2 => 30 Hz, perfectly uniform in sim time). */
export const NET_SEND_EVERY_STEPS = 2;
export const NET_MSG_STATE = 1;
export const NET_MSG_INPUT = 2;

export const NF_GROUNDED = 1;
export const NF_DRIFTING = 2;
export const NF_SHORTCUT = 4;
export const NF_MUD = 8;
export const NF_FINISHED = 16;
export const NF_DESTROYED = 32;
export const NF_CONNECTED = 64;
export const NF_OIL_SPIN = 128;

export interface NetCarState {
  slot: number;
  flags: number;
  gear: number;
  sampleHint: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  steer: number;
  pitch: number;
  roll: number;
  susp: number;
  suspVel: number;
  slip: number;
  yawVel: number;
  gearShiftTimer: number;
  turbo: number;
  slow: number;
}

export interface NetProjectile {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
}

export interface NetFrame {
  /** Sim step this frame describes (authoritative time = simStep * NET_STEP_DT). */
  simStep: number;
  /** Last input tick the server executed for the receiving player. */
  ackSeq: number;
  /** Inputs of the receiving player queued ahead of simStep (jitter margin, in steps). */
  queueDepth: number;
  /** Wrapping (u8) counter of the receiving player's inputs that arrived too late. */
  lateCount: number;
  cars: NetCarState[];
  projectiles: NetProjectile[];
}

const HEADER_BYTES = 13;
const CAR_BYTES = 5 + 18 * 4;
const PROJ_BYTES = 4 + 5 * 4;

export function quantizeAxis(v: number): number {
  const c = Math.max(-1, Math.min(1, Number.isFinite(v) ? v : 0));
  return Math.round(c * 127) / 127;
}

export function projectileNumericId(id: string): number {
  const i = id.lastIndexOf('_');
  const n = parseInt(i >= 0 ? id.slice(i + 1) : id, 10);
  return Number.isFinite(n) ? n : 0;
}

export function encodeNetFrame(frame: NetFrame): Uint8Array<ArrayBuffer> {
  const nCars = Math.min(255, frame.cars.length);
  const nProj = Math.min(255, frame.projectiles.length);
  const buf = new ArrayBuffer(HEADER_BYTES + nCars * CAR_BYTES + nProj * PROJ_BYTES);
  const dv = new DataView(buf);
  let o = 0;
  dv.setUint8(o, NET_MSG_STATE); o += 1;
  dv.setUint32(o, frame.simStep >>> 0, true); o += 4;
  dv.setUint32(o, frame.ackSeq >>> 0, true); o += 4;
  dv.setUint8(o, Math.min(255, frame.queueDepth)); o += 1;
  dv.setUint8(o, frame.lateCount & 0xff); o += 1;
  dv.setUint8(o, nCars); o += 1;
  dv.setUint8(o, nProj); o += 1;
  for (let i = 0; i < nCars; i++) {
    const c = frame.cars[i];
    dv.setUint8(o, c.slot); o += 1;
    dv.setUint8(o, c.flags); o += 1;
    dv.setInt8(o, Math.max(-128, Math.min(127, c.gear))); o += 1;
    dv.setUint16(o, c.sampleHint & 0xffff, true); o += 2;
    const f = [
      c.x, c.y, c.z, c.yaw, c.vx, c.vy, c.vz, c.speed, c.steer, c.pitch, c.roll,
      c.susp, c.suspVel, c.slip, c.yawVel, c.gearShiftTimer, c.turbo, c.slow,
    ];
    for (let k = 0; k < 18; k++) {
      dv.setFloat32(o, f[k], true);
      o += 4;
    }
  }
  for (let i = 0; i < nProj; i++) {
    const p = frame.projectiles[i];
    dv.setUint32(o, p.id >>> 0, true); o += 4;
    dv.setFloat32(o, p.x, true); o += 4;
    dv.setFloat32(o, p.y, true); o += 4;
    dv.setFloat32(o, p.z, true); o += 4;
    dv.setFloat32(o, p.yaw, true); o += 4;
    dv.setFloat32(o, p.speed, true); o += 4;
  }
  return new Uint8Array(buf);
}

/** Overwrite the per-client fields (ack + queue depth) in an already-encoded frame copy. */
export function patchNetFrameAck(
  bytes: Uint8Array,
  ackSeq: number,
  queueDepth: number,
  lateCount: number,
): void {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  dv.setUint32(5, ackSeq >>> 0, true);
  dv.setUint8(9, Math.min(255, Math.max(0, queueDepth)));
  dv.setUint8(10, lateCount & 0xff);
}

export function decodeNetFrame(data: ArrayBuffer | Uint8Array): NetFrame | null {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (u8.byteLength < HEADER_BYTES) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint8(0) !== NET_MSG_STATE) return null;
  const simStep = dv.getUint32(1, true);
  const ackSeq = dv.getUint32(5, true);
  const queueDepth = dv.getUint8(9);
  const lateCount = dv.getUint8(10);
  const nCars = dv.getUint8(11);
  const nProj = dv.getUint8(12);
  if (u8.byteLength < HEADER_BYTES + nCars * CAR_BYTES + nProj * PROJ_BYTES) return null;
  let o = HEADER_BYTES;
  const cars: NetCarState[] = [];
  for (let i = 0; i < nCars; i++) {
    const slot = dv.getUint8(o); o += 1;
    const flags = dv.getUint8(o); o += 1;
    const gear = dv.getInt8(o); o += 1;
    const sampleHint = dv.getUint16(o, true); o += 2;
    const f = new Array<number>(18);
    for (let k = 0; k < 18; k++) {
      f[k] = dv.getFloat32(o, true);
      o += 4;
    }
    cars.push({
      slot, flags, gear, sampleHint,
      x: f[0], y: f[1], z: f[2], yaw: f[3], vx: f[4], vy: f[5], vz: f[6], speed: f[7],
      steer: f[8], pitch: f[9], roll: f[10], susp: f[11], suspVel: f[12], slip: f[13],
      yawVel: f[14], gearShiftTimer: f[15], turbo: f[16], slow: f[17],
    });
  }
  const projectiles: NetProjectile[] = [];
  for (let i = 0; i < nProj; i++) {
    const id = dv.getUint32(o, true); o += 4;
    const x = dv.getFloat32(o, true); o += 4;
    const y = dv.getFloat32(o, true); o += 4;
    const z = dv.getFloat32(o, true); o += 4;
    const yaw = dv.getFloat32(o, true); o += 4;
    const speed = dv.getFloat32(o, true); o += 4;
    projectiles.push({ id, x, y, z, yaw, speed });
  }
  return { simStep, ackSeq, queueDepth, lateCount, cars, projectiles };
}

/** Input packet: [type u8][count u8][interpHalfMs u8] then count * ([seq u32][mx i8][mz i8][flags u8]) */
export function encodeInputPacket(steps: PlayerInputStep[], interpMs: number): Uint8Array<ArrayBuffer> {
  const n = Math.min(255, steps.length);
  const buf = new ArrayBuffer(3 + n * 7);
  const dv = new DataView(buf);
  dv.setUint8(0, NET_MSG_INPUT);
  dv.setUint8(1, n);
  dv.setUint8(2, Math.max(0, Math.min(255, Math.round(interpMs / 2))));
  let o = 3;
  for (let i = steps.length - n; i < steps.length; i++) {
    const s = steps[i];
    dv.setUint32(o, s.seq >>> 0, true); o += 4;
    dv.setInt8(o, Math.round(quantizeAxis(s.moveX) * 127)); o += 1;
    dv.setInt8(o, Math.round(quantizeAxis(s.moveZ) * 127)); o += 1;
    dv.setUint8(o, (s.useItem ? 1 : 0) | (s.useItem2 ? 2 : 0)); o += 1;
  }
  return new Uint8Array(buf);
}

export function decodeInputPacket(
  data: ArrayBuffer | Uint8Array,
): { steps: PlayerInputStep[]; interpMs: number } | null {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (u8.byteLength < 3) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint8(0) !== NET_MSG_INPUT) return null;
  const n = dv.getUint8(1);
  if (u8.byteLength < 3 + n * 7) return null;
  const interpMs = dv.getUint8(2) * 2;
  const steps: PlayerInputStep[] = [];
  let o = 3;
  for (let i = 0; i < n; i++) {
    const seq = dv.getUint32(o, true); o += 4;
    const moveX = dv.getInt8(o) / 127; o += 1;
    const moveZ = dv.getInt8(o) / 127; o += 1;
    const fl = dv.getUint8(o); o += 1;
    steps.push({
      seq,
      moveX,
      moveZ,
      ...(fl & 1 ? { useItem: true } : {}),
      ...(fl & 2 ? { useItem2: true } : {}),
    });
  }
  return { steps, interpMs };
}

export function netCarToKinematics(n: NetCarState, carConfig: CarConfig): CarKinematicsState {
  return {
    carConfig,
    pos: { x: n.x, y: n.y, z: n.z },
    vx: n.vx,
    vz: n.vz,
    velY: n.vy,
    yaw: n.yaw,
    yawVel: n.yawVel,
    speed: n.speed,
    gear: n.gear,
    gearShiftTimer: n.gearShiftTimer,
    steerAngle: n.steer,
    grounded: (n.flags & NF_GROUNDED) !== 0,
    onShortcut: (n.flags & NF_SHORTCUT) !== 0,
    onMud: (n.flags & NF_MUD) !== 0,
    sampleHint: n.sampleHint,
    pitch: n.pitch,
    roll: n.roll,
    suspPos: n.susp,
    suspVel: n.suspVel,
    slipRatio: n.slip,
    drifting: (n.flags & NF_DRIFTING) !== 0,
    driftCharge: 0,
    turboTimer: n.turbo,
    slowTimer: n.slow,
    oilSpinTimer: (n.flags & NF_OIL_SPIN) !== 0 ? 0.35 : 0,
    oilSpinDir: 1,
  };
}

/**
 * Fallback: build a NetFrame from a (slower) JSON snapshot so that prediction and
 * interpolation keep working even if binary frames are not flowing.
 */
export function jsonSnapshotToNetFrame(snap: MatchSnapshot, localPlayerId: string): NetFrame | null {
  const cc = snap.carChaos;
  if (!cc || cc.simStep === undefined) return null;
  const cars: NetCarState[] = snap.players.map((p: PlayerSimState) => {
    let flags = 0;
    if (p.grounded) flags |= NF_GROUNDED;
    if (p.carDrifting) flags |= NF_DRIFTING;
    if (p.carOnShortcut) flags |= NF_SHORTCUT;
    if (p.onMud) flags |= NF_MUD;
    if (p.finished) flags |= NF_FINISHED;
    if ((p.carDestroyedTimer ?? 0) > 0) flags |= NF_DESTROYED;
    if (p.connected) flags |= NF_CONNECTED;
    if ((p.carOilSpinTimer ?? 0) > 0) flags |= NF_OIL_SPIN;
    return {
      slot: p.slotIndex,
      flags,
      gear: p.carGear ?? 1,
      sampleHint: p.carSampleHint ?? 0,
      x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw,
      vx: p.vel.x, vy: p.vel.y, vz: p.vel.z,
      speed: p.carSpeed ?? Math.hypot(p.vel.x, p.vel.z),
      steer: p.carSteer ?? 0,
      pitch: p.carPitch ?? 0,
      roll: p.carRoll ?? 0,
      susp: p.carSuspOffset ?? 0,
      suspVel: p.carSuspVel ?? 0,
      slip: p.carSlipRatio ?? 0,
      yawVel: p.carYawVel ?? 0,
      gearShiftTimer: p.carGearShiftTimer ?? 0,
      turbo: p.carTurboTimer ?? 0,
      slow: p.carSlowTimer ?? 0,
    };
  });
  return {
    simStep: cc.simStep,
    ackSeq: cc.lastProcessedSeq?.[localPlayerId] ?? 0,
    queueDepth: 2,
    lateCount: 0,
    cars,
    projectiles: cc.projectiles.map((p) => ({
      id: projectileNumericId(p.id),
      x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, speed: p.speed,
    })),
  };
}

// -----------------------------------------------------------------------------
// Entity interpolation
// -----------------------------------------------------------------------------

interface Sample extends NetCarState {
  t: number;
}

interface ProjSample extends NetProjectile {
  t: number;
}

export interface RemotePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  yawVel: number;
  speed: number;
  steer: number;
  pitch: number;
  roll: number;
  susp: number;
  slip: number;
  grounded: boolean;
  drifting: boolean;
  onShortcut: boolean;
  sampleHint: number;
  flags: number;
  mode: 'interp' | 'extrap' | 'hold';
  extrapSec: number;
}

interface TrackState {
  lastOut: { x: number; y: number; z: number; yaw: number } | null;
  lastMode: RemotePose['mode'];
  cx: number;
  cy: number;
  cz: number;
  cyaw: number;
}

function wrapAngle(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

const MAX_EXTRAP_SEC = 0.60;
const TELEPORT_DIST = 12;

export class SnapshotInterpolator {
  private tracks = new Map<number, Sample[]>();
  private states = new Map<number, TrackState>();
  private projTracks = new Map<number, ProjSample[]>();
  private offsetWin: number[] = [];
  private offsetMs: number | null = null;
  private lastRecvMs = 0;
  private lastSimMs = 0;
  private lastStep = -1;
  private jitterMs = 3;
  private stallTimes: number[] = [];
  private starving = false;
  private intervalMs = (NET_SEND_EVERY_STEPS * NET_STEP_DT) * 1000;
  private playT = -1;
  private resynced = false;
  public delayMs = 100;
  public lastRecvAt = 0;
  public framesReceived = 0;
  public starvedFrames = 0;

  public reset(): void {
    this.tracks.clear();
    this.states.clear();
    this.projTracks.clear();
    this.offsetWin = [];
    this.offsetMs = null;
    this.lastStep = -1;
    this.playT = -1;
  }

  public push(frame: NetFrame, recvMs: number): boolean {
    if (frame.simStep <= this.lastStep) return false;
    const simMs = frame.simStep * NET_STEP_DT * 1000;

    // Long gap (tab suspended / reconnect): resync the clock instead of trusting stale offsets
    if (this.lastRecvMs > 0 && recvMs - this.lastRecvMs > 1500) {
      this.offsetWin = [];
      this.offsetMs = null;
      this.playT = -1;
      this.resynced = true;
    }

    const raw = recvMs - simMs;
    this.offsetWin.push(raw);
    if (this.offsetWin.length > 100) this.offsetWin.shift();
    const sortedOffsets = [...this.offsetWin].sort((a, b) => a - b);
    const pctIdx = Math.min(sortedOffsets.length - 1, Math.floor((sortedOffsets.length - 1) * 0.1));
    const m = sortedOffsets[pctIdx];
    if (this.offsetMs === null) this.offsetMs = m;
    else this.offsetMs += (m - this.offsetMs) * (m < this.offsetMs ? 0.15 : 0.08);

    if (this.lastRecvMs > 0 && this.lastStep >= 0) {
      const dRecv = recvMs - this.lastRecvMs;
      const dSim = simMs - this.lastSimMs;
      if (dSim > 0) {
        this.intervalMs = this.intervalMs * 0.9 + dSim * 0.1;
        // Isolated TCP stalls are handled by extrapolation, not by inflating the buffer:
        // clip the deviation so one retransmission does not triple the playout delay.
        const dev = Math.min(45, Math.abs(dRecv - dSim));
        this.jitterMs += (dev - this.jitterMs) * 0.08;
      }
    }
    // Repeated starvation => the link really is unstable: grow the buffer (decays after 10 s of calm).
    while (this.stallTimes.length > 0 && recvMs - this.stallTimes[0] > 10000) this.stallTimes.shift();
    const want = Math.min(
      200,
      Math.max(66, this.intervalMs * 1.6 + this.jitterMs * 2.0 + 30 * Math.min(3, this.stallTimes.length)),
    );
    if (want > this.delayMs) this.delayMs += (want - this.delayMs) * 0.5;
    else this.delayMs += (want - this.delayMs) * 0.01;

    this.lastRecvMs = recvMs;
    this.lastSimMs = simMs;
    this.lastStep = frame.simStep;
    this.lastRecvAt = recvMs;
    this.framesReceived += 1;

    const t = frame.simStep * NET_STEP_DT;
    for (const c of frame.cars) {
      let buf = this.tracks.get(c.slot);
      if (!buf) {
        buf = [];
        this.tracks.set(c.slot, buf);
      }
      buf.push({ ...c, t });
      if (buf.length > 40) buf.shift();
    }
    const seen = new Set<number>();
    for (const p of frame.projectiles) {
      seen.add(p.id);
      let buf = this.projTracks.get(p.id);
      if (!buf) {
        buf = [];
        this.projTracks.set(p.id, buf);
      }
      buf.push({ ...p, t });
      if (buf.length > 12) buf.shift();
    }
    for (const id of this.projTracks.keys()) {
      if (!seen.has(id)) {
        const b = this.projTracks.get(id)!;
        if (t - b[b.length - 1].t > 0.4) this.projTracks.delete(id);
      }
    }
    return true;
  }

  /** Advance the playout clock. Call once per rendered frame before sampling. */
  public advance(dtSec: number, nowMs: number): void {
    if (this.offsetMs === null) return;
    const nowSim = (nowMs - this.offsetMs) / 1000;
    const target = nowSim - this.delayMs / 1000;
    if (this.playT < 0) {
      this.playT = target;
    } else {
      const err = target - this.playT;
      if (Math.abs(err) > 0.4) {
        this.playT = target;
        this.resynced = true;
      } else {
        const rate = 1 + Math.max(-0.06, Math.min(0.06, err * 1.2));
        this.playT += dtSec * rate;
      }
    }
    const k = Math.exp(-5 * dtSec);
    for (const st of this.states.values()) {
      st.cx *= k;
      st.cy *= k;
      st.cz *= k;
      st.cyaw *= k;
    }
    const newest = this.newestTime();
    const starvedNow = newest > 0 && this.playT > newest + 0.02;
    if (starvedNow) {
      this.starvedFrames += 1;
      if (!this.starving) this.stallTimes.push(nowMs);
    }
    this.starving = starvedNow;
  }

  public get playTime(): number {
    return this.playT;
  }

  public newestTime(): number {
    return this.lastStep >= 0 ? this.lastStep * NET_STEP_DT : 0;
  }

  public hasSlot(slot: number): boolean {
    const b = this.tracks.get(slot);
    return Boolean(b && b.length > 0);
  }

  public sample(slot: number): RemotePose | null {
    const buf = this.tracks.get(slot);
    if (!buf || buf.length === 0 || this.playT < 0) return null;
    const t = this.playT;
    const n = buf.length;
    let raw: RemotePose;
    let teleport = false;

    const toPose = (s: Sample, mode: RemotePose['mode']): RemotePose => ({
      x: s.x, y: s.y, z: s.z, yaw: s.yaw, vx: s.vx, vy: s.vy, vz: s.vz, yawVel: s.yawVel,
      speed: s.speed, steer: s.steer, pitch: s.pitch, roll: s.roll, susp: s.susp, slip: s.slip,
      grounded: (s.flags & NF_GROUNDED) !== 0,
      drifting: (s.flags & NF_DRIFTING) !== 0,
      onShortcut: (s.flags & NF_SHORTCUT) !== 0,
      sampleHint: s.sampleHint,
      flags: s.flags, mode, extrapSec: 0,
    });

    const last = buf[n - 1];
    if (n === 1 || t <= buf[0].t) {
      raw = toPose(buf[0], t > buf[0].t ? 'hold' : 'interp');
      if (n === 1) raw.mode = 'hold';
    } else if (t >= last.t) {
      const ex = Math.min(t - last.t, MAX_EXTRAP_SEC);
      const k = 1.3;
      const eff = (1 - Math.exp(-k * ex)) / k;
      raw = toPose(last, ex > 0.0005 ? 'extrap' : 'interp');
      if ((last.flags & NF_DESTROYED) === 0 && (last.flags & NF_FINISHED) === 0) {
        const grounded = (last.flags & NF_GROUNDED) !== 0;
        const clampedYawVel = Math.max(-2.6, Math.min(2.6, last.yawVel));
        const dYaw = grounded ? clampedYawVel * eff * 0.65 : last.yawVel * eff;
        if (grounded && Math.abs(dYaw) > 1e-4) {
          const midYaw = dYaw * 0.5;
          const mcs = Math.cos(midYaw);
          const msn = Math.sin(midYaw);
          raw.x = last.x + (last.vx * mcs + last.vz * msn) * eff;
          raw.z = last.z + (-last.vx * msn + last.vz * mcs) * eff;
          const fcs = Math.cos(dYaw);
          const fsn = Math.sin(dYaw);
          raw.vx = last.vx * fcs + last.vz * fsn;
          raw.vz = -last.vx * fsn + last.vz * fcs;
        } else {
          raw.x = last.x + last.vx * eff;
          raw.z = last.z + last.vz * eff;
        }
        if (!grounded) raw.y = last.y + last.vy * eff;
        raw.yaw = wrapAngle(last.yaw + dYaw);
      }
      raw.extrapSec = t - last.t;
      if (t - last.t > MAX_EXTRAP_SEC) raw.mode = 'hold';
    } else {
      let i = n - 2;
      while (i > 0 && buf[i].t > t) i--;
      const a = buf[i];
      const b = buf[i + 1];
      const h = Math.max(1e-4, b.t - a.t);
      const u = Math.max(0, Math.min(1, (t - a.t) / h));
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist > TELEPORT_DIST || ((a.flags ^ b.flags) & NF_DESTROYED) !== 0) {
        raw = toPose(u < 1 ? a : b, 'interp');
        teleport = true;
      } else {
        const lerp = (p: number, q: number) => p + (q - p) * u;
        const vDot = a.vx * b.vx + a.vz * b.vz;
        const dv = Math.hypot(b.vx - a.vx, b.vz - a.vz);
        const useLinear = h > 0.14 || vDot < 0 || dv > 14;
        let x: number;
        let z: number;
        if (useLinear) {
          x = lerp(a.x, b.x);
          z = lerp(a.z, b.z);
        } else {
          const u2 = u * u;
          const u3 = u2 * u;
          const h00 = 2 * u3 - 3 * u2 + 1;
          const h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2;
          const h11 = u3 - u2;
          x = h00 * a.x + h10 * a.vx * h + h01 * b.x + h11 * b.vx * h;
          z = h00 * a.z + h10 * a.vz * h + h01 * b.z + h11 * b.vz * h;
        }
        const pickFlags = u < 0.5 ? a.flags : b.flags;
        raw = {
          x, z,
          y: lerp(a.y, b.y),
          yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * u),
          vx: lerp(a.vx, b.vx),
          vy: lerp(a.vy, b.vy),
          vz: lerp(a.vz, b.vz),
          yawVel: lerp(a.yawVel, b.yawVel),
          speed: lerp(a.speed, b.speed),
          steer: lerp(a.steer, b.steer),
          pitch: lerp(a.pitch, b.pitch),
          roll: lerp(a.roll, b.roll),
          susp: lerp(a.susp, b.susp),
          slip: lerp(a.slip, b.slip),
          grounded: (pickFlags & NF_GROUNDED) !== 0,
          drifting: (pickFlags & NF_DRIFTING) !== 0,
          onShortcut: (pickFlags & NF_SHORTCUT) !== 0,
          sampleHint: u < 0.5 ? a.sampleHint : b.sampleHint,
          flags: pickFlags,
          mode: 'interp',
          extrapSec: 0,
        };
      }
    }

    let st = this.states.get(slot);
    if (!st) {
      st = { lastOut: null, lastMode: raw.mode, cx: 0, cy: 0, cz: 0, cyaw: 0 };
      this.states.set(slot, st);
    }
    if (teleport) {
      st.cx = st.cy = st.cz = st.cyaw = 0;
    } else if (st.lastOut) {
      const wasAhead = st.lastMode !== 'interp';
      if ((wasAhead && raw.mode === 'interp') || this.resynced) {
        const dx = st.lastOut.x - raw.x;
        const dz = st.lastOut.z - raw.z;
        if (Math.hypot(dx, dz) < 10) {
          st.cx = dx;
          st.cy = st.lastOut.y - raw.y;
          st.cz = dz;
          st.cyaw = wrapAngle(st.lastOut.yaw - raw.yaw);
        } else {
          st.cx = st.cy = st.cz = st.cyaw = 0;
        }
      }
    }
    const out: RemotePose = {
      ...raw,
      x: raw.x + st.cx,
      y: raw.y + st.cy,
      z: raw.z + st.cz,
      yaw: wrapAngle(raw.yaw + st.cyaw),
    };
    st.lastOut = { x: out.x, y: out.y, z: out.z, yaw: out.yaw };
    st.lastMode = raw.mode;
    return out;
  }

  /** Call after sampling every slot for this frame. */
  public endFrame(): void {
    this.resynced = false;
  }

  public sampleProjectile(id: number): { x: number; y: number; z: number; yaw: number } | null {
    const buf = this.projTracks.get(id);
    if (!buf || buf.length === 0 || this.playT < 0) return null;
    const t = this.playT;
    const n = buf.length;
    const last = buf[n - 1];
    if (n === 1 || t <= buf[0].t) return { x: buf[0].x, y: buf[0].y, z: buf[0].z, yaw: buf[0].yaw };
    if (t >= last.t) {
      const ex = Math.min(0.18, t - last.t);
      return {
        x: last.x + Math.sin(last.yaw) * last.speed * ex,
        y: last.y,
        z: last.z + Math.cos(last.yaw) * last.speed * ex,
        yaw: last.yaw,
      };
    }
    let i = n - 2;
    while (i > 0 && buf[i].t > t) i--;
    const a = buf[i];
    const b = buf[i + 1];
    const u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-4, b.t - a.t)));
    return {
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      z: a.z + (b.z - a.z) * u,
      yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * u),
    };
  }

  /**
   * Sample or track-extrapolate a projectile onto a specific sim-time clock (e.g. `predictor.renderTime`
   * for projectiles launched by the local car, preventing the ~300ms visual lag behind the car bumper).
   */
  public sampleProjectileAt(
    id: number,
    targetTimeSec: number,
  ): { x: number; y: number; z: number; yaw: number; speed: number } | null {
    const buf = this.projTracks.get(id);
    if (!buf || buf.length === 0) return null;
    const n = buf.length;
    const first = buf[0];
    const last = buf[n - 1];
    if (targetTimeSec <= first.t) {
      return { x: first.x, y: first.y, z: first.z, yaw: first.yaw, speed: first.speed };
    }
    if (targetTimeSec >= last.t) {
      const ex = Math.min(0.45, Math.max(0, targetTimeSec - last.t));
      const prevProj = projectToCircuit(last.x, last.z);
      const heightOff = Math.max(0.45, Math.min(4.5, last.y - prevProj.groundY));
      const trackYaw = Math.atan2(prevProj.sample.dir.x, prevProj.sample.dir.z);
      const yawDelta = wrapAngle(trackYaw - last.yaw);
      const steeredYaw =
        Math.abs(yawDelta) < 0.85
          ? wrapAngle(last.yaw + yawDelta * Math.min(0.65, ex * 2.2))
          : last.yaw;
      const moveYaw = wrapAngle(last.yaw + wrapAngle(steeredYaw - last.yaw) * 0.5);
      let px = last.x + Math.sin(moveYaw) * last.speed * ex;
      let pz = last.z + Math.cos(moveYaw) * last.speed * ex;
      const proj = projectToCircuit(px, pz, prevProj.onShortcut, prevProj.sample.idx);
      const maxLat = Math.max(1.2, proj.halfWidth - 0.85);
      if (proj.absLateral > maxLat) {
        const sign = proj.signedLateral >= 0 ? 1 : -1;
        px = proj.sample.pos.x + proj.sample.right.x * sign * maxLat;
        pz = proj.sample.pos.z + proj.sample.right.z * sign * maxLat;
      }
      const py = proj.groundY + heightOff;
      return { x: px, y: py, z: pz, yaw: steeredYaw, speed: last.speed };
    }
    let i = n - 2;
    while (i > 0 && buf[i].t > targetTimeSec) i--;
    const a = buf[i];
    const b = buf[i + 1];
    const u = Math.max(0, Math.min(1, (targetTimeSec - a.t) / Math.max(1e-4, b.t - a.t)));
    return {
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      z: a.z + (b.z - a.z) * u,
      yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * u),
      speed: a.speed + (b.speed - a.speed) * u,
    };
  }
}

// -----------------------------------------------------------------------------
// Client-side prediction + server reconciliation (tick addressed)
// -----------------------------------------------------------------------------
//
// Every predicted step has a *tick* = the server sim step it will be executed at. The client
// keeps its prediction `lead` steps ahead of the server so that each input arrives just
// before its step runs. Server frames say "state after step S": the client replays every
// input with tick > S on top of it, which reproduces the current prediction exactly unless
// something the client cannot know (a collision, a missile hit, ...) happened.

interface HistEntry {
  tick: number;
  moveX: number;
  moveZ: number;
  useItem: boolean;
  useItem2: boolean;
  boostTurbo?: boolean;
  finished: boolean;
}

export interface PredPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  pitch: number;
  roll: number;
  suspPos: number;
  slipRatio: number;
}

export interface ReconcileContext {
  carConfig: CarConfig;
  finished: boolean;
  respawn: boolean;
  impact: boolean;
  nowMs: number;
}

const HARD_SNAP_DIST = 10;
const MAX_HISTORY = 240;
const MIN_TARGET_DEPTH = 2;
const MAX_TARGET_DEPTH = 12;

export interface PredLocalImpact {
  kind: 'wall' | 'car' | 'jump' | 'land' | 'turbo';
  intensity: number;
  pos: { x: number; y: number; z: number };
  slot?: number;
}

export interface RemoteRenderPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steer: number;
  pitch: number;
  roll: number;
  susp: number;
  slip: number;
  grounded: boolean;
  drifting: boolean;
  onShortcut: boolean;
  sampleHint: number;
  mode: 'interp' | 'extrap' | 'hold';
}

interface PredRemoteCar extends RemoteCarProxyState {
  slot: number;
  vy: number;
  ageSec: number;
  steer: number;
  pitch: number;
  roll: number;
  susp: number;
  slip: number;
  drifting: boolean;
  prevX: number;
  prevY: number;
  prevZ: number;
  prevYaw: number;
  errX: number;
  errY: number;
  errZ: number;
  errYaw: number;
}

export class CarPredictor {
  public state: CarKinematicsState | null = null;
  /** Tick of the most recently predicted step. */
  public seq = 0;
  public ackSeq = 0;
  public rttSec = 0.08;
  public timeScale = 1;
  public targetDepth = 3;
  public errX = 0;
  public errY = 0;
  public errZ = 0;
  public errYaw = 0;
  public stats = {
    reconciles: 0,
    corrections: 0,
    hardSnaps: 0,
    maxCorrection: 0,
    lastCorrection: 0,
    lateInputs: 0,
  };

  private prev: PredPose | null = null;
  private history: HistEntry[] = [];
  private acc = 0;
  private sentAt = new Map<number, number>();
  private depthEma = 3;
  private scaleCmd = 1;
  private lastLateCount = -1;
  private lateEpisodes: number[] = [];
  private lastServerStep = 0;
  private carConfigsBySlot = new Map<number, CarConfig>();
  private remoteCars: PredRemoteCar[] = [];
  private predRemotes: PredRemoteCar[] = [];
  private localImpacts: PredLocalImpact[] = [];
  private pendingBoostSlots: [boolean, boolean] = [false, false];
  private lastOilSpinTimer = 0;
  private lastOilSpinDir: -1 | 1 = 1;

  public get active(): boolean {
    return this.state !== null;
  }

  public get unackedCount(): number {
    return this.history.length;
  }

  public get serverStep(): number {
    return this.lastServerStep;
  }

  public get renderTime(): number {
    return (this.seq - 1 + Math.min(1, Math.max(0, this.acc / NET_STEP_DT))) * CAR_FIXED_DT;
  }

  public setSlotCarConfig(slot: number, cfg: CarConfig): void {
    this.carConfigsBySlot.set(slot, cfg);
  }

  public queueOptimisticTurbo(slot: 1 | 2): void {
    this.pendingBoostSlots[slot - 1] = true;
    const s = this.state;
    if (!s) return;
    const spec = getCarPhysicsSpec(s.carConfig.modelId);
    s.turboTimer = Math.max(s.turboTimer, 3.2);
    s.speed = Math.max(s.speed, spec.topSpeedMs + 9.0);
    s.vx = Math.sin(s.yaw) * s.speed;
    s.vz = Math.cos(s.yaw) * s.speed;
  }

  public syncServerOilSpin(timer: number | undefined, dir: number | undefined): void {
    if ((timer ?? 0) > 0) {
      this.lastOilSpinTimer = timer!;
      this.lastOilSpinDir = dir === -1 ? -1 : 1;
      if (this.state) {
        this.state.oilSpinTimer = Math.max(this.state.oilSpinTimer ?? 0, timer!);
        this.state.oilSpinDir = this.lastOilSpinDir;
      }
    } else {
      this.lastOilSpinTimer = 0;
    }
  }

  public deactivate(): void {
    this.state = null;
    this.prev = null;
    this.history = [];
    this.remoteCars = [];
    this.predRemotes = [];
    this.localImpacts = [];
    this.pendingBoostSlots = [false, false];
    this.lastOilSpinTimer = 0;
    this.acc = 0;
    this.errX = this.errY = this.errZ = this.errYaw = 0;
    this.timeScale = 1;
    this.scaleCmd = 1;
  }

  public drainLocalImpacts(): PredLocalImpact[] {
    if (this.localImpacts.length === 0) return [];
    const out = this.localImpacts;
    this.localImpacts = [];
    return out;
  }

  private syncRemoteCars(frame: NetFrame, localSlot: number): void {
    const next: PredRemoteCar[] = [];
    for (const c of frame.cars) {
      if (c.slot === localSlot) continue;
      if ((c.flags & (NF_DESTROYED | NF_FINISHED)) !== 0) continue;
      next.push({
        slot: c.slot,
        carConfig: this.carConfigsBySlot.get(c.slot) ?? DEFAULT_CAR_CONFIG,
        pos: { x: c.x, y: c.y, z: c.z },
        vx: c.vx,
        vy: c.vy,
        vz: c.vz,
        yaw: c.yaw,
        yawVel: c.yawVel,
        speed: c.speed,
        suspVel: c.suspVel,
        onShortcut: (c.flags & NF_SHORTCUT) !== 0,
        sampleHint: c.sampleHint,
        grounded: (c.flags & NF_GROUNDED) !== 0,
        ageSec: 0,
        steer: c.steer,
        pitch: c.pitch,
        roll: c.roll,
        susp: c.susp,
        slip: c.slip,
        drifting: (c.flags & NF_DRIFTING) !== 0,
        prevX: c.x,
        prevY: c.y,
        prevZ: c.z,
        prevYaw: c.yaw,
        errX: 0,
        errY: 0,
        errZ: 0,
        errYaw: 0,
      });
    }
    this.remoteCars = next;
  }

  private cloneRemoteCars(): PredRemoteCar[] {
    return this.remoteCars.map((r) => ({ ...r, pos: { ...r.pos } }));
  }

  public setMeasuredRtt(rttMs: number): void {
    if (!Number.isFinite(rttMs) || rttMs <= 0) return;
    const sec = Math.max(0.03, Math.min(0.55, rttMs / 1000));
    if (this.stats.reconciles === 0) {
      this.rttSec = sec;
    } else {
      this.rttSec = this.rttSec * 0.85 + sec * 0.15;
    }
  }

  /** Steps the prediction must run ahead of the latest server frame so inputs arrive in time. */
  public desiredLeadSteps(): number {
    const margin = this.targetDepth * NET_STEP_DT;
    return Math.max(4, Math.min(42, Math.ceil((this.rttSec + margin) / NET_STEP_DT)));
  }

  /** (Re)anchor the prediction on authoritative state and pre-run the input lead. */
  public init(
    frame: NetFrame,
    net: NetCarState,
    carConfig: CarConfig,
    finished: boolean,
    mx: number,
    mz: number,
    nowMs: number,
  ): void {
    this.carConfigsBySlot.set(net.slot, carConfig);
    this.syncRemoteCars(frame, net.slot);
    this.predRemotes = this.cloneRemoteCars();
    this.state = netCarToKinematics(net, carConfig);
    this.history = [];
    this.pendingBoostSlots = [false, false];
    this.acc = 0;
    this.errX = this.errY = this.errZ = this.errYaw = 0;
    this.lastServerStep = frame.simStep;
    this.depthEma = this.targetDepth;
    // Ticks must stay strictly increasing for the server's duplicate filter
    this.seq = Math.max(this.seq, frame.simStep);
    const lead = this.desiredLeadSteps();
    const target = frame.simStep + lead;
    while (this.seq < target) this.stepOnce(mx, mz, false, false, finished, nowMs);
    this.syncPrev();
  }

  private syncPrev(): void {
    const s = this.state;
    if (!s) {
      this.prev = null;
      return;
    }
    this.prev = {
      x: s.pos.x, y: s.pos.y, z: s.pos.z, yaw: s.yaw, speed: s.speed,
      steerAngle: s.steerAngle, pitch: s.pitch, roll: s.roll, suspPos: s.suspPos, slipRatio: s.slipRatio,
    };
    for (const r of this.predRemotes) {
      r.prevX = r.pos.x;
      r.prevY = r.pos.y;
      r.prevZ = r.pos.z;
      r.prevYaw = r.yaw;
    }
  }

  private stepPredRemotesAndCollide(
    car: CarKinematicsState,
    remotes: PredRemoteCar[],
    dt: number,
  ): { impactMag: number; contactPos: { x: number; y: number; z: number }; slot: number } | null {
    if (remotes.length === 0) return null;
    for (const r of remotes) {
      r.prevX = r.pos.x;
      r.prevY = r.pos.y;
      r.prevZ = r.pos.z;
      r.prevYaw = r.yaw;
      if (r.ageSec < 0.80) {
        r.ageSec += dt;
        const dYaw = Math.max(-2.6, Math.min(2.6, r.yawVel)) * dt * 0.65;
        if (Math.abs(dYaw) > 1e-5 && r.grounded) {
          const cs = Math.cos(dYaw);
          const sn = Math.sin(dYaw);
          const nvx = r.vx * cs + r.vz * sn;
          const nvz = -r.vx * sn + r.vz * cs;
          r.vx = nvx;
          r.vz = nvz;
          r.yaw = wrapAngle(r.yaw + dYaw);
        }
        if (r.grounded) {
          r.yawVel *= Math.exp(-1.5 * dt);
        }
        if (r.ageSec > 0.45) {
          const damp = Math.exp(-1.8 * dt);
          r.vx *= damp;
          r.vz *= damp;
        }
        r.pos.x += r.vx * dt;
        r.pos.z += r.vz * dt;
        if (!r.grounded) {
          r.vy -= 24 * dt;
          r.pos.y += r.vy * dt;
        }
        clampCarToTrackBounds(r);
        const proj = projectToCircuit(r.pos.x, r.pos.z, r.onShortcut, r.sampleHint);
        r.onShortcut = proj.onShortcut;
        r.sampleHint = proj.sample.idx;
        const rampSample = sampleRampFloorAt(r.pos.x, r.pos.z, r.pos.y, r.vy);
        const floorY = rampSample.onRamp ? Math.max(proj.groundY, rampSample.floorY) : proj.groundY;
        if (r.grounded || r.pos.y <= floorY + 0.08) {
          r.pos.y = floorY + 0.08;
          r.vy = 0;
          r.grounded = true;
        }
        r.speed = r.vx * Math.sin(r.yaw) + r.vz * Math.cos(r.yaw);
      }
    }
    let bestImpact: { impactMag: number; contactPos: { x: number; y: number; z: number }; slot: number } | null = null;
    for (let pass = 0; pass < 2; pass++) {
      for (const r of remotes) {
        const res = resolveCarBodyPair(car, r);
        if (res.collided && (!bestImpact || res.impactMag > bestImpact.impactMag)) {
          bestImpact = { impactMag: res.impactMag, contactPos: res.contactPos, slot: r.slot };
        }
      }
      for (let i = 0; i < remotes.length; i++) {
        for (let j = i + 1; j < remotes.length; j++) {
          resolveCarBodyPair(remotes[i], remotes[j]);
        }
      }
    }
    for (const r of remotes) {
      clampCarToTrackBounds(r);
    }
    return bestImpact;
  }

  private applyStep(
    s: CarKinematicsState,
    h: HistEntry,
    remotes: PredRemoteCar[],
    collectImpacts = false,
  ): void {
    s.turboTimer = Math.max(0, s.turboTimer - NET_STEP_DT);
    s.slowTimer = Math.max(0, s.slowTimer - NET_STEP_DT);
    s.oilSpinTimer = Math.max(0, (s.oilSpinTimer ?? 0) - NET_STEP_DT);
    if (h.boostTurbo) {
      const spec = getCarPhysicsSpec(s.carConfig.modelId);
      s.turboTimer = 3.2;
      s.speed = Math.max(s.speed, spec.topSpeedMs + 9.0);
      s.vx = Math.sin(s.yaw) * s.speed;
      s.vz = Math.cos(s.yaw) * s.speed;
    }
    const kin = stepCarPhysicsKinematics(
      s,
      { moveX: h.moveX, moveZ: h.moveZ } as PlayerInput,
      NET_STEP_DT,
      h.finished,
    );
    let carCol: { impactMag: number; contactPos: { x: number; y: number; z: number }; slot: number } | null = null;
    if (!h.finished) {
      carCol = this.stepPredRemotesAndCollide(s, remotes, NET_STEP_DT);
    } else {
      for (const r of remotes) {
        r.prevX = r.pos.x;
        r.prevY = r.pos.y;
        r.prevZ = r.pos.z;
        r.prevYaw = r.yaw;
      }
    }
    if (!collectImpacts || h.finished) return;
    if (kin.wallImpactSpeed > 5.5) {
      this.localImpacts.push({ kind: 'wall', intensity: kin.wallImpactSpeed, pos: { ...s.pos } });
    }
    if (carCol && carCol.impactMag > 2.2) {
      this.localImpacts.push({
        kind: 'car',
        intensity: carCol.impactMag,
        pos: carCol.contactPos,
        slot: carCol.slot,
      });
    }
    if (kin.launchedFromRamp) {
      this.localImpacts.push({ kind: 'jump', intensity: 1, pos: { ...s.pos } });
    }
    if (kin.landedImpact > 3.5) {
      this.localImpacts.push({ kind: 'land', intensity: kin.landedImpact, pos: { ...s.pos } });
    }
    if (kin.hitBoostPad) {
      this.localImpacts.push({ kind: 'turbo', intensity: 1, pos: { ...s.pos } });
    }
  }

  public stepOnce(
    mx: number,
    mz: number,
    useItem: boolean,
    useItem2: boolean,
    finished: boolean,
    nowMs: number,
  ): void {
    const s = this.state;
    if (!s) return;
    this.syncPrev();
    this.seq += 1;
    let boostTurbo = false;
    if (useItem && this.pendingBoostSlots[0]) {
      this.pendingBoostSlots[0] = false;
      boostTurbo = true;
    }
    if (useItem2 && this.pendingBoostSlots[1]) {
      this.pendingBoostSlots[1] = false;
      boostTurbo = true;
    }
    const h: HistEntry = {
      tick: this.seq,
      moveX: quantizeAxis(mx),
      moveZ: quantizeAxis(mz),
      useItem,
      useItem2,
      ...(boostTurbo ? { boostTurbo: true } : {}),
      finished,
    };
    this.applyStep(s, h, this.predRemotes, true);
    this.history.push(h);
    this.sentAt.set(this.seq, nowMs);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    if (this.sentAt.size > 600) {
      const k = this.sentAt.keys().next().value;
      if (k !== undefined) this.sentAt.delete(k);
    }
  }

  /** Advance prediction by `dt` seconds of real time. Returns the number of steps executed. */
  public advance(
    dt: number,
    mx: number,
    mz: number,
    takeUseItem: () => boolean,
    takeUseItem2: () => boolean,
    finished: boolean,
    nowMs: number,
  ): number {
    if (!this.state) return 0;
    this.acc = Math.min(NET_STEP_DT * 18, this.acc + dt * this.timeScale);
    let n = 0;
    while (this.acc >= NET_STEP_DT) {
      this.stepOnce(mx, mz, takeUseItem(), takeUseItem2(), finished, nowMs);
      this.acc -= NET_STEP_DT;
      n += 1;
    }
    const errMag = Math.hypot(this.errX, this.errZ);
    const decayRate = errMag > 0.35 ? 18 : 10;
    const k = Math.exp(-decayRate * dt);
    this.errX *= k;
    this.errY *= k;
    this.errZ *= k;
    this.errYaw *= k;
    if (Math.abs(this.errX) < 1e-4) this.errX = 0;
    if (Math.abs(this.errY) < 1e-4) this.errY = 0;
    if (Math.abs(this.errZ) < 1e-4) this.errZ = 0;
    if (Math.abs(this.errYaw) < 1e-4) this.errYaw = 0;
    for (const r of this.predRemotes) {
      const rErrMag = Math.hypot(r.errX, r.errZ);
      const rRate = rErrMag > 0.45 ? 14 : 9;
      const rk = Math.exp(-rRate * dt);
      r.errX *= rk;
      r.errY *= rk;
      r.errZ *= rk;
      r.errYaw *= rk;
      if (Math.abs(r.errX) < 1e-4) r.errX = 0;
      if (Math.abs(r.errY) < 1e-4) r.errY = 0;
      if (Math.abs(r.errZ) < 1e-4) r.errZ = 0;
      if (Math.abs(r.errYaw) < 1e-4) r.errYaw = 0;
    }
    return n;
  }

  /** Not-yet-confirmed inputs, oldest first. Re-sent in every packet: redundancy against loss. */
  public pendingSteps(max = 24): PlayerInputStep[] {
    const from = Math.max(0, this.history.length - max);
    const out: PlayerInputStep[] = [];
    for (let i = from; i < this.history.length; i++) {
      const h = this.history[i];
      out.push({
        seq: h.tick,
        moveX: h.moveX,
        moveZ: h.moveZ,
        ...(h.useItem ? { useItem: true } : {}),
        ...(h.useItem2 ? { useItem2: true } : {}),
      });
    }
    return out;
  }

  public getRenderPose(includeErr = true): PredPose | null {
    const s = this.state;
    if (!s) return null;
    const p = this.prev;
    const ex = includeErr ? this.errX : 0;
    const ey = includeErr ? this.errY : 0;
    const ez = includeErr ? this.errZ : 0;
    const eyaw = includeErr ? this.errYaw : 0;
    const a = p ? Math.max(0, Math.min(1, this.acc / NET_STEP_DT)) : 1;
    if (!p || a >= 0.9999) {
      return {
        x: s.pos.x + ex, y: s.pos.y + ey, z: s.pos.z + ez, yaw: wrapAngle(s.yaw + eyaw),
        speed: s.speed, steerAngle: s.steerAngle, pitch: s.pitch, roll: s.roll,
        suspPos: s.suspPos, slipRatio: s.slipRatio,
      };
    }
    const dyaw = wrapAngle(s.yaw - p.yaw);
    return {
      x: p.x + (s.pos.x - p.x) * a + ex,
      y: p.y + (s.pos.y - p.y) * a + ey,
      z: p.z + (s.pos.z - p.z) * a + ez,
      yaw: wrapAngle(p.yaw + dyaw * a + eyaw),
      speed: p.speed + (s.speed - p.speed) * a,
      steerAngle: p.steerAngle + (s.steerAngle - p.steerAngle) * a,
      pitch: p.pitch + (s.pitch - p.pitch) * a,
      roll: p.roll + (s.roll - p.roll) * a,
      suspPos: p.suspPos + (s.suspPos - p.suspPos) * a,
      slipRatio: p.slipRatio + (s.slipRatio - p.slipRatio) * a,
    };
  }

  private samplePredRemote(r: PredRemoteCar, includeErr: boolean): RemoteRenderPose {
    const a = Math.max(0, Math.min(1, this.acc / NET_STEP_DT));
    const ex = includeErr ? r.errX : 0;
    const ey = includeErr ? r.errY : 0;
    const ez = includeErr ? r.errZ : 0;
    const eyaw = includeErr ? r.errYaw : 0;
    const dyaw = wrapAngle(r.yaw - r.prevYaw);
    return {
      x: r.prevX + (r.pos.x - r.prevX) * a + ex,
      y: r.prevY + (r.pos.y - r.prevY) * a + ey,
      z: r.prevZ + (r.pos.z - r.prevZ) * a + ez,
      yaw: wrapAngle(r.prevYaw + dyaw * a + eyaw),
      speed: r.speed,
      steer: r.steer,
      pitch: r.pitch,
      roll: r.roll,
      susp: r.susp,
      slip: r.slip,
      grounded: r.grounded,
      drifting: r.drifting,
      onShortcut: r.onShortcut,
      sampleHint: r.sampleHint,
      mode: 'interp',
    };
  }

  public getRemoteRenderPose(slot: number, includeErr = true): RemoteRenderPose | null {
    if (!this.state) return null;
    for (const r of this.predRemotes) {
      if (r.slot === slot) return this.samplePredRemote(r, includeErr);
    }
    return null;
  }

  /**
   * Server reconciliation. `me` is the authoritative state of the local car after sim step
   * `frame.simStep`. Replaying every input with tick > simStep on top of it yields what the
   * client *should* currently show; any difference to the prediction is absorbed into a
   * decaying visual offset, never into a visible jump.
   */
  public reconcile(frame: NetFrame, me: NetCarState, ctx: ReconcileContext): void {
    const S = frame.simStep;
    this.lastServerStep = S;
    this.carConfigsBySlot.set(me.slot, ctx.carConfig);
    this.syncRemoteCars(frame, me.slot);

    // RTT from tick round trip: the frame for step S arrives (RTT + queue margin) after tick S was generated
    const t0 = this.sentAt.get(S);
    if (t0 !== undefined && S > this.ackSeq) {
      const sample = (ctx.nowMs - t0) / 1000 - frame.queueDepth * NET_STEP_DT;
      this.rttSec = this.rttSec * 0.9 + Math.min(0.6, Math.max(0.01, sample)) * 0.1;
    }
    if (S > this.ackSeq) this.ackSeq = S;
    for (const k of this.sentAt.keys()) if (k <= S) this.sentAt.delete(k);
    while (this.history.length > 0 && this.history[0].tick <= S) this.history.shift();

    this.updateLeadControl(frame, ctx.nowMs);

    const s = this.state;
    if (!s) return;
    this.stats.reconciles += 1;

    const beforeRemoteBySlot = new Map<number, RemoteRenderPose>();
    for (const r of this.predRemotes) {
      beforeRemoteBySlot.set(r.slot, this.samplePredRemote(r, true));
    }

    const expected = netCarToKinematics(me, ctx.carConfig);
    if ((me.flags & NF_OIL_SPIN) !== 0) {
      expected.oilSpinTimer = Math.max(0.25, this.lastOilSpinTimer);
      expected.oilSpinDir = this.lastOilSpinDir;
    } else {
      expected.oilSpinTimer = 0;
      this.lastOilSpinTimer = 0;
    }
    const replayRemotes = this.cloneRemoteCars();
    for (const h of this.history) this.applyStep(expected, h, replayRemotes);
    if ((this.pendingBoostSlots[0] || this.pendingBoostSlots[1]) && expected.turboTimer < 2.8) {
      const spec = getCarPhysicsSpec(expected.carConfig.modelId);
      expected.turboTimer = 3.2;
      expected.speed = Math.max(expected.speed, spec.topSpeedMs + 9.0);
      expected.vx = Math.sin(expected.yaw) * expected.speed;
      expected.vz = Math.cos(expected.yaw) * expected.speed;
    }
    for (const r of replayRemotes) {
      const prevPose = beforeRemoteBySlot.get(r.slot);
      if (!prevPose || ctx.respawn || ctx.finished) continue;
      const afterPose = this.samplePredRemote(r, false);
      const rdx = prevPose.x - afterPose.x;
      const rdy = prevPose.y - afterPose.y;
      const rdz = prevPose.z - afterPose.z;
      const rdyaw = wrapAngle(prevPose.yaw - afterPose.yaw);
      if (Math.hypot(rdx, rdz) <= 7.5) {
        r.errX = rdx;
        r.errY = rdy;
        r.errZ = rdz;
        r.errYaw = rdyaw;
      }
    }
    this.predRemotes = replayRemotes;

    const dx = expected.pos.x - s.pos.x;
    const dy = expected.pos.y - s.pos.y;
    const dz = expected.pos.z - s.pos.z;
    const dyaw = wrapAngle(expected.yaw - s.yaw);
    const dist = Math.hypot(dx, dz);

    const hard = ctx.respawn || ctx.finished || dist > HARD_SNAP_DIST;
    if (!hard && dist < 0.003 && Math.abs(dy) < 0.01 && Math.abs(dyaw) < 0.002) {
      // Deterministic agreement: adopt authoritative state timers/kinematics silently
      s.turboTimer = expected.turboTimer;
      s.slowTimer = expected.slowTimer;
      s.oilSpinTimer = expected.oilSpinTimer;
      s.oilSpinDir = expected.oilSpinDir;
      s.gear = expected.gear;
      s.gearShiftTimer = expected.gearShiftTimer;
      s.sampleHint = expected.sampleHint;
      s.onShortcut = expected.onShortcut;
      s.drifting = expected.drifting;
      s.velY = expected.velY;
      s.steerAngle = expected.steerAngle;
      s.suspVel = expected.suspVel;
      s.yawVel = expected.yawVel;
      return;
    }

    const before = hard ? null : this.getRenderPose(true);
    this.state = expected;
    if (this.prev) {
      this.prev.x += dx;
      this.prev.y += dy;
      this.prev.z += dz;
      this.prev.yaw = wrapAngle(this.prev.yaw + dyaw);
    }
    if (hard || !before) {
      this.syncPrev();
      this.errX = this.errY = this.errZ = this.errYaw = 0;
      this.stats.hardSnaps += 1;
      return;
    }
    const after = this.getRenderPose(false)!;
    this.errX = before.x - after.x;
    this.errY = before.y - after.y;
    this.errZ = before.z - after.z;
    this.errYaw = wrapAngle(before.yaw - after.yaw);
    if (Math.hypot(this.errX, this.errZ) > 6) {
      this.errX = this.errY = this.errZ = this.errYaw = 0;
    }
    this.stats.corrections += 1;
    this.stats.lastCorrection = dist;
    if (dist > this.stats.maxCorrection) this.stats.maxCorrection = dist;
  }

  /** True when the prediction fell behind the server (tab was suspended): must re-init. */
  public isBehindServer(): boolean {
    return this.state !== null && this.seq <= this.lastServerStep;
  }

  /**
   * Keeps the server-side input margin (queueDepth) near `targetDepth`:
   *  - a gentle, continuous clock trim of at most +-1.5 % (3 % while far from the target),
   *    slew-limited and with a dead band, so it can never be perceived as stutter;
   *  - inputs reported late by the server mean the link is unstable: the target margin grows
   *    with the number of recent late episodes (adaptive jitter buffer on the input path) and
   *    shrinks again after calm periods to keep input latency minimal.
   * A single TCP stall is *not* answered by jumping the clock: the stall is transient and the
   * margin is unchanged once the burst has been delivered.
   */
  private updateLeadControl(frame: NetFrame, nowMs: number): void {
    this.depthEma += (frame.queueDepth - this.depthEma) * 0.12;

    if (this.lastLateCount < 0) this.lastLateCount = frame.lateCount;
    const newLate = (frame.lateCount - this.lastLateCount + 256) & 0xff;
    this.lastLateCount = frame.lateCount;
    if (newLate > 0 && newLate < 128) {
      this.stats.lateInputs += newLate;
      this.lateEpisodes.push(nowMs);
    }
    while (this.lateEpisodes.length > 0 && nowMs - this.lateEpisodes[0] > 8000) this.lateEpisodes.shift();
    this.targetDepth = Math.min(MAX_TARGET_DEPTH, MIN_TARGET_DEPTH + 1 + Math.floor(this.lateEpisodes.length / 2));

    const e = this.depthEma - this.targetDepth;
    let cmd = 1;
    if (Math.abs(e) > 0.8) {
      const lim = Math.abs(e) > 3 ? 0.03 : 0.015;
      cmd = 1 - Math.max(-lim, Math.min(lim, e * 0.01));
    }
    const slew = 0.002;
    this.scaleCmd += Math.max(-slew, Math.min(slew, cmd - this.scaleCmd));
    this.timeScale = this.scaleCmd;
  }
}
