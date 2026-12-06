import {
  CIRCUIT_ALT_MERGE_MAIN_IDX,
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_ALT_SPLIT_MAIN_IDX,
  CIRCUIT_BOOST_PADS,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_ITEM_BOXES,
  CIRCUIT_RAMPS,
  CIRCUIT_SAMPLES,
  getFinishParkingSlot,
  getStartGridSlot,
  isForkJunctionOpen,
  projectToCircuit,
  sampleCircuitSurface,
} from './circuitMap.ts';
import type {
  BotDifficulty,
  CarBombState,
  CarChaosMatchState,
  CarChaosSettings,
  CarConfig,
  CarItemBoxState,
  CarLightningStrikeState,
  CarPowerupKind,
  CarProjectileState,
  CarShockwaveState,
  CarStandingEntry,
  CharacterSkin,
  CircuitTimeOfDay,
  CircuitWeather,
  GameEvent,
  MatchSnapshot,
  PlayerInput,
  PlayerInputStep,
  PlayerSimState,
  Vec3,
} from './types.ts';
import {
  DEFAULT_CAR_CONFIG,
  getCarPhysicsSpec,
  normalizeCarConfig,
} from './types.ts';

import type { NetFrame, NetCarState } from './netcode.ts';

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
  hitTimer: number;
  repairTimer: number;
  destroyedTimer: number;
  invulnTimer: number;

  virtualLap: number;
  prevProgressT: number;
  progress: number;
  rank: number;
  finished: boolean;
  finishTimeMs: number | null;
  finishOrder: number;
  isBot: boolean;

  input: PlayerInput;
  inputQueue: PlayerInputStep[];
  highestEnqueuedSeq: number;
  lastInputSeq: number;
  queuedUseItem: boolean;
  queuedUseItem2: boolean;
  useItemRetrySteps: number;
  useItem2RetrySteps: number;
  prevUseItem: boolean;
  prevUseItem2: boolean;
  prevDrift: boolean;
  wallCooldown: number;
  colDmgCooldown: number;
  wrongWayTimer: number;
  notice: string;
  noticeTimer: number;
  disconnectSec: number;
  timeSinceInputSec: number;
  lateDrops: number;
  starvedSteps: number;
}

interface SimProjectile extends CarProjectileState {
  hitCooldown: number;
  onShortcut: boolean;
  sampleHint?: number;
}

interface SimBomb extends CarBombState {}

interface SimShockwave extends CarShockwaveState {
  hitPlayers: Set<string>;
}

interface SimLightning extends CarLightningStrikeState {
  hitPlayers: Set<string>;
}

const POWERUP_POOL: CarPowerupKind[] = [
  'homing_missile',
  'bomb',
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
}

export interface CarKinematicsStepResult {
  launchedFromRamp: boolean;
  landedImpact: number;
  hitBoostPad: boolean;
  wallImpactSpeed: number;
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
  const surfaceGrip = surfaceBefore.gripMult * spec.tireGrip * (isSlowed ? 0.84 : 1.0);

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
    const desiredYawVel =
      -steerInput *
      spec.steerAuthority *
      lowSpeedRamp *
      highSpeedTighten *
      frontLoadFactor *
      speedSlipPenalty *
      reverseSign;

    const yawResponse = spec.yawDamping * surfaceGrip;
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

    const tractionAlign = Math.min(1, dt * (7.5 + surfaceGrip * 4.5));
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
    car.slipRatio += (slipAngleNorm - car.slipRatio) * Math.min(1, dt * 10);
    car.drifting = (car.slipRatio > 0.34 || surfaceBefore.onMud) && absSpeed > 12;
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

  const proj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
  car.onShortcut = proj.onShortcut;
  car.sampleHint = proj.sample.idx;

  let wallImpactSpeed = 0;
  const maxLat = Math.max(1.5, proj.halfWidth - 1.05);
  const sideSign = proj.signedLateral >= 0 ? 1 : -1;
  const forkOpen = isForkJunctionOpen(proj.onShortcut, proj.sample.idx, sideSign);
  if (proj.absLateral > maxLat && !forkOpen) {
    car.pos.x = proj.sample.pos.x + proj.sample.right.x * sideSign * maxLat;
    car.pos.z = proj.sample.pos.z + proj.sample.right.z * sideSign * maxLat;

    const wallNx = -proj.sample.right.x * sideSign;
    const wallNz = -proj.sample.right.z * sideSign;
    const vn = car.vx * wallNx + car.vz * wallNz;
    if (vn < 0) {
      wallImpactSpeed = -vn;
      const bounce = Math.min(5.5, -vn * 0.42);
      car.vx += wallNx * (-vn + bounce);
      car.vz += wallNz * (-vn + bounce);
      car.vx *= 0.88;
      car.vz *= 0.88;
      car.suspVel -= Math.min(2.2, Math.abs(vn) * 0.25);
    }

    const trackYaw = Math.atan2(proj.sample.dir.x, proj.sample.dir.z);
    const yawDiff = wrapAngle(trackYaw - car.yaw);
    car.yaw = wrapAngle(car.yaw + yawDiff * Math.min(1, dt * (5.2 + spec.tireGrip * 0.6)));
    car.speed = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
  }

