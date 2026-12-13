import {
  Color3,
  DynamicTexture,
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
  CIRCUIT_ALT_SPLIT_MAIN_IDX,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_SAMPLES,
  CIRCUIT_TOTAL_LENGTH,
  isForkJunctionOpen,
} from '../shared/circuitMap.ts';
import type { GraphicsQuality } from '../shared/types.ts';

// Terreno: stesso riferimento usato dal builder principale (ground + terrapieni)
export const SCENERY_GROUND_CX = 20;
export const SCENERY_GROUND_CZ = 50;
export const SCENERY_GROUND_SIZE = 2000;
export const SCENERY_GROUND_Y = -1.8;

type AnyMat = StandardMaterial | PBRMaterial;

export interface SceneryCtx {
  scene: Scene;
  quality: GraphicsQuality;
  isLow: boolean;
  meshes: Mesh[];
  nodes: TransformNode[];
  mats: AnyMat[];
  textures: DynamicTexture[];
  turbineRotors: TransformNode[];
  mergeChunk: (name: string, items: Mesh[], lodDist?: number) => Mesh | null;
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
  ) => AnyMat;
  grassTex: DynamicTexture;
  gravelTex: DynamicTexture;
  propLodDist: number;
  structLodDist: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeTitleTexture(scene: Scene, title: string, accent: string, bg = '#0B1220'): DynamicTexture {
  const tex = new DynamicTexture(`sc_title_${title}`, { width: 512, height: 128 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 14);
  ctx.fillRect(0, 114, 512, 14);
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#F8FAFC' : accent;
    ctx.fillRect(i * 38 - 6, 14, 19, 6);
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 68);
  tex.update();
  return tex;
}

function makeHazardTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('sc_hazard', { width: 128, height: 64 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#111827';
  for (let i = -2; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 24, 64);
    ctx.lineTo(i * 24 + 14, 64);
    ctx.lineTo(i * 24 + 14 + 40, 0);
    ctx.lineTo(i * 24 + 40, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 5;
  ctx.strokeRect(2, 2, 124, 60);
  tex.update();
  return tex;
}

function makeDirtTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('sc_dirt', { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#8B6B43';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const k = i % 4;
    ctx.fillStyle =
      k === 0 ? 'rgba(60,40,20,0.30)' : k === 1 ? 'rgba(210,180,130,0.25)' : k === 2 ? 'rgba(90,70,45,0.28)' : 'rgba(150,120,80,0.22)';
    ctx.fillRect((i * 53) % 256, (i * 97) % 256, 2 + (i % 3), 2 + (i % 2));
  }
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

export async function buildCircuitSceneryAsync(
  ctx: SceneryCtx,
  checkpoint: () => Promise<boolean> = async () => false,
): Promise<void> {
  const { scene, quality, isLow } = ctx;
  const S = CIRCUIT_SAMPLES;
  const N = S.length;
  const L = CIRCUIT_TOTAL_LENGTH;
  const GX = SCENERY_GROUND_CX;
  const GZ = SCENERY_GROUND_CZ;
  const GW = SCENERY_GROUND_SIZE;
  const GY = SCENERY_GROUND_Y;
  const qf = quality === 'low' || isLow ? 0.42 : quality === 'medium' ? 0.78 : 1;
  const rnd = mulberry32(20260612);

  // ------------------------------------------------------------------ helpers
  const colorize = (m: Mesh, hex: string): Mesh => {
    const c = Color3.FromHexString(hex);
    const n = m.getTotalVertices();
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      a[i * 4] = c.r;
      a[i * 4 + 1] = c.g;
      a[i * 4 + 2] = c.b;
      a[i * 4 + 3] = 1;
    }
    m.setVerticesData(VertexBuffer.ColorKind, a);
    return m;
  };

  const vcMat = new StandardMaterial('sc_vc_m', scene);
  vcMat.diffuseColor = Color3.White();
  vcMat.specularColor = new Color3(0.06, 0.06, 0.06);
  vcMat.freeze();
  ctx.mats.push(vcMat);

  const glowMat = (name: string, hex: string, emissiveHex: string): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = Color3.FromHexString(hex);
    m.emissiveColor = Color3.FromHexString(emissiveHex);
    m.specularColor = Color3.Black();
    m.freeze();
    ctx.mats.push(m);
    return m;
  };

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, yaw = 0): Mesh => {
    const m = MeshBuilder.CreateBox('sc_box', { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    colorize(m, hex);
    m.material = vcMat;
    return m;
  };

  // box che parte da quota terreno (fondazione) fino a topY
  const foundationBox = (w: number, d: number, topY: number, x: number, z: number, hex: string, yaw = 0): Mesh => {
    const h = Math.max(0.2, topY - (GY - 0.1));
    return box(w, h, d, x, GY - 0.1 + h * 0.5, z, hex, yaw);
  };

  const instanceInto = (
    master: Mesh,
    items: { x: number; y: number; z: number; yaw: number; sx: number; sy: number; sz: number; tint?: Color3 }[],
  ): void => {
    if (items.length === 0) {
      master.dispose();
      return;
    }
    const buf = new Float32Array(items.length * 16);
    const col = new Float32Array(items.length * 4);
    const tmpM = Matrix.Identity();
    const tmpQ = new Quaternion();
    const tmpS = new Vector3();
    const tmpP = new Vector3();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      Quaternion.FromEulerAnglesToRef(0, it.yaw, 0, tmpQ);
      tmpS.set(it.sx, it.sy, it.sz);
      tmpP.set(it.x, it.y, it.z);
      Matrix.ComposeToRef(tmpS, tmpQ, tmpP, tmpM);
      tmpM.copyToArray(buf, i * 16);
      const t = it.tint;
      col[i * 4] = t ? t.r : 1;
      col[i * 4 + 1] = t ? t.g : 1;
      col[i * 4 + 2] = t ? t.b : 1;
      col[i * 4 + 3] = 1;
    }
    master.thinInstanceSetBuffer('matrix', buf, 16, true);
    master.thinInstanceSetBuffer('color', col, 4, true);
    master.thinInstanceRefreshBoundingInfo(true);
    master.isPickable = false;
    master.material = master.material ?? vcMat;
    ctx.meshes.push(master);
  };

  // campione lungo la pista a distanza assoluta (m) con offset laterale
  const atAbs = (sMeters: number, lat: number) => {
    const s = ((sMeters % L) + L) % L;
    let lo = 0;
    let hi = N - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (S[mid].s <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = S[lo];
    const b = S[(lo + 1) % N];
    const sb = lo === N - 1 ? L : b.s;
    const u = Math.min(1, Math.max(0, (s - a.s) / Math.max(1e-6, sb - a.s)));
    const px = a.pos.x + (b.pos.x - a.pos.x) * u;
    const py = a.pos.y + (b.pos.y - a.pos.y) * u;
    const pz = a.pos.z + (b.pos.z - a.pos.z) * u;
    let dx = a.dir.x + (b.dir.x - a.dir.x) * u;
    let dz = a.dir.z + (b.dir.z - a.dir.z) * u;
    const dl = Math.max(1e-6, Math.hypot(dx, dz));
    dx /= dl;
    dz /= dl;
    const rx = -dz;
    const rz = dx;
    const hw = a.halfWidth + (b.halfWidth - a.halfWidth) * u;
    return { x: px + rx * lat, y: py, z: pz + rz * lat, yaw: Math.atan2(dx, dz), hw, rx, rz, dx, dz, cx: px, cz: pz };
  };
  const sFin = S[CIRCUIT_FINISH_SAMPLE_IDX].s;
  const atFin = (sd: number, lat: number) => atAbs(sFin + sd, lat);

  // curvatura locale
  const radiusAt = (i: number): { r: number; sign: number } => {
    const a = S[(i - 3 + N) % N].pos;
    const b = S[i].pos;
    const c = S[(i + 3) % N].pos;
    const ab = Math.hypot(b.x - a.x, b.z - a.z);
    const bc = Math.hypot(c.x - b.x, c.z - b.z);
    const ca = Math.hypot(a.x - c.x, a.z - c.z);
    const cr = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    const r = (ab * bc * ca) / (2 * Math.abs(cr) + 1e-6);
    return { r: Math.min(r, 4000), sign: cr > 0 ? 1 : -1 };
  };
  const radii: { r: number; sign: number }[] = [];
  for (let i = 0; i < N; i++) radii.push(radiusAt(i));

  // Distanza libera continua dall'asfalto di una lista di campioni
  const roadEdgeDist = (x: number, z: number, list: typeof CIRCUIT_SAMPLES, closed: boolean): number => {
    let best = 1e9;
    const count = closed ? list.length : Math.max(0, list.length - 1);
    for (let i = 0; i < count; i++) {
      const a = list[i];
      const b = list[(i + 1) % list.length];
      const vx = b.pos.x - a.pos.x;
      const vz = b.pos.z - a.pos.z;
      const lenSq = vx * vx + vz * vz;
      const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.pos.x) * vx + (z - a.pos.z) * vz) / lenSq)) : 0;
      const qx = a.pos.x + vx * u;
      const qz = a.pos.z + vz * u;
      const hw = a.halfWidth + (b.halfWidth - a.halfWidth) * u;
      const free = Math.hypot(x - qx, z - qz) - hw;
      if (free < best) best = free;
    }
    return best;
  };
  const altRoadClearance = (x: number, z: number): number => roadEdgeDist(x, z, CIRCUIT_ALT_SAMPLES, false);
  const anyRoadAsphaltClearance = (x: number, z: number): number =>
    Math.min(roadEdgeDist(x, z, S, true), altRoadClearance(x, z));
  const isForkOpenNear = (idx: number, side: number, margin = 2): boolean => {
    for (let o = -margin; o <= margin; o++) {
      if (isForkJunctionOpen(false, (idx + o + N) % N, side)) return true;
    }
    return false;
  };

  // distanza libera dalla pista (tiene conto di terrapieno e spalle)
  const trackClearance = (x: number, z: number): number => {
    let best = 1e9;
    for (let i = 0; i < N; i += 1) {
      const sp = S[i];
      const dx = x - sp.pos.x;
      const dz = z - sp.pos.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const free = d - (sp.halfWidth + 3.2 + 4 + (Math.max(0, sp.pos.y) + 2) * 2.3);
      if (free < best) best = free;
    }
    for (let i = 0; i < CIRCUIT_ALT_SAMPLES.length; i++) {
      const sp = CIRCUIT_ALT_SAMPLES[i];
      const dx = x - sp.pos.x;
      const dz = z - sp.pos.z;
      const free = Math.sqrt(dx * dx + dz * dz) - (sp.halfWidth + 6.5);
      if (free < best) best = free;
    }
    return best;
  };

  // aree riservate (strutture, lago, paese)
  const LAKE = { x: 175, z: -165, r: 92 };
  const VILLAGE = { x0: -150, x1: -52, z0: -190, z1: 190 };
  const WINDFARM = { x: 140, z: 350, r: 120 };
  const reserved = (x: number, z: number, pad = 0): boolean => {
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 14 + pad) return true;
    if (x > VILLAGE.x0 - pad && x < VILLAGE.x1 + pad && z > VILLAGE.z0 - pad && z < VILLAGE.z1 + pad) return true;
    if (x > -70 - pad && x < 80 + pad && z > -260 - pad && z < 270 + pad) return true;
    return false;
  };

  // ------------------------------------------------- terrapieni + banchine
  const grassEmbMat = ctx.makeSurfaceMat('sc_embank_m', { tex: ctx.grassTex, metallic: 0.02, roughness: 0.94, backFaceCulling: false });
  const dirtTex = makeDirtTexture(scene);
  ctx.textures.push(dirtTex);
  const dirtMat = ctx.makeSurfaceMat('sc_dirt_m', { tex: dirtTex, metallic: 0.02, roughness: 0.95, backFaceCulling: false });

  const shoulderEnd = (k: number, side: number): number => {
    const sp = S[k];
    const L0 = sp.halfWidth + 3.2;
    const { r, sign } = radii[k];
    const inside = sign === side;
    return inside ? L0 + Math.min(4, Math.max(0.4, r * 0.82 - L0)) : L0 + 4;
  };

  const buildEmbankment = (side: -1 | 1): Mesh => {
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const rowBlocked: boolean[] = [];
    for (let i = 0; i <= N; i++) {
      const k = i % N;
      const sp = S[k];
      const { r, sign } = radii[k];
      const inside = sign === side;
      const L0 = sp.halfWidth + 3.2;
      const rr = r * 0.82;
      const lat1 = shoulderEnd(k, side);
      const run = (Math.max(0, sp.pos.y) + 2.0) * 2.3;
      const lat2 = lat1 + (inside ? Math.min(run, Math.max(0.6, rr - lat1)) : run);
      const yTop = sp.pos.y - 0.07;
      const ys = [yTop, yTop - 0.04, GY - 0.15];
      const lats = [L0, lat1, lat2];
      let blocked = isForkJunctionOpen(false, k, side);
      for (let j = 0; j < 3; j++) {
        const x = sp.pos.x + sp.right.x * side * lats[j];
        const z = sp.pos.z + sp.right.z * side * lats[j];
        pos.push(x, ys[j], z);
        uvs.push((x - GX) / GW + 0.5, 0.5 - (z - GZ) / GW);
        if (!blocked && altRoadClearance(x, z) < 2.2) blocked = true;
      }
      if (!blocked) {
        for (const frac of [0.25, 0.5, 0.75]) {
          const latMid = L0 + (lat2 - L0) * frac;
          const mx = sp.pos.x + sp.right.x * side * latMid;
          const mz = sp.pos.z + sp.right.z * side * latMid;
          if (altRoadClearance(mx, mz) < 2.2) {
            blocked = true;
            break;
          }
        }
      }
      rowBlocked.push(blocked);
    }
    for (let i = 0; i < N; i++) {
      if (rowBlocked[i] || rowBlocked[i + 1]) continue;
      for (let j = 0; j < 2; j++) {
        const a = i * 3 + j;
        const b = a + 1;
        const c = a + 3;
        const d = a + 4;
        if (side > 0) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.normals = normals;
    vd.uvs = uvs;
    const m = new Mesh(`sc_embank_${side}`, scene);
    vd.applyToMesh(m);
    return m;
  };
  for (const side of [-1, 1] as const) {
    const m = buildEmbankment(side);
    m.material = grassEmbMat;
    m.isPickable = false;
    m.freezeWorldMatrix();
    ctx.meshes.push(m);
    if (await checkpoint()) return;
  }

  // vie di fuga (ghiaia / terra) all'esterno delle curve
  const cornerOf: number[] = new Array(N).fill(-1);
  {
    let cid = -1;
    let inC = false;
    for (let i = 0; i < N; i++) {
      const isC = radii[i].r < 120;
      if (isC && !inC) cid++;
      inC = isC;
      cornerOf[i] = isC ? cid : -1;
    }
    if (cornerOf[0] >= 0 && cornerOf[N - 1] >= 0) {
      const last = cornerOf[N - 1];
      for (let i = 0; i < N && cornerOf[i] === 0; i++) cornerOf[i] = last;
    }
  }
  const buildTrap = (side: -1 | 1, kind: number): Mesh | null => {
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const rowBlocked: boolean[] = [];
    for (let i = 0; i <= N; i++) {
      const k = i % N;
      const sp = S[k];
      const L0 = sp.halfWidth + 3.2;
      const lat1 = shoulderEnd(k, side) + 0.3;
      const y = sp.pos.y - 0.045;
      let blocked = isForkJunctionOpen(false, k, side);
      for (const lat of [L0 - 0.1, lat1]) {
        const px = sp.pos.x + sp.right.x * side * lat;
        const pz = sp.pos.z + sp.right.z * side * lat;
        pos.push(px, y, pz);
        if (!blocked && altRoadClearance(px, pz) < 2.4) blocked = true;
      }
      rowBlocked.push(blocked);
      const v = sp.s * 0.09;
      uvs.push(0, v, 1, v);
    }
    for (let i = 0; i < N; i++) {
      const k = i % N;
      const c = cornerOf[k];
      if (c < 0 || c % 2 !== kind) continue;
      if (radii[k].sign === side) continue; // solo lato esterno
      if (rowBlocked[i] || rowBlocked[i + 1]) continue;
      const b0 = i * 2;
      if (side > 0) idx.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3);
      else idx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
    }
    if (idx.length === 0) return null;
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.normals = normals;
    vd.uvs = uvs;
    const m = new Mesh(`sc_trap_${side}_${kind}`, scene);
    vd.applyToMesh(m);
    return m;
  };
  const trapGravelMat = ctx.makeSurfaceMat('sc_trap_gravel_m', { tex: ctx.gravelTex, metallic: 0.02, roughness: 0.92, backFaceCulling: false });
  for (const side of [-1, 1] as const) {
    for (const kind of [0, 1]) {
      const m = buildTrap(side, kind);
      if (!m) continue;
      m.material = kind === 0 ? trapGravelMat : dirtMat;
      m.isPickable = false;
      m.freezeWorldMatrix();
      ctx.meshes.push(m);
    }
    if (await checkpoint()) return;
  }

  // ------------------------------------------- barriere di gomme + cartelli
  const tireRed: { x: number; y: number; z: number; yaw: number; sx: number; sy: number; sz: number }[] = [];
  const tireWhite: typeof tireRed = [];
  const hazardItems: typeof tireRed = [];
  const hazardPosts: typeof tireRed = [];
  {
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = cornerOf[i];
      if (c < 0) continue;
      const side = radii[i].sign === 1 ? -1 : 1; // lato esterno
      if (isForkOpenNear(i, side, 2)) continue;
      for (const frac of [0, 0.5]) {
        const p = atAbs(S[i].s + frac * (S[(i + 1) % N].s - S[i].s + (i === N - 1 ? L : 0)), side * (S[i].halfWidth + 2.35));
        if (anyRoadAsphaltClearance(p.x, p.z) < 1.8) continue;
        const arr = n++ % 2 === 0 ? tireRed : tireWhite;
        arr.push({ x: p.x, y: p.y + 0.62, z: p.z, yaw: p.yaw, sx: 1, sy: 1, sz: 1 });
      }
      if (i % 2 === 0 && radii[i].r < 95) {
        const p = atAbs(S[i].s, side * (S[i].halfWidth + 5.2));
        if (anyRoadAsphaltClearance(p.x, p.z) < 3.4) continue;
        if (
          anyRoadAsphaltClearance(p.x + p.dx * 1.4, p.z + p.dz * 1.4) < 2.6 ||
          anyRoadAsphaltClearance(p.x - p.dx * 1.4, p.z - p.dz * 1.4) < 2.6
        ) {
          continue;
        }
        hazardPosts.push({ x: p.x, y: p.y + 0.9, z: p.z, yaw: p.yaw, sx: 1, sy: 1, sz: 1 });
        const yawFace = Math.atan2(-side * p.rx, -side * p.rz);
        hazardItems.push({ x: p.x, y: p.y + 2.1, z: p.z, yaw: yawFace, sx: 1, sy: 1, sz: 1 });
      }
    }
  }
  {
    const mk = (hex: string): Mesh => {
      const m = MeshBuilder.CreateBox('sc_tire', { width: 1.5, height: 1.25, depth: 2.1 }, scene);
      colorize(m, hex);
      m.material = vcMat;
      return m;
    };
    instanceInto(mk('#DC2626'), tireRed);
    instanceInto(mk('#F1F5F9'), tireWhite);
    const post = MeshBuilder.CreateBox('sc_hz_post', { width: 0.14, height: 1.8, depth: 0.14 }, scene);
    colorize(post, '#475569');
    post.material = vcMat;
    instanceInto(post, hazardPosts);
    const hzTex = makeHazardTexture(scene);
    ctx.textures.push(hzTex);
    const hzMat = new StandardMaterial('sc_hz_m', scene);
    hzMat.diffuseTexture = hzTex;
    hzMat.emissiveColor = new Color3(0.28, 0.28, 0.22);
    hzMat.specularColor = Color3.Black();
    hzMat.freeze();
    ctx.mats.push(hzMat);
    const board = MeshBuilder.CreateBox('sc_hz_board', { width: 2.4, height: 1.2, depth: 0.1 }, scene);
    board.material = hzMat;
    instanceInto(board, hazardItems);
  }
  if (await checkpoint()) return;

  // -------------------------------------------------------------- lampioni
  {
    const poles: typeof tireRed = [];
    const heads: typeof tireRed = [];
    const addLamp = (sAbs: number, side: number) => {
      const sWrap = ((sAbs % L) + L) % L;
      const k = Math.min(N - 1, Math.floor((sWrap / L) * N));
      if (isForkOpenNear(k, side, 2)) return;
      const base = atAbs(sAbs, 0);
      const p = atAbs(sAbs, side * (base.hw + 4.6));
      if (anyRoadAsphaltClearance(p.x, p.z) < 3.0) return;
      const hx = p.x - side * p.rx * 1.2;
      const hz = p.z - side * p.rz * 1.2;
      if (anyRoadAsphaltClearance(hx, hz) < 2.2) return;
      poles.push({ x: p.x, y: p.y + 4.6, z: p.z, yaw: p.yaw, sx: 1, sy: 1, sz: 1 });
      heads.push({ x: hx, y: p.y + 9.15, z: hz, yaw: p.yaw, sx: 1, sy: 1, sz: 1 });
    };
    for (let sd = -230; sd <= 235; sd += 38) {
      addLamp(sFin + sd, -1);
      addLamp(sFin + sd + 19, 1);
    }
    // lampioni lungo le curve principali del lato ovest e sud
    for (let sd = 600; sd < L - 300; sd += 130) {
      const p = atAbs(sFin + sd, 0);
      if (radii[Math.min(N - 1, Math.floor((((sFin + sd) % L) / L) * N))].r < 90) continue;
      addLamp(sFin + sd, p.rx > 0 ? 1 : -1);
    }
    const pole = MeshBuilder.CreateCylinder('sc_pole', { height: 9.2, diameterTop: 0.14, diameterBottom: 0.26, tessellation: 6 }, scene);
    colorize(pole, '#64748B');
    pole.material = vcMat;
    instanceInto(pole, poles);
    const head = MeshBuilder.CreateBox('sc_lamp', { width: 1.8, height: 0.22, depth: 0.55 }, scene);
    head.material = glowMat('sc_lamp_m', '#FEF3C7', '#FDE68A');
    instanceInto(head, heads);
  }

  // -------------------------------------------------- archi sponsor / bivio
  {
    const defs: { s: number; title: string; color: string }[] = [
      { s: sFin - 260 + L, title: 'VELTRIX RING', color: '#38BDF8' },
      { s: sFin + L * 0.12, title: 'TURBO CLIMB', color: '#F97316' },
      { s: S[CIRCUIT_ALT_SPLIT_MAIN_IDX].s - 85, title: 'SCORCIATOIA >>', color: '#F59E0B' },
      { s: sFin + L * 0.43, title: 'NITRO STRAIGHT', color: '#22C55E' },
      { s: sFin + L * 0.66, title: 'WEST HILLS', color: '#A855F7' },
      { s: sFin + L * 0.86, title: 'LAST SECTOR', color: '#EF4444' },
    ];
    const archMat = new StandardMaterial('sc_arch_m', scene);
    archMat.diffuseColor = Color3.FromHexString('#334155');
    archMat.specularColor = new Color3(0.2, 0.2, 0.2);
    archMat.freeze();
    ctx.mats.push(archMat);
    for (const d of defs) {
      const p = atAbs(d.s, 0);
      const node = new TransformNode(`sc_arch_${d.title}`, scene);
      node.position.set(p.x, p.y, p.z);
      node.rotation.y = p.yaw;
      ctx.nodes.push(node);
      const half = p.hw + 1.9;
      const topY = 8.6;
      for (const sx of [-1, 1]) {
        const h = topY + p.y - (GY - 0.1);
        const leg = MeshBuilder.CreateBox('sc_arch_leg', { width: 0.9, height: h, depth: 0.9 }, scene);
        leg.position.set(sx * half, GY - 0.1 - p.y + h * 0.5, 0);
        leg.material = archMat;
        leg.parent = node;
        ctx.meshes.push(leg);
      }
      const beam = MeshBuilder.CreateBox('sc_arch_beam', { width: half * 2 + 1.8, height: 2.2, depth: 1.0 }, scene);
      beam.position.set(0, topY, 0);
      beam.material = archMat;
      beam.parent = node;
      ctx.meshes.push(beam);
      const tex = makeTitleTexture(scene, d.title, d.color);
      ctx.textures.push(tex);
      const sm = new StandardMaterial(`sc_arch_sign_${d.title}`, scene);
      sm.diffuseTexture = tex;
      sm.emissiveTexture = tex;
      sm.emissiveColor = new Color3(0.55, 0.55, 0.55);
      sm.specularColor = Color3.Black();
      ctx.mats.push(sm);
      for (const f of [-1, 1] as const) {
        const plane = createBannerSignQuad('sc_arch_sign', half * 2 + 1.2, 2.0, f, scene);
        plane.position.set(0, topY, f * 0.54);
        plane.material = sm;
        plane.parent = node;
        ctx.meshes.push(plane);
      }
      if (await checkpoint()) return;
    }
  }

  // ------------------------------------------------------------ tribune
  {
    const parts: Mesh[] = [];
    const crowdItems: { x: number; y: number; z: number; yaw: number; sx: number; sy: number; sz: number; tint: Color3 }[] = [];
    const palette = ['#EF4444', '#3B82F6', '#FACC15', '#F8FAFC', '#22C55E', '#F97316', '#A855F7', '#14B8A6'].map((h) => Color3.FromHexString(h));
    const buildStand = (sd0: number, sd1: number, side: -1 | 1, tiers: number) => {
      const mid = atFin((sd0 + sd1) * 0.5, 0);
      const len = Math.abs(sd1 - sd0);
      const baseLat = S[0].halfWidth + 9;
      for (let t = 0; t < tiers; t++) {
        const lat = side * (baseLat + t * 2.1 + 1);
        const p = atFin((sd0 + sd1) * 0.5, lat);
        const topY = mid.y + 0.9 + t * 1.05;
        parts.push(foundationBox(2.1, len, topY, p.x, p.z, t % 2 === 0 ? '#CBD5E1' : '#94A3B8', p.yaw));
        // spettatori
        const count = Math.floor((len / 1.25) * qf);
        for (let c = 0; c < count; c++) {
          const sd = sd0 + ((c + 0.5) / count) * (sd1 - sd0);
          const q = atFin(sd, lat + (rnd() - 0.5) * 0.6);
          crowdItems.push({
            x: q.x,
            y: topY + 0.45,
            z: q.z,
            yaw: q.yaw,
            sx: 1,
            sy: 0.8 + rnd() * 0.5,
            sz: 1,
            tint: palette[Math.floor(rnd() * palette.length)],
          });
        }
      }
      // tetto
      const roofLat = side * (baseLat + (tiers * 2.1) * 0.5 + 0.5);
      const rp = atFin((sd0 + sd1) * 0.5, roofLat);
      const roofY = mid.y + tiers * 1.05 + 4.8;
      parts.push(box(tiers * 2.1 + 3, 0.35, len + 2, rp.x, roofY, rp.z, '#E2E8F0', rp.yaw));
      parts.push(box(tiers * 2.1 + 3, 0.7, len + 2, rp.x, roofY + 0.45, rp.z, side < 0 ? '#DC2626' : '#2563EB', rp.yaw));
      for (const e of [sd0, sd1]) {
        for (const off of [0, tiers * 2.1]) {
          const pp = atFin(e, side * (baseLat + off + 1));
          const h = roofY - (GY - 0.1);
          parts.push(box(0.5, h, 0.5, pp.x, GY - 0.1 + h * 0.5, pp.z, '#475569', pp.yaw));
        }
      }
    };
    // la box usa width lungo X locale; i box vanno allineati col rettilineo (yaw ~0): gestito sotto
    buildStand(-195, -65, -1, 6);
    buildStand(28, 158, -1, 6);
    buildStand(40, 150, 1, 4);
    ctx.mergeChunk('sc_stands', parts, ctx.structLodDist);
    const crowdMaster = MeshBuilder.CreateBox('sc_crowd', { width: 0.55, height: 0.9, depth: 0.55 }, scene);
    colorize(crowdMaster, '#FFFFFF');
    crowdMaster.material = vcMat;
    instanceInto(crowdMaster, crowdItems);
  }
  if (await checkpoint()) return;

  // ----------------------------------------------- paddock, box e torre
  {
    const parts: Mesh[] = [];
    const colors = ['#EF4444', '#3B82F6', '#F59E0B', '#10B981', '#8B5CF6', '#F8FAFC', '#EC4899', '#06B6D4'];
    const lat = S[0].halfWidth + 20;
    for (let i = 0; i < 9; i++) {
      const sd = -225 + i * 13.5;
      const p = atFin(sd, lat);
      parts.push(foundationBox(9, 12, p.y + 5.2, p.x, p.z, '#E5E7EB', p.yaw));
      const door = atFin(sd, lat - 6.05);
      parts.push(box(7.4, 3.6, 0.3, door.x, door.y + 2.0, door.z, colors[i % colors.length], door.yaw + Math.PI / 2));
      parts.push(box(10, 0.5, 14, p.x, p.y + 5.5, p.z, '#475569', p.yaw));
    }
    // torre di controllo
    const t = atFin(-12, lat + 12);
    parts.push(foundationBox(10, 10, t.y + 18, t.x, t.z, '#CBD5E1', t.yaw));
    parts.push(box(12, 3.4, 12, t.x, t.y + 19.7, t.z, '#0EA5E9', t.yaw));
    parts.push(box(13, 0.7, 13, t.x, t.y + 21.7, t.z, '#334155', t.yaw));
    const ant = MeshBuilder.CreateCylinder('sc_ant', { height: 9, diameter: 0.28, tessellation: 5 }, scene);
    ant.position.set(t.x, t.y + 26, t.z);
    colorize(ant, '#EF4444');
    ant.material = vcMat;
    parts.push(ant);
    ctx.mergeChunk('sc_paddock', parts, ctx.structLodDist);
  }

  // ------------------------------------------------------- cartelloni
  {
    const titles: [string, string][] = [
      ['VELTRIX', '#38BDF8'],
      ['TURBO', '#F97316'],
      ['NITRO', '#22C55E'],
      ['SPEED', '#EF4444'],
      ['DRIFT', '#A855F7'],
      ['RACE ON', '#FACC15'],
    ];
    const byMat: Mesh[][] = titles.map(() => []);
    const mats = titles.map(([t, c]) => {
      const tex = makeTitleTexture(scene, t, c, '#111827');
      ctx.textures.push(tex);
      const m = new StandardMaterial(`sc_bb_${t}`, scene);
      m.diffuseTexture = tex;
      m.emissiveTexture = tex;
      m.emissiveColor = new Color3(0.45, 0.45, 0.45);
      m.specularColor = Color3.Black();
      m.freeze();
      ctx.mats.push(m);
      return m;
    });
    const postParts: Mesh[] = [];
    let n = 0;
    const place = (sAbs: number, side: number) => {
      const sWrap = ((sAbs % L) + L) % L;
      const k = Math.min(N - 1, Math.floor((sWrap / L) * N));
      if (isForkOpenNear(k, side, 3)) return;
      const base = atAbs(sAbs, 0);
      const lat = side * (base.hw + 6.2);
      const p = atAbs(sAbs, lat);
      if (anyRoadAsphaltClearance(p.x, p.z) < 3.6) return;
      if (
        anyRoadAsphaltClearance(p.x + p.dx * 5.2, p.z + p.dz * 5.2) < 3.0 ||
        anyRoadAsphaltClearance(p.x - p.dx * 5.2, p.z - p.dz * 5.2) < 3.0
      ) {
        return;
      }
      const mi = n++ % titles.length;
      const yawFace = Math.atan2(side * p.rx, side * p.rz);
      const b = createBannerSignQuad('sc_bb', 11, 2.8, -1, scene);
      b.position.set(p.x, p.y + 4.4, p.z);
      b.rotation.y = yawFace;
      byMat[mi].push(b);
      const back = MeshBuilder.CreateBox('sc_bb_back', { width: 11.3, height: 3.1, depth: 0.2 }, scene);
      back.position.set(p.x + Math.sin(yawFace) * 0.14, p.y + 4.4, p.z + Math.cos(yawFace) * 0.14);
      back.rotation.y = yawFace;
      colorize(back, '#1F2937');
      back.material = vcMat;
      postParts.push(back);
      for (const k of [-3.6, 3.6]) {
        const lx = Math.cos(yawFace) * k;
        const lz = -Math.sin(yawFace) * k;
        const h = p.y + 3.2 - (GY - 0.1);
        postParts.push(box(0.35, h, 0.35, p.x + lx, GY - 0.1 + h * 0.5, p.z + lz, '#475569'));
      }
    };
    for (const sd of [-200, -120, 60, 130]) place(sFin + sd, 1);
    for (const f of [0.1, 0.17, 0.26, 0.34, 0.48, 0.55, 0.62, 0.70, 0.78, 0.92]) {
      const sAbs = sFin + L * f;
      const k = Math.min(N - 1, Math.floor((((sAbs % L) + L) % L / L) * N));
      if (radii[k].r < 140) continue;
      place(sAbs, n % 2 === 0 ? 1 : -1);
    }
    byMat.forEach((list, mi) => {
      for (const m of list) m.material = mats[mi];
      if (list.length > 0) ctx.mergeChunk(`sc_bb_${mi}`, list, ctx.propLodDist + 80);
    });
    ctx.mergeChunk('sc_bb_posts', postParts, ctx.propLodDist + 80);
  }
  if (await checkpoint()) return;

  // ---------------------------------------------------------------- lago
  {
    const shore = MeshBuilder.CreateCylinder('sc_shore', { height: 0.16, diameter: (LAKE.r + 9) * 2, tessellation: 40 }, scene);
    shore.position.set(LAKE.x, GY + 0.0, LAKE.z);
    colorize(shore, '#D6C08A');
    shore.material = vcMat;
    shore.isPickable = false;
    ctx.meshes.push(shore);
    const water = MeshBuilder.CreateCylinder('sc_lake', { height: 0.12, diameter: LAKE.r * 2, tessellation: 40 }, scene);
    water.position.set(LAKE.x, GY + 0.1, LAKE.z);
    const wm = new StandardMaterial('sc_lake_m', scene);
    wm.diffuseColor = Color3.FromHexString('#1D8FB8');
    wm.emissiveColor = new Color3(0.03, 0.14, 0.2);
    wm.specularColor = new Color3(0.7, 0.8, 0.9);
    wm.specularPower = 90;
    wm.alpha = 0.92;
    wm.freeze();
    ctx.mats.push(wm);
    water.material = wm;
    water.isPickable = false;
    ctx.meshes.push(water);
    const props: Mesh[] = [];
    // molo
    const dockAng = 2.4;
    for (let i = 0; i < 7; i++) {
      const d = LAKE.r - 18 + i * 4.8;
      props.push(box(3.2, 0.35, 4.9, LAKE.x + Math.cos(dockAng) * d, GY + 0.5, LAKE.z + Math.sin(dockAng) * d, '#8B5E34', -dockAng + Math.PI / 2));
    }
    // barche a vela
    const boats: [number, number, string][] = [[-35, 22, '#EF4444'], [30, -40, '#FACC15']];
    for (const [bx, bz, hex] of boats) {
      const x = LAKE.x + bx;
      const z = LAKE.z + bz;
      props.push(box(2.0, 0.8, 6.0, x, GY + 0.55, z, '#F8FAFC', 0.6));
      const mast = MeshBuilder.CreateCylinder('sc_mast', { height: 8, diameter: 0.18, tessellation: 5 }, scene);
      mast.position.set(x, GY + 4.4, z);
      colorize(mast, '#CBD5E1');
      mast.material = vcMat;
      props.push(mast);
      const sail = MeshBuilder.CreateCylinder('sc_sail', { height: 7, diameterTop: 0.05, diameterBottom: 3.4, tessellation: 3 }, scene);
      sail.position.set(x + 0.4, GY + 4.2, z);
      sail.rotation.y = 0.6;
      sail.scaling.z = 0.08;
      colorize(sail, hex);
      sail.material = vcMat;
      props.push(sail);
    }
    ctx.mergeChunk('sc_lake_props', props, ctx.propLodDist + 120);
  }

  // ----------------------------------------------------------- paese
  {
    const parts: Mesh[] = [];
    const wall = ['#F5E6C8', '#F9D5A7', '#E8EEF2', '#F3B6A0', '#D9E4C0'];
    const roof = ['#B45309', '#9A3412', '#7C2D12', '#991B1B'];
    let placed = 0;
    for (let gx = 0; gx < 4; gx++) {
      for (let gz = 0; gz < 9; gz++) {
        if (placed > 26 * qf + 6) break;
        const x = VILLAGE.x0 + 12 + gx * 24 + (rnd() - 0.5) * 6;
        const z = VILLAGE.z0 + 14 + gz * 40 + (rnd() - 0.5) * 8;
        if (trackClearance(x, z) < 6) continue;
        const w = 8 + rnd() * 5;
        const d = 8 + rnd() * 4;
        const h = 4.2 + rnd() * 3;
        const yaw = (rnd() - 0.5) * 0.3;
        parts.push(box(w, h, d, x, GY + h * 0.5, z, wall[(gx + gz * 3) % wall.length], yaw));
        const rf = MeshBuilder.CreateCylinder('sc_roof', { height: 3.2, diameterTop: 0.3, diameterBottom: Math.max(w, d) * 1.32, tessellation: 4 }, scene);
        rf.position.set(x, GY + h + 1.6, z);
        rf.rotation.y = Math.PI / 4 + yaw;
        rf.scaling.x = w / Math.max(w, d);
        rf.scaling.z = d / Math.max(w, d);
        colorize(rf, roof[(gx * 2 + gz) % roof.length]);
        rf.material = vcMat;
        parts.push(rf);
        parts.push(box(1, 2.6, 1, x + w * 0.25, GY + h + 2.4, z, '#6B7280', yaw));
        placed++;
      }
    }
    // chiesa con campanile
    const cx = -100;
    const cz = 0;
    parts.push(box(10, 7, 16, cx, GY + 3.5, cz, '#F8FAFC'));
    parts.push(box(5, 20, 5, cx, GY + 10, cz - 11, '#E2E8F0'));
    const spire = MeshBuilder.CreateCylinder('sc_spire', { height: 8, diameterTop: 0.1, diameterBottom: 6, tessellation: 4 }, scene);
    spire.position.set(cx, GY + 24, cz - 11);
    spire.rotation.y = Math.PI / 4;
    colorize(spire, '#7F1D1D');
    spire.material = vcMat;
    parts.push(spire);
    ctx.mergeChunk('sc_village', parts, ctx.structLodDist);
  }
  if (await checkpoint()) return;

  // ------------------------------------------------ parco eolico (SE)
  {
    const towers: Mesh[] = [];
    const spots: [number, number][] = [[85, 275], [150, 300], [205, 350], [95, 385], [160, 430], [225, 440]];
    spots.forEach(([wx, wz], i) => {
      if (trackClearance(wx, wz) < 25) return;
      const pole = MeshBuilder.CreateCylinder(`sc_wt_${i}`, { height: 44, diameterTop: 1.3, diameterBottom: 2.6, tessellation: 8 }, scene);
      pole.position.set(wx, GY + 22, wz);
      colorize(pole, '#F1F5F9');
      pole.material = vcMat;
      towers.push(pole);
      const rotor = new TransformNode(`sc_rotor_${i}`, scene);
      rotor.position.set(wx, GY + 44, wz);
      rotor.rotation.y = i * 0.8;
      ctx.nodes.push(rotor);
      const hub = MeshBuilder.CreateSphere(`sc_hub_${i}`, { diameter: 2.2, segments: 6 }, scene);
      colorize(hub, '#E2E8F0');
      hub.material = vcMat;
      hub.parent = rotor;
      ctx.meshes.push(hub);
      for (let b = 0; b < 3; b++) {
        const pivot = new TransformNode(`sc_bp_${i}_${b}`, scene);
        pivot.rotation.z = (b * Math.PI * 2) / 3;
        pivot.parent = rotor;
        const blade = MeshBuilder.CreateBox(`sc_bl_${i}_${b}`, { width: 1.2, height: 15, depth: 0.3 }, scene);
        blade.position.y = 8;
        colorize(blade, '#F8FAFC');
        blade.material = vcMat;
        blade.parent = pivot;
        ctx.meshes.push(blade);
      }
      ctx.turbineRotors.push(rotor);
    });
    ctx.mergeChunk('sc_wt_towers', towers, ctx.structLodDist + 200);
  }

  // ------------------------------------------------------------ alberi
  {
    const pineProto = (): Mesh => {
      const t = colorize(MeshBuilder.CreateCylinder('t', { height: 2.2, diameterTop: 0.5, diameterBottom: 0.8, tessellation: 5 }, scene), '#5B3A1E');
      t.position.y = 1.1;
      const c0 = colorize(MeshBuilder.CreateCylinder('c0', { height: 3.6, diameterTop: 0.3, diameterBottom: 4.6, tessellation: 7 }, scene), '#1E5B34');
      c0.position.y = 3.6;
      const c1 = colorize(MeshBuilder.CreateCylinder('c1', { height: 3.0, diameterTop: 0.2, diameterBottom: 3.6, tessellation: 7 }, scene), '#256B3C');
      c1.position.y = 5.5;
      const c2 = colorize(MeshBuilder.CreateCylinder('c2', { height: 2.6, diameterTop: 0.05, diameterBottom: 2.5, tessellation: 7 }, scene), '#2C7D45');
      c2.position.y = 7.2;
      return Mesh.MergeMeshes([t, c0, c1, c2], true, true) as Mesh;
    };
    const oakProto = (): Mesh => {
      const t = colorize(MeshBuilder.CreateCylinder('t', { height: 3.4, diameterTop: 0.6, diameterBottom: 1.0, tessellation: 5 }, scene), '#6B4423');
      t.position.y = 1.7;
      const c = colorize(MeshBuilder.CreatePolyhedron('c', { type: 2, size: 2.7 }, scene), '#3F8F3A');
      c.position.y = 5.0;
      c.scaling.y = 0.9;
      const c2 = colorize(MeshBuilder.CreatePolyhedron('c2', { type: 2, size: 1.8 }, scene), '#4FA346');
      c2.position.set(1.2, 6.2, 0.6);
      return Mesh.MergeMeshes([t, c, c2], true, true) as Mesh;
    };
    const bushProto = (): Mesh => colorize(MeshBuilder.CreatePolyhedron('bush', { type: 2, size: 1.0 }, scene), '#356F2E');

    const quadItems = (): { pine: typeof tireRed; oak: typeof tireRed; bush: typeof tireRed }[] =>
      [0, 1, 2, 3].map(() => ({ pine: [], oak: [], bush: [] }));
    const quads = quadItems();
    const tintFor = (): Color3 => {
      const v = 0.82 + rnd() * 0.3;
      const hueShift = rnd();
      return new Color3(v * (hueShift > 0.85 ? 1.25 : 1), v, v * (hueShift < 0.2 ? 1.15 : 0.95));
    };
    const addTree = (x: number, z: number, kind: 'pine' | 'oak' | 'bush') => {
      const q = (x >= GX ? 1 : 0) + (z >= GZ ? 2 : 0);
      const sc = kind === 'bush' ? 0.9 + rnd() * 1.1 : 0.85 + rnd() * 0.9;
      (quads[q][kind] as { x: number; y: number; z: number; yaw: number; sx: number; sy: number; sz: number; tint: Color3 }[]).push({
        x,
        y: GY - 0.05,
        z,
        yaw: rnd() * Math.PI * 2,
        sx: sc,
        sy: sc * (0.9 + rnd() * 0.4),
        sz: sc,
        tint: tintFor(),
      });
    };

    const target = Math.floor(1300 * qf);
    let tries = 0;
    let count = 0;
    while (count < target && tries < target * 8) {
      tries++;
      if ((tries & 63) === 0 && (await checkpoint())) return;
      const x = GX - 520 + rnd() * 1060;
      const z = GZ - 560 + rnd() * 1180;
      if (reserved(x, z, 4)) continue;
      if (trackClearance(x, z) < 6 + rnd() * 4) continue;
      // più fitto verso l'esterno, più rado nell'infield est
      const edge = Math.hypot(x - GX, z - GZ) / 700;
      if (rnd() > 0.35 + edge * 0.55) continue;
      const k = rnd();
      addTree(x, z, k < 0.5 ? 'pine' : k < 0.82 ? 'oak' : 'bush');
      count++;
    }
    // filari lungo la pista
    for (let i = 0; i < N; i += 2) {
      if ((i & 31) === 0 && (await checkpoint())) return;
      const sp = S[i];
      if (rnd() > 0.7 * qf + 0.15) continue;
      for (const side of [-1, 1]) {
        const lat = sp.halfWidth + 3.2 + 4 + (Math.max(0, sp.pos.y) + 2) * 2.3 + 4 + rnd() * 16;
        const x = sp.pos.x + sp.right.x * side * lat;
        const z = sp.pos.z + sp.right.z * side * lat;
        if (reserved(x, z, 2) || trackClearance(x, z) < 4) continue;
        addTree(x, z, rnd() < 0.55 ? 'pine' : rnd() < 0.5 ? 'oak' : 'bush');
      }
    }
    for (let qi = 0; qi < quads.length; qi++) {
      const q = quads[qi];
      if (q.pine.length) {
        const m = pineProto();
        m.name = `sc_pine_q${qi}`;
        m.material = vcMat;
        instanceInto(m, q.pine);
      }
      if (q.oak.length) {
        const m = oakProto();
        m.name = `sc_oak_q${qi}`;
        m.material = vcMat;
        instanceInto(m, q.oak);
      }
      if (q.bush.length) {
        const m = bushProto();
        m.name = `sc_bush_q${qi}`;
        m.material = vcMat;
        instanceInto(m, q.bush);
      }
      if (await checkpoint()) return;
    }
  }

  // ------------------------------------------------------------ rocce
  {
    const items: { x: number; y: number; z: number; yaw: number; sx: number; sy: number; sz: number; tint: Color3 }[] = [];
    const greys = ['#7C7F85', '#8A8D92', '#6B6E75', '#9A8F82'].map((h) => Color3.FromHexString(h));
    const want = Math.floor(190 * qf);
    let tries = 0;
    while (items.length < want && tries < want * 25) {
      tries++;
      if ((tries & 63) === 0 && (await checkpoint())) return;
      const i = Math.floor(rnd() * N);
      const sp = S[i];
      const side = rnd() < 0.5 ? -1 : 1;
      const lat = sp.halfWidth + 3.2 + 4 + (Math.max(0, sp.pos.y) + 2) * 2.3 + 3 + rnd() * 22;
      const x = sp.pos.x + sp.right.x * side * lat;
      const z = sp.pos.z + sp.right.z * side * lat;
      if (reserved(x, z, 2) || trackClearance(x, z) < 3) continue;
      const cluster = 1 + Math.floor(rnd() * 3);
      for (let c = 0; c < cluster; c++) {
        const s = 1.1 + rnd() * 3.4;
        items.push({
          x: x + (rnd() - 0.5) * 5,
          y: GY + s * 0.18,
          z: z + (rnd() - 0.5) * 5,
          yaw: rnd() * Math.PI,
          sx: s * (0.9 + rnd() * 0.6),
          sy: s * (0.55 + rnd() * 0.35),
          sz: s * (0.9 + rnd() * 0.6),
          tint: greys[Math.floor(rnd() * greys.length)],
        });
      }
    }
    const rock = MeshBuilder.CreatePolyhedron('sc_rock', { type: 1, size: 1.1 }, scene);
    colorize(rock, '#FFFFFF');
    rock.material = vcMat;
    instanceInto(rock, items);
  }
  if (await checkpoint()) return;

  // ------------------------------------------- colline lontane + montagne
  {
    const hills: Mesh[] = [];
    const greens = ['#3B7D3A', '#478A3F', '#2F6B35', '#5A9446'];
    const wantH = Math.floor(22 * qf) + 4;
    let tries = 0;
    while (hills.length < wantH && tries < 600) {
      tries++;
      const ang = rnd() * Math.PI * 2;
      const rad = 560 + rnd() * 240;
      const x = GX + Math.cos(ang) * rad * 1.05;
      const z = GZ + Math.sin(ang) * rad * 1.1;
      if (trackClearance(x, z) < 70) continue;
      const h = MeshBuilder.CreateSphere('sc_hill', { diameter: 1, segments: 8 }, scene);
      const w = 150 + rnd() * 160;
      const ht = 26 + rnd() * 38;
      h.scaling.set(w, ht, w * (0.7 + rnd() * 0.5));
      h.position.set(x, GY - ht * 0.18, z);
      h.rotation.y = rnd() * Math.PI;
      colorize(h, greens[Math.floor(rnd() * greens.length)]);
      h.material = vcMat;
      hills.push(h);
    }
    ctx.mergeChunk('sc_hills', hills);

    const quad: Mesh[][] = [[], [], [], []];
    const mountainCount = Math.floor(26 * (qf + 0.3));
    for (let m = 0; m < mountainCount; m++) {
      const ang = (m / mountainCount) * Math.PI * 2 + rnd() * 0.12;
      const rad = 880 + rnd() * 120;
      const mx = GX + Math.cos(ang) * rad;
      const mz = GZ + Math.sin(ang) * rad;
      const h = 130 + rnd() * 190;
      const mtn = MeshBuilder.CreateCylinder('sc_mtn', { height: h, diameterTop: 8, diameterBottom: 260 + rnd() * 160, tessellation: 7 }, scene);
      mtn.position.set(mx, GY + h * 0.5 - 4, mz);
      mtn.rotation.y = rnd() * 3;
      colorize(mtn, h > 250 ? '#6B7280' : '#4B6B52');
      mtn.material = vcMat;
      const qi = (mx >= GX ? 1 : 0) + (mz >= GZ ? 2 : 0);
      quad[qi].push(mtn);
      if (h > 220) {
        const cap = MeshBuilder.CreateCylinder('sc_snow', { height: h * 0.3, diameterTop: 7, diameterBottom: h * 0.3 * 0.88, tessellation: 7 }, scene);
        cap.position.set(mx, GY + h * 0.85 - 4, mz);
        cap.rotation.y = mtn.rotation.y;
        colorize(cap, '#F8FAFC');
        cap.material = vcMat;
        quad[qi].push(cap);
      }
    }
    quad.forEach((list, qi) => ctx.mergeChunk(`sc_mtn_q${qi}`, list));
  }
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
  const positions = [
    lx, -hh, 0,
    rx, -hh, 0,
    rx, hh, 0,
    lx, hh, 0,
  ];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const indices = [0, 1, 2, 0, 2, 3];
  const normals = [
    0, 0, facing,
    0, 0, facing,
    0, 0, facing,
    0, 0, facing,
  ];
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}
