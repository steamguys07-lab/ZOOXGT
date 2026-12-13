import * as candyMap from './candyMap.ts';
import * as classicMap from './circuitMap.ts';
import * as rallyMap from './rallyMap.ts';
import type {
  CircuitItemBoxDef,
  CircuitMudZone,
  CircuitSurfaceInfo,
  ForkConnectorWall,
  TrackBoostPad,
  TrackControlNode,
  TrackObstacleProp,
  TrackProjection,
  TrackRampDef,
  TrackSample,
} from './circuitMap.ts';
import type { CircuitTrackId, Vec3 } from './types.ts';

export type {
  CircuitItemBoxDef,
  CircuitMudZone,
  CircuitSurfaceInfo,
  CircuitTrackId,
  ForkConnectorWall,
  TrackBoostPad,
  TrackControlNode,
  TrackObstacleProp,
  TrackProjection,
  TrackRampDef,
  TrackSample,
};

export let CIRCUIT_TRACK_ID: CircuitTrackId = 'classic';
export let CIRCUIT_POINT_TO_POINT: boolean = false;
export let CIRCUIT_SAMPLES: TrackSample[] = classicMap.CIRCUIT_SAMPLES;
export let CIRCUIT_TOTAL_LENGTH: number = classicMap.CIRCUIT_TOTAL_LENGTH;
export let CIRCUIT_FINISH_SAMPLE_IDX: number = classicMap.CIRCUIT_FINISH_SAMPLE_IDX;
export let CIRCUIT_FINISH_T: number = classicMap.CIRCUIT_FINISH_T;
export let CIRCUIT_ALT_SPLIT_MAIN_IDX: number = classicMap.CIRCUIT_ALT_SPLIT_MAIN_IDX;
export let CIRCUIT_ALT_MERGE_MAIN_IDX: number = classicMap.CIRCUIT_ALT_MERGE_MAIN_IDX;
export let CIRCUIT_ALT_SAMPLES: TrackSample[] = classicMap.CIRCUIT_ALT_SAMPLES;
export let CIRCUIT_ALT_LENGTH: number = classicMap.CIRCUIT_ALT_LENGTH;
export let CIRCUIT_SHORTCUT_SAMPLES: TrackSample[] = classicMap.CIRCUIT_SHORTCUT_SAMPLES;
export let CIRCUIT_FORK_SPLIT_SIDE: 1 | -1 = classicMap.CIRCUIT_FORK_SPLIT_SIDE;
export let CIRCUIT_FORK_MERGE_SIDE: 1 | -1 = classicMap.CIRCUIT_FORK_MERGE_SIDE;
export let CIRCUIT_MUD_ZONES: CircuitMudZone[] = classicMap.CIRCUIT_MUD_ZONES;
export let CIRCUIT_BOUNDS = classicMap.CIRCUIT_BOUNDS;
export let CIRCUIT_ALT_BOUNDS = classicMap.CIRCUIT_ALT_BOUNDS;
export let CIRCUIT_MINIMAP_POINTS: { x: number; z: number }[] = classicMap.CIRCUIT_MINIMAP_POINTS;
export let CIRCUIT_ALT_MINIMAP_POINTS: { x: number; z: number }[] = classicMap.CIRCUIT_ALT_MINIMAP_POINTS;
export let CIRCUIT_BOOST_PADS: TrackBoostPad[] = classicMap.CIRCUIT_BOOST_PADS;
export let CIRCUIT_RAMPS: TrackRampDef[] = classicMap.CIRCUIT_RAMPS;
export let CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = classicMap.CIRCUIT_ITEM_BOXES;
export let CIRCUIT_OBSTACLES: TrackObstacleProp[] = classicMap.CIRCUIT_OBSTACLES;
export let CIRCUIT_FORK_CONNECTORS: ForkConnectorWall[] = classicMap.CIRCUIT_FORK_CONNECTORS;

export function normalizeCircuitTrackId(v: unknown): CircuitTrackId {
  if (v === 'ring') return 'ring';
  if (v === 'candy') return 'candy';
  if (v === 'rally') return 'rally';
  return 'classic';
}

