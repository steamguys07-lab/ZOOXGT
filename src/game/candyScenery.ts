/**
 * Candy World — static scenery builder (road, curbs, barriers, tunnels, donut gates, props, hills…).
 *
 * Performance strategy (mid-range Android):
 *  - Everything static is created from primitives, tinted with vertex colours and MERGED per
 *    (material x 220 m spatial chunk) -> a few dozen draw calls, frustum-culled per chunk.
 *  - Merged prop chunks get a LOD level (null) so they vanish beyond `propLodDist`.
 *  - Textures are <= 512 px procedural canvases, no extra lights, no per-frame work except
 *    boost-pad scrolling and a handful of rotating decorative wheels.
 *  - Quality scales prop density / tessellation.
 */
import {
  Color3,
  DynamicTexture,
  Material,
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
  CIRCUIT_ALT_SPLIT_MAIN_IDX,
  CIRCUIT_BOOST_PADS,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_FORK_CONNECTORS,
  CIRCUIT_FORK_SPLIT_SIDE,
  CIRCUIT_MUD_ZONES,
  CIRCUIT_RAMPS,
  CIRCUIT_SAMPLES,
  TrackSample,
  getStartGridSlot,
  isForkJunctionOpen,
} from '../shared/candyMap.ts';
import type { GraphicsQuality } from '../shared/types.ts';
import {
  candyRng,
  makeBannerTexture,
  makeBiscuitTexture,
  makeCaramelTexture,
  makeCakeLayersTexture,
  makeCandyBoostTexture,
  makeCandyCheckerTexture,
  makeCandyRampTexture,
  makeChevronTexture,
  makeChocolateRoadTexture,
  makeCurbTexture,
  makeFrostingGroundTexture,
  makeSwirlTexture,
  makeWaffleTexture,
} from './candyTextures.ts';

export interface CandySceneryCtx {
  scene: Scene;
  quality: GraphicsQuality;
  isLow: boolean;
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
    opts: {
      hex?: string;
      tex?: DynamicTexture;
      metallic?: number;
      roughness?: number;
      alpha?: number;
      backFaceCulling?: boolean;
    },
  ) => StandardMaterial | PBRMaterial;
  checkpoint?: () => Promise<boolean>;
  onProgress?: (pct: number) => void;
}

export interface CandySceneryHooks {
  boostTex: DynamicTexture;
  boostPadMeshes: Mesh[];
  gantryLightMeshes: Mesh[];
  gantryRedMat: StandardMaterial;
  gantryGreenMat: StandardMaterial;
  finishFlashMat: StandardMaterial;
  finishFlashBeams: Mesh[];
  turbineRotors: TransformNode[];
}

// ---------------------------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------------------------
const C = {
  pink: '#ff7eb6',
  hot: '#ff3d6e',
  mint: '#7fe3c1',
  lemon: '#ffe27a',
  sky: '#79c8ff',
  grape: '#b58cff',
  orange: '#ffa45c',
  cream: '#fff4e0',
  choc: '#6b3f26',
  dchoc: '#3f2418',
  caramel: '#d28a3a',
  white: '#ffffff',
  lime: '#b7f06a',
  biscuit: '#e0b070',
  strawberry: '#ff5a8a',
};
const PASTELS = [C.pink, C.mint, C.lemon, C.sky, C.grape, C.orange, C.lime, C.strawberry];
const GROUND_Y = -0.6;
const CHUNK = 220;

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------
type V3 = { x: number; y: number; z: number };

function hexToRgb(hex: string): [number, number, number] {
  const c = Color3.FromHexString(hex);
  return [c.r, c.g, c.b];
}

