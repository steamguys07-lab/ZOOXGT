import {
  CIRCUIT_ALT_MERGE_MAIN_IDX,
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_ALT_SPLIT_MAIN_IDX,
  CIRCUIT_BOOST_PADS,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_FORK_CONNECTORS,
  CIRCUIT_ITEM_BOXES,
  CIRCUIT_OBSTACLES,
  CIRCUIT_POINT_TO_POINT,
  CIRCUIT_RAMPS,
  CIRCUIT_SAMPLES,
  CIRCUIT_TOTAL_LENGTH,
  getFinishParkingSlot,
  getObstaclePropPos,
  getStartGridSlot,
  isForkJunctionOpen,
  junctionScale,
  normalizeCircuitTrackId,
  projectToCircuit,
  projectToOtherBranch,
  sampleCircuitSurface,
  setCircuitTrack,
} from './trackMap.ts';

// Densita' campioni della pista: l'IA e' tarata su ~13 m per campione, quindi scala le distanze di look-ahead.
function aiLookScale(): number {
  return junctionScale();
}
import type {
  BotDifficulty,
  CarBombKind,
  CarBombState,
  CarChaosMatchState,
  CarChaosRaceFormat,
  CarChaosSettings,
  CarConfig,
  CarItemBoxState,
  CarLightningStrikeState,
  CarModelId,
  CarPowerupKind,
  CarProjectileState,
  CarShockwaveState,
  CarStandingEntry,
  CharacterSkin,
  CircuitTimeOfDay,
  CircuitTrackId,
  CircuitWeather,
  GameEvent,
  MatchSnapshot,
  PlayerInput,
  PlayerInputStep,
  PlayerSimState,
  Vec3,
} from './types.ts';
import type { NetCarState, NetFrame } from './netcode.ts';
import {
  DEFAULT_CAR_CONFIG,
  getCarPhysicsSpec,
  normalizeCarConfig,
} from './types.ts';

export const CAR_FIXED_DT = 1 / 60;

export interface CarPlayerInit {
  playerId: string;
  username: string;
  skin: CharacterSkin;
  carConfig?: CarConfig;
  isBot?: boolean;
}

interface InternalCar {
  playerId: string;
  username: string;
  skin: CharacterSkin;
  carConfig: CarConfig;
  slotIndex: number;
  connected: boolean;

  pos: Vec3;
  vx: number;
  vz: number;
  velY: number;
  yaw: number;
  yawVel: number;
  speed: number;
  gear: number;
  gearShiftTimer: number;
  steerAngle: number;
  grounded: boolean;
  onShortcut: boolean;
  onMud: boolean;
  sampleHint: number;

  // Dynamic suspension & weight transfer telemetry
  pitch: number;
  roll: number;
  suspPos: number;
  suspVel: number;
  slipRatio: number;

  drifting: boolean;
  driftCharge: number;

  hp: number;
  maxHp: number;
  heldItem: CarPowerupKind | null;
  heldItem2: CarPowerupKind | null;
  turboTimer: number;
  shieldTimer: number;
  slowTimer: number;
  oilSpinTimer: number;
  oilSpinDir: number;
  mudHitCooldown: number;
  hitTimer: number;
  repairTimer: number;
  destroyedTimer: number;
  invulnTimer: number;

  virtualLap: number;
  prevProgressT: number;
  progress: number;
  rank: number;
  finished: boolean;
  eliminated: boolean;
  eliminatedAtMs: number | null;
  finishTimeMs: number | null;
  finishOrder: number;
  isBot: boolean;

  input: PlayerInput;
  inputByStep: Map<number, PlayerInputStep>;
  highestEnqueuedSeq: number;
  lastInputSeq: number;
  lateDrops: number;
  lastLateDroppedSeq: number;
  queuedUseItem: boolean;
  queuedUseItem2: boolean;
  prevUseItem: boolean;
  prevUseItem2: boolean;
  prevRawInputUseItem: boolean;
  prevRawInputUseItem2: boolean;
  useItem1Cooldown: number;
  useItem2Cooldown: number;
  prevDrift: boolean;
  wallCooldown: number;
  wallFxCooldown: number;
  colDmgCooldown: number;
  wrongWayTimer: number;
  notice: string;
  noticeTimer: number;
  disconnectSec: number;
  timeSinceInputSec: number;
  botStuckSec: number;
  botRecoverSec: number;
  botLastProgress: number;
  botLastAiMs: number;
}

interface SimProjectile extends CarProjectileState {
  hitCooldown: number;
  onShortcut: boolean;
  sampleHint?: number;
}

interface SimBomb extends CarBombState {
  kind: CarBombKind;
  life: number;
  mudNotified?: Map<string, number>;
}

interface SimShockwave extends CarShockwaveState {
  hitPlayers: Set<string>;
}

interface SimLightning extends CarLightningStrikeState {
  hitPlayers: Set<string>;
}

const POWERUP_POOL: CarPowerupKind[] = [
  'homing_missile',
  'triple_missile',
  'leader_missile',
  'bomb',
  'oil_slick',
  'mud_trap',
  'lightning',
  'turbo',
  'shockwave',
  'wrench',
  'shield',
];

export interface CarKinematicsState {
  carConfig: CarConfig;
  pos: Vec3;
  vx: number;
  vz: number;
  velY: number;
  yaw: number;
  yawVel: number;
  speed: number;
  gear?: number;
  gearShiftTimer?: number;
  steerAngle: number;
  grounded: boolean;
  onShortcut: boolean;
  onMud?: boolean;
  sampleHint: number;
  pitch: number;
  roll: number;
  suspPos: number;
  suspVel: number;
  slipRatio: number;
  drifting: boolean;
  driftCharge: number;
  turboTimer: number;
  slowTimer: number;
  oilSpinTimer?: number;
  oilSpinDir?: number;
}

export interface CarKinematicsStepResult {
  launchedFromRamp: boolean;
  landedImpact: number;
  hitBoostPad: boolean;
  wallImpactSpeed: number;
  wallContactPos: Vec3 | null;
  onMud: boolean;
  proj: ReturnType<typeof projectToCircuit>;
}