export function setCircuitTrack(id: CircuitTrackId | undefined | null): void {
  const norm = normalizeCircuitTrackId(id);
  if (CIRCUIT_TRACK_ID === norm) return;
  CIRCUIT_TRACK_ID = norm;

  if (norm === 'rally') {
    CIRCUIT_POINT_TO_POINT = rallyMap.CIRCUIT_POINT_TO_POINT;
    CIRCUIT_SAMPLES = rallyMap.CIRCUIT_SAMPLES;
    CIRCUIT_TOTAL_LENGTH = rallyMap.CIRCUIT_TOTAL_LENGTH;
    CIRCUIT_FINISH_SAMPLE_IDX = rallyMap.CIRCUIT_FINISH_SAMPLE_IDX;
    CIRCUIT_FINISH_T = rallyMap.CIRCUIT_FINISH_T;
    CIRCUIT_ALT_SPLIT_MAIN_IDX = rallyMap.CIRCUIT_ALT_SPLIT_MAIN_IDX;
    CIRCUIT_ALT_MERGE_MAIN_IDX = rallyMap.CIRCUIT_ALT_MERGE_MAIN_IDX;
    CIRCUIT_ALT_SAMPLES = rallyMap.CIRCUIT_ALT_SAMPLES;
    CIRCUIT_ALT_LENGTH = rallyMap.CIRCUIT_ALT_LENGTH;
    CIRCUIT_SHORTCUT_SAMPLES = rallyMap.CIRCUIT_SHORTCUT_SAMPLES;
    CIRCUIT_FORK_SPLIT_SIDE = rallyMap.CIRCUIT_FORK_SPLIT_SIDE;
    CIRCUIT_FORK_MERGE_SIDE = rallyMap.CIRCUIT_FORK_MERGE_SIDE;
    CIRCUIT_MUD_ZONES = rallyMap.CIRCUIT_MUD_ZONES;
    CIRCUIT_BOUNDS = rallyMap.CIRCUIT_BOUNDS;
    CIRCUIT_ALT_BOUNDS = rallyMap.CIRCUIT_ALT_BOUNDS;
    CIRCUIT_MINIMAP_POINTS = rallyMap.CIRCUIT_MINIMAP_POINTS;
    CIRCUIT_ALT_MINIMAP_POINTS = rallyMap.CIRCUIT_ALT_MINIMAP_POINTS;
    CIRCUIT_BOOST_PADS = rallyMap.CIRCUIT_BOOST_PADS;
    CIRCUIT_RAMPS = rallyMap.CIRCUIT_RAMPS;
    CIRCUIT_ITEM_BOXES = rallyMap.CIRCUIT_ITEM_BOXES;
    CIRCUIT_OBSTACLES = rallyMap.CIRCUIT_OBSTACLES;
    CIRCUIT_FORK_CONNECTORS = [];
    return;
  }

  CIRCUIT_POINT_TO_POINT = false;

  if (norm === 'candy') {
    CIRCUIT_SAMPLES = candyMap.CIRCUIT_SAMPLES;
    CIRCUIT_TOTAL_LENGTH = candyMap.CIRCUIT_TOTAL_LENGTH;
    CIRCUIT_FINISH_SAMPLE_IDX = candyMap.CIRCUIT_FINISH_SAMPLE_IDX;
    CIRCUIT_FINISH_T = candyMap.CIRCUIT_FINISH_T;
    CIRCUIT_ALT_SPLIT_MAIN_IDX = candyMap.CIRCUIT_ALT_SPLIT_MAIN_IDX;
    CIRCUIT_ALT_MERGE_MAIN_IDX = candyMap.CIRCUIT_ALT_MERGE_MAIN_IDX;
    CIRCUIT_ALT_SAMPLES = candyMap.CIRCUIT_ALT_SAMPLES;
    CIRCUIT_ALT_LENGTH = candyMap.CIRCUIT_ALT_LENGTH;
    CIRCUIT_SHORTCUT_SAMPLES = candyMap.CIRCUIT_SHORTCUT_SAMPLES;
    CIRCUIT_FORK_SPLIT_SIDE = candyMap.CIRCUIT_FORK_SPLIT_SIDE;
    CIRCUIT_FORK_MERGE_SIDE = candyMap.CIRCUIT_FORK_MERGE_SIDE;
    CIRCUIT_MUD_ZONES = candyMap.CIRCUIT_MUD_ZONES;
    CIRCUIT_BOUNDS = candyMap.CIRCUIT_BOUNDS;
    CIRCUIT_ALT_BOUNDS = candyMap.CIRCUIT_ALT_BOUNDS;
    CIRCUIT_MINIMAP_POINTS = candyMap.CIRCUIT_MINIMAP_POINTS;
    CIRCUIT_ALT_MINIMAP_POINTS = candyMap.CIRCUIT_ALT_MINIMAP_POINTS;
    CIRCUIT_BOOST_PADS = candyMap.CIRCUIT_BOOST_PADS;
    CIRCUIT_RAMPS = candyMap.CIRCUIT_RAMPS;
    CIRCUIT_ITEM_BOXES = candyMap.CIRCUIT_ITEM_BOXES;
    CIRCUIT_OBSTACLES = candyMap.CIRCUIT_OBSTACLES;
    CIRCUIT_FORK_CONNECTORS = candyMap.CIRCUIT_FORK_CONNECTORS;
    return;
  }

  classicMap.setCircuitTrack(norm);
  CIRCUIT_SAMPLES = classicMap.CIRCUIT_SAMPLES;
  CIRCUIT_TOTAL_LENGTH = classicMap.CIRCUIT_TOTAL_LENGTH;
  CIRCUIT_FINISH_SAMPLE_IDX = classicMap.CIRCUIT_FINISH_SAMPLE_IDX;
  CIRCUIT_FINISH_T = classicMap.CIRCUIT_FINISH_T;
  CIRCUIT_ALT_SPLIT_MAIN_IDX = classicMap.CIRCUIT_ALT_SPLIT_MAIN_IDX;
  CIRCUIT_ALT_MERGE_MAIN_IDX = classicMap.CIRCUIT_ALT_MERGE_MAIN_IDX;
  CIRCUIT_ALT_SAMPLES = classicMap.CIRCUIT_ALT_SAMPLES;
  CIRCUIT_ALT_LENGTH = classicMap.CIRCUIT_ALT_LENGTH;
  CIRCUIT_SHORTCUT_SAMPLES = classicMap.CIRCUIT_SHORTCUT_SAMPLES;
  CIRCUIT_FORK_SPLIT_SIDE = classicMap.CIRCUIT_FORK_SPLIT_SIDE;
  CIRCUIT_FORK_MERGE_SIDE = classicMap.CIRCUIT_FORK_MERGE_SIDE;
  CIRCUIT_MUD_ZONES = classicMap.CIRCUIT_MUD_ZONES;
  CIRCUIT_BOUNDS = classicMap.CIRCUIT_BOUNDS;
  CIRCUIT_ALT_BOUNDS = classicMap.CIRCUIT_ALT_BOUNDS;
  CIRCUIT_MINIMAP_POINTS = classicMap.CIRCUIT_MINIMAP_POINTS;
  CIRCUIT_ALT_MINIMAP_POINTS = classicMap.CIRCUIT_ALT_MINIMAP_POINTS;
  CIRCUIT_BOOST_PADS = classicMap.CIRCUIT_BOOST_PADS;
  CIRCUIT_RAMPS = classicMap.CIRCUIT_RAMPS;
  CIRCUIT_ITEM_BOXES = classicMap.CIRCUIT_ITEM_BOXES;
  CIRCUIT_OBSTACLES = classicMap.CIRCUIT_OBSTACLES;
  CIRCUIT_FORK_CONNECTORS = classicMap.CIRCUIT_FORK_CONNECTORS;
}

