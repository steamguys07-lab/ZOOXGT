import {
  AbstractMesh,
  AnimationGroup,
  AssetContainer,
  BaseTexture,
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  ShadowGenerator,
  Skeleton,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { AnimState, CharacterSkin, getAnimalDef } from '../shared/types.ts';

import { loftVD, type Station } from './carGeometry.ts';

interface ProcLimbs {
  head?: TransformNode;
  legFL?: TransformNode;
  legFR?: TransformNode;
  legBL?: TransformNode;
  legBR?: TransformNode;
  tail?: TransformNode;
}

export interface BabylonAnimalRig {
  root: TransformNode;
  bodyPivot: TransformNode;
  modelHolder: TransformNode;
  teamRing: Mesh;
  stunRing: Mesh;
  infectedMarker: Mesh;
  knifeNode: TransformNode;
  animGroups: Map<string, AnimationGroup>;
  procLimbs?: ProcLimbs;
  activeClip: string;
  pendingClip?: { name: string; speedRatio: number };
  rollPhase: number;
  meshes: AbstractMesh[];
  modelLoaded: boolean;
  disposed: boolean;
  readyPromise: Promise<void>;
  setHidden?: (hidden: boolean) => void;
  dispose: () => void;
}

const sceneContainerCache = new WeakMap<Scene, Map<string, Promise<AssetContainer>>>();
const sceneColormapTexCache = new WeakMap<Scene, Texture>();
const httpWarmPromises = new Map<string, Promise<void>>();
let colormapBlobUrl: string | null = null;
let colormapDataUrl: string | null = null;
let colormapWarmPromise: Promise<string | null> | null = null;
let allAssetsWarmPromise: Promise<void> | null = null;

export const ALL_GLB_ANIMAL_IDS = [
  'fox',
  'bunny',
  'panda',
  'cat',
  'penguin',
  'koala',
  'lion',
  'tiger',
] as const;

function arrayBufferToBase64Png(buf: ArrayBuffer): string | null {
  try {
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:image/png;base64,${btoa(bin)}`;
  } catch {
    return null;
  }
}

function warmFetchAsset(url: string): Promise<void> {
  const existing = httpWarmPromises.get(url);
  if (existing) return existing;
  const p = fetch(url, { cache: 'force-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then(() => undefined)
    .catch(() => {
      httpWarmPromises.delete(url);
    });
  httpWarmPromises.set(url, p);
  return p;
}

export function preloadColormapAsset(): Promise<string | null> {
  if (colormapDataUrl) return Promise.resolve(colormapDataUrl);
  if (colormapBlobUrl) return Promise.resolve(colormapBlobUrl);
  if (colormapWarmPromise) return colormapWarmPromise;
  colormapWarmPromise = fetch('/models/Textures/colormap.png', { cache: 'force-cache' })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const dataUrl = arrayBufferToBase64Png(buf);
      if (dataUrl) {
        colormapDataUrl = dataUrl;
      }
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        colormapBlobUrl = URL.createObjectURL(new Blob([buf], { type: 'image/png' }));
      }
      const decodeSrc = colormapDataUrl || colormapBlobUrl;
      if (typeof Image !== 'undefined' && decodeSrc) {
        const img = new Image();
        img.src = decodeSrc;
        if (typeof img.decode === 'function') {
          await img.decode().catch(() => undefined);
        }
      }
      return colormapDataUrl || colormapBlobUrl;
    })
    .catch(() => {
      colormapWarmPromise = null;
      return null;
    });
  return colormapWarmPromise;
}

function getSharedColormapTexture(scene: Scene, forceFresh = false): Texture {
  const existing = sceneColormapTexCache.get(scene);
  if (!forceFresh && existing && !existing.loadingError && scene.textures.includes(existing)) {
    return existing;
  }
  if (existing && existing.loadingError) {
    sceneColormapTexCache.delete(scene);
    try {
      existing.dispose();
    } catch {
      // ignore dispose error
    }
  }
  const url = colormapDataUrl || colormapBlobUrl || '/models/Textures/colormap.png';
  const tex = new Texture(
    url,
    scene,
    false,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
    null,
    () => {
      if (!scene.isDisposed && url !== '/models/Textures/colormap.png') {
        tex.updateURL('/models/Textures/colormap.png', null, undefined, '.png');
      }
    },
    null,
    false,
    undefined,
    'image/png',
    undefined,
    undefined,
    '.png',
  );
  tex.name = 'shared_animal_colormap';
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  sceneColormapTexCache.set(scene, tex);
  return tex;
}

function waitTextureReady(tex: BaseTexture | null | undefined, timeoutMs = 2500): Promise<boolean> {
  if (!tex) return Promise.resolve(false);
  if (tex.isReady()) return Promise.resolve(true);
  if (tex.loadingError) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.clearInterval(poller);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(tex.isReady() && !tex.loadingError), timeoutMs);
    const poller = window.setInterval(() => {
      if (tex.isReady()) finish(true);
      else if (tex.loadingError) finish(false);
    }, 24);
    if (tex instanceof Texture) {
      tex.onLoadObservable.addOnce(() => {
        if (tex.isReady()) finish(true);
      });
      if (tex.isReady()) finish(true);
    }
  });
}

export function areAnimalRigTexturesReady(rig: BabylonAnimalRig | null): boolean {
  if (!rig || rig.disposed || !rig.modelLoaded) return false;
  if (rig.procLimbs) return true;
  for (const m of rig.meshes) {
    const mat = m.material;
    if (!mat) continue;
    if (mat instanceof PBRMaterial) {
      if (!mat.albedoTexture || !mat.albedoTexture.isReady() || mat.albedoTexture.loadingError) {
        return false;
      }
    }
    if (
      mat instanceof StandardMaterial &&
      mat.diffuseTexture &&
      (!mat.diffuseTexture.isReady() || mat.diffuseTexture.loadingError)
    ) {
      return false;
    }
  }
  return true;
}

export function preloadAnimalGlb(modelId: string): Promise<void> {
  const def = getAnimalDef(modelId);
  if (def.procedural || !def.modelUrl) return Promise.resolve();
  const fileName = def.modelUrl.split('/').pop() || 'fox.glb';
  return Promise.all([
    warmFetchAsset(`/models/${fileName}`),
    preloadColormapAsset(),
  ]).then(() => undefined);
}

export function preloadAllAnimalAssets(): Promise<void> {
  if (allAssetsWarmPromise) return allAssetsWarmPromise;
  allAssetsWarmPromise = Promise.all([
    preloadColormapAsset(),
    ...ALL_GLB_ANIMAL_IDS.map((id) => warmFetchAsset(`/models/${id}.glb`)),
  ])
    .then(() => undefined)
    .catch(() => undefined);
  return allAssetsWarmPromise;
}

async function ensureMaterialColormapReady(scene: Scene, mat: PBRMaterial): Promise<boolean> {
  mat.albedoColor = Color3.White();
  const origTex = mat.albedoTexture;
  if (origTex && origTex.isReady() && !origTex.loadingError) {
    return true;
  }
  if (origTex && !origTex.loadingError) {
    const origOk = await waitTextureReady(origTex, 1600);
    if (origOk || scene.isDisposed) return origOk;
  }
  if (scene.isDisposed) return false;
  const sharedTex = getSharedColormapTexture(scene, false);
  mat.albedoTexture = sharedTex;
  const sharedOk = await waitTextureReady(sharedTex, 2200);
  if (sharedOk || scene.isDisposed) return sharedOk;
  const freshTex = getSharedColormapTexture(scene, true);
  mat.albedoTexture = freshTex;
  const freshOk = await waitTextureReady(freshTex, 2200);
  if (freshOk || scene.isDisposed) return freshOk;
  // Final direct URL fallback if cached buffer/data URL failed
  const directTex = new Texture('/models/Textures/colormap.png', scene, false, false, Texture.TRILINEAR_SAMPLINGMODE);
  directTex.name = 'direct_animal_colormap';
  directTex.wrapU = Texture.CLAMP_ADDRESSMODE;
  directTex.wrapV = Texture.CLAMP_ADDRESSMODE;
  mat.albedoTexture = directTex;
  return waitTextureReady(directTex, 2200);
}

function loadAnimalContainer(scene: Scene, modelId: string): Promise<AssetContainer> {
  let map = sceneContainerCache.get(scene);
  if (!map) {
    map = new Map();
    sceneContainerCache.set(scene, map);
  }
  const existing = map.get(modelId);
  if (existing) return existing;

  const def = getAnimalDef(modelId);
  const fileName = def.modelUrl.split('/').pop() || 'fox.glb';
  const promise = (async () => {
    await Promise.race([
      preloadAnimalGlb(def.id),
      new Promise<void>((res) => window.setTimeout(res, 2200)),
    ]);
    if (scene.isDisposed) throw new Error('Scene disposed');
    let container: AssetContainer;
    try {
      container = await SceneLoader.LoadAssetContainerAsync('/models/', fileName, scene);
    } catch (firstErr) {
      if (scene.isDisposed) throw firstErr;
      httpWarmPromises.delete(`/models/${fileName}`);
      await new Promise<void>((res) => window.setTimeout(res, 120));
      if (scene.isDisposed) throw firstErr;
      container = await SceneLoader.LoadAssetContainerAsync('/models/', fileName, scene);
    }

    const matChecks: Promise<boolean>[] = [];
    for (const mat of container.materials) {
      if (mat instanceof PBRMaterial) {
        matChecks.push(ensureMaterialColormapReady(scene, mat));
      }
    }
    const texWaits: Promise<boolean>[] = [];
    for (const tex of container.textures) {
      if (!tex.isReady() && !tex.loadingError) {
        texWaits.push(waitTextureReady(tex, 1800));
      }
    }
    const [matResults] = await Promise.all([
      Promise.all(matChecks),
      Promise.all(texWaits),
    ]);
    if (matResults.some((ok) => !ok)) {
      container.dispose();
      throw new Error(`Colormap texture not ready for ${def.id}`);
    }
    return container;
  })().catch((err) => {
    map!.delete(modelId);
    throw err;
  });
  map.set(modelId, promise);
  return promise;
}

function applyCartoonOutline(mesh: Mesh, outlineWidth = 0.022): void {
  if (mesh.getTotalVertices() <= 0) return;
  mesh.renderOutline = true;
  mesh.outlineWidth = outlineWidth;
  mesh.outlineColor = Color3.FromHexString('#0F172A');
}

function makeMat(
  scene: Scene,
  name: string,
  hex: string,
  mats: (PBRMaterial | StandardMaterial)[],
  roughness = 0.65,
  metallic = 0.02,
): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  const c = Color3.FromHexString(hex);
  m.albedoColor = c;
  m.metallic = metallic;
  m.roughness = roughness;
  m.emissiveColor = new Color3(0.11, 0.11, 0.11);
  mats.push(m);
  return m;
}

/**
 * Kenney-exact pillow-cube primitive: 6-station double-beveled super-ellipse body
 * matching the exact cross-section curve of fox.glb, cat.glb, lion.glb, koala.glb
 * (0.50 -> 0.80 -> 1.00 -> 1.00 -> 0.80 -> 0.50 across both depth and height).
 */
function createKenneyPillowBlock(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  d: number,
  n = 4.2,
  bevelRatio = 0.18,
  seg = 20,
): Mesh {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const bz1 = hd * Math.max(0.06, bevelRatio * 0.45);
  const bz2 = hd * Math.max(0.12, bevelRatio);
  const st: Station[] = [
    { z: -hd, yb: -hh * 0.52, yt: hh * 0.52, w: hw * 0.52, n: Math.max(2.6, n - 0.8) },
    { z: -hd + bz1, yb: -hh * 0.82, yt: hh * 0.82, w: hw * 0.82, n: Math.max(3.0, n - 0.3) },
    { z: -hd + bz2, yb: -hh, yt: hh, w: hw, n },
    { z: hd - bz2, yb: -hh, yt: hh, w: hw, n },
    { z: hd - bz1, yb: -hh * 0.82, yt: hh * 0.82, w: hw * 0.82, n: Math.max(3.0, n - 0.3) },
    { z: hd, yb: -hh * 0.52, yt: hh * 0.52, w: hw * 0.52, n: Math.max(2.6, n - 0.8) },
  ];
  const vd = loftVD(st, seg, 1);
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/** Smooth circular/rounded disc or button (super-ellipse n=2.0) for Kenney eyes, noses, round mouse ears, spots. */
function createKenneyButton(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  d: number,
  n = 2.0,
): Mesh {
  return createKenneyPillowBlock(scene, name, w, h, d, n, 0.24, 16);
}

/** Tapered 4-station pillow shape for floppy ears, horns, snouts, and tails. */
function createKenneyTaper(
  scene: Scene,
  name: string,
  wBase: number,
  hBase: number,
  wTip: number,
  hTip: number,
  len: number,
  n = 3.2,
): Mesh {
  const hd = len * 0.5;
  const st: Station[] = [
    { z: -hd, yb: -hBase * 0.38, yt: hBase * 0.38, w: wBase * 0.38, n },
    { z: -hd * 0.45, yb: -hBase * 0.5, yt: hBase * 0.5, w: wBase * 0.5, n },
    { z: hd * 0.45, yb: -hTip * 0.5, yt: hTip * 0.5, w: wTip * 0.5, n },
    { z: hd, yb: -hTip * 0.34, yt: hTip * 0.34, w: wTip * 0.34, n },
  ];
  const vd = loftVD(st, 16, 1);
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function buildProceduralAnimalRig(
  scene: Scene,
  parent: TransformNode,
  uid: string,
  characterId: string,
  accentColor: string,
  meshes: AbstractMesh[],
  mats: (PBRMaterial | StandardMaterial)[],
  shadowGen?: ShadowGenerator | null,
): ProcLimbs {
  const limbs: ProcLimbs = {};
  const holder = new TransformNode(`${uid}_proc_norm`, scene);
  holder.parent = parent;

  const procMeshes: Mesh[] = [];
  const reg = (m: Mesh, outline = true, shadow = true) => {
    m.isPickable = false;
    meshes.push(m);
    procMeshes.push(m);
    if (outline) applyCartoonOutline(m, 0.022);
    if (shadow && shadowGen) shadowGen.addShadowCaster(m, false);
    return m;
  };

  // Match GLB toon colormap PBR settings verbatim (matte-soft, low metallic, subtle ambient lift)
  const eyeDarkMat = makeMat(scene, `${uid}_eye_dk`, '#111827', mats, 0.42, 0.02);
  const eyeWhiteMat = makeMat(scene, `${uid}_eye_wh`, '#F8FAFC', mats, 0.55, 0.02);

  type Palette = {
    primary: string;
    secondary: string;
    snout: string;
    nose: string;
    extra: string;
  };
  const palettes: Record<string, Palette> = {
    fox: { primary: '#F97316', secondary: '#FFFBEB', snout: '#FFFBEB', nose: '#1E293B', extra: '#1E293B' },
    bunny: { primary: '#F8FAFC', secondary: '#FFE4E6', snout: '#FFF1F2', nose: '#EC4899', extra: '#F9A8D4' },
    panda: { primary: '#F8FAFC', secondary: '#1E293B', snout: '#F1F5F9', nose: '#0F172A', extra: '#1E293B' },
    cat: { primary: '#FB923C', secondary: '#FEF3C7', snout: '#FEF3C7', nose: '#EC4899', extra: '#F9A8D4' },
    penguin: { primary: '#1E293B', secondary: '#F8FAFC', snout: '#F59E0B', nose: '#EA580C', extra: '#38BDF8' },
    koala: { primary: '#94A3B8', secondary: '#F8FAFC', snout: '#E2E8F0', nose: '#1E293B', extra: '#CBD5E1' },
    lion: { primary: '#F59E0B', secondary: '#FEF3C7', snout: '#FEF3C7', nose: '#451A03', extra: '#B45309' },
    tiger: { primary: '#F97316', secondary: '#FEF3C7', snout: '#FEF3C7', nose: '#EA580C', extra: '#1E293B' },
    cow: { primary: '#F8FAFC', secondary: '#1E293B', snout: '#F9A8D4', nose: '#BE185D', extra: '#FDE68A' },
    dolphin: { primary: '#38BDF8', secondary: '#E0F2FE', snout: '#7DD3FC', nose: '#0369A1', extra: '#0284C7' },
    horse: { primary: '#B45309', secondary: '#FEF3C7', snout: '#FDBA74', nose: '#451A03', extra: '#D97706' },
    dog: { primary: '#F59E0B', secondary: '#FEF3C7', snout: '#FEF3C7', nose: '#1E293B', extra: '#EF4444' },
    mouse: { primary: '#94A3B8', secondary: '#F8FAFC', snout: '#F9A8D4', nose: '#EC4899', extra: '#F472B6' },
    wolf: { primary: '#64748B', secondary: '#E2E8F0', snout: '#CBD5E1', nose: '#0F172A', extra: '#38BDF8' },
    frog: { primary: '#22C55E', secondary: '#FEF08A', snout: '#86EFAC', nose: '#15803D', extra: '#15803D' },
    shark: { primary: '#0284C7', secondary: '#F8FAFC', snout: '#7DD3FC', nose: '#0C4A6E', extra: '#E2E8F0' },
  };
  const pal = palettes[characterId] || {
    primary: accentColor,
    secondary: '#FFFBEB',
    snout: '#FFFBEB',
    nose: '#0F172A',
    extra: '#1E293B',
  };

  const primaryMat = makeMat(scene, `${uid}_p_pri`, pal.primary, mats, 0.65, 0.02);
  const secondaryMat = makeMat(scene, `${uid}_p_sec`, pal.secondary, mats, 0.65, 0.02);
  const snoutMat = makeMat(scene, `${uid}_p_snout`, pal.snout, mats, 0.65, 0.02);
  const noseMat = makeMat(scene, `${uid}_p_nose`, pal.nose, mats, 0.55, 0.02);
  const extraMat = makeMat(scene, `${uid}_p_ext`, pal.extra, mats, 0.62, 0.02);

  // Unified GLB Kenney body core: signature 1.25w x 1.22h x 1.24d pillowed cube
  // sitting at y=0.18..1.40 on 4 stubby legs at (+-0.25, 0.30, +-0.25), total height ~1.48m
  const isAquatic = characterId === 'dolphin' || characterId === 'shark';

  const bodyPivot = new TransformNode(`${uid}_p_body_piv`, scene);
  bodyPivot.position.set(0, 0.78, 0);
  bodyPivot.parent = holder;
  limbs.head = bodyPivot;

  const bodyW = characterId === 'frog' ? 1.30 : isAquatic ? 1.16 : 1.25;
  const bodyH = characterId === 'frog' ? 1.06 : isAquatic ? 1.02 : 1.22;
  const bodyD = isAquatic ? 1.30 : 1.24;

  const mainCube = reg(
    createKenneyPillowBlock(scene, `${uid}_p_cube`, bodyW, bodyH, bodyD, 4.1, 0.22, 22),
  );
  mainCube.position.set(0, 0, 0);
  mainCube.material = primaryMat;
  mainCube.parent = bodyPivot;

  // Flush rounded belly / chest patch matching Kenney colormap undersides (no outline seam)
  const belly = reg(
    createKenneyButton(
      scene,
      `${uid}_p_belly`,
      isAquatic ? 0.84 : 0.76,
      isAquatic ? 0.16 : 0.50,
      isAquatic ? 1.04 : 0.12,
      2.2,
    ),
    false,
    false,
  );
  if (isAquatic) {
    belly.position.set(0, -0.455, 0.04);
  } else {
    belly.position.set(0, -0.20, 0.595);
  }
  belly.material = secondaryMat;
  belly.parent = bodyPivot;

  // 4 stubby Kenney legs at (+-0.25, 0.30, +-0.25) matching GLB legs exactly
  if (!isAquatic) {
    const legSpecs: [keyof ProcLimbs, number, number][] = [
      ['legFL', 0.25, 0.25],
      ['legFR', -0.25, 0.25],
      ['legBL', 0.25, -0.25],
      ['legBR', -0.25, -0.25],
    ];
    for (const [key, lx, lz] of legSpecs) {
      const lp = new TransformNode(`${uid}_p_${key}`, scene);
      lp.position.set(lx, 0.30, lz);
      lp.parent = holder;
      limbs[key] = lp;

      const leg = reg(
        createKenneyPillowBlock(scene, `${uid}_p_${key}_m`, 0.34, 0.31, 0.34, 2.4, 0.22, 16),
      );
      leg.position.set(0, -0.145, 0);
      leg.material =
        characterId === 'panda'
          ? secondaryMat
          : characterId === 'penguin'
            ? snoutMat
            : characterId === 'fox'
              ? extraMat
              : primaryMat;
      leg.parent = lp;

      // Flush dark hoof cap on bottom of cow / horse legs matching Kenney colormap styling
      if (characterId === 'cow' || characterId === 'horse') {
        const hoof = reg(
          createKenneyButton(scene, `${uid}_p_${key}_hf`, 0.33, 0.09, 0.33, 2.4),
          false,
          false,
        );
        hoof.position.set(0, -0.255, 0);
        hoof.material = characterId === 'cow' ? secondaryMat : noseMat;
        hoof.parent = lp;
      }
    }
  } else {
    for (const [key, lx] of [
      ['legFL', 0.58],
      ['legFR', -0.58],
    ] as [keyof ProcLimbs, number][]) {
      const fp = new TransformNode(`${uid}_p_${key}`, scene);
      fp.position.set(lx, 0.44, 0.12);
      fp.parent = holder;
      limbs[key] = fp;

      const fin = reg(createKenneyTaper(scene, `${uid}_p_${key}_f`, 0.34, 0.11, 0.16, 0.07, 0.34, 2.4));
      fin.position.set(lx > 0 ? 0.14 : -0.14, -0.02, -0.04);
      fin.rotation.y = lx > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
      fin.rotation.z = lx > 0 ? -0.32 : 0.32;
      fin.material = primaryMat;
      fin.parent = fp;
    }
  }

  // Tail pivot at back of torso
  const tailPivot = new TransformNode(`${uid}_p_tail_piv`, scene);
  tailPivot.position.set(0, 0.54, -0.56);
  tailPivot.parent = holder;
  limbs.tail = tailPivot;

  if (characterId === 'dolphin' || characterId === 'shark') {
    const tStem = reg(createKenneyTaper(scene, `${uid}_p_tstem`, 0.30, 0.24, 0.16, 0.14, 0.44, 2.4));
    tStem.position.set(0, 0.04, -0.20);
    tStem.rotation.y = Math.PI;
    tStem.material = primaryMat;
    tStem.parent = tailPivot;

    if (characterId === 'dolphin') {
      const fluke = reg(createKenneyButton(scene, `${uid}_p_fluke`, 0.68, 0.11, 0.28, 2.2));
      fluke.position.set(0, 0.04, -0.42);
      fluke.material = extraMat;
      fluke.parent = tailPivot;
    } else {
      const fluke = reg(createKenneyButton(scene, `${uid}_p_fluke`, 0.12, 0.64, 0.30, 2.2));
      fluke.position.set(0, 0.16, -0.40);
      fluke.rotation.x = 0.24;
      fluke.material = primaryMat;
      fluke.parent = tailPivot;
    }
  } else if (characterId !== 'frog' && characterId !== 'penguin') {
    const tailLen =
      characterId === 'fox'
        ? 0.72
        : characterId === 'wolf'
          ? 0.56
          : characterId === 'mouse' || characterId === 'cat'
            ? 0.58
            : 0.44;
    const tailW =
      characterId === 'fox'
        ? 0.34
        : characterId === 'wolf'
          ? 0.26
          : characterId === 'mouse'
            ? 0.11
            : characterId === 'bunny'
              ? 0.24
              : 0.16;
    const tail = reg(
      createKenneyTaper(scene, `${uid}_p_tail`, tailW, tailW, tailW * 0.62, tailW * 0.62, tailLen, 2.4),
    );
    tail.position.set(0, 0.10, -tailLen * 0.42);
    tail.rotation.x = characterId === 'mouse' ? -0.18 : characterId === 'cat' ? 0.85 : 0.44;
    tail.material =
      characterId === 'mouse' ? snoutMat : characterId === 'horse' ? secondaryMat : primaryMat;
    tail.parent = tailPivot;

    if (characterId === 'cow' || characterId === 'wolf' || characterId === 'fox' || characterId === 'lion') {
      const tip = reg(
        createKenneyButton(scene, `${uid}_p_ttip`, tailW * 1.15, tailW * 1.15, 0.22, 2.2),
        false,
        false,
      );
      tip.position.set(0, 0.22, -tailLen * 0.78);
      tip.material = characterId === 'lion' ? extraMat : secondaryMat;
      tip.parent = tailPivot;
    }
  }

  // Exact Kenney dot-button eyes flush on curved front face (pushed clear past 0.022 outline shell)
  const addKenneyButtonEyes = (yOff = 0.10, zOff = 0.638, xDist = 0.34, size = 0.13) => {
    for (const side of [-1, 1]) {
      const eye = reg(
        createKenneyButton(scene, `${uid}_p_eye_${side}`, size, size * 1.12, 0.06, 2.0),
        false,
        false,
      );
      eye.position.set(side * xDist, yOff, zOff);
      eye.material = eyeDarkMat;
      eye.parent = bodyPivot;
    }
  };

  if (characterId === 'cow') {
    // Classic Kenney rounded cow: clean black dot eyes, wide pink pillow muzzle, short cream horns, side floppy ears, flush dark spots
    addKenneyButtonEyes(0.11, 0.638, 0.34, 0.12);

    const muz = reg(createKenneyPillowBlock(scene, `${uid}_cow_muz`, 0.72, 0.33, 0.26, 3.4, 0.24, 18));
    muz.position.set(0, -0.14, 0.655);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const nos = reg(createKenneyButton(scene, `${uid}_cow_nos_${side}`, 0.085, 0.085, 0.05, 2.0), false, false);
      nos.position.set(side * 0.16, -0.10, 0.780);
      nos.material = noseMat;
      nos.parent = bodyPivot;

      // Short stubby curved Kenney horns sitting seamlessly on head dome
      const horn = reg(createKenneyTaper(scene, `${uid}_cow_horn_${side}`, 0.16, 0.16, 0.08, 0.08, 0.24, 2.2));
      horn.position.set(side * 0.34, 0.62, 0.14);
      horn.rotation.x = -Math.PI * 0.45;
      horn.rotation.z = -side * 0.30;
      horn.material = extraMat;
      horn.parent = bodyPivot;

      // Cute rounded side ears tucked beside horns
      const ear = reg(createKenneyButton(scene, `${uid}_cow_ear_${side}`, 0.28, 0.14, 0.17, 2.4));
      ear.position.set(side * 0.64, 0.34, 0.06);
      ear.rotation.z = -side * 0.24;
      ear.material = secondaryMat;
      ear.parent = bodyPivot;
    }

    // Flush rounded colormap-style patches hugging forehead & flanks (clear of outline shell)
    const spotFace = reg(createKenneyButton(scene, `${uid}_cow_spf`, 0.34, 0.34, 0.05, 2.2), false, false);
    spotFace.position.set(-0.28, 0.26, 0.620);
    spotFace.material = secondaryMat;
    spotFace.parent = bodyPivot;

    const spotSide = reg(createKenneyButton(scene, `${uid}_cow_sps`, 0.05, 0.42, 0.44, 2.2), false, false);
    spotSide.position.set(0.632, 0.06, -0.10);
    spotSide.material = secondaryMat;
    spotSide.parent = bodyPivot;

    const spotBack = reg(createKenneyButton(scene, `${uid}_cow_spb`, 0.38, 0.05, 0.38, 2.2), false, false);
    spotBack.position.set(0.20, 0.618, -0.14);
    spotBack.material = secondaryMat;
    spotBack.parent = bodyPivot;
  } else if (characterId === 'dog') {
    // Classic Kenney puppy: golden pillow body, clean black button eyes, soft cream muzzle + dark button nose, floppy rounded ears
    addKenneyButtonEyes(0.11, 0.638, 0.33, 0.125);

    const muz = reg(createKenneyPillowBlock(scene, `${uid}_dog_muz`, 0.54, 0.30, 0.26, 3.4, 0.25, 18));
    muz.position.set(0, -0.12, 0.648);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_dog_nose`, 0.17, 0.12, 0.07, 2.2), false, false);
    nose.position.set(0, -0.05, 0.772);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    const collar = reg(createKenneyPillowBlock(scene, `${uid}_dog_col`, 1.27, 0.10, 1.26, 4.1, 0.18, 20), false, false);
    collar.position.set(0, -0.44, 0);
    collar.material = extraMat;
    collar.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyTaper(scene, `${uid}_dog_ear_${side}`, 0.16, 0.24, 0.13, 0.16, 0.40, 2.6));
      ear.position.set(side * 0.64, 0.18, 0.08);
      ear.rotation.x = Math.PI * 0.5;
      ear.rotation.z = side * 0.16;
      ear.material = noseMat;
      ear.parent = bodyPivot;
    }
  } else if (characterId === 'mouse') {
    // Classic Kenney mouse: cool-gray pillow body, big circular disc ears with pink inner circle, rounded snout + pink button nose
    addKenneyButtonEyes(0.10, 0.638, 0.31, 0.12);

    const muz = reg(createKenneyPillowBlock(scene, `${uid}_mou_muz`, 0.46, 0.26, 0.26, 3.2, 0.26, 18));
    muz.position.set(0, -0.13, 0.648);
    muz.material = secondaryMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_mou_nose`, 0.15, 0.12, 0.07, 2.0), false, false);
    nose.position.set(0, -0.06, 0.772);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      // Big circular Kenney koala/panda-style ears
      const ear = reg(createKenneyButton(scene, `${uid}_mou_ear_${side}`, 0.46, 0.46, 0.13, 2.0));
      ear.position.set(side * 0.46, 0.56, 0.12);
      ear.rotation.y = side * 0.20;
      ear.rotation.z = -side * 0.12;
      ear.material = primaryMat;
      ear.parent = bodyPivot;

      const earIn = reg(createKenneyButton(scene, `${uid}_mou_ein_${side}`, 0.28, 0.28, 0.05, 2.0), false, false);
      earIn.position.set(side * 0.46, 0.56, 0.175);
      earIn.rotation.y = side * 0.20;
      earIn.rotation.z = -side * 0.12;
      earIn.material = snoutMat;
      earIn.parent = bodyPivot;
    }
  } else if (characterId === 'frog') {
    // Classic Kenney frog: plump wide green pillow body, twin rounded eye domes on top with circular Kenney eyes, subtle smile
    belly.position.set(0, -0.22, 0.595);
    for (const side of [-1, 1]) {
      const bump = reg(createKenneyButton(scene, `${uid}_frg_bmp_${side}`, 0.34, 0.30, 0.32, 2.4));
      bump.position.set(side * 0.32, 0.54, 0.24);
      bump.material = primaryMat;
      bump.parent = bodyPivot;

      const eyeW = reg(createKenneyButton(scene, `${uid}_frg_ew_${side}`, 0.20, 0.20, 0.05, 2.0), false, false);
      eyeW.position.set(side * 0.32, 0.55, 0.415);
      eyeW.material = eyeWhiteMat;
      eyeW.parent = bodyPivot;

      const iris = reg(createKenneyButton(scene, `${uid}_frg_ep_${side}`, 0.11, 0.12, 0.045, 2.0), false, false);
      iris.position.set(side * 0.32, 0.55, 0.436);
      iris.material = eyeDarkMat;
      iris.parent = bodyPivot;
    }
    const mouth = reg(createKenneyButton(scene, `${uid}_frg_mth`, 0.58, 0.055, 0.05, 2.2), false, false);
    mouth.position.set(0, -0.02, 0.630);
    mouth.material = extraMat;
    mouth.parent = bodyPivot;
  } else if (characterId === 'horse') {
    addKenneyButtonEyes(0.12, 0.638, 0.33, 0.12);
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_hor_muz`, 0.54, 0.34, 0.32, 3.4, 0.24, 18));
    muz.position.set(0, -0.11, 0.665);
    muz.material = snoutMat;
    muz.parent = bodyPivot;
    const blaze = reg(createKenneyButton(scene, `${uid}_hor_blz`, 0.14, 0.38, 0.05, 2.2), false, false);
    blaze.position.set(0, 0.20, 0.626);
    blaze.material = secondaryMat;
    blaze.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const nos = reg(createKenneyButton(scene, `${uid}_hor_nos_${side}`, 0.075, 0.075, 0.05, 2.0), false, false);
      nos.position.set(side * 0.12, -0.06, 0.818);
      nos.material = noseMat;
      nos.parent = bodyPivot;

      const ear = reg(createKenneyTaper(scene, `${uid}_hor_ear_${side}`, 0.16, 0.16, 0.08, 0.09, 0.26, 2.4));
      ear.position.set(side * 0.33, 0.62, 0.16);
      ear.rotation.x = -Math.PI * 0.48;
      ear.rotation.z = -side * 0.12;
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
    const maneTop = reg(createKenneyPillowBlock(scene, `${uid}_hor_m1`, 0.24, 0.22, 0.66, 3.0, 0.22, 16));
    maneTop.position.set(0, 0.59, -0.06);
    maneTop.material = secondaryMat;
    maneTop.parent = bodyPivot;
    const maneBack = reg(createKenneyPillowBlock(scene, `${uid}_hor_m2`, 0.22, 0.48, 0.20, 3.0, 0.22, 16));
    maneBack.position.set(0, 0.22, -0.58);
    maneBack.material = secondaryMat;
    maneBack.parent = bodyPivot;
  } else if (characterId === 'wolf') {
    addKenneyButtonEyes(0.11, 0.638, 0.33, 0.12);
    const mask = reg(createKenneyButton(scene, `${uid}_wlf_msk`, 0.86, 0.34, 0.05, 2.4), false, false);
    mask.position.set(0, -0.10, 0.620);
    mask.material = secondaryMat;
    mask.parent = bodyPivot;
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_wlf_muz`, 0.46, 0.28, 0.30, 3.4, 0.24, 18));
    muz.position.set(0, -0.13, 0.665);
    muz.material = snoutMat;
    muz.parent = bodyPivot;
    const nose = reg(createKenneyButton(scene, `${uid}_wlf_nose`, 0.16, 0.11, 0.07, 2.0), false, false);
    nose.position.set(0, -0.06, 0.808);
    nose.material = noseMat;
    nose.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const ear = reg(createKenneyTaper(scene, `${uid}_wlf_ear_${side}`, 0.20, 0.18, 0.09, 0.09, 0.30, 2.4));
      ear.position.set(side * 0.35, 0.62, 0.16);
      ear.rotation.x = -Math.PI * 0.48;
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
  } else if (characterId === 'dolphin') {
    addKenneyButtonEyes(0.08, 0.668, 0.33, 0.12);
    const beak = reg(createKenneyPillowBlock(scene, `${uid}_dol_beak`, 0.44, 0.22, 0.34, 2.8, 0.24, 16));
    beak.position.set(0, -0.14, 0.745);
    beak.material = snoutMat;
    beak.parent = bodyPivot;

    const dorsal = reg(createKenneyTaper(scene, `${uid}_dol_fin`, 0.12, 0.28, 0.07, 0.14, 0.34, 2.4));
    dorsal.position.set(0, 0.56, -0.06);
    dorsal.rotation.x = -Math.PI * 0.42;
    dorsal.material = extraMat;
    dorsal.parent = bodyPivot;
  } else if (characterId === 'shark') {
    addKenneyButtonEyes(0.10, 0.668, 0.33, 0.12);
    const snout = reg(createKenneyPillowBlock(scene, `${uid}_shk_sn`, 0.64, 0.22, 0.30, 3.0, 0.24, 16));
    snout.position.set(0, -0.04, 0.708);
    snout.material = primaryMat;
    snout.parent = bodyPivot;

    const jaw = reg(createKenneyButton(scene, `${uid}_shk_jaw`, 0.54, 0.13, 0.24, 2.4), false, false);
    jaw.position.set(0, -0.22, 0.690);
    jaw.material = secondaryMat;
    jaw.parent = bodyPivot;

    for (let t = -2; t <= 2; t++) {
      const tooth = reg(createKenneyButton(scene, `${uid}_shk_t_${t}`, 0.06, 0.06, 0.04, 2.0), false, false);
      tooth.position.set(t * 0.10, -0.13, 0.835);
      tooth.material = eyeWhiteMat;
      tooth.parent = bodyPivot;
    }

    const dorsal = reg(createKenneyTaper(scene, `${uid}_shk_fin`, 0.13, 0.32, 0.07, 0.16, 0.42, 2.4));
    dorsal.position.set(0, 0.60, -0.04);
    dorsal.rotation.x = -Math.PI * 0.42;
    dorsal.material = primaryMat;
    dorsal.parent = bodyPivot;
  } else if (characterId === 'fox') {
    addKenneyButtonEyes(0.12, 0.638, 0.34, 0.125);
    const cheekMask = reg(createKenneyButton(scene, `${uid}_fox_chk`, 1.06, 0.38, 0.05, 2.4), false, false);
    cheekMask.position.set(0, -0.14, 0.620);
    cheekMask.material = secondaryMat;
    cheekMask.parent = bodyPivot;

    const muz = reg(createKenneyTaper(scene, `${uid}_fox_muz`, 0.50, 0.30, 0.26, 0.20, 0.34, 3.0));
    muz.position.set(0, -0.12, 0.70);
    muz.material = secondaryMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_fox_nose`, 0.15, 0.11, 0.07, 2.0), false, false);
    nose.position.set(0, -0.06, 0.875);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyTaper(scene, `${uid}_fox_ear_${side}`, 0.26, 0.22, 0.10, 0.10, 0.38, 2.4));
      ear.position.set(side * 0.38, 0.64, 0.14);
      ear.rotation.x = -Math.PI * 0.48;
      ear.rotation.z = -side * 0.12;
      ear.material = primaryMat;
      ear.parent = bodyPivot;

      const earTip = reg(createKenneyButton(scene, `${uid}_fox_etip_${side}`, 0.13, 0.13, 0.09, 2.0), false, false);
      earTip.position.set(side * 0.41, 0.79, 0.14);
      earTip.material = extraMat;
      earTip.parent = bodyPivot;
    }
  } else if (characterId === 'bunny') {
    addKenneyButtonEyes(0.11, 0.638, 0.33, 0.12);
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_bun_muz`, 0.46, 0.24, 0.20, 3.2, 0.26, 16));
    muz.position.set(0, -0.13, 0.642);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_bun_nose`, 0.14, 0.10, 0.06, 2.0), false, false);
    nose.position.set(0, -0.06, 0.742);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyTaper(scene, `${uid}_bun_ear_${side}`, 0.24, 0.22, 0.16, 0.16, 0.72, 2.6));
      ear.position.set(side * 0.30, 0.76, 0.06);
      ear.rotation.x = -Math.PI * 0.46;
      ear.rotation.z = -side * 0.08;
      ear.material = primaryMat;
      ear.parent = bodyPivot;

      const earIn = reg(createKenneyButton(scene, `${uid}_bun_ein_${side}`, 0.12, 0.44, 0.05, 2.2), false, false);
      earIn.position.set(side * 0.30, 0.80, 0.165);
      earIn.material = extraMat;
      earIn.parent = bodyPivot;
    }
  } else if (characterId === 'panda') {
    for (const side of [-1, 1]) {
      const patch = reg(createKenneyButton(scene, `${uid}_pan_ep_${side}`, 0.28, 0.30, 0.05, 2.2), false, false);
      patch.position.set(side * 0.32, 0.11, 0.622);
      patch.rotation.z = side * 0.22;
      patch.material = secondaryMat;
      patch.parent = bodyPivot;

      const eyeW = reg(createKenneyButton(scene, `${uid}_pan_ew_${side}`, 0.13, 0.13, 0.05, 2.0), false, false);
      eyeW.position.set(side * 0.32, 0.12, 0.644);
      eyeW.material = eyeWhiteMat;
      eyeW.parent = bodyPivot;

      const pupil = reg(createKenneyButton(scene, `${uid}_pan_pu_${side}`, 0.07, 0.08, 0.04, 2.0), false, false);
      pupil.position.set(side * 0.32, 0.12, 0.660);
      pupil.material = eyeDarkMat;
      pupil.parent = bodyPivot;

      const ear = reg(createKenneyButton(scene, `${uid}_pan_ear_${side}`, 0.36, 0.36, 0.14, 2.0));
      ear.position.set(side * 0.46, 0.58, 0.10);
      ear.material = secondaryMat;
      ear.parent = bodyPivot;
    }
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_pan_muz`, 0.44, 0.24, 0.20, 3.2, 0.24, 16));
    muz.position.set(0, -0.12, 0.642);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_pan_nose`, 0.16, 0.11, 0.06, 2.0), false, false);
    nose.position.set(0, -0.05, 0.742);
    nose.material = noseMat;
    nose.parent = bodyPivot;
  } else if (characterId === 'cat') {
    addKenneyButtonEyes(0.11, 0.638, 0.33, 0.12);
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_cat_muz`, 0.44, 0.22, 0.18, 3.2, 0.24, 16));
    muz.position.set(0, -0.12, 0.642);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_cat_nose`, 0.13, 0.09, 0.06, 2.0), false, false);
    nose.position.set(0, -0.06, 0.732);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyTaper(scene, `${uid}_cat_ear_${side}`, 0.24, 0.20, 0.08, 0.08, 0.32, 2.4));
      ear.position.set(side * 0.38, 0.62, 0.14);
      ear.rotation.x = -Math.PI * 0.48;
      ear.rotation.z = -side * 0.10;
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
  } else if (characterId === 'penguin') {
    const faceMask = reg(createKenneyButton(scene, `${uid}_pen_msk`, 0.92, 0.74, 0.05, 2.4), false, false);
    faceMask.position.set(0, 0.04, 0.618);
    faceMask.material = secondaryMat;
    faceMask.parent = bodyPivot;
    addKenneyButtonEyes(0.16, 0.646, 0.28, 0.12);

    const beak = reg(createKenneyTaper(scene, `${uid}_pen_beak`, 0.34, 0.20, 0.14, 0.10, 0.28, 2.6));
    beak.position.set(0, -0.04, 0.695);
    beak.material = snoutMat;
    beak.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const wing = reg(createKenneyTaper(scene, `${uid}_pen_wing_${side}`, 0.16, 0.42, 0.10, 0.24, 0.44, 2.4));
      wing.position.set(side * 0.70, -0.10, 0.04);
      wing.rotation.y = side * Math.PI * 0.5;
      wing.rotation.x = 0.32;
      wing.material = primaryMat;
      wing.parent = bodyPivot;
    }
  } else if (characterId === 'koala') {
    addKenneyButtonEyes(0.11, 0.638, 0.33, 0.115);
    const nose = reg(createKenneyButton(scene, `${uid}_koa_nose`, 0.22, 0.30, 0.12, 2.2), false, false);
    nose.position.set(0, -0.05, 0.665);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyButton(scene, `${uid}_koa_ear_${side}`, 0.54, 0.54, 0.16, 2.0));
      ear.position.set(side * 0.64, 0.32, 0.06);
      ear.material = primaryMat;
      ear.parent = bodyPivot;

      const earIn = reg(createKenneyButton(scene, `${uid}_koa_ein_${side}`, 0.34, 0.34, 0.05, 2.0), false, false);
      earIn.position.set(side * 0.64, 0.32, 0.135);
      earIn.material = secondaryMat;
      earIn.parent = bodyPivot;
    }
  } else if (characterId === 'lion') {
    const mane = reg(createKenneyButton(scene, `${uid}_lio_mane`, 1.48, 1.44, 0.34, 2.8));
    mane.position.set(0, 0.06, 0.30);
    mane.material = extraMat;
    mane.parent = bodyPivot;

    addKenneyButtonEyes(0.12, 0.638, 0.33, 0.12);
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_lio_muz`, 0.50, 0.28, 0.22, 3.2, 0.24, 16));
    muz.position.set(0, -0.12, 0.652);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_lio_nose`, 0.17, 0.12, 0.07, 2.0), false, false);
    nose.position.set(0, -0.05, 0.762);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyButton(scene, `${uid}_lio_ear_${side}`, 0.26, 0.26, 0.12, 2.0));
      ear.position.set(side * 0.46, 0.58, 0.16);
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
  } else if (characterId === 'tiger') {
    addKenneyButtonEyes(0.12, 0.638, 0.33, 0.12);
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_tig_muz`, 0.52, 0.28, 0.22, 3.2, 0.24, 16));
    muz.position.set(0, -0.12, 0.652);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_tig_nose`, 0.17, 0.12, 0.07, 2.0), false, false);
    nose.position.set(0, -0.05, 0.762);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (let s = -1; s <= 1; s++) {
      const stripe = reg(createKenneyButton(scene, `${uid}_tig_st_${s}`, 0.09, 0.22, 0.05, 2.0), false, false);
      stripe.position.set(s * 0.16, 0.38, 0.622);
      stripe.material = extraMat;
      stripe.parent = bodyPivot;
    }
    for (const side of [-1, 1]) {
      const ear = reg(createKenneyButton(scene, `${uid}_tig_ear_${side}`, 0.26, 0.26, 0.12, 2.0));
      ear.position.set(side * 0.42, 0.58, 0.14);
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
  } else {
    // Guaranteed expressive face & ears for any fallback character ID
    addKenneyButtonEyes(0.11, 0.638, 0.33, 0.125);
    const muz = reg(createKenneyPillowBlock(scene, `${uid}_gen_muz`, 0.48, 0.26, 0.20, 3.2, 0.24, 16));
    muz.position.set(0, -0.12, 0.642);
    muz.material = snoutMat;
    muz.parent = bodyPivot;

    const nose = reg(createKenneyButton(scene, `${uid}_gen_nose`, 0.15, 0.11, 0.06, 2.0), false, false);
    nose.position.set(0, -0.05, 0.742);
    nose.material = noseMat;
    nose.parent = bodyPivot;

    for (const side of [-1, 1]) {
      const ear = reg(createKenneyButton(scene, `${uid}_gen_ear_${side}`, 0.28, 0.28, 0.13, 2.0));
      ear.position.set(side * 0.42, 0.58, 0.12);
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
  }

  // Exact same normalization pass as GLBs so height = 1.48m, feet at y = 0, center at x = 0, z = 0
  holder.computeWorldMatrix(true);
  const inv = new Matrix();
  holder.getWorldMatrix().invertToRef(inv);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const m of procMeshes) {
    if (m.getTotalVertices() <= 0) continue;
    m.computeWorldMatrix(true);
    const bi = m.getBoundingInfo();
    if (!bi) continue;
    for (const v of bi.boundingBox.vectorsWorld) {
      const lv = Vector3.TransformCoordinates(v, inv);
      if (lv.y < minY) minY = lv.y;
      if (lv.y > maxY) maxY = lv.y;
    }
  }
  const rawH = maxY - minY;
  if (Number.isFinite(rawH) && rawH > 0.1) {
    const scaleFactor = Math.min(1.5, 1.48 / rawH);
    holder.scaling.setAll(scaleFactor);
    holder.position.set(0, -minY * scaleFactor, 0);
  }

  return limbs;
}