export function stepCarPhysicsKinematics(
  car: CarKinematicsState,
  input: PlayerInput,
  dt: number,
  isFinished: boolean,
): CarKinematicsStepResult {
  const spec = getCarPhysicsSpec(car.carConfig.modelId);
  const surfaceBefore = sampleCircuitSurface(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
  car.sampleHint = surfaceBefore.proj.sample.idx;
  car.onMud = surfaceBefore.onMud;

  let throttle = 0;
  let steerInput = 0;

  if (isFinished) {
    const targetYaw = Math.atan2(surfaceBefore.proj.sample.dir.x, surfaceBefore.proj.sample.dir.z);
    const diff = wrapAngle(targetYaw - car.yaw);
    steerInput = Math.max(-1, Math.min(1, -diff * 1.4));
    throttle = car.speed < 10 ? 0.45 : 0;
  } else {
    steerInput = Math.max(-1, Math.min(1, input.moveX || 0));
    const mz = Math.max(-1, Math.min(1, input.moveZ || 0));
    throttle = -mz;
  }

  const isTurbo = car.turboTimer > 0;
  const isSlowed = car.slowTimer > 0;
  const oilTimer = car.oilSpinTimer ?? 0;
  const isOilSpin = oilTimer > 0;
  const surfaceGrip =
    surfaceBefore.gripMult * spec.tireGrip * (isSlowed ? 0.84 : 1.0) * (isOilSpin ? 0.24 : 1.0);

  let fwdX = Math.sin(car.yaw);
  let fwdZ = Math.cos(car.yaw);
  let rightX = fwdZ;
  let rightZ = -fwdX;

  let vFwd = car.vx * fwdX + car.vz * fwdZ;
  let vLat = car.vx * rightX + car.vz * rightZ;

  const mudTopMult = surfaceBefore.onMud && !isTurbo ? 0.82 : 1.0;
  const maxTopSpeed =
    (isTurbo
      ? spec.topSpeedMs + 12.5
      : isSlowed
        ? spec.topSpeedMs * 0.56
        : isOilSpin
          ? spec.topSpeedMs * 0.88
          : spec.topSpeedMs) * mudTopMult;
  const maxRevSpeed = -spec.reverseTopSpeedMs;

  // Automatic 5-speed gearbox with hysteresis & short sport-automatic shift transition
  let gear = typeof car.gear === 'number' ? car.gear : 1;
  let gearShiftTimer = Math.max(0, (car.gearShiftTimer ?? 0) - dt);
  if (vFwd < -0.6) {
    gear = -1;
  } else {
    if (gear < 1) gear = 1;
    const upThresholds = [0, 0.22, 0.43, 0.65, 0.84, 2.0];
    const hyst = spec.topSpeedMs * 0.055;
    if (gear < 5 && vFwd > spec.topSpeedMs * upThresholds[gear] && throttle > 0.15) {
      gear += 1;
      gearShiftTimer = 0.065;
    } else if (gear > 1 && vFwd < Math.max(0, spec.topSpeedMs * upThresholds[gear - 1] - hyst)) {
      gear -= 1;
    }
    if (Math.abs(vFwd) < 1.2 && throttle >= -0.05) {
      gear = 1;
    }
  }
  car.gear = gear;
  car.gearShiftTimer = gearShiftTimer;

  const gearTorqueMult = [1.38, 1.18, 1.06, 0.97, 0.90];
  const activeGearMult = gear >= 1 ? gearTorqueMult[Math.min(4, gear - 1)] : 1.05;
  const shiftDip = gearShiftTimer > 0 ? 0.68 : 1.0;

  let longAccel = 0;
  if (car.grounded) {
    if (throttle > 0.06) {
      const speedNorm = Math.max(0, Math.min(1.12, vFwd / Math.max(14, maxTopSpeed)));
      const torqueScale = Math.max(0.28, 1.0 - 0.52 * speedNorm * speedNorm);
      const turboBonus = isTurbo ? 21.5 : 0;
      longAccel +=
        (spec.engineForce * activeGearMult * torqueScale * shiftDip + turboBonus) * throttle;
    } else if (throttle < -0.06) {
      if (vFwd > 0.75) {
        const brakeIntensity = Math.min(1, Math.abs(throttle));
        longAccel -= spec.brakeForce * brakeIntensity * Math.min(1.15, 0.8 + 0.25 * surfaceGrip);
      } else {
        const revScale = Math.max(0.15, 1 - Math.abs(Math.min(0, vFwd) / maxRevSpeed));
        longAccel += 19.5 * throttle * revScale;
      }
    } else {
      longAccel -= Math.sign(vFwd) * Math.min(Math.abs(vFwd) * 0.95, 2.4);
    }
    longAccel -= surfaceBefore.proj.sample.slopeY * 8.5;
  }

  const aeroDrag = 0.0052 * surfaceBefore.dragMult * vFwd * Math.abs(vFwd);
  const rollingDrag = 0.24 * surfaceBefore.dragMult * vFwd;
  const vFwdNext = vFwd + (longAccel - aeroDrag - rollingDrag) * dt;

  if (vFwd > 0.75 && throttle < -0.06 && vFwdNext < 0) {
    vFwd = 0;
  } else {
    vFwd = vFwdNext;
  }

  if (vFwd > maxTopSpeed) {
    vFwd = Math.max(maxTopSpeed, vFwd - 20 * dt);
  } else if (vFwd < maxRevSpeed) {
    vFwd = maxRevSpeed;
  }
  if (Math.abs(throttle) < 0.05 && Math.abs(vFwd) < 0.14) {
    vFwd = 0;
  }

  const loadTransferLong = Math.max(-1, Math.min(1, longAccel / 26));
  const frontLoadFactor = Math.max(0.75, Math.min(1.24, 1.0 - loadTransferLong * 0.18));
  const rearLoadFactor = Math.max(0.72, Math.min(1.24, 1.0 + loadTransferLong * 0.18));

  const absSpeed = Math.abs(vFwd);
  const lowSpeedRamp = Math.min(1, absSpeed / 4.8);
  const highSpeedTighten = 1 - Math.min(0.24, Math.max(0, absSpeed - 24) * 0.011);
  const reverseSign = vFwd < -0.35 ? -1 : 1;

  const visualSteerTarget = -steerInput * (0.48 * highSpeedTighten + 0.06);
  car.steerAngle += (visualSteerTarget - car.steerAngle) * Math.min(1, dt * 15);

  if (car.grounded && absSpeed > 0.2) {
    const speedSlipPenalty = Math.max(
      0.68,
      1 - Math.max(0, absSpeed - 28) * (1 - Math.min(1.18, surfaceGrip) * 0.75) * 0.02,
    );
    const oilSpinYawBias =
      isOilSpin && absSpeed > 3.5
        ? (car.oilSpinDir || 1) * (1.85 + Math.min(1, oilTimer / 1.5) * 2.15)
        : 0;
    const desiredYawVel =
      -steerInput *
        spec.steerAuthority *
        lowSpeedRamp *
        highSpeedTighten *
        frontLoadFactor *
        speedSlipPenalty *
        reverseSign *
        (isOilSpin ? 0.42 : 1.0) +
      oilSpinYawBias;

    const yawResponse = isOilSpin ? Math.max(4.8, spec.yawDamping * 0.9) : spec.yawDamping * surfaceGrip;
    car.yawVel += (desiredYawVel - car.yawVel) * Math.min(1, dt * yawResponse);
  } else {
    car.yawVel *= Math.pow(0.2, dt);
  }

  car.yaw = wrapAngle(car.yaw + car.yawVel * dt);

  fwdX = Math.sin(car.yaw);
  fwdZ = Math.cos(car.yaw);
  rightX = fwdZ;
  rightZ = -fwdX;

  if (car.grounded) {
    const worldVx = car.vx;
    const worldVz = car.vz;
    const curFwd = worldVx * fwdX + worldVz * fwdZ;
    const curLat = worldVx * rightX + worldVz * rightZ;

    const tractionAlign = Math.min(1, dt * (isOilSpin ? 2.2 : 7.5 + surfaceGrip * 4.5));
    vFwd = curFwd + (vFwd - curFwd) * tractionAlign;
    vLat = curLat;

    const maxLateralAccel = 26.5 * surfaceGrip * rearLoadFactor;
    const restoringForce = -vLat * spec.cornerStiffness * surfaceGrip;
    const clampedLatAccel = Math.max(-maxLateralAccel, Math.min(maxLateralAccel, restoringForce));
    vLat += clampedLatAccel * dt;

    const latDemand = Math.abs(vFwd * car.yawVel);
    const gripThreshold = 24.0 * surfaceGrip;
    if (latDemand > gripThreshold && absSpeed > 15) {
      const excess = Math.min(1, (latDemand - gripThreshold) / 16);
      vLat += Math.sign(car.yawVel) * excess * spec.oversteerBias * 6.5 * dt;
      vFwd *= Math.max(0.93, 1 - excess * 0.18 * dt);
    }

    const slipAngleNorm = Math.min(1, Math.abs(vLat) / Math.max(5.5, absSpeed * 0.44));
    car.slipRatio += ((isOilSpin ? Math.max(0.75, slipAngleNorm) : slipAngleNorm) - car.slipRatio) * Math.min(1, dt * 10);
    car.drifting = (car.slipRatio > 0.34 || surfaceBefore.onMud || isOilSpin) && absSpeed > 10;
  } else {
    car.slipRatio *= Math.pow(0.15, dt);
    car.drifting = false;
  }
  car.driftCharge = 0;

  car.vx = fwdX * vFwd + rightX * vLat;
  car.vz = fwdZ * vFwd + rightZ * vLat;
  car.speed = vFwd;

  const prevX = car.pos.x;
  const prevZ = car.pos.z;
  car.pos.x += car.vx * dt;
  car.pos.z += car.vz * dt;

  let proj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
  car.onShortcut = proj.onShortcut;
  car.sampleHint = proj.sample.idx;

  let wallImpactSpeed = 0;
  let wallContactPos: Vec3 | null = null;

  const cFwdX = Math.sin(car.yaw);
  const cFwdZ = Math.cos(car.yaw);
  const cRightX = cFwdZ;
  const cRightZ = -cFwdX;
  const PROBE_LEN = 1.02;

  const resolveWallContact = (
    wallNx: number,
    wallNz: number,
    pushDist: number,
    contactX: number,
    contactZ: number,
    lever: number,
    alignYawTarget?: number,
    alignWeight = 1,
  ) => {
    if (pushDist > 0) {
      car.pos.x += wallNx * pushDist;
      car.pos.z += wallNz * pushDist;
    }

    const wallTx = -wallNz;
    const wallTz = wallNx;
    const vnCenter = car.vx * wallNx + car.vz * wallNz;
    const vnProbe =
      (car.vx + lever * car.yawVel * cRightX) * wallNx +
      (car.vz + lever * car.yawVel * cRightZ) * wallNz;
    const vt = Math.abs(car.vx * wallTx + car.vz * wallTz);
    const rawNormal = Math.max(0, -vnCenter, -vnProbe * 0.85);

    if (rawNormal > 0.75) {
      const scrapeBonus = vt > 16 && rawNormal > 1.0 ? Math.min(2.2, (vt - 16) * 0.09) : 0;
      const effImpact = rawNormal + scrapeBonus;
      if (effImpact > wallImpactSpeed) {
        wallImpactSpeed = effImpact;
        wallContactPos = { x: contactX, y: car.pos.y + 0.55, z: contactZ };
      }
    }

    if (vnCenter < 0) {
      if (-vnCenter > 0.85) {
        const bounce = Math.min(5.5, (-vnCenter - 0.45) * 0.42);
        car.vx += wallNx * (-vnCenter + bounce);
        car.vz += wallNz * (-vnCenter + bounce);
        car.suspVel -= Math.min(2.2, Math.abs(vnCenter) * 0.25);
      } else {
        car.vx -= wallNx * vnCenter;
        car.vz -= wallNz * vnCenter;
      }
      const impactPenalty =
        -vnCenter > 1.8 ? Math.max(0.84, 1 - Math.min(0.16, (-vnCenter - 1.8) * 0.015)) : 1;
      const slideDrag = Math.exp(-0.95 * dt) * impactPenalty;
      car.vx *= slideDrag;
      car.vz *= slideDrag;
    }

    if (vnProbe < -0.5 && Math.abs(lever) > 0.1) {
      car.yawVel *= 0.45;
      if (vnCenter >= 0) {
        const cornerBounce = Math.min(2.5, -vnProbe * 0.35);
        car.vx += wallNx * cornerBounce;
        car.vz += wallNz * cornerBounce;
      }
    }

    if (alignYawTarget !== undefined) {
      const yawDiff = wrapAngle(alignYawTarget - car.yaw);
      car.yaw = wrapAngle(
        car.yaw + yawDiff * Math.min(1, dt * (5.2 + spec.tireGrip * 0.6) * alignWeight),
      );
    }
    car.speed = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
  };

  // 1) Guardrail laterali (con rilevamento ingombro anteriore/posteriore dell'auto + fallback doppio ramo ai bivi)
  const yawLatDot = cFwdX * proj.sample.right.x + cFwdZ * proj.sample.right.z;
  const maxLat = Math.max(1.4, proj.halfWidth - 0.56 - Math.abs(yawLatDot) * PROBE_LEN);
  const sideSign = proj.signedLateral >= 0 ? 1 : -1;
  const forkOpen = isForkJunctionOpen(proj.onShortcut, proj.sample.idx, sideSign);

  if (proj.absLateral > maxLat) {
    if (!forkOpen) {
      const pushDist = proj.absLateral - maxLat;
      const wallNx = -proj.sample.right.x * sideSign;
      const wallNz = -proj.sample.right.z * sideSign;
      const lever = (yawLatDot * sideSign >= 0 ? 1 : -1) * PROBE_LEN;
      const trackYaw = Math.atan2(proj.sample.dir.x, proj.sample.dir.z);
      const railX = proj.sample.pos.x + proj.sample.right.x * sideSign * (proj.halfWidth + 0.42);
      const railZ = proj.sample.pos.z + proj.sample.right.z * sideSign * (proj.halfWidth + 0.42);
      resolveWallContact(wallNx, wallNz, pushDist, railX, railZ, lever, trackYaw + sideSign * 0.045);
    } else {
      const other = projectToOtherBranch(car.pos.x, car.pos.z, proj.onShortcut);
      const oYawLatDot = cFwdX * other.sample.right.x + cFwdZ * other.sample.right.z;
      const oMaxLat = Math.max(1.4, other.halfWidth - 0.56 - Math.abs(oYawLatDot) * PROBE_LEN);
      const oSideSign = other.signedLateral >= 0 ? 1 : -1;
      if (other.absLateral > oMaxLat) {
        const oOpen = isForkJunctionOpen(!proj.onShortcut, other.sample.idx, oSideSign);
        const curExcess = proj.absLateral - maxLat;
        const othExcess = other.absLateral - oMaxLat;
        const useOther = !oOpen || othExcess < curExcess;
        const target = useOther ? other : proj;
        const tSide = useOther ? oSideSign : sideSign;
        const tMax = useOther ? oMaxLat : maxLat;
        const tYawDot = useOther ? oYawLatDot : yawLatDot;
        const pushDist = target.absLateral - tMax;
        const wallNx = -target.sample.right.x * tSide;
        const wallNz = -target.sample.right.z * tSide;
        const lever = (tYawDot * tSide >= 0 ? 1 : -1) * PROBE_LEN;
        const trackYaw = Math.atan2(target.sample.dir.x, target.sample.dir.z);
        const railX = target.sample.pos.x + target.sample.right.x * tSide * (target.halfWidth + 0.42);
        const railZ = target.sample.pos.z + target.sample.right.z * tSide * (target.halfWidth + 0.42);
        resolveWallContact(wallNx, wallNz, pushDist, railX, railZ, lever, trackYaw + tSide * 0.045);
      }
    }
  }

  // 2) Barriere oblique e punte di divisione ai bivi (fork connector guardrails)
  for (let wIdx = 0; wIdx < CIRCUIT_FORK_CONNECTORS.length; wIdx++) {
    const w = CIRCUIT_FORK_CONNECTORS[wIdx];
    if (
      Math.abs(car.pos.x - w.ax) > 42 &&
      Math.abs(car.pos.x - w.bx) > 42
    ) {
      continue;
    }
    if (
      Math.abs(car.pos.z - w.az) > 42 &&
      Math.abs(car.pos.z - w.bz) > 42
    ) {
      continue;
    }
    const tx = (w.bx - w.ax) / w.len;
    const tz = (w.bz - w.az) / w.len;
    const barrierRadius = 0.94;
    let bestPen = 0;
    let bestNx = w.nx;
    let bestNz = w.nz;
    let bestQx = 0;
    let bestQz = 0;
    let bestLever = 0;

    for (const lever of [0, PROBE_LEN, -PROBE_LEN]) {
      const px = car.pos.x + cFwdX * lever;
      const pz = car.pos.z + cFwdZ * lever;
      const relX = px - w.ax;
      const relZ = pz - w.az;
      const uRaw = relX * tx + relZ * tz;
      if (uRaw < -barrierRadius || uRaw > w.len + barrierRadius) continue;
      const u = Math.max(0, Math.min(w.len, uRaw));
      const qx = w.ax + tx * u;
      const qz = w.az + tz * u;
      const dx = px - qx;
      const dz = pz - qz;
      const signedN = dx * w.nx + dz * w.nz;

      let side = 1;
      if (w.twoSided) {
        if (Math.abs(signedN) >= barrierRadius) continue;
        const ppx = prevX + cFwdX * lever;
        const ppz = prevZ + cFwdZ * lever;
        const prevSignedN = (ppx - qx) * w.nx + (ppz - qz) * w.nz;
        side = Math.abs(prevSignedN) > 0.05 ? (prevSignedN >= 0 ? 1 : -1) : (signedN >= 0 ? 1 : -1);
      } else {
        if (signedN >= barrierRadius || signedN <= -2.4) continue;
      }

      let pen = 0;
      let pnx = w.nx * side;
      let pnz = w.nz * side;
      if (u > 0.001 && u < w.len - 0.001) {
        pen = barrierRadius - signedN * side;
      } else {
        const dist = Math.hypot(dx, dz);
        if (dist >= barrierRadius) continue;
        pen = barrierRadius - dist;
        if (dist > 0.02) {
          pnx = dx / dist;
          pnz = dz / dist;
          if (pnx * (w.nx * side) + pnz * (w.nz * side) < -0.25) {
            pnx = w.nx * side;
            pnz = w.nz * side;
          }
        }
      }
      if (pen > bestPen) {
        bestPen = pen;
        bestNx = pnx;
        bestNz = pnz;
        bestQx = qx;
        bestQz = qz;
        bestLever = lever;
      }
    }

    if (bestPen > 0) {
      const wallYawFwd = Math.atan2(tx, tz);
      const wallYawRev = wrapAngle(wallYawFwd + Math.PI);
      const useFwd = Math.abs(wrapAngle(wallYawFwd - car.yaw)) <= Math.abs(wrapAngle(wallYawRev - car.yaw));
      const alignYaw = useFwd ? wallYawFwd : wallYawRev;
      resolveWallContact(bestNx, bestNz, bestPen, bestQx, bestQz, bestLever, alignYaw, 0.85);
    }
  }

  // 3) Rocce e ostacoli solidi lungo il tracciato
  for (let oIdx = 0; oIdx < CIRCUIT_OBSTACLES.length; oIdx++) {
    const obs = CIRCUIT_OBSTACLES[oIdx];
    const oPos = getObstaclePropPos(obs, 0);
    if (Math.abs(car.pos.y - oPos.y) > 3.2) continue;
    const maxCheck = obs.radius + 2.5;
    if (Math.abs(car.pos.x - oPos.x) > maxCheck || Math.abs(car.pos.z - oPos.z) > maxCheck) continue;

    let bestPen = 0;
    let bestNx = 0;
    let bestNz = 1;
    let bestLever = 0;
    for (const lever of [0, PROBE_LEN, -PROBE_LEN]) {
      const px = car.pos.x + cFwdX * lever;
      const pz = car.pos.z + cFwdZ * lever;
      const dx = px - oPos.x;
      const dz = pz - oPos.z;
      const hitRadius = obs.radius + (lever === 0 ? 0.92 : 0.72);
      const d2 = dx * dx + dz * dz;
      if (d2 >= hitRadius * hitRadius) continue;
      const dist = Math.sqrt(d2);
      const pen = hitRadius - dist;
      if (pen > bestPen) {
        bestPen = pen;
        if (dist > 0.02) {
          bestNx = dx / dist;
          bestNz = dz / dist;
        } else {
          bestNx = -cFwdX;
          bestNz = -cFwdZ;
        }
        bestLever = lever;
      }
    }

    if (bestPen > 0) {
      const contactX = oPos.x + bestNx * obs.radius;
      const contactZ = oPos.z + bestNz * obs.radius;
      resolveWallContact(bestNx, bestNz, bestPen, contactX, contactZ, bestLever);
    }
  }

  if (wallImpactSpeed > 0) {
    proj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
    car.onShortcut = proj.onShortcut;
    car.sampleHint = proj.sample.idx;
  }

  // Swept ramp collision (5 substeps along prev->next) so ultra-fast cars never tunnel through orange ramps
  let onRampFloorY: number | null = null;
  let rampSlopePitch = 0;
  let launchedFromRamp = false;
  for (const ramp of CIRCUIT_RAMPS) {
    const rFwdX = Math.sin(ramp.yaw);
    const rFwdZ = Math.cos(ramp.yaw);
    const rRightX = -rFwdZ;
    const rRightZ = rFwdX;

    let hitRamp = false;
    let bestU = 0;
    for (let step = 1; step <= 5; step++) {
      const frac = step / 5;
      const sx = prevX + (car.pos.x - prevX) * frac;
      const sz = prevZ + (car.pos.z - prevZ) * frac;
      const dx = sx - ramp.pos.x;
      const dz = sz - ramp.pos.z;
      const localFwd = dx * rFwdX + dz * rFwdZ;
      const localRight = dx * rRightX + dz * rRightZ;
      if (
        Math.abs(localRight) <= ramp.width * 0.58 &&
        localFwd >= -ramp.length * 0.56 &&
        localFwd <= ramp.length * 0.56
      ) {
        hitRamp = true;
        const u = Math.max(0, Math.min(1, (localFwd + ramp.length * 0.5) / ramp.length));
        if (u > bestU) bestU = u;
      }
    }

    if (hitRamp) {
      const endDx = car.pos.x - ramp.pos.x;
      const endDz = car.pos.z - ramp.pos.z;
      const endLocalFwd = endDx * rFwdX + endDz * rFwdZ;
      const endU = Math.max(0, Math.min(1, (endLocalFwd + ramp.length * 0.5) / ramp.length));
      const effectiveU = Math.max(bestU, endU);
      const rampFloorCandidate = ramp.pos.y + 0.04 + endU * 1.48;

      if (car.pos.y <= ramp.pos.y + 1.85 && car.velY <= 3.5) {
        onRampFloorY = onRampFloorY === null ? rampFloorCandidate : Math.max(onRampFloorY, rampFloorCandidate);
        rampSlopePitch = -Math.atan2(1.48, ramp.length);
        const crossedLipAtSpeed = car.speed > 8 && (effectiveU >= 0.68 || endLocalFwd > ramp.length * 0.45);
        if ((car.grounded || car.pos.y <= rampFloorCandidate + 0.55) && crossedLipAtSpeed) {
          car.grounded = false;
          car.velY = ramp.launchVelY;
          const boostedFwd = Math.max(car.speed, ramp.boostSpeed);
          car.vx = Math.sin(car.yaw) * boostedFwd;
          car.vz = Math.cos(car.yaw) * boostedFwd;
          car.speed = boostedFwd;
          car.pos.y = Math.max(car.pos.y, ramp.pos.y + 1.56);
          car.suspVel = 1.6;
          launchedFromRamp = true;
        }
        break;
      }
    }
  }

  let landedImpact = 0;
  const floorY = onRampFloorY !== null ? Math.max(proj.groundY, onRampFloorY) : proj.groundY;
  if (!car.grounded && !launchedFromRamp) {
    car.velY -= 23.5 * dt;
    car.pos.y += car.velY * dt;
    if (car.pos.y <= floorY + 0.08) {
      const impactSpeed = -car.velY;
      car.pos.y = floorY + 0.08;
      if (impactSpeed > 3.5) {
        car.suspVel -= Math.min(4.2, impactSpeed * 0.34);
        landedImpact = impactSpeed;
      }
      car.velY = 0;
      car.grounded = true;
    }
  } else if (!launchedFromRamp) {
    const prevY = car.pos.y;
    car.pos.y = floorY + 0.08;
    const dy = car.pos.y - prevY;
    car.suspVel -= Math.max(-2.0, Math.min(2.0, dy * 6));
    car.velY = 0;
  }

  const suspForce = -spec.suspStiffness * car.suspPos - spec.suspDamping * car.suspVel;
  car.suspVel += suspForce * dt;
  car.suspPos = Math.max(-0.14, Math.min(0.14, car.suspPos + car.suspVel * dt));

  const roadPitch = onRampFloorY !== null ? rampSlopePitch : -Math.atan(proj.sample.slopeY);
  const dynamicPitch = Math.max(
    -spec.maxPitchRad,
    Math.min(spec.maxPitchRad, -(longAccel / 24) * spec.maxPitchRad + (isTurbo ? -0.025 : 0)),
  );
  const targetPitch =
    roadPitch +
    dynamicPitch +
    (car.grounded ? 0 : Math.max(-0.22, Math.min(0.22, -car.velY * 0.015)));
  const latAccelG = Math.max(-18, Math.min(18, vFwd * car.yawVel));
  const targetRoll = Math.max(
    -spec.maxRollRad,
    Math.min(spec.maxRollRad, (latAccelG / 15) * spec.maxRollRad),
  );
  car.pitch += (targetPitch - car.pitch) * Math.min(1, dt * 11);
  car.roll += (targetRoll - car.roll) * Math.min(1, dt * 11);

  let hitBoostPad = false;
  for (const pad of CIRCUIT_BOOST_PADS) {
    const dx = car.pos.x - pad.pos.x;
    const dz = car.pos.z - pad.pos.z;
    if (dx * dx + dz * dz <= pad.radius * pad.radius) {
      if (car.turboTimer < 1.2) {
        car.turboTimer = 1.55;
        const boosted = Math.max(car.speed, spec.topSpeedMs + 7.5);
        car.vx = Math.sin(car.yaw) * boosted;
        car.vz = Math.cos(car.yaw) * boosted;
        car.speed = boosted;
        hitBoostPad = true;
      }
      break;
    }
  }

  return {
    launchedFromRamp,
    landedImpact,
    hitBoostPad,
    wallImpactSpeed,
    wallContactPos,
    onMud: surfaceBefore.onMud,
    proj,
  };
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export const CAR_COLLISION_CIRCLE_OFFSET = 0.72;
export const CAR_COLLISION_CIRCLE_RADIUS = 0.98;
export const CAR_COLLISION_MIN_DIST = CAR_COLLISION_CIRCLE_RADIUS * 2;

export interface CarCollisionBody {
  carConfig: CarConfig;
  pos: Vec3;
  vx: number;
  vz: number;
  yaw: number;
  yawVel: number;
  speed: number;
  suspVel: number;
}

export interface CarCollisionResult {
  collided: boolean;
  impactMag: number;
  contactPos: Vec3;
}

export interface RemoteCarProxyState extends CarCollisionBody {
  grounded: boolean;
  onShortcut: boolean;
  sampleHint: number;
  finished?: boolean;
}

export function resolveCarBodyPair(
  a: CarCollisionBody,
  b: CarCollisionBody,
): CarCollisionResult {
  const dy = Math.abs(b.pos.y - a.pos.y);
  if (dy >= 1.8) {
    return {
      collided: false,
      impactMag: 0,
      contactPos: { x: (a.pos.x + b.pos.x) * 0.5, y: a.pos.y + 0.7, z: (a.pos.z + b.pos.z) * 0.5 },
    };
  }

  const centerDx = b.pos.x - a.pos.x;
  const centerDz = b.pos.z - a.pos.z;
  const maxReach = CAR_COLLISION_MIN_DIST + CAR_COLLISION_CIRCLE_OFFSET * 2 + 0.08;
  if (centerDx * centerDx + centerDz * centerDz >= maxReach * maxReach) {
    return {
      collided: false,
      impactMag: 0,
      contactPos: { x: (a.pos.x + b.pos.x) * 0.5, y: a.pos.y + 0.7, z: (a.pos.z + b.pos.z) * 0.5 },
    };
  }

  const afx = Math.sin(a.yaw) * CAR_COLLISION_CIRCLE_OFFSET;
  const afz = Math.cos(a.yaw) * CAR_COLLISION_CIRCLE_OFFSET;
  const bfx = Math.sin(b.yaw) * CAR_COLLISION_CIRCLE_OFFSET;
  const bfz = Math.cos(b.yaw) * CAR_COLLISION_CIRCLE_OFFSET;

  const minDist = CAR_COLLISION_MIN_DIST;
  const minDistSq = minDist * minDist;
  let bestD2 = minDistSq;
  let bestDx = 0;
  let bestDz = 0;
  let bestAx = 0;
  let bestAz = 0;
  let bestBx = 0;
  let bestBz = 0;
  let found = false;

  for (let ia = 0; ia < 2; ia++) {
    const sa = ia === 0 ? 1 : -1;
    const ax = a.pos.x + afx * sa;
    const az = a.pos.z + afz * sa;
    for (let ib = 0; ib < 2; ib++) {
      const sb = ib === 0 ? 1 : -1;
      const bx = b.pos.x + bfx * sb;
      const bz = b.pos.z + bfz * sb;
      const dx = bx - ax;
      const dz = bz - az;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestDx = dx;
        bestDz = dz;
        bestAx = ax;
        bestAz = az;
        bestBx = bx;
        bestBz = bz;
        found = true;
      }
    }
  }

  if (!found) {
    return {
      collided: false,
      impactMag: 0,
      contactPos: { x: (a.pos.x + b.pos.x) * 0.5, y: a.pos.y + 0.7, z: (a.pos.z + b.pos.z) * 0.5 },
    };
  }

  const specA = getCarPhysicsSpec(a.carConfig.modelId);
  const specB = getCarPhysicsSpec(b.carConfig.modelId);

  let d = Math.sqrt(bestD2);
  let nx: number;
  let nz: number;
  if (d > 0.02) {
    nx = bestDx / d;
    nz = bestDz / d;
  } else {
    const cd = Math.hypot(centerDx, centerDz);
    if (cd > 0.02) {
      nx = centerDx / cd;
      nz = centerDz / cd;
    } else {
      nx = Math.cos(a.yaw);
      nz = -Math.sin(a.yaw);
    }
    d = 0.02;
  }

  const invMassA = 1 / Math.max(0.4, specA.collisionMassFactor);
  const invMassB = 1 / Math.max(0.4, specB.collisionMassFactor);
  const invMassSum = invMassA + invMassB;

  const overlap = (minDist - d) * 1.02;
  a.pos.x -= nx * overlap * (invMassA / invMassSum);
  a.pos.z -= nz * overlap * (invMassA / invMassSum);
  b.pos.x += nx * overlap * (invMassB / invMassSum);
  b.pos.z += nz * overlap * (invMassB / invMassSum);

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlongNormal = rvx * nx + rvz * nz;
  let impactMag = 0;

  if (velAlongNormal < 0) {
    const restitution = 0.42;
    const jImp = (-(1 + restitution) * velAlongNormal) / invMassSum;

    a.vx -= jImp * invMassA * nx;
    a.vz -= jImp * invMassA * nz;
    b.vx += jImp * invMassB * nx;
    b.vz += jImp * invMassB * nz;

    impactMag = Math.abs(velAlongNormal);
    if (impactMag > 2.4) {
      a.vx *= 0.92;
      a.vz *= 0.92;
      b.vx *= 0.92;
      b.vz *= 0.92;

      const crossA = Math.sin(a.yaw) * nz - Math.cos(a.yaw) * nx;
      const crossB = Math.sin(b.yaw) * (-nz) - Math.cos(b.yaw) * (-nx);
      a.yawVel += crossA * Math.min(2.8, impactMag * 0.16) * (invMassA / invMassSum);
      b.yawVel += crossB * Math.min(2.8, impactMag * 0.16) * (invMassB / invMassSum);

      a.suspVel -= Math.min(1.6, impactMag * 0.12);
      b.suspVel -= Math.min(1.6, impactMag * 0.12);
    }
    a.speed = a.vx * Math.sin(a.yaw) + a.vz * Math.cos(a.yaw);
    b.speed = b.vx * Math.sin(b.yaw) + b.vz * Math.cos(b.yaw);
  }

  return {
    collided: true,
    impactMag,
    contactPos: {
      x: (bestAx + bestBx) * 0.5,
      y: (a.pos.y + b.pos.y) * 0.5 + 0.7,
      z: (bestAz + bestBz) * 0.5,
    },
  };
}

export function advanceRemoteCarProxy(body: RemoteCarProxyState, dt: number): void {
  if (dt <= 0.0001 || body.finished) return;
  if (!body.grounded) {
    body.pos.x += body.vx * dt;
    body.pos.z += body.vz * dt;
    const proj = projectToCircuit(body.pos.x, body.pos.z, body.onShortcut, body.sampleHint);
    body.onShortcut = proj.onShortcut;
    body.sampleHint = proj.sample.idx;
    return;
  }

  const dYaw = Math.max(-0.45, Math.min(0.45, body.yawVel * dt));
  const halfCos = Math.cos(dYaw * 0.5);
  const halfSin = Math.sin(dYaw * 0.5);
  const mvx = body.vx * halfCos + body.vz * halfSin;
  const mvz = body.vz * halfCos - body.vx * halfSin;

  body.pos.x += mvx * dt;
  body.pos.z += mvz * dt;

  const fullCos = Math.cos(dYaw);
  const fullSin = Math.sin(dYaw);
  const nvx = body.vx * fullCos + body.vz * fullSin;
  const nvz = body.vz * fullCos - body.vx * fullSin;
  body.vx = nvx;
  body.vz = nvz;
  body.yaw = wrapAngle(body.yaw + dYaw);
  body.yawVel *= Math.exp(-2.4 * dt);

  const proj = projectToCircuit(body.pos.x, body.pos.z, body.onShortcut, body.sampleHint);
  body.onShortcut = proj.onShortcut;
  body.sampleHint = proj.sample.idx;

  const maxLat = Math.max(1.4, proj.halfWidth - 0.56);
  const sideSign = proj.signedLateral >= 0 ? 1 : -1;
  if (proj.absLateral > maxLat && !isForkJunctionOpen(proj.onShortcut, proj.sample.idx, sideSign)) {
    body.pos.x = proj.sample.pos.x + proj.sample.right.x * sideSign * maxLat;
    body.pos.z = proj.sample.pos.z + proj.sample.right.z * sideSign * maxLat;
    const wallNx = -proj.sample.right.x * sideSign;
    const wallNz = -proj.sample.right.z * sideSign;
    const vn = body.vx * wallNx + body.vz * wallNz;
    if (vn < 0) {
      body.vx -= wallNx * vn;
      body.vz -= wallNz * vn;
    }
  }
  body.pos.y = proj.groundY + 0.08;
  body.speed = body.vx * Math.sin(body.yaw) + body.vz * Math.cos(body.yaw);
}

export interface CarChaosIntroTiming {
  mapCinematicSec: number;
  arrivalSec: number;
  settleSec: number;
  totalSec: number;
}

const INTRO_TIMING_BY_TRACK: Record<CircuitTrackId, CarChaosIntroTiming> = {
  classic: { mapCinematicSec: 7.2, arrivalSec: 1.45, settleSec: 0.55, totalSec: 9.2 },
  ring: { mapCinematicSec: 7.0, arrivalSec: 1.45, settleSec: 0.55, totalSec: 9.0 },
  candy: { mapCinematicSec: 7.2, arrivalSec: 1.45, settleSec: 0.55, totalSec: 9.2 },
  rally: { mapCinematicSec: 7.4, arrivalSec: 1.45, settleSec: 0.55, totalSec: 9.4 },
};

export function getCarChaosIntroTiming(trackId?: CircuitTrackId | null): CarChaosIntroTiming {
  return INTRO_TIMING_BY_TRACK[normalizeCircuitTrackId(trackId)];
}

export const INTRO_TRACK_PHASE_SEC = 1.55;
export const INTRO_CAR_STEP_SEC = 1.45;
export const INTRO_LINEUP_PHASE_SEC = 1.65;

export function getCarChaosIntroDurationMs(
  _playerCount: number,
  trackId?: CircuitTrackId | null,
): number {
  return Math.round(getCarChaosIntroTiming(trackId).totalSec * 1000);
}

export class CarChaosWorld {
  public status: 'intro' | 'countdown' | 'playing' | 'finished' = 'intro';
  public countdownTimer = 3.2;
  public introElapsedMs = 0;
  public introDurationMs: number;
  public elapsedMs = 0;
  public raceElapsedMs = 0;
  public tick = 0;

  public totalLaps: number;
  public totalDurationMs: number;
  public timeRemainingMs: number;
  public finishCountdownMs: number | null = null;
  public winnerPlayerId: string | null = null;
  public weather: CircuitWeather = 'sunny';
  public timeOfDay: CircuitTimeOfDay = 'day';
  public trackId: CircuitTrackId = 'classic';
  public raceFormat: CarChaosRaceFormat = 'standard';
  public knockoutIntervalSec = 20;
  public knockoutTimerMs = 20_000;
  public knockoutRound = 1;
  public lastEliminatedName: string | null = null;

  private cars: InternalCar[] = [];
  private itemBoxes: CarItemBoxState[] = [];
  private allowedPowerups: CarPowerupKind[] = [...POWERUP_POOL];
  private disabledPowerupSet: Set<CarPowerupKind> = new Set();
  private finishedCounter = 0;
  private projectiles: SimProjectile[] = [];
  private bombs: SimBomb[] = [];
  private lightningStrikes: SimLightning[] = [];
  private shockwaves: SimShockwave[] = [];
  private pendingEvents: GameEvent[] = [];
  private seq = 1;
  private lastBoxesSig = '';
  private pendingBoxesDirty = false;
  private fixedStep = false;
  private physicsAcc = 0;
  public simStep = 0;
  private perfOriginMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  private playerRttMs: Map<string, number> = new Map();
  private playerInterpMs: Map<string, number> = new Map();
  private historyRing: Array<{
    elapsedMs: number;
    cars: Map<string, { pos: Vec3; yaw: number; progress: number; destroyed: boolean; finished: boolean }>;
  }> = [];

  constructor(players: CarPlayerInit[], settings: CarChaosSettings, fixedStep = false) {
    this.trackId = normalizeCircuitTrackId(settings.trackId);
    setCircuitTrack(this.trackId);
    this.fixedStep = fixedStep;
    this.totalLaps = CIRCUIT_POINT_TO_POINT ? 1 : settings.laps || 3;
    this.totalDurationMs = (settings.durationMinutes || 5) * 60_000;
    this.timeRemainingMs = this.totalDurationMs;
    this.introDurationMs = getCarChaosIntroDurationMs(players.length, this.trackId);
    this.weather = settings.weather || 'sunny';
    this.timeOfDay = settings.timeOfDay || 'day';
    const rawInterval = settings.knockoutIntervalSec;
    this.knockoutIntervalSec =
      rawInterval === 15 || rawInterval === 20 || rawInterval === 25 || rawInterval === 30
        ? rawInterval
        : 20;
    this.raceFormat =
      settings.raceFormat === 'knockout' && players.length >= 2 ? 'knockout' : 'standard';
    this.knockoutTimerMs = this.knockoutIntervalSec * 1000;
    this.knockoutRound = 1;
    this.lastEliminatedName = null;

    this.disabledPowerupSet = new Set(settings.disabledPowerups || []);
    this.allowedPowerups = POWERUP_POOL.filter((k) => !this.disabledPowerupSet.has(k));

    this.cars = players.map((p, idx) => {
      const slot = getStartGridSlot(idx);
      const proj = projectToCircuit(slot.pos.x, slot.pos.z, false);
      return {
        playerId: p.playerId,
        username: p.username,
        skin: p.skin,
        carConfig: normalizeCarConfig(p.carConfig || DEFAULT_CAR_CONFIG),
        slotIndex: idx,
        connected: true,
        pos: { ...slot.pos },
        vx: 0,
        vz: 0,
        velY: 0,
        yaw: slot.yaw,
        yawVel: 0,
        speed: 0,
        gear: 1,
        gearShiftTimer: 0,
        steerAngle: 0,
        grounded: true,
        onShortcut: false,
        onMud: false,
        sampleHint: proj.sample.idx,
        pitch: 0,
        roll: 0,
        suspPos: 0,
        suspVel: 0,
        slipRatio: 0,
        drifting: false,
        driftCharge: 0,
        hp: 100,
        maxHp: 100,
        heldItem: null,
        heldItem2: null,
        turboTimer: 0,
        shieldTimer: 0,
        slowTimer: 0,
        oilSpinTimer: 0,
        oilSpinDir: 1,
        mudHitCooldown: 0,
        hitTimer: 0,
        repairTimer: 0,
        destroyedTimer: 0,
        invulnTimer: 0,
        virtualLap: CIRCUIT_POINT_TO_POINT ? 1 : 0,
        prevProgressT: proj.lapProgressT,
        progress: proj.lapProgressT - 1,
        rank: idx + 1,
        finished: false,
        eliminated: false,
        eliminatedAtMs: null,
        finishTimeMs: null,
        finishOrder: 0,
        isBot: Boolean(p.isBot || p.playerId.startsWith('carbot_')),
        input: {
          seq: 0,
          moveX: 0,
          moveZ: 0,
          cameraYaw: 0,
          jump: false,
          roll: false,
          grab: false,
          drift: false,
          useItem: false,
          useItem2: false,
        },
        inputByStep: new Map(),
        highestEnqueuedSeq: 0,
        lastInputSeq: 0,
        lateDrops: 0,
        lastLateDroppedSeq: 0,
        queuedUseItem: false,
        queuedUseItem2: false,
        prevUseItem: false,
        prevUseItem2: false,
        prevRawInputUseItem: false,
        prevRawInputUseItem2: false,
        useItem1Cooldown: 0,
        useItem2Cooldown: 0,
        prevDrift: false,
        wallCooldown: 0,
        wallFxCooldown: 0,
        colDmgCooldown: 0,
        wrongWayTimer: 0,
        notice: '',
        noticeTimer: 0,
        disconnectSec: 0,
        timeSinceInputSec: 0,
        botStuckSec: 0,
        botRecoverSec: 0,
        botLastProgress: proj.lapProgressT - 1,
        botLastAiMs: 0,
      };
    });

    if (this.allowedPowerups.length === 0) {
      this.itemBoxes = [];
    } else {
      const newKinds: CarPowerupKind[] = [
        'triple_missile',
        'oil_slick',
        'mud_trap',
        'leader_missile',
      ];
      this.itemBoxes = CIRCUIT_ITEM_BOXES.map((b, idx) => {
        const candidate =
          idx % 4 === 2
            ? newKinds[Math.floor(idx / 4) % newKinds.length]
            : b.defaultKind;
        const resolvedKind = this.disabledPowerupSet.has(candidate)
          ? this.allowedPowerups[idx % this.allowedPowerups.length]
          : candidate;
        return {
          id: b.id,
          kind: resolvedKind,
          pos: { x: b.pos.x, y: b.pos.y + 1.05, z: b.pos.z },
          active: true,
          respawnTimer: 0,
        };
      });
    }
  }

  public setInput(playerId: string, input: PlayerInput): void {
    setCircuitTrack(this.trackId);
    const c = this.cars.find((p) => p.playerId === playerId);
    if (!c) return;

    const clampAxis = (v: number | undefined) =>
      Math.max(-1, Math.min(1, Number.isFinite(v) ? (v as number) : 0));

    if (this.fixedStep && this.status === 'playing' && Array.isArray(input.steps) && input.steps.length > 0) {
      let lastStep: PlayerInputStep | null = null;
      let hadUseItemStep = false;
      let hadUseItem2Step = false;
      for (const raw of input.steps) {
        if (!raw || typeof raw.seq !== 'number') continue;
        const stepNum = Math.round(raw.seq);
        if (stepNum <= 0) continue;
        const st: PlayerInputStep = {
          seq: stepNum,
          moveX: clampAxis(raw.moveX),
          moveZ: clampAxis(raw.moveZ),
          useItem: Boolean(raw.useItem),
          useItem2: Boolean(raw.useItem2),
        };
        if (st.useItem) hadUseItemStep = true;
        if (st.useItem2) hadUseItem2Step = true;
        if (stepNum > c.highestEnqueuedSeq) {
          c.highestEnqueuedSeq = stepNum;
          lastStep = st;
        }
        if (stepNum <= this.simStep) {
          // Late packet for a step already simulated: count each unseen late tick once (after initial handshake) and preserve item-use edges
          if (c.lastInputSeq > 0 && stepNum > c.lastInputSeq && stepNum > c.lastLateDroppedSeq) {
            c.lastLateDroppedSeq = stepNum;
            c.lateDrops += 1;
          }
          if (stepNum > c.lastInputSeq) {
            if (this.simStep - stepNum <= 4) {
              if (st.useItem) c.queuedUseItem = true;
              if (st.useItem2) c.queuedUseItem2 = true;
            }
            c.lastInputSeq = stepNum;
          }
          continue;
        }
        if (stepNum > this.simStep + 56) continue;
        c.inputByStep.set(stepNum, st);
      }
      if (c.inputByStep.size > 56) {
        for (const k of c.inputByStep.keys()) {
          if (k <= this.simStep) c.inputByStep.delete(k);
        }
      }
      if (!hadUseItemStep && input.useItem && !c.prevRawInputUseItem) {
        c.queuedUseItem = true;
      }
      if (!hadUseItem2Step && input.useItem2 && !c.prevRawInputUseItem2) {
        c.queuedUseItem2 = true;
      }
      c.prevRawInputUseItem = Boolean(input.useItem || hadUseItemStep);
      c.prevRawInputUseItem2 = Boolean(input.useItem2 || hadUseItem2Step);
      c.timeSinceInputSec = 0;
      if (lastStep) {
        c.input = {
          ...c.input,
          moveX: lastStep.moveX,
          moveZ: lastStep.moveZ,
        };
      }
      return;
    }

    if (this.status !== 'playing') {
      c.inputByStep.clear();
    }
    c.timeSinceInputSec = 0;
    c.input = {
      ...input,
      moveX: clampAxis(input.moveX),
      moveZ: clampAxis(input.moveZ),
    };
    if (input.useItem) c.queuedUseItem = true;
    if (input.useItem2) c.queuedUseItem2 = true;
    if (typeof input.seq === 'number' && input.seq > c.lastInputSeq) {
      c.lastInputSeq = input.seq;
    }
  }

  public setPlayerConnected(playerId: string, connected: boolean): void {
    const c = this.cars.find((p) => p.playerId === playerId);
    if (c) {
      c.connected = connected;
      if (connected) {
        c.disconnectSec = 0;
        c.timeSinceInputSec = 0;
      }
    }
  }

  public setPlayerRtt(playerId: string, rttMs: number): void {
    if (!Number.isFinite(rttMs)) return;
    this.playerRttMs.set(playerId, Math.max(0, Math.min(250, rttMs)));
  }

  public setPlayerInterpDelay(playerId: string, interpMs: number): void {
    if (!Number.isFinite(interpMs)) return;
    this.playerInterpMs.set(playerId, Math.max(0, Math.min(300, interpMs)));
  }

  public touchPlayerInput(playerId: string): void {
    const c = this.cars.find((p) => p.playerId === playerId);
    if (c) c.timeSinceInputSec = 0;
  }

  public getNetFrame(): NetFrame {
    const cars: NetCarState[] = this.cars.map((c) => {
      let flags = 0;
      if (c.grounded) flags |= 1;
      if (c.drifting) flags |= 2;
      if (c.onShortcut) flags |= 4;
      if (c.onMud) flags |= 8;
      if (c.finished) flags |= 16;
      if (c.destroyedTimer > 0 || c.eliminated) flags |= 32;
      if (c.connected) flags |= 64;
      if (c.oilSpinTimer > 0) flags |= 128;
      return {
        slot: c.slotIndex,
        flags,
        gear: c.gear ?? 1,
        sampleHint: c.sampleHint,
        x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw,
        vx: c.vx, vy: c.velY, vz: c.vz,
        speed: c.speed,
        steer: c.steerAngle,
        pitch: c.pitch,
        roll: c.roll,
        susp: c.suspPos,
        suspVel: c.suspVel,
        slip: c.slipRatio,
        yawVel: c.yawVel,
        gearShiftTimer: c.gearShiftTimer ?? 0,
        turbo: c.turboTimer,
        slow: c.slowTimer,
      };
    });
    return {
      simStep: this.simStep,
      ackSeq: 0,
      queueDepth: 0,
      lateCount: 0,
      cars,
      projectiles: this.projectiles.map((p) => {
        const i = p.id.lastIndexOf('_');
        const n = parseInt(i >= 0 ? p.id.slice(i + 1) : p.id, 10);
        return {
          id: Number.isFinite(n) ? n : 0,
          x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, speed: p.speed,
        };
      }),
    };
  }

  public getPlayerAck(playerId: string): { ackSeq: number; queueDepth: number; lateCount: number } {
    const c = this.cars.find((p) => p.playerId === playerId);
    if (!c) return { ackSeq: 0, queueDepth: 0, lateCount: 0 };
    let depth = 0;
    for (const stepKey of c.inputByStep.keys()) {
      if (stepKey > this.simStep) depth += 1;
    }
    return { ackSeq: c.lastInputSeq, queueDepth: depth, lateCount: c.lateDrops & 0xff };
  }

  public getSlotIndex(playerId: string): number {
    const c = this.cars.find((p) => p.playerId === playerId);
    return c ? c.slotIndex : -1;
  }

  private getLagCompensatedCarPose(
    target: InternalCar,
    attackerId: string,
  ): { pos: Vec3; yaw: number; progress: number } {
    const rttMs = this.playerRttMs.get(attackerId) ?? 0;
    const interpMs = this.playerInterpMs.get(attackerId) ?? 0;
    const rewindMs = Math.min(250, Math.max(0, rttMs * 0.5 + interpMs));
    if (rewindMs < 12 || this.historyRing.length < 2) {
      return { pos: target.pos, yaw: target.yaw, progress: target.progress };
    }
    const targetElapsed = this.raceElapsedMs - rewindMs;
    for (let i = this.historyRing.length - 1; i >= 0; i--) {
      const frame = this.historyRing[i];
      if (frame.elapsedMs <= targetElapsed || i === 0) {
        const next = this.historyRing[Math.min(this.historyRing.length - 1, i + 1)];
        const c0 = frame.cars.get(target.playerId);
        const c1 = next.cars.get(target.playerId);
        if (c0 && c1 && next.elapsedMs > frame.elapsedMs) {
          const t = Math.max(
            0,
            Math.min(1, (targetElapsed - frame.elapsedMs) / (next.elapsedMs - frame.elapsedMs)),
          );
          return {
            pos: {
              x: c0.pos.x + (c1.pos.x - c0.pos.x) * t,
              y: c0.pos.y + (c1.pos.y - c0.pos.y) * t,
              z: c0.pos.z + (c1.pos.z - c0.pos.z) * t,
            },
            yaw: wrapAngle(c0.yaw + wrapAngle(c1.yaw - c0.yaw) * t),
            progress: c0.progress + (c1.progress - c0.progress) * t,
          };
        }
        if (c0) return { pos: c0.pos, yaw: c0.yaw, progress: c0.progress };
        break;
      }
    }
    return { pos: target.pos, yaw: target.yaw, progress: target.progress };
  }

  private updateBoxesDirty(): boolean {
    let boxesSig = '';
    for (let i = 0; i < this.itemBoxes.length; i++) {
      const b = this.itemBoxes[i];
      boxesSig += b.active ? '1' : '0';
      boxesSig += b.kind[0];
    }
    if (boxesSig !== this.lastBoxesSig) {
      this.lastBoxesSig = boxesSig;
      this.pendingBoxesDirty = true;
    }
    return this.pendingBoxesDirty;
  }

  public skipIntro(): void {
    if (this.status !== 'intro') return;
    this.introElapsedMs = this.introDurationMs;
    this.status = 'countdown';
    this.countdownTimer = 3.2;
  }

  public advanceTick(dt: number): { finishedNow: boolean; hasEvents: boolean; boxesDirty: boolean } {
    setCircuitTrack(this.trackId);
    const maxFrameDt = this.fixedStep ? 0.08 : 0.05;
    const safeDt = Math.min(maxFrameDt, Math.max(0.001, dt));
    this.tick += 1;
    this.elapsedMs += safeDt * 1000;

    if (this.status === 'intro') {
      this.introElapsedMs += safeDt * 1000;
      if (this.introElapsedMs >= this.introDurationMs) {
        this.introElapsedMs = this.introDurationMs;
        this.status = 'countdown';
        this.countdownTimer = 3.2;
      }
      return { finishedNow: false, hasEvents: this.pendingEvents.length > 0, boxesDirty: this.updateBoxesDirty() };
    }

    if (this.status === 'countdown') {
      this.countdownTimer -= safeDt;
      if (this.countdownTimer <= 0) {
        this.status = 'playing';
        this.physicsAcc = 0;
      }
      return { finishedNow: false, hasEvents: this.pendingEvents.length > 0, boxesDirty: this.updateBoxesDirty() };
    }

    if (this.status === 'finished') {
      return { finishedNow: false, hasEvents: this.pendingEvents.length > 0, boxesDirty: this.updateBoxesDirty() };
    }

    let finishedNow = false;
    if (this.fixedStep) {
      this.physicsAcc = Math.min(CAR_FIXED_DT * 4, this.physicsAcc + safeDt);
      while (this.physicsAcc >= CAR_FIXED_DT - 1e-6) {
        const nextSimStep = this.simStep + 1;
        for (const car of this.cars) {
          if (car.isBot) continue;
          if (!car.connected) {
            car.disconnectSec += CAR_FIXED_DT;
          } else {
            car.disconnectSec = 0;
          }

          if (car.inputByStep.size > 0) {
            for (const [stepKey, stepVal] of car.inputByStep.entries()) {
              if (stepKey < nextSimStep) {
                if (stepKey > car.lastInputSeq && stepKey > car.lastLateDroppedSeq) {
                  car.lastLateDroppedSeq = stepKey;
                  car.lateDrops += 1;
                }
                if (nextSimStep - stepKey <= 4) {
                  if (stepVal.useItem) car.queuedUseItem = true;
                  if (stepVal.useItem2) car.queuedUseItem2 = true;
                }
                car.inputByStep.delete(stepKey);
              }
            }
          }

          const exact = car.inputByStep.get(nextSimStep);
          if (exact) {
            car.inputByStep.delete(nextSimStep);
            car.input = {
              ...car.input,
              seq: nextSimStep,
              moveX: exact.moveX,
              moveZ: exact.moveZ,
              useItem: Boolean(exact.useItem),
              useItem2: Boolean(exact.useItem2),
            };
            car.lastInputSeq = nextSimStep;
            car.timeSinceInputSec = 0;
          } else {
            car.input.useItem = false;
            car.input.useItem2 = false;
            car.timeSinceInputSec += CAR_FIXED_DT;
            // Packet-loss & disconnect stabilization: decay steering and throttle smoothly to rest (never drive by itself)
            if (!car.connected || car.timeSinceInputSec > 0.35) {
              car.input.moveX *= Math.exp(-8 * CAR_FIXED_DT);
              if (Math.abs(car.input.moveX) < 0.02) car.input.moveX = 0;
              car.input.moveZ *= Math.exp(-6 * CAR_FIXED_DT);
              if (Math.abs(car.input.moveZ) < 0.02) car.input.moveZ = 0;
            }
          }
        }
        finishedNow = this.stepPlayingSubstep(CAR_FIXED_DT);
        this.physicsAcc -= CAR_FIXED_DT;
        if (finishedNow) break;
      }
    } else {
      finishedNow = this.stepPlayingSubstep(safeDt);
    }

    return {
      finishedNow,
      hasEvents: this.pendingEvents.length > 0,
      boxesDirty: this.updateBoxesDirty(),
    };
  }

  public flushSnapshot(
    includeCosmetics = false,
    compactTick = true,
  ): { snapshot: MatchSnapshot; includeBoxes: boolean } {
    setCircuitTrack(this.trackId);
    this.updateBoxesDirty();
    const forceFull = this.status === 'finished' || includeCosmetics || !compactTick;
    const includeBoxes = forceFull || this.pendingBoxesDirty || this.tick % 30 === 0;
    const snapshot = this.getSnapshot(
      undefined,
      this.status === 'finished' ? true : includeCosmetics,
      this.status === 'finished' ? false : compactTick,
      includeBoxes,
    );
    this.pendingEvents = [];
    if (includeBoxes) {
      this.pendingBoxesDirty = false;
    }
    return { snapshot, includeBoxes };
  }

  public step(dt: number, includeCosmetics = true, compactTick = false): MatchSnapshot {
    setCircuitTrack(this.trackId);
    this.pendingEvents = [];
    const { finishedNow } = this.advanceTick(dt);
    return this.flushSnapshot(
      finishedNow ? true : includeCosmetics,
      finishedNow ? false : compactTick,
    ).snapshot;
  }

  private stepPlayingSubstep(subDt: number): boolean {
    this.simStep += 1;
    if (this.fixedStep) {
      this.raceElapsedMs = this.simStep * (1000 / 60);
    } else {
      this.raceElapsedMs += subDt * 1000;
    }
    this.timeRemainingMs = Math.max(0, this.totalDurationMs - this.raceElapsedMs);

    if (this.finishCountdownMs !== null) {
      this.finishCountdownMs = Math.max(0, this.finishCountdownMs - subDt * 1000);
    }

    // Step item pickups and rotate powerup kind cleanly on respawn
    if (this.allowedPowerups.length > 0) {
      for (const box of this.itemBoxes) {
        if (!box.active) {
          box.respawnTimer -= subDt;
          if (box.respawnTimer <= 0) {
            box.active = true;
            box.respawnTimer = 0;
            box.kind =
              this.allowedPowerups[Math.floor(Math.random() * this.allowedPowerups.length)];
          }
        }
      }
    }

    // Step cars
    for (const car of this.cars) {
      this.stepCar(car, subDt);
    }

    // Car-to-car elastic collisions
    this.resolveCarCollisions();

    // Step projectiles, bombs, shockwaves, lightning strikes
    this.stepProjectiles(subDt);
    this.stepBombs(subDt);
    this.stepShockwaves(subDt);
    this.stepLightningStrikes(subDt);

    // Update rankings
    this.updateStandings();

    // Knockout elimination timer tick
    if (this.raceFormat === 'knockout') {
      const aliveCars = this.cars.filter((c) => !c.eliminated);
      if (aliveCars.length <= 1) {
        if (aliveCars.length === 1) {
          const champ = aliveCars[0];
          champ.finished = true;
          champ.finishTimeMs = Math.round(this.raceElapsedMs);
          champ.finishOrder = 1;
          this.winnerPlayerId = champ.playerId;
        }
        this.status = 'finished';
        return true;
      }
      this.knockoutTimerMs = Math.max(0, this.knockoutTimerMs - subDt * 1000);
      if (this.knockoutTimerMs <= 0) {
        const finishedByKo = this.triggerKnockoutElimination();
        this.updateStandings();
        if (finishedByKo) {
          return true;
        }
      }
    }

    // Record lag-compensation transform snapshot ring (~400ms history at 60Hz)
    const carFrame = new Map<
      string,
      { pos: Vec3; yaw: number; progress: number; destroyed: boolean; finished: boolean }
    >();
    for (const c of this.cars) {
      carFrame.set(c.playerId, {
        pos: { x: c.pos.x, y: c.pos.y, z: c.pos.z },
        yaw: c.yaw,
        progress: c.progress,
        destroyed: c.destroyedTimer > 0,
        finished: c.finished,
      });
    }
    this.historyRing.push({ elapsedMs: this.raceElapsedMs, cars: carFrame });
    if (this.historyRing.length > 32) {
      this.historyRing.shift();
    }

    // Check match completion (keep a 15s grace window for transient disconnects so brief hiccups never abort the race)
    const allFinished =
      this.raceFormat === 'knockout'
        ? this.cars.filter((c) => !c.eliminated && (c.connected || c.disconnectSec < 15)).length <= 1
        : this.cars.every((c) => c.finished || (!c.connected && c.disconnectSec >= 15));
    if (
      allFinished ||
      this.timeRemainingMs <= 0 ||
      (this.finishCountdownMs !== null && this.finishCountdownMs <= 0)
    ) {
      if (this.raceFormat === 'knockout') {
        const remainingAlive = [...this.cars]
          .filter((c) => !c.eliminated)
          .sort((a, b) => a.rank - b.rank);
        if (remainingAlive.length > 0) {
          remainingAlive[0].finished = true;
          remainingAlive[0].finishTimeMs = Math.round(this.raceElapsedMs);
          this.winnerPlayerId = remainingAlive[0].playerId;
        }
      }
      this.status = 'finished';
      if (!this.winnerPlayerId && this.cars.length > 0) {
        const sorted = [...this.cars].sort((a, b) => a.rank - b.rank);
        this.winnerPlayerId = sorted[0].playerId;
      }
      return true;
    }
    return false;
  }

  private triggerKnockoutElimination(): boolean {
    const alive = [...this.cars]
      .filter((c) => !c.eliminated && !c.finished)
      .sort((a, b) => {
        const aDisc = !a.connected && a.disconnectSec >= 10 ? 1 : 0;
        const bDisc = !b.connected && b.disconnectSec >= 10 ? 1 : 0;
        if (aDisc !== bDisc) return aDisc - bDisc;
        return b.progress - a.progress;
      });
    if (alive.length <= 1) return false;

    const victim = alive[alive.length - 1];
    victim.eliminated = true;
    victim.eliminatedAtMs = Math.round(this.raceElapsedMs);
    victim.heldItem = null;
    victim.heldItem2 = null;
    victim.turboTimer = 0;
    victim.shieldTimer = 0;
    victim.slowTimer = 0;
    victim.oilSpinTimer = 0;
    victim.destroyedTimer = 0;
    victim.drifting = false;
    victim.vx *= 0.4;
    victim.vz *= 0.4;
    victim.speed *= 0.4;
    this.setCarNotice(victim, 'SEI STATO ELIMINATO!', 4.5);
    this.pendingEvents.push({
      type: 'car_knockout',
      playerId: victim.playerId,
      pos: { ...victim.pos },
      label: victim.username,
    });

    this.knockoutRound += 1;
    this.lastEliminatedName = victim.username;
    this.knockoutTimerMs = this.knockoutIntervalSec * 1000;

    const remaining = this.cars.filter((c) => !c.eliminated);
    if (remaining.length <= 1) {
      if (remaining.length === 1) {
        const champ = remaining[0];
        champ.finished = true;
        champ.finishTimeMs = Math.round(this.raceElapsedMs);
        champ.finishOrder = 1;
        this.winnerPlayerId = champ.playerId;
        this.setCarNotice(champ, 'VITTORIA! Ultimo Sopravvissuto!', 5.0);
        this.pendingEvents.push({ type: 'finish', playerId: champ.playerId, pos: { ...champ.pos } });
      }
      this.updateStandings();
      this.status = 'finished';
      return true;
    }
    return false;
  }

  private setCarNotice(car: InternalCar, msg: string, sec = 2.4): void {
    car.notice = msg;
    car.noticeTimer = sec;
  }

  private notifyAttackerHit(
    ownerId: string,
    hitNames: string[],
    shieldNames: string[],
    hitVerbSingle: (name: string) => string,
    hitVerbMulti: (summary: string) => string,
    shieldVerb: (name: string) => string,
  ): void {
    const owner = this.cars.find((o) => o.playerId === ownerId);
    if (!owner) return;
    if (hitNames.length === 1) {
      this.setCarNotice(owner, hitVerbSingle(hitNames[0]), 2.6);
    } else if (hitNames.length > 1) {
      const summary =
        hitNames.length === 2
          ? `${hitNames[0]} e ${hitNames[1]}`
          : `${hitNames[0]} e altri ${hitNames.length - 1}`;
      this.setCarNotice(owner, hitVerbMulti(summary), 2.6);
    } else if (shieldNames.length > 0) {
      this.setCarNotice(owner, shieldVerb(shieldNames[0]), 2.4);
    }
  }

  private stepCar(car: InternalCar, dt: number): void {
    if (car.noticeTimer > 0) {
      car.noticeTimer = Math.max(0, car.noticeTimer - dt);
      if (car.noticeTimer <= 0) car.notice = '';
    }

    car.turboTimer = Math.max(0, car.turboTimer - dt);
    car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    car.slowTimer = Math.max(0, car.slowTimer - dt);
    car.oilSpinTimer = Math.max(0, car.oilSpinTimer - dt);
    car.mudHitCooldown = Math.max(0, car.mudHitCooldown - dt);
    car.hitTimer = Math.max(0, car.hitTimer - dt);
    car.repairTimer = Math.max(0, car.repairTimer - dt);
    car.invulnTimer = Math.max(0, car.invulnTimer - dt);
    car.wallCooldown = Math.max(0, car.wallCooldown - dt);
    car.wallFxCooldown = Math.max(0, car.wallFxCooldown - dt);
    car.colDmgCooldown = Math.max(0, car.colDmgCooldown - dt);

    if (car.eliminated) {
      const dec = Math.pow(0.14, dt);
      car.vx *= dec;
      car.vz *= dec;
      car.pos.x += car.vx * dt;
      car.pos.z += car.vz * dt;
      const eProj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
      car.onShortcut = eProj.onShortcut;
      car.sampleHint = eProj.sample.idx;
      const maxLat = Math.max(1.4, eProj.halfWidth - 1.0);
      if (eProj.absLateral > maxLat) {
        const sign = eProj.signedLateral >= 0 ? 1 : -1;
        car.pos.x = eProj.sample.pos.x + eProj.sample.right.x * sign * maxLat;
        car.pos.z = eProj.sample.pos.z + eProj.sample.right.z * sign * maxLat;
      }
      car.pos.y = eProj.groundY + 0.08;
      car.velY = 0;
      car.grounded = true;
      car.speed = Math.hypot(car.vx, car.vz);
      car.yawVel *= dec;
      car.drifting = false;
      car.onMud = false;
      car.pitch *= dec;
      car.roll *= dec;
      car.suspPos *= dec;
      return;
    }

    // Destroyed / demolition skid & grounded recovery state
    if (car.destroyedTimer > 0) {
      car.destroyedTimer = Math.max(0, car.destroyedTimer - dt);
      const dec = Math.pow(0.14, dt);
      car.vx *= dec;
      car.vz *= dec;
      car.pos.x += car.vx * dt;
      car.pos.z += car.vz * dt;
      const wreckProj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
      car.onShortcut = wreckProj.onShortcut;
      car.sampleHint = wreckProj.sample.idx;
      const maxWreckLat = Math.max(1.5, wreckProj.halfWidth - 1.15);
      if (wreckProj.absLateral > maxWreckLat) {
        const sign = wreckProj.signedLateral >= 0 ? 1 : -1;
        car.pos.x = wreckProj.sample.pos.x + wreckProj.sample.right.x * sign * maxWreckLat;
        car.pos.z = wreckProj.sample.pos.z + wreckProj.sample.right.z * sign * maxWreckLat;
        car.vx *= 0.4;
        car.vz *= 0.4;
      }
      if (!car.grounded || car.pos.y > wreckProj.groundY + 0.14) {
        car.velY -= 23.5 * dt;
        car.pos.y += car.velY * dt;
        if (car.pos.y <= wreckProj.groundY + 0.08) {
          car.pos.y = wreckProj.groundY + 0.08;
          car.velY = 0;
          car.grounded = true;
        }
      } else {
        car.pos.y = wreckProj.groundY + 0.08;
        car.velY = 0;
      }
      car.speed = Math.hypot(car.vx, car.vz);
      car.yawVel *= dec;
      car.drifting = false;
      car.driftCharge = 0;
      car.slipRatio = 0;
      car.onMud = false;
      if (car.destroyedTimer <= 0) {
        car.pos.x = wreckProj.sample.pos.x;
        car.pos.y = wreckProj.sample.pos.y + 0.08;
        car.pos.z = wreckProj.sample.pos.z;
        car.vx = 0;
        car.vz = 0;
        car.velY = 0;
        car.yawVel = 0;
        car.speed = 0;
        car.gear = 1;
        car.gearShiftTimer = 0;
        car.pitch = 0;
        car.roll = 0;
        car.suspPos = 0;
        car.suspVel = 0;
        car.grounded = true;
        car.yaw = Math.atan2(wreckProj.sample.dir.x, wreckProj.sample.dir.z);
        car.hp = 85;
        car.invulnTimer = 2.5;
        car.slowTimer = 0;
        car.oilSpinTimer = 0;
        this.setCarNotice(car, 'Auto riparata e rimessa in pista!', 2.2);
        this.pendingEvents.push({ type: 'car_respawn', playerId: car.playerId, pos: { ...car.pos } });
      }
      car.queuedUseItem = false;
      car.queuedUseItem2 = false;
      return;
    }

    if (car.finished) {
      car.queuedUseItem = false;
      car.queuedUseItem2 = false;
      this.stepFinishedCarParking(car, dt);
      car.progress = this.totalLaps + (1_000_000 - (car.finishTimeMs || 999_999)) / 1_000_000;
      return;
    }

    car.useItem1Cooldown = Math.max(0, car.useItem1Cooldown - dt);
    car.useItem2Cooldown = Math.max(0, car.useItem2Cooldown - dt);

    const useItemNow = Boolean(car.input.useItem) || car.queuedUseItem;
    car.queuedUseItem = false;
    if (useItemNow && !car.prevUseItem && car.useItem1Cooldown <= 0 && car.heldItem && !car.finished) {
      this.activatePowerup(car, car.heldItem);
      car.heldItem = null;
      car.useItem1Cooldown = 0.12;
    }
    car.prevUseItem = Boolean(car.input.useItem);

    const useItem2Now = Boolean(car.input.useItem2) || car.queuedUseItem2;
    car.queuedUseItem2 = false;
    if (useItem2Now && !car.prevUseItem2 && car.useItem2Cooldown <= 0 && car.heldItem2 && !car.finished) {
      this.activatePowerup(car, car.heldItem2);
      car.heldItem2 = null;
      car.useItem2Cooldown = 0.12;
    }
    car.prevUseItem2 = Boolean(car.input.useItem2);
    car.prevDrift = false;

    const preCarX = car.pos.x;
    const preCarY = car.pos.y;
    const preCarZ = car.pos.z;
    const res = stepCarPhysicsKinematics(car, car.input, dt, false);
    let proj = res.proj;
    car.onMud = res.onMud;
    if (res.launchedFromRamp) {
      this.pendingEvents.push({ type: 'car_jump', playerId: car.playerId, pos: { ...car.pos } });
    }
    if (res.landedImpact > 3.5) {
      this.pendingEvents.push({ type: 'car_land', playerId: car.playerId, pos: { ...car.pos } });
    }
    if (res.hitBoostPad) {
      this.pendingEvents.push({ type: 'car_turbo', playerId: car.playerId, pos: { ...car.pos } });
    }

    // Guardrail impact visual/audio feedback & energy loss
    if (!car.finished && res.wallImpactSpeed > 1.8) {
      const contactPos = res.wallContactPos || { ...car.pos };
      let dealtCrashDmg = false;
      if (res.wallImpactSpeed > 2.8 && car.wallCooldown <= 0) {
        const dmg = Math.round(Math.min(18, Math.max(3, (res.wallImpactSpeed - 2.0) * 0.95)));
        car.wallCooldown = 0.45;
        if (car.invulnTimer <= 0 && car.destroyedTimer <= 0) {
          car.wallFxCooldown = 0.28;
          this.applyCrashDamage(car, dmg, `Urto ostacolo! -${dmg} Energia`, contactPos, 'car_wall_hit');
          dealtCrashDmg = true;
          if (car.destroyedTimer > 0) return;
        }
      }
      if (!dealtCrashDmg && car.wallFxCooldown <= 0) {
        car.wallFxCooldown = 0.28;
        this.pendingEvents.push({
          type: 'car_wall_hit',
          playerId: car.playerId,
          pos: contactPos,
        });
      }
    }

    // Wrong-way ("contromano") detection & automatic forward repositioning
    if (!car.finished && car.grounded) {
      const fwdDot =
        Math.sin(car.yaw) * proj.sample.dir.x + Math.cos(car.yaw) * proj.sample.dir.z;
      const velDot = car.vx * proj.sample.dir.x + car.vz * proj.sample.dir.z;
      if (fwdDot < -0.22 && (velDot < -2.0 || Math.abs(car.speed) > 3.5)) {
        car.wrongWayTimer += dt;
        if (car.wrongWayTimer > 0.22 && car.noticeTimer <= 0.1) {
          this.setCarNotice(car, 'Contromano! Girati!', 0.65);
        }
        if (car.wrongWayTimer >= 0.72 || (velDot < -7.5 && fwdDot < -0.45)) {
          const safeLat = Math.max(
            -proj.halfWidth * 0.45,
            Math.min(proj.halfWidth * 0.45, proj.signedLateral),
          );
          car.pos.x = proj.sample.pos.x + proj.sample.right.x * safeLat;
          car.pos.z = proj.sample.pos.z + proj.sample.right.z * safeLat;
          car.pos.y = proj.groundY + 0.08;
          car.yaw = Math.atan2(proj.sample.dir.x, proj.sample.dir.z);
          car.yawVel = 0;
          car.speed = 9;
          car.vx = Math.sin(car.yaw) * 9;
          car.vz = Math.cos(car.yaw) * 9;
          car.wrongWayTimer = 0;
          this.setCarNotice(car, 'Contromano! Auto riposizionata', 1.8);
          this.pendingEvents.push({ type: 'car_respawn', playerId: car.playerId, pos: { ...car.pos } });
          proj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
        }
      } else {
        car.wrongWayTimer = Math.max(0, car.wrongWayTimer - dt * 2.2);
      }
    } else {
      car.wrongWayTimer = 0;
    }

    // Check visible 3D Powerup Pickups with swept substeps (fills slot 1, then slot 2)
    if (!car.finished && (!car.heldItem || !car.heldItem2)) {
      for (const box of this.itemBoxes) {
        if (!box.active) continue;
        let hitBox = false;
        for (let k = 1; k <= 3; k++) {
          const f = k / 3;
          const sx = preCarX + (car.pos.x - preCarX) * f;
          const sy = preCarY + (car.pos.y - preCarY) * f;
          const sz = preCarZ + (car.pos.z - preCarZ) * f;
          const dx = sx - box.pos.x;
          const dz = sz - box.pos.z;
          if (dx * dx + dz * dz <= 2.65 * 2.65 && Math.abs(sy - box.pos.y) < 2.8) {
            hitBox = true;
            break;
          }
        }
        if (hitBox) {
          if (!car.heldItem) {
            car.heldItem = box.kind;
          } else if (!car.heldItem2) {
            car.heldItem2 = box.kind;
          }
          box.active = false;
          box.respawnTimer = 6.0;
          this.pendingEvents.push({ type: 'car_box', playerId: car.playerId, pos: { ...box.pos } });
          break;
        }
      }
    }

    // Lap crossing check
    if (!car.finished) {
      const curT = proj.lapProgressT;
      if (car.prevProgressT > 0.78 && curT < 0.22) {
        car.virtualLap += 1;
        if (this.raceFormat !== 'knockout' && car.virtualLap > this.totalLaps) {
          car.finished = true;
          car.finishTimeMs = Math.round(this.raceElapsedMs);
          this.finishedCounter += 1;
          car.finishOrder = this.finishedCounter;
          car.heldItem = null;
          car.heldItem2 = null;
          car.turboTimer = 0;
          car.drifting = false;
          if (!this.winnerPlayerId) {
            this.winnerPlayerId = car.playerId;
            this.finishCountdownMs = 30_000;
          }
          this.setCarNotice(car, `${car.finishOrder}° Posto!`, 4.0);
          this.pendingEvents.push({ type: 'finish', playerId: car.playerId, pos: { ...car.pos } });
        } else if (car.virtualLap >= 2) {
          this.setCarNotice(
            car,
            this.raceFormat === 'knockout'
              ? `Giro ${car.virtualLap}!`
              : `Giro ${car.virtualLap}/${this.totalLaps}!`,
            2.2,
          );
          this.pendingEvents.push({ type: 'car_lap', playerId: car.playerId, pos: { ...car.pos } });
        }
      } else if (car.prevProgressT < 0.22 && curT > 0.78 && car.virtualLap > 0) {
        car.virtualLap = Math.max(0, car.virtualLap - 1);
      }
      car.prevProgressT = curT;
      car.progress = car.virtualLap <= 0 ? curT - 1 : car.virtualLap - 1 + curT;
    } else {
      car.progress = this.totalLaps + (1_000_000 - (car.finishTimeMs || 999_999)) / 1_000_000;
    }
  }

  private stepFinishedCarParking(car: InternalCar, dt: number): void {
    const slot = getFinishParkingSlot(Math.max(0, (car.finishOrder || 1) - 1));
    const dx = slot.pos.x - car.pos.x;
    const dz = slot.pos.z - car.pos.z;
    const dist = Math.hypot(dx, dz);

    car.drifting = false;
    car.turboTimer = 0;
    car.slowTimer = 0;
    car.onMud = false;
    car.gear = 1;

    if (dist > 1.35) {
      const targetYaw = Math.atan2(dx, dz);
      const diff = wrapAngle(targetYaw - car.yaw);
      car.steerAngle = Math.max(-0.4, Math.min(0.4, -diff * 0.8));
      car.yaw = wrapAngle(car.yaw + diff * Math.min(1, dt * 6.5));
      const desiredSpeed = Math.min(24, Math.max(6.5, dist * 1.45));
      car.speed = car.speed + (desiredSpeed - car.speed) * Math.min(1, dt * 3.8);
      car.vx = Math.sin(car.yaw) * car.speed;
      car.vz = Math.cos(car.yaw) * car.speed;
      car.pos.x += car.vx * dt;
      car.pos.z += car.vz * dt;
      const proj = projectToCircuit(car.pos.x, car.pos.z, false, car.sampleHint);
      car.sampleHint = proj.sample.idx;
      car.pos.y = proj.groundY + 0.08;
      car.pitch *= Math.pow(0.05, dt);
      car.roll = Math.max(-0.06, Math.min(0.06, diff * 0.12));
    } else {
      const settle = Math.min(1, dt * 5.2);
      car.pos.x += dx * settle;
      car.pos.z += dz * settle;
      car.pos.y = slot.pos.y;
      car.yaw = wrapAngle(car.yaw + wrapAngle(slot.yaw - car.yaw) * settle);
      car.steerAngle *= Math.pow(0.04, dt);
      car.speed = Math.max(0, car.speed - 26 * dt);
      car.vx = Math.sin(car.yaw) * car.speed;
      car.vz = Math.cos(car.yaw) * car.speed;
      car.pitch *= Math.pow(0.03, dt);
      car.roll *= Math.pow(0.03, dt);
    }
    car.suspPos *= Math.pow(0.04, dt);
    car.suspVel = 0;
  }

  private resolveCarCollisions(): void {
    const pairImpacts = new Map<
      number,
      { a: InternalCar; b: InternalCar; impactMag: number; contactPos: Vec3 }
    >();
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.cars.length; i++) {
        const a = this.cars[i];
        if (a.destroyedTimer > 0 || a.finished || a.eliminated) continue;
        for (let j = i + 1; j < this.cars.length; j++) {
          const b = this.cars[j];
          if (b.destroyedTimer > 0 || b.finished || b.eliminated) continue;
          const col = resolveCarBodyPair(a, b);
          if (col.collided && col.impactMag > 2.4) {
            const key = (i << 8) | j;
            const prev = pairImpacts.get(key);
            if (!prev || col.impactMag > prev.impactMag) {
              pairImpacts.set(key, {
                a,
                b,
                impactMag: col.impactMag,
                contactPos: col.contactPos,
              });
            }
          }
        }
      }
    }

    for (const hit of pairImpacts.values()) {
      const { a, b, impactMag, contactPos } = hit;
      const specA = getCarPhysicsSpec(a.carConfig.modelId);
      this.pendingEvents.push({
        type: 'car_collision',
        playerId: a.playerId,
        targetId: b.playerId,
        pos: contactPos,
      });

      if (impactMag > 3.8) {
        const specB = getCarPhysicsSpec(b.carConfig.modelId);
        if (a.colDmgCooldown <= 0) {
          const dmgA = Math.round(
            Math.min(16, Math.max(4, (impactMag - 3.0) * 0.72 * (specB.collisionMassFactor / specA.collisionMassFactor))),
          );
          a.colDmgCooldown = 0.55;
          this.applyCrashDamage(a, dmgA, `Collisione! -${dmgA} Energia`, contactPos, null);
        }
        if (b.colDmgCooldown <= 0) {
          const dmgB = Math.round(
            Math.min(16, Math.max(4, (impactMag - 3.0) * 0.72 * (specA.collisionMassFactor / specB.collisionMassFactor))),
          );
          b.colDmgCooldown = 0.55;
          this.applyCrashDamage(b, dmgB, `Collisione! -${dmgB} Energia`, contactPos, null);
        }
      }
    }
  }

  private activatePowerup(car: InternalCar, kind: CarPowerupKind): void {
    if (this.disabledPowerupSet.has(kind)) return;
    const fwdX = Math.sin(car.yaw);
    const fwdZ = Math.cos(car.yaw);

    if (kind === 'turbo') {
      const spec = getCarPhysicsSpec(car.carConfig.modelId);
      car.turboTimer = 3.2;
      car.speed = Math.max(car.speed, spec.topSpeedMs + 9.0);
      car.vx = fwdX * car.speed;
      car.vz = fwdZ * car.speed;
      this.setCarNotice(car, 'TURBO ATTIVO!', 1.8);
      this.pendingEvents.push({ type: 'car_turbo', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'wrench') {
      car.hp = Math.min(car.maxHp, car.hp + 40);
      car.slowTimer = 0;
      car.oilSpinTimer = 0;
      car.repairTimer = 1.5;
      this.setCarNotice(car, '+40 Energia Riparata!', 1.8);
      this.pendingEvents.push({ type: 'car_repair', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'shield') {
      car.shieldTimer = 6.0;
      this.setCarNotice(car, 'Scudo Protettivo Attivo!', 2.0);
      this.pendingEvents.push({ type: 'car_shield', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'shockwave') {
      this.shockwaves.push({
        id: `sw_${this.seq++}`,
        ownerId: car.playerId,
        pos: { x: car.pos.x, y: car.pos.y + 0.55, z: car.pos.z },
        radius: 1.6,
        maxRadius: 16.5,
        life: 0.72,
        maxLife: 0.72,
        hitPlayers: new Set([car.playerId]),
      });
      this.setCarNotice(car, 'Onda Elettrica!', 1.6);
      this.pendingEvents.push({ type: 'car_shockwave', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'bomb' || kind === 'oil_slick' || kind === 'mud_trap') {
      const dropBack = kind === 'bomb' ? 3.0 : 3.2;
      const rawBx = car.pos.x - fwdX * dropBack;
      const rawBz = car.pos.z - fwdZ * dropBack;
      const bProj = projectToCircuit(rawBx, rawBz, car.onShortcut, car.sampleHint);
      const maxLat = Math.max(1.2, bProj.halfWidth - 1.2);
      const clampedLat = Math.max(-maxLat, Math.min(maxLat, bProj.signedLateral));
      const bx = bProj.sample.pos.x + bProj.sample.right.x * clampedLat;
      const bz = bProj.sample.pos.z + bProj.sample.right.z * clampedLat;
      const yOff = kind === 'bomb' ? 0.55 : 0.14;
      const bombPos = { x: bx, y: bProj.groundY + yOff, z: bz };
      this.bombs.push({
        id: `${kind === 'oil_slick' ? 'oil' : kind === 'mud_trap' ? 'mud' : 'bm'}_${this.seq++}`,
        kind,
        ownerId: car.playerId,
        pos: bombPos,
        armTimer: kind === 'bomb' ? 0.75 : 0.55,
        life: kind === 'mud_trap' ? 24.0 : kind === 'oil_slick' ? 16.0 : 45.0,
      });
      this.setCarNotice(
        car,
        kind === 'oil_slick'
          ? "Macchia d'Olio piazzata!"
          : kind === 'mud_trap'
            ? 'Trappola Fango piazzata!'
            : 'Bomba piazzata dietro di te!',
        1.8,
      );
      this.pendingEvents.push({ type: 'car_bomb_drop', playerId: car.playerId, pos: bombPos, label: kind });
      return;
    }

    if (kind === 'triple_missile') {
      const rawX = car.pos.x + fwdX * 3.5;
      const rawZ = car.pos.z + fwdZ * 3.5;
      const mProj = projectToCircuit(rawX, rawZ, car.onShortcut, car.sampleHint);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);
      const baseSpeed = Math.max(92, car.speed + 40);
      for (const offset of [-1, 0, 1]) {
        const ox = rawX + rightX * (offset * 1.45);
        const oz = rawZ + rightZ * (offset * 1.45);
        const oProj = projectToCircuit(ox, oz, car.onShortcut, mProj.sample.idx);
        const maxLat = Math.max(1.0, oProj.halfWidth - 0.9);
        const clampedLat = Math.max(-maxLat, Math.min(maxLat, oProj.signedLateral));
        const sx = oProj.sample.pos.x + oProj.sample.right.x * clampedLat;
        const sz = oProj.sample.pos.z + oProj.sample.right.z * clampedLat;
        const launchYaw = wrapAngle(car.yaw + offset * 0.045);
        this.projectiles.push({
          id: `tr_${this.seq++}`,
          kind: 'straight_rocket',
          ownerId: car.playerId,
          targetId: null,
          pos: { x: sx, y: oProj.groundY + 0.72, z: sz },
          yaw: launchYaw,
          speed: baseSpeed,
          life: 2.6,
          hitCooldown: 0.06,
          onShortcut: oProj.onShortcut,
          sampleHint: oProj.sample.idx,
        });
      }
      this.setCarNotice(car, 'Triplo Missile lanciato!', 1.8);
      this.pendingEvents.push({ type: 'car_missile', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'leader_missile') {
      const activeRivals = this.cars.filter(
        (r) => r.playerId !== car.playerId && r.destroyedTimer <= 0 && !r.finished && !r.eliminated,
      );
      const rankedRivals = [...activeRivals].sort((a, b) => a.rank - b.rank);
      const leaderTarget = rankedRivals[0] || null;

      const rawX = car.pos.x + fwdX * 3.5;
      const rawZ = car.pos.z + fwdZ * 3.5;
      const mProj = projectToCircuit(rawX, rawZ, car.onShortcut, car.sampleHint);
      const maxLat = Math.max(1.2, mProj.halfWidth - 1.15);
      const clampedLat = Math.max(-maxLat, Math.min(maxLat, mProj.signedLateral));
      const spawnX = mProj.sample.pos.x + mProj.sample.right.x * clampedLat;
      const spawnZ = mProj.sample.pos.z + mProj.sample.right.z * clampedLat;
      const trackYaw = Math.atan2(mProj.sample.dir.x, mProj.sample.dir.z);
      const yawDiff = wrapAngle(trackYaw - car.yaw);
      const safeLaunchYaw = Math.abs(yawDiff) > 0.75
        ? wrapAngle(car.yaw + yawDiff * 0.65)
        : car.yaw;

      this.projectiles.push({
        id: `lm_${this.seq++}`,
        kind: 'leader_missile',
        ownerId: car.playerId,
        targetId: leaderTarget ? leaderTarget.playerId : null,
        pos: { x: spawnX, y: mProj.groundY + 3.4, z: spawnZ },
        yaw: safeLaunchYaw,
        speed: Math.max(82, car.speed + 32),
        life: 11.5,
        hitCooldown: 0.14,
        onShortcut: mProj.onShortcut,
        sampleHint: mProj.sample.idx,
      });
      this.setCarNotice(
        car,
        leaderTarget ? `Colpo del Leader su ${leaderTarget.username}!` : 'Colpo del Leader lanciato!',
        2.2,
      );
      this.pendingEvents.push({ type: 'car_missile', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'homing_missile') {
      const activeRivals = this.cars.filter(
        (r) => r.playerId !== car.playerId && r.destroyedTimer <= 0 && !r.finished && !r.eliminated,
      );
      const aheadRivals = activeRivals
        .filter((r) => this.getLagCompensatedCarPose(r, car.playerId).progress > car.progress)
        .sort((a, b) => a.progress - b.progress);
      const nearestRivals = [...activeRivals].sort((a, b) => {
        const pa = this.getLagCompensatedCarPose(a, car.playerId).pos;
        const pb = this.getLagCompensatedCarPose(b, car.playerId).pos;
        const da = Math.hypot(pa.x - car.pos.x, pa.z - car.pos.z);
        const db = Math.hypot(pb.x - car.pos.x, pb.z - car.pos.z);
        return da - db;
      });
      const ahead = aheadRivals[0] || nearestRivals[0] || null;

      // Spawn clearly ahead of the nose inside road boundaries aligned smoothly toward track forward
      const rawX = car.pos.x + fwdX * 3.5;
      const rawZ = car.pos.z + fwdZ * 3.5;
      const mProj = projectToCircuit(rawX, rawZ, car.onShortcut, car.sampleHint);
      const maxLat = Math.max(1.2, mProj.halfWidth - 1.15);
      const clampedLat = Math.max(-maxLat, Math.min(maxLat, mProj.signedLateral));
      const spawnX = mProj.sample.pos.x + mProj.sample.right.x * clampedLat;
      const spawnZ = mProj.sample.pos.z + mProj.sample.right.z * clampedLat;
      const trackYaw = Math.atan2(mProj.sample.dir.x, mProj.sample.dir.z);
      const yawDiff = wrapAngle(trackYaw - car.yaw);
      const safeLaunchYaw = Math.abs(yawDiff) > 0.75
        ? wrapAngle(car.yaw + yawDiff * 0.65)
        : car.yaw;

      this.projectiles.push({
        id: `hm_${this.seq++}`,
        kind: 'homing_missile',
        ownerId: car.playerId,
        targetId: ahead ? ahead.playerId : null,
        pos: { x: spawnX, y: mProj.groundY + 0.72, z: spawnZ },
        yaw: safeLaunchYaw,
        speed: Math.max(72, car.speed + 26),
        life: 8.5,
        hitCooldown: 0.14,
        onShortcut: mProj.onShortcut,
        sampleHint: mProj.sample.idx,
      });
      this.setCarNotice(
        car,
        ahead ? `Missile su ${ahead.username}!` : 'Missile lanciato!',
        2.0,
      );
      this.pendingEvents.push({ type: 'car_missile', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'lightning') {
      const ranked = [...this.cars]
        .filter((r) => r.playerId !== car.playerId && !r.finished && !r.eliminated && r.destroyedTimer <= 0)
        .sort((a, b) => a.rank - b.rank);
      const leader = ranked[0] || car;
      const leaderProj = projectToCircuit(
        leader.pos.x,
        leader.pos.z,
        leader.onShortcut,
        leader.sampleHint,
      );

      // Spawn lightning strikes many meters ahead of the 1st-place driver along their track route
      for (let k = 0; k < 4; k++) {
        const stepAhead = (7 + k * 3) * aiLookScale(); // ~65m to ~145m ahead of the leader
        let targetSample = CIRCUIT_SAMPLES[0];
        if (leaderProj.onShortcut) {
          const altIdx = leaderProj.sample.idx + stepAhead;
          if (altIdx < CIRCUIT_ALT_SAMPLES.length) {
            targetSample = CIRCUIT_ALT_SAMPLES[altIdx];
          } else {
            const overflow = altIdx - CIRCUIT_ALT_SAMPLES.length;
            const mergeMainIdx = Math.min(
              CIRCUIT_SAMPLES.length - 1,
              CIRCUIT_ALT_MERGE_MAIN_IDX + overflow,
            );
            targetSample = CIRCUIT_SAMPLES[mergeMainIdx];
          }
        } else {
          targetSample =
            CIRCUIT_SAMPLES[(leaderProj.sample.idx + stepAhead) % CIRCUIT_SAMPLES.length];
        }

        const latOff = (k % 2 === 0 ? -1 : 1) * 2.2;
        const px = targetSample.pos.x + targetSample.right.x * latOff;
        const pz = targetSample.pos.z + targetSample.right.z * latOff;
        this.lightningStrikes.push({
          id: `lt_${this.seq++}`,
          ownerId: car.playerId,
          pos: { x: px, y: targetSample.pos.y + 0.1, z: pz },
          radius: 4.8,
          warnTimer: 1.05 + k * 0.14,
          activeTimer: 0.65,
          triggered: false,
          hitPlayers: new Set(),
        });
      }
      this.setCarNotice(car, `Tempesta di Fulmini avanti a ${leader.username}!`, 2.2);
      this.pendingEvents.push({
        type: 'car_lightning_warn',
        playerId: car.playerId,
        targetId: leader.playerId,
        pos: { ...leader.pos },
      });
    }
  }

  private applyCrashDamage(
    target: InternalCar,
    damage: number,
    hitNotice: string,
    eventPos?: Vec3,
    emitCrashEvent: 'car_wall_hit' | null = 'car_wall_hit',
  ): void {
    if (target.destroyedTimer > 0 || target.invulnTimer > 0 || target.eliminated) return;

    if (target.shieldTimer > 0) {
      target.shieldTimer = 0;
      this.setCarNotice(target, 'Urto assorbito dallo Scudo!', 1.5);
      this.pendingEvents.push({
        type: 'car_shield_block',
        playerId: target.playerId,
        pos: eventPos ? { ...eventPos } : { ...target.pos },
      });
      return;
    }

    target.hp = Math.max(0, target.hp - damage);
    target.hitTimer = 0.18;
    target.vx *= 0.88;
    target.vz *= 0.88;
    target.speed *= 0.88;
    this.setCarNotice(target, hitNotice, 1.4);
    if (emitCrashEvent) {
      this.pendingEvents.push({
        type: emitCrashEvent,
        playerId: target.playerId,
        pos: eventPos ? { ...eventPos } : { ...target.pos },
      });
    }

    if (target.hp <= 0) {
      this.triggerCarDestruction(target);
    }
  }

  private applyDamage(
    target: InternalCar,
    damage: number,
    hitNotice: string,
    canBeShielded = true,
  ): 'hit' | 'shielded' | 'ignored' {
    if (target.destroyedTimer > 0 || target.invulnTimer > 0 || target.eliminated) return 'ignored';

    if (canBeShielded && target.shieldTimer > 0) {
      target.shieldTimer = 0;
      this.setCarNotice(target, 'Attacco assorbito dallo Scudo!', 2.0);
      this.pendingEvents.push({
        type: 'car_shield_block',
        playerId: target.playerId,
        pos: { ...target.pos },
      });
      return 'shielded';
    }

    target.hp = Math.max(0, target.hp - damage);
    target.hitTimer = 0.65;
    target.slowTimer = Math.max(target.slowTimer, 1.35);
    target.vx *= 0.62;
    target.vz *= 0.62;
    target.speed *= 0.62;
    this.setCarNotice(target, hitNotice, 1.8);
    this.pendingEvents.push({ type: 'car_hit', playerId: target.playerId, pos: { ...target.pos } });

    if (target.hp <= 0) {
      this.triggerCarDestruction(target);
    }
    return 'hit';
  }

  private triggerCarDestruction(target: InternalCar): void {
    target.destroyedTimer = 3.0;
    target.heldItem = null;
    target.heldItem2 = null;
    target.turboTimer = 0;
    target.oilSpinTimer = 0;
    // Retain partial momentum so the wreck skids naturally to a halt instead of freezing
    target.vx *= 0.48;
    target.vz *= 0.48;
    target.speed *= 0.48;
    this.setCarNotice(target, 'Auto distrutta! Ripristino...', 3.0);
    this.pendingEvents.push({ type: 'car_explode', playerId: target.playerId, pos: { ...target.pos } });
  }

  private stepProjectiles(dt: number): void {
    const survivors: SimProjectile[] = [];
    for (const p of this.projectiles) {
      p.life -= dt;
      p.hitCooldown = Math.max(0, p.hitCooldown - dt);
      if (p.life <= 0) continue;

      const curProj = projectToCircuit(p.pos.x, p.pos.z, p.onShortcut, p.sampleHint);
      p.onShortcut = curProj.onShortcut;
      p.sampleHint = curProj.sample.idx;

      if (p.kind === 'straight_rocket') {
        // Un-guided straight rocket: flies strictly straight at high speed, explodes if it hits a wall or rival
        const prevPX = p.pos.x;
        const prevPY = p.pos.y;
        const prevPZ = p.pos.z;

        p.pos.x += Math.sin(p.yaw) * p.speed * dt;
        p.pos.z += Math.cos(p.yaw) * p.speed * dt;

        const proj = projectToCircuit(p.pos.x, p.pos.z, p.onShortcut, p.sampleHint);
        p.onShortcut = proj.onShortcut;
        p.sampleHint = proj.sample.idx;
        p.pos.y = proj.groundY + 0.72;

        const sideSign = proj.signedLateral >= 0 ? 1 : -1;
        if (
          proj.absLateral > proj.halfWidth + 0.25 &&
          !isForkJunctionOpen(proj.onShortcut, proj.sample.idx, sideSign)
        ) {
          this.pendingEvents.push({ type: 'car_wall_hit', pos: { ...p.pos } });
          continue;
        }

        let hitCar: InternalCar | null = null;
        if (p.hitCooldown <= 0) {
          for (let k = 1; k <= 3 && !hitCar; k++) {
            const f = k / 3;
            const sx = prevPX + (p.pos.x - prevPX) * f;
            const sy = prevPY + (p.pos.y - prevPY) * f;
            const sz = prevPZ + (p.pos.z - prevPZ) * f;
            for (const c of this.cars) {
              if (c.playerId === p.ownerId || c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
              const dx = c.pos.x - sx;
              const dz = c.pos.z - sz;
              if (dx * dx + dz * dz <= 2.75 * 2.75 && Math.abs(c.pos.y - sy) < 2.6) {
                hitCar = c;
                break;
              }
            }
          }
        }

        if (hitCar) {
          const res = this.applyDamage(hitCar, 22, 'Colpito dal Triplo Missile!', true);
          if (res === 'hit') {
            this.notifyAttackerHit(
              p.ownerId,
              [hitCar.username],
              [],
              (n) => `Hai colpito ${n} col Triplo Missile!`,
              (s) => `Hai colpito ${s} col Triplo Missile!`,
              (n) => `Lo Scudo di ${n} ha parato il tuo Razzo!`,
            );
          } else if (res === 'shielded') {
            this.notifyAttackerHit(
              p.ownerId,
              [],
              [hitCar.username],
              (n) => `Hai colpito ${n} col Triplo Missile!`,
              (s) => `Hai colpito ${s} col Triplo Missile!`,
              (n) => `Lo Scudo di ${n} ha parato il tuo Razzo!`,
            );
          }
          continue;
        }
        survivors.push(p);
        continue;
      }

      if (p.kind === 'leader_missile') {
        let tgt = p.targetId
          ? this.cars.find(
              (c) => c.playerId === p.targetId && c.destroyedTimer <= 0 && !c.finished && !c.eliminated,
            )
          : undefined;
        if (!tgt) {
          const fallback = [...this.cars]
            .filter(
              (c) =>
                c.playerId !== p.ownerId &&
                c.destroyedTimer <= 0 &&
                !c.finished &&
                !c.eliminated,
            )
            .sort((a, b) => a.rank - b.rank)[0];
          if (fallback) {
            tgt = fallback;
            p.targetId = fallback.playerId;
          }
        }

        let distToTgt = 999;
        if (tgt) {
          distToTgt = Math.hypot(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z);
          let aimX = tgt.pos.x;
          let aimZ = tgt.pos.z;
          if (distToTgt > 26) {
            const tgtProj = projectToCircuit(tgt.pos.x, tgt.pos.z, tgt.onShortcut, tgt.sampleHint);
            const useAltBranch =
              curProj.onShortcut ||
              (tgt.onShortcut && curProj.sample.idx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 4 * aiLookScale());
            let aheadSample =
              CIRCUIT_SAMPLES[(curProj.sample.idx + 7 * aiLookScale()) % CIRCUIT_SAMPLES.length];
            if (useAltBranch) {
              const altIdx = curProj.onShortcut
                ? Math.min(CIRCUIT_ALT_SAMPLES.length - 1, curProj.sample.idx + 7 * aiLookScale())
                : 6 * aiLookScale();
              aheadSample = CIRCUIT_ALT_SAMPLES[altIdx];
            }
            const desiredLat = Math.max(
              -aheadSample.halfWidth * 0.72,
              Math.min(aheadSample.halfWidth * 0.72, tgtProj.signedLateral),
            );
            aimX = aheadSample.pos.x + aheadSample.right.x * desiredLat;
            aimZ = aheadSample.pos.z + aheadSample.right.z * desiredLat;
          }
          const desiredYaw = Math.atan2(aimX - p.pos.x, aimZ - p.pos.z);
          const diff = wrapAngle(desiredYaw - p.yaw);
          const maxTurn = 7.4 * dt;
          p.yaw = wrapAngle(p.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
        } else {
          const aheadSample = p.onShortcut
            ? CIRCUIT_ALT_SAMPLES[Math.min(CIRCUIT_ALT_SAMPLES.length - 1, curProj.sample.idx + 6 * aiLookScale())]
            : CIRCUIT_SAMPLES[(curProj.sample.idx + 6 * aiLookScale()) % CIRCUIT_SAMPLES.length];
          const desiredYaw = Math.atan2(aheadSample.pos.x - p.pos.x, aheadSample.pos.z - p.pos.z);
          const diff = wrapAngle(desiredYaw - p.yaw);
          p.yaw = wrapAngle(p.yaw + Math.max(-5.5 * dt, Math.min(5.5 * dt, diff)));
        }

        const prevPX = p.pos.x;
        const prevPZ = p.pos.z;
        p.pos.x += Math.sin(p.yaw) * p.speed * dt;
        p.pos.z += Math.cos(p.yaw) * p.speed * dt;

        const proj = projectToCircuit(p.pos.x, p.pos.z, p.onShortcut, p.sampleHint);
        p.onShortcut = proj.onShortcut;
        p.sampleHint = proj.sample.idx;

        const diveAlpha = tgt && distToTgt < 28 ? Math.max(0, Math.min(1, (distToTgt - 3) / 25)) : 1;
        p.pos.y = proj.groundY + 0.9 + diveAlpha * 2.5;

        const maxMissileLat = Math.max(1.2, proj.halfWidth - 0.85);
        if (proj.absLateral > maxMissileLat) {
          const sign = proj.signedLateral >= 0 ? 1 : -1;
          p.pos.x = proj.sample.pos.x + proj.sample.right.x * sign * maxMissileLat;
          p.pos.z = proj.sample.pos.z + proj.sample.right.z * sign * maxMissileLat;
        }

        let detonated = false;
        if (tgt && p.hitCooldown <= 0) {
          for (let k = 1; k <= 3; k++) {
            const f = k / 3;
            const sx = prevPX + (p.pos.x - prevPX) * f;
            const sz = prevPZ + (p.pos.z - prevPZ) * f;
            const dx = tgt.pos.x - sx;
            const dz = tgt.pos.z - sz;
            if (dx * dx + dz * dz <= 3.6 * 3.6) {
              detonated = true;
              break;
            }
          }
        }

        if (detonated && tgt) {
          const blastPos = { x: tgt.pos.x, y: tgt.pos.y + 0.65, z: tgt.pos.z };
          const BLAST_RADIUS = 7.6;
          const hitNames: string[] = [];
          const shieldNames: string[] = [];
          for (const c of this.cars) {
            if (c.playerId === p.ownerId || c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
            const d = Math.hypot(c.pos.x - blastPos.x, c.pos.z - blastPos.z);
            if (d <= BLAST_RADIUS && Math.abs(c.pos.y - tgt.pos.y) < 3.4) {
              const dmg = c.playerId === tgt.playerId ? 42 : 30;
              c.slowTimer = Math.max(c.slowTimer, 2.2);
              c.suspVel -= 3.2;
              const res = this.applyDamage(c, dmg, 'Colpito dal Colpo del Leader!', true);
              if (res === 'hit') hitNames.push(c.username);
              else if (res === 'shielded') shieldNames.push(c.username);
            }
          }
          this.notifyAttackerHit(
            p.ownerId,
            hitNames,
            shieldNames,
            (n) => `Colpo del Leader a segno su ${n}!`,
            (s) => `Colpo del Leader a segno su ${s}!`,
            (n) => `Lo Scudo di ${n} ha parato il Colpo del Leader!`,
          );
          this.pendingEvents.push({
            type: 'car_bomb_explode',
            playerId: tgt.playerId,
            pos: blastPos,
          });
          continue;
        }

        survivors.push(p);
        continue;
      }

      // Standard Track-guided homing missile
      const tgt = p.targetId
        ? this.cars.find((c) => c.playerId === p.targetId && c.destroyedTimer <= 0 && !c.eliminated)
        : undefined;

      if (tgt) {
        const distToTgt = Math.hypot(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z);
        let aimX = tgt.pos.x;
        let aimZ = tgt.pos.z;

        if (distToTgt > 26) {
          const tgtProj = projectToCircuit(tgt.pos.x, tgt.pos.z, tgt.onShortcut, tgt.sampleHint);
          const useAltBranch = curProj.onShortcut || (tgt.onShortcut && curProj.sample.idx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 4 * aiLookScale());
          let aheadSample = CIRCUIT_SAMPLES[(curProj.sample.idx + 7 * aiLookScale()) % CIRCUIT_SAMPLES.length];

          if (useAltBranch) {
            const altIdx = curProj.onShortcut
              ? Math.min(CIRCUIT_ALT_SAMPLES.length - 1, curProj.sample.idx + 7 * aiLookScale())
              : 6 * aiLookScale();
            aheadSample = CIRCUIT_ALT_SAMPLES[altIdx];
          }
          const desiredLat = Math.max(
            -aheadSample.halfWidth * 0.72,
            Math.min(aheadSample.halfWidth * 0.72, tgtProj.signedLateral),
          );
          aimX = aheadSample.pos.x + aheadSample.right.x * desiredLat;
          aimZ = aheadSample.pos.z + aheadSample.right.z * desiredLat;
        }

        const desiredYaw = Math.atan2(aimX - p.pos.x, aimZ - p.pos.z);
        const diff = wrapAngle(desiredYaw - p.yaw);
        const maxTurn = 6.4 * dt;
        p.yaw = wrapAngle(p.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
      } else {
        // No active target: follow track spline forward cleanly
        const aheadSample = p.onShortcut
          ? CIRCUIT_ALT_SAMPLES[Math.min(CIRCUIT_ALT_SAMPLES.length - 1, curProj.sample.idx + 6 * aiLookScale())]
          : CIRCUIT_SAMPLES[(curProj.sample.idx + 6 * aiLookScale()) % CIRCUIT_SAMPLES.length];
        const desiredYaw = Math.atan2(aheadSample.pos.x - p.pos.x, aheadSample.pos.z - p.pos.z);
        const diff = wrapAngle(desiredYaw - p.yaw);
        const maxTurn = 5.0 * dt;
        p.yaw = wrapAngle(p.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
      }

      const prevPX = p.pos.x;
      const prevPY = p.pos.y;
      const prevPZ = p.pos.z;

      p.pos.x += Math.sin(p.yaw) * p.speed * dt;
      p.pos.z += Math.cos(p.yaw) * p.speed * dt;

      const proj = projectToCircuit(p.pos.x, p.pos.z, p.onShortcut, p.sampleHint);
      p.onShortcut = proj.onShortcut;
      p.sampleHint = proj.sample.idx;
      p.pos.y = proj.groundY + 0.72;

      // Gently guide away from guardrails instead of exploding mid-corner
      const maxMissileLat = Math.max(1.2, proj.halfWidth - 0.85);
      if (proj.absLateral > maxMissileLat) {
        const sign = proj.signedLateral >= 0 ? 1 : -1;
        p.pos.x = proj.sample.pos.x + proj.sample.right.x * sign * maxMissileLat;
        p.pos.z = proj.sample.pos.z + proj.sample.right.z * sign * maxMissileLat;
        const trackYaw = Math.atan2(proj.sample.dir.x, proj.sample.dir.z);
        const corr = wrapAngle(trackYaw - p.yaw);
        p.yaw = wrapAngle(p.yaw + corr * 0.55);
      }

      let hitCar: InternalCar | null = null;
      if (p.hitCooldown <= 0) {
        for (let k = 1; k <= 3 && !hitCar; k++) {
          const f = k / 3;
          const sx = prevPX + (p.pos.x - prevPX) * f;
          const sy = prevPY + (p.pos.y - prevPY) * f;
          const sz = prevPZ + (p.pos.z - prevPZ) * f;
          for (const c of this.cars) {
            if (c.playerId === p.ownerId || c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
            const dx = c.pos.x - sx;
            const dz = c.pos.z - sz;
            if (dx * dx + dz * dz <= 2.85 * 2.85 && Math.abs(c.pos.y - sy) < 2.6) {
              hitCar = c;
              break;
            }
          }
        }
      }

      if (hitCar) {
        const res = this.applyDamage(hitCar, 35, 'Colpito dal Missile!', true);
        if (res === 'hit') {
          this.notifyAttackerHit(
            p.ownerId,
            [hitCar.username],
            [],
            (n) => `Hai colpito ${n} col Missile!`,
            (s) => `Hai colpito ${s} col Missile!`,
            (n) => `Lo Scudo di ${n} ha parato il tuo Missile!`,
          );
        } else if (res === 'shielded') {
          this.notifyAttackerHit(
            p.ownerId,
            [],
            [hitCar.username],
            (n) => `Hai colpito ${n} col Missile!`,
            (s) => `Hai colpito ${s} col Missile!`,
            (n) => `Lo Scudo di ${n} ha parato il tuo Missile!`,
          );
        }
        continue;
      }

      survivors.push(p);
    }
    this.projectiles = survivors;
  }

  private stepBombs(dt: number): void {
    const remaining: SimBomb[] = [];
    for (const b of this.bombs) {
      b.armTimer = Math.max(0, b.armTimer - dt);
      b.life -= dt;
      if (b.life <= 0) continue;

      if (b.kind === 'mud_trap') {
        if (b.mudNotified) {
          for (const [vid, cd] of b.mudNotified.entries()) {
            if (cd - dt <= 0) b.mudNotified.delete(vid);
            else b.mudNotified.set(vid, cd - dt);
          }
        }
        let touchedCore = false;
        for (const c of this.cars) {
          if (c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
          if (c.playerId === b.ownerId && b.armTimer > 0) continue;
          const dx = b.pos.x - c.pos.x;
          const dz = b.pos.z - c.pos.z;
          const dy = Math.abs(c.pos.y - b.pos.y);
          if (dy > 2.5) continue;
          const d2 = dx * dx + dz * dz;
          // Gentle magnetic attraction radius (~7.2m)
          if (d2 <= 7.2 * 7.2 && d2 > 0.25) {
            const dist = Math.sqrt(d2);
            const pullStrength = 14.5 * (1 - dist / 7.2);
            c.vx += (dx / dist) * pullStrength * dt;
            c.vz += (dz / dist) * pullStrength * dt;
            c.speed = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
          }
          // Core mud trap bog-down radius (3.1m)
          if (d2 <= 3.1 * 3.1) {
            touchedCore = true;
            c.onMud = true;
            const shielded = c.shieldTimer > 0;
            if (!shielded) {
              c.slowTimer = Math.max(c.slowTimer, 0.75);
              const drag = Math.exp(-2.8 * dt);
              c.vx *= drag;
              c.vz *= drag;
              c.speed = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
            }
            if (c.mudHitCooldown <= 0) {
              c.mudHitCooldown = 0.75;
              this.setCarNotice(c, 'Intrappolato nel Fango!', 1.2);
              this.pendingEvents.push({
                type: 'car_mud_hit',
                playerId: c.playerId,
                pos: { ...b.pos },
              });
            }
            if (c.playerId !== b.ownerId) {
              if (!b.mudNotified) b.mudNotified = new Map();
              if (!b.mudNotified.has(c.playerId)) {
                b.mudNotified.set(c.playerId, 2.5);
                this.notifyAttackerHit(
                  b.ownerId,
                  shielded ? [] : [c.username],
                  shielded ? [c.username] : [],
                  (n) => `${n} è finito nella tua Trappola Fango!`,
                  (s) => `${s} sono finiti nella tua Trappola Fango!`,
                  (n) => `Lo Scudo di ${n} ha resistito al tuo Fango!`,
                );
              }
            }
          }
        }
        if (touchedCore) {
          b.life = Math.min(b.life, 4.5);
        }
        remaining.push(b);
        continue;
      }

      if (b.kind === 'oil_slick') {
        let slippedBy: InternalCar | null = null;
        for (const c of this.cars) {
          if (c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
          if (c.playerId === b.ownerId && b.armTimer > 0) continue;
          const dx = c.pos.x - b.pos.x;
          const dz = c.pos.z - b.pos.z;
          if (dx * dx + dz * dz <= 2.65 * 2.65 && Math.abs(c.pos.y - b.pos.y) < 2.3) {
            slippedBy = c;
            break;
          }
        }
        if (slippedBy) {
          if (slippedBy.shieldTimer > 0) {
            slippedBy.shieldTimer = 0;
            this.setCarNotice(slippedBy, 'Scudo ha evitato l’Olio!', 1.6);
            if (slippedBy.playerId !== b.ownerId) {
              this.notifyAttackerHit(
                b.ownerId,
                [],
                [slippedBy.username],
                (n) => `${n} è scivolato sulla tua Macchia d'Olio!`,
                (s) => `${s} sono scivolati sulla tua Macchia d'Olio!`,
                (n) => `Lo Scudo di ${n} ha evitato il tuo Olio!`,
              );
            }
            this.pendingEvents.push({
              type: 'car_shield_block',
              playerId: slippedBy.playerId,
              pos: { ...b.pos },
            });
          } else {
            slippedBy.oilSpinTimer = 1.5;
            slippedBy.oilSpinDir = this.seq++ % 2 === 0 ? 1 : -1;
            slippedBy.hitTimer = Math.max(slippedBy.hitTimer, 0.35);
            this.setCarNotice(slippedBy, "Sbandata sull'Olio! (1.5s)", 1.6);
            if (slippedBy.playerId !== b.ownerId) {
              this.notifyAttackerHit(
                b.ownerId,
                [slippedBy.username],
                [],
                (n) => `${n} è scivolato sulla tua Macchia d'Olio!`,
                (s) => `${s} sono scivolati sulla tua Macchia d'Olio!`,
                (n) => `Lo Scudo di ${n} ha evitato il tuo Olio!`,
              );
            }
            this.pendingEvents.push({
              type: 'car_oil_slip',
              playerId: slippedBy.playerId,
              pos: { ...b.pos },
            });
          }
          continue;
        }
        remaining.push(b);
        continue;
      }

      let detonatedBy: InternalCar | null = null;
      for (const c of this.cars) {
        if (c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
        // Owner won't trigger their own bomb while dropping/pulling away
        if (c.playerId === b.ownerId && b.armTimer > 0) continue;
        const dx = c.pos.x - b.pos.x;
        const dz = c.pos.z - b.pos.z;
        if (dx * dx + dz * dz <= 2.45 * 2.45 && Math.abs(c.pos.y - b.pos.y) < 2.3) {
          detonatedBy = c;
          break;
        }
      }

      if (detonatedBy) {
        detonatedBy.slowTimer = Math.max(detonatedBy.slowTimer, 2.2);
        detonatedBy.suspVel -= 3.2;
        const res = this.applyDamage(detonatedBy, 38, 'Esploso su una Bomba!', true);
        if (detonatedBy.playerId !== b.ownerId) {
          if (res === 'hit') {
            this.notifyAttackerHit(
              b.ownerId,
              [detonatedBy.username],
              [],
              (n) => `La tua Bomba ha colpito ${n}!`,
              (s) => `La tua Bomba ha colpito ${s}!`,
              (n) => `Lo Scudo di ${n} ha parato la tua Bomba!`,
            );
          } else if (res === 'shielded') {
            this.notifyAttackerHit(
              b.ownerId,
              [],
              [detonatedBy.username],
              (n) => `La tua Bomba ha colpito ${n}!`,
              (s) => `La tua Bomba ha colpito ${s}!`,
              (n) => `Lo Scudo di ${n} ha parato la tua Bomba!`,
            );
          }
        }
        this.pendingEvents.push({
          type: 'car_bomb_explode',
          playerId: detonatedBy.playerId,
          pos: { ...b.pos },
        });
        continue;
      }
      remaining.push(b);
    }
    this.bombs = remaining;
  }

  private stepShockwaves(dt: number): void {
    const active: SimShockwave[] = [];
    for (const sw of this.shockwaves) {
      sw.life -= dt;
      if (sw.life <= 0) continue;
      const ownerCar = this.cars.find((c) => c.playerId === sw.ownerId);
      if (ownerCar) {
        sw.pos.x = ownerCar.pos.x;
        sw.pos.y = ownerCar.pos.y + 0.55;
        sw.pos.z = ownerCar.pos.z;
      }
      const frac = 1 - sw.life / sw.maxLife;
      sw.radius = 1.6 + (sw.maxRadius - 1.6) * frac;

      const hitNames: string[] = [];
      const shieldNames: string[] = [];
      for (const c of this.cars) {
        if (sw.hitPlayers.has(c.playerId) || c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
        const lcPos = this.getLagCompensatedCarPose(c, sw.ownerId).pos;
        const dx = lcPos.x - sw.pos.x;
        const dz = lcPos.z - sw.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 <= sw.radius * sw.radius && Math.abs(lcPos.y - sw.pos.y) < 3.0) {
          sw.hitPlayers.add(c.playerId);
          const d = Math.max(0.2, Math.sqrt(d2));
          c.pos.x += (dx / d) * 1.4;
          c.pos.z += (dz / d) * 1.4;
          c.slowTimer = Math.max(c.slowTimer, 2.0);
          const res = this.applyDamage(c, 18, 'Sbalzato dall’Onda Elettrica!', true);
          if (res === 'hit') hitNames.push(c.username);
          else if (res === 'shielded') shieldNames.push(c.username);
        }
      }
      if (hitNames.length > 0 || shieldNames.length > 0) {
        this.notifyAttackerHit(
          sw.ownerId,
          hitNames,
          shieldNames,
          (n) => `La tua Onda Elettrica ha colpito ${n}!`,
          (s) => `La tua Onda Elettrica ha colpito ${s}!`,
          (n) => `Lo Scudo di ${n} ha parato la tua Onda Elettrica!`,
        );
      }
      active.push(sw);
    }
    this.shockwaves = active;
  }

  private stepLightningStrikes(dt: number): void {
    const active: SimLightning[] = [];
    for (const lt of this.lightningStrikes) {
      if (!lt.triggered) {
        lt.warnTimer -= dt;
        if (lt.warnTimer <= 0) {
          lt.triggered = true;
          this.pendingEvents.push({ type: 'car_lightning_hit', pos: { ...lt.pos } });
        }
        active.push(lt);
        continue;
      }

      lt.activeTimer -= dt;
      if (lt.activeTimer <= 0) continue;

      const hitNames: string[] = [];
      const shieldNames: string[] = [];
      for (const c of this.cars) {
        if (lt.hitPlayers.has(c.playerId) || c.destroyedTimer > 0 || c.finished || c.eliminated) continue;
        const dx = c.pos.x - lt.pos.x;
        const dz = c.pos.z - lt.pos.z;
        if (dx * dx + dz * dz <= lt.radius * lt.radius) {
          lt.hitPlayers.add(c.playerId);
          c.slowTimer = Math.max(c.slowTimer, 2.4);
          const res = this.applyDamage(c, 28, 'Colpito dal Fulmine!', true);
          if (c.playerId !== lt.ownerId) {
            if (res === 'hit') hitNames.push(c.username);
            else if (res === 'shielded') shieldNames.push(c.username);
          }
        }
      }
      if (hitNames.length > 0 || shieldNames.length > 0) {
        this.notifyAttackerHit(
          lt.ownerId,
          hitNames,
          shieldNames,
          (n) => `Il tuo Fulmine ha colpito ${n}!`,
          (s) => `Il tuo Fulmine ha colpito ${s}!`,
          (n) => `Lo Scudo di ${n} ha parato il tuo Fulmine!`,
        );
      }
      active.push(lt);
    }
    this.lightningStrikes = active;
  }

  private updateStandings(): void {
    const sorted = [...this.cars].sort((a, b) => {
      if (this.raceFormat === 'knockout') {
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        if (a.eliminated && b.eliminated) {
          return (b.eliminatedAtMs ?? 0) - (a.eliminatedAtMs ?? 0);
        }
      }
      if (a.finished && b.finished) {
        return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((c, idx) => {
      c.rank = idx + 1;
    });
  }

  public getStandings(includeCosmetics = true): CarStandingEntry[] {
    setCircuitTrack(this.trackId);
    return [...this.cars]
      .sort((a, b) => a.rank - b.rank)
      .map((c) => ({
        playerId: c.playerId,
        username: c.username,
        rank: c.rank,
        lap: this.raceFormat === 'knockout'
          ? Math.max(1, c.virtualLap)
          : Math.min(this.totalLaps, Math.max(1, c.virtualLap)),
        finished: c.finished,
        eliminated: c.eliminated || undefined,
        finishTimeMs: c.finishTimeMs,
        carHp: Math.round(c.hp),
        destroyed: c.destroyedTimer > 0,
        carModelId: c.carConfig.modelId,
        bodyColor: c.carConfig.bodyColor,
        ...(includeCosmetics ? { carConfig: c.carConfig, skin: c.skin } : {}),
      }));
  }

  public getPlayerNotice(playerId: string): string | undefined {
    const c = this.cars.find((car) => car.playerId === playerId);
    return c?.notice || undefined;
  }

  public stepBotDrivers(botIds: string[], difficulty: BotDifficulty = 'medium'): void {
    setCircuitTrack(this.trackId);
    if (this.status !== 'playing' || botIds.length === 0) return;

    for (let i = 0; i < botIds.length; i++) {
      const id = botIds[i];
      const c = this.cars.find((pl) => pl.playerId === id);
      if (!c || c.finished || c.eliminated || c.destroyedTimer > 0) continue;

      const proj = projectToCircuit(c.pos.x, c.pos.z, c.onShortcut, c.sampleHint);
      c.onShortcut = proj.onShortcut;
      c.sampleHint = proj.sample.idx;

      const aiDt = Math.max(0.008, Math.min(0.12, (this.raceElapsedMs - c.botLastAiMs) / 1000 || 0.033));
      c.botLastAiMs = this.raceElapsedMs;

      const progDelta = c.progress - c.botLastProgress;
      c.botLastProgress = c.progress;
      const absSpeed = Math.hypot(c.vx, c.vz);
      const trackYawHere = Math.atan2(proj.sample.dir.x, proj.sample.dir.z);
      const facingWrongWay = Math.abs(wrapAngle(trackYawHere - c.yaw)) > 1.85;

      if (this.raceElapsedMs > 1600 && (absSpeed < 2.1 || (absSpeed < 4.5 && progDelta < 0.0001) || facingWrongWay)) {
        c.botStuckSec += aiDt;
      } else {
        c.botStuckSec = Math.max(0, c.botStuckSec - aiDt * 2.5);
      }

      // Hard recovery if pinned/backwards too long so no bot ever stalls permanently
      if (c.botStuckSec > 2.6 || (facingWrongWay && c.botStuckSec > 1.0)) {
        const safeLat = Math.max(-proj.halfWidth * 0.25, Math.min(proj.halfWidth * 0.25, ((i % 3) - 1) * 1.6));
        c.pos.x = proj.sample.pos.x + proj.sample.right.x * safeLat;
        c.pos.z = proj.sample.pos.z + proj.sample.right.z * safeLat;
        c.pos.y = proj.groundY + 0.08;
        c.yaw = trackYawHere;
        c.yawVel = 0;
        c.vx = proj.sample.dir.x * 6;
        c.vz = proj.sample.dir.z * 6;
        c.velY = 0;
        c.speed = 6;
        c.grounded = true;
        c.botStuckSec = 0;
        c.botRecoverSec = 0;
      } else if (c.botStuckSec > 0.95 && c.botRecoverSec <= 0) {
        c.botRecoverSec = 0.55;
      }

      const ctrl = computeSmartBotControl(
        c.pos.x,
        c.pos.z,
        c.yaw,
        c.speed,
        proj,
        Math.min(this.totalLaps, Math.max(1, c.virtualLap)),
        i,
        difficulty,
        c.carConfig.modelId,
        c.turboTimer > 0,
      );

      if (c.botRecoverSec > 0) {
        c.botRecoverSec = Math.max(0, c.botRecoverSec - aiDt);
        const reverseSteer = Math.max(-1, Math.min(1, ctrl.steer > 0 ? -1 : 1));
        c.input = {
          moveX: reverseSteer,
          moveZ: 0.9,
          cameraYaw: 0,
          jump: false,
          roll: false,
          grab: false,
          drift: false,
          useItem: false,
          useItem2: false,
        };
        continue;
      }

      const pView = { carHp: c.hp } as PlayerSimState;
      const useItem = shouldBotUseItem(c.heldItem, pView, difficulty, this.raceElapsedMs);
      const useItem2 = !useItem && shouldBotUseItem(c.heldItem2, pView, difficulty, this.raceElapsedMs);

      c.input = {
        moveX: ctrl.steer,
        moveZ: ctrl.moveZ,
        cameraYaw: 0,
        jump: false,
        roll: false,
        grab: false,
        drift: false,
        useItem,
        useItem2,
      };
    }
  }

  public getSnapshot(
    viewerPlayerId?: string,
    includeCosmetics = true,
    compactTick = false,
    forceIncludeBoxes?: boolean,
  ): MatchSnapshot {
    setCircuitTrack(this.trackId);
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const lastProcessedSeq: Record<string, number> = {};
    const inputQueueDepth: Record<string, number> = {};
    const players: PlayerSimState[] = this.cars.map((c) => {
      lastProcessedSeq[c.playerId] = c.lastInputSeq;
      if (!c.isBot) {
        let futureCount = 0;
        for (const stepKey of c.inputByStep.keys()) {
          if (stepKey > this.simStep) futureCount++;
        }
        inputQueueDepth[c.playerId] = futureCount;
      }
      return {
        playerId: c.playerId,
        username: c.username,
        teamId: c.slotIndex,
        slotIndex: c.slotIndex,
        skin: c.skin,
        pos: { x: r3(c.pos.x), y: r3(c.pos.y), z: r3(c.pos.z) },
        vel: {
          x: r3(c.vx),
          y: r3(c.velY),
          z: r3(c.vz),
        },
        yaw: r3(c.yaw),
        grounded: c.grounded,
        onIce: false,
        onMud: c.onMud,
        isKO: c.destroyedTimer > 0,
        koTimer: c.destroyedTimer,
        animState: 'idle',
        rollCooldown: 0,
        grabbing: false,
        checkpointIndex: Math.min(this.totalLaps, Math.max(1, c.virtualLap)),
        finished: c.finished,
        finishTimeMs: c.finishTimeMs,
        connected: c.connected,
        coyoteTimer: 0,
        jumpBuffer: 0,
        stumbleTimer: c.hitTimer,
        carConfig: includeCosmetics ? c.carConfig : undefined,
        carHp: Math.round(c.hp),
        carMaxHp: c.maxHp,
        carSpeed: r3(c.speed),
        carGear: c.gear,
        carSteer: r3(c.steerAngle),
        carDrifting: c.drifting,
        carTurboTimer: r3(c.turboTimer),
        carShieldTimer: r2(c.shieldTimer),
        carSlowTimer: r3(c.slowTimer),
        carOilSpinTimer: r3(c.oilSpinTimer),
        carOilSpinDir: c.oilSpinDir,
        carHitTimer: r2(c.hitTimer),
        carRepairTimer: r2(c.repairTimer),
        carDestroyedTimer: r2(c.destroyedTimer),
        carInvulnTimer: r2(c.invulnTimer),
        carHeldItem: c.heldItem,
        carHeldItem2: c.heldItem2,
        carLap: this.raceFormat === 'knockout'
          ? Math.max(1, c.virtualLap)
          : Math.min(this.totalLaps, Math.max(1, c.virtualLap)),
        carRank: c.rank,
        carProgress: r3(c.progress),
        carFinished: c.finished,
        carEliminated: c.eliminated || undefined,
        carFinishTimeMs: c.finishTimeMs,
        carFinishOrder: c.finishOrder || undefined,
        isBot: c.isBot || undefined,
        carPitch: r3(c.pitch),
        carRoll: r3(c.roll),
        carSuspOffset: r3(c.suspPos),
        carSlipRatio: r2(c.slipRatio),
        carYawVel: r3(c.yawVel),
        carGearShiftTimer: r3(c.gearShiftTimer),
        carSuspVel: r3(c.suspVel),
        carOnShortcut: c.onShortcut,
        carSampleHint: c.sampleHint,
        lastInputSeq: c.lastInputSeq,
      };
    });

    const viewer = viewerPlayerId
      ? this.cars.find((c) => c.playerId === viewerPlayerId)
      : this.cars[0];

    const boxesChanged = forceIncludeBoxes === undefined ? this.updateBoxesDirty() : false;
    const includeBoxes = forceIncludeBoxes ?? (!compactTick || boxesChanged || this.tick % 15 === 0);
    const includeStandings = !compactTick || this.status === 'finished' || this.tick % 4 === 0;

    const carChaos: CarChaosMatchState = {
      totalLaps: this.totalLaps,
      timeRemainingMs: Math.round(this.timeRemainingMs),
      finishCountdownMs: this.finishCountdownMs !== null ? Math.round(this.finishCountdownMs) : null,
      winnerPlayerId: this.winnerPlayerId,
      raceFormat: this.raceFormat,
      knockoutIntervalSec: this.knockoutIntervalSec,
      knockoutTimerMs: this.raceFormat === 'knockout' ? Math.round(this.knockoutTimerMs) : undefined,
      knockoutRound: this.raceFormat === 'knockout' ? this.knockoutRound : undefined,
      lastEliminatedName: this.raceFormat === 'knockout' ? this.lastEliminatedName : undefined,
      introElapsedMs: Math.round(this.introElapsedMs),
      introDurationMs: this.introDurationMs,
      itemBoxes: includeBoxes
        ? this.itemBoxes.map((b) => ({
            id: b.id,
            kind: b.kind,
            pos: { ...b.pos },
            active: b.active,
            respawnTimer: Number(b.respawnTimer.toFixed(1)),
          }))
        : [],
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        kind: p.kind,
        ownerId: p.ownerId,
        targetId: p.targetId,
        pos: { x: r3(p.pos.x), y: r3(p.pos.y), z: r3(p.pos.z) },
        yaw: r3(p.yaw),
        speed: p.speed,
        life: r2(p.life),
      })),
      bombs: this.bombs.map((b) => ({
        id: b.id,
        kind: b.kind,
        ownerId: b.ownerId,
        pos: { x: r3(b.pos.x), y: r3(b.pos.y), z: r3(b.pos.z) },
        armTimer: r2(b.armTimer),
      })),
      lightningStrikes: this.lightningStrikes.map((lt) => ({
        id: lt.id,
        ownerId: lt.ownerId,
        pos: { x: r3(lt.pos.x), y: r3(lt.pos.y), z: r3(lt.pos.z) },
        radius: lt.radius,
        warnTimer: r2(lt.warnTimer),
        activeTimer: r2(lt.activeTimer),
        triggered: lt.triggered,
      })),
      shockwaves: this.shockwaves.map((sw) => ({
        id: sw.id,
        ownerId: sw.ownerId,
        pos: { x: r3(sw.pos.x), y: r3(sw.pos.y), z: r3(sw.pos.z) },
        radius: r2(sw.radius),
        maxRadius: sw.maxRadius,
        life: r2(sw.life),
        maxLife: sw.maxLife,
      })),
      standings: includeStandings ? this.getStandings(this.status === 'finished') : [],
      weather: this.weather,
      timeOfDay: this.timeOfDay,
      trackId: this.trackId,
      personalNotice: viewer?.notice || undefined,
      lastProcessedSeq,
      simStep: this.simStep,
      inputQueueDepth,
    };

    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const serverTimeMs =
      this.fixedStep && this.status === 'playing'
        ? Math.round(this.raceElapsedMs * 100) / 100
        : Math.round(nowPerf - this.perfOriginMs);
    return {
      tick: this.tick,
      elapsedMs: Math.round(this.raceElapsedMs),
      serverTimeMs,
      worldId: 'circuit',
      mode: 'carchaos',
      status: this.status,
      countdownSec: Math.max(0, Math.ceil(this.countdownTimer)),
      players,
      teams: [],
      dynamicObstacles: [],
      events: this.pendingEvents,
      winnerTeamId: null,
      carChaos,
    };
  }
}

function shouldBotUseItem(
  item: CarPowerupKind | null | undefined,
  p: PlayerSimState,
  difficulty: BotDifficulty,
  raceElapsedMs = 0,
): boolean {
  if (!item) return false;
  if (
    raceElapsedMs < 5000 &&
    (item === 'homing_missile' ||
      item === 'leader_missile' ||
      item === 'triple_missile' ||
      item === 'lightning')
  ) {
    return false;
  }
  const aggroMult = difficulty === 'hard' ? 1.8 : difficulty === 'easy' ? 0.55 : 1.0;
  if (item === 'wrench') return (p.carHp ?? 100) < (difficulty === 'hard' ? 80 : 68);
  if (item === 'shield') return (p.carHp ?? 100) < (difficulty === 'hard' ? 88 : 76);
  if (item === 'bomb' || item === 'oil_slick' || item === 'mud_trap') {
    return Math.random() < 0.045 * aggroMult;
  }
  if (item === 'leader_missile') return (p.carRank ?? 1) > 1 && Math.random() < 0.085 * aggroMult;
  if (item === 'triple_missile') return Math.random() < 0.065 * aggroMult;
  if (item === 'turbo' || item === 'lightning') return Math.random() < 0.075 * aggroMult;
  return Math.random() < 0.05 * aggroMult;
}

const BOT_CAR_POOL_BY_DIFFICULTY: Record<BotDifficulty, readonly CarModelId[]> = {
  easy: [
    'kart',
    'hatchback_sports',
    'suv',
    'sedan_sports',
    'truck',
    'race',
    'hatchback_sports',
    'suv',
  ],
  medium: [
    'race',
    'sedan_sports',
    'police',
    'hatchback_sports',
    'truck',
    'race_future',
    'suv',
    'vortex_gt',
  ],
  hard: [
    'hover_delorean',
    'hyperion_x',
    'vortex_gt',
    'race_future',
    'police',
    'race',
    'hyperion_x',
    'hover_delorean',
  ],
};

export function getBotCarModelForDifficulty(
  botIndex: number,
  difficulty: BotDifficulty = 'medium',
): CarModelId {
  const pool = BOT_CAR_POOL_BY_DIFFICULTY[difficulty] || BOT_CAR_POOL_BY_DIFFICULTY.medium;
  return pool[Math.abs(botIndex) % pool.length];
}

function computeSmartBotControl(
  x: number,
  z: number,
  yaw: number,
  speed: number,
  proj: ReturnType<typeof projectToCircuit>,
  carLap: number,
  botIndex: number,
  difficulty: BotDifficulty,
  modelId: CarModelId = DEFAULT_CAR_CONFIG.modelId,
  hasTurbo = false,
): { steer: number; moveZ: number } {
  const nMain = CIRCUIT_SAMPLES.length;
  const nAlt = CIRCUIT_ALT_SAMPLES.length;
  const avgStepM = Math.max(1.5, CIRCUIT_TOTAL_LENGTH / Math.max(1, nMain));
  const spec = getCarPhysicsSpec(modelId);
  const speedTierNorm = Math.max(0, Math.min(1, (spec.topSpeedMs - 38.5) / 12.0));
  const gripFactor = Math.max(0.86, Math.min(1.16, spec.tireGrip / 1.08));

  const steerGain = difficulty === 'hard' ? 2.45 : difficulty === 'easy' ? 1.9 : 2.15;
  const topThrottle =
    difficulty === 'hard'
      ? -1.0
      : difficulty === 'easy'
        ? -(0.84 - 0.06 * speedTierNorm)
        : -(0.93 - 0.03 * speedTierNorm);
  const paceFactor =
    difficulty === 'hard'
      ? 0.99 + 0.01 * (1 - speedTierNorm)
      : difficulty === 'easy'
        ? 0.78 - 0.06 * speedTierNorm
        : 0.90 - 0.03 * speedTierNorm;
  const maxCruiseSpeed = (spec.topSpeedMs + (hasTurbo ? 9.0 : 0)) * paceFactor;
  const laneSpread = difficulty === 'hard' ? 1.5 : difficulty === 'easy' ? 2.2 : 1.8;

  const getAheadSample = (stepsAhead: number, allowAlt: boolean) => {
    if (proj.onShortcut) {
      const idx = proj.sample.idx + stepsAhead;
      if (idx < nAlt) return CIRCUIT_ALT_SAMPLES[idx];
      const over = idx - (nAlt - 1);
      return CIRCUIT_SAMPLES[(CIRCUIT_ALT_MERGE_MAIN_IDX + over) % nMain];
    }
    if (allowAlt && nAlt > 0) {
      const splitWin = Math.max(2, Math.round(52 / avgStepM));
      if (
        proj.sample.idx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - Math.round(splitWin * 0.6) &&
        proj.sample.idx <= CIRCUIT_ALT_SPLIT_MAIN_IDX + Math.round(splitWin * 0.4)
      ) {
        const entry = Math.max(2, proj.sample.idx - CIRCUIT_ALT_SPLIT_MAIN_IDX) + stepsAhead;
        if (entry < nAlt) return CIRCUIT_ALT_SAMPLES[entry];
        const over = entry - (nAlt - 1);
        return CIRCUIT_SAMPLES[(CIRCUIT_ALT_MERGE_MAIN_IDX + over) % nMain];
      }
    }
    return CIRCUIT_SAMPLES[(proj.sample.idx + stepsAhead) % nMain];
  };

  const wantsAltBranch = (botIndex + carLap) % 2 === 1;
  // Measure sharpest upcoming turn across 10m..28m so bots brake cleanly for hairpins without slowing on sweepers
  const curDir = proj.sample.dir;
  let minDot = 1.0;
  for (const distM of [10, 18, 28]) {
    const s = getAheadSample(Math.max(1, Math.round(distM / avgStepM)), wantsAltBranch);
    const dot = curDir.x * s.dir.x + curDir.z * s.dir.z;
    if (dot < minDot) minDot = dot;
  }
  const sharpness = Math.max(0, Math.min(1.5, 1 - minDot));

  // Shorter lookahead around tight hairpins (~14m) so bots follow the bend cleanly, longer on straights (~30m)
  const lookDistM = Math.max(13, Math.min(32, 20 + Math.max(0, speed) * 0.34 - sharpness * 11));
  const lookSteps = Math.max(1, Math.round(lookDistM / avgStepM)) + (botIndex % 2);
  const targetSample = getAheadSample(lookSteps, wantsAltBranch);

  const safeHalf = Math.max(0.8, targetSample.halfWidth - 3.2);
  const baseLane = Math.max(-safeHalf, Math.min(safeHalf, ((botIndex % 3) - 1) * laneSpread));
  // Pull back toward centerline whenever near the outer wall
  const wallProximity = proj.absLateral / Math.max(1, proj.halfWidth);
  const laneBlend = wallProximity > 0.55 ? Math.max(0, 1 - (wallProximity - 0.55) * 3.0) : 1;
  let laneOffset = baseLane * laneBlend;

  // Steer smoothly around solid road obstacles (e.g. rock boulders)
  if (CIRCUIT_OBSTACLES.length > 0) {
    for (let oIdx = 0; oIdx < CIRCUIT_OBSTACLES.length; oIdx++) {
      const obs = CIRCUIT_OBSTACLES[oIdx];
      const oPos = getObstaclePropPos(obs, 0);
      const dx = oPos.x - x;
      const dz = oPos.z - z;
      const fwdDist = dx * curDir.x + dz * curDir.z;
      if (fwdDist < -1.5 || fwdDist > 34) continue;
      const obsLatFromTarget =
        (oPos.x - targetSample.pos.x) * targetSample.right.x +
        (oPos.z - targetSample.pos.z) * targetSample.right.z;
      const clearance = obs.radius + 2.35;
      if (Math.abs(laneOffset - obsLatFromTarget) < clearance) {
        const altPlus = obsLatFromTarget + clearance;
        const altMinus = obsLatFromTarget - clearance;
        const canPlus = Math.abs(altPlus) <= Math.max(1.2, targetSample.halfWidth - 1.6);
        const canMinus = Math.abs(altMinus) <= Math.max(1.2, targetSample.halfWidth - 1.6);
        if (canPlus && (!canMinus || Math.abs(altPlus) <= Math.abs(altMinus))) {
          laneOffset = altPlus;
        } else if (canMinus) {
          laneOffset = altMinus;
        }
      }
    }
  }

  const tx = targetSample.pos.x + targetSample.right.x * laneOffset;
  const tz = targetSample.pos.z + targetSample.right.z * laneOffset;

  const desiredYaw = Math.atan2(tx - x, tz - z);
  const diff = wrapAngle(desiredYaw - yaw);
  const steer = Math.max(-1, Math.min(1, -diff * steerGain));

  // Cornering speed control: scale bend limits by car tireGrip & difficulty
  const rawCornerMax =
    sharpness > 0.72
      ? difficulty === 'hard'
        ? 25
        : difficulty === 'easy'
          ? 20
          : 23
      : sharpness > 0.44
        ? difficulty === 'hard'
          ? 34
          : difficulty === 'easy'
            ? 27
            : 31
        : 99;
  const cornerMaxSpeed = rawCornerMax < 90 ? rawCornerMax * gripFactor : 99;

  let moveZ = Math.max(-1, topThrottle - (botIndex % 2) * 0.02);
  if (Math.abs(diff) > 0.85 && speed > 15) {
    moveZ = 0.25;
  } else if (speed > cornerMaxSpeed + 3.5) {
    moveZ = 0.2;
  } else if (speed > cornerMaxSpeed || Math.abs(diff) > 0.58) {
    moveZ = difficulty === 'hard' ? -0.68 : difficulty === 'easy' ? -0.45 : -0.58;
  } else if (speed > maxCruiseSpeed) {
    // Gently coast / lift throttle once the car reaches its difficulty-adjusted pace ceiling
    moveZ = speed > maxCruiseSpeed + 2.5 ? 0.08 : 0;
  } else if (speed > maxCruiseSpeed - 2.2) {
    const blend = Math.max(0, Math.min(1, (maxCruiseSpeed - speed) / 2.2));
    moveZ = -0.14 + (moveZ + 0.14) * blend;
  }

  return { steer, moveZ };
}

// Helper for Solo & Private Room AI CPU cars (supports branch selection, dual items & difficulty)
export function driveCarChaosBots(
  world: CarChaosWorld,
  botIds: string[],
  snap: MatchSnapshot,
  difficulty: BotDifficulty = 'medium',
): void {
  setCircuitTrack(world.trackId);
  if (snap.status !== 'playing' || botIds.length === 0) return;

  for (let i = 0; i < botIds.length; i++) {
    const id = botIds[i];
    const p = snap.players.find((pl) => pl.playerId === id);
    if (!p || p.finished || p.carEliminated || (p.carDestroyedTimer || 0) > 0) continue;

    const proj = projectToCircuit(p.pos.x, p.pos.z, Boolean(p.carOnShortcut), p.carSampleHint);
    const ctrl = computeSmartBotControl(
      p.pos.x,
      p.pos.z,
      p.yaw,
      p.carSpeed ?? 0,
      proj,
      p.carLap || 1,
      i,
      difficulty,
      p.carConfig?.modelId || DEFAULT_CAR_CONFIG.modelId,
      (p.carTurboTimer ?? 0) > 0,
    );

    const useItem = shouldBotUseItem(p.carHeldItem, p, difficulty, world.raceElapsedMs);
    const useItem2 = !useItem && shouldBotUseItem(p.carHeldItem2, p, difficulty, world.raceElapsedMs);

    world.setInput(id, {
      moveX: ctrl.steer,
      moveZ: ctrl.moveZ,
      cameraYaw: 0,
      jump: false,
      roll: false,
      grab: false,
      drift: false,
      useItem,
      useItem2,
    });
  }
}

export function getFinishSampleIdx(): number {
  return CIRCUIT_FINISH_SAMPLE_IDX;
}
