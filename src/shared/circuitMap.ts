import type { CarPowerupKind, Vec3 } from './types.ts';

export interface TrackControlNode {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
}

export interface TrackSample {
  idx: number;
  s: number; // cumulative arc distance in meters
  t: number; // normalized [0, 1) around main lap (mapped monotonically on branch)
  pos: Vec3;
  dir: Vec3; // unit forward tangent along track
  right: Vec3; // unit right normal in XZ plane
  halfWidth: number;
  slopeY: number; // vertical derivative dy/ds
}

export interface TrackBoostPad {
  id: string;
  pos: Vec3;
  yaw: number;
  slopeY: number;
  radius: number;
}

export interface TrackRampDef {
  id: string;
  pos: Vec3;
  yaw: number;
  slopeY: number;
  width: number;
  length: number;
  launchVelY: number;
  boostSpeed: number;
}

export interface TrackObstacleProp {
  id: string;
  kind: 'bumper_pillar' | 'crate_pile' | 'cone_cluster';
  pos: Vec3;
  radius: number;
  moveAxis?: 'x' | 'z';
  moveRange?: number;
  moveSpeed?: number;
  phase?: number;
  color: string;
}

export interface CircuitItemBoxDef {
  id: string;
  defaultKind: CarPowerupKind;
  pos: Vec3;
}

export interface CircuitMudZone {
  id: string;
  onAlt: boolean;
  startIdx: number;
  endIdx: number;
  minLatRatio: number; // -1..1 normalized across halfWidth
  maxLatRatio: number;
}

// ============================================================================
// ALPINE GRAND PRIX - nuovo tracciato (36 nodi, ~4.4 km a giro)
// Rettilineo di partenza lungo, sweeper veloce, salita al viadotto, chicane in
// quota, discesa verso la costa, tornante a U sud, foresta, tornante ovest e
// parabolica finale. Scorciatoia "Gola Fangosa" tra il nodo 11 e il nodo 18.
// ============================================================================
const MAIN_LOOP_CONTROLS: TrackControlNode[] = [
  { x: 0, y: 0.0, z: 230, halfWidth: 12.4 },       // 0: rettilineo principale (ingresso)
  { x: 0, y: 0.0, z: 0, halfWidth: 12.4 },         // 1: START / FINISH
  { x: 0, y: 0.2, z: -275, halfWidth: 12.0 },      // 2: fine rettilineo, frenata
  { x: 70, y: 1.8, z: -420, halfWidth: 11.4 },     // 3: curva 1 destra veloce
  { x: 200, y: 5.0, z: -505, halfWidth: 11.0 },    // 4: salita al viadotto
  { x: 330, y: 9.6, z: -535, halfWidth: 11.0 },    // 5: cresta del viadotto
  { x: 505, y: 11.2, z: -492, halfWidth: 11.0 },   // 6: curva a destra in quota
  { x: 535, y: 10.2, z: -385, halfWidth: 10.8 },   // 7: chicane sinistra
  { x: 498, y: 8.6, z: -300, halfWidth: 10.8 },    // 8: chicane destra
  { x: 585, y: 5.0, z: -215, halfWidth: 11.0 },    // 9: discesa
  { x: 705, y: 2.2, z: -235, halfWidth: 11.4 },    // 10: curva veloce verso la costa
  { x: 820, y: 1.2, z: -150, halfWidth: 11.8 },    // 11: BIVIO (costa vs gola fangosa)
  { x: 905, y: 3.0, z: -20, halfWidth: 11.2 },     // 12: S costiera
  { x: 880, y: 5.2, z: 125, halfWidth: 11.0 },     // 13: S costiera 2
  { x: 945, y: 7.2, z: 255, halfWidth: 11.0 },     // 14: rettilineo delle scogliere
  { x: 885, y: 6.4, z: 400, halfWidth: 11.0 },     // 15: curva stadio
  { x: 765, y: 4.2, z: 505, halfWidth: 11.0 },     // 16: sweeper in discesa
  { x: 610, y: 2.2, z: 560, halfWidth: 11.0 },     // 17: pre-immissione
  { x: 470, y: 1.2, z: 505, halfWidth: 11.8 },     // 18: IMMISSIONE
  { x: 335, y: 2.0, z: 610, halfWidth: 11.0 },     // 19: ingresso tornante sud
  { x: 190, y: 3.4, z: 700, halfWidth: 10.6 },     // 20: tornante a U (corda)
  { x: 70, y: 5.2, z: 685, halfWidth: 10.6 },      // 21: tornante a U (apice)
  { x: 5, y: 6.8, z: 600, halfWidth: 10.8 },       // 22: uscita tornante, salita
  { x: -120, y: 7.0, z: 590, halfWidth: 11.0 },    // 23: cresta panoramica
  { x: -255, y: 5.4, z: 545, halfWidth: 11.0 },    // 24: foresta ovest
  { x: -385, y: 3.4, z: 450, halfWidth: 11.0 },    // 25: sweeper in discesa
  { x: -505, y: 2.0, z: 320, halfWidth: 11.0 },    // 26: tornante alpino (ingresso)
  { x: -525, y: 1.3, z: 185, halfWidth: 10.6 },    // 27: tornante alpino (corda)
  { x: -440, y: 0.9, z: 90, halfWidth: 10.4 },     // 28: tornante alpino (apice)
  { x: -330, y: 0.8, z: 140, halfWidth: 10.6 },    // 29: S della valle
  { x: -270, y: 0.7, z: 255, halfWidth: 11.0 },    // 30: chicane valle
  { x: -160, y: 0.5, z: 350, halfWidth: 11.2 },    // 31: parabolica finale
  { x: -45, y: 0.2, z: 335, halfWidth: 11.8 },     // 32: lancio verso il traguardo
];
const FORK_SPLIT_NODE = 11;
const FORK_MERGE_NODE = 18;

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

