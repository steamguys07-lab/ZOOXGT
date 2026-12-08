import type { CarPowerupKind, CircuitTrackId, Vec3 } from './types.ts';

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
  kind: 'bumper_pillar' | 'crate_pile' | 'cone_cluster' | 'rock_boulder';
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
// CANDY WORLD — brand-new original circuit (~4.8 km per lap, 38 control points)
// Cocoa straights, gumdrop sweepers, a donut hairpin, a waffle tunnel, a chocolate
// river bridge and a whipped-cream summit. Plus a "Syrup Canyon" shortcut that
// splits at Node 8 and merges back at Node 17. Zero self-intersections.
// ============================================================================
const MAIN_LOOP_CONTROLS: TrackControlNode[] = [
  { x: 0, y: 0, z: 330, halfWidth: 12 },  // 0: Rainbow Launch Straight
  { x: 0, y: 0, z: 0, halfWidth: 12 },  // 1: Start / Finish — Sugar Gate
  { x: 0, y: 0.3, z: -330, halfWidth: 12 },  // 2: Cocoa Run
  { x: 45, y: 1.5, z: -470, halfWidth: 11.5 },  // 3: Gumdrop Sweeper
  { x: 150, y: 4.5, z: -550, halfWidth: 11 },  // 4: Marshmallow Climb
  { x: 270, y: 8, z: -560, halfWidth: 11 },  // 5: Frosting Ridge
  { x: 365, y: 11, z: -515, halfWidth: 10.5 },  // 6: Candy Cane Viaduct
  { x: 420, y: 13, z: -440, halfWidth: 10.5 },  // 7: Caramel Summit
  { x: 410, y: 14, z: -355, halfWidth: 10.5 },  // 8: FORK SPLIT — Syrup Canyon
  { x: 335, y: 13, z: -290, halfWidth: 10.5 },  // 9: Donut Hairpin In
  { x: 250, y: 11, z: -300, halfWidth: 10.5 },  // 10: Donut Hairpin Apex
  { x: 170, y: 8.5, z: -280, halfWidth: 10.5 },  // 11: Donut Hairpin Out
  { x: 160, y: 6, z: -205, halfWidth: 10.5 },  // 12: Waffle Tunnel Entry
  { x: 250, y: 4, z: -165, halfWidth: 11 },  // 13: Waffle Tunnel
  { x: 360, y: 3, z: -150, halfWidth: 11.5 },  // 14: Chocolate River Bridge
  { x: 470, y: 2, z: -175, halfWidth: 11.5 },  // 15: Chocolate River Run
  { x: 570, y: 1.5, z: -215, halfWidth: 11.5 },  // 16: Fudge Plains
  { x: 670, y: 1.5, z: -175, halfWidth: 11.5 },  // 17: FORK MERGE — Licorice Bend
  { x: 725, y: 2, z: -80, halfWidth: 11.5 },  // 18: Cupcake Corner
  { x: 715, y: 3, z: 40, halfWidth: 11 },  // 19: Cupcake Hill
  { x: 650, y: 5, z: 140, halfWidth: 11 },  // 20: Sprinkle Climb
  { x: 550, y: 7.5, z: 200, halfWidth: 10.5 },  // 21: Ice-Cream Cone Pass
  { x: 450, y: 10, z: 250, halfWidth: 10.5 },  // 22: Whipped-Cream Peak
  { x: 380, y: 12.5, z: 330, halfWidth: 10.5 },  // 23: Whipped-Cream Crest
  { x: 390, y: 13.5, z: 425, halfWidth: 10.5 },  // 24: Lollipop Overlook
  { x: 470, y: 13, z: 480, halfWidth: 10.5 },  // 25: Lollipop Hairpin
  { x: 545, y: 11, z: 565, halfWidth: 10.5 },  // 26: Lollipop Apex
  { x: 480, y: 8, z: 655, halfWidth: 11 },  // 27: Peppermint Descent
  { x: 340, y: 5, z: 690, halfWidth: 11 },  // 28: Peppermint Valley
  { x: 220, y: 3, z: 665, halfWidth: 11 },  // 29: Gingerbread Straight
  { x: 110, y: 1.5, z: 600, halfWidth: 11 },  // 30: Gingerbread Dip
  { x: 0, y: 0.8, z: 560, halfWidth: 11 },  // 31: Cookie Bridge
  { x: -110, y: 0.5, z: 590, halfWidth: 11 },  // 32: Nougat Rise
  { x: -230, y: 0.5, z: 560, halfWidth: 11 },  // 33: Nougat Sweeper
  { x: -345, y: 0.3, z: 500, halfWidth: 11.5 },  // 34: Toffee Bend
  { x: -375, y: 0.2, z: 410, halfWidth: 11.5 },  // 35: Toffee Hairpin
  { x: -300, y: 0, z: 345, halfWidth: 12 },  // 36: Final Turn
  { x: -150, y: 0, z: 335, halfWidth: 12 },  // 37: Final Straight Launch
];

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
export const CIRCUIT_ALT_SPLIT_MAIN_IDX = 8 * SUB_PER_SEG;
export const CIRCUIT_ALT_MERGE_MAIN_IDX = 17 * SUB_PER_SEG;