export function buildBabylonAnimalRig(
  scene: Scene,
  skin: CharacterSkin,
  teamColor: string,
  shadowGen?: ShadowGenerator | null,
  uid = 'char',
  showTeamRing = true,
  darkLitMode = false,
): BabylonAnimalRig {
  const root = new TransformNode(`${uid}_root`, scene);
  const bodyPivot = new TransformNode(`${uid}_pivot`, scene);
  bodyPivot.parent = root;

  const modelHolder = new TransformNode(`${uid}_holder`, scene);
  modelHolder.parent = bodyPivot;

  const animGroups = new Map<string, AnimationGroup>();
  const meshes: AbstractMesh[] = [];
  const skeletons: Skeleton[] = [];
  const mats: (PBRMaterial | StandardMaterial)[] = [];

  const def = getAnimalDef(skin?.characterId);

  // Subtle team collar/ring around ground base so chained teammates are always identifiable
  const ringMat = new StandardMaterial(`${uid}_ring_m`, scene);
  ringMat.diffuseColor = Color3.FromHexString(teamColor);
  ringMat.emissiveColor = darkLitMode ? Color3.Black() : Color3.FromHexString(teamColor).scale(0.45);
  ringMat.disableLighting = !darkLitMode;
  mats.push(ringMat);

  const teamRing = MeshBuilder.CreateTorus(
    `${uid}_team_ring`,
    { diameter: 1.05, thickness: 0.06, tessellation: 20 },
    scene,
  );
  teamRing.position.y = 0.04;
  teamRing.material = ringMat;
  teamRing.parent = root;
  teamRing.isVisible = showTeamRing;
  meshes.push(teamRing);

  // KO Stun Halo
  const stunMat = new StandardMaterial(`${uid}_stun_m`, scene);
  stunMat.diffuseColor = Color3.FromHexString('#FACC15');
  stunMat.emissiveColor = darkLitMode ? Color3.Black() : Color3.FromHexString('#F59E0B');
  stunMat.disableLighting = !darkLitMode;
  mats.push(stunMat);

  const stunRing = MeshBuilder.CreateTorus(
    `${uid}_stun`,
    { diameter: 0.65, thickness: 0.05, tessellation: 16 },
    scene,
  );
  stunRing.position.y = 1.65;
  stunRing.material = stunMat;
  stunRing.parent = bodyPivot;
  stunRing.isVisible = false;
  meshes.push(stunRing);

  // Subtle role marker
  const infMat = new StandardMaterial(`${uid}_inf_m`, scene);
  infMat.diffuseColor = Color3.FromHexString('#EF4444');
  infMat.emissiveColor = darkLitMode ? Color3.Black() : Color3.FromHexString('#DC2626');
  infMat.disableLighting = !darkLitMode;
  mats.push(infMat);

  const infectedMarker = MeshBuilder.CreatePolyhedron(
    `${uid}_inf_mark`,
    { type: 1, size: 0.2 },
    scene,
  );
  infectedMarker.position.y = 1.92;
  infectedMarker.material = infMat;
  infectedMarker.parent = root;
  infectedMarker.isVisible = false;
  meshes.push(infectedMarker);

  // Survivor Knife Slash Mesh
  const knifeNode = new TransformNode(`${uid}_knife_piv`, scene);
  knifeNode.position.set(0.38, 0.72, 0.32);
  knifeNode.parent = bodyPivot;

  const bladeMat = new StandardMaterial(`${uid}_knife_bm`, scene);
  bladeMat.diffuseColor = Color3.FromHexString('#E2E8F0');
  bladeMat.emissiveColor = Color3.FromHexString('#F8FAFC').scale(0.35);
  const handleMat = new StandardMaterial(`${uid}_knife_hm`, scene);
  handleMat.diffuseColor = Color3.FromHexString('#1E293B');
  mats.push(bladeMat, handleMat);

  const knifeHandle = MeshBuilder.CreateBox(
    `${uid}_knife_h`,
    { width: 0.08, height: 0.08, depth: 0.24 },
    scene,
  );
  knifeHandle.material = handleMat;
  knifeHandle.parent = knifeNode;

  const knifeBlade = MeshBuilder.CreateBox(
    `${uid}_knife_b`,
    { width: 0.04, height: 0.14, depth: 0.46 },
    scene,
  );
  knifeBlade.position.z = 0.34;
  knifeBlade.material = bladeMat;
  knifeBlade.parent = knifeNode;
  applyCartoonOutline(knifeBlade, 0.015);
  knifeNode.setEnabled(false);
  meshes.push(knifeHandle, knifeBlade);

  let resolveReady: () => void = () => {};
  const readyPromise = new Promise<void>((res) => {
    resolveReady = res;
  });

  const rig: BabylonAnimalRig = {
    root,
    bodyPivot,
    modelHolder,
    teamRing,
    stunRing,
    infectedMarker,
    knifeNode,
    animGroups,
    activeClip: '',
    rollPhase: 0,
    meshes,
    modelLoaded: false,
    disposed: false,
    readyPromise,
    setHidden: (hidden: boolean) => {
      if (!rig.disposed) {
        root.setEnabled(!hidden);
      }
    },
    dispose: () => {
      rig.disposed = true;
      resolveReady();
      for (const ag of rig.animGroups.values()) {
        ag.stop();
        ag.dispose();
      }
      rig.animGroups.clear();
      for (const sk of skeletons) {
        sk.dispose();
      }
      skeletons.length = 0;
      root.dispose(false, false);
      for (const m of meshes) {
        if (!m.isDisposed()) m.dispose();
      }
      for (const mt of mats) mt.dispose();
    },
  };

  if (def.procedural || !def.modelUrl) {
    rig.procLimbs = buildProceduralAnimalRig(
      scene,
      modelHolder,
      uid,
      def.id,
      def.accentColor,
      meshes,
      mats,
      shadowGen,
    );
    rig.modelLoaded = true;
    resolveReady();
    return rig;
  }

  modelHolder.setEnabled(false);

  loadAnimalContainer(scene, def.id)
    .then(async (container) => {
      if (rig.disposed || scene.isDisposed) return;

      const instantiated = container.instantiateModelsToScene(
        (name) => `${uid}_${name}`,
        false,
        { doNotInstantiate: true },
      );

      for (const sk of instantiated.skeletons) {
        skeletons.push(sk);
      }

      const glbWrapper = new TransformNode(`${uid}_glb_norm`, scene);
      const glbMeshes: AbstractMesh[] = [];
      const matTexWaits: Promise<void>[] = [];

      for (const rNode of instantiated.rootNodes) {
        rNode.parent = glbWrapper;
        const candidates: AbstractMesh[] = [];
        if (rNode instanceof AbstractMesh) candidates.push(rNode);
        for (const cm of rNode.getChildMeshes(false)) {
          if (cm instanceof AbstractMesh) candidates.push(cm);
        }
        for (const cm of candidates) {
          meshes.push(cm);
          glbMeshes.push(cm);
          if (cm instanceof Mesh) {
            applyCartoonOutline(cm, 0.022);
          }
          if (shadowGen) {
            shadowGen.addShadowCaster(cm, false);
          }
          if (cm.material && cm.material instanceof PBRMaterial) {
            cm.material.albedoColor = Color3.White();
            cm.material.metallic = 0.02;
            cm.material.roughness = 0.65;
            cm.material.emissiveColor = new Color3(0.11, 0.11, 0.11);
            if (!cm.material.albedoTexture || !cm.material.albedoTexture.isReady() || cm.material.albedoTexture.loadingError) {
              matTexWaits.push(ensureMaterialColormapReady(scene, cm.material).then(() => undefined));
            }
          }
        }
      }

      if (matTexWaits.length > 0) {
        await Promise.all(matTexWaits);
        if (rig.disposed || scene.isDisposed) return;
      }

      // Guarantee every GLB PBRMaterial has a ready colormap texture so characters never render faceless
      let texturesHealthy = glbMeshes.length > 0;
      for (const cm of glbMeshes) {
        if (cm.material instanceof PBRMaterial) {
          if (!cm.material.albedoTexture || !cm.material.albedoTexture.isReady() || cm.material.albedoTexture.loadingError) {
            const ok = await ensureMaterialColormapReady(scene, cm.material);
            if (!ok || !cm.material.albedoTexture || !cm.material.albedoTexture.isReady()) {
              texturesHealthy = false;
            }
          }
        }
      }
      if (rig.disposed || scene.isDisposed) return;

      if (!texturesHealthy) {
        for (const cm of glbMeshes) {
          const idx = meshes.indexOf(cm);
          if (idx >= 0) meshes.splice(idx, 1);
          if (!cm.isDisposed()) cm.dispose();
        }
        for (const ag of instantiated.animationGroups) {
          ag.stop();
          ag.dispose();
        }
        for (const sk of instantiated.skeletons) {
          const sIdx = skeletons.indexOf(sk);
          if (sIdx >= 0) skeletons.splice(sIdx, 1);
          sk.dispose();
        }
        glbWrapper.dispose(false, false);
        throw new Error(`Colormap texture failed for ${def.id}`);
      }

      const computeTreeWorldMatrices = (node: TransformNode | AbstractMesh) => {
        node.computeWorldMatrix(true);
        for (const child of node.getChildren()) {
          if (child instanceof TransformNode || child instanceof AbstractMesh) {
            computeTreeWorldMatrices(child);
          }
        }
      };

      // Normalize height & ground pivot in detached unscaled world space so ancestor
      // scaling (e.g. driverRig.root or modelHolder pose scaling) never skews bounds.
      computeTreeWorldMatrices(glbWrapper);

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;

      const upperPts: Vector3[] = [];
      for (const cm of glbMeshes) {
        if (cm.getTotalVertices() <= 0) continue;
        cm.computeWorldMatrix(true);
        const bi = cm.getBoundingInfo();
        if (!bi) continue;
        for (const v of bi.boundingBox.vectorsWorld) {
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.y < minY) minY = v.y;
          if (v.y > maxY) maxY = v.y;
          if (v.z < minZ) minZ = v.z;
          if (v.z > maxZ) maxZ = v.z;
          upperPts.push(v.clone());
        }
      }

      const rawHeight = maxY - minY;
      if (Number.isFinite(rawHeight) && rawHeight > 0.05) {
        const targetHeight = 1.48;
        const scaleFactor = Math.max(0.01, Math.min(40, targetHeight / rawHeight));
        const headBandY = minY + rawHeight * 0.52;
        let uMinX = Infinity;
        let uMaxX = -Infinity;
        let uMinZ = Infinity;
        let uMaxZ = -Infinity;
        for (const pt of upperPts) {
          if (pt.y >= headBandY) {
            if (pt.x < uMinX) uMinX = pt.x;
            if (pt.x > uMaxX) uMaxX = pt.x;
            if (pt.z < uMinZ) uMinZ = pt.z;
            if (pt.z > uMaxZ) uMaxZ = pt.z;
          }
        }
        const cx = Number.isFinite(uMinX) ? (uMinX + uMaxX) * 0.5 : (minX + maxX) * 0.5;
        const cz = Number.isFinite(uMinZ) ? (uMinZ + uMaxZ) * 0.5 : (minZ + maxZ) * 0.5;
        glbWrapper.scaling.setAll(scaleFactor);
        glbWrapper.position.set(
          -cx * scaleFactor,
          -minY * scaleFactor,
          -cz * scaleFactor,
        );
      }

      glbWrapper.parent = modelHolder;
      const ancestors: TransformNode[] = [];
      let anc = modelHolder.parent;
      while (anc && anc instanceof TransformNode) {
        ancestors.push(anc);
        anc = anc.parent;
      }
      for (let i = ancestors.length - 1; i >= 0; i--) {
        ancestors[i].computeWorldMatrix(true);
      }
      modelHolder.computeWorldMatrix(true);
      computeTreeWorldMatrices(glbWrapper);

      for (const ag of instantiated.animationGroups) {
        const cleanName = ag.name.replace(`${uid}_`, '');
        ag.stop();
        animGroups.set(cleanName, ag);
      }

      const initialClip = rig.pendingClip?.name || 'idle';
      const initialSpeed = rig.pendingClip?.speedRatio ?? 1.0;
      rig.pendingClip = undefined;
      switchClip(rig, initialClip, initialSpeed);

      modelHolder.setEnabled(true);
      rig.modelLoaded = glbMeshes.length > 0;
      resolveReady();
    })
    .catch((err) => {
      console.warn('Animal GLB load warning, using procedural fallback:', def.id, err);
      if (!rig.disposed && !scene.isDisposed) {
        rig.procLimbs = buildProceduralAnimalRig(
          scene,
          modelHolder,
          uid,
          def.id,
          def.accentColor,
          meshes,
          mats,
          shadowGen,
        );
        modelHolder.setEnabled(true);
        rig.modelLoaded = true;
      }
      resolveReady();
    });

  return rig;
}

