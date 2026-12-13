/**
 * Rally "Mountain Descent" - static scenery builder.
 *
 * Terrain: adaptive-resolution height-field (6 m next to the road, 24 m / 48 m further away), one mesh per
 * 384 m tile, vertex-coloured by altitude and slope (rock / alpine meadow / forest floor / snow).
 * The road bed is a flat shelf 1.6 m under the carriageway, so the terrain can never cover the road.
 * Props are merged by (material x chunk) and LOD'ed; trees and rocks are thin instances per chunk.
 * Everything is frozen: no per-frame work at all.
 */
import {
  Color3,
  DynamicTexture,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import {
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_MUD_ZONES,
  CIRCUIT_OBSTACLES,
  CIRCUIT_SAMPLES,
  RALLY_FEATURES,
  TrackSample,
  getStartGridSlot,
  isDirtSample,
  isForkJunctionOpen,
} from '../shared/rallyMap.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import {
  makeBannerTexture,
  makeCheckerTexture,
  makeConcreteTexture,
  makeDirtTexture,
  makeMountainGroundTexture,
  makeMudTexture,
  makeRockTexture,
  makeSignAtlas,
  makeStoneBlockTexture,
  makeTapeTexture,
  makeWaterTexture,
  makeWoodTexture,
  makeWornAsphaltTexture,
  rallyRng,
} from './rallyTextures.ts';

export interface RallySceneryCtx {
  scene: Scene;
  quality: GraphicsQuality;
  isLow: boolean;
  isMobile?: boolean;
  isWet: boolean;
  weather: string;
  propLodDist: number;
  structLodDist: number;
  meshes: Mesh[];
  nodes: TransformNode[];
  mats: (StandardMaterial | PBRMaterial)[];
  textures: DynamicTexture[];
  makeSurfaceMat: (
    name: string,
    opts: { hex?: string; tex?: DynamicTexture; metallic?: number; roughness?: number; alpha?: number; backFaceCulling?: boolean },
  ) => StandardMaterial | PBRMaterial;
  checkpoint?: () => Promise<boolean>;
  onProgress?: (pct: number) => void;
}

export interface RallySceneryHooks {
  boostTex: DynamicTexture;
  boostPadMeshes: Mesh[];
  gantryLightMeshes: Mesh[];
  gantryRedMat: StandardMaterial;
  gantryGreenMat: StandardMaterial;
  finishFlashMat: StandardMaterial;
  finishFlashBeams: Mesh[];
  turbineRotors: TransformNode[];
}

type V3 = { x: number; y: number; z: number };
const CHUNK = 160;
const SHELF = 1.6; // road bed sits this much above the surrounding shelf
const SHELF_W = 8.6; // flat shelf half-extent measured from the road edge

const hex3 = (h: string): [number, number, number] => {
  const c = Color3.FromHexString(h);
  return [c.r, c.g, c.b];
};
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const sstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function tint(m: Mesh, hex: string): Mesh {
  const n = m.getTotalVertices();
  const [r, g, b] = hex3(hex);
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    col[i * 4] = r;
    col[i * 4 + 1] = g;
    col[i * 4 + 2] = b;
    col[i * 4 + 3] = 1;
  }
  m.setVerticesData(VertexBuffer.ColorKind, col);
  return m;
}

/** deterministic value noise + fbm */
function hash2(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 100000) / 100000;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}
function fbm(x: number, z: number, oct = 3): number {
  let a = 0.5;
  let f = 1;
  let s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, z * f);
    a *= 0.5;
    f *= 2.03;
  }
  return s / 0.875;
}

function lat(s: TrackSample, l: number, dy = 0): V3 {
  return { x: s.pos.x + s.right.x * l, y: s.pos.y + dy, z: s.pos.z + s.right.z * l };
}