const ALT_BRANCH_NODES: TrackControlNode[] = [
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX - 6].pos, halfWidth: 10.8 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX].pos, halfWidth: 10.6 },
  { x: 485, y: 13.0, z: -350, halfWidth: 9.8 },      // Syrup Canyon Entry
  { x: 565, y: 11.5, z: -352, halfWidth: 9.4 },      // Caramel Flats
  { x: 645, y: 8.5, z: -335, halfWidth: 9.4 },       // Sticky Drop
  { x: 692, y: 5.0, z: -285, halfWidth: 9.4 },       // Syrup Bend
  { x: 690, y: 2.8, z: -225, halfWidth: 9.6 },       // Canyon Exit Jump
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX].pos, halfWidth: 10.8 },
  { ...CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX + 6].pos, halfWidth: 11.0 },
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

export interface ForkConnectorWall {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  nx: number;
  nz: number;
  len: number;
  twoSided: boolean;
}

export const CIRCUIT_FORK_SPLIT_SIDE: 1 | -1 = computeJunctionSide(
  CIRCUIT_ALT_SPLIT_MAIN_IDX + 5,
  Math.min(CIRCUIT_ALT_SAMPLES.length - 1, 7),
);
export const CIRCUIT_FORK_MERGE_SIDE: 1 | -1 = computeJunctionSide(
  CIRCUIT_ALT_MERGE_MAIN_IDX - 5,
  Math.max(0, CIRCUIT_ALT_SAMPLES.length - 8),
);

function distToSegXZ(px: number, pz: number, a: TrackSample, b: TrackSample): number {
  const vx = b.pos.x - a.pos.x;
  const vz = b.pos.z - a.pos.z;
  const l2 = vx * vx + vz * vz;
  if (l2 < 1e-6) return Math.hypot(px - a.pos.x, pz - a.pos.z);
  const u = Math.max(0, Math.min(1, ((px - a.pos.x) * vx + (pz - a.pos.z) * vz) / l2));
  return Math.hypot(px - (a.pos.x + vx * u), pz - (a.pos.z + vz * u));
}

function edgeClearOfList(x: number, z: number, list: TrackSample[], closed: boolean): number {
  let best = 1e9;
  const segCount = closed ? list.length : list.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = list[i];
    const b = list[(i + 1) % list.length];
    const hw = (a.halfWidth + b.halfWidth) * 0.5;
    const d = distToSegXZ(x, z, a, b) - hw;
    if (d < best) best = d;
  }
  return best;
}

const MAIN_FORK_OPEN_L: boolean[] = CIRCUIT_SAMPLES.map((s) =>
  edgeClearOfList(
    s.pos.x - s.right.x * (s.halfWidth + 0.37),
    s.pos.z - s.right.z * (s.halfWidth + 0.37),
    CIRCUIT_ALT_SAMPLES,
    false,
  ) < 0.05,
);
const MAIN_FORK_OPEN_R: boolean[] = CIRCUIT_SAMPLES.map((s) =>
  edgeClearOfList(
    s.pos.x + s.right.x * (s.halfWidth + 0.37),
    s.pos.z + s.right.z * (s.halfWidth + 0.37),
    CIRCUIT_ALT_SAMPLES,
    false,
  ) < 0.05,
);
const ALT_FORK_OPEN_L: boolean[] = CIRCUIT_ALT_SAMPLES.map((s) =>
  edgeClearOfList(
    s.pos.x - s.right.x * (s.halfWidth + 0.37),
    s.pos.z - s.right.z * (s.halfWidth + 0.37),
    CIRCUIT_SAMPLES,
    true,
  ) < 0.05,
);
const ALT_FORK_OPEN_R: boolean[] = CIRCUIT_ALT_SAMPLES.map((s) =>
  edgeClearOfList(
    s.pos.x + s.right.x * (s.halfWidth + 0.37),
    s.pos.z + s.right.z * (s.halfWidth + 0.37),
    CIRCUIT_SAMPLES,
    true,
  ) < 0.05,
);