function switchClip(rig: BabylonAnimalRig, clipName: string, speedRatio = 1.0): void {
  if (rig.animGroups.size === 0) {
    rig.pendingClip = { name: clipName, speedRatio };
    return;
  }
  const resolved = rig.animGroups.has(clipName)
    ? clipName
    : rig.animGroups.has('idle')
      ? 'idle'
      : rig.animGroups.keys().next().value;
  if (!resolved) return;

  if (rig.activeClip === resolved) {
    const cur = rig.animGroups.get(resolved);
    if (cur) cur.speedRatio = speedRatio;
    return;
  }

  if (rig.activeClip) {
    rig.animGroups.get(rig.activeClip)?.stop();
  }
  const next = rig.animGroups.get(resolved);
  if (next) {
    next.start(true, speedRatio);
    rig.activeClip = resolved;
  }
}

export function updateBabylonAnimalPose(
  rig: BabylonAnimalRig,
  animState: AnimState,
  time: number,
  dt: number,
  tension = 0,
): void {
  if (rig.disposed) return;

  rig.stunRing.isVisible = animState === 'ko';

  let desiredClip = 'idle';
  let clipSpeed = 1.0;
  let targetY = 0;
  let targetRotX = 0;
  let targetRotZ = 0;
  let targetScaleY = 1.0;
  let targetScaleXZ = 1.0;

  const isAttack = animState === 'attack';
  rig.knifeNode.setEnabled(isAttack);

  if (animState === 'idle') {
    desiredClip = 'idle';
    targetY = Math.sin(time * 2.4) * 0.02;
  } else if (animState === 'walk') {
    desiredClip = 'walk';
    clipSpeed = 1.15;
  } else if (animState === 'run') {
    desiredClip = 'run';
    clipSpeed = 1.35;
    targetRotX = 0.08;
  } else if (animState === 'drag') {
    desiredClip = 'run';
    clipSpeed = 0.9;
    targetRotX = 0.24;
  } else if (animState === 'attack') {
    desiredClip = 'run';
    clipSpeed = 1.6;
    targetRotX = 0.28;
    targetRotZ = Math.sin(time * 32) * 0.22;
    rig.knifeNode.rotation.y = Math.sin(time * 28) * 1.1;
    rig.knifeNode.rotation.x = 0.25;
  } else if (animState === 'jump') {
    desiredClip = 'idle';
    targetRotX = -0.14;
    targetScaleY = 1.1;
    targetScaleXZ = 0.93;
  } else if (animState === 'fall') {
    desiredClip = 'idle';
    targetRotX = 0.16;
    targetScaleY = 1.06;
    targetScaleXZ = 0.95;
  } else if (animState === 'roll') {
    desiredClip = 'run';
    rig.rollPhase += dt * 13.5;
    targetY = 0.42;
    targetRotX = rig.rollPhase;
  } else if (animState === 'slide') {
    desiredClip = 'static';
    targetY = -0.08;
    targetRotX = -0.32;
  } else if (animState === 'drive') {
    desiredClip = 'static';
    targetY = -0.02 + Math.sin(time * 3.1) * 0.008;
    targetRotX = 0.04;
    targetScaleY = 0.94;
    targetScaleXZ = 0.96;
  } else if (animState === 'ko') {
    desiredClip = 'static';
    targetY = 0.34;
    targetRotX = Math.PI * 0.45;
    targetRotZ = 0.22;
    rig.stunRing.rotation.y += dt * 4.5;
  } else if (animState === 'victory') {
    desiredClip = 'dance';
    clipSpeed = 1.15;
    targetY = Math.abs(Math.sin(time * 5.2)) * 0.18;
  } else if (animState === 'defeat') {
    desiredClip = 'gesture-negative';
    targetRotX = 0.18;
  }

  // Animate procedural quadruped limbs smoothly
  if (rig.procLimbs) {
    const L = rig.procLimbs;
    const isMoving =
      animState === 'walk' ||
      animState === 'run' ||
      animState === 'drag' ||
      animState === 'attack';
    const swingFreq = animState === 'run' || animState === 'attack' ? 12 : 7;
    const swing = isMoving ? Math.sin(time * swingFreq) * 0.52 : 0;
    const blendL = Math.min(1, dt * 12);
    const lrp = (cur: number, dst: number) => cur + (dst - cur) * blendL;

    if (animState === 'drive') {
      if (L.legFL) L.legFL.rotation.x = lrp(L.legFL.rotation.x, -0.35);
      if (L.legFR) L.legFR.rotation.x = lrp(L.legFR.rotation.x, -0.35);
      if (L.legBL) L.legBL.rotation.x = lrp(L.legBL.rotation.x, -0.35);
      if (L.legBR) L.legBR.rotation.x = lrp(L.legBR.rotation.x, -0.35);
      if (L.head) {
        L.head.rotation.y = Math.sin(time * 2.1) * 0.06;
        L.head.rotation.z = 0;
      }
    } else if (animState === 'victory') {
      const wave = Math.sin(time * 7) * 0.45;
      if (L.legFL) L.legFL.rotation.x = lrp(L.legFL.rotation.x, -0.55 + wave);
      if (L.legFR) L.legFR.rotation.x = lrp(L.legFR.rotation.x, -0.55 - wave);
      if (L.legBL) L.legBL.rotation.x = lrp(L.legBL.rotation.x, 0.12);
      if (L.legBR) L.legBR.rotation.x = lrp(L.legBR.rotation.x, 0.12);
      if (L.head) L.head.rotation.z = Math.sin(time * 5.2) * 0.12;
    } else {
      if (L.legFL) L.legFL.rotation.x = lrp(L.legFL.rotation.x, swing);
      if (L.legFR) L.legFR.rotation.x = lrp(L.legFR.rotation.x, -swing);
      if (L.legBL) L.legBL.rotation.x = lrp(L.legBL.rotation.x, -swing);
      if (L.legBR) L.legBR.rotation.x = lrp(L.legBR.rotation.x, swing);
      if (L.head) {
        L.head.rotation.y = Math.sin(time * 1.4) * 0.05;
        L.head.rotation.z = 0;
      }
    }
    if (L.tail) {
      L.tail.rotation.y = Math.sin(time * (isMoving ? 9 : 4)) * 0.32;
    }
  }

  if (rig.infectedMarker.isVisible) {
    rig.infectedMarker.rotation.y += dt * 2.6;
    rig.infectedMarker.position.y = 1.9 + Math.sin(time * 3.5) * 0.08;
  }

  if (animState !== 'roll') {
    rig.rollPhase = 0;
  }

  if (tension > 0.72 && animState !== 'ko' && animState !== 'roll') {
    targetRotZ += Math.sin(time * 24) * 0.05 * (tension - 0.65);
  }

  switchClip(rig, desiredClip, clipSpeed);

  const blend = Math.min(1, dt * 14);
  const lerp = (a: number, b: number) => a + (b - a) * blend;

  rig.bodyPivot.position.y = lerp(rig.bodyPivot.position.y, targetY);
  rig.bodyPivot.rotation.x =
    animState === 'roll' ? targetRotX : lerp(rig.bodyPivot.rotation.x, targetRotX);
  rig.bodyPivot.rotation.z = lerp(rig.bodyPivot.rotation.z, targetRotZ);

  rig.modelHolder.scaling.y = lerp(rig.modelHolder.scaling.y, targetScaleY);
  rig.modelHolder.scaling.x = lerp(rig.modelHolder.scaling.x, targetScaleXZ);
  rig.modelHolder.scaling.z = lerp(rig.modelHolder.scaling.z, targetScaleXZ);
}