function strip(
  name: string,
  A: V3[],
  B: V3[],
  uvA: (i: number) => [number, number],
  uvB: (i: number) => [number, number],
  scene: Scene,
  skip?: (i: number) => boolean,
  upHint = true,
): Mesh | null {
  const n = A.length;
  if (n < 2) return null;
  const positions: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(A[i].x, A[i].y, A[i].z, B[i].x, B[i].y, B[i].z);
    const ua = uvA(i);
    const ub = uvB(i);
    uvs.push(ua[0], ua[1], ub[0], ub[1]);
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    if (skip && skip(i)) continue;
    const b0 = i * 2;
    idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
  }
  if (!idx.length) return null;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, idx, normals);
  if (upHint) {
    let dot = 0;
    for (let i = 1; i < normals.length; i += 3) dot += normals[i];
    if (dot < 0) {
      for (let i = 0; i < idx.length; i += 3) {
        const t = idx[i + 1];
        idx[i + 1] = idx[i + 2];
        idx[i + 2] = t;
      }
      normals.length = 0;
      VertexData.ComputeNormals(positions, idx, normals);
    }
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = idx;
  vd.normals = normals;
  vd.uvs = uvs;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

export async function buildRallySceneryAsync(ctx: RallySceneryCtx): Promise<RallySceneryHooks | null> {
  const { scene, quality, isWet } = ctx;
  const isCompact = ctx.isLow || Boolean(ctx.isMobile);
  const check = ctx.checkpoint ?? (async () => false);
  const report = ctx.onProgress;
  const detail = quality === 'low' ? 0 : quality === 'medium' ? 1 : 2;
  const density = quality === 'low' ? 0.5 : quality === 'medium' ? 0.78 : 1;
  const rnd = rallyRng(20260608);
  const MAIN = CIRCUIT_SAMPLES;
  const ALT = CIRCUIT_ALT_SAMPLES;
  const N = MAIN.length;
  const F = RALLY_FEATURES;
  const H0 = F.hiddenFromIdx;
  const H1 = F.hiddenToIdx;

  // visible stage = [H1..N-1] + [0..H0]
  const stage: number[] = [];
  for (let i = H1; i < N; i++) stage.push(i);
  for (let i = 0; i <= H0; i++) stage.push(i);
  const stageCum: number[] = [0];
  for (let j = 1; j < stage.length; j++) {
    const a = MAIN[stage[j - 1]];
    const b = MAIN[stage[j]];
    stageCum.push(stageCum[j - 1] + Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z));
  }
  const stagePos = new Map<number, number>();
  stage.forEach((m, j) => stagePos.set(m, j));
  const mainAt = (node: number): TrackSample => MAIN[(node * 16) % N];

  // ---------------------------------------------------------------------------------------------
  // textures & materials
  // ---------------------------------------------------------------------------------------------
  const asphaltTex = makeWornAsphaltTexture(scene, isCompact);
  const dirtTex = makeDirtTexture(scene, isCompact);
  const mudTex = makeMudTexture(scene, isCompact);
  const rockTex = makeRockTexture(scene, isCompact);
  const groundTex = makeMountainGroundTexture(scene, isCompact);
  groundTex.uScale = 1;
  groundTex.vScale = 1;
  const concreteTex = makeConcreteTexture(scene, isCompact);
  const stoneTex = makeStoneBlockTexture(scene, isCompact);
  const woodTex = makeWoodTexture(scene, isCompact);
  const signTex = makeSignAtlas(scene);
  const tapeTex = makeTapeTexture(scene);
  const checkerTex = makeCheckerTexture(scene);
  const waterTex = makeWaterTexture(scene);
  const boostTex = makeTapeTexture(scene); // unused hook texture
  ctx.textures.push(asphaltTex, dirtTex, mudTex, rockTex, groundTex, concreteTex, stoneTex, woodTex, signTex, tapeTex, checkerTex, waterTex, boostTex);

  const wetM = isWet ? 0.18 : 0.02;
  const wetR = isWet ? 0.34 : 0.7;
  const roadMat = ctx.makeSurfaceMat('rally_asphalt_m', { tex: asphaltTex, metallic: wetM, roughness: wetR });
  const edgeMat = ctx.makeSurfaceMat('rally_edge_m', { tex: dirtTex, hex: '#d8d0c4', metallic: 0, roughness: 0.95 });
  edgeMat.zOffset = -1;
  const dirtMat = ctx.makeSurfaceMat('rally_dirt_m', { tex: dirtTex, metallic: 0, roughness: isWet ? 0.7 : 0.96 });
  const mudMat = ctx.makeSurfaceMat('rally_mud_m', { tex: mudTex, metallic: 0.05, roughness: 0.35 });
  mudMat.zOffset = -2;
  const terrainMat = ctx.makeSurfaceMat('rally_terrain_m', { tex: groundTex, metallic: 0, roughness: 0.94, backFaceCulling: false });
  const verge = ctx.makeSurfaceMat('rally_verge_m', { tex: groundTex, hex: '#c8b89a', metallic: 0, roughness: 0.95 });
  const rockMat = ctx.makeSurfaceMat('rally_rock_m', { tex: rockTex, metallic: 0, roughness: 0.92, backFaceCulling: false });
  const stoneMat = ctx.makeSurfaceMat('rally_stone_m', { tex: stoneTex, metallic: 0, roughness: 0.9, backFaceCulling: false });
  const concreteMat = ctx.makeSurfaceMat('rally_concrete_m', { tex: concreteTex, metallic: 0, roughness: 0.88, backFaceCulling: false });
  const metalMat = ctx.makeSurfaceMat('rally_metal_m', { hex: '#b9bdc0', metallic: 0.65, roughness: 0.42, backFaceCulling: false });
  const propMat = ctx.makeSurfaceMat('rally_prop_m', { hex: '#ffffff', metallic: 0, roughness: 0.8 });
  const woodMat = ctx.makeSurfaceMat('rally_wood_m', { tex: woodTex, metallic: 0, roughness: 0.9 });
  const foliageMat = ctx.makeSurfaceMat('rally_foliage_m', { hex: '#ffffff', metallic: 0, roughness: 0.95 });
  const signMat = ctx.makeSurfaceMat('rally_sign_m', { tex: signTex, metallic: 0, roughness: 0.5, backFaceCulling: false });
  const tapeMat = ctx.makeSurfaceMat('rally_tape_m', { tex: tapeTex, metallic: 0, roughness: 0.6, backFaceCulling: false });
  const waterMat = ctx.makeSurfaceMat('rally_water_m', { tex: waterTex, metallic: 0.1, roughness: 0.08, alpha: 0.82 });
  waterMat.zOffset = -2;

  const mkStd = (name: string, diffuse: string, emissive: string, alpha = 1): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = Color3.FromHexString(diffuse);
    m.emissiveColor = Color3.FromHexString(emissive);
    m.specularColor = new Color3(0.1, 0.1, 0.1);
    if (alpha < 1) m.alpha = alpha;
    ctx.mats.push(m);
    return m;
  };
  const glowWarm = mkStd('rally_glow', '#fff0c0', '#ffe2a0');
  glowWarm.disableLighting = true;
  const cloudMat = mkStd('rally_cloud_m', '#ffffff', '#e9eef3', 0.9);
  cloudMat.disableLighting = true;
  cloudMat.fogEnabled = false;

  // ---------------------------------------------------------------------------------------------
  // merge groups (props)
  // ---------------------------------------------------------------------------------------------
  const groups = new Map<string, { mat: Material; items: Mesh[]; lod: number }>();
  const addTo = (key: string, mat: Material, m: Mesh, lod: number): void => {
    const k = `${key}|${Math.round(lod)}|${Math.floor(m.position.x / CHUNK)}|${Math.floor(m.position.z / CHUNK)}`;
    let g = groups.get(k);
    if (!g) {
      g = { mat, items: [], lod };
      groups.set(k, g);
    }
    m.material = mat;
    g.items.push(m);
  };
  const propLod = ctx.propLodDist + (isCompact ? 35 : 60);
  const addStatic = (m: Mesh | null, mat: Material, receive = false): void => {
    if (!m) return;
    m.material = mat;
    m.receiveShadows = receive && quality === 'high' && !ctx.isMobile;
    m.isPickable = false;
    m.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
    m.freezeWorldMatrix();
    ctx.meshes.push(m);
  };
  const box = (key: string, mat: Material, x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, hex: string, lod = propLod): void => {
    const b = MeshBuilder.CreateBox('b', { width: w, height: h, depth: d }, scene);
    b.position.set(x, y + h / 2, z);
    b.rotation.y = yaw;
    tint(b, hex);
    addTo(key, mat, b, lod);
  };
  const cyl = (key: string, mat: Material, x: number, y: number, z: number, dia: number, h: number, hex: string, tess = 8, topDia = -1, lod = propLod): void => {
    const c = MeshBuilder.CreateCylinder('c', { height: h, diameterBottom: dia, diameterTop: topDia < 0 ? dia : topDia, tessellation: tess }, scene);
    c.position.set(x, y + h / 2, z);
    tint(c, hex);
    addTo(key, mat, c, lod);
  };
  const sph = (key: string, mat: Material, x: number, y: number, z: number, d: number, sy: number, hex: string, lod = propLod): void => {
    const s = MeshBuilder.CreateSphere('s', { diameter: d, segments: 5 }, scene);
    s.position.set(x, y, z);
    s.scaling.y = sy;
    tint(s, hex);
    addTo(key, mat, s, lod);
  };

  // ---------------------------------------------------------------------------------------------
  // spatial hashes of the road (fine for terrain shaping, coarse for far mountains)
  // ---------------------------------------------------------------------------------------------
  interface Pt { x: number; z: number; y: number; hw: number; rx: number; rz: number; si: number }
  const mkHash = (cell: number, step: number) => {
    const map = new Map<string, Pt[]>();
    const put = (s: TrackSample, si: number): void => {
      const k = `${Math.floor(s.pos.x / cell)},${Math.floor(s.pos.z / cell)}`;
      let l = map.get(k);
      if (!l) map.set(k, (l = []));
      l.push({ x: s.pos.x, z: s.pos.z, y: s.pos.y, hw: s.halfWidth, rx: s.right.x, rz: s.right.z, si });
    };
    for (let j = 0; j < stage.length; j += step) put(MAIN[stage[j]], stage[j]);
    for (let j = 0; j < ALT.length; j += step) put(ALT[j], -1);
    return { map, cell };
  };
  const fineH = mkHash(60, 3);
  const coarseH = mkHash(240, 20);

  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const arr of [stage.map((i) => MAIN[i]), ALT]) {
    for (const s of arr) {
      minX = Math.min(minX, s.pos.x);
      maxX = Math.max(maxX, s.pos.x);
      minZ = Math.min(minZ, s.pos.z);
      maxZ = Math.max(maxZ, s.pos.z);
    }
  }

  interface Q { dEdge: number; yN: number; hw: number; si: number; l: number; idw: number }
  const query = (x: number, z: number, R: number): Q | null => {
    const h = fineH;
    const cx = Math.floor(x / h.cell);
    const cz = Math.floor(z / h.cell);
    const reach = Math.ceil(R / h.cell);
    let best = 1e9;
    let bp: Pt | null = null;
    let num = 0;
    let den = 0;
    for (let a = -reach; a <= reach; a++) {
      for (let b = -reach; b <= reach; b++) {
        const l = h.map.get(`${cx + a},${cz + b}`);
        if (!l) continue;
        for (const p of l) {
          const dx = p.x - x;
          const dz = p.z - z;
          const d2 = dx * dx + dz * dz;
          const d = Math.sqrt(d2);
          if (d < best) {
            best = d;
            bp = p;
          }
          if (d - p.hw < R) {
            const w = 1 / Math.pow(Math.max(d - p.hw, 3), 2);
            num += w * p.y;
            den += w;
          }
        }
      }
    }
    if (!bp) return null;
    return { dEdge: best - bp.hw, yN: bp.y, hw: bp.hw, si: bp.si, l: (x - bp.x) * bp.rx + (z - bp.z) * bp.rz, idw: den > 0 ? num / den : bp.y };
  };
  const coarseY = (x: number, z: number): number => {
    const h = coarseH;
    const cx = Math.floor(x / h.cell);
    const cz = Math.floor(z / h.cell);
    let num = 0;
    let den = 0;
    for (let a = -10; a <= 10; a++) {
      for (let b = -10; b <= 10; b++) {
        const l = h.map.get(`${cx + a},${cz + b}`);
        if (!l) continue;
        for (const p of l) {
          const d = Math.hypot(p.x - x, p.z - z);
          const w = 1 / Math.pow(Math.max(d, 60), 1.6);
          num += w * p.y;
          den += w;
        }
      }
    }
    return den > 0 ? num / den : 150;
  };

  // special zones
  const tunA = F.tunnel[0] * 16;
  const tunB = F.tunnel[1] * 16;
  const tunStart = MAIN[tunA];
  const tunEnd = MAIN[tunB];
  const brgA = F.bridge[0] * 16;
  const brgB = F.bridge[1] * 16;
  const brgMid = MAIN[Math.round((brgA + brgB) / 2)];
  const brgHalf = Math.hypot(MAIN[brgB].pos.x - MAIN[brgA].pos.x, MAIN[brgB].pos.z - MAIN[brgA].pos.z) / 2;
  const precC = F.precipiceNode * 16;
  const outerOf = (idx: number): number => {
    const a = MAIN[(idx - 60 + N) % N];
    const b = MAIN[(idx + 60) % N];
    const m = MAIN[idx];
    const turn = b.dir.x * m.right.x + b.dir.z * m.right.z - (a.dir.x * m.right.x + a.dir.z * m.right.z);
    return turn > 0 ? -1 : 1;
  };
  const precOuter = outerOf(precC);

  const coarseD = (x: number, z: number): number => {
    const h = coarseH;
    const cx = Math.floor(x / h.cell);
    const cz = Math.floor(z / h.cell);
    let best = 1e9;
    for (let a = -10; a <= 10; a++) {
      for (let b = -10; b <= 10; b++) {
        const l = h.map.get(`${cx + a},${cz + b}`);
        if (!l) continue;
        for (const p of l) best = Math.min(best, Math.hypot(p.x - x, p.z - z) - p.hw);
      }
    }
    return Math.min(best, 1800);
  };
  /** analytic terrain height (also used to place props) */
  const terrainH = (x: number, z: number, _fast = false): number => {
    const q = query(x, z, 150);
    const ridge = fbm(x * 0.0017 + 7.3, z * 0.0017 - 3.1, 4);
    const drama = (fbm(x * 0.0075, z * 0.0075 + 11, 3) - 0.5) * 2;
    const bump = fbm(x * 0.045, z * 0.045, 2) - 0.5;
    if (!q || q.dEdge >= 150) {
      const dEdge = Math.max(150, coarseD(x, z));
      return coarseY(x, z) + drama * 26 + ridge * 330 * sstep(110, 470, dEdge) + bump * 5;
    }
    const dE = q.dEdge;
    const base = q.idw + (coarseY(x, z) - q.idw) * sstep(90, 150, dE);
    let nat = base + drama * 26 * sstep(3, 26, dE) + bump * 5 * sstep(8, 60, dE) + ridge * 330 * sstep(110, 470, dE);
    const inPrec = q.si >= precC - 150 && q.si <= precC + 110 && q.l * precOuter > 0;
    const shelfY = q.yN - SHELF;
    const e = dE - SHELF_W;
    let h: number;
    const alongIn = (x - tunStart.pos.x) * tunStart.dir.x + (z - tunStart.pos.z) * tunStart.dir.z;
    const alongOut = (x - tunEnd.pos.x) * tunEnd.dir.x + (z - tunEnd.pos.z) * tunEnd.dir.z;
    const inTun = q.si >= tunA && q.si <= tunB && alongIn >= 3 && alongOut <= -3;
    if (inTun) {
      h = q.yN + 17 * (1 - sstep(2, 44, dE)) + (nat - q.yN) * sstep(20, 60, dE);
      h = Math.max(h, shelfY);
    } else if (e <= 0) {
      h = shelfY;
    } else if (nat > shelfY) {
      h = Math.min(nat, shelfY + e * 1.35);
    } else {
      const slope = inPrec ? 6 : 1.9;
      const nn = inPrec ? Math.min(nat, q.yN - 75) : nat;
      h = Math.max(nn, shelfY - e * slope);
    }
    // gorge under the bridge
    const rx = x - brgMid.pos.x;
    const rz = z - brgMid.pos.z;
    const a = rx * brgMid.dir.x + rz * brgMid.dir.z;
    const l = rx * brgMid.right.x + rz * brgMid.right.z;
    const Lb = brgHalf + 4;
    const gd = 36 * (1 - sstep(Lb, Lb + 20, Math.abs(a))) * (1 - sstep(70, 150, Math.abs(l)));
    return h - gd;
  };

  // ---------------------------------------------------------------------------------------------
  // 1. TERRAIN TILES
  // ---------------------------------------------------------------------------------------------
  {
    const MARGIN = isCompact ? 420 : 760;
    const TILE = 384;
    const SUB = 96;
    const x0 = Math.floor((minX - MARGIN) / TILE) * TILE;
    const x1 = Math.ceil((maxX + MARGIN) / TILE) * TILE;
    const z0 = Math.floor((minZ - MARGIN) / TILE) * TILE;
    const z1 = Math.ceil((maxZ + MARGIN) / TILE) * TILE;
    const cA = hex3('#8b9b5d'); // meadow
    const cB = hex3('#4f6b3b'); // forest floor
    const cR = hex3('#8a867d'); // rock
    const cS = hex3('#eef2f5'); // snow
    const cD = hex3('#a3957a'); // dust / gravel verge
    const cAlp = hex3('#9c9a82'); // alpine scree
    const stepLow = detail === 0 ? 8 : 6;
    const subNX = Math.max(1, Math.round((x1 - x0) / SUB));
    const subNZ = Math.max(1, Math.round((z1 - z0) / SUB));
    const subSteps = new Uint8Array(subNX * subNZ);
    for (let ix = 0; ix < subNX; ix++) {
      const sx = x0 + ix * SUB;
      for (let iz = 0; iz < subNZ; iz++) {
        const sz = z0 + iz * SUB;
        const cq = query(sx + SUB / 2, sz + SUB / 2, 130);
        const dm = cq ? Math.max(0, cq.dEdge) : 9999;
        subSteps[ix * subNZ + iz] = dm < 62 ? stepLow : dm < 190 ? 24 : 48;
      }
    }
    const stepAtSub = (sx: number, sz: number): number => {
      const ix = Math.round((sx - x0) / SUB);
      const iz = Math.round((sz - z0) / SUB);
      if (ix < 0 || ix >= subNX || iz < 0 || iz >= subNZ) return -1;
      return subSteps[ix * subNZ + iz];
    };
    for (let tx = x0; tx < x1; tx += TILE) {
      for (let tz = z0; tz < z1; tz += TILE) {
        const pos: number[] = [];
        const col: number[] = [];
        const uv: number[] = [];
        const idx: number[] = [];
        for (let sx = tx; sx < tx + TILE; sx += SUB) {
          for (let sz = tz; sz < tz + TILE; sz += SUB) {
            const step = stepAtSub(sx, sz);
            const n = SUB / step;
            const hs = new Float32Array((n + 1) * (n + 1));
            for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) hs[i * (n + 1) + j] = terrainH(sx + i * step, sz + j * step, step > 6);
            const base = pos.length / 3;
            for (let i = 0; i <= n; i++) {
              for (let j = 0; j <= n; j++) {
                const wx = sx + i * step;
                const wz = sz + j * step;
                const h = hs[i * (n + 1) + j];
                const hx = hs[Math.min(n, i + 1) * (n + 1) + j] - hs[Math.max(0, i - 1) * (n + 1) + j];
                const hz = hs[i * (n + 1) + Math.min(n, j + 1)] - hs[i * (n + 1) + Math.max(0, j - 1)];
                const run = (Math.min(n, i + 1) - Math.max(0, i - 1)) * step;
                const slope = Math.hypot(hx, hz) / run;
                const nz = fbm(wx * 0.02, wz * 0.02, 2);
                let c: [number, number, number] = [cA[0], cA[1], cA[2]];
                const forest = sstep(0.35, 0.6, fbm(wx * 0.006 + 3, wz * 0.006, 2)) * (1 - sstep(400, 520, h));
                c = [c[0] + (cB[0] - c[0]) * forest, c[1] + (cB[1] - c[1]) * forest, c[2] + (cB[2] - c[2]) * forest];
                const alp = sstep(430, 540, h);
                c = [c[0] + (cAlp[0] - c[0]) * alp, c[1] + (cAlp[1] - c[1]) * alp, c[2] + (cAlp[2] - c[2]) * alp];
                const rk = sstep(0.55, 1.0, slope + (nz - 0.5) * 0.25);
                c = [c[0] + (cR[0] - c[0]) * rk, c[1] + (cR[1] - c[1]) * rk, c[2] + (cR[2] - c[2]) * rk];
                const sn = sstep(600, 680, h + (nz - 0.5) * 40) * (1 - sstep(1.0, 1.6, slope));
                c = [c[0] + (cS[0] - c[0]) * sn, c[1] + (cS[1] - c[1]) * sn, c[2] + (cS[2] - c[2]) * sn];
                if (step <= 6) {
                  const qd = query(wx, wz, 30);
                  if (qd) {
                    const dv = 1 - sstep(SHELF_W - 2, SHELF_W + 5, qd.dEdge);
                    c = [c[0] + (cD[0] - c[0]) * dv * 0.8, c[1] + (cD[1] - c[1]) * dv * 0.8, c[2] + (cD[2] - c[2]) * dv * 0.8];
                  }
                }
                const v = 0.88 + nz * 0.26;
                pos.push(wx, h, wz);
                col.push(c[0] * v * 1.55, c[1] * v * 1.55, c[2] * v * 1.55, 1);
                uv.push(wx / 14, wz / 14);
              }
            }
            // Precomputed tunnel corridor bounds for piercing entrance/exit & suppressing interior skirts
            const tunSegs: TrackSample[] = [];
            let tunMinX = 1e9, tunMaxX = -1e9, tunMinZ = 1e9, tunMaxZ = -1e9;
            for (let ti = Math.max(0, tunA - 6); ti <= Math.min(N - 1, tunB + 6); ti += 2) {
              const ts = MAIN[ti];
              tunSegs.push(ts);
              tunMinX = Math.min(tunMinX, ts.pos.x - 24);
              tunMaxX = Math.max(tunMaxX, ts.pos.x + 24);
              tunMinZ = Math.min(tunMinZ, ts.pos.z - 24);
              tunMaxZ = Math.max(tunMaxZ, ts.pos.z + 24);
            }
            const tunNearest = (px: number, pz: number): { s: TrackSample; latD: number; alongIn: number; alongOut: number } | null => {
              if (px < tunMinX || px > tunMaxX || pz < tunMinZ || pz > tunMaxZ) return null;
              let bestD2 = 1e9;
              let bestS: TrackSample | null = null;
              for (const ts of tunSegs) {
                const dx = px - ts.pos.x;
                const dz = pz - ts.pos.z;
                const d2 = dx * dx + dz * dz;
                if (d2 < bestD2) {
                  bestD2 = d2;
                  bestS = ts;
                }
              }
              if (!bestS) return null;
              const alongIn = (px - tunStart.pos.x) * tunStart.dir.x + (pz - tunStart.pos.z) * tunStart.dir.z;
              const alongOut = (px - tunEnd.pos.x) * tunEnd.dir.x + (pz - tunEnd.pos.z) * tunEnd.dir.z;
              const latD = Math.abs((px - bestS.pos.x) * bestS.right.x + (pz - bestS.pos.z) * bestS.right.z);
              return { s: bestS, latD, alongIn, alongOut };
            };
            const row = n + 1;
            for (let i = 0; i < n; i++) {
              for (let j = 0; j < n; j++) {
                const a = base + i * row + j;
                const qx = sx + (i + 0.5) * step;
                const qz = sz + (j + 0.5) * step;
                const tNear = tunNearest(qx, qz);
                if (tNear && tNear.alongIn >= -6 && tNear.alongOut <= 6 && tNear.latD <= tNear.s.halfWidth + 2.8) {
                  const y0 = pos[a * 3 + 1];
                  const y1 = pos[(a + 1) * 3 + 1];
                  const y2 = pos[(a + row) * 3 + 1];
                  const y3 = pos[(a + row + 1) * 3 + 1];
                  const minQY = Math.min(y0, y1, y2, y3);
                  const maxQY = Math.max(y0, y1, y2, y3);
                  if (maxQY > tNear.s.pos.y + 0.2 && minQY < tNear.s.pos.y + 7.2) continue;
                }
                idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
              }
            }
            // deep skirts hide T-junction cracks between different resolutions on steep cliffs and close outer map edges
            const skirt = (ia: number, ib: number, isOuter: boolean): void => {
              const mx = (pos[ia * 3] + pos[ib * 3]) * 0.5;
              const mz = (pos[ia * 3 + 2] + pos[ib * 3 + 2]) * 0.5;
              const tNear = tunNearest(mx, mz);
              if (
                tNear &&
                tNear.alongIn >= -6 &&
                tNear.alongOut <= 6 &&
                tNear.latD <= tNear.s.halfWidth + 2.5 &&
                Math.max(pos[ia * 3 + 1], pos[ib * 3 + 1]) > tNear.s.pos.y + 0.2
              ) {
                return;
              }
              const k = pos.length / 3;
              const yaBot = isOuter ? Math.min(pos[ia * 3 + 1] - 180, -80) : pos[ia * 3 + 1] - 180;
              const ybBot = isOuter ? Math.min(pos[ib * 3 + 1] - 180, -80) : pos[ib * 3 + 1] - 180;
              pos.push(pos[ia * 3], yaBot, pos[ia * 3 + 2], pos[ib * 3], ybBot, pos[ib * 3 + 2]);
              col.push(col[ia * 4], col[ia * 4 + 1], col[ia * 4 + 2], 1, col[ib * 4], col[ib * 4 + 1], col[ib * 4 + 2], 1);
              uv.push(uv[ia * 2], uv[ia * 2 + 1], uv[ib * 2], uv[ib * 2 + 1]);
              idx.push(ia, k, ib, ib, k, k + 1);
            };
            const outerMinX = sx === x0;
            const outerMaxX = sx + SUB >= x1;
            const outerMinZ = sz === z0;
            const outerMaxZ = sz + SUB >= z1;
            const needMinX = outerMinX || stepAtSub(sx - SUB, sz) !== step;
            const needMaxX = outerMaxX || stepAtSub(sx + SUB, sz) !== step;
            const needMinZ = outerMinZ || stepAtSub(sx, sz - SUB) !== step;
            const needMaxZ = outerMaxZ || stepAtSub(sx, sz + SUB) !== step;
            if (needMinX || needMaxX || needMinZ || needMaxZ) {
              for (let t = 0; t < n; t++) {
                if (needMinX) skirt(base + t, base + t + 1, outerMinX);
                if (needMaxX) skirt(base + n * row + t, base + n * row + t + 1, outerMaxX);
                if (needMinZ) skirt(base + t * row, base + (t + 1) * row, outerMinZ);
                if (needMaxZ) skirt(base + t * row + n, base + (t + 1) * row + n, outerMaxZ);
              }
            }
          }
        }
        const normals: number[] = [];
        VertexData.ComputeNormals(pos, idx, normals);
        for (let i = 1; i < normals.length; i += 3) if (normals[i] < 0) { /* skirts: keep */ }
        const vd = new VertexData();
        vd.positions = pos;
        vd.indices = idx;
        vd.normals = normals;
        vd.uvs = uv;
        vd.colors = col;
        const m = new Mesh(`rally_terrain_${tx}_${tz}`, scene);
        vd.applyToMesh(m);
        m.material = terrainMat;
        m.receiveShadows = quality === 'high' && !ctx.isMobile;
        m.isPickable = false;
        m.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
        m.freezeWorldMatrix();
        ctx.meshes.push(m);
        if (await check()) return null;
      }
    }
  }
  report?.(31);
  if (await check()) return null;

  // ---------------------------------------------------------------------------------------------
  // 2. ROAD
  // ---------------------------------------------------------------------------------------------
  const ptsStage = stage.filter((_, j) => j % 2 === 0 || j === stage.length - 1);
  const sOfStage = (j: number): number => stageCum[Math.min(stage.length - 1, ptsStage.length > 0 ? j * 2 : j)] ?? 0;

  const buildRoad = (arr: TrackSample[], seq: number[], sOf: (k: number) => number, alt: boolean, tag: string): void => {
    const S = (k: number): TrackSample => arr[seq[k]];
    const isDirt = (k: number): boolean => isDirtSample(alt, seq[k]);
    const m = seq.length;
    const aEdge = (s: TrackSample): number => Math.max(3, s.halfWidth - 2.35);
    const ks = Array.from({ length: m }, (_, k) => k);
    const mk = (l: (s: TrackSample) => number, dy: number): V3[] => ks.map((k) => lat(S(k), l(S(k)), dy));
    // asphalt body
    addStatic(
      strip(`rally_asph_${tag}`, mk((s) => -aEdge(s), 0.0), mk((s) => aEdge(s), 0.0), (k) => [0, sOf(k) / 12], (k) => [1, sOf(k) / 12], scene, (k) => isDirt(k) || isDirt(k + 1)),
      roadMat,
      true,
    );
    // dirt / gravel body (full width)
    addStatic(
      strip(`rally_dirtroad_${tag}`, mk((s) => -s.halfWidth, 0.0), mk((s) => s.halfWidth, 0.0), (k) => [0, sOf(k) / 9], (k) => [1, sOf(k) / 9], scene, (k) => !isDirt(k) || !isDirt(k + 1)),
      dirtMat,
      true,
    );
    for (const side of [-1, 1] as const) {
      // damaged gravel shoulder on asphalt sections
      addStatic(
        strip(`rally_edge_${tag}_${side}`, mk((s) => side * aEdge(s), 0.012), mk((s) => side * s.halfWidth, 0.0), (k) => [0, sOf(k) / 6], (k) => [1, sOf(k) / 6], scene, (k) => isDirt(k) || isDirt(k + 1)),
        edgeMat,
        true,
      );
      // verge sloping off the carriageway
      addStatic(
        strip(`rally_verge_${tag}_${side}`, mk((s) => side * s.halfWidth, -0.02), mk((s) => side * (s.halfWidth + 3.4), -SHELF + 0.15), (k) => [0, sOf(k) / 8], (k) => [1, sOf(k) / 8], scene),
        verge,
        true,
      );
    }
  };
  buildRoad(MAIN, ptsStage, (k) => stageCum[Math.min(stage.length - 1, k * 2)], false, 'main');
  {
    const altSeq = ALT.map((_, i) => i).filter((i) => i % 2 === 0 || i === ALT.length - 1);
    buildRoad(ALT, altSeq, (k) => ALT[altSeq[k]].s, true, 'alt');
  }
  // mud
  for (const mz of CIRCUIT_MUD_ZONES) {
    const arr = mz.onAlt ? ALT : MAIN;
    const ids: number[] = [];
    for (let i = mz.startIdx; i <= Math.min(mz.endIdx, arr.length - 1); i += 2) ids.push(i);
    if (ids.length < 2) continue;
    addStatic(
      strip(`rally_mud_${mz.id}`, ids.map((i) => lat(arr[i], mz.minLatRatio * arr[i].halfWidth, 0.03)), ids.map((i) => lat(arr[i], mz.maxLatRatio * arr[i].halfWidth, 0.03)), (k) => [0, arr[ids[k]].s / 6], (k) => [1, arr[ids[k]].s / 6], scene),
      mudMat,
    );
  }

  // curvature analysis on the visible stage: radius per stage sample, tight sections
  const rad: number[] = new Array(stage.length).fill(999);
  for (let j = 8; j < stage.length - 8; j++) {
    const a = MAIN[stage[j - 8]];
    const b = MAIN[stage[j + 8]];
    const ang = Math.acos(clamp(a.dir.x * b.dir.x + a.dir.z * b.dir.z, -1, 1));
    const len = stageCum[j + 8] - stageCum[j - 8];
    rad[j] = ang > 0.02 ? len / ang : 999;
  }
  const turnSign = (j: number): number => {
    const a = MAIN[stage[Math.max(0, j - 8)]];
    const b = MAIN[stage[Math.min(stage.length - 1, j + 8)]];
    const m = MAIN[stage[j]];
    return b.dir.x * m.right.x + b.dir.z * m.right.z - (a.dir.x * m.right.x + a.dir.z * m.right.z) > 0 ? 1 : -1; // +1 = turning right
  };

  report?.(34);
  if (await check()) return null;

  // ---------------------------------------------------------------------------------------------
  // 3. GUARDRAILS (only where the terrain falls away), posts, delineators, potholes, debris
  // ---------------------------------------------------------------------------------------------
  {
    const rails: Record<number, { A: V3[]; B: V3[]; on: boolean[] }> = { [-1]: { A: [], B: [], on: [] }, [1]: { A: [], B: [], on: [] } };
    const drops: Record<number, boolean[]> = { [-1]: [], [1]: [] };
    for (let k = 0; k < ptsStage.length; k++) {
      const s = MAIN[ptsStage[k]];
      const inTunnel = ptsStage[k] >= tunA - 8 && ptsStage[k] <= tunB + 8;
      const onBridge = ptsStage[k] >= brgA - 4 && ptsStage[k] <= brgB + 4;
      for (const side of [-1, 1] as const) {
        const p = lat(s, side * (s.halfWidth + 9));
        const dh = s.pos.y - terrainH(p.x, p.z, true);
        const open = isForkJunctionOpen(false, ptsStage[k], side);
        drops[side].push((dh > 4 || (ptsStage[k] >= precC - 150 && ptsStage[k] <= precC + 110 && side === precOuter)) && !inTunnel && !onBridge && !open);
      }
    }
    // close small gaps (<6 samples) so the rail is continuous
    for (const side of [-1, 1] as const) {
      const d = drops[side];
      let last = -100;
      for (let k = 0; k < d.length; k++) {
        if (d[k]) {
          if (k - last > 1 && k - last < 8) for (let q = last + 1; q < k; q++) d[q] = true;
          last = k;
        }
      }
    }
    for (const side of [-1, 1] as const) {
      const R = rails[side];
      for (let k = 0; k < ptsStage.length; k++) {
        const s = MAIN[ptsStage[k]];
        R.A.push(lat(s, side * (s.halfWidth + 0.5), 0.45));
        R.B.push(lat(s, side * (s.halfWidth + 0.5), 1.0));
        R.on.push(drops[side][k]);
      }
      const A1 = R.A.map((p) => ({ ...p, y: p.y - 0.12 }));
      void A1;
      addStatic(strip(`rally_rail_${side}`, R.A, R.B, (k) => [0, stageCum[k * 2] / 3], (k) => [1, stageCum[k * 2] / 3], scene, (k) => !R.on[k] || !R.on[k + 1], false), metalMat, true);
      // posts every ~8 m
      for (let k = 0; k < ptsStage.length; k += 3) {
        if (!R.on[k]) continue;
        const s = MAIN[ptsStage[k]];
        const p = lat(s, side * (s.halfWidth + 0.6));
        box('post', propMat, p.x, p.y - 0.5, p.z, 0.14, 1.5, 0.14, Math.atan2(s.dir.x, s.dir.z), '#7c8084');
      }
      // concrete safety blocks at the very start of each guardrail run
      for (let k = 1; k < ptsStage.length; k++) {
        if (R.on[k] && !R.on[k - 1]) {
          const s = MAIN[ptsStage[k]];
          const p = lat(s, side * (s.halfWidth + 0.7));
          box('block', propMat, p.x, p.y, p.z, 0.7, 0.9, 2.4, Math.atan2(s.dir.x, s.dir.z), '#a8a69f');
        }
      }
    }
    // delineator posts (white with red reflector) every ~40 m on the outer edge
    for (let k = 0; k < ptsStage.length; k += 14) {
      const s = MAIN[ptsStage[k]];
      if (ptsStage[k] >= tunA - 8 && ptsStage[k] <= tunB + 8) continue;
      for (const side of [-1, 1] as const) {
        if (drops[side][k]) continue;
        const p = lat(s, side * (s.halfWidth + 0.7));
        box('delin', propMat, p.x, p.y - 0.2, p.z, 0.1, 1.15, 0.1, 0, '#efefea');
        box('delin_r', propMat, p.x, p.y + 0.75, p.z, 0.11, 0.2, 0.11, 0, '#c0291f');
      }
    }
    // potholes & debris (visual only)
    const nP = Math.round(70 * density);
    for (let n = 0; n < nP; n++) {
      const k = Math.floor(rnd() * ptsStage.length);
      const s = MAIN[ptsStage[k]];
      if (isDirtSample(false, ptsStage[k])) continue;
      const l = (rnd() * 2 - 1) * (s.halfWidth - 1.2);
      const p = lat(s, l);
      const d = MeshBuilder.CreateDisc('pothole', { radius: 0.35 + rnd() * 0.5, tessellation: 9 }, scene);
      d.rotation.x = Math.PI / 2;
      d.position.set(p.x, p.y + 0.02, p.z);
      tint(d, '#2c2c2c');
      d.bakeCurrentTransformIntoVertices();
      d.position.set(p.x, p.y, p.z);
      d.position.y = p.y + 0.02;
      addTo('pothole', propMat, d, propLod);
    }
    for (let n = 0; n < Math.round(180 * density); n++) {
      const k = Math.floor(rnd() * ptsStage.length);
      const s = MAIN[ptsStage[k]];
      const side = rnd() > 0.5 ? 1 : -1;
      const p = lat(s, side * (s.halfWidth + 0.8 + rnd() * 2.5));
      const sz = 0.12 + rnd() * 0.3;
      box('debris', propMat, p.x, p.y - 0.9, p.z, sz * 1.5, sz, sz, rnd() * 3, rnd() > 0.5 ? '#8e8a82' : '#6d675c');
    }
  }

  // ---------------------------------------------------------------------------------------------
  // 4. BRIDGE (stone parapets, deck slab, piers, abutments) + stream + waterfall
  // ---------------------------------------------------------------------------------------------
  {
    const seq: number[] = [];
    for (let i = brgA; i <= brgB; i += 2) seq.push(i);
    const S = (k: number): TrackSample => MAIN[seq[k]];
    const ks = seq.map((_, k) => k);
    const cum: number[] = [0];
    for (let k = 1; k < seq.length; k++) cum.push(cum[k - 1] + Math.hypot(S(k).pos.x - S(k - 1).pos.x, S(k).pos.z - S(k - 1).pos.z));
    for (const side of [-1, 1] as const) {
      // parapet (stone wall, inner/top/outer)
      const wA = ks.map((k) => lat(S(k), side * (S(k).halfWidth + 0.05), 0));
      const wB = ks.map((k) => lat(S(k), side * (S(k).halfWidth + 0.05), 1.05));
      const wC = ks.map((k) => lat(S(k), side * (S(k).halfWidth + 0.65), 1.05));
      const wD = ks.map((k) => lat(S(k), side * (S(k).halfWidth + 0.65), -0.9));
      addStatic(strip(`rally_brg_in_${side}`, wA, wB, (k) => [0, cum[k] / 2], (k) => [1, cum[k] / 2], scene, undefined, false), stoneMat);
      addStatic(strip(`rally_brg_top_${side}`, wB, wC, (k) => [0, cum[k] / 2], (k) => [0.3, cum[k] / 2], scene, undefined, false), stoneMat);
      addStatic(strip(`rally_brg_out_${side}`, wC, wD, (k) => [0, cum[k] / 2], (k) => [1, cum[k] / 2], scene, undefined, false), stoneMat);
    }
    // underside slab
    addStatic(
      strip('rally_brg_under', ks.map((k) => lat(S(k), -S(k).halfWidth - 0.65, -0.9)), ks.map((k) => lat(S(k), S(k).halfWidth + 0.65, -0.9)), (k) => [0, cum[k] / 4], (k) => [1, cum[k] / 4], scene, undefined, false),
      concreteMat,
    );
    addStatic(strip('rally_brg_under2', ks.map((k) => lat(S(k), -S(k).halfWidth - 0.65, -0.9)), ks.map((k) => lat(S(k), S(k).halfWidth + 0.65, -0.9)), (k) => [0, 0], (k) => [1, 0], scene, undefined, false), concreteMat);
    // piers + abutments down to the gorge floor
    const pierAt = (k: number, w: number): void => {
      const s = S(k);
      const floor = terrainH(s.pos.x, s.pos.z, false) - 1.5;
      const hgt = s.pos.y - 0.9 - floor;
      if (hgt < 1) return;
      const yaw = Math.atan2(s.dir.x, s.dir.z);
      for (const side of [-1, 1]) {
        const p = lat(s, side * (s.halfWidth - 0.4));
        const b = MeshBuilder.CreateBox('pier', { width: w, height: hgt, depth: 2.2 }, scene);
        b.position.set(p.x, floor + hgt / 2, p.z);
        b.rotation.y = yaw;
        addStatic(b, stoneMat);
      }
    };
    pierAt(Math.floor(seq.length * 0.5), 2.2);
    pierAt(0, 3.0);
    pierAt(seq.length - 1, 3.0);
    // stream at the bottom of the gorge, flowing along the bridge's lateral axis
    {
      const pts: V3[] = [];
      for (let t = -150; t <= 150; t += 10) {
        const x = brgMid.pos.x + brgMid.right.x * t + brgMid.dir.x * Math.sin(t * 0.045) * 5;
        const z = brgMid.pos.z + brgMid.right.z * t + brgMid.dir.z * Math.sin(t * 0.045) * 5;
        pts.push({ x, y: 0, z });
      }
      let y = 1e9;
      const ys = pts.map((p) => terrainH(p.x, p.z, false));
      // follow terrain but never flow uphill
      for (let i = 0; i < pts.length; i++) {
        y = Math.min(y, ys[i] + 0.5);
        pts[i].y = y;
      }
      for (let i = pts.length - 2; i >= 0; i--) pts[i].y = Math.max(pts[i].y, pts[i + 1].y);
      const A: V3[] = [];
      const B: V3[] = [];
      pts.forEach((p, i) => {
        const nx = i < pts.length - 1 ? pts[i + 1].x - p.x : p.x - pts[i - 1].x;
        const nz = i < pts.length - 1 ? pts[i + 1].z - p.z : p.z - pts[i - 1].z;
        const L = Math.hypot(nx, nz) || 1;
        const px = -nz / L;
        const pz = nx / L;
        A.push({ x: p.x + px * 3.2, y: p.y, z: p.z + pz * 3.2 });
        B.push({ x: p.x - px * 3.2, y: p.y, z: p.z - pz * 3.2 });
      });
      addStatic(strip('rally_stream', A, B, (i) => [0, i * 0.5], (i) => [1, i * 0.5], scene), waterMat);
    }
    // waterfall down the gorge wall
    {
      const a0 = brgHalf + 24;
      const x = brgMid.pos.x + brgMid.dir.x * a0 + brgMid.right.x * 14;
      const z = brgMid.pos.z + brgMid.dir.z * a0 + brgMid.right.z * 14;
      const A: V3[] = [];
      const B: V3[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = a0 - i * ((a0 - brgHalf + 2) / 12);
        const px = brgMid.pos.x + brgMid.dir.x * a + brgMid.right.x * 14;
        const pz = brgMid.pos.z + brgMid.dir.z * a + brgMid.right.z * 14;
        const y = terrainH(px, pz, false) + 0.5;
        A.push({ x: px + brgMid.right.x * 2, y, z: pz + brgMid.right.z * 2 });
        B.push({ x: px - brgMid.right.x * 2, y, z: pz - brgMid.right.z * 2 });
      }
      void x;
      void z;
      addStatic(strip('rally_waterfall', A, B, (i) => [0, i * 0.7], (i) => [1, i * 0.7], scene), waterMat);
    }
  }
  report?.(37);
  if (await check()) return null;

  // ---------------------------------------------------------------------------------------------
  // 5. TUNNEL (concrete lining, lights, stone portals with head wall)
  // ---------------------------------------------------------------------------------------------
  {
    const seq: number[] = [];
    for (let i = tunA; i <= tunB; i += 4) seq.push(i);
    const RING = 14;
    const ringAt = (s: TrackSample, rIn: number, hTop: number, t: number): V3 => {
      const th = (t / RING) * Math.PI;
      return lat(s, Math.cos(th) * rIn, Math.sin(th) * hTop);
    };
    const grid = (name: string, rows: V3[][], mat: Material, vScale: number, cumD: number[]): void => {
      const pos: number[] = [];
      const uvs: number[] = [];
      const idx: number[] = [];
      for (let r = 0; r < rows.length; r++)
        for (let c = 0; c < rows[r].length; c++) {
          pos.push(rows[r][c].x, rows[r][c].y, rows[r][c].z);
          uvs.push(c / 3, cumD[r] / vScale);
        }
      const w = rows[0].length;
      for (let r = 0; r < rows.length - 1; r++)
        for (let c = 0; c < w - 1; c++) {
          const a = r * w + c;
          idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        }
      const nrm: number[] = [];
      VertexData.ComputeNormals(pos, idx, nrm);
      const vd = new VertexData();
      vd.positions = pos;
      vd.indices = idx;
      vd.normals = nrm;
      vd.uvs = uvs;
      const m = new Mesh(name, scene);
      vd.applyToMesh(m);
      addStatic(m, mat);
    };
    const cumT: number[] = [0];
    for (let k = 1; k < seq.length; k++) cumT.push(cumT[k - 1] + Math.hypot(MAIN[seq[k]].pos.x - MAIN[seq[k - 1]].pos.x, MAIN[seq[k]].pos.z - MAIN[seq[k - 1]].pos.z));
    const rows: V3[][] = seq.map((i) => {
      const s = MAIN[i];
      const row: V3[] = [lat(s, s.halfWidth + 0.9, -3)];
      for (let t = 0; t <= RING; t++) row.push(ringAt(s, s.halfWidth + 0.9, 6.4, t));
      row.push(lat(s, -s.halfWidth - 0.9, -3));
      return row;
    });
    grid('rally_tunnel', rows, concreteMat, 6, cumT);
    // lights
    for (let k = 0; k < seq.length; k += 2) {
      const s = MAIN[seq[k]];
      for (const side of [-1, 1]) {
        const p = lat(s, side * (s.halfWidth - 1.6), 4.5);
        const g = MeshBuilder.CreateBox('tl', { width: 0.3, height: 0.12, depth: 1.2 }, scene);
        g.position.set(p.x, p.y, p.z);
        g.rotation.y = Math.atan2(s.dir.x, s.dir.z);
        addStatic(g, glowWarm);
      }
    }
    // portals + deep stone collar connecting portal rim into the mountain slope
    for (const end of [0, 1]) {
      const s = MAIN[end ? tunB : tunA];
      const sIn = MAIN[end ? tunB - 10 : tunA + 10];
      const rIn = s.halfWidth + 0.9;
      const inner: V3[] = [];
      const outer: V3[] = [];
      const hoodIn: V3[] = [];
      for (let t = 0; t <= RING; t++) {
        const th = (t / RING) * Math.PI;
        inner.push(ringAt(s, rIn, 6.4, t));
          // ray from the arch centre to a rectangle of half-width rIn+8.5, height 18.5
          const dx = Math.cos(th);
          const dy = Math.sin(th);
          const kx = dx !== 0 ? (rIn + 8.5) / Math.abs(dx) : 1e9;
          const ky = dy !== 0 ? 18.5 / dy : 1e9;
          const kk = Math.min(kx, ky);
          outer.push(lat(s, dx * kk, dy * kk));
          hoodIn.push(lat(sIn, dx * kk, dy * kk));
      }
      const m = strip(`rally_portal_${end}`, inner, outer, (i) => [i / 6, 0], (i) => [i / 6, 3], scene, undefined, false);
      addStatic(m, stoneMat);
      const hood = strip(`rally_portal_hood_${end}`, outer, hoodIn, (i) => [i / 6, 0], (i) => [i / 6, 3], scene, undefined, false);
      addStatic(hood, stoneMat);
    }
  }
  if (await check()) return null;

  // ---------------------------------------------------------------------------------------------
  // 6. START / FINISH
  // ---------------------------------------------------------------------------------------------
  const gantryRedMat = mkStd('rally_gantry_red', '#ff3d4d', '#ff2233');
  gantryRedMat.disableLighting = true;
  const gantryGreenMat = mkStd('rally_gantry_green', '#35e08a', '#10d070');
  gantryGreenMat.disableLighting = true;
  const finishFlashMat = mkStd('rally_flash_m', '#fff3a0', '#ffd84a', 0.25);
  finishFlashMat.disableLighting = true;
  const gantryLightMeshes: Mesh[] = [];
  const finishFlashBeams: Mesh[] = [];
  const fin = MAIN[CIRCUIT_FINISH_SAMPLE_IDX];
  const st = MAIN[F.startNode * 16];
  const arch = (name: string, s: TrackSample, text: string, bg: string, lights: boolean, beams: boolean): void => {
    const root = new TransformNode(name, scene);
    root.position.set(s.pos.x, s.pos.y, s.pos.z);
    root.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(s.dir.x, s.dir.z), 0, 0);
    ctx.nodes.push(root);
    const span = s.halfWidth + 1.2;
    const trussMat = metalMat;
    for (const sx of [-1, 1]) {
      const c = MeshBuilder.CreateBox(`${name}_post${sx}`, { width: 0.7, height: 9, depth: 0.7 }, scene);
      c.position.set(sx * span, 4.5, 0);
      c.material = trussMat;
      c.parent = root;
      c.isPickable = false;
      ctx.meshes.push(c);
    }
    const tex = makeBannerTexture(scene, text, bg, '#ffffff');
    ctx.textures.push(tex);
    const bm = new StandardMaterial(`${name}_banner`, scene);
    bm.diffuseTexture = tex;
    bm.emissiveTexture = tex;
    bm.emissiveColor = new Color3(0.5, 0.5, 0.5);
    bm.specularColor = new Color3(0, 0, 0);
    ctx.mats.push(bm);
    const bw = span * 2 + 0.8;
    const frame = MeshBuilder.CreateBox(`${name}_frame`, { width: bw, height: 2.6, depth: 0.5 }, scene);
    frame.position.set(0, 8.7, 0);
    frame.material = trussMat;
    frame.parent = root;
    frame.isPickable = false;
    ctx.meshes.push(frame);
    for (const faceDir of [-1, 1] as const) {
      const quad = createBannerSignQuad(`${name}_banner_${faceDir}`, bw - 0.1, 2.5, faceDir, scene);
      quad.position.set(0, 8.7, faceDir * 0.27);
      quad.material = bm;
      quad.parent = root;
      quad.isPickable = false;
      ctx.meshes.push(quad);
    }
    if (lights) {
      for (let i = 0; i < 5; i++) {
        const bulb = MeshBuilder.CreateSphere(`${name}_bulb${i}`, { diameter: 0.9, segments: 8 }, scene);
        bulb.position.set((i - 2) * (span * 0.4), 6.9, -0.4);
        bulb.material = gantryRedMat;
        bulb.parent = root;
        ctx.meshes.push(bulb);
        gantryLightMeshes.push(bulb);
      }
    }
    if (beams) {
      for (const sx of [-1, 1]) {
        const beam = MeshBuilder.CreateCylinder(`${name}_beam${sx}`, { height: 14, diameterTop: 0.4, diameterBottom: 4.2, tessellation: 12 }, scene);
        beam.position.set(sx * (s.halfWidth + 0.5), 4.2, 1.5);
        beam.rotation.z = sx * 0.3;
        beam.material = finishFlashMat;
        beam.parent = root;
        beam.setEnabled(false);
        ctx.meshes.push(beam);
        finishFlashBeams.push(beam);
      }
    }
  };
  arch('rally_start_arch', st, 'START  -  MOUNTAIN DESCENT', '#1d3b57', true, false);
  arch('rally_finish_arch', fin, 'FINISH  -  VALLEY', '#1a1a1a', false, true);
  {
    // checkered line
    const mkp = (s: TrackSample, l: number, f: number): V3 => ({ x: s.pos.x + s.right.x * l + s.dir.x * f, y: s.pos.y + 0.04, z: s.pos.z + s.right.z * l + s.dir.z * f });
    const fm = new StandardMaterial('rally_fin_m', scene);
    fm.diffuseTexture = checkerTex;
    fm.emissiveColor = new Color3(0.25, 0.25, 0.25);
    fm.specularColor = new Color3(0.05, 0.05, 0.05);
    fm.zOffset = -3;
    ctx.mats.push(fm);
    const m = strip('rally_fin_line', [mkp(fin, -fin.halfWidth, -1.4), mkp(fin, -fin.halfWidth, 1.4)], [mkp(fin, fin.halfWidth, -1.4), mkp(fin, fin.halfWidth, 1.4)], (i) => [0, i], (i) => [4, i], scene);
    if (m) {
      m.material = fm;
      m.isPickable = false;
      m.freezeWorldMatrix();
      ctx.meshes.push(m);
    }
    // start grid boxes
    for (let k = 0; k < 8; k++) {
      const gs = getStartGridSlot(k);
      box('grid', propMat, gs.pos.x + Math.sin(gs.yaw) * -2.2, gs.pos.y - 0.06, gs.pos.z + Math.cos(gs.yaw) * -2.2, 3.0, 0.03, 0.2, gs.yaw, '#f1efe8');
    }
  }
  report?.(40);
  if (await check()) return null;

  // ---------------------------------------------------------------------------------------------
  // 7. SIGNS, TYRE STACKS, TAPE, SPECTATORS, MARSHALS, HUTS
  // ---------------------------------------------------------------------------------------------
  const signQuad = (x: number, y: number, z: number, yaw: number, cell: number, w: number, h: number): void => {
    const u0 = cell * 0.25;
    const hw = w * 0.5;
    const hh = h * 0.5;
    // Facing -Z in local space: in RH coordinates +hw is viewer's LEFT and -hw is viewer's RIGHT.
    const vd = new VertexData();
    vd.positions = [hw, -hh, 0, -hw, -hh, 0, -hw, hh, 0, hw, hh, 0];
    vd.uvs = [u0, 0.5, u0 + 0.25, 0.5, u0 + 0.25, 1, u0, 1];
    vd.indices = [0, 1, 2, 0, 2, 3];
    vd.normals = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1];
    const p = new Mesh('sg', scene);
    vd.applyToMesh(p);
    p.position.set(x - Math.sin(yaw) * 0.035, y, z - Math.cos(yaw) * 0.035);
    p.rotation.y = yaw;
    tint(p, '#ffffff');
    addTo('sign', signMat, p, propLod);
    // Solid metal backing plate so chevrons are never seen backwards from behind switchbacks
    box('sign_back', propMat, x, y - hh, z, w, h, 0.05, yaw, '#7a7e82');
  };
  {
    let lastSign = -999;
    for (let j = 10; j < stage.length - 10; j += 1) {
      const gi = stage[j];
      if (gi >= tunA - 40 && gi <= tunB + 40) continue;
      const s = MAIN[gi];
      const tight = rad[j] < 48;
      const sgn = turnSign(j);
      // tyre stacks on the outside of tight corners
      if (tight && j % 7 === 0) {
        const outer = -sgn;
        const p = lat(s, outer * (s.halfWidth + 1.1));
        for (let n = 0; n < 3; n++) {
          cyl('tyre', propMat, p.x, p.y - 0.45 + n * 0.3, p.z, 0.95, 0.3, n === 1 ? '#e9e9e4' : '#1b1b1b', 10);
        }
      }
      // chevron boards at the apex area of tight corners (angled back toward oncoming drivers)
      if (tight && j % 15 === 0) {
        const outer = -sgn;
        const p = lat(s, outer * (s.halfWidth + 2.2));
        cyl('signpost', propMat, p.x, p.y - 0.6, p.z, 0.1, 2.3, '#6e7277', 6);
        const fx = s.dir.x * 0.72 + outer * s.right.x * 0.69;
        const fz = s.dir.z * 0.72 + outer * s.right.z * 0.69;
        const yaw = Math.atan2(fx, fz);
        signQuad(p.x, p.y + 1.7, p.z, yaw, sgn > 0 ? 1 : 0, 1.4, 1.4);
      }
      // advance warning triangle + danger sign 70 m before a tight corner
      if (!tight && rad[Math.min(stage.length - 1, j + 40)] < 48 && j - lastSign > 80) {
        lastSign = j;
        const side = 1;
        const p = lat(s, side * (s.halfWidth + 2.0));
        cyl('signpost', propMat, p.x, p.y - 0.6, p.z, 0.1, 2.4, '#6e7277', 6);
        signQuad(p.x, p.y + 1.8, p.z, Math.atan2(s.dir.x, s.dir.z), 2, 1.3, 1.3);
      }
    }
    // rally banner boards near spectator points
    // spectators + tape + marshals
    const crowd = (node: number, side: number, n: number): void => {
      const gi = (node * 16) % N;
      const s = MAIN[gi];
      for (let i = 0; i < n; i++) {
        const f = (i - n / 2) * 1.6 + (rnd() - 0.5);
        const l = side * (s.halfWidth + 4.5 + rnd() * 5);
        const x = s.pos.x + s.right.x * l + s.dir.x * f;
        const z = s.pos.z + s.right.z * l + s.dir.z * f;
        const y = terrainH(x, z, true) - 0.1;
        const cols = ['#c0392b', '#2e6fb0', '#e8c13b', '#2c8a52', '#d9d9d4', '#e07b2a', '#6a4aa0'];
        cyl('spec', propMat, x, y, z, 0.5, 1.15, cols[Math.floor(rnd() * cols.length)], 6);
        sph('spec_h', propMat, x, y + 1.35, z, 0.38, 1, '#e0b896');
      }
      // safety tape on posts between crowd and road
      const A: V3[] = [];
      const B: V3[] = [];
      for (let q = -12; q <= 12; q++) {
        const ss = MAIN[(gi + q * 6 + N) % N];
        A.push(lat(ss, side * (ss.halfWidth + 2.6), 0.9));
        B.push(lat(ss, side * (ss.halfWidth + 2.6), 1.15));
        if (q % 3 === 0) cyl('tapepost', propMat, A[A.length - 1].x, A[A.length - 1].y - 0.9, A[A.length - 1].z, 0.08, 1.3, '#d9d9d4', 5);
      }
      addStatic(strip(`rally_tape_${node}_${side}`, A, B, (i) => [0, i], (i) => [1, i], scene, undefined, false), tapeMat);
    };
    for (const nd of [8, 80, 100, 120, 138, 178, 230, 262, 330]) crowd(nd, nd % 2 === 0 ? 1 : -1, 9);
    crowd(F.finishNode - 6, 1, 14);
    crowd(F.finishNode - 6, -1, 14);
    crowd(F.startNode + 5, 1, 12);
    crowd(F.startNode + 5, -1, 10);
    // marshal posts: orange tent + 2 marshals
    for (const nd of [60, 134, F.blindNode - 4, 316, 336]) {
      const s = MAIN[(nd * 16) % N];
      const side = nd % 2 === 0 ? -1 : 1;
      const p = lat(s, side * (s.halfWidth + 6.5));
      const y = terrainH(p.x, p.z, true);
      box('tent', propMat, p.x, y, p.z, 2.6, 1.8, 2.6, 0, '#e8e5dc');
      const roof = MeshBuilder.CreateCylinder('tr', { height: 1.2, diameterBottom: 4.2, diameterTop: 0.2, tessellation: 4 }, scene);
      roof.position.set(p.x, y + 2.4, p.z);
      roof.rotation.y = Math.PI / 4;
      tint(roof, '#d85a1f');
      addTo('tent_roof', propMat, roof, propLod);
      for (const o of [-1.6, 1.6]) {
        const mx = p.x + s.dir.x * o;
        const mz = p.z + s.dir.z * o;
        cyl('marsh', propMat, mx, y, mz, 0.55, 1.15, '#ff7a1a', 6);
        sph('marsh_h', propMat, mx, y + 1.35, mz, 0.38, 1, '#e0b896');
      }
    }
    // rural huts (wood body, dark gable roof, chimney) on flat ground near the road
    const hutNodes = [18, 66, 186, 226, 268, 324];
    for (const nd of hutNodes) {
      const s = MAIN[(nd * 16) % N];
      let placed = false;
      for (const side of [1, -1]) {
        for (const off of [14, 20, 28, 38]) {
          if (placed) break;
          const p = lat(s, side * (s.halfWidth + off));
          const y0 = terrainH(p.x, p.z, false);
          const q = query(p.x, p.z, 80);
          if (!q || q.dEdge < off - 4) continue;
          const dh = Math.max(Math.abs(terrainH(p.x + 5, p.z, true) - y0), Math.abs(terrainH(p.x, p.z + 5, true) - y0));
          if (dh > 1.6) continue;
          const yaw = Math.atan2(s.right.x * side, s.right.z * side) + Math.PI;
          box('hut', woodMat, p.x, y0 - 0.4, p.z, 5.4, 3.0, 4.2, yaw, '#ffffff');
          const roof = MeshBuilder.CreateCylinder('hr', { height: 5.6, diameter: 5.2, tessellation: 3 }, scene);
          roof.rotation.z = Math.PI / 2;
          roof.rotation.y = yaw;
          roof.position.set(p.x, y0 + 3.6, p.z);
          roof.scaling.set(1, 1, 1);
          tint(roof, '#4b3f36');
          addTo('hut_roof', propMat, roof, propLod);
          box('hut_chim', propMat, p.x + 1.2, y0 + 3.2, p.z, 0.6, 2.2, 0.6, yaw, '#7a766e');
          placed = true;
        }
      }
    }
  }
  if (await check()) return null;

  // ---------------------------------------------------------------------------------------------
  // 8. TREES + ROCKS (thin instances per chunk)
  // ---------------------------------------------------------------------------------------------
  {
    // master tree: trunk + 3 stacked cones, vertex coloured
    const parts: Mesh[] = [];
    const trunk = MeshBuilder.CreateCylinder('t', { height: 3, diameter: 0.55, tessellation: 5 }, scene);
    trunk.position.y = 1.5;
    tint(trunk, '#5a4430');
    parts.push(trunk);
    const tiers: Array<[number, number, number]> = [[4.4, 5.2, 2.2], [3.6, 4.4, 5.1], [2.6, 3.8, 7.6]];
    tiers.forEach(([d, h, y], i) => {
      const c = MeshBuilder.CreateCylinder('c', { height: h, diameterBottom: d, diameterTop: 0, tessellation: detail === 0 ? 5 : 6 }, scene);
      c.position.y = y + h / 2 - 0.4;
      tint(c, i === 0 ? '#1d3a25' : i === 1 ? '#234328' : '#2a4d2e');
      parts.push(c);
    });
    const treeMaster = Mesh.MergeMeshes(parts, true, true)!;
    treeMaster.name = 'rally_tree_master';
    treeMaster.material = foliageMat;
    treeMaster.isVisible = false;
    const rk = MeshBuilder.CreateIcoSphere('rock_master', { radius: 1, subdivisions: 1, flat: true }, scene);
    tint(rk, '#ffffff');
    rk.material = rockMat;
    rk.isVisible = false;

    interface Inst { m: number[]; c: number[] }
    const bins = new Map<string, Inst>();
    const add = (kind: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, shade: number, tintRGB: [number, number, number] = [1, 1, 1]): void => {
      const k = `${kind}|${Math.floor(x / CHUNK)}|${Math.floor(z / CHUNK)}`;
      let b = bins.get(k);
      if (!b) bins.set(k, (b = { m: [], c: [] }));
      const mat = Matrix.Compose(new Vector3(sx, sy, sz), Quaternion.FromEulerAngles(0, yaw, 0), new Vector3(x, y, z));
      b.m.push(...mat.toArray());
      b.c.push(tintRGB[0] * shade, tintRGB[1] * shade, tintRGB[2] * shade, 1);
    };
    const maxTrees =
      quality === 'low'
        ? ctx.isMobile
          ? 420
          : 680
        : ctx.isMobile
          ? quality === 'medium'
            ? 880
            : 1250
          : quality === 'medium'
            ? 2100
            : 3400;
    let nTrees = 0;
    const anchors = ptsStage.length;
    const perAnchor = Math.max(1, Math.round((maxTrees / (anchors / 7)) / 2));
    for (let k = 3; k < anchors && nTrees < maxTrees; k += 7) {
      const s = MAIN[ptsStage[k]];
      if (ptsStage[k] >= tunA - 20 && ptsStage[k] <= tunB + 20) continue;
      for (const side of [-1, 1]) {
        for (let n = 0; n < perAnchor; n++) {
          const off = F.hairpins ? 6.5 + Math.pow(rnd(), 1.6) * 110 : 10;
          const jitter = (rnd() - 0.5) * 24;
          const x = s.pos.x + s.right.x * side * (s.halfWidth + off) + s.dir.x * jitter;
          const z = s.pos.z + s.right.z * side * (s.halfWidth + off) + s.dir.z * jitter;
          const q = query(x, z, 60);
          if (!q || q.dEdge < 6.5) continue;
          const y = terrainH(x, z, true);
          if (y > 500 + (rnd() - 0.5) * 60) continue; // above the tree line
          // skip cliffs
          const gx = terrainH(x + 4, z, true) - terrainH(x - 4, z, true);
          const gz = terrainH(x, z + 4, true) - terrainH(x, z - 4, true);
          if (Math.hypot(gx, gz) / 8 > 1.1) continue;
          const sc = 0.8 + rnd() * 1.1;
          const dark = rnd() > 0.45;
          add('tree', x, y - 0.3, z, sc * (0.85 + rnd() * 0.3), sc * (0.9 + rnd() * 0.5), sc * (0.85 + rnd() * 0.3), rnd() * 6.28, 0.7 + rnd() * 0.35, dark ? [0.85, 1, 0.9] : [1.05, 1.05, 0.9]);
          nTrees++;
        }
      }
    }
    // boulders and cliff blocks (kept safely outside carriageway, tunnel portals, and bridge)
    const maxRocks = Math.round((isCompact ? 260 : 480) * density);
    for (let n = 0; n < maxRocks; n++) {
      const k = Math.floor(rnd() * anchors);
      const gi = ptsStage[k];
      if ((gi >= tunA - 18 && gi <= tunB + 18) || (gi >= brgA - 6 && gi <= brgB + 6)) continue;
      const s = MAIN[gi];
      const side = rnd() > 0.5 ? 1 : -1;
      const off = 4.2 + Math.pow(rnd(), 1.8) * 45;
      const x = s.pos.x + s.right.x * side * (s.halfWidth + off);
      const z = s.pos.z + s.right.z * side * (s.halfWidth + off);
      const q = query(x, z, 60);
      const big = rnd() > 0.82;
      const sz = big ? 3 + rnd() * 5 : 0.5 + rnd() * 1.6;
      const sx = sz * (0.9 + rnd() * 0.6);
      const sy = sz * (0.6 + rnd() * 0.6);
      const szz = sz * (0.9 + rnd() * 0.6);
      const maxHorizR = Math.max(sx, szz);
      if (!q || q.dEdge < maxHorizR + 1.4 || (q.si >= tunA - 18 && q.si <= tunB + 18)) continue;
      const y = terrainH(x, z, true);
      add('rock', x, y + sz * 0.15, z, sx, sy, szz, rnd() * 6.28, 0.75 + rnd() * 0.4);
    }
    // Collidable road rock obstacles (matches CIRCUIT_OBSTACLES in rallyMap.ts)
    for (let i = 0; i < CIRCUIT_OBSTACLES.length; i++) {
      const obs = CIRCUIT_OBSTACLES[i];
      if (obs.kind !== 'rock_boulder') continue;
      const yaw = (i * 1.7) % 6.28;
      add('road_rock', obs.pos.x, obs.pos.y + obs.radius * 0.36, obs.pos.z, obs.radius, obs.radius * 0.78, obs.radius, yaw, 0.86);
    }
    const srcOf = (m: Mesh) => ({
      p: m.getVerticesData(VertexBuffer.PositionKind)!,
      n: m.getVerticesData(VertexBuffer.NormalKind)!,
      u: m.getVerticesData(VertexBuffer.UVKind),
      c: m.getVerticesData(VertexBuffer.ColorKind),
      i: m.getIndices()!,
    });
    const srcTree = srcOf(treeMaster);
    const srcRock = srcOf(rk);
    for (const [key, b] of bins) {
      const kind = key.split('|')[0];
      const src = kind === 'tree' ? srcTree : srcRock;
      const cnt = b.m.length / 16;
      const vn = src.p.length / 3;
      const P = new Float32Array(cnt * vn * 3);
      const Nn = new Float32Array(cnt * vn * 3);
      const U = new Float32Array(cnt * vn * 2);
      const C = new Float32Array(cnt * vn * 4);
      const I = new Uint32Array(cnt * src.i.length);
      const mt = new Matrix();
      const v = new Vector3();
      const nv = new Vector3();
      for (let t = 0; t < cnt; t++) {
        Matrix.FromArrayToRef(b.m, t * 16, mt);
        for (let q = 0; q < vn; q++) {
          v.set(src.p[q * 3], src.p[q * 3 + 1], src.p[q * 3 + 2]);
          Vector3.TransformCoordinatesToRef(v, mt, v);
          const o = (t * vn + q) * 3;
          P[o] = v.x; P[o + 1] = v.y; P[o + 2] = v.z;
          nv.set(src.n[q * 3], src.n[q * 3 + 1], src.n[q * 3 + 2]);
          Vector3.TransformNormalToRef(nv, mt, nv);
          nv.normalize();
          Nn[o] = nv.x; Nn[o + 1] = nv.y; Nn[o + 2] = nv.z;
          if (src.u) { U[(t * vn + q) * 2] = src.u[q * 2]; U[(t * vn + q) * 2 + 1] = src.u[q * 2 + 1]; }
          const co = (t * vn + q) * 4;
          const sh = b.c[t * 4];
          const sg = b.c[t * 4 + 1];
          const sb = b.c[t * 4 + 2];
          C[co] = (src.c ? src.c[q * 4] : 1) * sh;
          C[co + 1] = (src.c ? src.c[q * 4 + 1] : 1) * sg;
          C[co + 2] = (src.c ? src.c[q * 4 + 2] : 1) * sb;
          C[co + 3] = 1;
        }
        for (let q = 0; q < src.i.length; q++) I[t * src.i.length + q] = src.i[q] + t * vn;
      }
      const vd = new VertexData();
      vd.positions = P;
      vd.normals = Nn;
      vd.uvs = U;
      vd.colors = C;
      vd.indices = I;
      const mesh = new Mesh(`rally_${key}`, scene);
      vd.applyToMesh(mesh);
      mesh.material = kind === 'tree' ? foliageMat : rockMat;
      mesh.isPickable = false;
      mesh.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
      mesh.addLODLevel(
        kind === 'tree'
          ? propLod + (isCompact ? 55 : 110)
          : kind === 'road_rock'
            ? Math.max(propLod + 180, 520)
            : propLod + (isCompact ? 20 : 35),
        null,
      );
      mesh.freezeWorldMatrix();
      ctx.meshes.push(mesh);
      if (await check()) {
        treeMaster.dispose();
        rk.dispose();
        return null;
      }
    }
    treeMaster.dispose();
    rk.dispose();
  }
  report?.(44);

  // ---------------------------------------------------------------------------------------------
  // 9. CLOUDS (partly cloudy sky)
  // ---------------------------------------------------------------------------------------------
  {
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const n = Math.round((isCompact ? 14 : 26) * density);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 2800;
      const z = cz + (rnd() - 0.5) * 3200;
      const y = i % 3 === 0 ? 120 + rnd() * 260 : 640 + rnd() * 220;
      const parts = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < parts; k++) {
        const s = MeshBuilder.CreateSphere('cl', { diameter: 50 + rnd() * 50, segments: 5 }, scene);
        s.scaling.y = 0.32;
        s.position.set(x + (k - parts / 2) * 34 + (rnd() - 0.5) * 12, y + rnd() * 8, z + (rnd() - 0.5) * 30);
        tint(s, '#ffffff');
        addTo('cloud', cloudMat, s, 0);
      }
    }
  }

  // ---------------------------------------------------------------------------------------------
  // 10. MERGE
  // ---------------------------------------------------------------------------------------------
  const groupCount = Math.max(1, groups.size);
  let groupIdx = 0;
  for (const [k, g] of groups) {
    for (const m of g.items) m.computeWorldMatrix(true);
    const merged = g.items.length === 1 ? g.items[0] : Mesh.MergeMeshes(g.items, true, true);
    if (!merged) continue;
    merged.name = `rally_${k.replace(/\|/g, '_')}`;
    merged.isPickable = false;
    merged.material = g.mat;
    merged.receiveShadows = false;
    merged.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
    if (g.lod > 0) merged.addLODLevel(g.lod, null);
    merged.freezeWorldMatrix();
    ctx.meshes.push(merged);
    groupIdx++;
    if (groupIdx % 4 === 0) {
      report?.(44 + Math.round((groupIdx / groupCount) * 4));
      if (await check()) return null;
    }
  }
  void sOfStage;
  void CIRCUIT_ALT_SAMPLES;

  return {
    boostTex,
    boostPadMeshes: [],
    gantryLightMeshes,
    gantryRedMat,
    gantryGreenMat,
    finishFlashMat,
    finishFlashBeams,
    turbineRotors: [],
  };
}

function createBannerSignQuad(
  name: string,
  width: number,
  height: number,
  facing: -1 | 1,
  scene: Scene,
): Mesh {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const lx = facing < 0 ? hw : -hw;
  const rx = facing < 0 ? -hw : hw;
  const positions = [lx, -hh, 0, rx, -hh, 0, rx, hh, 0, lx, hh, 0];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const indices = [0, 1, 2, 0, 2, 3];
  const normals = [0, 0, facing, 0, 0, facing, 0, 0, facing, 0, 0, facing];
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}
