import {
  Color3,
  DynamicTexture,
  InstancedMesh,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { getCarEnvironment } from './carEnvironment.ts';
import { DecalVariant, drawDecal, drawFinish } from './carStyle.ts';
import { GeoBatch, V3 } from './carGeometry.ts';
import { buildCarGeometry, CarBuildResult, CarMetrics, decalPatch } from './carModels.ts';
import { fillSpoiler, fillWheel } from './carWheels.ts';
import {
  CAR_TRAILS,
  CarConfig,
  CarDecalId,
  CarModelId,
  CarPaintFinish,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  DEFAULT_SKIN,
  isHoverCarModel,
  normalizeCarConfig,
} from '../shared/types.ts';
import {
  BabylonAnimalRig,
  buildBabylonAnimalRig,
  updateBabylonAnimalPose,
} from './babylonAnimalCharacter.ts';

export function ensureStudioEnvironment(scene: Scene): void {
  if (!scene.environmentTexture) {
    scene.environmentTexture = getCarEnvironment(scene);
  }
}

export interface BuildCarRigOptions {
  disableOutlines?: boolean;
  lowDetail?: boolean;
  simplifyPbr?: boolean;
  skipDriverBuild?: boolean;
}

export interface BabylonCarRig {
  root: TransformNode;
  bodyPivot: TransformNode;
  modelHolder: TransformNode;
  extrasHolder: TransformNode;
  wheelHolder: TransformNode;
  driverRig: BabylonAnimalRig | null;
  steeringWheel: TransformNode | null;
  policeLights: { red: Mesh; blue: Mesh } | null;
  wheelSpins: { node: TransformNode; isFront: boolean; radius: number }[];
  wheelSteers: TransformNode[];
  shieldBubble: Mesh;
  repairGroup: TransformNode;
  boostFlames: Mesh[];
  trailOrbs: { mesh: Mesh; phase: number }[];
  paintEffectOrbs: { mesh: Mesh; basePos: Vector3; phase: number }[];
  meshes: Mesh[];
  mats: (PBRMaterial | StandardMaterial)[];
  textures: DynamicTexture[];
  config: CarConfig;
  driverSkin: CharacterSkin;
  trailColor: string;
  wheelPhase: number;
  prevSpeed: number;
  suspDip: number;
  demolitionElapsed: number;
  disposed: boolean;
  /** 0 = full detail, 1 = no small parts, 2 = far away (no driver animation). */
  setLodLevel: (level: 0 | 1 | 2) => void;
  updateConfigInPlace: (rawConfig: Partial<CarConfig>) => boolean;
  attachDriverRig: (driver: BabylonAnimalRig | null, skin?: CharacterSkin) => void;
  updateState: (params: {
    speed: number;
    steer: number;
    drifting: boolean;
    turboTimer: number;
    shieldTimer: number;
    hitTimer: number;
    repairTimer: number;
    destroyedTimer: number;
    invulnTimer: number;
    time: number;
    dt: number;
    pitch?: number;
    roll?: number;
    suspOffset?: number;
    slipRatio?: number;
    hpRatio?: number;
    /** Optional explicit brake input; otherwise inferred from deceleration. */
    braking?: boolean;
    /** Optional throttle (0..1); otherwise inferred from acceleration. */
    throttle?: number;
  }) => void;
  dispose: () => void;
}

type ModelMetrics = CarMetrics;

const MODEL_METRICS: Record<CarModelId, ModelMetrics> = {
  race: {
    bodyWidth: 1.08,
    bodyLength: 3.16,
    wheelBaseFrontZ: 1.06,
    wheelBaseRearZ: -1.04,
    trackHalfX: 0.85,
    wheelRadius: 0.34,
    wheelWidth: 0.3,
    hoodY: 0.44,
    hoodZ: 0.86,
    hoodPitch: 0.08,
    hoodSize: 0.44,
    rearDecalY: 0.68,
    rearDecalZ: -0.9,
    rearDecalSize: 0.42,
    doorX: 0.56,
    doorY: 0.37,
    doorZ: -0.18,
    seatY: 0.32,
    seatZ: -0.16,
    driverScale: 0.45,
    wheelCenterY: 0.52,
    wheelCenterZ: 0.2,
    spoilerY: 0.5,
    spoilerZ: -1.42,
    exhaustY: 0.4,
    exhaustZ: -1.72,
    exhaustSpreadX: 0.12,
  },
  race_future: {
    bodyWidth: 1.4,
    bodyLength: 3.1,
    wheelBaseFrontZ: 0.98,
    wheelBaseRearZ: -0.98,
    trackHalfX: 0.79,
    wheelRadius: 0.33,
    wheelWidth: 0.28,
    hoodY: 0.5,
    hoodZ: 0.78,
    hoodPitch: 0.12,
    hoodSize: 0.66,
    rearDecalY: 0.63,
    rearDecalZ: -0.96,
    rearDecalSize: 0.56,
    doorX: 0.72,
    doorY: 0.41,
    doorZ: -0.05,
    seatY: 0.36,
    seatZ: -0.06,
    driverScale: 0.39,
    wheelCenterY: 0.62,
    wheelCenterZ: 0.3,
    spoilerY: 0.55,
    spoilerZ: -1.5,
    exhaustY: 0.3,
    exhaustZ: -1.72,
    exhaustSpreadX: 0.3,
  },
  vortex_gt: {
    bodyWidth: 1.42,
    bodyLength: 3.16,
    wheelBaseFrontZ: 1.0,
    wheelBaseRearZ: -1.0,
    trackHalfX: 0.8,
    wheelRadius: 0.33,
    wheelWidth: 0.29,
    hoodY: 0.5,
    hoodZ: 0.8,
    hoodPitch: 0.12,
    hoodSize: 0.66,
    rearDecalY: 0.63,
    rearDecalZ: -0.98,
    rearDecalSize: 0.56,
    doorX: 0.73,
    doorY: 0.41,
    doorZ: -0.05,
    seatY: 0.36,
    seatZ: -0.06,
    driverScale: 0.39,
    wheelCenterY: 0.62,
    wheelCenterZ: 0.3,
    spoilerY: 0.56,
    spoilerZ: -1.52,
    exhaustY: 0.3,
    exhaustZ: -1.74,
    exhaustSpreadX: 0.3,
  },
  hyperion_x: {
    bodyWidth: 1.46,
    bodyLength: 3.04,
    wheelBaseFrontZ: 0.96,
    wheelBaseRearZ: -0.96,
    trackHalfX: 0.8,
    wheelRadius: 0.34,
    wheelWidth: 0.28,
    hoodY: 0.63,
    hoodZ: 0.8,
    hoodPitch: 0.08,
    hoodSize: 0.74,
    rearDecalY: 0.68,
    rearDecalZ: -0.98,
    rearDecalSize: 0.58,
    doorX: 0.74,
    doorY: 0.45,
    doorZ: -0.04,
    seatY: 0.4,
    seatZ: -0.04,
    driverScale: 0.38,
    wheelCenterY: 0.62,
    wheelCenterZ: 0.3,
    spoilerY: 0.6,
    spoilerZ: -1.44,
    exhaustY: 0.25,
    exhaustZ: -1.6,
    exhaustSpreadX: 0.34,
  },
  hover_delorean: {
    bodyWidth: 1.44,
    bodyLength: 3.12,
    wheelBaseFrontZ: 0.96,
    wheelBaseRearZ: -0.98,
    trackHalfX: 0.82,
    wheelRadius: 0.31,
    wheelWidth: 0.26,
    hoodY: 0.5,
    hoodZ: 0.8,
    hoodPitch: 0.11,
    hoodSize: 0.66,
    rearDecalY: 0.63,
    rearDecalZ: -0.96,
    rearDecalSize: 0.56,
    doorX: 0.72,
    doorY: 0.41,
    doorZ: -0.05,
    seatY: 0.36,
    seatZ: -0.06,
    driverScale: 0.39,
    wheelCenterY: 0.62,
    wheelCenterZ: 0.3,
    spoilerY: 0.58,
    spoilerZ: -1.48,
    exhaustY: 0.38,
    exhaustZ: -1.72,
    exhaustSpreadX: 0.34,
  },
  sedan_sports: {
    bodyWidth: 1.46,
    bodyLength: 2.98,
    wheelBaseFrontZ: 0.94,
    wheelBaseRearZ: -0.94,
    trackHalfX: 0.79,
    wheelRadius: 0.33,
    wheelWidth: 0.26,
    hoodY: 0.63,
    hoodZ: 0.78,
    hoodPitch: 0.07,
    hoodSize: 0.74,
    rearDecalY: 0.68,
    rearDecalZ: -0.98,
    rearDecalSize: 0.58,
    doorX: 0.74,
    doorY: 0.45,
    doorZ: -0.04,
    seatY: 0.4,
    seatZ: -0.04,
    driverScale: 0.38,
    wheelCenterY: 0.62,
    wheelCenterZ: 0.3,
    spoilerY: 0.58,
    spoilerZ: -1.4,
    exhaustY: 0.25,
    exhaustZ: -1.58,
    exhaustSpreadX: 0.34,
  },
  hatchback_sports: {
    bodyWidth: 1.44,
    bodyLength: 2.68,
    wheelBaseFrontZ: 0.84,
    wheelBaseRearZ: -0.84,
    trackHalfX: 0.78,
    wheelRadius: 0.32,
    wheelWidth: 0.25,
    hoodY: 0.64,
    hoodZ: 0.72,
    hoodPitch: 0.08,
    hoodSize: 0.68,
    rearDecalY: 0.69,
    rearDecalZ: -0.88,
    rearDecalSize: 0.52,
    doorX: 0.73,
    doorY: 0.45,
    doorZ: -0.04,
    seatY: 0.46,
    seatZ: -0.04,
    driverScale: 0.39,
    wheelCenterY: 0.72,
    wheelCenterZ: 0.32,
    spoilerY: 0.66,
    spoilerZ: -1.3,
    exhaustY: 0.26,
    exhaustZ: -1.38,
    exhaustSpreadX: 0.34,
  },
  kart: {
    bodyWidth: 1.2,
    bodyLength: 2.28,
    wheelBaseFrontZ: 0.68,
    wheelBaseRearZ: -0.68,
    trackHalfX: 0.73,
    wheelRadius: 0.27,
    wheelWidth: 0.24,
    hoodY: 0.44,
    hoodZ: 0.68,
    hoodPitch: 0.14,
    hoodSize: 0.46,
    rearDecalY: 0.52,
    rearDecalZ: -0.78,
    rearDecalSize: 0.34,
    doorX: 0.62,
    doorY: 0.29,
    doorZ: -0.02,
    seatY: 0.28,
    seatZ: -0.1,
    driverScale: 0.46,
    wheelCenterY: 0.62,
    wheelCenterZ: 0.26,
    spoilerY: 0.55,
    spoilerZ: -1.15,
    exhaustY: 0.34,
    exhaustZ: -1.16,
    exhaustSpreadX: 0.24,
  },
  suv: {
    bodyWidth: 1.54,
    bodyLength: 2.92,
    wheelBaseFrontZ: 0.9,
    wheelBaseRearZ: -0.88,
    trackHalfX: 0.85,
    wheelRadius: 0.4,
    wheelWidth: 0.3,
    hoodY: 0.8,
    hoodZ: 0.84,
    hoodPitch: 0.04,
    hoodSize: 0.76,
    rearDecalY: 0.84,
    rearDecalZ: -0.98,
    rearDecalSize: 0.56,
    doorX: 0.78,
    doorY: 0.57,
    doorZ: -0.04,
    seatY: 0.62,
    seatZ: -0.08,
    driverScale: 0.46,
    wheelCenterY: 0.94,
    wheelCenterZ: 0.26,
    spoilerY: 0.9,
    spoilerZ: -1.2,
    exhaustY: 0.34,
    exhaustZ: -1.56,
    exhaustSpreadX: 0.38,
  },
  truck: {
    bodyWidth: 1.58,
    bodyLength: 3.16,
    wheelBaseFrontZ: 0.98,
    wheelBaseRearZ: -0.96,
    trackHalfX: 0.87,
    wheelRadius: 0.43,
    wheelWidth: 0.33,
    hoodY: 0.86,
    hoodZ: 0.94,
    hoodPitch: 0.03,
    hoodSize: 0.78,
    rearDecalY: 0.84,
    rearDecalZ: -0.98,
    rearDecalSize: 0.58,
    doorX: 0.8,
    doorY: 0.61,
    doorZ: 0.06,
    seatY: 0.68,
    seatZ: 0.02,
    driverScale: 0.41,
    wheelCenterY: 1.1,
    wheelCenterZ: 0.24,
    spoilerY: 0.9,
    spoilerZ: -1.64,
    exhaustY: 0.36,
    exhaustZ: -1.72,
    exhaustSpreadX: 0.4,
  },
  police: {
    bodyWidth: 1.48,
    bodyLength: 3.0,
    wheelBaseFrontZ: 0.94,
    wheelBaseRearZ: -0.94,
    trackHalfX: 0.8,
    wheelRadius: 0.34,
    wheelWidth: 0.27,
    hoodY: 0.64,
    hoodZ: 0.8,
    hoodPitch: 0.06,
    hoodSize: 0.74,
    rearDecalY: 0.69,
    rearDecalZ: -0.98,
    rearDecalSize: 0.58,
    doorX: 0.75,
    doorY: 0.46,
    doorZ: -0.04,
    seatY: 0.44,
    seatZ: -0.06,
    driverScale: 0.38,
    wheelCenterY: 0.72,
    wheelCenterZ: 0.3,
    spoilerY: 0.64,
    spoilerZ: -1.36,
    exhaustY: 0.27,
    exhaustZ: -1.5,
    exhaustSpreadX: 0.36,
  },
};

export function getCarModelMetrics(modelId: CarModelId): CarMetrics {
  return MODEL_METRICS[modelId] || MODEL_METRICS.race;
}

const texCache = new WeakMap<Scene, Map<string, DynamicTexture>>();

function cachedTexture(
  scene: Scene,
  key: string,
  size: number,
  draw: (ctx: CanvasRenderingContext2D) => boolean,
  opts: { alpha?: boolean; mips?: boolean; tile?: number } = {},
): DynamicTexture | null {
  let map = texCache.get(scene);
  if (!map) {
    map = new Map();
    texCache.set(scene, map);
  }
  const hit = map.get(key);
  if (hit) return hit;
  const tex = new DynamicTexture(`cs_${key}`, { width: size, height: size }, scene, opts.mips ?? true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const used = draw(ctx);
  if (!used) {
    tex.dispose();
    return null;
  }
  if (opts.alpha) tex.hasAlpha = true;
  if (opts.tile) {
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = opts.tile;
    tex.vScale = opts.tile;
  }
  tex.anisotropicFilteringLevel = 4;
  tex.update();
  map.set(key, tex);
  return tex;
}

function finishTexture(scene: Scene, hex: string, finish: CarPaintFinish, low: boolean): DynamicTexture | null {
  if (finish === 'gloss' || finish === 'matte' || finish === 'metallic') return null;
  const size = low ? 128 : 256;
  return cachedTexture(scene, `fin_${finish}_${hex}_${size}`, size, (ctx) => drawFinish(ctx, size, hex, finish));
}

function decalTexture(
  scene: Scene,
  decalId: CarDecalId,
  hex: string,
  variant: DecalVariant,
  low: boolean,
): DynamicTexture | null {
  const size = low ? 256 : 512;
  return cachedTexture(
    scene,
    `dec_${decalId}_${hex}_${variant}_${size}`,
    size,
    (ctx) => {
      drawDecal(ctx, size, decalId, hex, variant);
      return true;
    },
    { alpha: true },
  );
}

function applyPaintMatProperties(
  mat: PBRMaterial,
  scene: Scene,
  hex: string,
  finish: CarPaintFinish,
  low = false,
  simplifyPbr = false,
): void {
  mat.reflectionTexture = getCarEnvironment(scene);
  mat.environmentIntensity = 0.75;
  mat.specularIntensity = 1;
  mat.albedoTexture = null;
  mat.emissiveColor = Color3.Black();
  mat.clearCoat.isEnabled = false;
  mat.clearCoat.isTintEnabled = false;
  mat.iridescence.isEnabled = false;

  const baseColor = Color3.FromHexString(hex);
  const finishTex = finishTexture(scene, hex, finish, low);

  if (finishTex) {
    mat.albedoTexture = finishTex;
    mat.albedoColor = Color3.White();
  } else {
    mat.albedoColor = baseColor;
  }

  const noAdvancedCoat = low || simplifyPbr;
  const clear = (intensity: number, rough: number) => {
    if (noAdvancedCoat) return;
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = intensity;
    mat.clearCoat.roughness = rough;
  };

  switch (finish) {
    case 'matte':
      mat.metallic = 0.1;
      mat.roughness = 0.62;
      mat.environmentIntensity = 0.45;
      break;
    case 'metallic':
      mat.metallic = 0.82;
      mat.roughness = 0.22;
      clear(0.9, 0.08);
      break;
    case 'spectraflame':
      // candy: tinted clear coat over bright metal flake
      mat.metallic = 0.92;
      mat.roughness = 0.2;
      mat.environmentIntensity = 1.0;
      if (!noAdvancedCoat) {
        clear(1, 0.04);
        mat.clearCoat.isTintEnabled = true;
        mat.clearCoat.tintColor = baseColor;
        mat.clearCoat.tintThickness = 0.8;
      }
      break;
    case 'chrome':
      mat.metallic = 1;
      mat.roughness = 0.05;
      mat.environmentIntensity = 1.6;
      clear(1, 0.02);
      break;
    case 'pearlescent':
      mat.metallic = 0.5;
      mat.roughness = 0.2;
      clear(1, 0.05);
      if (!noAdvancedCoat) {
        mat.iridescence.isEnabled = true;
        mat.iridescence.intensity = 1;
        mat.iridescence.indexOfRefraction = 1.5;
      }
      break;
    case 'prism_holo':
    case 'holo':
      mat.metallic = 0.78;
      mat.roughness = 0.16;
      mat.environmentIntensity = 1.1;
      clear(1, 0.03);
      if (!noAdvancedCoat) {
        mat.iridescence.isEnabled = true;
        mat.iridescence.intensity = finish === 'prism_holo' ? 0.95 : 0.8;
      }
      break;
    case 'fire_fade':
      mat.metallic = 0.4;
      mat.roughness = 0.2;
      clear(1, 0.05);
      mat.emissiveColor = new Color3(0.06, 0.02, 0.0);
      break;
    case 'neon_carbon':
      mat.metallic = 0.5;
      mat.roughness = 0.28;
      clear(0.7, 0.08);
      mat.emissiveColor = baseColor.scale(0.14);
      break;
    case 'galaxy':
      mat.metallic = 0.45;
      mat.roughness = 0.2;
      clear(1, 0.04);
      mat.emissiveColor = baseColor.scale(0.12);
      break;
    case 'plasma_wave':
      mat.metallic = 0.65;
      mat.roughness = 0.18;
      clear(1, 0.04);
      mat.emissiveColor = new Color3(0.04, 0.1, 0.16);
      break;
    case 'toxic_circuit':
      mat.metallic = 0.55;
      mat.roughness = 0.24;
      clear(0.85, 0.06);
      mat.emissiveColor = new Color3(0.02, 0.14, 0.08);
      break;
    case 'magma_core':
      mat.metallic = 0.35;
      mat.roughness = 0.26;
      clear(0.75, 0.08);
      mat.emissiveColor = new Color3(0.16, 0.05, 0.01);
      break;
    case 'gold_marble':
      mat.metallic = 0.72;
      mat.roughness = 0.15;
      mat.environmentIntensity = 1.1;
      clear(1, 0.03);
      mat.emissiveColor = new Color3(0.08, 0.06, 0.01);
      break;
    case 'camo':
      mat.metallic = 0.2;
      mat.roughness = 0.4;
      clear(0.4, 0.15);
      break;
    default:
      // gloss enamel (classic die-cast)
      mat.metallic = 0.18;
      mat.roughness = 0.16;
      mat.environmentIntensity = 0.85;
      clear(1, 0.04);
      break;
  }
}

function createPaintMat(
  scene: Scene,
  name: string,
  hex: string,
  finish: CarPaintFinish,
  _textures: DynamicTexture[],
  low = false,
  simplifyPbr = false,
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  applyPaintMatProperties(mat, scene, hex, finish, low, simplifyPbr);
  return mat;
}

function createTrimMat(
  scene: Scene,
  name: string,
  hex: string,
  metallic = 0.25,
  roughness = 0.55,
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString(hex);
  mat.metallic = metallic;
  mat.roughness = roughness;
  mat.reflectionTexture = getCarEnvironment(scene);
  mat.environmentIntensity = metallic > 0.6 ? 1.5 : 0.9;
  return mat;
}

/* -------------------------------------------------------------------------- */
/* Shared textures                                                            */
/* -------------------------------------------------------------------------- */

const carbonCache = new WeakMap<Scene, DynamicTexture>();

function getCarbonTexture(scene: Scene): DynamicTexture {
  const cached = carbonCache.get(scene);
  if (cached) return cached;
  const tex = new DynamicTexture('car_carbon_tex', { width: 64, height: 64 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#0B0F18';
  ctx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 16) {
    for (let x = 0; x < 64; x += 16) {
      const alt = ((x + y) / 16) % 2 === 0;
      const grad = ctx.createLinearGradient(x, y, alt ? x + 16 : x, alt ? y : y + 16);
      grad.addColorStop(0, '#2A3347');
      grad.addColorStop(0.5, '#10151F');
      grad.addColorStop(1, '#2A3347');
      ctx.fillStyle = grad;
      ctx.fillRect(x + 1, y + 1, 14, 14);
    }
  }
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 5;
  tex.vScale = 5;
  tex.update();
  carbonCache.set(scene, tex);
  return tex;
}

/* -------------------------------------------------------------------------- */
/* Rig                                                                        */
/* -------------------------------------------------------------------------- */

export function buildBabylonCarRig(
  scene: Scene,
  rawConfig: Partial<CarConfig> | undefined,
  driverSkin: CharacterSkin = DEFAULT_SKIN,
  shadowGen?: ShadowGenerator | null,
  uid = 'car',
  options?: BuildCarRigOptions,
): BabylonCarRig {
  const lowDetail = Boolean(options?.lowDetail);
  const simplifyPbr = Boolean(options?.simplifyPbr);
  const config = normalizeCarConfig(rawConfig || DEFAULT_CAR_CONFIG);
  const trailMeta = CAR_TRAILS.find((t) => t.id === config.trailId) || CAR_TRAILS[1];
  const m = MODEL_METRICS[config.modelId];
  const isHover = isHoverCarModel(config.modelId);

  const root = new TransformNode(`${uid}_car_root`, scene);
  const bodyPivot = new TransformNode(`${uid}_car_pivot`, scene);
  bodyPivot.parent = root;

  const modelHolder = new TransformNode(`${uid}_car_holder`, scene);
  modelHolder.scaling.setAll(1.06);
  modelHolder.parent = bodyPivot;

  const extrasHolder = new TransformNode(`${uid}_car_extras`, scene);
  extrasHolder.parent = modelHolder;

  const wheelHolder = new TransformNode(`${uid}_car_wheels`, scene);
  wheelHolder.scaling.setAll(1.06);
  wheelHolder.parent = root;

  const meshes: Mesh[] = [];
  const instances: InstancedMesh[] = [];
  const detailMeshes: (Mesh | InstancedMesh)[] = [];
  const mats: (PBRMaterial | StandardMaterial)[] = [];
  const textures: DynamicTexture[] = [];
  const wheelSpins: { node: TransformNode; isFront: boolean; radius: number }[] = [];
  const wheelSteers: TransformNode[] = [];
  const boostFlames: Mesh[] = [];
  const trailOrbs: { mesh: Mesh; phase: number }[] = [];
  const paintEffectOrbs: { mesh: Mesh; basePos: Vector3; phase: number }[] = [];
  const env = getCarEnvironment(scene);

  /* ---------------- Materials (PBR, shared inside the rig) ---------------- */
  const paintMat = createPaintMat(scene, `${uid}_paint_m`, config.bodyColor, config.paintFinish, textures, lowDetail, simplifyPbr);

  const upperBody = config.bodyColor.toUpperCase();
  const secondaryHex = upperBody === '#1E293B' ? '#64748B' : upperBody === '#F8FAFC' ? '#0F172A' : '#F8FAFC';
  const secMat = createTrimMat(scene, `${uid}_sec_m`, secondaryHex, 0.3, 0.28);
  const darkMat = createTrimMat(scene, `${uid}_dark_m`, '#171E2C', 0.4, 0.46);
  const chromeMat = createTrimMat(scene, `${uid}_chrome_m`, '#EAF0F8', 1, 0.07);
  const seatMat = createTrimMat(scene, `${uid}_seat_m`, '#222B3D', 0.05, 0.7);
  const rubberMat = createTrimMat(scene, `${uid}_rubber_m`, '#15171D', 0, 0.9);
  const rimMat = createPaintMat(scene, `${uid}_rim_m`, config.rimColor, 'metallic', textures, lowDetail, simplifyPbr);
  const darkRimMat = createTrimMat(scene, `${uid}_drim_m`, '#2A3446', 0.85, 0.3);
  const discMat = createTrimMat(scene, `${uid}_disc_m`, '#778297', 0.9, 0.4);
  const calMat = createTrimMat(scene, `${uid}_cal_m`, '#EF4444', 0.3, 0.3);

  const carbonMat = new PBRMaterial(`${uid}_carbon_m`, scene);
  carbonMat.albedoColor = Color3.White();
  carbonMat.metallic = 0.35;
  carbonMat.roughness = 0.32;
  carbonMat.reflectionTexture = env;
  carbonMat.environmentIntensity = 1;
  if (!lowDetail && !simplifyPbr) {
    carbonMat.albedoTexture = getCarbonTexture(scene);
    carbonMat.clearCoat.isEnabled = true;
    carbonMat.clearCoat.intensity = 0.6;
  } else {
    carbonMat.albedoColor = Color3.FromHexString('#161C28');
  }

  const glassMat = new PBRMaterial(`${uid}_glass_m`, scene);
  glassMat.albedoColor = Color3.FromHexString('#7DD3FC');
  glassMat.metallic = 0.0;
  glassMat.roughness = 0.06;
  glassMat.alpha = 0.24;
  glassMat.reflectionTexture = env;
  glassMat.environmentIntensity = 0.85;
  glassMat.specularIntensity = 0.85;
  glassMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;

  const headlightMat = new StandardMaterial(`${uid}_hl_m`, scene);
  headlightMat.diffuseColor = Color3.FromHexString('#FEF9C3');
  headlightMat.emissiveColor = Color3.FromHexString('#FFF6BE');
  headlightMat.disableLighting = true;

  const taillightMat = new StandardMaterial(`${uid}_tl_m`, scene);
  taillightMat.diffuseColor = Color3.FromHexString('#7F1D1D');
  taillightMat.emissiveColor = Color3.FromHexString('#8E1B1B');
  taillightMat.disableLighting = true;

  const accentGlowMat = new StandardMaterial(`${uid}_ag_m`, scene);
  const accentCol = config.paintFinish === 'neon_carbon' ? config.bodyColor : '#22D3EE';
  accentGlowMat.diffuseColor = Color3.FromHexString(accentCol);
  accentGlowMat.emissiveColor = Color3.FromHexString(accentCol);
  accentGlowMat.disableLighting = true;

  const futureGlowMat = new StandardMaterial(`${uid}_futg_m`, scene);
  futureGlowMat.diffuseColor = Color3.FromHexString(config.rimColor);
  futureGlowMat.emissiveColor = Color3.FromHexString(config.rimColor);
  futureGlowMat.disableLighting = true;

  mats.push(
    paintMat,
    secMat,
    darkMat,
    chromeMat,
    seatMat,
    rubberMat,
    rimMat,
    darkRimMat,
    discMat,
    calMat,
    carbonMat,
    glassMat,
    headlightMat,
    taillightMat,
    accentGlowMat,
    futureGlowMat,
  );

  const bodyMats: Record<string, Material> = {
    paint: paintMat,
    sec: secMat,
    dark: darkMat,
    carbon: carbonMat,
    chrome: chromeMat,
    glass: glassMat,
    seat: seatMat,
    head: headlightMat,
    tail: taillightMat,
    accent: accentGlowMat,
    rubber: rubberMat,
    rimdark: darkRimMat,
    rim: rimMat,
    disc: discMat,
    cal: calMat,
    glow: futureGlowMat,
  };

  let currentConfig = config;
  let lodLevel: 0 | 1 | 2 = 0;

  const removeFromArray = <T>(arr: T[], items: readonly T[]) => {
    if (items.length === 0) return;
    const drop = new Set<T>(items);
    for (let i = arr.length - 1; i >= 0; i--) {
      if (drop.has(arr[i])) arr.splice(i, 1);
    }
  };

  /* ---------------- Body geometry (merged per material) ---------------- */
  const batch = new GeoBatch();
  const built: CarBuildResult = buildCarGeometry(currentConfig.modelId, batch, m, lowDetail);

  // Police livery: white door panels hugging the shell
  if (currentConfig.modelId === 'police') {
    const panel = { z0: -0.62, z1: 0.42, a0: -0.5, a1: 0.62 };
    batch.add('sec', decalPatch(built.body, panel, 0.004, lowDetail));
    batch.add('sec', decalPatch(built.body, { ...panel, a0: Math.PI - panel.a1, a1: Math.PI - panel.a0 }, 0.004, lowDetail));
    batch.add('sec', decalPatch(built.body, { z0: -1.35, z1: -1.0, a0: Math.PI / 2 - 0.45, a1: Math.PI / 2 + 0.45 }, 0.004, lowDetail));
  }

  const body = batch.build(scene, uid, extrasHolder, (k) => bodyMats[k]);
  for (const mesh of body.meshes) {
    meshes.push(mesh);
    const k = mesh.name;
    const isGlassOrEmissive = /glass|_head|_tail|_accent|_decal/.test(k);
    if (shadowGen && !isGlassOrEmissive) shadowGen.addShadowCaster(mesh, false);
    if (/_glass/.test(k)) mesh.alphaIndex = 10;
  }
  detailMeshes.push(...body.detailMeshes);

  /* ---------------- Swappable Spoiler ---------------- */
  const spoilerHolder = new TransformNode(`${uid}_spoiler_grp`, scene);
  spoilerHolder.parent = extrasHolder;
  let spoilerMeshes: Mesh[] = [];
  let spoilerDetailMeshes: (Mesh | InstancedMesh)[] = [];
  let spoilerVersion = 0;

  const rebuildSpoiler = (cfg: CarConfig) => {
    for (const sm of spoilerMeshes) {
      if (!sm.isDisposed()) sm.dispose();
    }
    removeFromArray(meshes, spoilerMeshes);
    removeFromArray(detailMeshes, spoilerDetailMeshes);
    spoilerMeshes = [];
    spoilerDetailMeshes = [];

    if (cfg.spoilerId === 'none') return;
    spoilerVersion += 1;
    const sBatch = new GeoBatch();
    fillSpoiler(sBatch, cfg.spoilerId, m.spoilerY, m.spoilerZ, lowDetail);
    const builtSpoiler = sBatch.build(scene, `${uid}_sp${spoilerVersion}`, spoilerHolder, (k) => bodyMats[k]);
    for (const mesh of builtSpoiler.meshes) {
      meshes.push(mesh);
      spoilerMeshes.push(mesh);
      if (shadowGen) shadowGen.addShadowCaster(mesh, false);
    }
    for (const dm of builtSpoiler.detailMeshes) {
      dm.setEnabled(lodLevel === 0);
      detailMeshes.push(dm);
      spoilerDetailMeshes.push(dm);
    }
  };
  rebuildSpoiler(currentConfig);

  /* ---------------- Swappable Decals ---------------- */
  const decalHolder = new TransformNode(`${uid}_decal_grp`, scene);
  decalHolder.parent = extrasHolder;
  let decalMeshes: Mesh[] = [];
  let decalOwnMats: { mat: StandardMaterial; variant: DecalVariant }[] = [];
  let decalVersion = 0;

  const rebuildDecals = (cfg: CarConfig) => {
    for (const dmMesh of decalMeshes) {
      if (!dmMesh.isDisposed()) dmMesh.dispose();
    }
    for (const entry of decalOwnMats) {
      entry.mat.dispose();
    }
    removeFromArray(meshes, decalMeshes);
    removeFromArray(mats, decalOwnMats.map((e) => e.mat));
    decalMeshes = [];
    decalOwnMats = [];

    if (cfg.decalId === 'none') return;
    decalVersion += 1;
    const dBatch = new GeoBatch();
    const dMats: Record<string, Material> = {};
    const mkMat = (variant: DecalVariant, key: string) => {
      const tex = decalTexture(scene, cfg.decalId, cfg.bodyColor, variant, lowDetail);
      if (!tex) return;
      const dm = new StandardMaterial(`${uid}_${key}_v${decalVersion}_m`, scene);
      dm.diffuseTexture = tex;
      dm.useAlphaFromDiffuseTexture = true;
      dm.specularColor = new Color3(0.35, 0.35, 0.35);
      dm.backFaceCulling = false;
      dm.zOffset = -6;
      mats.push(dm);
      decalOwnMats.push({ mat: dm, variant });
      dMats[key] = dm;
    };
    mkMat('top', 'decal');
    mkMat('doorR', 'decalR');
    mkMat('doorL', 'decalL');
    dBatch.add('decal', decalPatch(built.body, built.hood, 0.008, lowDetail));
    dBatch.add('decal', decalPatch(built.body, built.deck, 0.008, lowDetail));
    const d = built.door;
    dBatch.add('decalR', decalPatch(built.body, d, 0.008, lowDetail));
    dBatch.add('decalL', decalPatch(built.body, { ...d, a0: Math.PI - d.a1, a1: Math.PI - d.a0 }, 0.008, lowDetail));

    const builtDecal = dBatch.build(scene, `${uid}_dc${decalVersion}`, decalHolder, (k) => dMats[k]);
    for (const mesh of builtDecal.meshes) {
      meshes.push(mesh);
      decalMeshes.push(mesh);
    }
  };
  rebuildDecals(currentConfig);

  /* ---------------- Cockpit steering wheel (animated) ---------------- */
  const steerPivot = new TransformNode(`${uid}_sw_piv`, scene);
  steerPivot.position.set(0, m.wheelCenterY, m.wheelCenterZ);
  steerPivot.rotation.x = 0.55;
  steerPivot.parent = extrasHolder;
  const swRim = MeshBuilder.CreateTorus(
    `${uid}_sw_rim`,
    { diameter: 0.3, thickness: 0.05, tessellation: lowDetail ? 12 : 20 },
    scene,
  );
  swRim.rotation.x = Math.PI / 2;
  swRim.material = darkMat;
  swRim.parent = steerPivot;
  meshes.push(swRim);
  const swHub = MeshBuilder.CreateBox(`${uid}_sw_hub`, { width: 0.22, height: 0.035, depth: 0.05 }, scene);
  swHub.material = paintMat;
  swHub.parent = steerPivot;
  meshes.push(swHub);

  /* ---------------- Police beacons ---------------- */
  let policeLights: { red: Mesh; blue: Mesh } | null = null;
  if (built.beacons) {
    const redMat = new StandardMaterial(`${uid}_pol_red_m`, scene);
    redMat.diffuseColor = Color3.FromHexString('#EF4444');
    redMat.emissiveColor = Color3.FromHexString('#FF3B3B');
    redMat.disableLighting = true;
    const blueMat = new StandardMaterial(`${uid}_pol_blu_m`, scene);
    blueMat.diffuseColor = Color3.FromHexString('#3B82F6');
    blueMat.emissiveColor = Color3.FromHexString('#4C9BFF');
    blueMat.disableLighting = true;
    mats.push(redMat, blueMat);
    const [bw, bh, bd] = built.beacons.size;
    const mk = (name: string, mat: StandardMaterial, p: V3) => {
      const b = MeshBuilder.CreateCapsule(
        name,
        { radius: bd * 0.5, height: bw, orientation: new Vector3(1, 0, 0), tessellation: 8, subdivisions: 1 },
        scene,
      );
      b.scaling.y = bh / bd;
      b.position.set(p[0], p[1], p[2]);
      b.material = mat;
      b.parent = extrasHolder;
      meshes.push(b);
      return b;
    };
    policeLights = {
      red: mk(`${uid}_pol_r`, redMat, built.beacons.red),
      blue: mk(`${uid}_pol_b`, blueMat, built.beacons.blue),
    };
  }

  /* ---------------- Driver ---------------- */
  let ownsDriverRig = !options?.skipDriverBuild;
  let driverRig: BabylonAnimalRig | null = ownsDriverRig
    ? buildBabylonAnimalRig(
        scene,
        driverSkin,
        driverSkin.bodyColor || '#F97316',
        lowDetail ? null : (shadowGen ?? null),
        `${uid}_driver`,
        false,
        false,
      )
    : null;
  if (driverRig) {
    driverRig.root.parent = extrasHolder;
    driverRig.root.position.set(0, m.seatY, m.seatZ + 0.02);
    driverRig.root.scaling.setAll(m.driverScale);
    driverRig.teamRing.isVisible = false;
  }

  /* ---------------- Wheels or Hover Thruster Pods ---------------- */
  const wheelCoords: { x: number; y: number; z: number; isFront: boolean; isLeft: boolean }[] = [
    { x: m.trackHalfX, y: m.wheelRadius, z: m.wheelBaseFrontZ, isFront: true, isLeft: true },
    { x: -m.trackHalfX, y: m.wheelRadius, z: m.wheelBaseFrontZ, isFront: true, isLeft: false },
    { x: m.trackHalfX, y: m.wheelRadius, z: m.wheelBaseRearZ, isFront: false, isLeft: true },
    { x: -m.trackHalfX, y: m.wheelRadius, z: m.wheelBaseRearZ, isFront: false, isLeft: false },
  ];

  const wheelHubs: Vector3[] = [];
  let wheelGroupNodes: TransformNode[] = [];
  let wheelOwnMeshes: Mesh[] = [];
  let wheelOwnInstances: InstancedMesh[] = [];
  let wheelOwnDetailMeshes: (Mesh | InstancedMesh)[] = [];
  let wheelVersion = 0;

  const rebuildWheels = (cfg: CarConfig) => {
    for (const inst of wheelOwnInstances) {
      if (!inst.isDisposed()) inst.dispose();
    }
    for (const msh of wheelOwnMeshes) {
      if (!msh.isDisposed()) msh.dispose();
    }
    for (const node of wheelGroupNodes) {
      if (!node.isDisposed()) node.dispose(false, false);
    }
    removeFromArray(instances, wheelOwnInstances);
    removeFromArray(meshes, wheelOwnMeshes);
    removeFromArray(detailMeshes, wheelOwnDetailMeshes);
    wheelOwnInstances = [];
    wheelOwnMeshes = [];
    wheelOwnDetailMeshes = [];
    wheelGroupNodes = [];
    wheelSpins.length = 0;
    wheelSteers.length = 0;
    wheelHubs.length = 0;
    wheelVersion += 1;
    const wTag = `${uid}_wv${wheelVersion}`;

    if (isHover) {
      // Sleek angled antigravity repulsor pods instead of rolling tyres
      const podHousing = MeshBuilder.CreateCylinder(
        `${wTag}_hp_house`,
        { height: 0.14, diameterTop: m.wheelRadius * 1.65, diameterBottom: m.wheelRadius * 1.4, tessellation: lowDetail ? 12 : 20 },
        scene,
      );
      podHousing.material = darkMat;
      const podRing = MeshBuilder.CreateTorus(
        `${wTag}_hp_ring`,
        { diameter: m.wheelRadius * 1.48, thickness: 0.045, tessellation: lowDetail ? 12 : 20 },
        scene,
      );
      podRing.position.y = -0.055;
      podRing.material = accentGlowMat;
      const podCore = MeshBuilder.CreateCylinder(
        `${wTag}_hp_core`,
        { height: 0.05, diameter: m.wheelRadius * 1.15, tessellation: lowDetail ? 10 : 16 },
        scene,
      );
      podCore.position.y = -0.06;
      podCore.material = chromeMat;
      meshes.push(podHousing, podRing, podCore);
      wheelOwnMeshes.push(podHousing, podRing, podCore);
      if (shadowGen) shadowGen.addShadowCaster(podHousing, false);

      wheelCoords.forEach((wc, wi) => {
        const steer = new TransformNode(`${wTag}_wsteer_${wi}`, scene);
        steer.position.set(wc.x * 0.92, wc.y * 0.72, wc.z);
        steer.rotation.z = wc.isLeft ? -0.26 : 0.26;
        steer.parent = wheelHolder;
        wheelGroupNodes.push(steer);
        if (wc.isFront) wheelSteers.push(steer);

        const spin = new TransformNode(`${wTag}_wspin_${wi}`, scene);
        spin.parent = steer;
        wheelGroupNodes.push(spin);
        wheelSpins.push({ node: spin, isFront: wc.isFront, radius: m.wheelRadius });
        wheelHubs.push(new Vector3(wc.x, wc.y, wc.z));

        if (wi === 0) {
          podHousing.parent = steer;
          podRing.parent = steer;
          podCore.parent = spin;
        } else {
          const ih = podHousing.createInstance(`${wTag}_hp_house_i${wi}`);
          const ir = podRing.createInstance(`${wTag}_hp_ring_i${wi}`);
          const ic = podCore.createInstance(`${wTag}_hp_core_i${wi}`);
          ih.parent = steer;
          ir.parent = steer;
          ic.parent = spin;
          instances.push(ih, ir, ic);
          wheelOwnInstances.push(ih, ir, ic);
          if (shadowGen) shadowGen.addShadowCaster(ih, false);
        }
      });
    } else {
      const wheelMasters: Mesh[] = [];
      const caliperMasters: Mesh[] = [];
      const spinBatch = new GeoBatch();
      const statBatch = new GeoBatch();
      fillWheel(cfg.wheelId, m.wheelRadius, m.wheelWidth, lowDetail, spinBatch, statBatch);

      wheelCoords.forEach((wc, wi) => {
        const steer = new TransformNode(`${wTag}_wsteer_${wi}`, scene);
        steer.position.set(wc.x, wc.y, wc.z);
        steer.parent = wheelHolder;
        wheelGroupNodes.push(steer);
        if (wc.isFront) wheelSteers.push(steer);

        const spin = new TransformNode(`${wTag}_wspin_${wi}`, scene);
        spin.parent = steer;
        wheelGroupNodes.push(spin);
        wheelSpins.push({ node: spin, isFront: wc.isFront, radius: m.wheelRadius });

        const flip = new TransformNode(`${wTag}_wflip_${wi}`, scene);
        flip.parent = spin;
        flip.rotation.y = wc.isLeft ? 0 : Math.PI;
        wheelGroupNodes.push(flip);
        const sflip = new TransformNode(`${wTag}_wsflip_${wi}`, scene);
        sflip.parent = steer;
        sflip.rotation.y = wc.isLeft ? 0 : Math.PI;
        wheelGroupNodes.push(sflip);

        wheelHubs.push(new Vector3(wc.x, wc.y, wc.z));

        if (wi === 0) {
          const sp = spinBatch.build(scene, `${wTag}_wh`, flip, (k) => bodyMats[k]);
          wheelMasters.push(...sp.meshes);
          meshes.push(...sp.meshes);
          wheelOwnMeshes.push(...sp.meshes);
          for (const dm of sp.detailMeshes) {
            dm.setEnabled(lodLevel === 0);
            detailMeshes.push(dm);
            wheelOwnDetailMeshes.push(dm);
          }
          if (shadowGen) {
            for (const wm of wheelMasters) shadowGen.addShadowCaster(wm, false);
          }
          const st = statBatch.build(scene, `${wTag}_whs`, sflip, (k) => bodyMats[k]);
          caliperMasters.push(...st.meshes);
          meshes.push(...st.meshes);
          wheelOwnMeshes.push(...st.meshes);
          for (const dm of st.detailMeshes) {
            dm.setEnabled(lodLevel === 0);
            detailMeshes.push(dm);
            wheelOwnDetailMeshes.push(dm);
          }
        } else {
          for (const master of wheelMasters) {
            const inst = master.createInstance(`${master.name}_i${wi}`);
            inst.parent = flip;
            instances.push(inst);
            wheelOwnInstances.push(inst);
            if (shadowGen) shadowGen.addShadowCaster(inst, false);
            if (master.name.endsWith('_d')) {
              inst.setEnabled(lodLevel === 0);
              detailMeshes.push(inst);
              wheelOwnDetailMeshes.push(inst);
            }
          }
          for (const master of caliperMasters) {
            const inst = master.createInstance(`${master.name}_i${wi}`);
            inst.parent = sflip;
            instances.push(inst);
            wheelOwnInstances.push(inst);
            if (master.name.endsWith('_d')) {
              inst.setEnabled(lodLevel === 0);
              detailMeshes.push(inst);
              wheelOwnDetailMeshes.push(inst);
            }
          }
        }
      });
    }
  };
  rebuildWheels(currentConfig);

  /* ---------------- Suspension arms (open-wheel cars) ---------------- */
  const armMeshes: { mesh: Mesh | InstancedMesh; hub: Vector3; anchor: Vector3 }[] = [];
  if (built.openWheels && !isHover) {
    const master = MeshBuilder.CreateCylinder(
      `${uid}_arm`,
      { height: 1, diameter: 0.04, tessellation: lowDetail ? 5 : 7 },
      scene,
    );
    master.material = carbonMat;
    master.parent = root;
    meshes.push(master);
    let first = true;
    wheelCoords.forEach((wc) => {
      const sx = wc.x > 0 ? 1 : -1;
      const hubX = sx * (m.trackHalfX - m.wheelWidth * 0.5 + 0.02);
      for (const [yOff, aOff] of [
        [0.07, 0.1],
        [-0.07, -0.1],
      ] as [number, number][]) {
        for (const dz of [-0.14, 0.14]) {
          const mesh = first ? master : master.createInstance(`${uid}_arm_i${armMeshes.length}`);
          if (!first) {
            (mesh as InstancedMesh).parent = root;
            instances.push(mesh as InstancedMesh);
          }
          first = false;
          armMeshes.push({
            mesh,
            hub: new Vector3(hubX, wc.y + yOff, wc.z).scale(1.06),
            anchor: new Vector3(sx * built.armAnchor.x, built.armAnchor.y + aOff, wc.z + dz),
          });
        }
      }
    });
  }

  /* ---------------- Special finish effects ---------------- */
  const paintFxHolder = new TransformNode(`${uid}_pfx_grp`, scene);
  paintFxHolder.parent = extrasHolder;
  let paintFxMeshes: Mesh[] = [];
  let paintFxMats: StandardMaterial[] = [];
  let paintFxVersion = 0;

  const rebuildPaintFx = (cfg: CarConfig) => {
    for (const pm of paintFxMeshes) {
      if (!pm.isDisposed()) pm.dispose();
    }
    for (const mt of paintFxMats) mt.dispose();
    removeFromArray(meshes, paintFxMeshes);
    removeFromArray(mats, paintFxMats);
    paintFxMeshes = [];
    paintFxMats = [];
    paintEffectOrbs.length = 0;

    if (
      lowDetail ||
      !(
        cfg.paintFinish === 'pearlescent' ||
        cfg.paintFinish === 'galaxy' ||
        cfg.paintFinish === 'neon_carbon' ||
        cfg.paintFinish === 'chrome' ||
        cfg.paintFinish === 'prism_holo' ||
        cfg.paintFinish === 'plasma_wave' ||
        cfg.paintFinish === 'magma_core' ||
        cfg.paintFinish === 'toxic_circuit' ||
        cfg.paintFinish === 'gold_marble'
      )
    ) {
      return;
    }

    paintFxVersion += 1;
    const glowHex =
      cfg.paintFinish === 'galaxy'
        ? '#A855F7'
        : cfg.paintFinish === 'pearlescent'
          ? '#F472B6'
          : cfg.paintFinish === 'chrome'
            ? '#E2E8F0'
            : cfg.paintFinish === 'plasma_wave' || cfg.paintFinish === 'prism_holo'
              ? '#38BDF8'
              : cfg.paintFinish === 'toxic_circuit'
                ? '#00F5A0'
                : cfg.paintFinish === 'magma_core'
                  ? '#F97316'
                  : cfg.paintFinish === 'gold_marble'
                    ? '#FACC15'
                    : cfg.bodyColor;

    const fxMat = new StandardMaterial(`${uid}_pfx_m_${paintFxVersion}`, scene);
    fxMat.diffuseColor = Color3.FromHexString(glowHex);
    fxMat.emissiveColor = Color3.FromHexString(glowHex);
    fxMat.alpha = 0.85;
    fxMat.disableLighting = true;
    mats.push(fxMat);
    paintFxMats.push(fxMat);

    if (
      cfg.paintFinish === 'neon_carbon' ||
      cfg.paintFinish === 'galaxy' ||
      cfg.paintFinish === 'plasma_wave' ||
      cfg.paintFinish === 'toxic_circuit'
    ) {
      for (const sx of [-1, 1]) {
        const ug = MeshBuilder.CreateBox(
          `${uid}_ug_${paintFxVersion}_${sx}`,
          { width: 0.08, height: 0.04, depth: m.bodyLength * 0.6 },
          scene,
        );
        ug.position.set(sx * (m.trackHalfX - 0.1), 0.08, 0);
        ug.material = fxMat;
        ug.parent = paintFxHolder;
        meshes.push(ug);
        paintFxMeshes.push(ug);
      }
    }

    for (let i = 0; i < 4; i++) {
      const sparkle = MeshBuilder.CreatePolyhedron(`${uid}_spk_${paintFxVersion}_${i}`, { type: 1, size: 0.065 }, scene);
      const basePos = new Vector3(
        (i % 2 === 0 ? 1 : -1) * (m.trackHalfX + 0.02),
        0.62 + (i % 2) * 0.25,
        i < 2 ? 0.65 : -0.65,
      );
      sparkle.position.copyFrom(basePos);
      sparkle.material = fxMat;
      sparkle.parent = paintFxHolder;
      paintEffectOrbs.push({ mesh: sparkle, basePos, phase: i * 1.57 });
      meshes.push(sparkle);
      paintFxMeshes.push(sparkle);
    }
  };
  rebuildPaintFx(currentConfig);

  /* ---------------- Shield / repair / boost / trail ---------------- */
  const shieldMat = new StandardMaterial(`${uid}_shield_m`, scene);
  shieldMat.diffuseColor = Color3.FromHexString('#06B6D4');
  shieldMat.emissiveColor = Color3.FromHexString('#38BDF8');
  shieldMat.alpha = 0.34;
  shieldMat.backFaceCulling = false;
  mats.push(shieldMat);

  const shieldBubble = MeshBuilder.CreateSphere(
    `${uid}_shield`,
    { diameterX: 2.35, diameterY: 1.75, diameterZ: 3.7, segments: 14 },
    scene,
  );
  shieldBubble.position.y = 0.72;
  shieldBubble.material = shieldMat;
  shieldBubble.parent = bodyPivot;
  shieldBubble.isVisible = false;
  meshes.push(shieldBubble);

  const repairGroup = new TransformNode(`${uid}_repair_grp`, scene);
  repairGroup.position.y = 1.65;
  repairGroup.parent = bodyPivot;
  const gearMat = new StandardMaterial(`${uid}_gear_m`, scene);
  gearMat.diffuseColor = Color3.FromHexString('#22C55E');
  gearMat.emissiveColor = Color3.FromHexString('#4ADE80');
  mats.push(gearMat);
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI * 2;
    const gear = MeshBuilder.CreateTorus(`${uid}_gear_${i}`, { diameter: 0.42, thickness: 0.1, tessellation: 8 }, scene);
    gear.position.set(Math.cos(ang) * 0.75, 0, Math.sin(ang) * 0.75);
    gear.rotation.x = Math.PI / 2;
    gear.material = gearMat;
    gear.parent = repairGroup;
    meshes.push(gear);
  }
  repairGroup.setEnabled(false);

  const flameMat = new StandardMaterial(`${uid}_flame_m`, scene);
  flameMat.diffuseColor = Color3.FromHexString(trailMeta.color);
  flameMat.emissiveColor = Color3.FromHexString(trailMeta.color);
  flameMat.disableLighting = true;
  mats.push(flameMat);
  for (const side of [-1, 1]) {
    const cone = MeshBuilder.CreateCylinder(
      `${uid}_flame_${side}`,
      { height: 0.85, diameterTop: 0.02, diameterBottom: 0.22, tessellation: 10 },
      scene,
    );
    cone.rotation.x = -Math.PI / 2;
    cone.position.set(side * m.exhaustSpreadX, m.exhaustY, m.exhaustZ - 0.36);
    cone.material = flameMat;
    cone.parent = extrasHolder;
    cone.isVisible = false;
    boostFlames.push(cone);
    meshes.push(cone);
  }

  /* ---------------- Trail particles (style depends on trail id) ---------------- */
  type TrailKind = 'puff' | 'flame' | 'shard' | 'zap' | 'bubble' | 'crystal' | 'ribbon';
  const resolveTrailKind = (trailId: CarConfig['trailId']): TrailKind =>
    trailId === 'smoke'
      ? 'puff'
      : trailId === 'nitro_blue' || trailId === 'fire'
        ? 'flame'
        : trailId === 'electric' || trailId === 'void_lightning'
          ? 'zap'
          : trailId === 'sparks' || trailId === 'gold_sparks' || trailId === 'sonic_boom'
            ? 'shard'
            : trailId === 'toxic'
              ? 'bubble'
              : trailId === 'ice' || trailId === 'frost_ice'
                ? 'crystal'
                : 'ribbon';

  let trailKind: TrailKind = resolveTrailKind(currentConfig.trailId);
  const trailCores: { mesh: Mesh | InstancedMesh }[] = [];
  const trailMats: StandardMaterial[] = [];
  const ribbonBaseColor = Color3.FromHexString(trailMeta.color);
  let trailOwnMats: StandardMaterial[] = [];
  let trailOwnMeshes: Mesh[] = [];
  let trailOwnInstances: InstancedMesh[] = [];
  let trailVersion = 0;

  const rebuildTrailOrbs = (cfg: CarConfig, tMeta: (typeof CAR_TRAILS)[number]) => {
    for (const inst of trailOwnInstances) {
      if (!inst.isDisposed()) inst.dispose();
    }
    for (const msh of trailOwnMeshes) {
      if (!msh.isDisposed()) msh.dispose();
    }
    for (const mt of trailOwnMats) mt.dispose();
    removeFromArray(instances, trailOwnInstances);
    removeFromArray(meshes, trailOwnMeshes);
    removeFromArray(mats, trailOwnMats);
    trailOwnInstances = [];
    trailOwnMeshes = [];
    trailOwnMats = [];
    trailOrbs.length = 0;
    trailCores.length = 0;
    trailMats.length = 0;

    trailVersion += 1;
    trailKind = resolveTrailKind(cfg.trailId);
    ribbonBaseColor.copyFrom(Color3.FromHexString(tMeta.color));

    const glowMat = (name: string, hex: string, alpha = 1) => {
      const mt = new StandardMaterial(`${uid}_${name}_v${trailVersion}`, scene);
      mt.diffuseColor = Color3.FromHexString(hex);
      mt.emissiveColor = Color3.FromHexString(hex);
      mt.disableLighting = true;
      mt.alpha = alpha;
      mats.push(mt);
      trailOwnMats.push(mt);
      return mt;
    };

    const poolCount = lowDetail ? 4 : trailKind === 'flame' ? 4 : trailKind === 'ribbon' ? 6 : trailKind === 'zap' ? 6 : 8;
    const outerHex =
      cfg.trailId === 'fire' ? '#FF7A18' : cfg.trailId === 'nitro_blue' ? '#2BA8FF' : tMeta.color;
    const makeMaster = (): Mesh => {
      switch (trailKind) {
        case 'puff':
        case 'bubble':
          return MeshBuilder.CreateSphere(`${uid}_tp_${trailVersion}`, { diameter: 0.3, segments: 6 }, scene);
        case 'flame':
          return MeshBuilder.CreateCylinder(
            `${uid}_tp_${trailVersion}`,
            { height: 0.8, diameterTop: 0.0, diameterBottom: 0.24, tessellation: lowDetail ? 6 : 9 },
            scene,
          );
        case 'shard':
        case 'zap':
          return MeshBuilder.CreateBox(`${uid}_tp_${trailVersion}`, { width: 0.035, height: 0.035, depth: 0.26 }, scene);
        case 'crystal':
          return MeshBuilder.CreatePolyhedron(`${uid}_tp_${trailVersion}`, { type: 1, size: 0.075 }, scene);
        default:
          return MeshBuilder.CreateSphere(`${uid}_tp_${trailVersion}`, { diameterX: 0.12, diameterY: 0.12, diameterZ: 0.46, segments: 6 }, scene);
      }
    };
    const outerMat =
      trailKind === 'puff'
        ? glowMat('tr_puff', '#D7DEE9', 0.5)
        : trailKind === 'bubble'
          ? glowMat('tr_bub', '#84CC16', 0.7)
          : trailKind === 'ribbon'
            ? null
            : glowMat('tr_main', outerHex, trailKind === 'flame' ? 0.9 : 1);
    if (trailKind === 'puff') (outerMat as StandardMaterial).disableLighting = false;
    const meshAssign = (mesh: Mesh | InstancedMesh, i: number) => {
      mesh.parent = bodyPivot;
      mesh.isVisible = false;
      mesh.isPickable = false;
      if (mesh instanceof InstancedMesh) {
        instances.push(mesh);
        trailOwnInstances.push(mesh);
      } else {
        meshes.push(mesh);
        trailOwnMeshes.push(mesh);
      }
      trailOrbs.push({ mesh: mesh as Mesh, phase: i / poolCount });
    };
    for (let i = 0; i < poolCount; i++) {
      const mesh = i === 0 ? makeMaster() : (trailOrbs[0].mesh as Mesh).createInstance(`${uid}_tp${trailVersion}_${i}`);
      let mt: StandardMaterial | null = outerMat;
      if (trailKind === 'ribbon') {
        mt = glowMat(`tr_rb${i}`, tMeta.color);
        trailMats.push(mt);
      }
      if (i === 0 && mt) (mesh as Mesh).material = mt;
      if (i > 0 && trailKind === 'ribbon' && mt) {
        (mesh as InstancedMesh).dispose();
        const solo = makeMaster();
        solo.material = mt;
        meshAssign(solo, i);
        continue;
      }
      meshAssign(mesh, i);
    }
    if (trailKind === 'flame') {
      const coreMat = glowMat('tr_core', cfg.trailId === 'fire' ? '#FFE27A' : '#E8FBFF');
      for (let i = 0; i < poolCount; i++) {
        const core = i === 0 ? makeMaster() : (trailCores[0].mesh as Mesh).createInstance(`${uid}_tc${trailVersion}_${i}`);
        if (i === 0) (core as Mesh).material = coreMat;
        core.parent = bodyPivot;
        core.isVisible = false;
        core.isPickable = false;
        if (core instanceof InstancedMesh) {
          instances.push(core);
          trailOwnInstances.push(core);
        } else {
          meshes.push(core);
          trailOwnMeshes.push(core);
        }
        trailCores.push({ mesh: core });
      }
    }
  };
  rebuildTrailOrbs(currentConfig, trailMeta);

  // Burn-out smoke from the rear tyres while drifting
  const driftSmoke: { mesh: Mesh | InstancedMesh; phase: number; side: number }[] = [];
  if (!lowDetail) {
    const smokeMat = new StandardMaterial(`${uid}_dsmoke_m`, scene);
    smokeMat.diffuseColor = isHover ? Color3.FromHexString('#22D3EE') : new Color3(0.86, 0.88, 0.92);
    smokeMat.emissiveColor = isHover ? Color3.FromHexString('#06B6D4') : new Color3(0.55, 0.57, 0.62);
    smokeMat.alpha = 0.42;
    smokeMat.disableLighting = true;
    mats.push(smokeMat);
    const sm0 = MeshBuilder.CreateSphere(`${uid}_dsm`, { diameter: 0.34, segments: 6 }, scene);
    sm0.material = smokeMat;
    for (let i = 0; i < 6; i++) {
      const sm = i === 0 ? sm0 : sm0.createInstance(`${uid}_dsm${i}`);
      sm.parent = root;
      sm.isVisible = false;
      sm.isPickable = false;
      if (sm instanceof InstancedMesh) instances.push(sm);
      else meshes.push(sm);
      driftSmoke.push({ mesh: sm, phase: i / 6, side: i % 2 === 0 ? -1 : 1 });
    }
  }

  // Pre-demolition low-HP warning hood smoke & realistic wreck fire/smoke
  const lowHpSmokeOrbs: { mesh: Mesh | InstancedMesh; phase: number }[] = [];
  const wreckSmokeOrbs: { mesh: Mesh | InstancedMesh; phase: number; isFire: boolean }[] = [];
  if (!lowDetail) {
    const lowHpMat = new StandardMaterial(`${uid}_lhp_m`, scene);
    lowHpMat.diffuseColor = Color3.FromHexString('#475569');
    lowHpMat.emissiveColor = Color3.FromHexString('#1E293B');
    lowHpMat.alpha = 0.65;
    mats.push(lowHpMat);
    const lhp0 = MeshBuilder.CreateSphere(`${uid}_lhps`, { diameter: 0.34, segments: 6 }, scene);
    lhp0.material = lowHpMat;
    for (let i = 0; i < 4; i++) {
      const orb = i === 0 ? lhp0 : lhp0.createInstance(`${uid}_lhps_i${i}`);
      orb.parent = bodyPivot;
      orb.isVisible = false;
      orb.isPickable = false;
      if (orb instanceof InstancedMesh) instances.push(orb);
      else meshes.push(orb);
      lowHpSmokeOrbs.push({ mesh: orb, phase: i * 0.25 });
    }
  }
  {
    const wreckSmokeMat = new StandardMaterial(`${uid}_wsmoke_m`, scene);
    wreckSmokeMat.diffuseColor = Color3.FromHexString('#1E293B');
    wreckSmokeMat.emissiveColor = Color3.FromHexString('#0F172A');
    wreckSmokeMat.alpha = 0.8;
    mats.push(wreckSmokeMat);
    const ws0 = MeshBuilder.CreateSphere(`${uid}_wsmoke`, { diameter: 0.5, segments: 6 }, scene);
    ws0.material = wreckSmokeMat;
    const smokeCnt = lowDetail ? 3 : 6;
    for (let i = 0; i < smokeCnt; i++) {
      const smoke = i === 0 ? ws0 : ws0.createInstance(`${uid}_wsmoke_i${i}`);
      smoke.parent = bodyPivot;
      smoke.isVisible = false;
      smoke.isPickable = false;
      if (smoke instanceof InstancedMesh) instances.push(smoke);
      else meshes.push(smoke);
      wreckSmokeOrbs.push({ mesh: smoke, phase: i / smokeCnt, isFire: false });
    }

    const wreckFireMat = new StandardMaterial(`${uid}_wfire_m`, scene);
    wreckFireMat.diffuseColor = Color3.FromHexString('#F97316');
    wreckFireMat.emissiveColor = Color3.FromHexString('#FACC15');
    wreckFireMat.disableLighting = true;
    mats.push(wreckFireMat);
    const wf0 = MeshBuilder.CreateSphere(`${uid}_wfire`, { diameter: 0.28, segments: 6 }, scene);
    wf0.material = wreckFireMat;
    const fireCnt = lowDetail ? 2 : 4;
    for (let i = 0; i < fireCnt; i++) {
      const ember = i === 0 ? wf0 : wf0.createInstance(`${uid}_wfire_i${i}`);
      ember.parent = bodyPivot;
      ember.isVisible = false;
      ember.isPickable = false;
      if (ember instanceof InstancedMesh) instances.push(ember);
      else meshes.push(ember);
      wreckSmokeOrbs.push({ mesh: ember, phase: i / fireCnt, isFire: true });
    }
  }

  /* ---------------- Rig object ---------------- */
  const BRAKE_DIM = new Color3(0.56, 0.1, 0.1);
  const BRAKE_ON = new Color3(1.0, 0.16, 0.14);
  const tmpAxis = new Vector3();
  const upVec = new Vector3(0, 1, 0);
  const tmpRotMat = new Matrix();
  const tmpTransMat = new Matrix();
  const tmpLocalMat = new Matrix();
  const tmpAnchorScaled = new Vector3();
  const tmpAnchorRoot = new Vector3();
  const tmpCross = new Vector3();
  let brakeLevel = 0;
  let throttleLevel = 0;
  let squash = 0;

  const rig: BabylonCarRig = {
    root,
    bodyPivot,
    modelHolder,
    extrasHolder,
    wheelHolder,
    driverRig,
    steeringWheel: steerPivot,
    policeLights,
    wheelSpins,
    wheelSteers,
    shieldBubble,
    repairGroup,
    boostFlames,
    trailOrbs,
    paintEffectOrbs,
    meshes,
    mats,
    textures,
    config,
    driverSkin,
    trailColor: trailMeta.color,
    wheelPhase: 0,
    prevSpeed: 0,
    suspDip: 0,
    demolitionElapsed: 0,
    disposed: false,
    setLodLevel: (level) => {
      if (level === lodLevel) return;
      lodLevel = level;
      const showDetail = level === 0;
      for (const dm of detailMeshes) dm.setEnabled(showDetail);
      rig.driverRig?.root.setEnabled(level < 2);
      for (const a of armMeshes) a.mesh.setEnabled(level < 2);
    },
    attachDriverRig: (nextDriver, skin) => {
      if (rig.disposed) return;
      if (rig.driverRig && ownsDriverRig && rig.driverRig !== nextDriver) {
        rig.driverRig.dispose();
      }
      ownsDriverRig = false;
      rig.driverRig = nextDriver;
      if (nextDriver && !nextDriver.disposed) {
        if (skin) rig.driverSkin = skin;
        nextDriver.root.parent = extrasHolder;
        nextDriver.root.position.set(0, m.seatY, m.seatZ + 0.02);
        nextDriver.root.scaling.setAll(m.driverScale);
        nextDriver.root.rotation.set(0, 0, 0);
        nextDriver.teamRing.isVisible = false;
        nextDriver.root.setEnabled(lodLevel < 2);
      }
    },
    updateConfigInPlace: (rawNext) => {
      if (rig.disposed) return false;
      const next = normalizeCarConfig(rawNext);
      if (next.modelId !== currentConfig.modelId) return false;
      const prev = currentConfig;
      currentConfig = next;
      rig.config = next;

      const bodyChanged = next.bodyColor !== prev.bodyColor;
      const finishChanged = next.paintFinish !== prev.paintFinish;
      if (bodyChanged || finishChanged) {
        applyPaintMatProperties(paintMat, scene, next.bodyColor, next.paintFinish, lowDetail, simplifyPbr);
        const nextUpper = next.bodyColor.toUpperCase();
        const nextSec = nextUpper === '#1E293B' ? '#64748B' : nextUpper === '#F8FAFC' ? '#0F172A' : '#F8FAFC';
        secMat.albedoColor = Color3.FromHexString(nextSec);
        const nextAccent = next.paintFinish === 'neon_carbon' ? next.bodyColor : '#22D3EE';
        accentGlowMat.diffuseColor = Color3.FromHexString(nextAccent);
        accentGlowMat.emissiveColor = Color3.FromHexString(nextAccent);
        rebuildPaintFx(next);
      }

      if (next.rimColor !== prev.rimColor) {
        applyPaintMatProperties(rimMat, scene, next.rimColor, 'metallic', lowDetail, simplifyPbr);
        futureGlowMat.diffuseColor = Color3.FromHexString(next.rimColor);
        futureGlowMat.emissiveColor = Color3.FromHexString(next.rimColor);
      }

      if (next.spoilerId !== prev.spoilerId) {
        rebuildSpoiler(next);
      }

      if (next.decalId !== prev.decalId) {
        rebuildDecals(next);
      } else if (bodyChanged && next.decalId !== 'none') {
        for (const entry of decalOwnMats) {
          const tex = decalTexture(scene, next.decalId, next.bodyColor, entry.variant, lowDetail);
          if (tex) entry.mat.diffuseTexture = tex;
        }
      }

      if (next.wheelId !== prev.wheelId && !isHover) {
        rebuildWheels(next);
      }

      if (next.trailId !== prev.trailId) {
        const nextTrailMeta = CAR_TRAILS.find((t) => t.id === next.trailId) || CAR_TRAILS[1];
        flameMat.diffuseColor = Color3.FromHexString(nextTrailMeta.color);
        flameMat.emissiveColor = Color3.FromHexString(nextTrailMeta.color);
        rig.trailColor = nextTrailMeta.color;
        rebuildTrailOrbs(next, nextTrailMeta);
      }

      return true;
    },
    updateState: ({
      speed,
      steer,
      drifting,
      turboTimer,
      shieldTimer,
      hitTimer,
      repairTimer,
      destroyedTimer,
      invulnTimer,
      time,
      dt,
      pitch,
      roll,
      suspOffset,
      slipRatio,
      hpRatio,
      braking,
      throttle,
    }) => {
      if (rig.disposed) return;

      const safeDt = Math.max(0.001, Math.min(0.05, dt));

      if (isHover) {
        rig.wheelPhase += (6 + Math.abs(speed) * 0.45) * safeDt;
        for (const ws of rig.wheelSpins) {
          ws.node.rotation.y = rig.wheelPhase;
        }
        for (const st of rig.wheelSteers) {
          st.rotation.y = steer * 0.45;
        }
      } else {
        rig.wheelPhase += (speed / Math.max(0.24, m.wheelRadius)) * safeDt;
        for (const ws of rig.wheelSpins) {
          ws.node.rotation.x = rig.wheelPhase;
        }
        for (const st of rig.wheelSteers) {
          st.rotation.y = steer * 0.85;
        }
      }

      if (rig.steeringWheel) {
        rig.steeringWheel.rotation.z = -steer * 1.65;
      }

      if (rig.driverRig && !rig.driverRig.disposed && lodLevel < 2) {
        updateBabylonAnimalPose(rig.driverRig, 'drive', time, safeDt, 0);
        rig.driverRig.root.rotation.z = -steer * 0.22;
      }

      for (const sp of rig.paintEffectOrbs) {
        sp.mesh.rotation.y += safeDt * 2.8;
        sp.mesh.position.y = sp.basePos.y + Math.sin(time * 3.4 + sp.phase) * 0.08;
        const scl = 0.75 + 0.35 * Math.sin(time * 4.5 + sp.phase);
        sp.mesh.scaling.setAll(scl);
      }

      if (rig.policeLights) {
        const alt = Math.floor(time * 9) % 2 === 0;
        rig.policeLights.red.scaling.setAll(alt ? 1.16 : 0.84);
        rig.policeLights.blue.scaling.setAll(alt ? 0.84 : 1.16);
        const rm = rig.policeLights.red.material as StandardMaterial;
        const bm = rig.policeLights.blue.material as StandardMaterial;
        rm.emissiveColor.set(alt ? 1 : 0.35, alt ? 0.23 : 0.08, alt ? 0.23 : 0.08);
        bm.emissiveColor.set(alt ? 0.1 : 0.3, alt ? 0.3 : 0.65, alt ? 0.55 : 1);
      }

      if (shieldTimer > 0) {
        rig.shieldBubble.isVisible = true;
        const pulse = 1 + Math.sin(time * 8) * 0.04;
        rig.shieldBubble.scaling.setAll(pulse);
        rig.shieldBubble.rotation.y += safeDt * 1.4;
      } else {
        rig.shieldBubble.isVisible = false;
      }

      if (repairTimer > 0) {
        rig.repairGroup.setEnabled(true);
        rig.repairGroup.rotation.y += safeDt * 5.2;
      } else {
        rig.repairGroup.setEnabled(false);
      }

      const speedAccel = Math.max(-25, Math.min(25, (speed - rig.prevSpeed) / safeDt));
      rig.prevSpeed = speed;

      /* Brake lights: explicit input, or inferred from strong deceleration */
      const isBraking = braking ?? (speed > 1.5 && speedAccel < -5);
      brakeLevel += ((isBraking ? 1 : 0) - brakeLevel) * Math.min(1, safeDt * 20);
      taillightMat.emissiveColor.set(
        BRAKE_DIM.r + (BRAKE_ON.r - BRAKE_DIM.r) * brakeLevel,
        BRAKE_DIM.g + (BRAKE_ON.g - BRAKE_DIM.g) * brakeLevel,
        BRAKE_DIM.b + (BRAKE_ON.b - BRAKE_DIM.b) * brakeLevel,
      );

      /* Exhaust: small flares while accelerating, big flames on turbo */
      const showTurbo = turboTimer > 0 && destroyedTimer <= 0;
      const wantThrottle = throttle ?? (speedAccel > 3.5 && speed > 1 ? 1 : 0);
      throttleLevel += (wantThrottle - throttleLevel) * Math.min(1, safeDt * 14);
      const showFlare = !showTurbo && throttleLevel > 0.35 && destroyedTimer <= 0 && lodLevel < 2;
      for (const fl of rig.boostFlames) {
        fl.isVisible = showTurbo || showFlare;
        if (showTurbo) {
          const sy = 0.85 + Math.sin(time * 36) * 0.3;
          fl.scaling.set(1, sy, 1);
          fl.position.z = m.exhaustZ - 0.04 - 0.425 * sy;
        } else if (showFlare) {
          const sy = 0.2 + (0.5 + 0.5 * Math.sin(time * 55 + fl.position.x * 9)) * 0.16 * throttleLevel;
          fl.scaling.set(0.5, sy, 0.5);
          fl.position.z = m.exhaustZ - 0.04 - 0.425 * sy;
        }
      }

      const showTrail =
        (Math.abs(speed) > 7 || (slipRatio ?? 0) > 0.35 || drifting) && destroyedTimer <= 0 && lodLevel < 2;
      const n = rig.trailOrbs.length;
      const len = showTurbo ? 2.7 : 1.6;
      const ez = m.exhaustZ;
      const ey = m.exhaustY;
      const sp = m.exhaustSpreadX;
      for (let i = 0; i < n; i++) {
        const orb = rig.trailOrbs[i];
        const mesh = orb.mesh;
        mesh.isVisible = showTrail;
        const core = trailCores[i]?.mesh;
        if (core) core.isVisible = showTrail;
        if (!showTrail) continue;
        const side = i % 2 === 0 ? -1 : 1;
        const rate = trailKind === 'shard' ? 2.6 : trailKind === 'crystal' ? 1.6 : trailKind === 'puff' ? 1.8 : 3;
        const raw = time * rate + orb.phase;
        const c = raw - Math.floor(raw);
        const seed = Math.floor(raw) * 7.31 + i * 3.17;
        const rnd = (k: number) => {
          const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
          return v - Math.floor(v);
        };
        switch (trailKind) {
          case 'puff': {
            mesh.position.set(side * sp + (rnd(1) - 0.5) * 0.25, ey + 0.05 + c * 0.45, ez - c * len * 0.9);
            const s = (0.35 + c * 1.5) * (c > 0.7 ? 1 - (c - 0.7) / 0.3 : 1);
            mesh.scaling.setAll(Math.max(0.05, s));
            break;
          }
          case 'bubble': {
            mesh.position.set(side * sp + Math.sin(time * 6 + i) * 0.1, ey + c * 0.9, ez - c * len * 0.5);
            mesh.scaling.setAll(
              Math.max(0.05, (0.5 + rnd(2) * 0.8) * (c > 0.85 ? 1 + (c - 0.85) * 5 : 1) * (1 - Math.max(0, c - 0.9) * 8)),
            );
            break;
          }
          case 'crystal': {
            mesh.position.set(side * sp + (rnd(3) - 0.5) * 0.5 * c, ey + 0.05 + (rnd(4) - 0.2) * 0.5 * c, ez - c * len);
            mesh.rotation.set(time * 4 + i, time * 3 + i * 2, 0);
            mesh.scaling.setAll(Math.max(0.05, (1 - c) * (showTurbo ? 1.5 : 1.1)));
            break;
          }
          case 'shard': {
            const t = c * 0.9;
            const vx = (rnd(5) - 0.5) * 3.2;
            const vy = 1.2 + rnd(6) * 2.2;
            const vz = 2.2 + rnd(7) * 2.8;
            const px = side * sp + vx * t;
            const py = Math.max(0.03, ey + vy * t - 4.6 * t * t);
            const pz = ez - vz * t;
            mesh.position.set(px, py, pz);
            const dx = vx;
            const dy = vy - 9.2 * t;
            const dz = -vz;
            const dl = Math.hypot(dx, dy, dz) || 1;
            mesh.rotation.y = Math.atan2(dx, dz);
            mesh.rotation.x = -Math.asin(dy / dl);
            mesh.scaling.set(1, 1, Math.max(0.2, 1 - c * 0.6));
            break;
          }
          case 'zap': {
            // jagged electric arcs flicker around the exhaust
            const f = Math.floor(time * 18 + i * 1.7);
            const fr = (k: number) => {
              const v = Math.sin((f + k * 9.1) * 12.9898 + i * 4.1) * 43758.5453;
              return v - Math.floor(v);
            };
            mesh.position.set(side * sp + (fr(1) - 0.5) * 0.35, ey + (fr(2) - 0.4) * 0.35, ez - 0.15 - fr(3) * len * 0.8);
            mesh.rotation.set((fr(4) - 0.5) * 1.6, (fr(5) - 0.5) * 1.4, (fr(6) - 0.5) * 2);
            mesh.scaling.set(1, 1, 0.6 + fr(7) * 2.2);
            break;
          }
          case 'flame': {
            const flick = 0.8 + 0.35 * Math.sin(time * 38 + i * 2.3) + 0.15 * Math.sin(time * 71 + i);
            const lenF = (showTurbo ? 2.2 : 1.35) * flick * (0.7 + 0.15 * (i >> 1));
            const half = 0.4 * lenF;
            mesh.rotation.x = -Math.PI / 2;
            mesh.rotation.y = (i >> 1) * (side * 0.07);
            mesh.scaling.set(1.5 - 0.25 * (i >> 1), lenF, 1.5 - 0.25 * (i >> 1));
            mesh.position.set(side * sp, ey, ez - 0.06 - half);
            if (core) {
              const m2 = core as Mesh;
              m2.rotation.x = -Math.PI / 2;
              m2.scaling.set(0.85, lenF * 0.62, 0.85);
              m2.position.set(side * sp, ey, ez - 0.06 - half * 0.62);
            }
            break;
          }
          default: {
            // ribbon: rainbow streak segments or colored energy pulse
            const cyc = c;
            mesh.position.set(side * sp * (0.7 + cyc * 0.5), ey + cyc * 0.12, ez - 0.2 - cyc * len);
            mesh.scaling.set(1, 1, Math.max(0.3, (1 - cyc) * 1.9));
            const mt = trailMats[i];
            if (mt) {
              if (currentConfig.trailId === 'rainbow') {
                const hue = ((time * 1.4 + i * 0.17 + cyc * 0.5) % 1) * Math.PI * 2;
                mt.diffuseColor.set(
                  0.5 + 0.5 * Math.sin(hue),
                  0.5 + 0.5 * Math.sin(hue + 2.1),
                  0.5 + 0.5 * Math.sin(hue + 4.2),
                );
              } else {
                const boost = 0.72 + 0.28 * Math.sin(time * 9 + i * 0.9);
                mt.diffuseColor.set(
                  Math.min(1, ribbonBaseColor.r * boost + (1 - cyc) * 0.25),
                  Math.min(1, ribbonBaseColor.g * boost + (1 - cyc) * 0.25),
                  Math.min(1, ribbonBaseColor.b * boost + (1 - cyc) * 0.25),
                );
              }
              mt.emissiveColor.copyFrom(mt.diffuseColor);
            }
          }
        }
      }

      /* Low-HP hood warning smoke */
      const isLowHp = destroyedTimer <= 0 && hpRatio !== undefined && hpRatio > 0 && hpRatio <= 0.4 && lodLevel === 0;
      for (let i = 0; i < lowHpSmokeOrbs.length; i++) {
        const sOrb = lowHpSmokeOrbs[i];
        sOrb.mesh.isVisible = isLowHp;
        if (!isLowHp) continue;
        const lc = (time * 1.45 + sOrb.phase) % 1;
        sOrb.mesh.position.set(
          Math.sin(time * 4 + i * 2) * (0.1 + lc * 0.25),
          m.hoodY + 0.15 + lc * 1.45,
          m.hoodZ - lc * 0.48,
        );
        sOrb.mesh.scaling.setAll(0.45 + Math.sin(lc * Math.PI) * 1.05);
      }

      /* Tyre smoke while sliding or braking */
      const sliding =
        (drifting || (slipRatio ?? 0) > 0.45 || (Boolean(braking) && Math.abs(speed) > 4.5)) &&
        Math.abs(speed) > 5 &&
        destroyedTimer <= 0 &&
        lodLevel === 0;
      for (const d of driftSmoke) {
        d.mesh.isVisible = sliding;
        if (!sliding) continue;
        const raw = time * 2.2 + d.phase;
        const c = raw - Math.floor(raw);
        d.mesh.position.set(
          d.side * (m.trackHalfX + 0.05) * 1.06,
          0.12 + c * 0.55,
          m.wheelBaseRearZ * 1.06 - c * 1.1,
        );
        d.mesh.scaling.setAll(Math.max(0.05, (0.4 + c * 1.8) * (c > 0.65 ? 1 - (c - 0.65) / 0.35 : 1)));
      }

      const hoverFloat = isHover && destroyedTimer <= 0 ? 0.16 + Math.sin(time * 3.8) * 0.035 : 0;

      if (destroyedTimer > 0) {
        rig.demolitionElapsed += safeDt;
        const t = rig.demolitionElapsed;
        const decay = Math.exp(-t * 4.8);

        const impactBounce = Math.abs(Math.sin(t * 16)) * 0.11 * decay;
        const collapsedPitch = -0.095 + Math.sin(t * 20) * 0.08 * decay;
        const collapsedRoll = 0.085 + Math.cos(t * 17) * 0.09 * decay;
        const collapsedY = -0.13 + impactBounce;

        rig.bodyPivot.rotation.x += (collapsedPitch - rig.bodyPivot.rotation.x) * Math.min(1, safeDt * 14);
        rig.bodyPivot.rotation.z += (collapsedRoll - rig.bodyPivot.rotation.z) * Math.min(1, safeDt * 14);
        rig.bodyPivot.position.y += (collapsedY - rig.bodyPivot.position.y) * Math.min(1, safeDt * 16);
        rig.wheelHolder.position.y += (0 - rig.wheelHolder.position.y) * Math.min(1, safeDt * 16);

        if (rig.wheelSteers[0]) rig.wheelSteers[0].rotation.y = 0.34;
        if (rig.wheelSteers[1]) rig.wheelSteers[1].rotation.y = -0.22;

        if (rig.driverRig && !rig.driverRig.disposed) {
          rig.driverRig.root.rotation.x = 0.24;
          rig.driverRig.root.rotation.z = 0.14;
        }

        for (let i = 0; i < wreckSmokeOrbs.length; i++) {
          const w = wreckSmokeOrbs[i];
          w.mesh.isVisible = true;
          if (w.isFire) {
            const fc = (t * 2.6 + w.phase) % 1;
            w.mesh.position.set(
              Math.sin(t * 14 + i * 2) * 0.22,
              m.hoodY + 0.14 + fc * 0.55,
              m.hoodZ + Math.cos(t * 11 + i) * 0.18,
            );
            w.mesh.scaling.setAll(Math.max(0.2, (1 - fc * 0.7) * (0.9 + Math.sin(t * 28 + i) * 0.25)));
          } else {
            const sc = (t * 1.15 + w.phase) % 1;
            w.mesh.position.set(
              Math.sin(t * 3.5 + i * 1.4) * (0.18 + sc * 0.42),
              m.hoodY + 0.25 + sc * 2.1,
              m.hoodZ - sc * 0.65,
            );
            w.mesh.scaling.setAll(0.45 + Math.sin(sc * Math.PI) * 1.45);
          }
        }
      } else {
        rig.demolitionElapsed = 0;
        for (const w of wreckSmokeOrbs) {
          w.mesh.isVisible = false;
        }
        if (rig.driverRig && !rig.driverRig.disposed) {
          rig.driverRig.root.rotation.x = 0;
        }

        const hasTelemetry = pitch !== undefined || roll !== undefined;
        const hitRollWobble = hitTimer > 0 ? Math.sin(time * 36) * 0.045 : 0;
        const hitPitchWobble = hitTimer > 0 ? Math.cos(time * 34) * 0.03 : 0;
        const targetRoll = hasTelemetry
          ? (roll ?? 0) + hitRollWobble
          : steer * (drifting ? 0.11 : 0.06) + hitRollWobble;
        const accelPitch = -speedAccel * 0.0022;
        const basePitch = hasTelemetry
          ? (pitch ?? 0)
          : showTurbo
            ? -0.04
            : Math.max(-0.04, Math.min(0.04, accelPitch));
        const targetPitch = basePitch + hitPitchWobble;

        rig.bodyPivot.rotation.z += (targetRoll - rig.bodyPivot.rotation.z) * Math.min(1, safeDt * 14);
        rig.bodyPivot.rotation.x += (targetPitch - rig.bodyPivot.rotation.x) * Math.min(1, safeDt * 14);

        const targetSuspY =
          (suspOffset !== undefined ? Math.max(-0.08, Math.min(0.12, suspOffset)) : rig.suspDip) + hoverFloat;
        rig.suspDip *= Math.pow(0.02, safeDt);
        rig.bodyPivot.position.y += (targetSuspY - rig.bodyPivot.position.y) * Math.min(1, safeDt * 16);
        rig.wheelHolder.position.y += (hoverFloat - rig.wheelHolder.position.y) * Math.min(1, safeDt * 16);
      }

      /* Subtle collision impact shudder */
      const targetSquash = hitTimer > 0 ? 1 : 0;
      squash += (targetSquash - squash) * Math.min(1, safeDt * 18);
      const wob = squash * (0.5 + 0.5 * Math.sin(time * 42));
      rig.bodyPivot.scaling.set(1 + wob * 0.008, 1 - wob * 0.015, 1 + wob * 0.006);

      /* Visible suspension arms follow the chassis motion (zero per-frame allocations) */
      if (armMeshes.length > 0 && lodLevel < 2) {
        Matrix.RotationYawPitchRollToRef(
          rig.bodyPivot.rotation.y,
          rig.bodyPivot.rotation.x,
          rig.bodyPivot.rotation.z,
          tmpRotMat,
        );
        Matrix.TranslationToRef(
          rig.bodyPivot.position.x,
          rig.bodyPivot.position.y,
          rig.bodyPivot.position.z,
          tmpTransMat,
        );
        tmpRotMat.multiplyToRef(tmpTransMat, tmpLocalMat);
        for (const a of armMeshes) {
          tmpAnchorScaled.set(a.anchor.x * 1.06, a.anchor.y * 1.06, a.anchor.z * 1.06);
          Vector3.TransformCoordinatesToRef(tmpAnchorScaled, tmpLocalMat, tmpAnchorRoot);
          tmpAxis.copyFrom(tmpAnchorRoot).subtractInPlace(a.hub);
          const len = Math.max(0.01, tmpAxis.length());
          tmpAxis.scaleInPlace(1 / len);
          a.mesh.position.copyFrom(a.hub).addInPlace(tmpAnchorRoot).scaleInPlace(0.5);
          a.mesh.scaling.set(1, len, 1);
          Vector3.CrossToRef(upVec, tmpAxis, tmpCross);
          const crossLen = tmpCross.length();
          if (crossLen > 1e-5) {
            tmpCross.scaleInPlace(1 / crossLen);
            const ang = Math.acos(Math.max(-1, Math.min(1, Vector3.Dot(upVec, tmpAxis))));
            if (!a.mesh.rotationQuaternion) a.mesh.rotationQuaternion = new Quaternion();
            Quaternion.RotationAxisToRef(tmpCross, ang, a.mesh.rotationQuaternion);
          }
        }
      }

      const blinkHide = invulnTimer > 0 && Math.floor(time * 14) % 2 === 0;
      rig.modelHolder.setEnabled(!blinkHide);
      rig.wheelHolder.setEnabled(!blinkHide);
    },
    dispose: () => {
      rig.disposed = true;
      if (rig.driverRig && ownsDriverRig) rig.driverRig.dispose();
      for (const inst of instances) if (!inst.isDisposed()) inst.dispose();
      root.dispose(false, false);
      for (const msh of meshes) {
        if (!msh.isDisposed()) msh.dispose();
      }
      for (const mt of mats) mt.dispose();
      for (const t of textures) t.dispose();
    },
  };

  return rig;
}