export function getTrackMinimapLayout(id: CircuitTrackId | undefined | null): {
  mainPoints: { x: number; z: number }[];
  altPoints: { x: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const norm = normalizeCircuitTrackId(id);
  if (norm === 'rally') {
    return {
      mainPoints: rallyMap.CIRCUIT_MINIMAP_POINTS,
      altPoints: rallyMap.CIRCUIT_ALT_MINIMAP_POINTS,
      bounds: rallyMap.CIRCUIT_BOUNDS,
    };
  }
  if (norm === 'candy') {
    return candyMap.getTrackMinimapLayout(norm);
  }
  return classicMap.getTrackMinimapLayout(norm);
}

export function junctionScale(): number {
  if (CIRCUIT_TRACK_ID === 'rally') {
    return Math.max(
      1,
      Math.round(13.3 / (rallyMap.CIRCUIT_TOTAL_LENGTH / rallyMap.CIRCUIT_SAMPLES.length)),
    );
  }
  return CIRCUIT_TRACK_ID === 'candy' ? candyMap.junctionScale() : classicMap.junctionScale();
}

export function getMainSampleAtT(tNorm: number): TrackSample {
  if (CIRCUIT_TRACK_ID === 'rally') return rallyMap.getMainSampleAtT(tNorm);
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getMainSampleAtT(tNorm)
    : classicMap.getMainSampleAtT(tNorm);
}

export function getAltSampleAtFrac(frac: number): TrackSample {
  if (CIRCUIT_TRACK_ID === 'rally') return rallyMap.getAltSampleAtFrac(frac);
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getAltSampleAtFrac(frac)
    : classicMap.getAltSampleAtFrac(frac);
}

export function projectToCircuit(
  x: number,
  z: number,
  hintOnShortcut?: boolean,
  hintSampleIdx?: number,
): TrackProjection {
  if (CIRCUIT_TRACK_ID === 'rally') {
    return rallyMap.projectToCircuit(x, z, hintOnShortcut, hintSampleIdx);
  }
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.projectToCircuit(x, z, hintOnShortcut, hintSampleIdx)
    : classicMap.projectToCircuit(x, z, hintOnShortcut, hintSampleIdx);
}

function projectToBranchSamples(
  x: number,
  z: number,
  samples: TrackSample[],
  closed: boolean,
): {
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
} {
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  if (n > 64) {
    const stride = 12;
    let coarseIdx = 0;
    for (let i = 0; i < n; i += stride) {
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        coarseIdx = i;
      }
    }
    bestIdx = coarseIdx;
    for (let off = -16; off <= 16; off++) {
      const i = closed ? (coarseIdx + off + n) % n : coarseIdx + off;
      if (i < 0 || i >= n) continue;
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  } else {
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
  const segDist = (a: TrackSample, b: TrackSample) => {
    const vx = b.pos.x - a.pos.x;
    const vz = b.pos.z - a.pos.z;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6) return { u: 0, distSq: (x - a.pos.x) ** 2 + (z - a.pos.z) ** 2 };
    const u = Math.max(0, Math.min(1, ((x - a.pos.x) * vx + (z - a.pos.z) * vz) / lenSq));
    const qx = a.pos.x + vx * u;
    const qz = a.pos.z + vz * u;
    return { u, distSq: (x - qx) ** 2 + (z - qz) ** 2 };
  };
  const candA = prevIdx !== bestIdx ? segDist(samples[prevIdx], samples[bestIdx]) : { u: 0, distSq: Infinity };
  const candB = nextIdx !== bestIdx ? segDist(samples[bestIdx], samples[nextIdx]) : { u: 0, distSq: Infinity };
  const useA = candA.distSq <= candB.distSq;
  const sA = useA ? samples[prevIdx] : samples[bestIdx];
  const sB = useA ? samples[bestIdx] : samples[nextIdx];
  const u = useA ? candA.u : candB.u;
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
  };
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
  if (CIRCUIT_TRACK_ID === 'rally') {
    const list = currentOnShortcut ? rallyMap.CIRCUIT_SAMPLES : rallyMap.CIRCUIT_ALT_SAMPLES;
    return projectToBranchSamples(x, z, list, currentOnShortcut);
  }
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.projectToOtherBranch(x, z, currentOnShortcut)
    : classicMap.projectToOtherBranch(x, z, currentOnShortcut);
}