function tint(m: Mesh, hex: string): Mesh {
  const n = m.getTotalVertices();
  const [r, g, b] = hexToRgb(hex);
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

/** Generic triangle strip between two polylines A (first) and B (second). Auto-oriented to `hint`. */
function strip(
  name: string,
  A: V3[],
  B: V3[],
  uvA: (i: number) => [number, number],
  uvB: (i: number) => [number, number],
  hint: V3,
  scene: Scene,
  skip?: (i: number) => boolean,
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
  if (idx.length === 0) return null;
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, idx, normals);
  let dot = 0;
  for (let i = 0; i < normals.length; i += 3) {
    dot += normals[i] * hint.x + normals[i + 1] * hint.y + normals[i + 2] * hint.z;
  }
  if (dot < 0) {
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
    normals.length = 0;
    VertexData.ComputeNormals(positions, idx, normals);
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

function lat(s: TrackSample, l: number, dy = 0): V3 {
  return { x: s.pos.x + s.right.x * l, y: s.pos.y + dy, z: s.pos.z + s.right.z * l };
}

// ---------------------------------------------------------------------------------------------
// Main async builder (yields to rAF between heavy sections)
// ---------------------------------------------------------------------------------------------
export async function buildCandySceneryAsync(ctx: CandySceneryCtx): Promise<CandySceneryHooks | null> {
  const { scene, quality, isLow, isWet } = ctx;
  const check = ctx.checkpoint ?? (async () => false);
  const report = ctx.onProgress;
  const detail = quality === 'low' ? 0 : quality === 'medium' ? 1 : 2;
  const density = quality === 'low' ? 0.5 : quality === 'medium' ? 0.75 : 1;
  const MAIN = CIRCUIT_SAMPLES;
  const ALT = CIRCUIT_ALT_SAMPLES;
  const N = MAIN.length;
  const totalLen = MAIN[N - 1].s + Math.hypot(MAIN[0].pos.x - MAIN[N - 1].pos.x, MAIN[0].pos.z - MAIN[N - 1].pos.z);
  const rnd = candyRng(20260607);

  // ---- textures ---------------------------------------------------------------------------
  const roadTex = makeChocolateRoadTexture(scene);
  const curbTex = makeCurbTexture(scene);
  const biscuitTex = makeBiscuitTexture(scene);
  const groundTex = makeFrostingGroundTexture(scene);
  groundTex.uScale = 64;
  groundTex.vScale = 64;
  const cakeTex = makeCakeLayersTexture(scene);
  const waffleTex = makeWaffleTexture(scene);
  const checkerTex = makeCandyCheckerTexture(scene);
  const boostTex = makeCandyBoostTexture(scene);
  const rampTex = makeCandyRampTexture(scene);
  const swirlTex = makeSwirlTexture(scene);
  const caramelTex = makeCaramelTexture(scene);
  const chevronTex = makeChevronTexture(scene);
  ctx.textures.push(
    roadTex, curbTex, biscuitTex, groundTex, cakeTex, waffleTex, checkerTex, boostTex, rampTex, swirlTex, chevronTex, caramelTex,
  );

  // ---- materials --------------------------------------------------------------------------
  const roadMat = ctx.makeSurfaceMat('candy_road_m', {
    tex: roadTex,
    metallic: ctx.weather === 'storm' ? 0.3 : isWet ? 0.22 : 0.04,
    roughness: ctx.weather === 'storm' ? 0.16 : isWet ? 0.22 : 0.58,
  });
  const roadAltMat = ctx.makeSurfaceMat('candy_road_alt_m', {
    tex: roadTex,
    metallic: ctx.weather === 'storm' ? 0.3 : isWet ? 0.22 : 0.04,
    roughness: ctx.weather === 'storm' ? 0.16 : isWet ? 0.22 : 0.58,
  });
  roadAltMat.zOffset = -1;
  const curbMat = ctx.makeSurfaceMat('candy_curb_m', { tex: curbTex, metallic: 0.02, roughness: 0.3 });
  curbMat.zOffset = -3;
  const vergeMat = ctx.makeSurfaceMat('candy_verge_m', { tex: biscuitTex, metallic: 0.0, roughness: 0.9 });
  vergeMat.zOffset = -2;
  const groundMat = ctx.makeSurfaceMat('candy_ground_m', { tex: groundTex, metallic: 0.0, roughness: 0.86 });
  const cakeMat = ctx.makeSurfaceMat('candy_cake_m', {
    tex: cakeTex,
    metallic: 0.0,
    roughness: 0.55,
    backFaceCulling: false,
  });
  const barrierMat = ctx.makeSurfaceMat('candy_barrier_m', { tex: curbTex, metallic: 0.02, roughness: 0.28 });
  const waffleMat = ctx.makeSurfaceMat('candy_waffle_m', {
    tex: waffleTex,
    metallic: 0.0,
    roughness: 0.7,
    backFaceCulling: false,
  });
  const propMat = ctx.makeSurfaceMat('candy_prop_m', { hex: '#ffffff', metallic: 0.0, roughness: 0.34 });
  const swirlMat = ctx.makeSurfaceMat('candy_swirl_m', { tex: swirlTex, hex: '#ffffff', metallic: 0.0, roughness: 0.3 });
  const chocMat = ctx.makeSurfaceMat('candy_choc_water_m', {
    hex: '#3b2012',
    metallic: 0.12,
    roughness: 0.07,
  });
  const caramelMat = ctx.makeSurfaceMat('candy_caramel_m', { tex: caramelTex, metallic: 0.1, roughness: 0.12 });
  caramelMat.zOffset = -4;

  const mkStd = (name: string, diffuse: string, emissive: string, alpha = 1): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = Color3.FromHexString(diffuse);
    m.emissiveColor = Color3.FromHexString(emissive);
    m.specularColor = new Color3(0.1, 0.1, 0.1);
    if (alpha < 1) m.alpha = alpha;
    ctx.mats.push(m);
    return m;
  };
  const glowWarm = mkStd('candy_glow_warm', '#fff0b0', '#ffe9a0');
  glowWarm.disableLighting = true;
  const glowPink = mkStd('candy_glow_pink', '#ff9ad2', '#ff7ac0');
  glowPink.disableLighting = true;
  const glowCyan = mkStd('candy_glow_cyan', '#8ae8ff', '#5ad8ff');
  glowCyan.disableLighting = true;
  const rainbowMat = new StandardMaterial('candy_rainbow_m', scene);
  rainbowMat.diffuseColor = Color3.White();
  rainbowMat.emissiveColor = Color3.White();
  rainbowMat.disableLighting = true;
  rainbowMat.fogEnabled = false;
  rainbowMat.alpha = 0.78;
  ctx.mats.push(rainbowMat);

  // ---- merge groups -----------------------------------------------------------------------
  const groups = new Map<string, { mat: Material; items: Mesh[]; lod: number }>();
  const addTo = (
    key: string,
    mat: Material,
    m: Mesh,
    lod: number,
    chunk: boolean | { x: number; z: number } = true,
  ): void => {
    const cp = typeof chunk === 'object' ? chunk : chunk ? m.position : { x: 0, z: 0 };
    const cx = Math.floor(cp.x / CHUNK);
    const cz = Math.floor(cp.z / CHUNK);
    const k = `${key}|${Math.round(lod)}|${cx}|${cz}`;
    let g = groups.get(k);
    if (!g) {
      g = { mat, items: [], lod };
      groups.set(k, g);
    }
    m.material = mat;
    g.items.push(m);
  };
  const propLod = ctx.propLodDist;
  const structLod = ctx.structLodDist;

  /** Add a world-space (already positioned) mesh that must not be merged by position (roads, etc.). */
  const addStatic = (m: Mesh | null, mat: Material, opts: { receive?: boolean } = {}): void => {
    if (!m) return;
    m.material = mat;
    m.receiveShadows = !!opts.receive && quality !== 'low';
    m.isPickable = false;
    m.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
    m.freezeWorldMatrix();
    ctx.meshes.push(m);
  };

  // ---- clearance grid (distance to nearest road edge) -------------------------------------
  const CELL = 40;
  const grid = new Map<string, { x: number; z: number; hw: number }[]>();
  const gk = (cx: number, cz: number): string => `${cx},${cz}`;
  const addGrid = (arr: TrackSample[], step: number): void => {
    for (let i = 0; i < arr.length; i += step) {
      const s = arr[i];
      const k = gk(Math.floor(s.pos.x / CELL), Math.floor(s.pos.z / CELL));
      let l = grid.get(k);
      if (!l) {
        l = [];
        grid.set(k, l);
      }
      l.push({ x: s.pos.x, z: s.pos.z, hw: s.halfWidth });
    }
  };
  // denser samples so the 7.8 m spacing does not leave holes in the test
  const dense = (arr: TrackSample[], closed: boolean): TrackSample[] => {
    const out: TrackSample[] = [];
    const n = arr.length;
    const lim = closed ? n : n - 1;
    for (let i = 0; i < lim; i++) {
      const a = arr[i];
      const b = arr[(i + 1) % n];
      for (const t of [0, 0.5]) {
        out.push({
          ...a,
          pos: { x: a.pos.x + (b.pos.x - a.pos.x) * t, y: a.pos.y, z: a.pos.z + (b.pos.z - a.pos.z) * t },
        });
      }
    }
    return out;
  };
  addGrid(dense(MAIN, true), 1);
  addGrid(dense(ALT, false), 1);
  const clearance = (x: number, z: number): number => {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = 1e9;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const l = grid.get(gk(cx + dx, cz + dz));
        if (!l) continue;
        for (const p of l) {
          const d = Math.hypot(p.x - x, p.z - z) - p.hw;
          if (d < best) best = d;
        }
      }
    }
    return best;
  };

  // ============================================================================================
  // 1. GROUND
  // ============================================================================================
  const ground = MeshBuilder.CreateGround('candy_ground', { width: 3400, height: 3400, subdivisions: 1 }, scene);
  ground.position.set(180, GROUND_Y, 80);
  ground.material = groundMat;
  ground.receiveShadows = quality !== 'low';
  ground.isPickable = false;
  ground.freezeWorldMatrix();
  ctx.meshes.push(ground);
  report?.(22);
  if (await check()) return null;

  // ============================================================================================
  // 2. ROAD SURFACES (main loop + shortcut branch)
  // ============================================================================================
  const buildRoadSet = (arr: TrackSample[], closed: boolean, tag: string): void => {
    const n = arr.length;
    const count = closed ? n + 1 : n;
    const S = (i: number): TrackSample => arr[i % n];
    const sOf = (i: number): number => (i === n ? (closed ? totalLen : arr[n - 1].s) : arr[i].s);
    const seq = Array.from({ length: count }, (_, i) => i);

    // asphalt (chocolate)
    const roadDy = closed ? 0.0 : 0.004;
    const A = seq.map((i) => lat(S(i), -S(i).halfWidth, roadDy));
    const B = seq.map((i) => lat(S(i), S(i).halfWidth, roadDy));
    addStatic(
      strip(`candy_road_${tag}`, A, B, (i) => [0, sOf(i) / 24], (i) => [1, sOf(i) / 24], { x: 0, y: 1, z: 0 }, scene),
      closed ? roadMat : roadAltMat,
      { receive: true },
    );

    for (const side of [-1, 1] as const) {
      const open = (i: number): boolean => isForkJunctionOpen(!closed, i % n, side);
      const openSeg = (i: number): boolean =>
        open(i) || ((closed || i + 1 < n) && open((i + 1) % n));

      // curb stripes: matches sim classification (asphaltEdge = hw-2.35 .. curbEdge = hw-1.55)
      const cA = seq.map((i) => lat(S(i), side * (S(i).halfWidth - 2.35), 0.044));
      const cB = seq.map((i) => lat(S(i), side * (S(i).halfWidth - 1.55), 0.044));
      addStatic(
        strip(`candy_curb_${tag}_${side}`, cA, cB, (i) => [0, sOf(i) / 4], (i) => [1, sOf(i) / 4], { x: 0, y: 1, z: 0 }, scene, openSeg),
        curbMat,
      );
      // biscuit verge outside the curb, strictly above road and tucked cleanly inside outer barrier edge
      const vA = seq.map((i) => lat(S(i), side * (S(i).halfWidth - 1.55), 0.022));
      const vB = seq.map((i) => lat(S(i), side * (S(i).halfWidth + 0.7), 0.022));
      addStatic(
        strip(`candy_verge_${tag}_${side}`, vA, vB, (i) => [0, sOf(i) / 6], (i) => [1, sOf(i) / 6], { x: 0, y: 1, z: 0 }, scene, openSeg),
        vergeMat,
      );

      // candy-stripe barrier (inner face, top, outer face). Skipped where the fork is open.
      const H = 0.95;
      const inner = 0.02;
      const outer = 0.72;
      const bb = seq.map((i) => lat(S(i), side * (S(i).halfWidth + inner), 0.0));
      const bt = seq.map((i) => lat(S(i), side * (S(i).halfWidth + inner), H));
      const tt = seq.map((i) => lat(S(i), side * (S(i).halfWidth + outer), H));
      const ob = seq.map((i) => lat(S(i), side * (S(i).halfWidth + outer), -0.3));
      const orient = (a: V3[], b: V3[], up: boolean, inward: boolean) =>
        orientedStrip(`candy_barrier_${tag}_${side}_${up ? 't' : inward ? 'i' : 'o'}`, a, b, arr, seq, side, up, inward, sOf, scene, openSeg);
      const bi = orient(bb, bt, false, true);
      const btop = orient(bt, tt, true, false);
      const bo = orient(tt, ob, false, false);
      addStatic(bi, barrierMat, { receive: true });
      addStatic(btop, barrierMat, { receive: true });
      addStatic(bo, barrierMat, { receive: true });

      // layered-cake embankment under elevated road so nothing hovers
      const reachOf = (s: TrackSample): number => Math.min(10, Math.max(0, (s.pos.y - GROUND_Y) * 0.85));
      const eA = seq.map((i) => lat(S(i), side * (S(i).halfWidth + outer - 0.05), -0.3));
      const eB = seq.map((i) => {
        const s = S(i);
        const r = reachOf(s);
        return { ...lat(s, side * (s.halfWidth + outer - 0.05 + r)), y: GROUND_Y - 0.4 };
      });
      const flat = (i: number): boolean => S(i).pos.y - GROUND_Y < 0.7 && S(i + 1).pos.y - GROUND_Y < 0.7;
      const emb = orientedEmbankment(`candy_embank_${tag}_${side}`, eA, eB, arr, seq, side, sOf, scene, flat, openSeg);
      addStatic(emb, cakeMat, { receive: true });
    }

    // sticky caramel zones (slow patches)
    for (const mz of CIRCUIT_MUD_ZONES) {
      if (mz.onAlt !== !closed) continue;
      const ids: number[] = [];
      for (let i = mz.startIdx; i <= Math.min(mz.endIdx, n - 1); i++) ids.push(i);
      if (ids.length < 2) continue;
      const mA = ids.map((i) => lat(arr[i], mz.minLatRatio * arr[i].halfWidth, 0.06));
      const mB = ids.map((i) => lat(arr[i], mz.maxLatRatio * arr[i].halfWidth, 0.06));
      addStatic(
        strip(`candy_caramel_${mz.id}`, mA, mB, (k) => [0, arr[ids[k]].s / 8], (k) => [1, arr[ids[k]].s / 8], { x: 0, y: 1, z: 0 }, scene),
        caramelMat,
      );
    }
  };
  buildRoadSet(MAIN, true, 'main');
  buildRoadSet(ALT, false, 'alt');

  // Fork junction connector barriers so no open gap appears at the split or merge edges
  for (let ci = 0; ci < CIRCUIT_FORK_CONNECTORS.length; ci++) {
    const seg = CIRCUIT_FORK_CONNECTORS[ci];
    const len = Math.max(0.5, seg.len);
    const tx = (seg.bx - seg.ax) / len;
    const tz = (seg.bz - seg.az) / len;
    const rx = -tz * 0.35;
    const rz = tx * 0.35;
    const ax = seg.ax - tx * 0.12;
    const az = seg.az - tz * 0.12;
    const bx = seg.bx + tx * 0.12;
    const bz = seg.bz + tz * 0.12;
    const totLen = len + 0.24;
    const H = 0.95;
    const pLB: V3 = { x: ax - rx, y: seg.ay - 0.2, z: az - rz };
    const pLT: V3 = { x: ax - rx, y: seg.ay + H, z: az - rz };
    const pRT: V3 = { x: ax + rx, y: seg.ay + H, z: az + rz };
    const pRB: V3 = { x: ax + rx, y: seg.ay - 0.2, z: az + rz };
    const qLB: V3 = { x: bx - rx, y: seg.by - 0.2, z: bz - rz };
    const qLT: V3 = { x: bx - rx, y: seg.by + H, z: bz - rz };
    const qRT: V3 = { x: bx + rx, y: seg.by + H, z: bz + rz };
    const qRB: V3 = { x: bx + rx, y: seg.by - 0.2, z: bz + rz };
    const wallParts: Mesh[] = [];
    const faces: Array<[V3[], V3[], V3]> = [
      [[pLB, qLB], [pLT, qLT], { x: -rx, y: 0, z: -rz }],
      [[pLT, qLT], [pRT, qRT], { x: 0, y: 1, z: 0 }],
      [[pRT, qRT], [pRB, qRB], { x: rx, y: 0, z: rz }],
    ];
    for (let fi = 0; fi < faces.length; fi++) {
      const [fa, fb, hint] = faces[fi];
      const fm = strip(
        `candy_fork_conn_${ci}_${fi}`,
        fa,
        fb,
        (k) => [0, k === 0 ? 0 : totLen / 3],
        (k) => [1, k === 0 ? 0 : totLen / 3],
        hint,
        scene,
      );
      if (fm) wallParts.push(fm);
    }
    if (wallParts.length > 0) {
      const merged = wallParts.length === 1 ? wallParts[0] : Mesh.MergeMeshes(wallParts, true, true);
      if (merged) {
        merged.name = `candy_fork_conn_${ci}`;
        addStatic(merged, barrierMat, { receive: true });
      }
    }
  }
  report?.(28);
  if (await check()) return null;

  // ============================================================================================
  // 3. START / FINISH, GRID, GANTRY
  // ============================================================================================
  const fin = MAIN[CIRCUIT_FINISH_SAMPLE_IDX];
  {
    const d = fin.dir;
    const mk = (l: number, f: number): V3 => ({
      x: fin.pos.x + fin.right.x * l + d.x * f,
      y: fin.pos.y + 0.056 + d.y * f,
      z: fin.pos.z + fin.right.z * l + d.z * f,
    });
    const A = [mk(-fin.halfWidth, -1.6), mk(-fin.halfWidth, 1.6)];
    const Bp = [mk(fin.halfWidth, -1.6), mk(fin.halfWidth, 1.6)];
    const finMat = new StandardMaterial('candy_finish_m', scene);
    finMat.diffuseTexture = checkerTex;
    finMat.emissiveColor = new Color3(0.28, 0.28, 0.28);
    finMat.specularColor = new Color3(0.1, 0.1, 0.1);
    finMat.zOffset = -5;
    ctx.mats.push(finMat);
    const m = strip('candy_finish_line', A, Bp, (i) => [0, i], (i) => [1, i], { x: 0, y: 1, z: 0 }, scene);
    if (m) {
      m.material = finMat;
      m.freezeWorldMatrix();
      m.isPickable = false;
      ctx.meshes.push(m);
    }
    // start grid boxes (white painted)
    const gridMat = mkStd('candy_gridline_m', '#fff6ea', '#bdb2a6');
    gridMat.zOffset = -2;
    const gridBits: Mesh[] = [];
    for (let k = 0; k < 8; k++) {
      const gs = getStartGridSlot(k);
      const yaw = gs.yaw;
      const push = (w: number, dd: number, ox: number, oz: number): void => {
        const b = MeshBuilder.CreateBox(`grid_${k}`, { width: w, height: 0.05, depth: dd }, scene);
        const cs = Math.cos(yaw);
        const sn = Math.sin(yaw);
        b.position.set(gs.pos.x + ox * cs + oz * sn, gs.pos.y - 0.04, gs.pos.z - ox * sn + oz * cs);
        b.rotation.y = yaw;
        gridBits.push(b);
      };
      push(3.0, 0.22, 0, -2.4);
      push(0.22, 1.4, -1.5, -1.8);
      push(0.22, 1.4, 1.5, -1.8);
    }
    if (gridBits.length) {
      for (const b of gridBits) b.computeWorldMatrix(true);
      const merged = Mesh.MergeMeshes(gridBits, true, true);
      if (merged) {
        merged.material = gridMat;
        merged.isPickable = false;
        merged.freezeWorldMatrix();
        ctx.meshes.push(merged);
      }
    }
  }

  // gantry with traffic lights + flash beams (kept API for dynamic code)
  const gantryRedMat = mkStd('candy_gantry_red', '#ff3d4d', '#ff2233');
  gantryRedMat.disableLighting = true;
  const gantryGreenMat = mkStd('candy_gantry_green', '#35e08a', '#10d070');
  gantryGreenMat.disableLighting = true;
  const gantryLightMeshes: Mesh[] = [];
  const finishFlashMat = mkStd('candy_finish_flash_m', '#fff3a0', '#ffd84a', 0.28);
  finishFlashMat.disableLighting = true;
  const finishFlashBeams: Mesh[] = [];

  const makeCandyCanePost = (
    root: TransformNode,
    name: string,
    x: number,
    height: number,
    radius: number,
  ): void => {
    const segs = Math.round(height / 1.2);
    const parts: Mesh[] = [];
    for (let i = 0; i < segs; i++) {
      const c = MeshBuilder.CreateCylinder(
        `${name}_s${i}`,
        { height: height / segs + 0.02, diameter: radius * 2, tessellation: detail === 0 ? 8 : 12 },
        scene,
      );
      c.position.set(x, (i + 0.5) * (height / segs), 0);
      tint(c, i % 2 === 0 ? C.hot : C.white);
      parts.push(c);
    }
    const merged = Mesh.MergeMeshes(parts, true, true);
    if (merged) {
      merged.material = propMat;
      merged.parent = root;
      merged.isPickable = false;
      ctx.meshes.push(merged);
    }
  };

  const bannerFrameMat = mkStd('candy_banner_frame_m', '#4c1d95', '#2e1065');

  const finArch = new TransformNode('candy_fin_arch', scene);
  finArch.position.set(fin.pos.x, fin.pos.y, fin.pos.z);
  finArch.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(fin.dir.x, fin.dir.z), 0, 0);
  ctx.nodes.push(finArch);
  {
    const span = fin.halfWidth + 1.4;
    for (const sx of [-1, 1]) makeCandyCanePost(finArch, `fin_post_${sx}`, sx * span, 11.5, 0.7);
    const bannerTex = makeBannerTexture(scene, 'CANDY  GRAND  PRIX', '#7a3cff', '#ffffff');
    ctx.textures.push(bannerTex);
    const bannerMat = new StandardMaterial('candy_banner_m', scene);
    bannerMat.diffuseTexture = bannerTex;
    bannerMat.emissiveTexture = bannerTex;
    bannerMat.emissiveColor = new Color3(0.55, 0.55, 0.55);
    bannerMat.specularColor = new Color3(0, 0, 0);
    ctx.mats.push(bannerMat);
    const bannerW = span * 2 + 1.4;
    const bannerFrame = MeshBuilder.CreateBox('candy_fin_banner_frame', { width: bannerW, height: 4, depth: 0.7 }, scene);
    bannerFrame.position.set(0, 11.2, 0);
    bannerFrame.material = bannerFrameMat;
    bannerFrame.parent = finArch;
    bannerFrame.isPickable = false;
    ctx.meshes.push(bannerFrame);
    for (const faceDir of [-1, 1] as const) {
      const quad = createBannerSignQuad(`candy_fin_banner_${faceDir}`, bannerW - 0.1, 3.9, faceDir, scene);
      quad.position.set(0, 11.2, faceDir * 0.37);
      quad.material = bannerMat;
      quad.parent = finArch;
      quad.isPickable = false;
      ctx.meshes.push(quad);
    }
    // lights
    for (let i = 0; i < 5; i++) {
      const bulb = MeshBuilder.CreateSphere(`candy_fin_bulb_${i}`, { diameter: 1.3, segments: 8 }, scene);
      bulb.position.set((i - 2) * (span * 0.42), 8.6, -0.55);
      bulb.material = gantryRedMat;
      bulb.parent = finArch;
      ctx.meshes.push(bulb);
      gantryLightMeshes.push(bulb);
    }
    for (const sx of [-1, 1]) {
      const beam = MeshBuilder.CreateCylinder(
        `fin_beam_${sx}`,
        { height: 15, diameterTop: 0.45, diameterBottom: 4.8, tessellation: 12 },
        scene,
      );
      beam.position.set(sx * (fin.halfWidth + 0.5), 4.6, 1.5);
      beam.rotation.z = sx * 0.34;
      beam.rotation.x = 0.22;
      beam.material = finishFlashMat;
      beam.parent = finArch;
      beam.setEnabled(false);
      ctx.meshes.push(beam);
      finishFlashBeams.push(beam);
    }
  }
  if (await check()) return null;

  // ============================================================================================
  // 4. BOOST PADS & RAMPS (positions come from candyMap so they match the physics exactly)
  // ============================================================================================
  const padMat = new StandardMaterial('candy_boost_m', scene);
  padMat.diffuseTexture = boostTex;
  padMat.emissiveTexture = boostTex;
  padMat.emissiveColor = Color3.White();
  padMat.disableLighting = true;
  padMat.fogEnabled = false;
  padMat.backFaceCulling = false;
  padMat.zOffset = -6;
  const padRimMat = mkStd('candy_boost_rim_m', '#5ef2ff', '#3ad8ff');
  padRimMat.disableLighting = true;
  padRimMat.fogEnabled = false;
  ctx.mats.push(padMat);

  const boostPadMeshes: Mesh[] = [];
  const padNodeBars: Mesh[] = [];
  for (const bp of CIRCUIT_BOOST_PADS) {
    const bpNode = new TransformNode(`candy_boost_node_${bp.id}`, scene);
    bpNode.position.set(bp.pos.x, bp.pos.y + 0.08, bp.pos.z);
    bpNode.rotationQuaternion = Quaternion.RotationYawPitchRoll(bp.yaw, -Math.atan(bp.slopeY), 0);
    ctx.nodes.push(bpNode);
    const pad = groundQuad(`candy_boost_${bp.id}`, 4.8, 5.1, scene);
    pad.position.set(0, 0.04, 0);
    pad.material = padMat;
    pad.parent = bpNode;
    pad.alwaysSelectAsActiveMesh = true;
    ctx.meshes.push(pad);
    boostPadMeshes.push(pad);
    for (const sx of [-1, 1]) {
      const bar = MeshBuilder.CreateBox(`candy_boost_bar_${bp.id}_${sx}`, { width: 0.24, height: 0.09, depth: 5.2 }, scene);
      bar.position.set(sx * 2.52, 0.02, 0);
      bar.material = padRimMat;
      bar.parent = bpNode;
      padNodeBars.push(bar);
      ctx.meshes.push(bar);
    }
  }

  const rampMat = new StandardMaterial('candy_ramp_m', scene);
  rampMat.diffuseTexture = rampTex;
  rampMat.emissiveTexture = rampTex;
  rampMat.emissiveColor = new Color3(0.42, 0.42, 0.42);
  rampMat.specularColor = new Color3(0.18, 0.18, 0.18);
  rampMat.backFaceCulling = false;
  rampMat.fogEnabled = false;
  const rampRailMat = mkStd('candy_ramp_rail_m', '#ff7ac0', '#ff5fae');
  rampRailMat.disableLighting = true;
  rampRailMat.fogEnabled = false;
  ctx.mats.push(rampMat);
  for (const rp of CIRCUIT_RAMPS) {
    const node = new TransformNode(`candy_ramp_node_${rp.id}`, scene);
    node.position.set(rp.pos.x, rp.pos.y + 0.04, rp.pos.z);
    node.rotationQuaternion = Quaternion.RotationYawPitchRoll(rp.yaw, -Math.atan(rp.slopeY), 0);
    ctx.nodes.push(node);
    const wedge = rampWedge(`candy_ramp_${rp.id}`, rp.width, rp.length, 1.5, scene);
    wedge.material = rampMat;
    wedge.parent = node;
    wedge.alwaysSelectAsActiveMesh = true;
    ctx.meshes.push(wedge);
    const slopeLen = Math.hypot(rp.length, 1.5);
    const ang = Math.atan2(1.5, rp.length);
    for (const sx of [-1, 1]) {
      const rail = MeshBuilder.CreateBox(`candy_ramp_rail_${rp.id}_${sx}`, { width: 0.3, height: 0.18, depth: slopeLen }, scene);
      rail.position.set(sx * (rp.width * 0.5 + 0.1), 0.78, 0);
      rail.rotation.x = -ang;
      rail.material = rampRailMat;
      rail.parent = node;
      ctx.meshes.push(rail);
    }
  }
  report?.(31);
  if (await check()) return null;

  // ============================================================================================
  // 5. PRIMITIVE BUILDERS FOR PROPS (world-space, tinted, merged later)
  // ============================================================================================
  const tess = detail === 0 ? 7 : detail === 1 ? 9 : 12;
  const seg = detail === 0 ? 5 : detail === 1 ? 7 : 9;
  type PropFrame = { x: number; y: number; z: number; yaw: number; s: number };
  const W = (f: PropFrame, lx: number, ly: number, lz: number): V3 => {
    const c = Math.cos(f.yaw);
    const sn = Math.sin(f.yaw);
    return { x: f.x + (lx * c + lz * sn) * f.s, y: f.y + ly * f.s, z: f.z + (-lx * sn + lz * c) * f.s };
  };
  const place = (m: Mesh, f: PropFrame, lx: number, ly: number, lz: number, color: string, key = 'prop', lod = propLod): Mesh => {
    const p = W(f, lx, ly, lz);
    m.position.set(p.x, p.y, p.z);
    m.rotation.y += f.yaw;
    m.scaling.scaleInPlace(f.s);
    tint(m, color);
    if (key === 'prop') addTo('prop', propMat, m, lod);
    else if (key === 'swirl') addTo('swirl', swirlMat, m, lod);
    else if (key === 'glowWarm') addTo('glowWarm', glowWarm, m, lod);
    else if (key === 'glowPink') addTo('glowPink', glowPink, m, lod);
    else addTo('glowCyan', glowCyan, m, lod);
    return m;
  };
  const cylP = (f: PropFrame, lx: number, ly: number, lz: number, h: number, dT: number, dB: number, color: string, key = 'prop', tl = tess): Mesh =>
    place(MeshBuilder.CreateCylinder('p', { height: h, diameterTop: dT, diameterBottom: dB, tessellation: tl }, scene), f, lx, ly, lz, color, key);
  const sphP = (f: PropFrame, lx: number, ly: number, lz: number, d: number, color: string, sy = 1, key = 'prop'): Mesh => {
    const m = MeshBuilder.CreateSphere('p', { diameter: d, segments: seg }, scene);
    m.scaling.y = sy;
    return place(m, f, lx, ly, lz, color, key);
  };
  const boxP = (f: PropFrame, lx: number, ly: number, lz: number, w: number, h: number, d: number, color: string, ry = 0): Mesh => {
    const m = MeshBuilder.CreateBox('p', { width: w, height: h, depth: d }, scene);
    m.rotation.y = ry;
    return place(m, f, lx, ly, lz, color);
  };
  const torusP = (f: PropFrame, lx: number, ly: number, lz: number, d: number, th: number, color: string): Mesh =>
    place(MeshBuilder.CreateTorus('p', { diameter: d, thickness: th, tessellation: detail === 0 ? 12 : 18 }, scene), f, lx, ly, lz, color);

  // ---- composite props (each y=0 is the ground) -------------------------------------------
  const lolly = (f: PropFrame): void => {
    const h = 7 + rnd() * 5;
    cylP(f, 0, h / 2, 0, h, 0.34, 0.42, C.white, 'prop', 6);
    const col = PASTELS[Math.floor(rnd() * PASTELS.length)];
    const d = 4.2 + rnd() * 2.2;
    const disc = MeshBuilder.CreateCylinder('p', { height: 0.7, diameter: d, tessellation: detail === 0 ? 12 : 20 }, scene);
    disc.rotation.x = Math.PI / 2;
    place(disc, f, 0, h + d * 0.4, 0, col, 'swirl');
  };
  const gumTree = (f: PropFrame): void => {
    const h = 3 + rnd() * 2;
    cylP(f, 0, h / 2, 0, h, 0.5, 0.8, C.dchoc, 'prop', 6);
    const col = PASTELS[Math.floor(rnd() * PASTELS.length)];
    sphP(f, 0, h + 2.0, 0, 5.2, col, 1.15);
    sphP(f, 0.9, h + 4.1, 0.3, 3.2, col, 1.0);
  };
  const cottonTree = (f: PropFrame): void => {
    const h = 5 + rnd() * 3;
    cylP(f, 0, h / 2, 0, h, 0.3, 0.45, C.cream, 'prop', 6);
    const col = rnd() > 0.5 ? '#ffb3d9' : '#a9dcff';
    sphP(f, 0, h + 1.5, 0, 4.4, col, 0.9);
    sphP(f, 1.6, h + 0.9, 0.5, 3.0, col);
    sphP(f, -1.4, h + 1.2, -0.6, 3.2, col);
    sphP(f, 0.2, h + 3.3, -0.3, 2.8, col);
  };
  const cupcake = (f: PropFrame): void => {
    const col = PASTELS[Math.floor(rnd() * PASTELS.length)];
    cylP(f, 0, 1.2, 0, 2.4, 3.8, 2.6, col);
    sphP(f, 0, 3.0, 0, 4.2, C.cream, 0.8);
    sphP(f, 0, 4.2, 0, 2.6, rnd() > 0.5 ? C.pink : C.mint, 0.8);
    sphP(f, 0, 5.2, 0, 1.0, C.hot);
  };
  const marsh = (f: PropFrame): void => {
    const n = 2 + Math.floor(rnd() * 3);
    let y = 0;
    for (let i = 0; i < n; i++) {
      const h = 2.2 + rnd();
      cylP(f, (rnd() - 0.5) * 0.6, y + h / 2, (rnd() - 0.5) * 0.6, h, 3.4 - i * 0.2, 3.6 - i * 0.2, i % 2 ? C.pink : C.white);
      y += h - 0.1;
    }
  };
  const iceCream = (f: PropFrame): void => {
    const s = 1;
    const h = 20 * s;
    cylP(f, 0, 0.4, 0, 0.8, 3.0, 3.6, C.pink, 'prop', 8);
    cylP(f, 0, h / 2 + 0.8, 0, h, 10.5, 0.7, '#e8b46a', 'prop', 8);
    const scoop = [C.pink, C.mint, C.lemon, C.grape][Math.floor(rnd() * 4)];
    sphP(f, 0, h + 2.8, 0, 11, scoop, 0.95);
    if (rnd() > 0.4) sphP(f, 0, h + 9.0, 0, 8.6, [C.cream, C.sky, C.orange][Math.floor(rnd() * 3)], 0.95);
    sphP(f, 0, h + (rnd() > 0.4 ? 13.2 : 8.6), 0, 2.4, C.hot);
    // frosting drips
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      sphP(f, Math.cos(a) * 5.0, h + 0.8, Math.sin(a) * 5.0, 2.0, scoop, 1.6);
    }
  };
  const cookie = (f: PropFrame): void => {
    const d = 6 + rnd() * 5;
    cylP(f, 0, 0.5, 0, 1.0, d, d, C.biscuit, 'prop', detail === 0 ? 10 : 16);
    for (let i = 0; i < 6; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * d * 0.36;
      sphP(f, Math.cos(a) * r, 1.0, Math.sin(a) * r, 1.1, C.dchoc, 0.5);
    }
  };
  const crystal = (f: PropFrame): void => {
    const n = 3 + Math.floor(rnd() * 3);
    const col = PASTELS[Math.floor(rnd() * PASTELS.length)];
    for (let i = 0; i < n; i++) {
      const h = 3 + rnd() * 5;
      const m = MeshBuilder.CreateCylinder('p', { height: h, diameterTop: 0.2, diameterBottom: 1.8, tessellation: 5 }, scene);
      m.rotation.z = (rnd() - 0.5) * 0.5;
      place(m, f, (rnd() - 0.5) * 3, h * 0.5 - 0.2, (rnd() - 0.5) * 3, col);
    }
  };
  const caneProp = (f: PropFrame): void => {
    const h = 9 + rnd() * 5;
    const segs = Math.round(h / 1.1);
    for (let i = 0; i < segs; i++) cylP(f, 0, (i + 0.5) * (h / segs), 0, h / segs + 0.02, 0.8, 0.8, i % 2 ? C.white : C.hot, 'prop', 8);
    for (let i = 1; i <= 4; i++) {
      const a = (i / 4) * Math.PI;
      const m = MeshBuilder.CreateCylinder('p', { height: 1.2, diameter: 0.8, tessellation: 8 }, scene);
      m.rotation.z = -a + Math.PI / 2 + 0.0;
      place(m, f, Math.sin(a) * 1.5 - 0.0, h + Math.cos(a) * 1.5 - 0.2, 0, i % 2 ? C.white : C.hot);
    }
  };
  const donutProp = (f: PropFrame): void => {
    const d = 9 + rnd() * 6;
    const m = MeshBuilder.CreateTorus('p', { diameter: d, thickness: d * 0.42, tessellation: detail === 0 ? 14 : 22 }, scene);
    m.scaling.y = 0.92;
    place(m, f, 0, d * 0.21 + 0.1, 0, C.biscuit);
    const fr = MeshBuilder.CreateTorus('p', { diameter: d, thickness: d * 0.40, tessellation: detail === 0 ? 14 : 22 }, scene);
    fr.scaling.set(1.0, 0.55, 1.0);
    place(fr, f, 0, d * 0.21 + d * 0.12, 0, PASTELS[Math.floor(rnd() * PASTELS.length)]);
  };
  const house = (f: PropFrame): void => {
    const w = 9 + rnd() * 3;
    boxP(f, 0, 2.6, 0, w, 5.2, 8, '#c58a52');
    // roof (4-sided pyramid) + icing
    const roof = MeshBuilder.CreateCylinder('p', { height: 4, diameterTop: 0.2, diameterBottom: w * 1.5, tessellation: 4 }, scene);
    roof.rotation.y = Math.PI / 4;
    place(roof, f, 0, 7.2, 0, C.white);
    const roof2 = MeshBuilder.CreateCylinder('p', { height: 3.2, diameterTop: 0.1, diameterBottom: w * 1.38, tessellation: 4 }, scene);
    roof2.rotation.y = Math.PI / 4;
    place(roof2, f, 0, 7.15, 0, C.strawberry);
    boxP(f, 0, 1.6, 4.05, 1.8, 3.2, 0.2, C.dchoc);
    boxP(f, -3, 3, 4.05, 1.4, 1.4, 0.2, C.lemon);
    boxP(f, 3, 3, 4.05, 1.4, 1.4, 0.2, C.lemon);
    sphP(f, -3.4, 5.4, 4.0, 0.9, C.mint);
    sphP(f, 0, 5.5, 4.0, 0.9, C.sky);
    sphP(f, 3.4, 5.4, 4.0, 0.9, C.grape);
    cylP(f, w * 0.28, 9.5, 0, 3, 1.2, 1.4, C.choc);
  };
  const pickProp = (kind: string, f: PropFrame): number => {
    switch (kind) {
      case 'lolly': lolly(f); return 3;
      case 'gum': gumTree(f); return 3.5;
      case 'cotton': cottonTree(f); return 3.5;
      case 'cupcake': cupcake(f); return 3.2;
      case 'marsh': marsh(f); return 2.5;
      case 'cone': iceCream(f); return 6;
      case 'cookie': cookie(f); return 6;
      case 'crystal': crystal(f); return 3;
      case 'cane': caneProp(f); return 2;
      case 'donut': donutProp(f); return 8;
      case 'house': house(f); return 8;
    }
    return 3;
  };
  const approxRadius: Record<string, number> = {
    lolly: 3.6, gum: 3.4, cotton: 3.6, cupcake: 3, marsh: 2.5, cone: 6.5, cookie: 6.5, crystal: 3.5, cane: 2.5, donut: 8.5, house: 10,
  };

  // zones: each entry = [node-from, node-to, weighted kinds]
  const ZONES: Array<[number, number, Array<[string, number]>]> = [
    [0, 3, [['cane', 3], ['gum', 3], ['cupcake', 2], ['lolly', 2]]],
    [3, 8, [['marsh', 3], ['lolly', 3], ['cotton', 2], ['crystal', 1]]],
    [8, 13, [['donut', 3], ['crystal', 2], ['gum', 2], ['cookie', 1]]],
    [13, 18, [['cotton', 3], ['cupcake', 2], ['lolly', 2], ['cookie', 2]]],
    [18, 23, [['cone', 2], ['cupcake', 3], ['lolly', 2], ['gum', 2]]],
    [23, 28, [['cane', 3], ['marsh', 2], ['cotton', 3], ['crystal', 1]]],
    [28, 34, [['house', 2], ['cookie', 2], ['gum', 3], ['cane', 2], ['cupcake', 1]]],
    [34, 38, [['lolly', 3], ['gum', 3], ['cotton', 2], ['cupcake', 2]]],
  ];
  const pickKind = (nodeF: number): string => {
    const z = ZONES.find((zz) => nodeF >= zz[0] && nodeF < zz[1]) ?? ZONES[0];
    const tot = z[2].reduce((a, b) => a + b[1], 0);
    let r = rnd() * tot;
    for (const [k, w] of z[2]) {
      r -= w;
      if (r <= 0) return k;
    }
    return z[2][0][0];
  };
  const placedXZ: Array<{ x: number; z: number; r: number }> = [];
  const free = (x: number, z: number, r: number, extra: number): boolean => {
    if (clearance(x, z) < r + extra) return false;
    for (const p of placedXZ) if (Math.hypot(p.x - x, p.z - z) < p.r + r + 1.5) return false;
    return true;
  };
  const SPF = 16; // samples per control node (SUB_PER_SEG)

  // ---- belt of props near the road (18..70 m) and far belt (70..170 m) ---------------------
  const beltProb = (near: boolean): number => (near ? 0.17 : 0.07) * density;
  for (const near of [true, false]) {
    for (let i = 0; i < N; i++) {
      const s = MAIN[i];
      for (const side of [-1, 1]) {
        if (rnd() > beltProb(near)) continue;
        const kind = pickKind(i / SPF);
        const off = near ? 20 + rnd() * 48 : 75 + rnd() * 110;
        const x = s.pos.x + s.right.x * side * (s.halfWidth + off);
        const z = s.pos.z + s.right.z * side * (s.halfWidth + off);
        const rad = (approxRadius[kind] ?? 4) * (kind === 'cone' ? 1 : 1);
        if (!free(x, z, rad, 15)) continue;
        const f: PropFrame = { x, y: GROUND_Y, z, yaw: rnd() * Math.PI * 2, s: near ? 0.9 + rnd() * 0.5 : 1.2 + rnd() * 0.9 };
        pickProp(kind, f);
        placedXZ.push({ x, z, r: rad * f.s });
      }
    }
    if (await check()) return null;
  }
  report?.(34);

  // ---- canyon walls along the shortcut (chocolate cliffs + rock-candy) ----------------------
  for (let i = 8; i < ALT.length - 18; i++) {
    const s = ALT[i];
    for (const side of [-1, 1]) {
      if (rnd() > 0.55 * density + 0.15) continue;
      const off = s.halfWidth + 10 + rnd() * 8;
      const x = s.pos.x + s.right.x * side * off;
      const z = s.pos.z + s.right.z * side * off;
      const w = 7 + rnd() * 8;
      const h = 9 + rnd() * 12;
      // do not touch the main loop
      let ok = true;
      for (let k = 0; k < N && ok; k += 2) {
        if (Math.hypot(MAIN[k].pos.x - x, MAIN[k].pos.z - z) < MAIN[k].halfWidth + w) ok = false;
      }
      if (!ok) continue;
      const f: PropFrame = { x, y: GROUND_Y, z, yaw: rnd() * Math.PI, s: 1 };
      boxP(f, 0, h / 2 - 0.3, 0, w, h, w * 0.8, rnd() > 0.35 ? C.choc : C.dchoc, 0);
      cylP(f, 0, h + 0.3, 0, 1.6, w * 0.9, w * 1.05, C.cream, 'prop', 8);
      if (rnd() > 0.5) crystal({ x: x + 2, y: GROUND_Y + h * 0.1, z, yaw: 0, s: 1 });
      placedXZ.push({ x, z, r: w * 0.8 });
    }
  }

  // ---- big landscape: icing hills, chocolate mountains, whipped cream peaks ------------------
  const hillCount = Math.round(40 * density);
  for (let n = 0, tries = 0; n < hillCount && tries < 600; tries++) {
    const x = -520 + rnd() * 1380;
    const z = -820 + rnd() * 1650;
    const R = 28 + rnd() * 48;
    if (clearance(x, z) < R + 18) continue;
    let ok = true;
    for (const p of placedXZ) if (Math.hypot(p.x - x, p.z - z) < p.r + R * 0.9) { ok = false; break; }
    if (!ok) continue;
    const H = R * (0.5 + rnd() * 0.4);
    const f: PropFrame = { x, y: GROUND_Y, z, yaw: 0, s: 1 };
    const col = PASTELS[Math.floor(rnd() * PASTELS.length)];
    const hill = MeshBuilder.CreateSphere('p', { diameter: R * 2, segments: detail === 0 ? 8 : 12 }, scene);
    hill.scaling.y = H / R;
    place(hill, f, 0, 0, 0, col, 'prop', structLod + 120);
    const cap = MeshBuilder.CreateSphere('p', { diameter: R * 1.15, segments: detail === 0 ? 6 : 8 }, scene);
    cap.scaling.y = 0.55;
    place(cap, f, 0, H * 0.88, 0, C.cream, 'prop', structLod + 120);
    // sprinkle dots on top of the hill
    if (detail > 0) for (let k = 0; k < 8; k++) {
      const a = rnd() * Math.PI * 2;
      const rr = rnd() * R * 0.5;
      const hy = Math.sqrt(Math.max(0, 1 - (rr / R) ** 2)) * H;
      const sp = MeshBuilder.CreateCylinder('p', { height: 2.2, diameter: 0.9, tessellation: 5 }, scene);
      sp.rotation.z = (rnd() - 0.5) * 1.2;
      place(sp, f, Math.cos(a) * rr, hy - 0.4, Math.sin(a) * rr, PASTELS[(k + 2) % PASTELS.length], 'prop', structLod);
    }
    placedXZ.push({ x, z, r: R });
    n++;
  }

  const mountains: Array<{ x: number; z: number; R: number; H: number }> = [];
  const mtnCount = Math.round(16 * density);
  for (let n = 0, tries = 0; n < mtnCount && tries < 900; tries++) {
    const x = -640 + rnd() * 1560;
    const z = -980 + rnd() * 1900;
    const R = 80 + rnd() * 70;
    if (clearance(x, z) < R + 50) continue;
    let ok = true;
    for (const p of placedXZ) if (Math.hypot(p.x - x, p.z - z) < p.r + R * 0.85) { ok = false; break; }
    if (!ok) continue;
    const H = 90 + rnd() * 90;
    const f: PropFrame = { x, y: GROUND_Y - 0.5, z, yaw: rnd() * 6, s: 1 };
    cylP(f, 0, H / 2, 0, H, 7, R * 2, C.choc, 'prop', detail === 0 ? 7 : 10);
    // cream cap covering the upper third (cut cone with matching slope)
    const capH = H * 0.34;
    const rAtCut = (R * 2 * (1 - 0.66) + 7 * 0.66) ;
    cylP(f, 0, H - capH / 2 + 0.4, 0, capH, 7.4, rAtCut + 2.5, C.cream, 'prop', detail === 0 ? 7 : 10);
    // cream drips down the face
    if (detail > 0) for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + rnd();
      const rr = rAtCut * 0.5 + 1;
      sphP(f, Math.cos(a) * rr * 0.98, H - capH - 3, Math.sin(a) * rr * 0.98, 11, C.cream, 1.7);
    }
    mountains.push({ x, z, R, H });
    placedXZ.push({ x, z, r: R });
    n++;
  }
  // caramel waterfalls hugging mountain faces
  {
    const wfMax = quality === 'low' ? 2 : 5;
    for (let n = 0; n < Math.min(wfMax, mountains.length); n++) {
      const m = mountains[n];
      const a = rnd() * Math.PI * 2;
      const rad = new Vector3(Math.cos(a), 0, Math.sin(a));
      const slant = Math.hypot(m.R, m.H);
      const rho = m.R * 0.62; // radial position of slab centre
      const yC = GROUND_Y - 0.5 + m.H * 0.38; // surface height there
      const nrm = new Vector3((m.H / slant) * rad.x, m.R / slant, (m.H / slant) * rad.z);
      const upv = new Vector3((-m.R / slant) * rad.x, m.H / slant, (-m.R / slant) * rad.z);
      const slab = MeshBuilder.CreateBox('p', { width: 7, height: slant * 0.4, depth: 0.7 }, scene);
      slab.rotationQuaternion = Quaternion.FromLookDirectionLH(nrm, upv);
      slab.position.set(m.x + rad.x * rho + nrm.x * 0.3, yC + nrm.y * 0.3, m.z + rad.z * rho + nrm.z * 0.3);
      addTo('caramelfall', caramelMat, slab, 0, slab.position);
    }
  }

  // ---- chocolate lakes ----------------------------------------------------------------------
  const lakeCount = Math.round(8 * density);
  for (let n = 0, tries = 0; n < lakeCount && tries < 400; tries++) {
    const x = -520 + rnd() * 1380;
    const z = -820 + rnd() * 1650;
    const R = 22 + rnd() * 26;
    if (clearance(x, z) < R + 14) continue;
    let ok = true;
    for (const p of placedXZ) if (Math.hypot(p.x - x, p.z - z) < p.r + R) { ok = false; break; }
    if (!ok) continue;
    const lake = MeshBuilder.CreateCylinder('candy_lake', { height: 0.3, diameter: R * 2, tessellation: detail === 0 ? 14 : 28 }, scene);
    lake.scaling.z = 0.6 + rnd() * 0.5;
    lake.position.set(x, GROUND_Y + 0.1, z);
    lake.rotation.y = rnd() * 3;
    addTo('lake', chocMat, lake, structLod, true);
    // marshmallow floats
    const f: PropFrame = { x, y: GROUND_Y + 0.1, z, yaw: 0, s: 1 };
    for (let k = 0; k < 3; k++) {
      cylP(f, (rnd() - 0.5) * R, 0.9, (rnd() - 0.5) * R * 0.5, 1.8, 2.4, 2.6, k % 2 ? C.pink : C.white);
    }
    placedXZ.push({ x, z, r: R });
    n++;
  }

  // chocolate river ribbons alongside the road (never touching it)
  const riverRange: Array<[number, number, 1 | -1]> = [[13.2, 16.6, 1], [27.8, 31.4, 1]];
  for (const [n0, n1, side] of riverRange) {
    const pts: V3[] = [];
    const wd: number[] = [];
    for (let i = Math.round(n0 * SPF); i <= Math.round(n1 * SPF); i++) {
      const s = MAIN[i % N];
      const off = s.halfWidth + 34;
      const p = { x: s.pos.x + s.right.x * side * off, y: GROUND_Y + 0.12, z: s.pos.z + s.right.z * side * off };
      if (clearance(p.x, p.z) < 18) continue;
      pts.push(p);
      wd.push(s.right.x);
    }
    if (pts.length < 3) continue;
    // offset polyline by a fixed half width using local tangent normals
    const A: V3[] = [];
    const B: V3[] = [];
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[Math.min(pts.length - 1, i + 1)];
      const tx = p1.x - p0.x;
      const tz = p1.z - p0.z;
      const l = Math.hypot(tx, tz) || 1;
      const nx = -tz / l;
      const nz = tx / l;
      A.push({ x: pts[i].x - nx * 11, y: pts[i].y, z: pts[i].z - nz * 11 });
      B.push({ x: pts[i].x + nx * 11, y: pts[i].y, z: pts[i].z + nz * 11 });
    }
    const rv = strip('candy_river', A, B, (i) => [0, i], (i) => [1, i], { x: 0, y: 1, z: 0 }, scene);
    addStatic(rv, chocMat);
  }
  report?.(37);
  if (await check()) return null;

  // ============================================================================================
  // 6. TUNNELS (waffle, with ceiling lamps) + DONUT GATES
  // ============================================================================================
  const tunnels: Array<[number, number]> = [
    [Math.round(12.3 * SPF), Math.round(13.5 * SPF)],
    [Math.round(29.8 * SPF), Math.round(30.9 * SPF)],
  ];
  for (const [i0, i1] of tunnels) {
    const K = detail === 0 ? 8 : 12;
    const pos: number[] = [];
    const uvs: number[] = [];
    const ids: number[] = [];
    const cols = K + 1;
    let row = 0;
    for (let i = i0; i <= i1; i++) {
      const s = MAIN[i];
      const rx = s.halfWidth + 1.7;
      const ry = 9.2;
      for (let k = 0; k <= K; k++) {
        const th = (k / K) * Math.PI;
        const l = Math.cos(th) * rx;
        const up = Math.sin(th) * ry;
        pos.push(s.pos.x + s.right.x * l, s.pos.y + up, s.pos.z + s.right.z * l);
        uvs.push((k / K) * 3, s.s / 7);
      }
      row++;
    }
    for (let r = 0; r < row - 1; r++) {
      for (let k = 0; k < K; k++) {
        const a = r * cols + k;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        ids.push(a, c, b, b, c, d);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, ids, normals);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = ids;
    vd.normals = normals;
    vd.uvs = uvs;
    const tm = new Mesh('candy_tunnel', scene);
    vd.applyToMesh(tm);
    addStatic(tm, waffleMat, { receive: false });
    // entrance rims (pink frosting rings)
    for (const e of [i0, i1]) {
      const s = MAIN[e];
      const rx = s.halfWidth + 1.7;
      const ring = MeshBuilder.CreateTorus('candy_tunnel_rim', { diameter: rx * 2, thickness: 2.2, tessellation: 24 }, scene);
      ring.scaling.z = 9.2 / rx;
      ring.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(s.dir.x, s.dir.z), Math.PI / 2, 0);
      ring.position.set(s.pos.x, s.pos.y, s.pos.z);
      ring.computeWorldMatrix(true);
      ring.bakeCurrentTransformIntoVertices();
      ring.position.set(0, 0, 0);
      ring.rotationQuaternion = null;
      ring.scaling.set(1, 1, 1);
      tint(ring, C.pink);
      addTo('prop', propMat, ring, structLod, { x: s.pos.x, z: s.pos.z });
    }
    // ceiling lamps
    for (let i = i0 + 2; i < i1; i += 3) {
      const s = MAIN[i];
      const lampM = MeshBuilder.CreateBox('candy_tunnel_lamp', { width: 3.2, height: 0.3, depth: 1.2 }, scene);
      lampM.position.set(s.pos.x, s.pos.y + 9.0, s.pos.z);
      lampM.rotation.y = Math.atan2(s.dir.x, s.dir.z);
      addTo('glowWarm', glowWarm, lampM, structLod, true);
    }
  }

  // donut gates over the road (the road passes through the hole of a giant standing donut)
  const gateNodes = [3.45, 19.75, 23.4, 34.3];
  for (const gn of gateNodes) {
    const s = MAIN[Math.round(gn * SPF) % N];
    const R = s.halfWidth + 8.5; // ring radius (centre-line)
    const th = 7.6;
    const mk = (thick: number, color: string, scaleY: number): Mesh => {
      const t = MeshBuilder.CreateTorus('candy_gate', { diameter: R * 2, thickness: thick, tessellation: detail === 0 ? 20 : 32 }, scene);
      t.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(s.dir.x, s.dir.z), Math.PI / 2, 0);
      t.position.set(s.pos.x, s.pos.y + 10.5, s.pos.z);
      t.computeWorldMatrix(true);
      t.bakeCurrentTransformIntoVertices();
      t.position.set(0, 0, 0);
      t.rotationQuaternion = null;
      // colour: frosting on the upper part, dough elsewhere
      const posA = t.getVerticesData(VertexBuffer.PositionKind) as number[];
      const col = new Float32Array((posA.length / 3) * 4);
      const [fr, fg, fb] = hexToRgb(color);
      const [dr, dg, db] = hexToRgb(C.biscuit);
      for (let i = 0; i < posA.length / 3; i++) {
        const top = posA[i * 3 + 1] > s.pos.y + 10.5 + R * 0.15 * scaleY;
        col[i * 4] = top ? fr : dr;
        col[i * 4 + 1] = top ? fg : dg;
        col[i * 4 + 2] = top ? fb : db;
        col[i * 4 + 3] = 1;
      }
      t.setVerticesData(VertexBuffer.ColorKind, col);
      return t;
    };
    const gate = mk(th, PASTELS[Math.floor(gn * 7) % PASTELS.length], 1);
    addTo('prop', propMat, gate, structLod + 80, { x: s.pos.x, z: s.pos.z });
    // sprinkles on the gate top
    for (let k = 0; k < 14; k++) {
      const ang = Math.PI * (0.12 + 0.76 * (k / 13)) + (rnd() - 0.5) * 0.1;
      const lx = Math.cos(ang) * (R + (rnd() - 0.5) * 3.2);
      const ly = Math.sin(ang) * (R + 0.2);
      const sp = MeshBuilder.CreateCylinder('p', { height: 1.7, diameter: 0.55, tessellation: 5 }, scene);
      sp.position.set(s.pos.x + s.right.x * lx, s.pos.y + 10.5 + ly + th * 0.35, s.pos.z + s.right.z * lx);
      sp.rotation.z = rnd() * 3;
      sp.rotation.y = rnd() * 3;
      tint(sp, PASTELS[(k + 3) % PASTELS.length]);
      addTo('prop', propMat, sp, structLod + 80, { x: s.pos.x, z: s.pos.z });
    }
  }
  if (await check()) return null;

  // ============================================================================================
  // 7. ROADSIDE FURNITURE: candy-cane lamps, chevron signs, sponsor arches, fork gantry
  // ============================================================================================
  // lamp posts (base sits in the barrier, so they never hover even on viaducts)
  const lampEvery = quality === 'low' ? 10 : 6;
  for (let i = 3; i < N; i += lampEvery) {
    const s = MAIN[i];
    const inTunnel = tunnels.some(([a, b]) => i >= a - 2 && i <= b + 2);
    if (inTunnel) continue;
    const side = (Math.floor(i / lampEvery) % 2 === 0 ? 1 : -1) as 1 | -1;
    if (isForkJunctionOpen(false, i, side)) continue;
    const l = s.halfWidth + 0.38;
    const base = lat(s, side * l, -0.2);
    const f: PropFrame = { x: base.x, y: base.y, z: base.z, yaw: Math.atan2(s.dir.x, s.dir.z), s: 1 };
    cylP(f, 0, 0.5, 0, 1.5, 0.9, 1.1, C.hot, 'prop', 8);
    const segs = 6;
    for (let k = 0; k < segs; k++) cylP(f, 0, 1.4 + (k + 0.5) * 1.0, 0, 1.02, 0.34, 0.34, k % 2 ? C.white : C.hot, 'prop', 6);
    const hook = MeshBuilder.CreateCylinder('p', { height: 1.9, diameter: 0.34, tessellation: 6 }, scene);
    hook.rotation.z = Math.PI / 2;
    place(hook, f, side * 0.85, 7.6, 0, C.hot);
    sphP(f, side * 1.6, 7.25, 0, 1.2, C.white, 1, 'glowWarm');
  }

  // chevron signs on the outside of strong curves
  {
    const signs: Mesh[] = [];
    const signMat = new StandardMaterial('candy_chevron_m', scene);
    signMat.diffuseTexture = chevronTex;
    signMat.emissiveTexture = chevronTex;
    signMat.emissiveColor = new Color3(0.4, 0.4, 0.4);
    signMat.specularColor = new Color3(0, 0, 0);
    signMat.backFaceCulling = false;
    ctx.mats.push(signMat);
    let lastSign = -99;
    for (let i = 4; i < N - 4; i++) {
      const a = MAIN[(i - 3 + N) % N].dir;
      const b = MAIN[(i + 3) % N].dir;
      const cross = a.x * b.z - a.z * b.x;
      const dot = a.x * b.x + a.z * b.z;
      const turn = Math.atan2(cross, dot);
      if (Math.abs(turn) < 0.5 || i - lastSign < 3) continue;
      const s = MAIN[i];
      // Outside of the curve: if the track turns toward +right then outside is -right side.
      const rightDot = -(s.right.x * (b.x - a.x) + s.right.z * (b.z - a.z));
      const side = (rightDot >= 0 ? 1 : -1) as 1 | -1;
      if (isForkJunctionOpen(false, i, side)) continue;
      if (tunnels.some(([x, y]) => i >= x - 2 && i <= y + 2)) continue;
      lastSign = i;
      const base = lat(s, side * (s.halfWidth + 0.38), 0);
      const f: PropFrame = { x: base.x, y: base.y - 0.2, z: base.z, yaw: Math.atan2(s.dir.x, s.dir.z), s: 1 };
      cylP(f, 0, 1.6, 0, 3.2, 0.3, 0.3, C.white, 'prop', 6);
      const sign = MeshBuilder.CreatePlane('candy_chevron', { width: 3.4, height: 2.4 }, scene);
      // face the traffic coming from behind: normal points opposite to the driving direction
      sign.position.set(base.x, base.y + 3.4, base.z);
      sign.rotation.y = Math.atan2(s.dir.x, s.dir.z);
      // mirror arrow for left-hand turns
      if (turn > 0) sign.scaling.x = -1;
      signs.push(sign);
    }
    for (const sg of signs) {
      sg.material = signMat;
      sg.isPickable = false;
      sg.freezeWorldMatrix();
      ctx.meshes.push(sg);
    }
  }

  // sponsor arches over the road
  const archBanners: Array<[number, string, string]> = [
    [5.7, 'SWEET  SPEED', '#ff4d94'],
    [16.2, 'CHOCO  RUSH', '#8a4b2a'],
    [25.2, 'SUGAR  PEAKS', '#3aa6ff'],
    [33.6, 'JELLY  GP', '#8f4bff'],
  ];
  for (const [nodeF, text, bg] of archBanners) {
    const i = Math.round(nodeF * SPF) % N;
    if (tunnels.some(([a, b]) => i >= a - 3 && i <= b + 3)) continue;
    const s = MAIN[i];
    const arch = new TransformNode(`candy_arch_${text}`, scene);
    arch.position.set(s.pos.x, s.pos.y, s.pos.z);
    arch.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(s.dir.x, s.dir.z), 0, 0);
    ctx.nodes.push(arch);
    const span = s.halfWidth + 1.3;
    for (const sx of [-1, 1]) makeCandyCanePost(arch, `arch_${i}_${sx}`, sx * span, 9.8, 0.55);
    const tex = makeBannerTexture(scene, text, bg, '#ffffff');
    ctx.textures.push(tex);
    const m = new StandardMaterial(`candy_arch_m_${i}`, scene);
    m.diffuseTexture = tex;
    m.emissiveTexture = tex;
    m.emissiveColor = new Color3(0.5, 0.5, 0.5);
    m.specularColor = new Color3(0, 0, 0);
    ctx.mats.push(m);
    const bw = span * 2 + 1.2;
    const frame = MeshBuilder.CreateBox(`candy_arch_frame_${i}`, { width: bw, height: 3.2, depth: 0.5 }, scene);
    frame.position.set(0, 9.6, 0);
    frame.material = bannerFrameMat;
    frame.parent = arch;
    frame.isPickable = false;
    ctx.meshes.push(frame);
    for (const faceDir of [-1, 1] as const) {
      const quad = createBannerSignQuad(`candy_arch_banner_${i}_${faceDir}`, bw - 0.1, 3.1, faceDir, scene);
      quad.position.set(0, 9.6, faceDir * 0.27);
      quad.material = m;
      quad.parent = arch;
      quad.isPickable = false;
      ctx.meshes.push(quad);
    }
  }

  // fork gantry: tells drivers where the shortcut leaves
  {
    const i = CIRCUIT_ALT_SPLIT_MAIN_IDX - 14;
    const s = MAIN[i];
    const arch = new TransformNode('candy_fork_arch', scene);
    arch.position.set(s.pos.x, s.pos.y, s.pos.z);
    arch.rotationQuaternion = Quaternion.RotationYawPitchRoll(Math.atan2(s.dir.x, s.dir.z), 0, 0);
    ctx.nodes.push(arch);
    const span = s.halfWidth + 1.3;
    for (const sx of [-1, 1]) makeCandyCanePost(arch, `fork_${sx}`, sx * span, 9.8, 0.55);
    const tex = makeBannerTexture(scene, 'SHORTCUT  >>', '#ff7a1a', '#ffffff');
    const tex2 = makeBannerTexture(scene, 'SPEEDWAY', '#2a8cff', '#ffffff');
    ctx.textures.push(tex, tex2);
    // The alt branch leaves on CIRCUIT_FORK_SPLIT_SIDE of the main road (in `right` units).
    // Banner panel sits above the matching half of the road.
    const sideX = -CIRCUIT_FORK_SPLIT_SIDE; // arch local +x is opposite of `right` because yaw/right convention
    for (const [t, sx] of [[tex, sideX], [tex2, -sideX]] as Array<[DynamicTexture, number]>) {
      const m = new StandardMaterial(`candy_fork_m_${sx}`, scene);
      m.diffuseTexture = t;
      m.emissiveTexture = t;
      m.emissiveColor = new Color3(0.5, 0.5, 0.5);
      m.specularColor = new Color3(0, 0, 0);
      ctx.mats.push(m);
      const fw = span - 0.2;
      const frame = MeshBuilder.CreateBox(`candy_fork_frame_${sx}`, { width: fw, height: 3, depth: 0.5 }, scene);
      frame.position.set(sx * span * 0.5, 9.6, 0);
      frame.material = bannerFrameMat;
      frame.parent = arch;
      frame.isPickable = false;
      ctx.meshes.push(frame);
      for (const faceDir of [-1, 1] as const) {
        const quad = createBannerSignQuad(`candy_fork_banner_${sx}_${faceDir}`, fw - 0.1, 2.9, faceDir, scene);
        quad.position.set(sx * span * 0.5, 9.6, faceDir * 0.27);
        quad.material = m;
        quad.parent = arch;
        quad.isPickable = false;
        ctx.meshes.push(quad);
      }
    }
  }
  report?.(40);
  if (await check()) return null;

  // ============================================================================================
  // 8. ROTATING DECORATIVE DONUT WHEELS & PINWHEELS (off-track, no collisions needed)
  // ============================================================================================
  const turbineRotors: TransformNode[] = [];
  {
    const wheelNodes = [2.4, 6.4, 10.3, 21.2, 26.2, 32.6, 36.4];
    for (let k = 0; k < wheelNodes.length; k++) {
      const i = Math.round(wheelNodes[k] * SPF) % N;
      const s = MAIN[i];
      const side = k % 2 === 0 ? 1 : -1;
      const off = s.halfWidth + 34 + rnd() * 14;
      const x = s.pos.x + s.right.x * side * off;
      const z = s.pos.z + s.right.z * side * off;
      const rad = k % 2 === 0 ? 11 : 9;
      if (clearance(x, z) < rad + 14) continue;
      const yaw = Math.atan2(s.dir.x, s.dir.z) + (k % 2 ? 0.4 : -0.4);
      const root = new TransformNode(`candy_rotor_${k}`, scene);
      root.position.set(x, GROUND_Y + rad + 1.5, z);
      root.rotation.y = yaw;
      ctx.nodes.push(root);
      const hub = new TransformNode(`candy_rotor_hub_${k}`, scene);
      hub.parent = root;
      turbineRotors.push(hub);
      // Rotation applied by updateDynamicCircuitState on hub.rotation.z — keep Euler on the hub only.
      const parts: Mesh[] = [];
      if (k % 2 === 0) {
        // giant glazed donut wheel (axis along local z)
        const t = MeshBuilder.CreateTorus('rotor_donut', { diameter: rad * 2, thickness: rad * 0.72, tessellation: detail === 0 ? 14 : 24 }, scene);
        t.rotation.x = Math.PI / 2;
        t.bakeCurrentTransformIntoVertices();
        const pA = t.getVerticesData(VertexBuffer.PositionKind) as number[];
        const col = new Float32Array((pA.length / 3) * 4);
        const [fr, fg, fb] = hexToRgb(PASTELS[k % PASTELS.length]);
        const [dr, dg, db] = hexToRgb(C.biscuit);
        for (let v = 0; v < pA.length / 3; v++) {
          const frost = pA[v * 3 + 2] > 0.1;
          col[v * 4] = frost ? fr : dr;
          col[v * 4 + 1] = frost ? fg : dg;
          col[v * 4 + 2] = frost ? fb : db;
          col[v * 4 + 3] = 1;
        }
        t.setVerticesData(VertexBuffer.ColorKind, col);
        parts.push(t);
        // sprinkles (rotate with it)
        for (let q = 0; q < 10; q++) {
          const a = (q / 10) * Math.PI * 2;
          const sp = MeshBuilder.CreateCylinder('sp', { height: 1.6, diameter: 0.5, tessellation: 5 }, scene);
          sp.position.set(Math.cos(a) * rad, Math.sin(a) * rad, rad * 0.37);
          sp.rotation.z = a;
          tint(sp, PASTELS[(q + k) % PASTELS.length]);
          parts.push(sp);
        }
      } else {
        // candy pinwheel: 4 flat blades
        for (let q = 0; q < 4; q++) {
          const blade = MeshBuilder.CreateBox('rotor_blade', { width: rad, height: rad * 0.46, depth: 0.7 }, scene);
          blade.position.set(Math.cos((q * Math.PI) / 2) * rad * 0.5, Math.sin((q * Math.PI) / 2) * rad * 0.5, 0);
          blade.rotation.z = (q * Math.PI) / 2;
          tint(blade, PASTELS[(q * 2 + k) % PASTELS.length]);
          parts.push(blade);
        }
        const cap = MeshBuilder.CreateSphere('rotor_cap', { diameter: 1.8, segments: 8 }, scene);
        tint(cap, C.white);
        parts.push(cap);
      }
      for (const p of parts) if (!p.getVerticesData(VertexBuffer.ColorKind)) tint(p, C.white);
      const merged = Mesh.MergeMeshes(parts, true, true);
      if (merged) {
        merged.material = propMat;
        merged.parent = hub;
        merged.isPickable = false;
        ctx.meshes.push(merged);
      }
      // static support post goes into the merge groups
      const f: PropFrame = { x, y: GROUND_Y, z, yaw, s: 1 };
      cylP(f, 0, (rad + 1.5) / 2, 0, rad + 1.5, 0.9, 1.5, C.white, 'prop', 8);
      cylP(f, 0, 0.5, 0, 1.0, 4, 4.6, C.pink, 'prop', 10);
      placedXZ.push({ x, z, r: rad + 2 });
    }
  }

  // ============================================================================================
  // 9. SKY DECOR: cotton-candy clouds and rainbows
  // ============================================================================================
  {
    const cloudN = Math.round(24 * density);
    for (let n = 0; n < cloudN; n++) {
      const x = -700 + rnd() * 1700;
      const z = -900 + rnd() * 1800;
      const y = 150 + rnd() * 120;
      const f: PropFrame = { x, y, z, yaw: 0, s: 1 };
      const base = rnd() > 0.5 ? '#ffffff' : rnd() > 0.5 ? '#ffe3f1' : '#e3f1ff';
      const parts = 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < parts; k++) {
        sphP(f, (k - parts / 2) * 18 + (rnd() - 0.5) * 8, rnd() * 8, (rnd() - 0.5) * 14, 26 + rnd() * 22, base, 0.55);
      }
    }
    // rainbows: 7 half-tori, merged into one vertex-coloured mesh each
    const rainbowCols = ['#ff4d4d', '#ff9a3d', '#ffe14d', '#5ee06b', '#4db8ff', '#7a6bff', '#c36bff'];
    const rbs = quality === 'low' ? 1 : 2;
    for (let r = 0; r < rbs; r++) {
      const parts: Mesh[] = [];
      for (let k = 0; k < 7; k++) {
        const t = MeshBuilder.CreateTorus('rb', { diameter: 520 - k * 13, thickness: 13, tessellation: 40 }, scene);
        t.rotation.x = Math.PI / 2;
        t.bakeCurrentTransformIntoVertices();
        t.position.set(0, 0, 0);
        tint(t, rainbowCols[k]);
        parts.push(t);
      }
      const merged = Mesh.MergeMeshes(parts, true, true);
      if (merged) {
        merged.material = rainbowMat;
        merged.position.set(r === 0 ? 260 : 120, GROUND_Y - 1, r === 0 ? -1050 : 1200);
        merged.isPickable = false;
        merged.alwaysSelectAsActiveMesh = true;
        merged.freezeWorldMatrix();
        ctx.meshes.push(merged);
      }
    }
  }

  // ============================================================================================
  // 10. MERGE EVERYTHING
  // ============================================================================================
  const groupCount = Math.max(1, groups.size);
  let groupIdx = 0;
  for (const [k, g] of groups) {
    const name = `candy_${k.replace(/\|/g, '_')}`;
    for (const m of g.items) {
      m.computeWorldMatrix(true);
    }
    // Vertex-colour consistency: meshes without colours get white, needed by MergeMeshes.
    if (g.items.some((m) => !!m.getVerticesData(VertexBuffer.ColorKind))) {
      for (const m of g.items) if (!m.getVerticesData(VertexBuffer.ColorKind)) tint(m, C.white);
    }
    const merged = g.items.length === 1 ? g.items[0] : Mesh.MergeMeshes(g.items, true, true);
    if (!merged) continue;
    merged.name = name;
    merged.isPickable = false;
    merged.material = g.mat;
    merged.receiveShadows = false;
    merged.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
    if (g.lod > 0) merged.addLODLevel(g.lod, null);
    merged.freezeWorldMatrix();
    ctx.meshes.push(merged);
    groupIdx++;
    if (groupIdx % 4 === 0) {
      report?.(40 + Math.round((groupIdx / groupCount) * 7));
      if (await check()) return null;
    }
  }

  void padNodeBars;
  return {
    boostTex,
    boostPadMeshes,
    gantryLightMeshes,
    gantryRedMat,
    gantryGreenMat,
    finishFlashMat,
    finishFlashBeams,
    turbineRotors,
  };
}