  // Swept ramp collision (5 substeps along prev->next) with exact slopeY elevation so cars ride smoothly up ramps and launch cleanly off the lip
  let onRampFloorY: number | null = null;
  let rampSlopePitch = 0;
  let launchedFromRamp = false;
  for (const ramp of CIRCUIT_RAMPS) {
    const rFwdX = Math.sin(ramp.yaw);
    const rFwdZ = Math.cos(ramp.yaw);
    const rRightX = -rFwdZ;
    const rRightZ = rFwdX;
    const hl = ramp.length * 0.5;

    let hitRamp = false;
    let bestU = 0;
    const prevLocalFwd = (prevX - ramp.pos.x) * rFwdX + (prevZ - ramp.pos.z) * rFwdZ;
    for (let step = 1; step <= 5; step++) {
      const frac = step / 5;
      const sx = prevX + (car.pos.x - prevX) * frac;
      const sz = prevZ + (car.pos.z - prevZ) * frac;
      const dx = sx - ramp.pos.x;
      const dz = sz - ramp.pos.z;
      const localFwd = dx * rFwdX + dz * rFwdZ;
      const localRight = dx * rRightX + dz * rRightZ;
      if (
        Math.abs(localRight) <= ramp.width * 0.56 &&
        localFwd >= -hl - 0.35 &&
        localFwd <= hl + 0.35
      ) {
        hitRamp = true;
        const u = Math.max(0, Math.min(1, (localFwd + hl) / ramp.length));
        if (u > bestU) bestU = u;
      }
    }

    if (hitRamp) {
      const endDx = car.pos.x - ramp.pos.x;
      const endDz = car.pos.z - ramp.pos.z;
      const endLocalFwd = endDx * rFwdX + endDz * rFwdZ;
      const endU = Math.max(0, Math.min(1, (endLocalFwd + hl) / ramp.length));
      const effectiveU = Math.max(bestU, endU);
      const baseGroundY = ramp.pos.y + endLocalFwd * ramp.slopeY;
      const rampFloorCandidate = baseGroundY + 0.015 + endU * 1.48;

      if (car.pos.y <= rampFloorCandidate + 0.85 && car.velY <= 4.5) {
        onRampFloorY = onRampFloorY === null ? rampFloorCandidate : Math.max(onRampFloorY, rampFloorCandidate);
        rampSlopePitch = -(Math.atan2(1.48, ramp.length) + Math.atan(ramp.slopeY));
        const crossedLipAtSpeed =
          car.speed > 7.5 &&
          (endLocalFwd >= hl * 0.84 || (bestU >= 0.88 && prevLocalFwd < hl && endLocalFwd >= hl * 0.78));
        if ((car.grounded || car.pos.y <= rampFloorCandidate + 0.55) && crossedLipAtSpeed) {
          car.grounded = false;
          car.velY = ramp.launchVelY + Math.max(0, ramp.slopeY * car.speed * 0.35);
          const boostedFwd = Math.max(car.speed, ramp.boostSpeed);
          car.vx = Math.sin(car.yaw) * boostedFwd;
          car.vz = Math.cos(car.yaw) * boostedFwd;
          car.speed = boostedFwd;
          car.pos.y = Math.max(car.pos.y, rampFloorCandidate + 0.08);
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

export interface CarCollisionBounds {
  halfWidth: number;
  halfLength: number;
}

export function getCarCollisionBounds(modelId?: string): CarCollisionBounds {
  switch (modelId) {
    case 'kart':
      return { halfWidth: 0.78, halfLength: 1.16 };
    case 'hatchback_sports':
      return { halfWidth: 0.88, halfLength: 1.36 };
    case 'suv':
      return { halfWidth: 0.94, halfLength: 1.48 };
    case 'truck':
      return { halfWidth: 0.96, halfLength: 1.56 };
    case 'sedan_sports':
    case 'police':
      return { halfWidth: 0.9, halfLength: 1.48 };
    default:
      return { halfWidth: 0.9, halfLength: 1.54 };
  }
}

export interface CarOBBOverlap {
  nx: number;
  nz: number;
  overlap: number;
}

export function computeCarOBBOverlap(
  aPos: Vec3,
  aYaw: number,
  aModelId: string | undefined,
  bPos: Vec3,
  bYaw: number,
  bModelId: string | undefined,
): CarOBBOverlap | null {
  const dy = Math.abs(bPos.y - aPos.y);
  if (dy >= 1.8) return null;

  const ba = getCarCollisionBounds(aModelId);
  const bb = getCarCollisionBounds(bModelId);
  const dx = bPos.x - aPos.x;
  const dz = bPos.z - aPos.z;
  const maxReach = ba.halfLength + bb.halfLength + 0.65;
  if (dx * dx + dz * dz > maxReach * maxReach) return null;

  const aFwdX = Math.sin(aYaw);
  const aFwdZ = Math.cos(aYaw);
  const aRightX = aFwdZ;
  const aRightZ = -aFwdX;

  const bFwdX = Math.sin(bYaw);
  const bFwdZ = Math.cos(bYaw);
  const bRightX = bFwdZ;
  const bRightZ = -bFwdX;

  let minOv = Infinity;
  let bestX = 1;
  let bestZ = 0;

  const testAxis = (ax: number, az: number): boolean => {
    const dist = Math.abs(dx * ax + dz * az);
    const rA =
      ba.halfLength * Math.abs(aFwdX * ax + aFwdZ * az) +
      ba.halfWidth * Math.abs(aRightX * ax + aRightZ * az);
    const rB =
      bb.halfLength * Math.abs(bFwdX * ax + bFwdZ * az) +
      bb.halfWidth * Math.abs(bRightX * ax + bRightZ * az);
    const ov = rA + rB - dist;
    if (ov <= 0) return false;
    if (ov < minOv) {
      minOv = ov;
      bestX = ax;
      bestZ = az;
    }
    return true;
  };

  if (!testAxis(aFwdX, aFwdZ)) return null;
  if (!testAxis(aRightX, aRightZ)) return null;
  if (!testAxis(bFwdX, bFwdZ)) return null;
  if (!testAxis(bRightX, bRightZ)) return null;

  if (dx * bestX + dz * bestZ < 0) {
    bestX = -bestX;
    bestZ = -bestZ;
  }

  return { nx: bestX, nz: bestZ, overlap: minOv };
}

export interface CarCollisionBody {
  carConfig: CarConfig;
  pos: Vec3;
  vx: number;
  vz: number;
  yaw: number;
  yawVel: number;
  speed: number;
  suspVel: number;
  onShortcut: boolean;
  sampleHint: number;
}

export function clampCarToTrackBounds(car: CarCollisionBody): void {
  const proj = projectToCircuit(car.pos.x, car.pos.z, car.onShortcut, car.sampleHint);
  car.onShortcut = proj.onShortcut;
  car.sampleHint = proj.sample.idx;
  const maxLat = Math.max(1.5, proj.halfWidth - 1.05);
  const sideSign = proj.signedLateral >= 0 ? 1 : -1;
  const forkOpen = isForkJunctionOpen(proj.onShortcut, proj.sample.idx, sideSign);
  if (proj.absLateral > maxLat && !forkOpen) {
    car.pos.x = proj.sample.pos.x + proj.sample.right.x * sideSign * maxLat;
    car.pos.z = proj.sample.pos.z + proj.sample.right.z * sideSign * maxLat;
    const wallNx = -proj.sample.right.x * sideSign;
    const wallNz = -proj.sample.right.z * sideSign;
    const vn = car.vx * wallNx + car.vz * wallNz;
    if (vn < 0) {
      car.vx += wallNx * (-vn * 1.15);
      car.vz += wallNz * (-vn * 1.15);
      car.speed = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
    }
  }
}

export interface CarPairCollisionResult {
  impactMag: number;
  contactPos: Vec3;
}

export function resolveCarPairOBB(
  a: CarCollisionBody,
  b: CarCollisionBody,
  clampToTrack = true,
  aMassScale = 1,
  bMassScale = 1,
): CarPairCollisionResult | null {
  const hit = computeCarOBBOverlap(
    a.pos,
    a.yaw,
    a.carConfig.modelId,
    b.pos,
    b.yaw,
    b.carConfig.modelId,
  );
  if (!hit) return null;

  const specA = getCarPhysicsSpec(a.carConfig.modelId);
  const specB = getCarPhysicsSpec(b.carConfig.modelId);
  const invMassA = aMassScale / Math.max(0.4, specA.collisionMassFactor);
  const invMassB = bMassScale / Math.max(0.4, specB.collisionMassFactor);
  const invMassSum = invMassA + invMassB;
  if (invMassSum <= 0) return null;

  const { nx, nz, overlap } = hit;
  const sep = overlap * 1.02;
  a.pos.x -= nx * sep * (invMassA / invMassSum);
  a.pos.z -= nz * sep * (invMassA / invMassSum);
  b.pos.x += nx * sep * (invMassB / invMassSum);
  b.pos.z += nz * sep * (invMassB / invMassSum);

  if (clampToTrack) {
    clampCarToTrackBounds(a);
    clampCarToTrackBounds(b);
  }

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const velAlongNormal = rvx * nx + rvz * nz;
  let impactMag = 0;

  if (velAlongNormal < 0) {
    impactMag = -velAlongNormal;
    const restitution = impactMag > 4.0 ? 0.38 : 0.14;
    const jImp = (-(1 + restitution) * velAlongNormal) / invMassSum;

    a.vx -= jImp * invMassA * nx;
    a.vz -= jImp * invMassA * nz;
    b.vx += jImp * invMassB * nx;
    b.vz += jImp * invMassB * nz;

    // Slight tangential scrub friction for realistic side-to-side rubbing
    const tx = -nz;
    const tz = nx;
    const vt = rvx * tx + rvz * tz;
    const maxFric = jImp * 0.16;
    const jt = Math.max(-maxFric, Math.min(maxFric, -vt / invMassSum));
    a.vx -= jt * invMassA * tx;
    a.vz -= jt * invMassA * tz;
    b.vx += jt * invMassB * tx;
    b.vz += jt * invMassB * tz;

    if (impactMag > 2.2) {
      a.vx *= 0.94;
      a.vz *= 0.94;
      b.vx *= 0.94;
      b.vz *= 0.94;

      const crossA = Math.sin(a.yaw) * nz - Math.cos(a.yaw) * nx;
      const crossB = Math.sin(b.yaw) * (-nz) - Math.cos(b.yaw) * (-nx);
      a.yawVel += crossA * Math.min(2.6, impactMag * 0.15) * (invMassA / invMassSum);
      b.yawVel += crossB * Math.min(2.6, impactMag * 0.15) * (invMassB / invMassSum);

      a.suspVel -= Math.min(1.6, impactMag * 0.12);
      b.suspVel -= Math.min(1.6, impactMag * 0.12);
    }

    a.speed = a.vx * Math.sin(a.yaw) + a.vz * Math.cos(a.yaw);
    b.speed = b.vx * Math.sin(b.yaw) + b.vz * Math.cos(b.yaw);
  }

  return {
    impactMag,
    contactPos: {
      x: (a.pos.x + b.pos.x) * 0.5,
      y: (a.pos.y + b.pos.y) * 0.5 + 0.7,
      z: (a.pos.z + b.pos.z) * 0.5,
    },
  };
}

export const INTRO_TRACK_PHASE_SEC = 1.55;
export const INTRO_CAR_STEP_SEC = 1.45;
export const INTRO_LINEUP_PHASE_SEC = 1.65;

export function getCarChaosIntroDurationMs(playerCount: number): number {
  const count = Math.max(1, playerCount);
  return Math.round((INTRO_TRACK_PHASE_SEC + count * INTRO_CAR_STEP_SEC + INTRO_LINEUP_PHASE_SEC) * 1000);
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
    this.fixedStep = fixedStep;
    this.totalLaps = settings.laps || 3;
    this.totalDurationMs = (settings.durationMinutes || 5) * 60_000;
    this.timeRemainingMs = this.totalDurationMs;
    this.introDurationMs = getCarChaosIntroDurationMs(players.length);
    this.weather = settings.weather || 'sunny';
    this.timeOfDay = settings.timeOfDay || 'day';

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
        hitTimer: 0,
        repairTimer: 0,
        destroyedTimer: 0,
        invulnTimer: 0,
        virtualLap: 0,
        prevProgressT: proj.lapProgressT,
        progress: proj.lapProgressT - 1,
        rank: idx + 1,
        finished: false,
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
        inputQueue: [],
        highestEnqueuedSeq: 0,
        lastInputSeq: 0,
        queuedUseItem: false,
        queuedUseItem2: false,
        useItemRetrySteps: 0,
        useItem2RetrySteps: 0,
        prevUseItem: false,
        prevUseItem2: false,
        prevDrift: false,
        wallCooldown: 0,
        colDmgCooldown: 0,
        wrongWayTimer: 0,
        notice: '',
        noticeTimer: 0,
        disconnectSec: 0,
        timeSinceInputSec: 0,
        lateDrops: 0,
        starvedSteps: 0,
      };
    });

    if (this.allowedPowerups.length === 0) {
      this.itemBoxes = [];
    } else {
      this.itemBoxes = CIRCUIT_ITEM_BOXES.map((b, idx) => ({
        id: b.id,
        kind: this.disabledPowerupSet.has(b.defaultKind)
          ? this.allowedPowerups[idx % this.allowedPowerups.length]
          : b.defaultKind,
        pos: { x: b.pos.x, y: b.pos.y + 1.05, z: b.pos.z },
        active: true,
        respawnTimer: 0,
      }));
    }
  }

  public setInput(playerId: string, input: PlayerInput): void {
    const c = this.cars.find((p) => p.playerId === playerId);
    if (!c) return;

    const clampAxis = (v: number | undefined) =>
      Math.max(-1, Math.min(1, Number.isFinite(v) ? (v as number) : 0));

    if (this.fixedStep && this.status === 'playing' && Array.isArray(input.steps) && input.steps.length > 0) {
      // Tick-addressed inputs: `seq` is the physics step (simStep) the input must be executed at.
      // The client runs ahead of the server so that inputs arrive just before their step; the
      // server never rewinds - an input that arrives after its step already ran is dropped
      // (that step was simulated by holding the previous input) and reported back as `late`.
      let latestStep: PlayerInputStep | null = null;
      let queuedAny = false;
      for (const raw of input.steps) {
        if (!raw || typeof raw.seq !== 'number') continue;
        if (!latestStep || raw.seq > latestStep.seq) {
          latestStep = raw;
        }
        if (raw.seq <= c.highestEnqueuedSeq) continue;
        c.highestEnqueuedSeq = raw.seq;
        if (raw.seq <= this.simStep) {
          c.lateDrops += 1;
          if (raw.useItem) c.queuedUseItem = true;
          if (raw.useItem2) c.queuedUseItem2 = true;
          continue;
        }
        const st: PlayerInputStep = {
          seq: raw.seq,
          moveX: clampAxis(raw.moveX),
          moveZ: clampAxis(raw.moveZ),
          useItem: Boolean(raw.useItem),
          useItem2: Boolean(raw.useItem2),
        };
        c.inputQueue.push(st);
        queuedAny = true;
      }
      // If mobile frame hitch/latency caused all steps in the packet to arrive past simStep,
      // still adopt the player's latest steering/gas/brake state so brake/release never freezes on old gas!
      if (!queuedAny && c.inputQueue.length === 0 && latestStep) {
        c.input.moveX = clampAxis(latestStep.moveX);
        c.input.moveZ = clampAxis(latestStep.moveZ);
        if (latestStep.seq > c.lastInputSeq) {
          c.lastInputSeq = latestStep.seq;
        }
      }
      if (c.inputQueue.length > 48) {
        const dropCount = c.inputQueue.length - 48;
        for (let i = 0; i < dropCount; i++) {
          if (c.inputQueue[i].useItem) c.queuedUseItem = true;
          if (c.inputQueue[i].useItem2) c.queuedUseItem2 = true;
        }
        c.inputQueue.splice(0, dropCount);
      }
      c.timeSinceInputSec = 0;
      return;
    }

    if (this.status !== 'playing') {
      c.inputQueue = [];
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

  public removePlayer(playerId: string): boolean {
    const idx = this.cars.findIndex((p) => p.playerId === playerId);
    if (idx === -1) return false;
    this.cars.splice(idx, 1);
    this.playerRttMs.delete(playerId);
    this.playerInterpMs.delete(playerId);
    for (const p of this.projectiles) {
      if (p.targetId === playerId) p.targetId = null;
    }
    this.updateStandings();
    if (this.status === 'playing' && this.cars.length > 0) {
      const allFinished = this.cars.every(
        (c) => c.finished || (!c.connected && c.disconnectSec >= 15),
      );
      if (allFinished) {
        this.status = 'finished';
        if (!this.winnerPlayerId) {
          const sorted = [...this.cars].sort((a, b) => a.rank - b.rank);
          this.winnerPlayerId = sorted[0].playerId;
        }
      }
    }
    return true;
  }

  public setPlayerRtt(playerId: string, rttMs: number): void {
    if (!Number.isFinite(rttMs)) return;
    this.playerRttMs.set(playerId, Math.max(0, Math.min(450, rttMs)));
  }

  /** Remote-entity interpolation delay (ms) the given client is currently rendering with. */
  public setPlayerInterpDelay(playerId: string, interpMs: number): void {
    if (!Number.isFinite(interpMs)) return;
    this.playerInterpMs.set(playerId, Math.max(0, Math.min(300, interpMs)));
  }

  /** Heartbeat from a client with nothing new to simulate (e.g. while its car is wrecked). */
  public touchPlayerInput(playerId: string): void {
    const c = this.cars.find((p) => p.playerId === playerId);
    if (c) c.timeSinceInputSec = 0;
  }

  /**
   * Compact authoritative state of every car + projectile, stamped with the sim step it
   * describes. Positions are the exact simulation values (no rounding) so that clients can
   * replay their un-acked inputs on top of it and land on the same result.
   */
  public getNetFrame(): NetFrame {
    const cars: NetCarState[] = this.cars.map((c) => {
      let flags = 0;
      if (c.grounded) flags |= 1;
      if (c.drifting) flags |= 2;
      if (c.onShortcut) flags |= 4;
      if (c.onMud) flags |= 8;
      if (c.finished) flags |= 16;
      if (c.destroyedTimer > 0) flags |= 32;
      if (c.connected) flags |= 64;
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

  /** Per-client feedback: last executed input tick, how many inputs are queued ahead, late-drop counter. */
  public getPlayerAck(playerId: string): { ackSeq: number; queueDepth: number; lateCount: number } {
    const c = this.cars.find((p) => p.playerId === playerId);
    if (!c) return { ackSeq: 0, queueDepth: 0, lateCount: 0 };
    let depth = 0;
    for (const q of c.inputQueue) if (q.seq > this.simStep) depth += 1;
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
    // The attacker sees other cars `one-way latency + interpolation delay` in the past: rewind by exactly that.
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

  public step(dt: number, includeCosmetics = true, compactTick = false): MatchSnapshot {
    const maxFrameDt = this.fixedStep ? 0.08 : 0.05;
    const safeDt = Math.min(maxFrameDt, Math.max(0.001, dt));
    this.tick += 1;
    this.elapsedMs += safeDt * 1000;
    this.pendingEvents = [];

    if (this.status === 'intro') {
      this.introElapsedMs += safeDt * 1000;
      if (this.introElapsedMs >= this.introDurationMs) {
        this.introElapsedMs = this.introDurationMs;
        this.status = 'countdown';
        this.countdownTimer = 3.2;
      }
      return this.getSnapshot(undefined, includeCosmetics, compactTick);
    }

    if (this.status === 'countdown') {
      this.countdownTimer -= safeDt;
      if (this.countdownTimer <= 0) {
        this.status = 'playing';
        this.physicsAcc = 0;
      }
      return this.getSnapshot(undefined, includeCosmetics, compactTick);
    }

    if (this.status === 'finished') {
      return this.getSnapshot(undefined, true, false);
    }

    let finishedNow = false;
    if (this.fixedStep) {
      this.physicsAcc = Math.min(CAR_FIXED_DT * 4, this.physicsAcc + safeDt);
      while (this.physicsAcc >= CAR_FIXED_DT - 1e-6) {
        for (const car of this.cars) {
          if (car.isBot) continue;
          if (!car.connected) {
            car.disconnectSec += CAR_FIXED_DT;
          } else {
            car.disconnectSec = 0;
          }
          const execTick = this.simStep + 1;
          // Inputs addressed to a step that already ran can no longer be applied
          while (car.inputQueue.length > 0 && car.inputQueue[0].seq < execTick) {
            const dropped = car.inputQueue.shift()!;
            car.lateDrops += 1;
            if (dropped.useItem) car.queuedUseItem = true;
            if (dropped.useItem2) car.queuedUseItem2 = true;
          }
          if (car.inputQueue.length > 0 && car.inputQueue[0].seq === execTick) {
            const st = car.inputQueue.shift()!;
            car.input = {
              ...car.input,
              seq: st.seq,
              moveX: st.moveX,
              moveZ: st.moveZ,
              useItem: Boolean(st.useItem),
              useItem2: Boolean(st.useItem2),
            };
            car.lastInputSeq = st.seq;
            car.timeSinceInputSec = 0;
          } else {
            car.starvedSteps += 1;
            car.input.useItem = false;
            car.input.useItem2 = false;
            car.timeSinceInputSec += CAR_FIXED_DT;
            // Packet-loss stabilization: never hijack gas/steering with autopilot on connected players;
            // smoothly decay held turn and release throttle if input packets stop arriving.
            if (!car.connected || car.timeSinceInputSec > 0.35) {
              car.input.moveX *= Math.exp(-8 * CAR_FIXED_DT);
              if (Math.abs(car.input.moveX) < 0.02) car.input.moveX = 0;
              if (!car.connected || car.timeSinceInputSec > 0.55) {
                car.input.moveZ *= Math.exp(-8 * CAR_FIXED_DT);
                if (Math.abs(car.input.moveZ) < 0.02) car.input.moveZ = 0;
              }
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

    return this.getSnapshot(
      undefined,
      finishedNow ? true : includeCosmetics,
      finishedNow ? false : compactTick,
    );
  }

  private stepPlayingSubstep(subDt: number): boolean {
    this.simStep += 1;
    this.raceElapsedMs += subDt * 1000;
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - subDt * 1000);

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
    const allFinished = this.cars.every(
      (c) => c.finished || (!c.connected && c.disconnectSec >= 15),
    );
    if (
      allFinished ||
      this.timeRemainingMs <= 0 ||
      (this.finishCountdownMs !== null && this.finishCountdownMs <= 0)
    ) {
      this.status = 'finished';
      if (!this.winnerPlayerId && this.cars.length > 0) {
        const sorted = [...this.cars].sort((a, b) => a.rank - b.rank);
        this.winnerPlayerId = sorted[0].playerId;
      }
      return true;
    }
    return false;
  }

  private setCarNotice(car: InternalCar, msg: string, sec = 2.4): void {
    car.notice = msg;
    car.noticeTimer = sec;
  }

  private stepCar(car: InternalCar, dt: number): void {
    if (car.noticeTimer > 0) {
      car.noticeTimer = Math.max(0, car.noticeTimer - dt);
      if (car.noticeTimer <= 0) car.notice = '';
    }

    car.turboTimer = Math.max(0, car.turboTimer - dt);
    car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    car.slowTimer = Math.max(0, car.slowTimer - dt);
    car.hitTimer = Math.max(0, car.hitTimer - dt);
    car.repairTimer = Math.max(0, car.repairTimer - dt);
    car.invulnTimer = Math.max(0, car.invulnTimer - dt);
    car.wallCooldown = Math.max(0, car.wallCooldown - dt);
    car.colDmgCooldown = Math.max(0, car.colDmgCooldown - dt);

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
        this.setCarNotice(car, 'Auto riparata e rimessa in pista!', 2.2);
        this.pendingEvents.push({ type: 'car_respawn', playerId: car.playerId, pos: { ...car.pos } });
      }
      return;
    }

    if (car.finished) {
      this.stepFinishedCarParking(car, dt);
      car.progress = this.totalLaps + (1_000_000 - (car.finishTimeMs || 999_999)) / 1_000_000;
      return;
    }

    const useItemNow = Boolean(car.input.useItem) || car.queuedUseItem;
    car.queuedUseItem = false;
    if (useItemNow && !car.prevUseItem) {
      car.useItemRetrySteps = 5;
    }
    if (car.useItemRetrySteps > 0) {
      if (car.heldItem && !car.finished) {
        this.activatePowerup(car, car.heldItem);
        car.heldItem = null;
        car.useItemRetrySteps = 0;
      } else {
        car.useItemRetrySteps -= 1;
      }
    }
    car.prevUseItem = Boolean(car.input.useItem);

    const useItem2Now = Boolean(car.input.useItem2) || car.queuedUseItem2;
    car.queuedUseItem2 = false;
    if (useItem2Now && !car.prevUseItem2) {
      car.useItem2RetrySteps = 5;
    }
    if (car.useItem2RetrySteps > 0) {
      if (car.heldItem2 && !car.finished) {
        this.activatePowerup(car, car.heldItem2);
        car.heldItem2 = null;
        car.useItem2RetrySteps = 0;
      } else {
        car.useItem2RetrySteps -= 1;
      }
    }
    car.prevUseItem2 = Boolean(car.input.useItem2);
    car.prevDrift = false;

    const beforeStepX = car.pos.x;
    const beforeStepZ = car.pos.z;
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

    // Guardrail impact energy loss
    if (!car.finished && res.wallImpactSpeed > 5.5 && car.wallCooldown <= 0) {
      const dmg = Math.round(Math.min(18, Math.max(4, (res.wallImpactSpeed - 4.5) * 0.7)));
      car.wallCooldown = 0.55;
      this.applyCrashDamage(car, dmg, `Urto staccionata! -${dmg} Energia`);
      if (car.destroyedTimer > 0) return;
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

    // Check visible 3D Powerup Pickups (swept midpoint + endpoint so high-speed cars never skip past pickups)
    if (!car.finished && (!car.heldItem || !car.heldItem2)) {
      const midX = (beforeStepX + car.pos.x) * 0.5;
      const midZ = (beforeStepZ + car.pos.z) * 0.5;
      const pickupR2 = 2.65 * 2.65;
      for (const box of this.itemBoxes) {
        if (!box.active) continue;
        const dxEnd = car.pos.x - box.pos.x;
        const dzEnd = car.pos.z - box.pos.z;
        const dxMid = midX - box.pos.x;
        const dzMid = midZ - box.pos.z;
        if (
          (dxEnd * dxEnd + dzEnd * dzEnd <= pickupR2 || dxMid * dxMid + dzMid * dzMid <= pickupR2) &&
          Math.abs(car.pos.y - box.pos.y) < 2.6
        ) {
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
        if (car.virtualLap > this.totalLaps) {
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
          this.setCarNotice(car, `Giro ${car.virtualLap}/${this.totalLaps}!`, 2.2);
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
    const reportedPairs = new Set<number>();
    const n = this.cars.length;
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < n; i++) {
        const a = this.cars[i];
        if (a.destroyedTimer > 0 || a.finished) continue;
        const specA = getCarPhysicsSpec(a.carConfig.modelId);
        for (let j = i + 1; j < n; j++) {
          const b = this.cars[j];
          if (b.destroyedTimer > 0 || b.finished) continue;
          const res = resolveCarPairOBB(a, b, true);
          if (!res) continue;
          const pairKey = i * 32 + j;
          if (res.impactMag > 2.2 && !reportedPairs.has(pairKey)) {
            reportedPairs.add(pairKey);
            const specB = getCarPhysicsSpec(b.carConfig.modelId);
            this.pendingEvents.push({
              type: 'car_collision',
              playerId: a.playerId,
              targetId: b.playerId,
              pos: res.contactPos,
            });

            if (res.impactMag > 3.8) {
              if (a.colDmgCooldown <= 0) {
                const dmgA = Math.round(
                  Math.min(
                    16,
                    Math.max(4, (res.impactMag - 3.0) * 0.72 * (specB.collisionMassFactor / specA.collisionMassFactor)),
                  ),
                );
                a.colDmgCooldown = 0.55;
                this.applyCrashDamage(a, dmgA, `Collisione! -${dmgA} Energia`);
              }
              if (b.colDmgCooldown <= 0) {
                const dmgB = Math.round(
                  Math.min(
                    16,
                    Math.max(4, (res.impactMag - 3.0) * 0.72 * (specA.collisionMassFactor / specB.collisionMassFactor)),
                  ),
                );
                b.colDmgCooldown = 0.55;
                this.applyCrashDamage(b, dmgB, `Collisione! -${dmgB} Energia`);
              }
            }
          }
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
        pos: { x: car.pos.x, y: car.pos.y + 0.5, z: car.pos.z },
        radius: 1.5,
        maxRadius: 16.0,
        life: 0.48,
        maxLife: 0.48,
        hitPlayers: new Set([car.playerId]),
      });
      this.setCarNotice(car, 'Onda Elettrica!', 1.6);
      this.pendingEvents.push({ type: 'car_shockwave', playerId: car.playerId, pos: { ...car.pos } });
      return;
    }

    if (kind === 'bomb') {
      const rawBx = car.pos.x - fwdX * 3.0;
      const rawBz = car.pos.z - fwdZ * 3.0;
      const bProj = projectToCircuit(rawBx, rawBz, car.onShortcut, car.sampleHint);
      const maxLat = Math.max(1.2, bProj.halfWidth - 1.2);
      const clampedLat = Math.max(-maxLat, Math.min(maxLat, bProj.signedLateral));
      const bx = bProj.sample.pos.x + bProj.sample.right.x * clampedLat;
      const bz = bProj.sample.pos.z + bProj.sample.right.z * clampedLat;
      const bombPos = { x: bx, y: bProj.groundY + 0.55, z: bz };
      this.bombs.push({
        id: `bm_${this.seq++}`,
        ownerId: car.playerId,
        pos: bombPos,
        armTimer: 0.75,
      });
      this.setCarNotice(car, 'Bomba piazzata dietro di te!', 1.8);
      this.pendingEvents.push({ type: 'car_bomb_drop', playerId: car.playerId, pos: bombPos });
      return;
    }

    if (kind === 'homing_missile') {
      const activeRivals = this.cars.filter(
        (r) => r.playerId !== car.playerId && r.destroyedTimer <= 0 && !r.finished,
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

      // Spawn cleanly in front of the front bumper inside road boundaries so launch never clips behind the car or wall-crashes
      const rawX = car.pos.x + fwdX * 3.4;
      const rawZ = car.pos.z + fwdZ * 3.4;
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
        speed: Math.max(66, car.speed + 24),
        life: 8.5,
        hitCooldown: 0.18,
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
        .filter((r) => r.playerId !== car.playerId && !r.finished && r.destroyedTimer <= 0)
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
        const stepAhead = 7 + k * 3; // ~65m to ~145m ahead of the leader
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
  ): void {
    if (target.destroyedTimer > 0 || target.invulnTimer > 0) return;

    if (target.shieldTimer > 0) {
      target.shieldTimer = 0;
      this.setCarNotice(target, 'Urto assorbito dallo Scudo!', 1.5);
      this.pendingEvents.push({
        type: 'car_shield_block',
        playerId: target.playerId,
        pos: { ...target.pos },
      });
      return;
    }

    target.hp = Math.max(0, target.hp - damage);
    target.hitTimer = 0.45;
    target.vx *= 0.86;
    target.vz *= 0.86;
    target.speed *= 0.86;
    this.setCarNotice(target, hitNotice, 1.4);
    this.pendingEvents.push({ type: 'car_hit', playerId: target.playerId, pos: { ...target.pos } });

    if (target.hp <= 0) {
      this.triggerCarDestruction(target);
    }
  }

  private applyDamage(
    target: InternalCar,
    damage: number,
    hitNotice: string,
    canBeShielded = true,
  ): void {
    if (target.destroyedTimer > 0 || target.invulnTimer > 0) return;

    if (canBeShielded && target.shieldTimer > 0) {
      target.shieldTimer = 0;
      this.setCarNotice(target, 'Attacco assorbito dallo Scudo!', 2.0);
      this.pendingEvents.push({
        type: 'car_shield_block',
        playerId: target.playerId,
        pos: { ...target.pos },
      });
      return;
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
  }

  private triggerCarDestruction(target: InternalCar): void {
    target.destroyedTimer = 3.0;
    target.heldItem = null;
    target.heldItem2 = null;
    target.turboTimer = 0;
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

      // Track-guided homing toward the target (follows track curves until within final interception range)
      const tgt = p.targetId
        ? this.cars.find((c) => c.playerId === p.targetId && c.destroyedTimer <= 0)
        : undefined;

      if (tgt) {
        const distToTgt = Math.hypot(tgt.pos.x - p.pos.x, tgt.pos.z - p.pos.z);
        let aimX = tgt.pos.x;
        let aimZ = tgt.pos.z;

        if (distToTgt > 26) {
          const tgtProj = projectToCircuit(tgt.pos.x, tgt.pos.z, tgt.onShortcut, tgt.sampleHint);
          const useAltBranch = curProj.onShortcut || (tgt.onShortcut && curProj.sample.idx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 4);
          let aheadSample = CIRCUIT_SAMPLES[(curProj.sample.idx + 7) % CIRCUIT_SAMPLES.length];

          if (useAltBranch) {
            const altIdx = curProj.onShortcut
              ? Math.min(CIRCUIT_ALT_SAMPLES.length - 1, curProj.sample.idx + 7)
              : 6;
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
          ? CIRCUIT_ALT_SAMPLES[Math.min(CIRCUIT_ALT_SAMPLES.length - 1, curProj.sample.idx + 6)]
          : CIRCUIT_SAMPLES[(curProj.sample.idx + 6) % CIRCUIT_SAMPLES.length];
        const desiredYaw = Math.atan2(aheadSample.pos.x - p.pos.x, aheadSample.pos.z - p.pos.z);
        const diff = wrapAngle(desiredYaw - p.yaw);
        const maxTurn = 5.0 * dt;
        p.yaw = wrapAngle(p.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
      }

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
        for (const c of this.cars) {
          if (c.playerId === p.ownerId || c.destroyedTimer > 0 || c.finished) continue;
          const dx = c.pos.x - p.pos.x;
          const dz = c.pos.z - p.pos.z;
          if (dx * dx + dz * dz <= 2.75 * 2.75 && Math.abs(c.pos.y - p.pos.y) < 2.4) {
            hitCar = c;
            break;
          }
        }
      }

      if (hitCar) {
        this.applyDamage(hitCar, 35, 'Colpito dal Missile!', true);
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
      let detonatedBy: InternalCar | null = null;
      for (const c of this.cars) {
        if (c.destroyedTimer > 0 || c.finished) continue;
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
        this.applyDamage(detonatedBy, 38, 'Esploso su una Bomba!', true);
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
      const frac = 1 - sw.life / sw.maxLife;
      sw.radius = 1.5 + (sw.maxRadius - 1.5) * frac;

      for (const c of this.cars) {
        if (sw.hitPlayers.has(c.playerId) || c.destroyedTimer > 0 || c.finished) continue;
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
          this.applyDamage(c, 18, 'Sbalzato dall’Onda Elettrica!', true);
        }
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

      for (const c of this.cars) {
        if (lt.hitPlayers.has(c.playerId) || c.destroyedTimer > 0 || c.finished) continue;
        const dx = c.pos.x - lt.pos.x;
        const dz = c.pos.z - lt.pos.z;
        if (dx * dx + dz * dz <= lt.radius * lt.radius) {
          lt.hitPlayers.add(c.playerId);
          c.slowTimer = Math.max(c.slowTimer, 2.4);
          this.applyDamage(c, 28, 'Colpito dal Fulmine!', true);
        }
      }
      active.push(lt);
    }
    this.lightningStrikes = active;
  }

  private updateStandings(): void {
    const sorted = [...this.cars].sort((a, b) => {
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
    return [...this.cars]
      .sort((a, b) => a.rank - b.rank)
      .map((c) => ({
        playerId: c.playerId,
        username: c.username,
        rank: c.rank,
        lap: Math.min(this.totalLaps, Math.max(1, c.virtualLap)),
        finished: c.finished,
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
    if (this.status !== 'playing' || botIds.length === 0) return;
    const lookAheadBase = difficulty === 'hard' ? 6 : difficulty === 'easy' ? 4 : 5;
    const steerGain = difficulty === 'hard' ? 2.35 : difficulty === 'easy' ? 1.65 : 2.0;
    const topThrottle = difficulty === 'hard' ? -1.0 : difficulty === 'easy' ? -0.82 : -0.94;
    const cornerThrottle = difficulty === 'hard' ? -0.84 : difficulty === 'easy' ? -0.58 : -0.74;
    const laneSpread = difficulty === 'hard' ? 1.8 : difficulty === 'easy' ? 2.6 : 2.2;

    for (let i = 0; i < botIds.length; i++) {
      const id = botIds[i];
      const c = this.cars.find((pl) => pl.playerId === id);
      if (!c || c.finished || c.destroyedTimer > 0) continue;

      const proj = projectToCircuit(c.pos.x, c.pos.z, c.onShortcut, c.sampleHint);
      const carLap = Math.min(this.totalLaps, Math.max(1, c.virtualLap));
      const wantsAltBranch = (i + carLap) % 2 === 1;
      let targetSample =
        CIRCUIT_SAMPLES[(proj.sample.idx + lookAheadBase + (i % 2)) % CIRCUIT_SAMPLES.length];

      if (proj.onShortcut) {
        const altTargetIdx = Math.min(
          CIRCUIT_ALT_SAMPLES.length - 1,
          proj.sample.idx + lookAheadBase + (i % 2),
        );
        targetSample = CIRCUIT_ALT_SAMPLES[altTargetIdx];
      } else if (
        wantsAltBranch &&
        proj.sample.idx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 6 &&
        proj.sample.idx <= CIRCUIT_ALT_SPLIT_MAIN_IDX + 4
      ) {
        const altEntryIdx = Math.min(
          CIRCUIT_ALT_SAMPLES.length - 1,
          Math.max(4, proj.sample.idx - CIRCUIT_ALT_SPLIT_MAIN_IDX + 6),
        );
        targetSample = CIRCUIT_ALT_SAMPLES[altEntryIdx];
      }

      const laneOffset = ((i % 3) - 1) * laneSpread;
      const tx = targetSample.pos.x + targetSample.right.x * laneOffset;
      const tz = targetSample.pos.z + targetSample.right.z * laneOffset;

      const desiredYaw = Math.atan2(tx - c.pos.x, tz - c.pos.z);
      const diff = wrapAngle(desiredYaw - c.yaw);
      const steer = Math.max(-1, Math.min(1, -diff * steerGain));
      const speedLimitFactor =
        Math.abs(diff) > 0.58 ? cornerThrottle : Math.max(-1, topThrottle - (i % 2) * 0.02);

      const pView = { carHp: c.hp } as PlayerSimState;
      const useItem = shouldBotUseItem(c.heldItem, pView, difficulty);
      const useItem2 = !useItem && shouldBotUseItem(c.heldItem2, pView, difficulty);

      c.input = {
        moveX: steer,
        moveZ: speedLimitFactor,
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
  ): MatchSnapshot {
    const r3 = (v: number) => Math.round(v * 1000) * 0.001;
    const r2 = (v: number) => Math.round(v * 100) * 0.01;
    const lastProcessedSeq: Record<string, number> = {};
    const inputQueueDepth: Record<string, number> = {};
    const players: PlayerSimState[] = this.cars.map((c) => {
      lastProcessedSeq[c.playerId] = c.lastInputSeq;
      if (!c.isBot) inputQueueDepth[c.playerId] = c.inputQueue.length;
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
        carSpeed: r2(c.speed),
        carGear: c.gear,
        carSteer: r3(c.steerAngle),
        carDrifting: c.drifting,
        carTurboTimer: r3(c.turboTimer),
        carShieldTimer: r2(c.shieldTimer),
        carSlowTimer: r3(c.slowTimer),
        carHitTimer: r2(c.hitTimer),
        carRepairTimer: r2(c.repairTimer),
        carDestroyedTimer: r2(c.destroyedTimer),
        carInvulnTimer: r2(c.invulnTimer),
        carHeldItem: c.heldItem,
        carHeldItem2: c.heldItem2,
        carLap: Math.min(this.totalLaps, Math.max(1, c.virtualLap)),
        carRank: c.rank,
        carProgress: r3(c.progress),
        carFinished: c.finished,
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

    let boxesSig = '';
    for (let i = 0; i < this.itemBoxes.length; i++) {
      const b = this.itemBoxes[i];
      boxesSig += b.active ? '1' : '0';
      boxesSig += b.kind[0];
    }
    const boxesChanged = boxesSig !== this.lastBoxesSig;
    this.lastBoxesSig = boxesSig;
    const includeBoxes = !compactTick || boxesChanged || this.tick % 15 === 0;
    const includeStandings = !compactTick || this.status === 'finished' || this.tick % 4 === 0;

    const carChaos: CarChaosMatchState = {
      totalLaps: this.totalLaps,
      timeRemainingMs: Math.round(this.timeRemainingMs),
      finishCountdownMs: this.finishCountdownMs !== null ? Math.round(this.finishCountdownMs) : null,
      winnerPlayerId: this.winnerPlayerId,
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
      personalNotice: viewer?.notice || undefined,
      lastProcessedSeq,
      simStep: this.simStep,
      inputQueueDepth,
    };

    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      tick: this.tick,
      elapsedMs: Math.round(this.raceElapsedMs),
      serverTimeMs: Math.round(nowPerf - this.perfOriginMs),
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
): boolean {
  if (!item) return false;
  const aggroMult = difficulty === 'hard' ? 1.8 : difficulty === 'easy' ? 0.55 : 1.0;
  if (item === 'wrench') return (p.carHp ?? 100) < (difficulty === 'hard' ? 80 : 68);
  if (item === 'shield') return (p.carHp ?? 100) < (difficulty === 'hard' ? 88 : 76);
  if (item === 'bomb') return Math.random() < 0.045 * aggroMult;
  if (item === 'turbo' || item === 'lightning') return Math.random() < 0.075 * aggroMult;
  return Math.random() < 0.05 * aggroMult;
}

// Helper for Solo & Private Room AI CPU cars (supports branch selection, dual items & difficulty)
export function driveCarChaosBots(
  world: CarChaosWorld,
  botIds: string[],
  snap: MatchSnapshot,
  difficulty: BotDifficulty = 'medium',
): void {
  if (snap.status !== 'playing' || botIds.length === 0) return;

  const lookAheadBase = difficulty === 'hard' ? 6 : difficulty === 'easy' ? 4 : 5;
  const steerGain = difficulty === 'hard' ? 2.35 : difficulty === 'easy' ? 1.65 : 2.0;
  const topThrottle = difficulty === 'hard' ? -1.0 : difficulty === 'easy' ? -0.82 : -0.94;
  const cornerThrottle = difficulty === 'hard' ? -0.84 : difficulty === 'easy' ? -0.58 : -0.74;

  for (let i = 0; i < botIds.length; i++) {
    const id = botIds[i];
    const p = snap.players.find((pl) => pl.playerId === id);
    if (!p || p.finished || (p.carDestroyedTimer || 0) > 0) continue;

    const proj = projectToCircuit(p.pos.x, p.pos.z, false);
    const wantsAltBranch = (i + (p.carLap || 1)) % 2 === 1;
    let targetSample =
      CIRCUIT_SAMPLES[(proj.sample.idx + lookAheadBase + (i % 2)) % CIRCUIT_SAMPLES.length];

    if (proj.onShortcut) {
      const altTargetIdx = Math.min(
        CIRCUIT_ALT_SAMPLES.length - 1,
        proj.sample.idx + lookAheadBase + (i % 2),
      );
      targetSample = CIRCUIT_ALT_SAMPLES[altTargetIdx];
    } else if (
      wantsAltBranch &&
      proj.sample.idx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 6 &&
      proj.sample.idx <= CIRCUIT_ALT_SPLIT_MAIN_IDX + 4
    ) {
      const altEntryIdx = Math.min(
        CIRCUIT_ALT_SAMPLES.length - 1,
        Math.max(4, proj.sample.idx - CIRCUIT_ALT_SPLIT_MAIN_IDX + 6),
      );
      targetSample = CIRCUIT_ALT_SAMPLES[altEntryIdx];
    }

    const laneSpread = difficulty === 'hard' ? 1.8 : difficulty === 'easy' ? 2.6 : 2.2;
    const laneOffset = ((i % 3) - 1) * laneSpread;
    const tx = targetSample.pos.x + targetSample.right.x * laneOffset;
    const tz = targetSample.pos.z + targetSample.right.z * laneOffset;

    const desiredYaw = Math.atan2(tx - p.pos.x, tz - p.pos.z);
    const diff = wrapAngle(desiredYaw - p.yaw);
    const steer = Math.max(-1, Math.min(1, -diff * steerGain));
    const speedLimitFactor =
      Math.abs(diff) > 0.58 ? cornerThrottle : Math.max(-1, topThrottle - (i % 2) * 0.02);

    const useItem = shouldBotUseItem(p.carHeldItem, p, difficulty);
    const useItem2 = !useItem && shouldBotUseItem(p.carHeldItem2, p, difficulty);

    world.setInput(id, {
      moveX: steer,
      moveZ: speedLimitFactor,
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
