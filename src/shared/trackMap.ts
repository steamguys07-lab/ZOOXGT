import * as candyMap from './candyMap.ts';
import * as classicMap from './circuitMap.ts';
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
export const CIRCUIT_OBSTACLES: TrackObstacleProp[] = [];
export let CIRCUIT_FORK_CONNECTORS: ForkConnectorWall[] = classicMap.CIRCUIT_FORK_CONNECTORS;

export function normalizeCircuitTrackId(v: unknown): CircuitTrackId {
  if (v === 'ring') return 'ring';
  if (v === 'candy') return 'candy';
  return 'classic';
}

export function setCircuitTrack(id: CircuitTrackId | undefined | null): void {
  const norm = normalizeCircuitTrackId(id);
  if (CIRCUIT_TRACK_ID === norm) return;
  CIRCUIT_TRACK_ID = norm;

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
  CIRCUIT_FORK_CONNECTORS = classicMap.CIRCUIT_FORK_CONNECTORS;
}

export function getTrackMinimapLayout(id: CircuitTrackId | undefined | null): {
  mainPoints: { x: number; z: number }[];
  altPoints: { x: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const norm = normalizeCircuitTrackId(id);
  if (norm === 'candy') {
    return candyMap.getTrackMinimapLayout(norm);
  }
  return classicMap.getTrackMinimapLayout(norm);
}

export function junctionScale(): number {
  return CIRCUIT_TRACK_ID === 'candy' ? candyMap.junctionScale() : classicMap.junctionScale();
}

export function getMainSampleAtT(tNorm: number): TrackSample {
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getMainSampleAtT(tNorm)
    : classicMap.getMainSampleAtT(tNorm);
}

export function getAltSampleAtFrac(frac: number): TrackSample {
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
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.projectToCircuit(x, z, hintOnShortcut, hintSampleIdx)
    : classicMap.projectToCircuit(x, z, hintOnShortcut, hintSampleIdx);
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
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.projectToOtherBranch(x, z, currentOnShortcut)
    : classicMap.projectToOtherBranch(x, z, currentOnShortcut);
}

export function isForkJunctionOpen(
  onAlt: boolean,
  sampleIdx: number,
  sideSign: 1 | -1,
): boolean {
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
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.sampleCircuitSurface(x, z, hintOnShortcut, hintSampleIdx)
    : classicMap.sampleCircuitSurface(x, z, hintOnShortcut, hintSampleIdx);
}

export function getObstaclePropPos(obs: TrackObstacleProp, elapsed: number): Vec3 {
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getObstaclePropPos(obs, elapsed)
    : obs.pos;
}

export function getStartGridSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getStartGridSlot(slotIdx)
    : classicMap.getStartGridSlot(slotIdx);
}

export function getFinishParkingSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  return CIRCUIT_TRACK_ID === 'candy'
    ? candyMap.getFinishParkingSlot(slotIdx)
    : classicMap.getFinishParkingSlot(slotIdx);
}