// ---------------------------------------------------------------------------------------------
// Specialised strips with deterministic orientation (so closed loops don't rely on averaging)
// ---------------------------------------------------------------------------------------------
function orientedStrip(
  name: string,
  a: V3[],
  b: V3[],
  arr: TrackSample[],
  seq: number[],
  side: -1 | 1,
  up: boolean,
  inward: boolean,
  sOf: (i: number) => number,
  scene: Scene,
  open: (i: number) => boolean,
): Mesh | null {
  const n = arr.length;
  // Build twice by hint at the first valid sample; use per-vertex-averaged hint computed from road right.
  const r0 = arr[0].right;
  const hint = up
    ? { x: 0, y: 1, z: 0 }
    : inward
      ? { x: -side * r0.x, y: 0, z: -side * r0.z }
      : { x: side * r0.x, y: 0, z: side * r0.z };
  // On a closed loop the right vector rotates, so orient with a hint derived from a local window:
  // build the strip piecewise (chunks of 24 samples) so every chunk is oriented against its own `right`.
  const out: Mesh[] = [];
  const CH = 24;
  for (let s0 = 0; s0 < seq.length - 1; s0 += CH) {
    const s1 = Math.min(seq.length, s0 + CH + 1);
    const mid = arr[seq[Math.floor((s0 + s1) / 2)] % n];
    const h = up
      ? hint
      : inward
        ? { x: -side * mid.right.x, y: 0, z: -side * mid.right.z }
        : { x: side * mid.right.x, y: 0, z: side * mid.right.z };
    const m = strip(
      `${name}_${s0}`,
      a.slice(s0, s1),
      b.slice(s0, s1),
      (i) => [0, sOf(seq[s0 + i]) / 3],
      (i) => [1, sOf(seq[s0 + i]) / 3],
      h,
      scene,
      (i) => open(seq[s0 + i] % n),
    );
    if (m) out.push(m);
  }
  if (out.length === 0) return null;
  if (out.length === 1) return out[0];
  const merged = Mesh.MergeMeshes(out, true, true);
  if (merged) merged.name = name;
  return merged;
}