function buildClosedSamples(controls: TrackControlNode[], subPerSeg = 16): {
  samples: TrackSample[];
  totalLength: number;
} {
  const n = controls.length;
  const raw: { pos: Vec3; halfWidth: number }[] = [];
  for (let i = 0; i < n; i++) {
    const c0 = controls[(i - 1 + n) % n];
    const c1 = controls[i];
    const c2 = controls[(i + 1) % n];
    const c3 = controls[(i + 2) % n];
    for (let j = 0; j < subPerSeg; j++) {
      const u = j / subPerSeg;
      raw.push({
        pos: {
          x: catmullRom(c0.x, c1.x, c2.x, c3.x, u),
          y: catmullRom(c0.y, c1.y, c2.y, c3.y, u),
          z: catmullRom(c0.z, c1.z, c2.z, c3.z, u),
        },
        halfWidth: c1.halfWidth + (c2.halfWidth - c1.halfWidth) * u,
      });
    }
  }

  let totalLength = 0;
  const cumS: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].pos;
    const b = raw[i].pos;
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(totalLength);
  }
  const closeDist = Math.hypot(
    raw[0].pos.x - raw[raw.length - 1].pos.x,
    raw[0].pos.z - raw[raw.length - 1].pos.z,
  );
  totalLength += closeDist;

  const samples: TrackSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[(i - 1 + raw.length) % raw.length].pos;
    const next = raw[(i + 1) % raw.length].pos;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const xzLen = Math.max(0.001, Math.hypot(dx, dz));
    const dirX = dx / xzLen;
    const dirZ = dz / xzLen;
    const rightX = -dirZ;
    const rightZ = dirX;
    samples.push({
      idx: i,
      s: cumS[i],
      t: cumS[i] / totalLength,
      pos: raw[i].pos,
      dir: { x: dirX, y: dy / xzLen, z: dirZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: raw[i].halfWidth,
      slopeY: dy / xzLen,
    });
  }

  return { samples, totalLength };
}

const SUB_PER_SEG = 16;
const builtMain = buildClosedSamples(MAIN_LOOP_CONTROLS, SUB_PER_SEG);
export const CIRCUIT_SAMPLES: TrackSample[] = builtMain.samples;
export const CIRCUIT_TOTAL_LENGTH: number = builtMain.totalLength;

// Control point 1 is at idx = SUB_PER_SEG -> z = 0 (Start / Finish line)
export const CIRCUIT_FINISH_SAMPLE_IDX = SUB_PER_SEG;
export const CIRCUIT_FINISH_T = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX].t;

// ============================================================================
// ALTERNATE BRANCHING ROAD: CANYON & MUD ROUTE
// Splits at Node 9 (idx = 9 * SUB_PER_SEG) and merges back at Node 16 (idx = 16 * SUB_PER_SEG)
// ============================================================================
export const CIRCUIT_ALT_SPLIT_MAIN_IDX = FORK_SPLIT_NODE * SUB_PER_SEG;
export const CIRCUIT_ALT_MERGE_MAIN_IDX = FORK_MERGE_NODE * SUB_PER_SEG;

