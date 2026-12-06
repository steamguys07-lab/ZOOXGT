import {
  AbstractMesh,
  AnimationGroup,
  AssetContainer,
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
const httpWarmedUrls = new Set<string>();

function warmFetchAsset(url: string): Promise<void> {
  if (httpWarmedUrls.has(url)) return Promise.resolve();
  httpWarmedUrls.add(url);
  return fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then(() => undefined)
    .catch(() => {
      httpWarmedUrls.delete(url);
    });
}

export function preloadAnimalGlb(modelId: string): Promise<void> {
  const def = getAnimalDef(modelId);
  if (def.procedural || !def.modelUrl) return Promise.resolve();
  const fileName = def.modelUrl.split('/').pop() || 'fox.glb';
  return Promise.all([
    warmFetchAsset(`/models/${fileName}`),
    warmFetchAsset('/models/Textures/colormap.png'),
  ]).then(() => undefined);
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
  const promise = SceneLoader.LoadAssetContainerAsync('/models/', fileName, scene).catch((err) => {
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
 * Chunky beveled-box primitive matching the Kenney GLB animal style (lion, tiger, panda, fox).
 * Built via loftVD super-ellipse stations so corners are softly beveled and clean.
 */
function createToyBlock(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  d: number,
  n = 6.2,
  bevel = 0.08,
): Mesh {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const bz = Math.min(hd * 0.22, bevel);
  const bw = Math.max(0.01, hw - bz * 0.55);
  const bh = Math.max(0.01, hh - bz * 0.55);
  const st: Station[] = [
    { z: -hd, yb: -bh, yt: bh, w: bw, n },
    { z: -hd + bz, yb: -hh, yt: hh, w: hw, n },
    { z: hd - bz, yb: -hh, yt: hh, w: hw, n },
    { z: hd, yb: -bh, yt: bh, w: bw, n },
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

  // Match GLB toon colormap PBR settings (matte-soft, low metallic, subtle ambient lift)
  const eyeDarkMat = makeMat(scene, `${uid}_eye_dk`, '#0F172A', mats, 0.28, 0.02);
  const eyeWhiteMat = makeMat(scene, `${uid}_eye_wh`, '#F8FAFC', mats, 0.45, 0.0);

  type Palette = {
    primary: string;
    secondary: string;
    snout: string;
    nose: string;
    extra: string;
  };
  const palettes: Record<string, Palette> = {
    cow: { primary: '#F8FAFC', secondary: '#1E293B', snout: '#F9A8D4', nose: '#BE185D', extra: '#FDE68A' },
    dolphin: { primary: '#38BDF8', secondary: '#E0F2FE', snout: '#7DD3FC', nose: '#0369A1', extra: '#0284C7' },
    horse: { primary: '#B45309', secondary: '#FEF3C7', snout: '#FDBA74', nose: '#451A03', extra: '#D97706' },
    dog: { primary: '#F59E0B', secondary: '#FEF3C7', snout: '#FEF3C7', nose: '#1E293B', extra: '#EF4444' },
    mouse: { primary: '#94A3B8', secondary: '#F1F5F9', snout: '#FBCFE8', nose: '#EC4899', extra: '#F472B6' },
    wolf: { primary: '#64748B', secondary: '#E2E8F0', snout: '#CBD5E1', nose: '#0F172A', extra: '#38BDF8' },
    frog: { primary: '#22C55E', secondary: '#FEF08A', snout: '#86EFAC', nose: '#15803D', extra: '#166534' },
    shark: { primary: '#0284C7', secondary: '#F8FAFC', snout: '#7DD3FC', nose: '#0C4A6E', extra: '#E2E8F0' },
  };
  const pal = palettes[characterId] || {
    primary: accentColor,
    secondary: '#FFFBEB',
    snout: '#FFFBEB',
    nose: '#0F172A',
    extra: '#0F172A',
  };

  const primaryMat = makeMat(scene, `${uid}_p_pri`, pal.primary, mats, 0.65, 0.02);
  const secondaryMat = makeMat(scene, `${uid}_p_sec`, pal.secondary, mats, 0.65, 0.02);
  const snoutMat = makeMat(scene, `${uid}_p_snout`, pal.snout, mats, 0.62, 0.02);
  const noseMat = makeMat(scene, `${uid}_p_nose`, pal.nose, mats, 0.42, 0.02);
  const extraMat = makeMat(scene, `${uid}_p_ext`, pal.extra, mats, 0.58, 0.02);

  // Unified GLB Kenney body core: chunky beveled block (1.25w x 1.06h x 1.24d)
  // resting on 4 stubby legs at y=0..0.30, total target height ~1.48m
  const isAquatic = characterId === 'dolphin' || characterId === 'shark';

  const bodyPivot = new TransformNode(`${uid}_p_body_piv`, scene);
  bodyPivot.position.set(0, 0.72, 0);
  bodyPivot.parent = holder;
  limbs.head = bodyPivot;

  const mainCube = reg(
    createToyBlock(
      scene,
      `${uid}_p_cube`,
      isAquatic ? 1.16 : 1.24,
      isAquatic ? 0.94 : 1.04,
      isAquatic ? 1.32 : 1.22,
      5.8,
      0.09,
    ),
  );
  mainCube.position.set(0, 0, 0);
  mainCube.material = primaryMat;
  mainCube.parent = bodyPivot;

  // Belly / chest plate matching GLB light undersides
  const belly = reg(
    createToyBlock(
      scene,
      `${uid}_p_belly`,
      isAquatic ? 0.88 : 0.84,
      isAquatic ? 0.24 : 0.48,
      isAquatic ? 1.14 : 0.22,
      5.0,
      0.04,
    ),
    false,
    false,
  );
  if (isAquatic) {
    belly.position.set(0, -0.37, 0.04);
  } else {
    belly.position.set(0, -0.18, 0.54);
  }
  belly.material = secondaryMat;
  belly.parent = bodyPivot;

  // 4 identical stubby Kenney legs (or aquatic flippers)
  if (!isAquatic) {
    const legSpecs: [keyof ProcLimbs, number, number][] = [
      ['legFL', 0.27, 0.27],
      ['legFR', -0.27, 0.27],
      ['legBL', 0.27, -0.27],
      ['legBR', -0.27, -0.27],
    ];
    for (const [key, lx, lz] of legSpecs) {
      const lp = new TransformNode(`${uid}_p_${key}`, scene);
      lp.position.set(lx, 0.30, lz);
      lp.parent = holder;
      limbs[key] = lp;

      const leg = reg(createToyBlock(scene, `${uid}_p_${key}_m`, 0.34, 0.31, 0.34, 5.2, 0.04));
      leg.position.set(0, -0.145, 0);
      leg.material =
        characterId === 'cow' || characterId === 'horse' ? primaryMat : primaryMat;
      leg.parent = lp;

      // Hooves / paws at bottom of stubby legs (matching cow/horse/mouse/frog accents)
      if (characterId === 'cow' || characterId === 'horse' || characterId === 'mouse' || characterId === 'frog') {
        const hoof = reg(createToyBlock(scene, `${uid}_p_${key}_hf`, 0.35, 0.11, 0.35, 5.2, 0.025), false, false);
        hoof.position.set(0, -0.245, 0);
        hoof.material =
          characterId === 'cow'
            ? secondaryMat
            : characterId === 'horse'
              ? noseMat
              : characterId === 'mouse'
                ? snoutMat
                : snoutMat;
        hoof.parent = lp;
      }
    }
  } else {
    // Aquatic stubby belly supports + side pectoral fins in the exact same chunky style
    for (const [key, lx] of [
      ['legFL', 0.62],
      ['legFR', -0.62],
    ] as [keyof ProcLimbs, number][]) {
      const fp = new TransformNode(`${uid}_p_${key}`, scene);
      fp.position.set(lx, 0.42, 0.12);
      fp.parent = holder;
      limbs[key] = fp;

      const fin = reg(createToyBlock(scene, `${uid}_p_${key}_f`, 0.36, 0.13, 0.34, 4.8, 0.03));
      fin.position.set(lx > 0 ? 0.12 : -0.12, -0.02, -0.04);
      fin.rotation.z = lx > 0 ? -0.38 : 0.38;
      fin.rotation.y = lx > 0 ? -0.24 : 0.24;
      fin.material = primaryMat;
      fin.parent = fp;
    }
  }

  // Tail pivot at back of blocky torso
  const tailPivot = new TransformNode(`${uid}_p_tail_piv`, scene);
  tailPivot.position.set(0, 0.64, -0.58);
  tailPivot.parent = holder;
  limbs.tail = tailPivot;

  if (characterId === 'dolphin' || characterId === 'shark') {
    const tStem = reg(createToyBlock(scene, `${uid}_p_tstem`, 0.28, 0.24, 0.42, 4.8, 0.04));
    tStem.position.set(0, 0.02, -0.18);
    tStem.material = primaryMat;
    tStem.parent = tailPivot;

    if (characterId === 'dolphin') {
      const fluke = reg(createToyBlock(scene, `${uid}_p_fluke`, 0.72, 0.12, 0.30, 4.5, 0.03));
      fluke.position.set(0, 0.02, -0.40);
      fluke.material = extraMat;
      fluke.parent = tailPivot;
    } else {
      const fluke = reg(createToyBlock(scene, `${uid}_p_fluke`, 0.13, 0.68, 0.32, 4.5, 0.03));
      fluke.position.set(0, 0.14, -0.38);
      fluke.rotation.x = 0.24;
      fluke.material = primaryMat;
      fluke.parent = tailPivot;
    }
  } else if (characterId !== 'frog') {
    const tailLen = characterId === 'wolf' ? 0.54 : characterId === 'mouse' ? 0.56 : 0.46;
    const tailW = characterId === 'wolf' ? 0.24 : characterId === 'mouse' ? 0.10 : 0.16;
    const tail = reg(createToyBlock(scene, `${uid}_p_tail`, tailW, tailW, tailLen, 4.8, 0.03));
    tail.position.set(0, 0.08, -tailLen * 0.42);
    tail.rotation.x = 0.42;
    tail.material =
      characterId === 'mouse' ? snoutMat : characterId === 'horse' ? secondaryMat : primaryMat;
    tail.parent = tailPivot;

    if (characterId === 'cow' || characterId === 'wolf') {
      const tip = reg(createToyBlock(scene, `${uid}_p_ttip`, tailW * 1.25, tailW * 1.25, 0.18, 4.8, 0.03), false, false);
      tip.position.set(0, 0.19, -tailLen * 0.78);
      tip.material = secondaryMat;
      tip.parent = tailPivot;
    }
  }

  // Kenney-style crisp rounded-rect eyes flush on front face (NO bulging spherical cartoon orbs)
  const addBlockEyes = (yOff: number, zOff: number, xDist = 0.30, ew = 0.13, eh = 0.16) => {
    for (const side of [-1, 1]) {
      const eye = reg(createToyBlock(scene, `${uid}_p_eye_${side}`, ew, eh, 0.06, 4.8, 0.015), false, false);
      eye.position.set(side * xDist, yOff, zOff);
      eye.material = eyeDarkMat;
      eye.parent = bodyPivot;

      const glint = reg(createToyBlock(scene, `${uid}_p_eg_${side}`, ew * 0.34, eh * 0.28, 0.03, 4.2, 0.006), false, false);
      glint.position.set(side * xDist + ew * 0.22, yOff + eh * 0.24, zOff + 0.025);
      glint.material = eyeWhiteMat;
      glint.parent = bodyPivot;
    }
  };

  if (characterId === 'cow') {
    addBlockEyes(0.16, 0.60, 0.30);
    // Wide pink blocky cow muzzle
    const muz = reg(createToyBlock(scene, `${uid}_cow_muz`, 0.76, 0.36, 0.28, 5.4, 0.04));
    muz.position.set(0, -0.12, 0.67);
    muz.material = snoutMat;
    muz.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const nos = reg(createToyBlock(scene, `${uid}_cow_nos_${side}`, 0.09, 0.09, 0.05, 4.5, 0.01), false, false);
      nos.position.set(side * 0.17, -0.07, 0.80);
      nos.material = noseMat;
      nos.parent = bodyPivot;

      // Chunky cream horns matching Kenney silhouette
      const horn = reg(createToyBlock(scene, `${uid}_cow_horn_${side}`, 0.16, 0.24, 0.16, 5.0, 0.03));
      horn.position.set(side * 0.36, 0.61, 0.14);
      horn.rotation.z = -side * 0.28;
      horn.material = extraMat;
      horn.parent = bodyPivot;

      // Side boxy floppy ears
      const ear = reg(createToyBlock(scene, `${uid}_cow_ear_${side}`, 0.28, 0.15, 0.18, 5.0, 0.03));
      ear.position.set(side * 0.68, 0.34, 0.06);
      ear.rotation.z = -side * 0.22;
      ear.material = secondaryMat;
      ear.parent = bodyPivot;
    }
    // Signature crisp cow patches flush on body & forehead
    const spotFace = reg(createToyBlock(scene, `${uid}_cow_spf`, 0.42, 0.38, 0.06, 5.2, 0.015), false, false);
    spotFace.position.set(-0.26, 0.26, 0.60);
    spotFace.material = secondaryMat;
    spotFace.parent = bodyPivot;
    const spotSide = reg(createToyBlock(scene, `${uid}_cow_sps`, 0.06, 0.46, 0.48, 5.2, 0.015), false, false);
    spotSide.position.set(0.61, 0.08, -0.14);
    spotSide.material = secondaryMat;
    spotSide.parent = bodyPivot;
    const spotTop = reg(createToyBlock(scene, `${uid}_cow_spt`, 0.44, 0.06, 0.44, 5.2, 0.015), false, false);
    spotTop.position.set(0.22, 0.51, -0.16);
    spotTop.material = secondaryMat;
    spotTop.parent = bodyPivot;
  } else if (characterId === 'horse') {
    addBlockEyes(0.18, 0.60, 0.30);
    // Blocky muzzle + cream forehead blaze
    const muz = reg(createToyBlock(scene, `${uid}_hor_muz`, 0.56, 0.38, 0.36, 5.4, 0.04));
    muz.position.set(0, -0.10, 0.70);
    muz.material = snoutMat;
    muz.parent = bodyPivot;
    const blaze = reg(createToyBlock(scene, `${uid}_hor_blz`, 0.16, 0.42, 0.05, 5.0, 0.01), false, false);
    blaze.position.set(0, 0.22, 0.61);
    blaze.material = secondaryMat;
    blaze.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const nos = reg(createToyBlock(scene, `${uid}_hor_nos_${side}`, 0.08, 0.08, 0.05, 4.5, 0.01), false, false);
      nos.position.set(side * 0.13, -0.05, 0.87);
      nos.material = noseMat;
      nos.parent = bodyPivot;

      const ear = reg(createToyBlock(scene, `${uid}_hor_ear_${side}`, 0.18, 0.28, 0.16, 5.0, 0.03));
      ear.position.set(side * 0.34, 0.63, 0.18);
      ear.rotation.z = -side * 0.12;
      ear.material = primaryMat;
      ear.parent = bodyPivot;
    }
    // Chunky stepped mane ridge just like lion.glb's iconic crown!
    const maneTop = reg(createToyBlock(scene, `${uid}_hor_m1`, 0.26, 0.24, 0.72, 5.2, 0.04));
    maneTop.position.set(0, 0.58, -0.06);
    maneTop.material = secondaryMat;
    maneTop.parent = bodyPivot;
    const maneBack = reg(createToyBlock(scene, `${uid}_hor_m2`, 0.24, 0.52, 0.22, 5.2, 0.04));
    maneBack.position.set(0, 0.22, -0.58);
    maneBack.material = secondaryMat;
    maneBack.parent = bodyPivot;
  } else if (characterId === 'dog') {
    addBlockEyes(0.16, 0.60, 0.29);
    const muz = reg(createToyBlock(scene, `${uid}_dog_muz`, 0.56, 0.34, 0.28, 5.4, 0.04));
    muz.position.set(0, -0.10, 0.68);
    muz.material = snoutMat;
    muz.parent = bodyPivot;
    const nose = reg(createToyBlock(scene, `${uid}_dog_nose`, 0.20, 0.14, 0.08, 5.0, 0.02), false, false);
    nose.position.set(0, -0.02, 0.82);
    nose.material = noseMat;
    nose.parent = bodyPivot;
    const collar = reg(createToyBlock(scene, `${uid}_dog_col`, 1.28, 0.12, 1.26, 5.8, 0.02), false, false);
    collar.position.set(0, -0.38, 0);
    collar.material = extraMat;
    collar.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const ear = reg(createToyBlock(scene, `${uid}_dog_ear_${side}`, 0.18, 0.44, 0.26, 5.0, 0.03));
      ear.position.set(side * 0.66, 0.18, 0.06);
      ear.rotation.z = side * 0.12;
      ear.material = noseMat;
      ear.parent = bodyPivot;
    }
  } else if (characterId === 'mouse') {
    addBlockEyes(0.14, 0.60, 0.27);
    const muz = reg(createToyBlock(scene, `${uid}_mou_muz`, 0.48, 0.30, 0.30, 5.2, 0.04));
    muz.position.set(0, -0.11, 0.68);
    muz.material = secondaryMat;
    muz.parent = bodyPivot;
    const nose = reg(createToyBlock(scene, `${uid}_mou_nose`, 0.16, 0.13, 0.08, 5.0, 0.02), false, false);
    nose.position.set(0, -0.04, 0.83);
    nose.material = noseMat;
    nose.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const ear = reg(createToyBlock(scene, `${uid}_mou_ear_${side}`, 0.42, 0.42, 0.14, 3.8, 0.03));
      ear.position.set(side * 0.50, 0.56, 0.12);
      ear.rotation.y = side * 0.18;
      ear.material = primaryMat;
      ear.parent = bodyPivot;
      const earIn = reg(createToyBlock(scene, `${uid}_mou_ein_${side}`, 0.26, 0.26, 0.06, 3.8, 0.02), false, false);
      earIn.position.set(side * 0.50, 0.56, 0.17);
      earIn.rotation.y = side * 0.18;
      earIn.material = snoutMat;
      earIn.parent = bodyPivot;
    }
  } else if (characterId === 'wolf') {
    addBlockEyes(0.16, 0.60, 0.30);
    const mask = reg(createToyBlock(scene, `${uid}_wlf_msk`, 0.94, 0.38, 0.06, 5.2, 0.02), false, false);
    mask.position.set(0, -0.08, 0.60);
    mask.material = secondaryMat;
    mask.parent = bodyPivot;
    const muz = reg(createToyBlock(scene, `${uid}_wlf_muz`, 0.48, 0.30, 0.34, 5.4, 0.04));
    muz.position.set(0, -0.12, 0.70);
    muz.material = snoutMat;
    muz.parent = bodyPivot;
    const nose = reg(createToyBlock(scene, `${uid}_wlf_nose`, 0.18, 0.12, 0.08, 5.0, 0.02), false, false);
    nose.position.set(0, -0.04, 0.86);
    nose.material = noseMat;
    nose.parent = bodyPivot;
    for (const side of [-1, 1]) {
      const ear = reg(createToyBlock(scene, `${uid}_wlf_ear_${side}`, 0.22, 0.32, 0.18, 4.8, 0.03));
      ear.position.set(side * 0.36, 0.64, 0.18);
      ear.material = primaryMat;
      ear.parent = bodyPivot;
      const ein = reg(createToyBlock(scene, `${uid}_wlf_ein_${side}`, 0.12, 0.20, 0.05, 4.5, 0.015), false, false);
      ein.position.set(side * 0.36, 0.62, 0.26);
      ein.material = secondaryMat;
      ein.parent = bodyPivot;
    }
  } else if (characterId === 'frog') {
    // Wide slightly squashed frog cube + signature twin eye blocks on top
    mainCube.scaling.set(1.06, 0.88, 1.0);
    belly.position.set(0, -0.22, 0.56);
    for (const side of [-1, 1]) {
      const bump = reg(createToyBlock(scene, `${uid}_frg_bmp_${side}`, 0.36, 0.30, 0.34, 5.0, 0.04));
      bump.position.set(side * 0.34, 0.56, 0.24);
      bump.material = primaryMat;
      bump.parent = bodyPivot;

      const eyeW = reg(createToyBlock(scene, `${uid}_frg_ew_${side}`, 0.24, 0.20, 0.06, 4.8, 0.015), false, false);
      eyeW.position.set(side * 0.34, 0.57, 0.39);
      eyeW.material = eyeWhiteMat;
      eyeW.parent = bodyPivot;

      const iris = reg(createToyBlock(scene, `${uid}_frg_ep_${side}`, 0.13, 0.13, 0.05, 4.8, 0.01), false, false);
      iris.position.set(side * 0.34, 0.57, 0.42);
      iris.material = eyeDarkMat;
      iris.parent = bodyPivot;
    }
    const mouth = reg(createToyBlock(scene, `${uid}_frg_mth`, 0.66, 0.07, 0.06, 4.5, 0.01), false, false);
    mouth.position.set(0, 0.02, 0.61);
    mouth.material = extraMat;
    mouth.parent = bodyPivot;
  } else if (characterId === 'dolphin') {
    addBlockEyes(0.10, 0.64, 0.32);
    const beak = reg(createToyBlock(scene, `${uid}_dol_beak`, 0.46, 0.26, 0.38, 5.2, 0.04));
    beak.position.set(0, -0.14, 0.78);
    beak.material = snoutMat;
    beak.parent = bodyPivot;

    const dorsal = reg(createToyBlock(scene, `${uid}_dol_fin`, 0.14, 0.36, 0.34, 4.8, 0.03));
    dorsal.position.set(0, 0.58, -0.06);
    dorsal.rotation.x = -0.22;
    dorsal.material = extraMat;
    dorsal.parent = bodyPivot;
  } else if (characterId === 'shark') {
    addBlockEyes(0.12, 0.64, 0.32);
    const snout = reg(createToyBlock(scene, `${uid}_shk_sn`, 0.68, 0.24, 0.32, 5.2, 0.04));
    snout.position.set(0, -0.04, 0.74);
    snout.material = primaryMat;
    snout.parent = bodyPivot;

    const jaw = reg(createToyBlock(scene, `${uid}_shk_jaw`, 0.60, 0.14, 0.28, 5.0, 0.03), false, false);
    jaw.position.set(0, -0.22, 0.71);
    jaw.material = secondaryMat;
    jaw.parent = bodyPivot;

    // Tiny white blocky shark teeth row
    for (let t = -2; t <= 2; t++) {
      const tooth = reg(createToyBlock(scene, `${uid}_shk_t_${t}`, 0.07, 0.07, 0.04, 4.0, 0.008), false, false);
      tooth.position.set(t * 0.11, -0.13, 0.86);
      tooth.material = eyeWhiteMat;
      tooth.parent = bodyPivot;
    }

    const dorsal = reg(createToyBlock(scene, `${uid}_shk_fin`, 0.14, 0.44, 0.38, 4.8, 0.03));
    dorsal.position.set(0, 0.62, -0.04);
    dorsal.rotation.x = -0.22;
    dorsal.material = primaryMat;
    dorsal.parent = bodyPivot;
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

  loadAnimalContainer(scene, def.id)
    .then((container) => {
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

      for (const rNode of instantiated.rootNodes) {
        rNode.parent = glbWrapper;
        const childMeshes = rNode.getChildMeshes(false);
        for (const cm of childMeshes) {
          if (cm instanceof AbstractMesh) {
            meshes.push(cm);
            glbMeshes.push(cm);
            if (cm instanceof Mesh) {
              applyCartoonOutline(cm, 0.022);
            }
            if (shadowGen) {
              shadowGen.addShadowCaster(cm, false);
            }
            if (cm.material && cm.material instanceof PBRMaterial) {
              cm.material.metallic = 0.02;
              cm.material.roughness = 0.65;
              cm.material.emissiveColor = new Color3(0.11, 0.11, 0.11);
            }
          }
        }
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
          'generic',
          def.accentColor,
          meshes,
          mats,
          shadowGen,
        );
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