function orientedEmbankment(
  name: string,
  a: V3[],
  b: V3[],
  arr: TrackSample[],
  seq: number[],
  side: -1 | 1,
  sOf: (i: number) => number,
  scene: Scene,
  flat: (i: number) => boolean,
  open: (i: number) => boolean,
): Mesh | null {
  const n = arr.length;
  const out: Mesh[] = [];
  const CH = 24;
  for (let s0 = 0; s0 < seq.length - 1; s0 += CH) {
    const s1 = Math.min(seq.length, s0 + CH + 1);
    const mid = arr[seq[Math.floor((s0 + s1) / 2)] % n];
    const h = { x: side * mid.right.x, y: 0.6, z: side * mid.right.z };
    const m = strip(
      `${name}_${s0}`,
      a.slice(s0, s1),
      b.slice(s0, s1),
      (i) => [sOf(seq[s0 + i]) / 10, 0],
      (i) => [sOf(seq[s0 + i]) / 10, Math.max(0.2, (a[s0 + i].y - b[s0 + i].y) / 4)],
      h,
      scene,
      (i) => flat(seq[s0 + i] % n) || open(seq[s0 + i] % n),
    );
    if (m) out.push(m);
  }
  if (out.length === 0) return null;
  if (out.length === 1) return out[0];
  const merged = Mesh.MergeMeshes(out, true, true);
  if (merged) merged.name = name;
  return merged;
}

function groundQuad(name: string, width: number, depth: number, scene: Scene): Mesh {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const vd = new VertexData();
  vd.positions = [hw, 0, -hd, -hw, 0, -hd, -hw, 0, hd, hw, 0, hd];
  vd.uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  vd.indices = [0, 1, 2, 0, 2, 3];
  vd.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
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

function rampWedge(name: string, width: number, length: number, height: number, scene: Scene): Mesh {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const positions = [
    hw, 0.02, -hl, -hw, 0.02, -hl, -hw, height, hl, hw, height, hl,
    -hw, 0, hl, hw, 0, hl, hw, height, hl, -hw, height, hl,
    hw, 0, -hl, hw, height, hl, hw, 0, hl,
    -hw, 0, -hl, -hw, 0, hl, -hw, height, hl,
  ];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 0.15, 0, 0.15, 0, 0, 0.1, 1, 0.1, 0, 0, 0, 0.1, 0, 0.1, 1];
  const indices = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13];
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}