const ALT_BRANCH_NODES: TrackControlNode[] = [
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX - 6].pos, halfWidth: 11.4 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX].pos, halfWidth: 11.2 },
  { x: 812, y: 1.4, z: -86, halfWidth: 10.8 },     // Ingresso gola (stacco dolce dal bivio)
  { x: 745, y: 1.2, z: -8, halfWidth: 10.4 },      // Discesa nella gola
  { x: 655, y: 0.9, z: 72, halfWidth: 10.0 },      // Gola fangosa 1
  { x: 606, y: 0.9, z: 185, halfWidth: 10.0 },     // Tornantino della gola
  { x: 545, y: 1.3, z: 300, halfWidth: 10.0 },     // Gola fangosa 2
  { x: 535, y: 2.4, z: 415, halfWidth: 10.4 },     // Salto d'uscita
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX].pos, halfWidth: 11.2 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX + 6].pos, halfWidth: 11.4 },
];

function buildOpenBranchSamples(
  controls: TrackControlNode[],
  startMainT: number,
  endMainT: number,
  subPerSeg = 18,
): { samples: TrackSample[]; totalLength: number } {
  const raw: { pos: Vec3; halfWidth: number }[] = [];
  // Segment i from controls[i] to controls[i+1], skipping phantom lead-in/out segments (0->1 and last-1->last)
  for (let i = 1; i < controls.length - 2; i++) {
    const c0 = controls[i - 1];
    const c1 = controls[i];
    const c2 = controls[i + 1];
    const c3 = controls[i + 2];
    const count = i === controls.length - 3 ? subPerSeg + 1 : subPerSeg;
    for (let j = 0; j < count; j++) {
      const u = j / subPerSeg;
      raw.push({
        pos: {
          x: catmullRom(c0.x, c1.x, c2.x, c3.x, u),
          y: catmullRom(c0.y, c1.y, c2.y, c3.y, u),
          z: catmullRom(c0.z, c1.z, c2.z, c3.z, u),
        },
        halfWidth: c1.halfWidth + (c2.halfWidth - c1.halfWidth) * u,
      });
    }
  }

  let totalLength = 0;
  const cumS: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].pos;
    const b = raw[i].pos;
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(totalLength);
  }
  const safeLen = Math.max(1, totalLength);
  const deltaT = ((endMainT - startMainT) % 1 + 1) % 1;

  const samples: TrackSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[Math.max(0, i - 1)].pos;
    const next = raw[Math.min(raw.length - 1, i + 1)].pos;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const xzLen = Math.max(0.001, Math.hypot(dx, dz));
    const dirX = dx / xzLen;
    const dirZ = dz / xzLen;
    const rightX = -dirZ;
    const rightZ = dirX;
    const frac = cumS[i] / safeLen;
    samples.push({
      idx: i,
      s: cumS[i],
      t: (startMainT + deltaT * frac) % 1,
      pos: raw[i].pos,
      dir: { x: dirX, y: dy / xzLen, z: dirZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: raw[i].halfWidth,
      slopeY: dy / xzLen,
    });
  }
  return { samples, totalLength };
}

const builtAlt = buildOpenBranchSamples(
  ALT_BRANCH_NODES,
  CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX].t,
  CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX].t,
  16,
);

export const CIRCUIT_ALT_SAMPLES: TrackSample[] = builtAlt.samples;
export const CIRCUIT_ALT_LENGTH: number = builtAlt.totalLength;
export const CIRCUIT_SHORTCUT_SAMPLES: TrackSample[] = CIRCUIT_ALT_SAMPLES;

// Determine which side (+1 or -1 along main.right) the alternate road exits/enters on
function computeJunctionSide(mainIdx: number, altIdx: number): 1 | -1 {
  const ms = CIRCUIT_SAMPLES[mainIdx];
  const as = CIRCUIT_ALT_SAMPLES[altIdx];
  const dot = (as.pos.x - ms.pos.x) * ms.right.x + (as.pos.z - ms.pos.z) * ms.right.z;
  return dot >= 0 ? 1 : -1;
}

export const CIRCUIT_FORK_SPLIT_SIDE: 1 | -1 = computeJunctionSide(
  CIRCUIT_ALT_SPLIT_MAIN_IDX + 5,
  Math.min(CIRCUIT_ALT_SAMPLES.length - 1, 7),
);
export const CIRCUIT_FORK_MERGE_SIDE: 1 | -1 = computeJunctionSide(
  CIRCUIT_ALT_MERGE_MAIN_IDX - 5,
  Math.max(0, CIRCUIT_ALT_SAMPLES.length - 8),
);

// Muddy road zones ("strada fangosa") on both the alternate canyon road and lakeside bend on main road
export const CIRCUIT_MUD_ZONES: CircuitMudZone[] = [
  {
    id: 'mud_alt_canyon',
    onAlt: true,
    startIdx: Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.22),
    endIdx: Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.72),
    minLatRatio: -0.92,
    maxLatRatio: 0.92,
  },
  {
    id: 'mud_main_west_valley',
    onAlt: false,
    startIdx: Math.floor(CIRCUIT_SAMPLES.length * 0.875),
    endIdx: Math.floor(CIRCUIT_SAMPLES.length * 0.915),
    minLatRatio: -0.78,
    maxLatRatio: 0.42,
  },
];

