import {
  CIRCUIT_ALT_BOUNDS,
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_BOOST_PADS,
  CIRCUIT_POINT_TO_POINT,
  CIRCUIT_RAMPS,
  CIRCUIT_SAMPLES,
  CIRCUIT_TRACK_ID,
  getStartGridSlot,
  normalizeCircuitTrackId,
  setCircuitTrack,
  type TrackSample,
} from '../shared/trackMap.ts';
import type { CircuitTrackId, Vec3 } from '../shared/types.ts';

export interface MapIntroTitleMeta {
  eyebrow: string;
  title: string;
  subtitle: string;
  accentColor: string;
}

export const MAP_INTRO_META: Record<CircuitTrackId, MapIntroTitleMeta> = {
  classic: {
    eyebrow: 'GRAN PREMIO',
    title: 'Circuito Gran Premio',
    subtitle: 'Viadotti · Scorciatoia Canyon · Parabolica',
    accentColor: '#38BDF8',
  },
  ring: {
    eyebrow: 'CIRCUITO ALPINO',
    title: 'VELTRIX Ring',
    subtitle: 'Lago Alpino · Chicane in Quota · Tornanti',
    accentColor: '#22D3EE',
  },
  candy: {
    eyebrow: 'MONDO DOLCE',
    title: 'Candy World',
    subtitle: 'Syrup Canyon · Donut Hairpin · Waffle Tunnel',
    accentColor: '#FF7EB6',
  },
  rally: {
    eyebrow: 'PROVA SPECIALE',
    title: 'Mountain Descent',
    subtitle: 'Discesa Alpina · Ponte sulla Gola · Sterrato',
    accentColor: '#F97316',
  },
};

export type TrackLandmarkKind = 'curve' | 'ramp' | 'scenic';

export interface TrackLandmark {
  kind: TrackLandmarkKind;
  pos: Vec3;
  dirXZ: { x: number; z: number };
  score: number;
  sampleIdx: number;
}

export interface IntroCameraPose {
  pos: Vec3;
  lookAt: Vec3;
  fov: number;
  focusPos: Vec3;
}

interface IntroKeyframe {
  u: number;
  pos: Vec3;
  lookAt: Vec3;
  fovWide: number;
  fovPortrait: number;
}

interface CachedTrackPlan {
  landmarks: TrackLandmark[];
  keyframes: IntroKeyframe[];
}

const TRACK_PLAN_CACHE = new Map<CircuitTrackId, CachedTrackPlan>();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function distXZ(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function evalVecSpline(pts: Vec3[], segIdx: number, localU: number): Vec3 {
  const n = pts.length;
  const i0 = Math.max(0, segIdx - 1);
  const i1 = Math.max(0, Math.min(n - 1, segIdx));
  const i2 = Math.max(0, Math.min(n - 1, segIdx + 1));
  const i3 = Math.max(0, Math.min(n - 1, segIdx + 2));
  const p0 = pts[i0];
  const p1 = pts[i1];
  const p2 = pts[i2];
  const p3 = pts[i3];
  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, localU),
    y: catmullRom(p0.y, p1.y, p2.y, p3.y, localU),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, localU),
  };
}

function getVisibleMainSamples(): TrackSample[] {
  // On point-to-point tracks (Rally), indices > 349*16 are an unrendered return link and must never be sampled
  if (CIRCUIT_POINT_TO_POINT && CIRCUIT_SAMPLES.length > 349 * 16 + 1) {
    return CIRCUIT_SAMPLES.slice(0, 349 * 16 + 1);
  }
  return CIRCUIT_SAMPLES;
}

function nearestTrackSample(
  x: number,
  z: number,
  samples: TrackSample[],
  maxIdxInclusive?: number,
): { sample: TrackSample; distSq: number } {
  const limit =
    maxIdxInclusive !== undefined
      ? Math.min(samples.length, maxIdxInclusive + 1)
      : samples.length;
  let best = samples[0];
  let bestD2 = Infinity;
  for (let i = 0; i < limit; i++) {
    const sp = samples[i];
    const dx = x - sp.pos.x;
    const dz = z - sp.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = sp;
    }
  }
  return { sample: best, distSq: bestD2 };
}