export function isForkJunctionOpen(
  onAlt: boolean,
  sampleIdx: number,
  sideSign: 1 | -1,
): boolean {
  if (CIRCUIT_TRACK_ID === 'rally') {
    return rallyMap.isForkJunctionOpen(onAlt, sampleIdx, sideSign);
  }
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.isForkJunctionOpen(onAlt, sampleIdx, sideSign)
    : classicMap.isForkJunctionOpen(onAlt, sampleIdx, sideSign);
}

export function sampleCircuitSurface(
  x: number,
  z: number,
  hintOnShortcut?: boolean,
  hintSampleIdx?: number,
): CircuitSurfaceInfo {
  if (CIRCUIT_TRACK_ID === 'rally') {
    return rallyMap.sampleCircuitSurface(x, z, hintOnShortcut, hintSampleIdx);
  }
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.sampleCircuitSurface(x, z, hintOnShortcut, hintSampleIdx)
    : classicMap.sampleCircuitSurface(x, z, hintOnShortcut, hintSampleIdx);
}

export function getObstaclePropPos(obs: TrackObstacleProp, elapsed: number): Vec3 {
  if (CIRCUIT_TRACK_ID === 'rally') return rallyMap.getObstaclePropPos(obs, elapsed);
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getObstaclePropPos(obs, elapsed)
    : obs.pos;
}

export function getStartGridSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  if (CIRCUIT_TRACK_ID === 'rally') return rallyMap.getStartGridSlot(slotIdx);
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getStartGridSlot(slotIdx)
    : classicMap.getStartGridSlot(slotIdx);
}

export function getFinishParkingSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  if (CIRCUIT_TRACK_ID === 'rally') return rallyMap.getFinishParkingSlot(slotIdx);
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getFinishParkingSlot(slotIdx)
    : classicMap.getFinishParkingSlot(slotIdx);
}