// Precomputed minimap bounds and polyline points (including both main & alternate roads)
let minX = Infinity;
let maxX = -Infinity;
let minZ = Infinity;
let maxZ = -Infinity;
for (const sp of [...CIRCUIT_SAMPLES, ...CIRCUIT_ALT_SAMPLES]) {
  if (sp.pos.x < minX) minX = sp.pos.x;
  if (sp.pos.x > maxX) maxX = sp.pos.x;
  if (sp.pos.z < minZ) minZ = sp.pos.z;
  if (sp.pos.z > maxZ) maxZ = sp.pos.z;
}
export const CIRCUIT_BOUNDS = {
  minX: minX - 42,
  maxX: maxX + 42,
  minZ: minZ - 42,
  maxZ: maxZ + 42,
};

let altMinX = Infinity;
let altMaxX = -Infinity;
let altMinZ = Infinity;
let altMaxZ = -Infinity;
for (const sp of CIRCUIT_ALT_SAMPLES) {
  if (sp.pos.x < altMinX) altMinX = sp.pos.x;
  if (sp.pos.x > altMaxX) altMaxX = sp.pos.x;
  if (sp.pos.z < altMinZ) altMinZ = sp.pos.z;
  if (sp.pos.z > altMaxZ) altMaxZ = sp.pos.z;
}
export const CIRCUIT_ALT_BOUNDS = {
  minX: altMinX - 48,
  maxX: altMaxX + 48,
  minZ: altMinZ - 48,
  maxZ: altMaxZ + 48,
};

export const CIRCUIT_MINIMAP_POINTS: { x: number; z: number }[] = CIRCUIT_SAMPLES.filter(
  (_, idx) => idx % 3 === 0,
).map((sp) => ({ x: sp.pos.x, z: sp.pos.z }));

export const CIRCUIT_ALT_MINIMAP_POINTS: { x: number; z: number }[] = CIRCUIT_ALT_SAMPLES.filter(
  (_, idx) => idx % 2 === 0 || idx === CIRCUIT_ALT_SAMPLES.length - 1,
).map((sp) => ({ x: sp.pos.x, z: sp.pos.z }));