const CANDY_FORK_CONNECTORS: ForkConnectorWall[] = (() => {
  const N = CIRCUIT_SAMPLES.length;
  const M = CIRCUIT_ALT_SAMPLES.length;
  const edgePt = (s: TrackSample, side: -1 | 1) => {
    const hw = s.halfWidth + 0.37;
    return {
      x: s.pos.x + s.right.x * side * hw,
      y: s.pos.y,
      z: s.pos.z + s.right.z * side * hw,
    };
  };
  const makeConnector = (
    p0: { x: number; y: number; z: number },
    p1: { x: number; y: number; z: number },
    roadRef: Vec3,
    twoSided: boolean,
  ): ForkConnectorWall => {
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.max(0.001, Math.hypot(dx, dz));
    const tx = dx / len;
    const tz = dz / len;
    let nx = -tz;
    let nz = tx;
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    if ((roadRef.x - mx) * nx + (roadRef.z - mz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    return { ax: p0.x, ay: p0.y, az: p0.z, bx: p1.x, by: p1.y, bz: p1.z, nx, nz, len, twoSided };
  };

  const innerAtSplit = (CIRCUIT_FORK_SPLIT_SIDE === 1 ? -1 : 1) as -1 | 1;
  const innerAtMerge = (CIRCUIT_FORK_MERGE_SIDE === 1 ? -1 : 1) as -1 | 1;
  const findMainClosed = (start: number, step: -1 | 1, side: -1 | 1): number => {
    const arr = side < 0 ? MAIN_FORK_OPEN_L : MAIN_FORK_OPEN_R;
    for (let k = 0; k < 25; k++) {
      const idx = (start + k * step + N) % N;
      if (!arr[idx]) return idx;
    }
    return start;
  };
  const findAltClosed = (start: number, step: -1 | 1, side: -1 | 1): number => {
    const arr = side < 0 ? ALT_FORK_OPEN_L : ALT_FORK_OPEN_R;
    for (let k = 0; k < Math.min(25, M); k++) {
      const idx = Math.max(0, Math.min(M - 1, start + k * step));
      if (!arr[idx]) return idx;
    }
    return start;
  };

  const mSplitBefore = findMainClosed(CIRCUIT_ALT_SPLIT_MAIN_IDX, -1, CIRCUIT_FORK_SPLIT_SIDE);
  const mSplitAfter = findMainClosed(CIRCUIT_ALT_SPLIT_MAIN_IDX, 1, CIRCUIT_FORK_SPLIT_SIDE);
  const aSplitOuter = findAltClosed(0, 1, CIRCUIT_FORK_SPLIT_SIDE);
  const aSplitInner = findAltClosed(0, 1, innerAtSplit);

  const mMergeBefore = findMainClosed(CIRCUIT_ALT_MERGE_MAIN_IDX, -1, CIRCUIT_FORK_MERGE_SIDE);
  const mMergeAfter = findMainClosed(CIRCUIT_ALT_MERGE_MAIN_IDX, 1, CIRCUIT_FORK_MERGE_SIDE);
  const aMergeOuter = findAltClosed(M - 1, -1, CIRCUIT_FORK_MERGE_SIDE);
  const aMergeInner = findAltClosed(M - 1, -1, innerAtMerge);

  const splitRoadRef = CIRCUIT_SAMPLES[CIRCUIT_ALT_SPLIT_MAIN_IDX].pos;
  const mergeRoadRef = CIRCUIT_SAMPLES[CIRCUIT_ALT_MERGE_MAIN_IDX].pos;
  return [
    makeConnector(
      edgePt(CIRCUIT_SAMPLES[mSplitBefore], CIRCUIT_FORK_SPLIT_SIDE),
      edgePt(CIRCUIT_ALT_SAMPLES[aSplitOuter], CIRCUIT_FORK_SPLIT_SIDE),
      splitRoadRef,
      false,
    ),
    makeConnector(
      edgePt(CIRCUIT_SAMPLES[mSplitAfter], CIRCUIT_FORK_SPLIT_SIDE),
      edgePt(CIRCUIT_ALT_SAMPLES[aSplitInner], innerAtSplit),
      splitRoadRef,
      true,
    ),
    makeConnector(
      edgePt(CIRCUIT_SAMPLES[mMergeBefore], CIRCUIT_FORK_MERGE_SIDE),
      edgePt(CIRCUIT_ALT_SAMPLES[aMergeInner], innerAtMerge),
      mergeRoadRef,
      true,
    ),
    makeConnector(
      edgePt(CIRCUIT_ALT_SAMPLES[aMergeOuter], CIRCUIT_FORK_MERGE_SIDE),
      edgePt(CIRCUIT_SAMPLES[mMergeAfter], CIRCUIT_FORK_MERGE_SIDE),
      mergeRoadRef,
      false,
    ),
  ];
})();

// Muddy road zones ("strada fangosa") on both the alternate canyon road and lakeside bend on main road
// "Sticky caramel" zones: slow, low-grip surface (reuses the mud physics)
export const CIRCUIT_MUD_ZONES: CircuitMudZone[] = [
  {
    id: 'mud_alt_canyon',
    onAlt: true,
    startIdx: Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.18),
    endIdx: Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.86),
    minLatRatio: -0.92,
    maxLatRatio: 0.92,
  },
  {
    id: 'mud_main_caramel_pool',
    onAlt: false,
    startIdx: 31 * SUB_PER_SEG + 4,
    endIdx: 32 * SUB_PER_SEG + 10,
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

export function getTrackMinimapLayout(_id?: CircuitTrackId | null): {
  mainPoints: { x: number; z: number }[];
  altPoints: { x: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  return {
    mainPoints: CIRCUIT_MINIMAP_POINTS,
    altPoints: CIRCUIT_ALT_MINIMAP_POINTS,
    bounds: CIRCUIT_BOUNDS,
  };
}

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
    const arr = sideSign < 0 ? ALT_FORK_OPEN_L : ALT_FORK_OPEN_R;
    if (arr.length === 0) return false;
    const clamped = Math.max(0, Math.min(arr.length - 1, sampleIdx));
    return arr[clamped];
  }
  const arr = sideSign < 0 ? MAIN_FORK_OPEN_L : MAIN_FORK_OPEN_R;
  if (arr.length === 0) return false;
  const wrapped = ((sampleIdx % arr.length) + arr.length) % arr.length;
  return arr[wrapped];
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

/** Main-loop sample at fractional control-node position (e.g. 4.5 = halfway node 4 -> 5). */
function atNode(nodeF: number, latOffset = 0): { pos: Vec3; yaw: number; slopeY: number } {
  const len = CIRCUIT_SAMPLES.length;
  const idx = ((Math.round(nodeF * SUB_PER_SEG) % len) + len) % len;
  const s = CIRCUIT_SAMPLES[idx];
  return {
    pos: { x: s.pos.x + s.right.x * latOffset, y: s.pos.y, z: s.pos.z + s.right.z * latOffset },
    yaw: Math.atan2(s.dir.x, s.dir.z),
    slopeY: s.slopeY,
  };
}

const MAIN_BOOST_NODES: Array<[number, number]> = [
  [1.55, 0], [2.7, -2.5], [4.35, 2.2], [6.25, 2.4], [13.55, 0], [15.5, -2.4], [17.7, 2.0],
  [20.5, -2.0], [23.0, 0], [28.6, 2.2], [30.5, -2.2], [33.6, 0], [36.6, 2.0], [37.55, -2.0],
];
export const CIRCUIT_BOOST_PADS: TrackBoostPad[] = [
  ...MAIN_BOOST_NODES.map(([n, lat], i) => ({
    id: `boost_${i + 1}`,
    ...atNode(n, lat),
    radius: 3.6,
  })),
  { id: 'boost_alt_1', ...sampleAtAltFrac(0.20, 0), radius: 3.6 },
  { id: 'boost_alt_2', ...sampleAtAltFrac(0.50, 0), radius: 3.6 },
  { id: 'boost_alt_3', ...sampleAtAltFrac(0.80, 0), radius: 3.6 },
];

function rampDef(
  id: string,
  base: { pos: Vec3; yaw: number; slopeY: number },
  width: number,
  launchVelY: number,
  boostSpeed: number,
): TrackRampDef {
  return { id, ...base, width, length: 6.6, launchVelY, boostSpeed };
}

export const CIRCUIT_RAMPS: TrackRampDef[] = [
  rampDef('ramp_cocoa_run', atNode(2.25), 8.0, 9.4, 26.5),
  rampDef('ramp_marshmallow', atNode(4.9), 7.8, 9.2, 26.0),
  rampDef('ramp_river_jump', atNode(14.45), 7.8, 9.4, 26.0),
  rampDef('ramp_fudge_plains', atNode(15.55), 7.8, 9.0, 25.5),
  rampDef('ramp_cupcake', atNode(18.9), 7.8, 9.0, 25.5),
  rampDef('ramp_cone_pass', atNode(20.6), 7.8, 9.0, 25.5),
  rampDef('ramp_alt_canyon_1', { ...sampleAtAltFrac(0.34, 0) }, 7.4, 9.2, 25.5),
  rampDef('ramp_alt_canyon_2', { ...sampleAtAltFrac(0.84, 0) }, 7.4, 9.8, 27.0),
  rampDef('ramp_peppermint', atNode(28.1), 7.8, 9.2, 25.5),
  rampDef('ramp_gingerbread', atNode(29.55), 7.8, 9.0, 25.0),
  rampDef('ramp_nougat', atNode(33.1), 7.8, 9.0, 25.5),
  rampDef('ramp_final', atNode(37.6), 8.0, 9.4, 26.0),
];

// Decorative moving obstacles are rendered by the Candy World scenery only (no gameplay collision),
// so the racing line is never blocked.
export const CIRCUIT_OBSTACLES: TrackObstacleProp[] = [];

export function getObstaclePropPos(obs: TrackObstacleProp, _elapsed: number): Vec3 {
  return obs.pos;
}

const BOX_KINDS: CarPowerupKind[] = [
  'turbo', 'shield', 'bomb', 'homing_missile', 'lightning', 'wrench', 'shockwave',
];
const MAIN_BOX_ROWS = [2.6, 4.4, 6.2, 8.2, 10.6, 12.6, 17.2, 19.6, 22.6, 27.0, 29.0, 32.5, 35.2, 37.0];
const ALT_BOX_ROWS = [0.22, 0.48, 0.74];
export const CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = [
  ...MAIN_BOX_ROWS.flatMap((n, r) =>
    [-4.2, 0, 4.2].map((lat, c) => ({
      id: `box_r${r + 1}_${c}`,
      defaultKind: BOX_KINDS[(r * 3 + c) % BOX_KINDS.length],
      pos: atNode(n, lat).pos,
    })),
  ),
  ...ALT_BOX_ROWS.flatMap((f, r) =>
    [-3.4, 3.4].map((lat, c) => ({
      id: `box_alt_${r + 1}_${c}`,
      defaultKind: BOX_KINDS[(r * 2 + c + 1) % BOX_KINDS.length],
      pos: sampleAtAltFrac(f, lat).pos,
    })),
  ),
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

export const CIRCUIT_TRACK_ID: CircuitTrackId = 'classic';
export const CIRCUIT_FORK_CONNECTORS: ForkConnectorWall[] = CANDY_FORK_CONNECTORS;

export function setCircuitTrack(_id: CircuitTrackId | undefined | null): void {}

export function normalizeCircuitTrackId(v: unknown): CircuitTrackId {
  return v === 'ring' ? 'ring' : 'classic';
}

export function junctionScale(): number {
  return Math.max(1, Math.round(13.3 / (CIRCUIT_TOTAL_LENGTH / CIRCUIT_SAMPLES.length)));
}

export function projectToOtherBranch(
  x: number,
  z: number,
  currentOnShortcut: boolean,
): {
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
} {
  const list = currentOnShortcut ? CIRCUIT_SAMPLES : CIRCUIT_ALT_SAMPLES;
  const p = projectToSpline(x, z, list, currentOnShortcut);
  return {
    sample: p.sample,
    signedLateral: p.signedLateral,
    absLateral: p.absLateral,
    halfWidth: p.halfWidth,
    groundY: p.groundY,
  };
}