function extractLandmarksActiveTrack(): {
  landmarks: TrackLandmark[];
  center: Vec3;
  diagXZ: number;
  medianY: number;
} {
  const vis = getVisibleMainSamples();
  const n = vis.length;
  const grid0 = getStartGridSlot(0);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;
  const ys: number[] = [];

  for (let i = 0; i < n; i++) {
    const p = vis[i].pos;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
    sumX += p.x;
    sumY += p.y;
    sumZ += p.z;
    if (i % 4 === 0) ys.push(p.y);
  }
  for (let i = 0; i < CIRCUIT_ALT_SAMPLES.length; i++) {
    const p = CIRCUIT_ALT_SAMPLES[i].pos;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }

  ys.sort((a, b) => a - b);
  const medianY = ys.length > 0 ? ys[Math.floor(ys.length * 0.5)] : sumY / Math.max(1, n);
  const center: Vec3 = {
    x: sumX / Math.max(1, n),
    y: medianY,
    z: sumZ / Math.max(1, n),
  };
  const diagXZ = Math.max(400, Math.hypot(maxX - minX, maxZ - minZ));

  const candidates: TrackLandmark[] = [];

  // 1. Automatically detect major curves / hairpins via windowed heading delta
  const win = Math.max(4, Math.min(28, Math.round(n * 0.032)));
  const stride = Math.max(2, Math.floor(n / 130));
  const curvePool: TrackLandmark[] = [];
  for (let i = 0; i < n; i += stride) {
    const iPrev = CIRCUIT_POINT_TO_POINT ? Math.max(0, i - win) : (i - win + n) % n;
    const iNext = CIRCUIT_POINT_TO_POINT ? Math.min(n - 1, i + win) : (i + win) % n;
    if (iNext === iPrev) continue;
    const d0 = vis[iPrev].dir;
    const d1 = vis[iNext].dir;
    const len0 = Math.max(0.001, Math.hypot(d0.x, d0.z));
    const len1 = Math.max(0.001, Math.hypot(d1.x, d1.z));
    const dot = clamp((d0.x * d1.x + d0.z * d1.z) / (len0 * len1), -1, 1);
    const turnRad = Math.acos(dot);
    if (turnRad < 0.58) continue;

    const sp = vis[i];
    if (distXZ(sp.pos, grid0.pos) < 75) continue;
    const elevRelief = clamp(Math.abs(sp.pos.y - medianY) / 40, 0, 0.35);
    curvePool.push({
      kind: 'curve',
      pos: { ...sp.pos },
      dirXZ: { x: sp.dir.x, z: sp.dir.z },
      score: turnRad * (1 + elevRelief),
      sampleIdx: sp.idx,
    });
  }
  curvePool.sort((a, b) => b.score - a.score);
  const pickedCurves: TrackLandmark[] = [];
  for (const c of curvePool) {
    if (pickedCurves.every((p) => distXZ(p.pos, c.pos) > 150)) {
      pickedCurves.push(c);
      candidates.push(c);
      if (pickedCurves.length >= 4) break;
    }
  }

  // 2. Automatically detect jumps & ramps (plus nearby boost pads)
  for (const ramp of CIRCUIT_RAMPS) {
    if (distXZ(ramp.pos, grid0.pos) < 55) continue;
    const nearMain = nearestTrackSample(ramp.pos.x, ramp.pos.z, vis);
    let boostCount = 0;
    for (const pad of CIRCUIT_BOOST_PADS) {
      if (distXZ(pad.pos, ramp.pos) < 95) boostCount++;
    }
    const rampScore =
      1.35 + Math.min(0.4, boostCount * 0.18) + clamp(ramp.pos.y / 14, 0, 0.35);
    candidates.push({
      kind: 'ramp',
      pos: { ...ramp.pos },
      dirXZ: { x: nearMain.sample.dir.x, z: nearMain.sample.dir.z },
      score: rampScore,
      sampleIdx: nearMain.sample.idx,
    });
  }

  // 3. Automatically detect scenic zones: fork/shortcut branch & prominent elevation / slope structures
  if (CIRCUIT_ALT_SAMPLES.length > 4) {
    const mid = CIRCUIT_ALT_SAMPLES[Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.5)];
    if (distXZ(mid.pos, grid0.pos) > 85) {
      candidates.push({
        kind: 'scenic',
        pos: { ...mid.pos },
        dirXZ: { x: mid.dir.x, z: mid.dir.z },
        score: 1.42,
        sampleIdx: mid.idx,
      });
    }
  }

  // Scenic elevation / bridge / canyon drop peaks
  let bestElevSample: TrackSample | null = null;
  let bestElevScore = 0;
  let bestSlopeSample: TrackSample | null = null;
  let bestSlopeScore = 0;
  for (let i = 0; i < n; i += Math.max(2, Math.floor(n / 100))) {
    const sp = vis[i];
    if (distXZ(sp.pos, grid0.pos) < 95) continue;
    const elevDelta = Math.abs(sp.pos.y - medianY);
    if (elevDelta > bestElevScore) {
      bestElevScore = elevDelta;
      bestElevSample = sp;
    }
    const slopeScore = Math.abs(sp.slopeY) * 100 + elevDelta * 0.25;
    if (slopeScore > bestSlopeScore) {
      bestSlopeScore = slopeScore;
      bestSlopeSample = sp;
    }
  }
  if (bestElevSample && bestElevScore > 5) {
    candidates.push({
      kind: 'scenic',
      pos: { ...bestElevSample.pos },
      dirXZ: { x: bestElevSample.dir.x, z: bestElevSample.dir.z },
      score: 1.28 + clamp(bestElevScore / 50, 0, 0.5),
      sampleIdx: bestElevSample.idx,
    });
  }
  if (
    bestSlopeSample &&
    bestSlopeScore > 6 &&
    (!bestElevSample || distXZ(bestSlopeSample.pos, bestElevSample.pos) > 120)
  ) {
    candidates.push({
      kind: 'scenic',
      pos: { ...bestSlopeSample.pos },
      dirXZ: { x: bestSlopeSample.dir.x, z: bestSlopeSample.dir.z },
      score: 1.24,
      sampleIdx: bestSlopeSample.idx,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return { landmarks: candidates, center, diagXZ, medianY };
}

function buildGridEndKeyframe(trackId: CircuitTrackId): IntroKeyframe {
  const grid0 = getStartGridSlot(0);
  const fwdX = Math.sin(grid0.yaw);
  const fwdZ = Math.cos(grid0.yaw);
  const rightX = fwdZ;
  const rightZ = -fwdX;

  const sideSign = trackId === 'rally' ? -1 : 1;
  return {
    u: 1.0,
    pos: {
      x: grid0.pos.x - fwdX * 26.5 + rightX * (4.2 * sideSign),
      y: grid0.pos.y + 6.4,
      z: grid0.pos.z - fwdZ * 26.5 + rightZ * (4.2 * sideSign),
    },
    lookAt: {
      x: grid0.pos.x + fwdX * 10.5,
      y: grid0.pos.y + 1.5,
      z: grid0.pos.z + fwdZ * 10.5,
    },
    fovWide: 0.82,
    fovPortrait: 0.98,
  };
}

function buildAutomaticTrackKeyframes(trackId: CircuitTrackId): {
  landmarks: TrackLandmark[];
  keyframes: IntroKeyframe[];
} {
  const { landmarks, center, diagXZ } = extractLandmarksActiveTrack();
  const grid0 = getStartGridSlot(0);
  const gridEnd = buildGridEndKeyframe(trackId);

  const fwdX = Math.sin(grid0.yaw);
  const fwdZ = Math.cos(grid0.yaw);
  const rightX = fwdZ;
  const rightZ = -fwdX;

  // Determine which lateral side the track body sits on relative to start straight
  const toCenterX = center.x - grid0.pos.x;
  const toCenterZ = center.z - grid0.pos.z;
  const sideToTrack = toCenterX * rightX + toCenterZ * rightZ >= 0 ? 1 : -1;

  // 1. Wide Panorama Anchor behind & diagonally outside the start straight so the ENTIRE map sits forward in frame
  const panBehind = clamp(diagXZ * 0.195, 265, 370);
  const panOutSide = -sideToTrack * clamp(diagXZ * 0.105, 155, 220);
  const panAlt = clamp(diagXZ * 0.135, 200, 275);

  const panPos: Vec3 = {
    x: grid0.pos.x - fwdX * panBehind + rightX * panOutSide,
    y: grid0.pos.y + panAlt,
    z: grid0.pos.z - fwdZ * panBehind + rightZ * panOutSide,
  };
  const panLookAt: Vec3 = {
    x: lerp(grid0.pos.x, center.x, 0.78),
    y: lerp(grid0.pos.y, center.y, 0.68) + 4,
    z: lerp(grid0.pos.z, center.z, 0.78),
  };

  // Flow direction vector from wide overview to starting grid (keeps motion smooth, calm, forward-flowing)
  const flowX = gridEnd.pos.x - panPos.x;
  const flowZ = gridEnd.pos.z - panPos.z;
  const flowLen = Math.max(1, Math.hypot(flowX, flowZ));
  const flowDirX = flowX / flowLen;
  const flowDirZ = flowZ / flowLen;

  const projectCorridor = (p: Vec3) => {
    const dx = p.x - panPos.x;
    const dz = p.z - panPos.z;
    const along = (dx * flowDirX + dz * flowDirZ) / flowLen;
    const perp = (dx * -flowDirZ + dz * flowDirX);
    return { along, perp };
  };

  // Clamp any point's lookAt target to stay smoothly in front of its camera position (prevents overhead 180° flips)
  const clampLookForward = (camPos: Vec3, target: Vec3, minLeadM: number): Vec3 => {
    const dx = target.x - camPos.x;
    const dz = target.z - camPos.z;
    const curLead = dx * flowDirX + dz * flowDirZ;
    if (curLead >= minLeadM) return target;
    const add = minLeadM - curLead;
    return {
      x: target.x + flowDirX * add,
      y: target.y,
      z: target.z + flowDirZ * add,
    };
  };

  // 2. Automatically select Landmark #1 (Main Curve or Scenic Zone positioned forward of driftPos)
  let midFeature: TrackLandmark | null = null;
  let bestMidScore = -Infinity;
  for (const lm of landmarks) {
    if (lm.kind !== 'curve' && lm.kind !== 'scenic') continue;
    const { along, perp } = projectCorridor(lm.pos);
    if (along < 0.42 || along > 1.65 || Math.abs(perp) > 460) continue;
    const corridorFit =
      1 - clamp(Math.abs(along - 0.85) * 0.45, 0, 0.4) - clamp(Math.abs(perp) / 560, 0, 0.45);
    const s = lm.score * corridorFit;
    if (s > bestMidScore) {
      bestMidScore = s;
      midFeature = lm;
    }
  }

  // 3. Automatically select Landmark #2 (Ramp / Jump or Turn-1 / Approach Scenic feature ahead of approachPos)
  let closeFeature: TrackLandmark | null = null;
  let bestCloseScore = -Infinity;
  for (const lm of landmarks) {
    if (midFeature && distXZ(lm.pos, midFeature.pos) < 95) continue;
    const { along, perp } = projectCorridor(lm.pos);
    if (along < 0.82 || along > 1.75 || Math.abs(perp) > 360) continue;
    const rampBias = lm.kind === 'ramp' ? 1.32 : 1.0;
    const s =
      lm.score *
      rampBias *
      (1 - clamp(Math.abs(along - 1.12) * 0.45, 0, 0.45) - clamp(Math.abs(perp) / 460, 0, 0.45));
    if (s > bestCloseScore) {
      bestCloseScore = s;
      closeFeature = lm;
    }
  }

  // Build Keyframe 1: Gentle panoramic drift keeping the full circuit cleanly in frame
  const driftPos: Vec3 = {
    x: lerp(panPos.x, gridEnd.pos.x, 0.24) + rightX * (-sideToTrack * 24),
    y: lerp(panPos.y, gridEnd.pos.y, 0.26) + 8,
    z: lerp(panPos.z, gridEnd.pos.z, 0.24),
  };
  const driftLookAt = clampLookForward(
    driftPos,
    midFeature
      ? {
          x: lerp(panLookAt.x, midFeature.pos.x, 0.22),
          y: lerp(panLookAt.y, midFeature.pos.y + 4, 0.22),
          z: lerp(panLookAt.z, midFeature.pos.z, 0.22),
        }
      : { ...panLookAt },
    140,
  );

  // Build Keyframe 2: Smooth mid-altitude sweep (monotone along corridor ~ 0.56, limited lateral pull)
  const baseMidPos: Vec3 = {
    x: lerp(panPos.x, gridEnd.pos.x, 0.56),
    y: lerp(panPos.y, gridEnd.pos.y, 0.62) + 12,
    z: lerp(panPos.z, gridEnd.pos.z, 0.56),
  };
  const midPos: Vec3 = (() => {
    if (!midFeature) return baseMidPos;
    const { perp } = projectCorridor(midFeature.pos);
    const latOffset = clamp(perp * 0.22, -70, 70);
    const orthoX = -flowDirZ;
    const orthoZ = flowDirX;
    return {
      x: baseMidPos.x + orthoX * latOffset,
      y: Math.max(baseMidPos.y, midFeature.pos.y + 84),
      z: baseMidPos.z + orthoZ * latOffset,
    };
  })();
  const midLookAt = clampLookForward(
    midPos,
    midFeature
      ? {
          x: lerp(grid0.pos.x, midFeature.pos.x, 0.45),
          y: lerp(grid0.pos.y + 3, midFeature.pos.y + 3, 0.45),
          z: lerp(grid0.pos.z, midFeature.pos.z, 0.45),
        }
      : {
          x: lerp(panLookAt.x, grid0.pos.x, 0.45),
          y: lerp(panLookAt.y, grid0.pos.y + 3, 0.45),
          z: lerp(panLookAt.z, grid0.pos.z, 0.45),
        },
    95,
  );

  // Build Keyframe 3: Calm approach overlooking Ramp / Signature Approach straight before grid
  const baseClosePos: Vec3 = {
    x: grid0.pos.x - fwdX * 86 + rightX * (-sideToTrack * 8),
    y: grid0.pos.y + 22,
    z: grid0.pos.z - fwdZ * 86 + rightZ * (-sideToTrack * 8),
  };
  const closePos: Vec3 = (() => {
    if (!closeFeature) return baseClosePos;
    const { perp } = projectCorridor(closeFeature.pos);
    const latOffset = clamp(perp * 0.12, -22, 22);
    const orthoX = -flowDirZ;
    const orthoZ = flowDirX;
    return {
      x: baseClosePos.x + orthoX * latOffset,
      y: Math.max(baseClosePos.y, closeFeature.pos.y + 20),
      z: baseClosePos.z + orthoZ * latOffset,
    };
  })();
  const closeLookAt = clampLookForward(
    closePos,
    closeFeature
      ? {
          x: lerp(grid0.pos.x + fwdX * 12, closeFeature.pos.x, 0.25),
          y: lerp(grid0.pos.y + 2.2, closeFeature.pos.y + 2.0, 0.25),
          z: lerp(grid0.pos.z + fwdZ * 12, closeFeature.pos.z, 0.25),
        }
      : {
          x: grid0.pos.x + fwdX * 12,
          y: grid0.pos.y + 2.2,
          z: grid0.pos.z + fwdZ * 12,
        },
    65,
  );

  const rawPos = [panPos, driftPos, midPos, closePos, gridEnd.pos];
  const rawLook = [panLookAt, driftLookAt, midLookAt, closeLookAt, gridEnd.lookAt];
  const rawFovWide = [1.05, 1.01, 0.94, 0.87, gridEnd.fovWide];
  const rawFovPort = [1.17, 1.13, 1.08, 1.02, gridEnd.fovPortrait];

  // Distance-weighted u parameterization (power 0.60 gently slows motion as camera nears the ground)
  const weights: number[] = [];
  let totalW = 0;
  for (let i = 0; i < rawPos.length - 1; i++) {
    const d = Math.hypot(
      rawPos[i + 1].x - rawPos[i].x,
      rawPos[i + 1].y - rawPos[i].y,
      rawPos[i + 1].z - rawPos[i].z,
    );
    const w = Math.pow(Math.max(12, d), 0.60);
    weights.push(w);
    totalW += w;
  }

  let acc = 0;
  const keyframes: IntroKeyframe[] = [];
  for (let i = 0; i < rawPos.length; i++) {
    const u = i === 0 ? 0 : i === rawPos.length - 1 ? 1 : acc / Math.max(1, totalW);
    if (i < weights.length) acc += weights[i];
    keyframes.push({
      u,
      pos: rawPos[i],
      lookAt: rawLook[i],
      fovWide: rawFovWide[i],
      fovPortrait: rawFovPort[i],
    });
  }

  return { landmarks, keyframes };
}

function getOrBuildTrackPlan(trackId: CircuitTrackId): CachedTrackPlan {
  const norm = normalizeCircuitTrackId(trackId);
  const existing = TRACK_PLAN_CACHE.get(norm);
  if (existing) return existing;
  const built = buildAutomaticTrackKeyframes(norm);
  TRACK_PLAN_CACHE.set(norm, built);
  return built;
}

export function detectTrackLandmarks(rawTrackId: CircuitTrackId | undefined | null): TrackLandmark[] {
  const trackId = normalizeCircuitTrackId(rawTrackId);
  const prevTrack = CIRCUIT_TRACK_ID;
  if (prevTrack !== trackId) {
    setCircuitTrack(trackId);
  }
  try {
    return getOrBuildTrackPlan(trackId).landmarks;
  } finally {
    if (prevTrack !== trackId) {
      setCircuitTrack(prevTrack);
    }
  }
}

function ensureCameraClearance(
  trackId: CircuitTrackId,
  pos: Vec3,
  uNorm: number,
): void {
  const maxMainIdx = CIRCUIT_POINT_TO_POINT ? 349 * 16 : undefined;
  const mainNear = nearestTrackSample(pos.x, pos.z, CIRCUIT_SAMPLES, maxMainIdx);

  let roadY = mainNear.sample.pos.y;
  let distXZVal = Math.sqrt(mainNear.distSq);
  let roadHalfW = mainNear.sample.halfWidth;
  const nearestMainIdx = mainNear.sample.idx;

  if (
    CIRCUIT_ALT_SAMPLES.length > 0 &&
    pos.x >= CIRCUIT_ALT_BOUNDS.minX &&
    pos.x <= CIRCUIT_ALT_BOUNDS.maxX &&
    pos.z >= CIRCUIT_ALT_BOUNDS.minZ &&
    pos.z <= CIRCUIT_ALT_BOUNDS.maxZ
  ) {
    const altNear = nearestTrackSample(pos.x, pos.z, CIRCUIT_ALT_SAMPLES);
    if (altNear.distSq < mainNear.distSq) {
      roadY = altNear.sample.pos.y;
      distXZVal = Math.sqrt(altNear.distSq);
      roadHalfW = altNear.sample.halfWidth;
    }
  }

  // Keep camera comfortably clear of road deck, barriers, tunnels & donut arches
  const gridBlend = clamp((uNorm - 0.88) / 0.12, 0, 1);
  let minClear =
    distXZVal < roadHalfW + 14 ? lerp(9.0, 4.4, gridBlend) : lerp(5.0, 4.0, gridBlend);

  if (trackId === 'candy') {
    const nodeF = nearestMainIdx / 16;
    const nearTunnel =
      (nodeF >= 11.8 && nodeF <= 14.0) ||
      (nodeF >= 29.2 && nodeF <= 31.4);
    const nearDonut =
      Math.abs(nodeF - 3.45) < 1.2 ||
      Math.abs(nodeF - 19.75) < 1.2 ||
      Math.abs(nodeF - 23.4) < 1.2 ||
      Math.abs(nodeF - 34.3) < 1.2;
    if ((nearTunnel || nearDonut) && distXZVal < roadHalfW + 22) {
      minClear = Math.max(minClear, 25.0);
    }
  } else if (trackId === 'rally') {
    const nodeF = nearestMainIdx / 16;
    const nearTunnel = nodeF >= 165.0 && nodeF <= 175.0;
    if (nearTunnel && distXZVal < 34) {
      minClear = Math.max(minClear, 28.0);
    }
  } else if (trackId === 'classic') {
    const frac = mainNear.sample.t;
    if (Math.abs(frac - 0.21) < 0.045 && distXZVal < roadHalfW + 16) {
      minClear = Math.max(minClear, 13.0);
    }
  }

  if (pos.y < roadY + minClear) {
    pos.y = roadY + minClear;
  }
}

export function evaluateMapIntroCinematic(
  rawTrackId: CircuitTrackId | undefined | null,
  elapsedSec: number,
  mapDurationSec: number,
  aspect: number,
): IntroCameraPose {
  const trackId = normalizeCircuitTrackId(rawTrackId);
  const prevTrack = CIRCUIT_TRACK_ID;
  if (prevTrack !== trackId) {
    setCircuitTrack(trackId);
  }

  try {
    const safeDur = Math.max(0.5, mapDurationSec);
    const uRaw = clamp(elapsedSec / safeDur, 0, 1);
    // Gentle ease-in/ease-out curve for calm, steady camera pacing
    const smoothU = uRaw * uRaw * (3 - 2 * uRaw);
    const u = 0.42 * uRaw + 0.58 * smoothU;

    const { keyframes: kfs } = getOrBuildTrackPlan(trackId);
    let segIdx = 0;
    for (let i = 0; i < kfs.length - 1; i++) {
      if (u >= kfs[i].u && u <= kfs[i + 1].u) {
        segIdx = i;
        break;
      }
      if (u > kfs[i + 1].u) segIdx = i + 1;
    }
    segIdx = Math.min(kfs.length - 2, Math.max(0, segIdx));

    const span = Math.max(0.0001, kfs[segIdx + 1].u - kfs[segIdx].u);
    const localRaw = clamp((u - kfs[segIdx].u) / span, 0, 1);

    const posPts = kfs.map((k) => k.pos);
    const lookPts = kfs.map((k) => k.lookAt);

    const pos = evalVecSpline(posPts, segIdx, localRaw);
    const lookAt = evalVecSpline(lookPts, segIdx, localRaw);
    ensureCameraClearance(trackId, pos, u);

    const isPortrait = aspect < 0.85;
    const f0 = isPortrait ? kfs[segIdx].fovPortrait : kfs[segIdx].fovWide;
    const f1 = isPortrait ? kfs[segIdx + 1].fovPortrait : kfs[segIdx + 1].fovWide;
    const fov = lerp(f0, f1, localRaw * localRaw * (3 - 2 * localRaw));

    const focusPos: Vec3 = {
      x: lerp(pos.x, lookAt.x, 0.65),
      y: lerp(pos.y, lookAt.y, 0.75),
      z: lerp(pos.z, lookAt.z, 0.65),
    };

    return { pos, lookAt, fov, focusPos };
  } finally {
    if (prevTrack !== trackId) {
      setCircuitTrack(prevTrack);
    }
  }
}