export function getMainSampleAtT(tNorm: number): TrackSample {
  const wrapped = ((tNorm % 1) + 1) % 1;
  const idx = Math.floor(wrapped * CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length;
  return CIRCUIT_SAMPLES[idx];
}

export function getAltSampleAtFrac(frac: number): TrackSample {
  const clamped = Math.max(0, Math.min(0.9999, frac));
  const idx = Math.floor(clamped * CIRCUIT_ALT_SAMPLES.length);
  return CIRCUIT_ALT_SAMPLES[idx];
}

export interface TrackProjection {
  onShortcut: boolean;
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
  lapProgressT: number;
}

function closestOnSegment(
  px: number,
  pz: number,
  a: TrackSample,
  b: TrackSample,
): { u: number; distSq: number } {
  const vx = b.pos.x - a.pos.x;
  const vz = b.pos.z - a.pos.z;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return { u: 0, distSq: (px - a.pos.x) ** 2 + (pz - a.pos.z) ** 2 };
  const u = Math.max(0, Math.min(1, ((px - a.pos.x) * vx + (pz - a.pos.z) * vz) / lenSq));
  const qx = a.pos.x + vx * u;
  const qz = a.pos.z + vz * u;
  return { u, distSq: (px - qx) ** 2 + (pz - qz) ** 2 };
}

function projectToSpline(
  x: number,
  z: number,
  samples: TrackSample[],
  closed: boolean,
  hintIdx?: number,
): {
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
  distSq: number;
  interpT: number;
} {
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIdx !== undefined && Number.isFinite(hintIdx)) {
    const center = closed
      ? ((Math.round(hintIdx) % n) + n) % n
      : Math.max(0, Math.min(n - 1, Math.round(hintIdx)));
    for (let off = -18; off <= 24; off++) {
      const i = closed ? (center + off + n) % n : center + off;
      if (i < 0 || i >= n) continue;
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  if (bestDistSq > 260) {
    bestIdx = 0;
    bestDistSq = Infinity;
    for (let i = 0; i < n; i++) {
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  const prevIdx = closed ? (bestIdx - 1 + n) % n : Math.max(0, bestIdx - 1);
  const nextIdx = closed ? (bestIdx + 1) % n : Math.min(n - 1, bestIdx + 1);
  const candA =
    prevIdx !== bestIdx
      ? closestOnSegment(x, z, samples[prevIdx], samples[bestIdx])
      : { u: 0, distSq: Infinity };
  const candB =
    nextIdx !== bestIdx
      ? closestOnSegment(x, z, samples[bestIdx], samples[nextIdx])
      : { u: 0, distSq: Infinity };

  const useA = candA.distSq <= candB.distSq;
  const sA = useA ? samples[prevIdx] : samples[bestIdx];
  const sB = useA ? samples[bestIdx] : samples[nextIdx];
  const u = useA ? candA.u : candB.u;
  const minDistSq = Math.min(candA.distSq, candB.distSq);

  const px = sA.pos.x + (sB.pos.x - sA.pos.x) * u;
  const py = sA.pos.y + (sB.pos.y - sA.pos.y) * u;
  const pz = sA.pos.z + (sB.pos.z - sA.pos.z) * u;

  const dx = sA.dir.x + (sB.dir.x - sA.dir.x) * u;
  const dy = sA.dir.y + (sB.dir.y - sA.dir.y) * u;
  const dz = sA.dir.z + (sB.dir.z - sA.dir.z) * u;
  const xzLen = Math.max(0.001, Math.hypot(dx, dz));
  const dirX = dx / xzLen;
  const dirZ = dz / xzLen;
  const rightX = -dirZ;
  const rightZ = dirX;
  const halfWidth = sA.halfWidth + (sB.halfWidth - sA.halfWidth) * u;

  const segDeltaT = ((sB.t - sA.t) % 1 + 1) % 1;
  const interpT = ((sA.t + segDeltaT * u) % 1 + 1) % 1;

  const sample: TrackSample = {
    idx: bestIdx,
    s: sA.s + Math.max(0, sB.s - sA.s) * u,
    t: interpT,
    pos: { x: px, y: py, z: pz },
    dir: { x: dirX, y: dy / xzLen, z: dirZ },
    right: { x: rightX, y: 0, z: rightZ },
    halfWidth,
    slopeY: dy / xzLen,
  };

  const lat = (x - px) * rightX + (z - pz) * rightZ;

  return {
    sample,
    signedLateral: lat,
    absLateral: Math.abs(lat),
    halfWidth,
    groundY: py,
    distSq: minDistSq,
    interpT,
  };
}

export function projectToCircuit(
  x: number,
  z: number,
  prevWasShortcut = false,
  hintIdx?: number,
): TrackProjection {
  const mainProj = projectToSpline(
    x,
    z,
    CIRCUIT_SAMPLES,
    true,
    prevWasShortcut ? undefined : hintIdx,
  );

  // Check alternate Canyon/Mud route only when reasonably near its bounding box
  let useAlt = false;
  let altProj: ReturnType<typeof projectToSpline> | null = null;
  if (
    x >= CIRCUIT_ALT_BOUNDS.minX &&
    x <= CIRCUIT_ALT_BOUNDS.maxX &&
    z >= CIRCUIT_ALT_BOUNDS.minZ &&
    z <= CIRCUIT_ALT_BOUNDS.maxZ
  ) {
    altProj = projectToSpline(
      x,
      z,
      CIRCUIT_ALT_SAMPLES,
      false,
      prevWasShortcut ? hintIdx : undefined,
    );
    // Away from exact junction ends, pick whichever spline is closer.
    // Near the Y-junction apron (<4.5m difference), apply mild hysteresis so steering cleanly locks onto chosen branch.
    const nearJunction = altProj.sample.idx <= 5 || altProj.sample.idx >= CIRCUIT_ALT_SAMPLES.length - 6;
    if (nearJunction) {
      if (prevWasShortcut) {
        useAlt = altProj.distSq <= mainProj.distSq * 1.15 && altProj.sample.idx > 1 && altProj.sample.idx < CIRCUIT_ALT_SAMPLES.length - 2;
      } else {
        useAlt = altProj.distSq < mainProj.distSq * 0.78;
      }
    } else {
      useAlt = altProj.distSq < mainProj.distSq * (prevWasShortcut ? 1.1 : 0.96);
    }
  }

  const chosen = useAlt && altProj ? altProj : mainProj;
  return {
    onShortcut: useAlt,
    sample: chosen.sample,
    signedLateral: chosen.signedLateral,
    absLateral: chosen.absLateral,
    halfWidth: chosen.halfWidth,
    groundY: chosen.groundY,
    lapProgressT: ((chosen.interpT - CIRCUIT_FINISH_T) % 1 + 1) % 1,
  };
}

export function isForkJunctionOpen(
  onShortcut: boolean,
  sampleIdx: number,
  sideSign: number,
): boolean {
  if (onShortcut) {
    return sampleIdx <= 8 || sampleIdx >= CIRCUIT_ALT_SAMPLES.length - 9;
  }
  const nearSplit =
    sampleIdx >= CIRCUIT_ALT_SPLIT_MAIN_IDX - 2 &&
    sampleIdx <= CIRCUIT_ALT_SPLIT_MAIN_IDX + 11 &&
    sideSign === CIRCUIT_FORK_SPLIT_SIDE;
  const nearMerge =
    sampleIdx >= CIRCUIT_ALT_MERGE_MAIN_IDX - 11 &&
    sampleIdx <= CIRCUIT_ALT_MERGE_MAIN_IDX + 2 &&
    sideSign === CIRCUIT_FORK_MERGE_SIDE;
  return nearSplit || nearMerge;
}

export interface CircuitSurfaceInfo {
  proj: TrackProjection;
  gripMult: number;
  dragMult: number;
  onCurb: boolean;
  onVerge: boolean;
  onMud: boolean;
}

export function sampleCircuitSurface(
  x: number,
  z: number,
  prevWasShortcut = false,
  hintIdx?: number,
): CircuitSurfaceInfo {
  const proj = projectToCircuit(x, z, prevWasShortcut, hintIdx);
  const absLat = proj.absLateral;
  const asphaltEdge = Math.max(3.0, proj.halfWidth - 2.35);
  const curbEdge = Math.max(3.5, proj.halfWidth - 1.55);
  const onVerge = absLat > curbEdge;
  const onCurb = !onVerge && absLat > asphaltEdge;

  let onMud = false;
  const latRatio = proj.signedLateral / Math.max(1, proj.halfWidth);
  for (const mz of CIRCUIT_MUD_ZONES) {
    if (
      mz.onAlt === proj.onShortcut &&
      proj.sample.idx >= mz.startIdx &&
      proj.sample.idx <= mz.endIdx &&
      latRatio >= mz.minLatRatio &&
      latRatio <= mz.maxLatRatio
    ) {
      onMud = true;
      break;
    }
  }

  let gripMult = onVerge ? 0.68 : onCurb ? 0.85 : 1.0;
  let dragMult = onVerge ? 1.32 : onCurb ? 1.07 : 1.0;
  if (onMud) {
    gripMult = Math.min(gripMult, 0.62);
    dragMult = Math.max(dragMult, 1.38);
  }

  return { proj, gripMult, dragMult, onCurb, onVerge, onMud };
}

// ============================================================================
// BOOST PADS, LAUNCH RAMPS & 3D POWERUP PICKUPS
// ============================================================================
function sampleAtMainFrac(
  frac: number,
  latOffset = 0,
): { pos: Vec3; yaw: number; slopeY: number } {
  const s = getMainSampleAtT(frac);
  return {
    pos: {
      x: s.pos.x + s.right.x * latOffset,
      y: s.pos.y,
      z: s.pos.z + s.right.z * latOffset,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
    slopeY: s.slopeY,
  };
}

function sampleAtAltFrac(
  frac: number,
  latOffset = 0,
): { pos: Vec3; yaw: number; slopeY: number } {
  const s = getAltSampleAtFrac(frac);
  return {
    pos: {
      x: s.pos.x + s.right.x * latOffset,
      y: s.pos.y,
      z: s.pos.z + s.right.z * latOffset,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
    slopeY: s.slopeY,
  };
}

export const CIRCUIT_BOOST_PADS: TrackBoostPad[] = [
  { id: 'boost_1', ...sampleAtMainFrac(0.07, 0), radius: 3.6 },
  { id: 'boost_2', ...sampleAtMainFrac(0.15, -2.5), radius: 3.6 },
  { id: 'boost_3', ...sampleAtMainFrac(0.25, 2.2), radius: 3.6 },
  { id: 'boost_4', ...sampleAtMainFrac(0.395, 2.4), radius: 3.6 },
  { id: 'boost_5', ...sampleAtMainFrac(0.495, 0), radius: 3.6 },
  { id: 'boost_6', ...sampleAtMainFrac(0.595, -2.4), radius: 3.6 },
  { id: 'boost_7', ...sampleAtMainFrac(0.73, 2.0), radius: 3.6 },
  { id: 'boost_8', ...sampleAtMainFrac(0.8, -2.0), radius: 3.6 },
  { id: 'boost_9', ...sampleAtMainFrac(0.895, 0), radius: 3.6 },
  { id: 'boost_alt_1', ...sampleAtAltFrac(0.18, 0), radius: 3.6 },
  { id: 'boost_alt_2', ...sampleAtAltFrac(0.50, 0), radius: 3.6 },
  { id: 'boost_alt_3', ...sampleAtAltFrac(0.80, 0), radius: 3.6 },
];

export const CIRCUIT_RAMPS: TrackRampDef[] = [
  {
    id: 'ramp_start_straight',
    ...sampleAtMainFrac(0.05, 0),
    width: 8.2,
    length: 6.8,
    launchVelY: 9.4,
    boostSpeed: 26.5,
  },
  {
    id: 'ramp_viaduct',
    ...sampleAtMainFrac(0.125, 0),
    width: 8.0,
    length: 6.6,
    launchVelY: 9.2,
    boostSpeed: 26.0,
  },
  {
    id: 'ramp_north_ridge',
    ...sampleAtMainFrac(0.2, 0),
    width: 7.8,
    length: 6.5,
    launchVelY: 9.0,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_east_straight',
    ...sampleAtMainFrac(0.375, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.2,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_stadium_crest',
    ...sampleAtMainFrac(0.47, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.0,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_alt_canyon_1',
    ...sampleAtAltFrac(0.32, 0),
    width: 7.6,
    length: 6.4,
    launchVelY: 9.2,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_alt_canyon_2',
    ...sampleAtAltFrac(0.84, 0),
    width: 7.6,
    length: 6.4,
    launchVelY: 9.8,
    boostSpeed: 27.0,
  },
  {
    id: 'ramp_lakeside',
    ...sampleAtMainFrac(0.58, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.2,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_alpine',
    ...sampleAtMainFrac(0.77, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.0,
    boostSpeed: 25.0,
  },
  {
    id: 'ramp_west_valley',
    ...sampleAtMainFrac(0.925, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.0,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_final',
    ...sampleAtMainFrac(0.69, 0),
    width: 8.0,
    length: 6.6,
    launchVelY: 9.4,
    boostSpeed: 26.0,
  },
];

export interface RampSurfaceSample {
  onRamp: boolean;
  floorY: number;
  slopePitch: number;
  u: number;
  ramp: TrackRampDef | null;
}

export function sampleRampFloorAt(
  x: number,
  z: number,
  curY: number,
  velY = 0,
): RampSurfaceSample {
  let bestFloorY = -Infinity;
  let bestPitch = 0;
  let bestU = 0;
  let bestRamp: TrackRampDef | null = null;
  for (const ramp of CIRCUIT_RAMPS) {
    const rFwdX = Math.sin(ramp.yaw);
    const rFwdZ = Math.cos(ramp.yaw);
    const rRightX = -rFwdZ;
    const rRightZ = rFwdX;
    const dx = x - ramp.pos.x;
    const dz = z - ramp.pos.z;
    const localFwd = dx * rFwdX + dz * rFwdZ;
    const localRight = dx * rRightX + dz * rRightZ;
    const hl = ramp.length * 0.5;
    if (
      Math.abs(localRight) <= ramp.width * 0.54 &&
      localFwd >= -hl - 0.35 &&
      localFwd <= hl + 0.15
    ) {
      const u = Math.max(0, Math.min(1, (localFwd + hl) / ramp.length));
      const baseGroundY = ramp.pos.y + localFwd * ramp.slopeY;
      const surfaceY = baseGroundY + 0.015 + u * 1.48;
      if (curY <= surfaceY + 0.78 && velY <= 4.5 && surfaceY > bestFloorY) {
        bestFloorY = surfaceY;
        bestPitch = -(Math.atan2(1.48, ramp.length) + Math.atan(ramp.slopeY));
        bestU = u;
        bestRamp = ramp;
      }
    }
  }
  if (!bestRamp) {
    return { onRamp: false, floorY: -Infinity, slopePitch: 0, u: 0, ramp: null };
  }
  return {
    onRamp: true,
    floorY: bestFloorY,
    slopePitch: bestPitch,
    u: bestU,
    ramp: bestRamp,
  };
}

export const CIRCUIT_OBSTACLES: TrackObstacleProp[] = [];

export function getObstaclePropPos(obs: TrackObstacleProp, _elapsed: number): Vec3 {
  return obs.pos;
}

// Rows of visible 3D powerup pickups along both the main Alpine Grand Prix road and the alternate Canyon/Mud route
export const CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = [
  { id: 'box_r1_l', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.09, -4.5).pos },
  { id: 'box_r1_c', defaultKind: 'turbo', pos: sampleAtMainFrac(0.09, 0).pos },
  { id: 'box_r1_r', defaultKind: 'bomb', pos: sampleAtMainFrac(0.09, 4.5).pos },

  { id: 'box_r2_l', defaultKind: 'shield', pos: sampleAtMainFrac(0.225, -4.2).pos },
  { id: 'box_r2_c', defaultKind: 'lightning', pos: sampleAtMainFrac(0.225, 0).pos },
  { id: 'box_r2_r', defaultKind: 'wrench', pos: sampleAtMainFrac(0.225, 4.2).pos },

  { id: 'box_r3_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.265, -4.2).pos },
  { id: 'box_r3_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.265, 0).pos },
  { id: 'box_r3_r', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.265, 4.2).pos },

  // Main East Coastal Highway pickups
  { id: 'box_r4_l', defaultKind: 'bomb', pos: sampleAtMainFrac(0.41, -4.2).pos },
  { id: 'box_r4_c', defaultKind: 'turbo', pos: sampleAtMainFrac(0.41, 0).pos },
  { id: 'box_r4_r', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.41, 4.2).pos },

  { id: 'box_r5_l', defaultKind: 'wrench', pos: sampleAtMainFrac(0.44, -4.2).pos },
  { id: 'box_r5_c', defaultKind: 'lightning', pos: sampleAtMainFrac(0.44, 0).pos },
  { id: 'box_r5_r', defaultKind: 'shield', pos: sampleAtMainFrac(0.44, 4.2).pos },

  { id: 'box_r5b_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.52, -4.1).pos },
  { id: 'box_r5b_r', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.52, 4.1).pos },

  // Alternate Canyon & Mud Route high-value pickups
  { id: 'box_alt_1_l', defaultKind: 'turbo', pos: sampleAtAltFrac(0.22, -3.5).pos },
  { id: 'box_alt_1_r', defaultKind: 'homing_missile', pos: sampleAtAltFrac(0.22, 3.5).pos },
  { id: 'box_alt_2_c', defaultKind: 'shield', pos: sampleAtAltFrac(0.48, 0).pos },
  { id: 'box_alt_3_l', defaultKind: 'wrench', pos: sampleAtAltFrac(0.72, -3.5).pos },
  { id: 'box_alt_3_r', defaultKind: 'bomb', pos: sampleAtAltFrac(0.72, 3.5).pos },

  // Post-merge Lakeside & Alpine pickups
  { id: 'box_r6_l', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.625, -4.2).pos },
  { id: 'box_r6_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.625, 0).pos },
  { id: 'box_r6_r', defaultKind: 'bomb', pos: sampleAtMainFrac(0.625, 4.2).pos },

  { id: 'box_r7_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.71, -4.1).pos },
  { id: 'box_r7_c', defaultKind: 'lightning', pos: sampleAtMainFrac(0.71, 0).pos },
  { id: 'box_r7_r', defaultKind: 'shield', pos: sampleAtMainFrac(0.71, 4.1).pos },

  { id: 'box_r8_l', defaultKind: 'wrench', pos: sampleAtMainFrac(0.82, -4.0).pos },
  { id: 'box_r8_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.82, 0).pos },
  { id: 'box_r8_r', defaultKind: 'bomb', pos: sampleAtMainFrac(0.82, 4.0).pos },

  { id: 'box_r9_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.94, -4.0).pos },
  { id: 'box_r9_c', defaultKind: 'shield', pos: sampleAtMainFrac(0.94, 0).pos },
  { id: 'box_r9_r', defaultKind: 'lightning', pos: sampleAtMainFrac(0.94, 4.0).pos },
];

export function getStartGridSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  const row = Math.floor(slotIdx / 2);
  const col = slotIdx % 2 === 0 ? -1 : 1;
  const s =
    CIRCUIT_SAMPLES[
      (CIRCUIT_FINISH_SAMPLE_IDX - 2 - row * 2 + CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length
    ];
  const lat = col * 3.6;
  return {
    pos: {
      x: s.pos.x + s.right.x * lat,
      y: s.pos.y + 0.08,
      z: s.pos.z + s.right.z * lat,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
  };
}

export function getFinishParkingSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  const row = Math.floor(Math.max(0, slotIdx) / 2);
  const col = slotIdx % 2 === 0 ? -1 : 1;
  const sampleOffset = 3 + row * 2;
  const s = CIRCUIT_SAMPLES[(CIRCUIT_FINISH_SAMPLE_IDX + sampleOffset) % CIRCUIT_SAMPLES.length];
  const lat = col * Math.min(7.8, Math.max(5.8, s.halfWidth - 3.6));
  const baseYaw = Math.atan2(s.dir.x, s.dir.z);
  return {
    pos: {
      x: s.pos.x + s.right.x * lat,
      y: s.pos.y + 0.08,
      z: s.pos.z + s.right.z * lat,
    },
    yaw: baseYaw - col * 0.22,
  };
}
