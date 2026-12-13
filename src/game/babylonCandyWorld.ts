import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import {
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_SAMPLES,
  CircuitMudZone,
  TrackSample,
  projectToCircuit,
} from '../shared/candyMap.ts';
import { createFrameBudget, makeMudTrapTexture, makeOilSlickTexture } from './babylonCircuitWorld.ts';
import { buildCandySceneryAsync } from './candyScenery.ts';
import type {
  CarChaosMatchState,
  CarPowerupKind,
  CircuitTimeOfDay,
  CircuitWeather,
  GraphicsQuality,
} from '../shared/types.ts';

function makeRainStreakTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('wx_rain_streak_tex', { width: 64, height: 256 }, scene, false);
  tex.hasAlpha = true;
  tex.wrapU = 0;
  tex.wrapV = 0;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 64, 256);

  // Soft outer mist glow tapered vertically
  const outerGrad = ctx.createLinearGradient(0, 0, 0, 256);
  outerGrad.addColorStop(0.0, 'rgba(200, 230, 255, 0)');
  outerGrad.addColorStop(0.18, 'rgba(210, 236, 255, 0.25)');
  outerGrad.addColorStop(0.68, 'rgba(232, 245, 255, 0.62)');
  outerGrad.addColorStop(0.92, 'rgba(255, 255, 255, 0.85)');
  outerGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(32, 4);
  ctx.quadraticCurveTo(42, 130, 38, 244);
  ctx.lineTo(26, 244);
  ctx.quadraticCurveTo(22, 130, 32, 4);
  ctx.closePath();
  ctx.fillStyle = outerGrad;
  ctx.fill();

  // Sharp bright specular core streak
  const coreGrad = ctx.createLinearGradient(0, 0, 0, 256);
  coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
  coreGrad.addColorStop(0.25, 'rgba(225, 245, 255, 0.45)');
  coreGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0.96)');
  coreGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = coreGrad;
  ctx.fillRect(29, 18, 6, 230);
  ctx.restore();

  tex.update();
  return tex;
}

function makeSplashRippleTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('wx_splash_ring_tex', { width: 128, height: 128 }, scene, false);
  tex.hasAlpha = true;
  tex.wrapU = 0;
  tex.wrapV = 0;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 128, 128);

  // Outer soft water ring
  const rad = ctx.createRadialGradient(64, 64, 24, 64, 64, 60);
  rad.addColorStop(0.0, 'rgba(224, 242, 254, 0)');
  rad.addColorStop(0.62, 'rgba(224, 242, 254, 0.18)');
  rad.addColorStop(0.80, 'rgba(240, 249, 255, 0.88)');
  rad.addColorStop(0.92, 'rgba(200, 232, 255, 0.32)');
  rad.addColorStop(1.0, 'rgba(200, 232, 255, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 128, 128);

  // Inner secondary ripple
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 26, 0, Math.PI * 2);
  ctx.stroke();

  tex.update();
  return tex;
}

function buildCrossedRainCard(name: string, width: number, height: number, scene: Scene): Mesh {
  const p1 = MeshBuilder.CreatePlane(
    `${name}_a`,
    { width, height, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  const p2 = MeshBuilder.CreatePlane(
    `${name}_b`,
    { width, height, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  p2.rotation.y = Math.PI * 0.5;
  p1.computeWorldMatrix(true);
  p2.computeWorldMatrix(true);
  const merged = Mesh.MergeMeshes([p1, p2], true, true, undefined, false, false);
  if (merged) {
    merged.name = name;
    return merged;
  }
  return p1;
}

interface PickupVisual {
  root: TransformNode;
  spinner: TransformNode;
  ring: Mesh;
  models: Partial<Record<CarPowerupKind, TransformNode>>;
}

interface ProjectileVisual {
  root: TransformNode;
  flame: Mesh;
  ring: Mesh;
}

interface BombVisual {
  root: TransformNode;
  bombGroup: TransformNode;
  beacon: Mesh;
  ring: Mesh;
  oilGroup: TransformNode;
  mudGroup: TransformNode;
  cachedHazardKey?: string;
  cachedSlopeQuat?: Quaternion;
}

interface LightningVisual {
  disc: Mesh;
  ring: Mesh;
  boltGroup: TransformNode;
}

interface ShockwaveVisual {
  torus: Mesh;
  disc: Mesh;
}

interface FinishConfettiOrb {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
}

interface FinishSmokePlume {
  mesh: Mesh;
  vy: number;
  driftX: number;
  driftZ: number;
  life: number;
  maxLife: number;
}

const POWERUP_KINDS: CarPowerupKind[] = [
  'homing_missile',
  'triple_missile',
  'leader_missile',
  'bomb',
  'oil_slick',
  'mud_trap',
  'lightning',
  'turbo',
  'shockwave',
  'wrench',
  'shield',
];

export class BabylonCandyWorldBuilder {
  private meshes: Mesh[] = [];
  private nodes: TransformNode[] = [];
  private mats: (StandardMaterial | PBRMaterial)[] = [];
  private textures: DynamicTexture[] = [];

  private boostPadMeshes: Mesh[] = [];
  private boostTexRef: DynamicTexture | null = null;
  private gantryLightMeshes: Mesh[] = [];
  private gantryRedMat: StandardMaterial | null = null;
  private gantryGreenMat: StandardMaterial | null = null;
  private turbineRotors: TransformNode[] = [];

  private itemBoxPool: Map<string, PickupVisual> = new Map();
  private projectilePool: Map<string, ProjectileVisual> = new Map();
  private freeHomingProjectiles: ProjectileVisual[] = [];
  private bombPool: Map<string, BombVisual> = new Map();
  private freeBombs: BombVisual[] = [];
  private lightningPool: Map<string, LightningVisual> = new Map();
  private freeLightnings: LightningVisual[] = [];
  private shockwavePool: Map<string, ShockwaveVisual> = new Map();
  private freeShockwaves: ShockwaveVisual[] = [];
  private lowQualityMode = false;

  private sceneRef: Scene | null = null;
  private pickupRingMats: Partial<Record<CarPowerupKind, StandardMaterial>> = {};
  private pickupBodyMats: Record<string, StandardMaterial> = {};
  private homingMat: StandardMaterial | null = null;
  private rocketFinMat: StandardMaterial | null = null;
  private rocketFlameMat: StandardMaterial | null = null;
  private bombBodyMat: StandardMaterial | null = null;
  private bombFuseMat: StandardMaterial | null = null;
  private bombBeaconMat: StandardMaterial | null = null;
  private oilPoolMat: StandardMaterial | null = null;
  private mudPoolMat: StandardMaterial | null = null;
  private oilBlobMat: StandardMaterial | null = null;
  private mudClodMat: StandardMaterial | null = null;
  private warnMat: StandardMaterial | null = null;
  private warnRingMat: StandardMaterial | null = null;
  private boltMat: StandardMaterial | null = null;
  private shockMat: StandardMaterial | null = null;
  private shockDiscMat: StandardMaterial | null = null;
  private finishFlashMat: StandardMaterial | null = null;
  private finishFlashBeams: Mesh[] = [];
  private finishFlashTimer = 0;
  private finishConfetti: FinishConfettiOrb[] = [];
  private finishSmokes: FinishSmokePlume[] = [];
  private freeFinishConfetti: Mesh[] = [];
  private freeFinishSmokes: Mesh[] = [];
  private confettiMats: StandardMaterial[] = [];
  private smokePlumeMats: StandardMaterial[] = [];
  private tmpProjIds = new Set<string>();
  private tmpBombIds = new Set<string>();
  private tmpLightIds = new Set<string>();
  private tmpSwIds = new Set<string>();
  private lastDynamicElapsed = 0;

  // Dynamic weather & time-of-day atmosphere + GPU ThinInstance FX
  private activeWeather: CircuitWeather = 'sunny';
  private activeTimeOfDay: CircuitTimeOfDay = 'day';
  private baseClearColor = new Color4(0.45, 0.76, 0.98, 1);
  private baseKeyIntensity = 2.45;
  private baseHemiIntensity = 1.38;
  private stormFlashStrength = 0;
  private nextStormFlashAt = 6.5;
  private rainMaster: Mesh | null = null;
  private rainMat: StandardMaterial | null = null;
  private rainMatrices: Float32Array | null = null;
  private rainParticleCount = 0;
  private rainSeeds: Float32Array | null = null;
  private rainFarMaster: Mesh | null = null;
  private rainFarMat: StandardMaterial | null = null;
  private rainFarMatrices: Float32Array | null = null;
  private rainFarCount = 0;
  private rainFarSeeds: Float32Array | null = null;
  private splashMaster: Mesh | null = null;
  private splashMat: StandardMaterial | null = null;
  private splashMatrices: Float32Array | null = null;
  private splashCount = 0;
  private splashData: Float32Array | null = null; // [sx, sy, sz, lastCycle, offX, offZ, spd]
  private lastSplashHint = 0;
  private windMaster: Mesh | null = null;
  private windMat: StandardMaterial | null = null;
  private windMatrices: Float32Array | null = null;
  private windParticleCount = 0;
  private windSeeds: Float32Array | null = null;

  public async buildCircuitWorldAsync(
    scene: Scene,
    quality: GraphicsQuality,
    isSoftwareGl: boolean,
    _shadowGen?: ShadowGenerator | null,
    envOptions?: {
      weather?: CircuitWeather;
      timeOfDay?: CircuitTimeOfDay;
      budgetMs?: number;
      isCancelled?: () => boolean;
      onProgress?: (pct: number) => void;
    },
  ): Promise<void> {
    this.dispose(scene);
    this.sceneRef = scene;
    const weather: CircuitWeather = envOptions?.weather ?? 'sunny';
    const timeOfDay: CircuitTimeOfDay = envOptions?.timeOfDay ?? 'day';
    const isCancelled = envOptions?.isCancelled;
    const onProgress = envOptions?.onProgress;
    const checkpoint = createFrameBudget(envOptions?.budgetMs ?? 7, () => Boolean(isCancelled?.() || scene.isDisposed));
    this.activeWeather = weather;
    this.activeTimeOfDay = timeOfDay;
    this.stormFlashStrength = 0;
    this.nextStormFlashAt = 4.5 + Math.random() * 4.0;

    const prevBlockDirty = scene.blockMaterialDirtyMechanism;
    scene.blockMaterialDirtyMechanism = true;
    try {
    const isLow = quality === 'low' || isSoftwareGl;
    this.lowQualityMode = isLow;
    const propLodDist = quality === 'low' ? 175 : quality === 'medium' ? 280 : 390;
    const structLodDist = quality === 'low' ? 260 : quality === 'medium' ? 420 : 580;
    const staticFreezeMats: (StandardMaterial | PBRMaterial)[] = [];

    const makeSurfaceMat = (
      name: string,
      opts: {
        hex?: string;
        tex?: DynamicTexture;
        metallic?: number;
        roughness?: number;
        alpha?: number;
        backFaceCulling?: boolean;
      },
    ): StandardMaterial | PBRMaterial => {
      if (isLow) {
        const mat = new StandardMaterial(name, scene);
        if (opts.tex) mat.diffuseTexture = opts.tex;
        if (opts.hex) mat.diffuseColor = Color3.FromHexString(opts.hex);
        mat.specularColor = new Color3(0.08, 0.08, 0.08);
        if (opts.alpha !== undefined) mat.alpha = opts.alpha;
        if (opts.backFaceCulling === false) mat.backFaceCulling = false;
        this.mats.push(mat);
        staticFreezeMats.push(mat);
        return mat;
      }
      const mat = new PBRMaterial(name, scene);
      if (opts.tex) mat.albedoTexture = opts.tex;
      if (opts.hex) mat.albedoColor = Color3.FromHexString(opts.hex);
      mat.metallic = opts.metallic ?? 0.05;
      mat.roughness = opts.roughness ?? 0.82;
      if (opts.alpha !== undefined) mat.alpha = opts.alpha;
      if (opts.backFaceCulling === false) mat.backFaceCulling = false;
      this.mats.push(mat);
      staticFreezeMats.push(mat);
      return mat;
    };

    // Sky, Fog & Scene Lighting tuned for Time-of-Day + Weather
    let skyR = 0.78, skyG = 0.87, skyB = 1.0;
    let fogHex = '#F6D8F2';
    let fogStart = 280;
    let fogEnd = 740;
    let useExpFog = false;
    let fogDensity = 0.004;
    let hemiInt = 0.92;
    let hemiDiffHex = '#FFF4FB';
    let hemiGroundHex = '#E9A8D0';
    let keyInt = 1.45;
    let keyDiffHex = '#FEF3C7';
    let rimInt = 0.42;

    if (timeOfDay === 'sunset') {
      skyR = 0.98; skyG = 0.60; skyB = 0.55;
      fogHex = '#FFB5A0';
      fogStart = 260; fogEnd = 720;
      hemiInt = 0.85; hemiDiffHex = '#FFD9C0'; hemiGroundHex = '#9A4F7A';
      keyInt = 1.4; keyDiffHex = '#FB923C';
      rimInt = 0.6;
    } else if (timeOfDay === 'night') {
      skyR = 0.10; skyG = 0.07; skyB = 0.26;
      fogHex = '#1B1440';
      fogStart = 200; fogEnd = 700;
      hemiInt = 0.78; hemiDiffHex = '#B7B0FF'; hemiGroundHex = '#3A2466';
      keyInt = 1.05; keyDiffHex = '#BAE6FD';
      rimInt = 0.85;
    }

    if (weather === 'rain') {
      skyR *= 0.66; skyG *= 0.72; skyB *= 0.80;
      fogHex = timeOfDay === 'night' ? '#0F172A' : '#94A3B8';
      fogStart = 220; fogEnd = 700;
      hemiInt *= 0.86;
      keyInt *= 0.72;
    } else if (weather === 'storm') {
      skyR = timeOfDay === 'night' ? 0.03 : 0.14;
      skyG = timeOfDay === 'night' ? 0.05 : 0.18;
      skyB = timeOfDay === 'night' ? 0.12 : 0.27;
      fogHex = '#1E293B';
      useExpFog = true;
      fogDensity = 0.0028;
      hemiInt = Math.max(0.54, hemiInt * 0.68);
      keyInt = Math.max(0.85, keyInt * 0.52);
    } else if (weather === 'windy') {
      fogHex = timeOfDay === 'sunset' ? '#FDE68A' : timeOfDay === 'night' ? '#1E293B' : '#CBD5E1';
      fogStart = 300; fogEnd = 740;
    } else if (weather === 'foggy') {
      skyR = timeOfDay === 'night' ? 0.12 : 0.68;
      skyG = timeOfDay === 'night' ? 0.16 : 0.74;
      skyB = timeOfDay === 'night' ? 0.24 : 0.80;
      fogHex = timeOfDay === 'night' ? '#1E293B' : timeOfDay === 'sunset' ? '#FDE68A' : '#CBD5E1';
      useExpFog = true;
      fogDensity = 0.0052;
      keyInt *= 0.76;
    }

    this.baseClearColor.set(skyR, skyG, skyB, 1);
    this.baseKeyIntensity = keyInt;
    this.baseHemiIntensity = hemiInt;
    scene.clearColor = this.baseClearColor.clone();

    if (isSoftwareGl) {
      scene.fogMode = Scene.FOGMODE_NONE;
    } else if (useExpFog) {
      scene.fogMode = Scene.FOGMODE_EXP2;
      scene.fogColor = Color3.FromHexString(fogHex);
      scene.fogDensity = fogDensity;
    } else {
      scene.fogMode = Scene.FOGMODE_LINEAR;
      scene.fogColor = Color3.FromHexString(fogHex);
      scene.fogStart = fogStart;
      scene.fogEnd = fogEnd;
    }

    const hemiLight = scene.getLightByName('sky_hemi') as HemisphericLight | null;
    if (hemiLight) {
      hemiLight.intensity = hemiInt;
      hemiLight.diffuse = Color3.FromHexString(hemiDiffHex);
      hemiLight.groundColor = Color3.FromHexString(hemiGroundHex);
    }
    const keyLight = scene.getLightByName('sun_key') as DirectionalLight | null;
    if (keyLight) {
      keyLight.intensity = keyInt;
      keyLight.diffuse = Color3.FromHexString(keyDiffHex);
    }
    const rimLight = scene.getLightByName('sky_rim') as DirectionalLight | null;
    if (rimLight) {
      rimLight.intensity = rimInt;
    }

    const isWet = weather === 'rain' || weather === 'storm';
    const isDimLights = timeOfDay === 'night' || timeOfDay === 'sunset' || weather === 'storm' || weather === 'foggy';

    // Candy World static scenery (road, curbs, barriers, tunnels, donut gates, props, hills, sky decor)
    const candy = await buildCandySceneryAsync({
      scene,
      quality,
      isLow,
      isWet,
      weather,
      propLodDist,
      structLodDist,
      meshes: this.meshes,
      nodes: this.nodes,
      mats: this.mats,
      textures: this.textures,
      makeSurfaceMat,
      checkpoint,
      onProgress,
    });
    if (!candy || isCancelled?.() || scene.isDisposed) {
      this.dispose(scene);
      return;
    }
    this.boostTexRef = candy.boostTex;
    this.boostPadMeshes = candy.boostPadMeshes;
    this.gantryLightMeshes = candy.gantryLightMeshes;
    this.gantryRedMat = candy.gantryRedMat;
    this.gantryGreenMat = candy.gantryGreenMat;
    this.finishFlashMat = candy.finishFlashMat;
    this.finishFlashBeams = candy.finishFlashBeams;
    this.turbineRotors = candy.turbineRotors;

    // Thin-Instance GPU Weather Effects (multi-layer crossed rain streaks + far curtains + road splashes)
    if (weather === 'rain' || weather === 'storm') {
      const rainTex = makeRainStreakTexture(scene);
      this.textures.push(rainTex);

      // Layer 1: Close & Mid sharp crossed-card streaks
      const count = weather === 'storm' ? (isLow ? 150 : 340) : isLow ? 95 : 220;
      this.rainParticleCount = count;
      this.rainMatrices = new Float32Array(count * 16);
      this.rainSeeds = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        this.rainSeeds[i * 4 + 0] = (((i * 73) % 1000) / 1000 - 0.5) * 64;
        this.rainSeeds[i * 4 + 1] = ((i * 197) % 1000) / 1000 * 34;
        this.rainSeeds[i * 4 + 2] = (((i * 359) % 1000) / 1000 - 0.5) * 64;
        this.rainSeeds[i * 4 + 3] = 0.8 + ((i * 37) % 100) / 185;
      }
      const rm = buildCrossedRainCard('wx_rain_master', 0.14, 2.35, scene);
      const rmat = new StandardMaterial('wx_rain_mat', scene);
      rmat.diffuseTexture = rainTex;
      rmat.opacityTexture = rainTex;
      rmat.emissiveTexture = rainTex;
      rmat.useAlphaFromDiffuseTexture = true;
      rmat.diffuseColor = Color3.FromHexString('#E0F2FE');
      rmat.emissiveColor = Color3.FromHexString(weather === 'storm' ? '#BAE6FD' : '#E0F2FE');
      rmat.alpha = weather === 'storm' ? 0.72 : 0.56;
      rmat.disableLighting = true;
      rmat.backFaceCulling = false;
      rmat.disableDepthWrite = true;
      rm.material = rmat;
      rm.isPickable = false;
      rm.alwaysSelectAsActiveMesh = true;
      rm.thinInstanceSetBuffer('matrix', this.rainMatrices, 16, false);
      this.rainMaster = rm;
      this.rainMat = rmat;
      this.meshes.push(rm);
      this.mats.push(rmat);

      // Layer 2: Distant volumetric rain curtains for atmospheric depth
      if (!isLow) {
        const farCount = weather === 'storm' ? 140 : 84;
        this.rainFarCount = farCount;
        this.rainFarMatrices = new Float32Array(farCount * 16);
        this.rainFarSeeds = new Float32Array(farCount * 4);
        for (let i = 0; i < farCount; i++) {
          const ang = ((i * 137.5) % 360) * (Math.PI / 180);
          const rad = 32 + ((i * 29) % 64);
          this.rainFarSeeds[i * 4 + 0] = Math.cos(ang) * rad;
          this.rainFarSeeds[i * 4 + 1] = ((i * 211) % 1000) / 1000 * 38;
          this.rainFarSeeds[i * 4 + 2] = Math.sin(ang) * rad;
          this.rainFarSeeds[i * 4 + 3] = 0.72 + ((i * 41) % 100) / 220;
        }
        const rfm = buildCrossedRainCard('wx_rain_far_master', 0.78, 7.6, scene);
        const rfmat = new StandardMaterial('wx_rain_far_mat', scene);
        rfmat.diffuseTexture = rainTex;
        rfmat.opacityTexture = rainTex;
        rfmat.emissiveTexture = rainTex;
        rfmat.useAlphaFromDiffuseTexture = true;
        rfmat.diffuseColor = Color3.FromHexString('#CBD5E1');
        rfmat.emissiveColor = Color3.FromHexString(weather === 'storm' ? '#94A3B8' : '#BAE6FD');
        rfmat.alpha = weather === 'storm' ? 0.24 : 0.16;
        rfmat.disableLighting = true;
        rfmat.backFaceCulling = false;
        rfmat.disableDepthWrite = true;
        rfm.material = rfmat;
        rfm.isPickable = false;
        rfm.alwaysSelectAsActiveMesh = true;
        rfm.thinInstanceSetBuffer('matrix', this.rainFarMatrices, 16, false);
        this.rainFarMaster = rfm;
        this.rainFarMat = rfmat;
        this.meshes.push(rfm);
        this.mats.push(rfmat);

        // Layer 3: Wet road & terrain splash ripples
        const splashTex = makeSplashRippleTexture(scene);
        this.textures.push(splashTex);
        const splashCount = weather === 'storm' ? 92 : 56;
        this.splashCount = splashCount;
        this.splashMatrices = new Float32Array(splashCount * 16);
        this.splashData = new Float32Array(splashCount * 7);
        for (let i = 0; i < splashCount; i++) {
          this.splashData[i * 7 + 0] = 0;
          this.splashData[i * 7 + 1] = -999; // hidden until first cycle spawn
          this.splashData[i * 7 + 2] = 0;
          this.splashData[i * 7 + 3] = -1;
          this.splashData[i * 7 + 4] = (((i * 89) % 1000) / 1000 - 0.5) * 62;
          this.splashData[i * 7 + 5] = (((i * 313) % 1000) / 1000 - 0.5) * 62;
          this.splashData[i * 7 + 6] = 1.9 + ((i * 53) % 100) / 85;
        }
        const spm = MeshBuilder.CreatePlane('wx_splash_master', { size: 0.95 }, scene);
        spm.rotation.x = Math.PI * 0.5;
        spm.bakeCurrentTransformIntoVertices();
        const spmat = new StandardMaterial('wx_splash_mat', scene);
        spmat.diffuseTexture = splashTex;
        spmat.opacityTexture = splashTex;
        spmat.emissiveTexture = splashTex;
        spmat.useAlphaFromDiffuseTexture = true;
        spmat.diffuseColor = Color3.FromHexString('#E0F2FE');
        spmat.emissiveColor = Color3.FromHexString('#BAE6FD');
        spmat.alpha = weather === 'storm' ? 0.58 : 0.44;
        spmat.disableLighting = true;
        spmat.backFaceCulling = false;
        spmat.disableDepthWrite = true;
        spm.material = spmat;
        spm.isPickable = false;
        spm.alwaysSelectAsActiveMesh = true;
        spm.thinInstanceSetBuffer('matrix', this.splashMatrices, 16, false);
        this.splashMaster = spm;
        this.splashMat = spmat;
        this.meshes.push(spm);
        this.mats.push(spmat);
      }
    } else if (weather === 'windy') {
      const count = isLow ? 28 : 68;
      this.windParticleCount = count;
      this.windMatrices = new Float32Array(count * 16);
      this.windSeeds = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        this.windSeeds[i * 4 + 0] = (((i * 113) % 1000) / 1000 - 0.5) * 96;
        this.windSeeds[i * 4 + 1] = ((i * 223) % 1000) / 1000 * 24;
        this.windSeeds[i * 4 + 2] = (((i * 409) % 1000) / 1000 - 0.5) * 96;
        this.windSeeds[i * 4 + 3] = 0.85 + ((i * 43) % 100) / 200;
      }
      const wm = MeshBuilder.CreateBox('wx_wind_master', { width: 4.2, height: 0.07, depth: 0.07 }, scene);
      const wmat = new StandardMaterial('wx_wind_mat', scene);
      wmat.diffuseColor = Color3.FromHexString('#F8FAFC');
      wmat.emissiveColor = Color3.FromHexString('#E2E8F0');
      wmat.alpha = 0.28;
      wmat.disableLighting = true;
      wm.material = wmat;
      wm.isPickable = false;
      wm.alwaysSelectAsActiveMesh = true;
      wm.thinInstanceSetBuffer('matrix', this.windMatrices, 16, false);
      this.windMaster = wm;
      this.windMat = wmat;
      this.meshes.push(wm);
      this.mats.push(wmat);
    }

    for (const m of this.meshes) {
      m.isPickable = false;
    }
    for (const sm of staticFreezeMats) {
      sm.freeze();
    }

    // 9. Shared Materials for 3D Powerup Pickups, Homing Missiles, Bombs, Lightning & Shockwaves
    const makeGlowMat = (name: string, diffuseHex: string, emissiveHex: string, alpha = 1, disableLighting = false) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = Color3.FromHexString(diffuseHex);
      m.emissiveColor = Color3.FromHexString(emissiveHex);
      if (alpha < 1) m.alpha = alpha;
      if (disableLighting) m.disableLighting = true;
      this.mats.push(m);
      return m;
    };

    this.pickupRingMats = {
      homing_missile: makeGlowMat('pu_r_hm', '#EF4444', '#DC2626', 1, true),
      triple_missile: makeGlowMat('pu_r_tm', '#FB923C', '#EA580C', 1, true),
      leader_missile: makeGlowMat('pu_r_lm', '#F43F5E', '#E11D48', 1, true),
      bomb: makeGlowMat('pu_r_bm', '#F97316', '#EA580C', 1, true),
      oil_slick: makeGlowMat('pu_r_ol', '#38BDF8', '#0F172A', 1, true),
      mud_trap: makeGlowMat('pu_r_md', '#A16207', '#713F12', 1, true),
      lightning: makeGlowMat('pu_r_lt', '#FACC15', '#EAB308', 1, true),
      turbo: makeGlowMat('pu_r_tb', '#38BDF8', '#0284C7', 1, true),
      shockwave: makeGlowMat('pu_r_sw', '#A855F7', '#7E22CE', 1, true),
      wrench: makeGlowMat('pu_r_wr', '#4ADE80', '#16A34A', 1, true),
      shield: makeGlowMat('pu_r_sh', '#22D3EE', '#0891B2', 1, true),
    };

    this.pickupBodyMats = {
      red: makeGlowMat('pu_b_red', '#EF4444', '#991B1B'),
      white: makeGlowMat('pu_b_white', '#F8FAFC', '#64748B'),
      dark: makeGlowMat('pu_b_dark', '#1E293B', '#0F172A'),
      orange: makeGlowMat('pu_b_orange', '#F97316', '#EA580C', 1, true),
      yellow: makeGlowMat('pu_b_yellow', '#FEF08A', '#EAB308', 1, true),
      gold: makeGlowMat('pu_b_gold', '#FACC15', '#CA8A04', 1, true),
      cyan: makeGlowMat('pu_b_cyan', '#38BDF8', '#0284C7'),
      purple: makeGlowMat('pu_b_purple', '#A855F7', '#6B21A8'),
      green: makeGlowMat('pu_b_green', '#22C55E', '#15803D'),
      teal: makeGlowMat('pu_b_teal', '#06B6D4', '#0E7490', 0.92),
      crimson: makeGlowMat('pu_b_crimson', '#E11D48', '#9F1239'),
      slate: makeGlowMat('pu_b_slate', '#0F172A', '#020617'),
      brown: makeGlowMat('pu_b_brown', '#854D0E', '#422006'),
    };

    this.homingMat = makeGlowMat('pool_homing_m', '#EF4444', '#B91C1C');
    this.rocketFinMat = makeGlowMat('pool_rfin_m', '#F8FAFC', '#94A3B8');
    this.rocketFlameMat = makeGlowMat('pool_rflm_m', '#38BDF8', '#FACC15', 1, true);

    this.bombBodyMat = makeGlowMat('pool_bomb_m', '#1E293B', '#0F172A');
    this.bombFuseMat = makeGlowMat('pool_bfuse_m', '#FACC15', '#D97706');
    this.bombBeaconMat = makeGlowMat('pool_bbeacon_m', '#EF4444', '#FF2222', 1, true);

    const oilDecalTex = makeOilSlickTexture(scene);
    const mudDecalTex = makeMudTrapTexture(scene);
    this.textures.push(oilDecalTex, mudDecalTex);

    const oilDecalMat = new StandardMaterial('candy_oil_decal_m', scene);
    oilDecalMat.diffuseTexture = oilDecalTex;
    oilDecalMat.opacityTexture = oilDecalTex;
    oilDecalMat.emissiveTexture = oilDecalTex;
    oilDecalMat.useAlphaFromDiffuseTexture = true;
    oilDecalMat.emissiveColor = new Color3(0.75, 0.82, 0.92);
    oilDecalMat.specularColor = new Color3(0.95, 0.98, 1.0);
    oilDecalMat.specularPower = 96;
    oilDecalMat.backFaceCulling = false;
    oilDecalMat.disableDepthWrite = true;
    oilDecalMat.zOffset = -5;
    this.mats.push(oilDecalMat);
    this.oilPoolMat = oilDecalMat;

    const mudDecalMat = new StandardMaterial('candy_mud_decal_m', scene);
    mudDecalMat.diffuseTexture = mudDecalTex;
    mudDecalMat.opacityTexture = mudDecalTex;
    mudDecalMat.emissiveTexture = mudDecalTex;
    mudDecalMat.useAlphaFromDiffuseTexture = true;
    mudDecalMat.emissiveColor = new Color3(0.55, 0.44, 0.34);
    mudDecalMat.specularColor = new Color3(0.42, 0.36, 0.28);
    mudDecalMat.specularPower = 48;
    mudDecalMat.backFaceCulling = false;
    mudDecalMat.disableDepthWrite = true;
    mudDecalMat.zOffset = -5;
    this.mats.push(mudDecalMat);
    this.mudPoolMat = mudDecalMat;

    const oilBlobMat = makeGlowMat('candy_oil_blob_m', '#0F172A', '#38BDF8');
    oilBlobMat.specularColor = new Color3(1, 1, 1);
    oilBlobMat.specularPower = 128;
    const mudClodMat = makeGlowMat('candy_mud_clod_m', '#6B3E1C', '#3B1E0B');
    mudClodMat.specularColor = new Color3(0.25, 0.18, 0.12);
    this.oilBlobMat = oilBlobMat;
    this.mudClodMat = mudClodMat;

    this.warnMat = makeGlowMat('pool_warn_m', '#FACC15', '#EF4444', 0.42, true);
    this.warnRingMat = makeGlowMat('pool_warn_ring_m', '#FEF08A', '#EF4444', 1, true);
    this.boltMat = makeGlowMat('pool_bolt_m', '#FEF08A', '#38BDF8', 1, true);
    this.shockMat = makeGlowMat('pool_shock_m', '#8B5CF6', '#38BDF8', 0.84, true);
    this.shockDiscMat = makeGlowMat('pool_shock_disc_m', '#38BDF8', '#6366F1', 0.3, true);

    const confettiHexes = ['#FACC15', '#38BDF8', '#EF4444', '#22C55E', '#EC4899', '#A855F7'];
    this.confettiMats = confettiHexes.map((hex, ci) =>
      makeGlowMat(`fin_conf_m_${ci}`, hex, hex, 1, true),
    );
    const smokeHexes = ['#22C55E', '#38BDF8', '#FACC15', '#F97316', '#EC4899', '#A855F7'];
    this.smokePlumeMats = smokeHexes.map((hex, si) =>
      makeGlowMat(`fin_smoke_m_${si}`, hex, hex, 0.56, true),
    );
    } finally {
      scene.blockMaterialDirtyMechanism = prevBlockDirty;
    }
    onProgress?.(48);
  }

  public triggerFinishCelebration(rank = 1): void {
    const scene = this.sceneRef;
    if (!scene || scene.isDisposed) return;

    this.finishFlashTimer = Math.max(this.finishFlashTimer, 2.8);
    const fin = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX];
    const confettiCount = this.lowQualityMode ? 18 : 38;
    const smokeCount = this.lowQualityMode ? 8 : 16;

    for (let i = 0; i < confettiCount; i++) {
      const mat = this.confettiMats[(i + rank) % Math.max(1, this.confettiMats.length)];
      if (!mat) continue;
      const side = i % 2 === 0 ? 1 : -1;
      const spread = (Math.random() - 0.5) * fin.halfWidth * 1.65;
      const fwdSpread = (Math.random() - 0.3) * 8;
      let mesh = this.freeFinishConfetti.pop();
      if (!mesh || mesh.isDisposed()) {
        mesh = MeshBuilder.CreateBox(
          `fin_conf_${Math.random().toString(36).slice(2, 7)}`,
          { width: 0.34, height: 0.05, depth: 0.52 },
          scene,
        );
        mesh.isPickable = false;
      } else {
        mesh.setEnabled(true);
      }
      mesh.material = mat;
      mesh.scaling.setAll(1);
      mesh.rotation.set(0, 0, 0);
      mesh.position.set(
        fin.pos.x + fin.right.x * spread + fin.dir.x * fwdSpread,
        fin.pos.y + 5.8 + Math.random() * 2.5,
        fin.pos.z + fin.right.z * spread + fin.dir.z * fwdSpread,
      );
      this.finishConfetti.push({
        mesh,
        vx: fin.right.x * side * (1.5 + Math.random() * 5.2) + (Math.random() - 0.5) * 4,
        vy: 5.5 + Math.random() * 7.5,
        vz: fin.right.z * side * (1.5 + Math.random() * 5.2) + fin.dir.z * (Math.random() * 4),
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        life: 0,
        maxLife: 2.3 + Math.random() * 1.1,
      });
    }

    for (let i = 0; i < smokeCount; i++) {
      const mat = this.smokePlumeMats[(i + rank) % Math.max(1, this.smokePlumeMats.length)];
      if (!mat) continue;
      const side = i % 2 === 0 ? -1 : 1;
      const baseLat = side * (fin.halfWidth + 0.65);
      const fwd = ((i % 4) - 1.5) * 2.1;
      let mesh = this.freeFinishSmokes.pop();
      if (!mesh || mesh.isDisposed()) {
        mesh = MeshBuilder.CreateSphere(
          `fin_smk_${Math.random().toString(36).slice(2, 7)}`,
          { diameter: 1.1, segments: 6 },
          scene,
        );
        mesh.isPickable = false;
      } else {
        mesh.setEnabled(true);
      }
      mesh.material = mat;
      mesh.scaling.setAll(0.7);
      mesh.position.set(
        fin.pos.x + fin.right.x * baseLat + fin.dir.x * fwd,
        fin.pos.y + 0.6 + (i % 3) * 0.4,
        fin.pos.z + fin.right.z * baseLat + fin.dir.z * fwd,
      );
      this.finishSmokes.push({
        mesh,
        vy: 3.4 + Math.random() * 2.8,
        driftX: -side * fin.right.x * (0.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.2,
        driftZ: -side * fin.right.z * (0.8 + Math.random() * 1.4) + fin.dir.z * (0.6 + Math.random() * 1.2),
        life: 0,
        maxLife: 1.8 + Math.random() * 0.9,
      });
    }
  }

  private createPowerupModel(
    id: string,
    kind: CarPowerupKind,
    parent: TransformNode,
    scene: Scene,
  ): TransformNode {
    const bm = this.pickupBodyMats;
    const grp = new TransformNode(`pu_${id}_${kind}`, scene);
    grp.parent = parent;
    grp.setEnabled(false);

    switch (kind) {
      case 'homing_missile': {
        const hmTilt = new TransformNode(`pu_${id}_hm_t`, scene);
        hmTilt.parent = grp;
        hmTilt.rotation.x = -0.35;
        const hmBody = MeshBuilder.CreateCylinder(`pu_${id}_hmb`, { height: 1.05, diameter: 0.36, tessellation: 10 }, scene);
        hmBody.rotation.x = Math.PI / 2;
        hmBody.material = bm.red;
        hmBody.parent = hmTilt;
        const hmNose = MeshBuilder.CreateCylinder(`pu_${id}_hmn`, { height: 0.48, diameterTop: 0.02, diameterBottom: 0.38, tessellation: 10 }, scene);
        hmNose.rotation.x = Math.PI / 2;
        hmNose.position.z = 0.74;
        hmNose.material = bm.white;
        hmNose.parent = hmTilt;
        for (let fi = 0; fi < 4; fi++) {
          const fin = MeshBuilder.CreateBox(`pu_${id}_hmf_${fi}`, { width: 0.06, height: 0.36, depth: 0.32 }, scene);
          const ang = (fi * Math.PI) / 2;
          fin.position.set(Math.sin(ang) * 0.2, Math.cos(ang) * 0.2, -0.36);
          fin.rotation.z = -ang;
          fin.material = bm.white;
          fin.parent = hmTilt;
        }
        break;
      }
      case 'bomb': {
        const bmSphere = MeshBuilder.CreateSphere(`pu_${id}_bms`, { diameter: 0.96, segments: 12 }, scene);
        bmSphere.material = bm.dark;
        bmSphere.parent = grp;
        const bmCap = MeshBuilder.CreateCylinder(`pu_${id}_bmc`, { height: 0.2, diameter: 0.34, tessellation: 10 }, scene);
        bmCap.position.y = 0.46;
        bmCap.material = bm.yellow;
        bmCap.parent = grp;
        const bmFuse = MeshBuilder.CreateCylinder(`pu_${id}_bmf`, { height: 0.34, diameter: 0.09, tessellation: 6 }, scene);
        bmFuse.position.set(0.08, 0.64, 0);
        bmFuse.rotation.z = -0.35;
        bmFuse.material = bm.white;
        bmFuse.parent = grp;
        const bmSpark = MeshBuilder.CreateSphere(`pu_${id}_bmsp`, { diameter: 0.26, segments: 8 }, scene);
        bmSpark.position.set(0.16, 0.8, 0);
        bmSpark.material = bm.orange;
        bmSpark.parent = grp;
        break;
      }
      case 'lightning': {
        const ltSegs = [
          { y: 0.44, x: 0.14, rz: 0.45, h: 0.62 },
          { y: 0.0, x: 0.0, rz: -0.58, h: 0.62 },
          { y: -0.44, x: -0.14, rz: 0.45, h: 0.62 },
        ];
        ltSegs.forEach((sg, si) => {
          const bar = MeshBuilder.CreateBox(`pu_${id}_lt_${si}`, { width: 0.24, height: sg.h, depth: 0.22 }, scene);
          bar.position.set(sg.x, sg.y, 0);
          bar.rotation.z = sg.rz;
          bar.material = bm.yellow;
          bar.parent = grp;
        });
        break;
      }
      case 'turbo': {
        const tbTilt = new TransformNode(`pu_${id}_tb_t`, scene);
        tbTilt.parent = grp;
        tbTilt.rotation.z = 0.25;
        for (const sx of [-0.22, 0.22]) {
          const tank = MeshBuilder.CreateCylinder(`pu_${id}_tbt_${sx}`, { height: 0.92, diameter: 0.34, tessellation: 10 }, scene);
          tank.position.x = sx;
          tank.material = bm.cyan;
          tank.parent = tbTilt;
          const cap = MeshBuilder.CreateCylinder(`pu_${id}_tbc_${sx}`, { height: 0.22, diameterTop: 0.12, diameterBottom: 0.32, tessellation: 10 }, scene);
          cap.position.set(sx, 0.56, 0);
          cap.material = bm.white;
          cap.parent = tbTilt;
        }
        break;
      }
      case 'shockwave': {
        const swCore = MeshBuilder.CreateSphere(`pu_${id}_swc`, { diameter: 0.55, segments: 10 }, scene);
        swCore.material = bm.cyan;
        swCore.parent = grp;
        const swRing1 = MeshBuilder.CreateTorus(`pu_${id}_swr1`, { diameter: 1.05, thickness: 0.12, tessellation: 16 }, scene);
        swRing1.rotation.x = Math.PI / 3;
        swRing1.material = bm.purple;
        swRing1.parent = grp;
        const swRing2 = MeshBuilder.CreateTorus(`pu_${id}_swr2`, { diameter: 1.05, thickness: 0.12, tessellation: 16 }, scene);
        swRing2.rotation.y = Math.PI / 3;
        swRing2.rotation.z = Math.PI / 4;
        swRing2.material = bm.cyan;
        swRing2.parent = grp;
        break;
      }
      case 'wrench': {
        const wrTilt = new TransformNode(`pu_${id}_wr_t`, scene);
        wrTilt.parent = grp;
        wrTilt.rotation.z = -0.5;
        const wrHandle = MeshBuilder.CreateBox(`pu_${id}_wrh`, { width: 0.24, height: 1.05, depth: 0.16 }, scene);
        wrHandle.position.y = -0.1;
        wrHandle.material = bm.green;
        wrHandle.parent = wrTilt;
        const wrHead = MeshBuilder.CreateTorus(`pu_${id}_wro`, { diameter: 0.58, thickness: 0.16, tessellation: 12 }, scene);
        wrHead.position.y = 0.52;
        wrHead.material = bm.white;
        wrHead.parent = wrTilt;
        break;
      }
      case 'shield': {
        const shMain = MeshBuilder.CreateCylinder(`pu_${id}_shm`, { height: 0.22, diameterTop: 1.05, diameterBottom: 0.35, tessellation: 6 }, scene);
        shMain.rotation.x = Math.PI / 2;
        shMain.scaling.set(0.95, 1.0, 1.15);
        shMain.material = bm.teal;
        shMain.parent = grp;
        const shCore = MeshBuilder.CreateSphere(`pu_${id}_shc`, { diameter: 0.48, segments: 8 }, scene);
        shCore.scaling.set(1, 1, 0.55);
        shCore.material = bm.white;
        shCore.parent = grp;
        break;
      }
      case 'triple_missile': {
        const tmTilt = new TransformNode(`pu_${id}_tm_t`, scene);
        tmTilt.parent = grp;
        tmTilt.rotation.x = -0.32;
        [-0.32, 0, 0.32].forEach((ox, ri) => {
          const sub = new TransformNode(`pu_${id}_tms_${ri}`, scene);
          sub.position.set(ox, ri === 1 ? 0.14 : -0.05, 0);
          sub.rotation.z = ox * -0.45;
          sub.parent = tmTilt;
          const tb = MeshBuilder.CreateCylinder(`pu_${id}_tmb_${ri}`, { height: 0.78, diameter: 0.24, tessellation: 8 }, scene);
          tb.rotation.x = Math.PI / 2;
          tb.material = bm.orange;
          tb.parent = sub;
          const tn = MeshBuilder.CreateCylinder(`pu_${id}_tmn_${ri}`, { height: 0.32, diameterTop: 0.02, diameterBottom: 0.25, tessellation: 8 }, scene);
          tn.rotation.x = Math.PI / 2;
          tn.position.z = 0.54;
          tn.material = bm.white;
          tn.parent = sub;
        });
        break;
      }
      case 'leader_missile': {
        const lmTilt = new TransformNode(`pu_${id}_lm_t`, scene);
        lmTilt.parent = grp;
        lmTilt.rotation.x = -0.38;
        const lmBody = MeshBuilder.CreateCylinder(`pu_${id}_lmb`, { height: 1.15, diameter: 0.44, tessellation: 10 }, scene);
        lmBody.rotation.x = Math.PI / 2;
        lmBody.material = bm.crimson;
        lmBody.parent = lmTilt;
        const lmNose = MeshBuilder.CreateCylinder(`pu_${id}_lmn`, { height: 0.52, diameterTop: 0.02, diameterBottom: 0.46, tessellation: 10 }, scene);
        lmNose.rotation.x = Math.PI / 2;
        lmNose.position.z = 0.82;
        lmNose.material = bm.gold;
        lmNose.parent = lmTilt;
        const lmWing = MeshBuilder.CreateBox(`pu_${id}_lmw`, { width: 1.05, height: 0.08, depth: 0.44 }, scene);
        lmWing.position.z = -0.25;
        lmWing.material = bm.gold;
        lmWing.parent = lmTilt;
        const lmCrown = MeshBuilder.CreateTorus(`pu_${id}_lmc`, { diameter: 0.62, thickness: 0.1, tessellation: 14 }, scene);
        lmCrown.position.z = 0.25;
        lmCrown.material = bm.gold;
        lmCrown.parent = lmTilt;
        break;
      }
      case 'oil_slick': {
        const olDisc = MeshBuilder.CreateCylinder(`pu_${id}_old`, { height: 0.12, diameter: 1.05, tessellation: 16 }, scene);
        olDisc.position.y = -0.18;
        olDisc.material = bm.slate;
        olDisc.parent = grp;
        const olSheen = MeshBuilder.CreateTorus(`pu_${id}_ols`, { diameter: 0.72, thickness: 0.09, tessellation: 16 }, scene);
        olSheen.position.y = -0.1;
        olSheen.material = bm.cyan;
        olSheen.parent = grp;
        const olDrop = MeshBuilder.CreateSphere(`pu_${id}_oldr`, { diameter: 0.44, segments: 10 }, scene);
        olDrop.position.y = 0.3;
        olDrop.scaling.set(0.88, 1.35, 0.88);
        olDrop.material = bm.cyan;
        olDrop.parent = grp;
        break;
      }
      case 'mud_trap': {
        const mdBase = MeshBuilder.CreateCylinder(`pu_${id}_mdb`, { height: 0.22, diameterTop: 0.88, diameterBottom: 1.15, tessellation: 14 }, scene);
        mdBase.position.y = -0.14;
        mdBase.material = bm.brown;
        mdBase.parent = grp;
        const mdRing = MeshBuilder.CreateTorus(`pu_${id}_mdr`, { diameter: 1.15, thickness: 0.1, tessellation: 16 }, scene);
        mdRing.position.y = -0.22;
        mdRing.material = bm.orange;
        mdRing.parent = grp;
        const mdBub1 = MeshBuilder.CreateSphere(`pu_${id}_mdb1`, { diameter: 0.34, segments: 8 }, scene);
        mdBub1.position.set(-0.2, 0.12, 0.15);
        mdBub1.material = bm.brown;
        mdBub1.parent = grp;
        const mdBub2 = MeshBuilder.CreateSphere(`pu_${id}_mdb2`, { diameter: 0.26, segments: 8 }, scene);
        mdBub2.position.set(0.24, 0.24, -0.12);
        mdBub2.material = bm.orange;
        mdBub2.parent = grp;
        break;
      }
    }

    return grp;
  }

  private ensurePowerupModel(
    id: string,
    entry: PickupVisual,
    kind: CarPowerupKind,
    scene: Scene,
  ): TransformNode {
    let model = entry.models[kind];
    if (!model) {
      model = this.createPowerupModel(id, kind, entry.spinner, scene);
      entry.models[kind] = model;
    }
    return model;
  }

  private createProjectileVisual(scene: Scene): ProjectileVisual {
    const uid = `pool_hm_${Math.random().toString(36).slice(2, 7)}`;
    const root = new TransformNode(`proj_root_${uid}`, scene);

    const body = MeshBuilder.CreateCylinder(
      `proj_body_${uid}`,
      { height: 1.2, diameter: 0.36, tessellation: 10 },
      scene,
    );
    body.rotation.x = Math.PI / 2;
    body.material = this.homingMat;
    body.parent = root;

    const nose = MeshBuilder.CreateCylinder(
      `proj_nose_${uid}`,
      { height: 0.58, diameterTop: 0.02, diameterBottom: 0.38, tessellation: 10 },
      scene,
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 0.86;
    nose.material = this.rocketFinMat;
    nose.parent = root;

    for (let fi = 0; fi < 4; fi++) {
      const fin = MeshBuilder.CreateBox(
        `proj_fin_${uid}_${fi}`,
        { width: 0.05, height: 0.36, depth: 0.4 },
        scene,
      );
      const ang = (fi * Math.PI) / 2;
      fin.position.set(Math.sin(ang) * 0.22, Math.cos(ang) * 0.22, -0.42);
      fin.rotation.z = -ang;
      fin.material = this.rocketFinMat;
      fin.parent = root;
    }

    const flame = MeshBuilder.CreateCylinder(
      `proj_flm_${uid}`,
      { height: 0.78, diameterTop: 0.02, diameterBottom: 0.3, tessellation: 8 },
      scene,
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.z = -0.92;
    flame.material = this.rocketFlameMat;
    flame.parent = root;

    const ring = MeshBuilder.CreateTorus(
      `proj_ring_${uid}`,
      { diameter: 0.72, thickness: 0.07, tessellation: 14 },
      scene,
    );
    ring.material = this.pickupRingMats.homing_missile || this.warnRingMat;
    ring.parent = root;

    return { root, flame, ring };
  }

  private createBombVisual(scene: Scene): BombVisual {
    const uid = `bmp_${Math.random().toString(36).slice(2, 7)}`;
    const root = new TransformNode(`bomb_root_${uid}`, scene);

    const bombGroup = new TransformNode(`bomb_grp_${uid}`, scene);
    bombGroup.parent = root;
    const sphere = MeshBuilder.CreateSphere(`bomb_s_${uid}`, { diameter: 1.08, segments: 12 }, scene);
    sphere.material = this.bombBodyMat;
    sphere.parent = bombGroup;

    const collar = MeshBuilder.CreateCylinder(
      `bomb_c_${uid}`,
      { height: 0.18, diameter: 0.42, tessellation: 10 },
      scene,
    );
    collar.position.y = 0.5;
    collar.material = this.bombFuseMat;
    collar.parent = bombGroup;

    const beacon = MeshBuilder.CreateSphere(`bomb_b_${uid}`, { diameter: 0.36, segments: 8 }, scene);
    beacon.position.y = 0.68;
    beacon.material = this.bombBeaconMat;
    beacon.parent = bombGroup;

    const ring = MeshBuilder.CreateTorus(
      `bomb_r_${uid}`,
      { diameter: 2.4, thickness: 0.12, tessellation: 18 },
      scene,
    );
    ring.position.y = -0.45;
    ring.material = this.bombBeaconMat;
    ring.parent = bombGroup;

    const oilGroup = new TransformNode(`candy_oil_grp_${uid}`, scene);
    oilGroup.parent = root;
    const oilDecal = MeshBuilder.CreatePlane(`candy_oil_decal_${uid}`, { size: 6.6 }, scene);
    oilDecal.rotation.x = Math.PI * 0.5;
    oilDecal.bakeCurrentTransformIntoVertices();
    oilDecal.position.y = -0.02;
    oilDecal.material = this.oilPoolMat;
    oilDecal.isPickable = false;
    oilDecal.parent = oilGroup;

    const oilCore = MeshBuilder.CreateSphere(
      `candy_oil_core_${uid}`,
      { diameter: 2.3, segments: 10 },
      scene,
    );
    oilCore.scaling.set(1.15, 0.14, 0.92);
    oilCore.position.y = 0.02;
    oilCore.material = this.oilBlobMat;
    oilCore.isPickable = false;
    oilCore.parent = oilGroup;

    for (const [ox, oz, od] of [
      [1.35, 0.72, 0.72],
      [-1.25, -0.68, 0.64],
      [0.62, -1.28, 0.52],
    ]) {
      const drop = MeshBuilder.CreateSphere(
        `candy_oil_dr_${uid}_${ox}`,
        { diameter: od, segments: 8 },
        scene,
      );
      drop.scaling.set(1.1, 0.22, 0.95);
      drop.position.set(ox, 0.01, oz);
      drop.material = this.oilBlobMat;
      drop.isPickable = false;
      drop.parent = oilGroup;
    }

    const mudGroup = new TransformNode(`candy_mud_grp_${uid}`, scene);
    mudGroup.parent = root;
    const mudDecal = MeshBuilder.CreatePlane(`candy_mud_decal_${uid}`, { size: 7.6 }, scene);
    mudDecal.rotation.x = Math.PI * 0.5;
    mudDecal.bakeCurrentTransformIntoVertices();
    mudDecal.position.y = -0.02;
    mudDecal.material = this.mudPoolMat;
    mudDecal.isPickable = false;
    mudDecal.parent = mudGroup;

    const mudMound = MeshBuilder.CreateSphere(
      `candy_mud_mound_${uid}`,
      { diameter: 2.8, segments: 10 },
      scene,
    );
    mudMound.scaling.set(1.18, 0.18, 0.94);
    mudMound.position.y = 0.04;
    mudMound.material = this.mudClodMat;
    mudMound.isPickable = false;
    mudMound.parent = mudGroup;

    for (const [mx, mz, md] of [
      [1.45, -0.82, 0.85],
      [-1.38, 0.78, 0.78],
      [-0.75, -1.35, 0.65],
      [0.92, 1.32, 0.62],
    ]) {
      const clod = MeshBuilder.CreateSphere(
        `candy_mud_cl_${uid}_${mx}`,
        { diameter: md, segments: 7 },
        scene,
      );
      clod.scaling.set(1.15, 0.34, 0.9);
      clod.position.set(mx, 0.04, mz);
      clod.material = this.mudClodMat;
      clod.isPickable = false;
      clod.parent = mudGroup;
    }

    return { root, bombGroup, beacon, ring, oilGroup, mudGroup };
  }

  private createLightningVisual(scene: Scene): LightningVisual {
    const uid = `ltp_${Math.random().toString(36).slice(2, 7)}`;
    const disc = MeshBuilder.CreateDisc(`lt_disc_${uid}`, { radius: 3.6, tessellation: 20 }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.material = this.warnMat;

    const ring = MeshBuilder.CreateTorus(
      `lt_ring_${uid}`,
      { diameter: 7.2, thickness: 0.2, tessellation: 20 },
      scene,
    );
    ring.material = this.warnRingMat;

    const boltGroup = new TransformNode(`lt_bolt_${uid}`, scene);
    const offsets = [
      { y: 15, x: 0.6, rx: 0.28 },
      { y: 11, x: -0.5, rx: -0.32 },
      { y: 7, x: 0.45, rx: 0.26 },
      { y: 2.5, x: 0, rx: -0.2 },
    ];
    offsets.forEach((seg, si) => {
      const arm = MeshBuilder.CreateCylinder(
        `lt_seg_${uid}_${si}`,
        { height: 5.2, diameter: 0.45 - si * 0.04, tessellation: 6 },
        scene,
      );
      arm.position.set(seg.x, seg.y, 0);
      arm.rotation.z = seg.rx;
      arm.material = this.boltMat;
      arm.parent = boltGroup;
    });

    return { disc, ring, boltGroup };
  }

  private createShockwaveVisual(scene: Scene): ShockwaveVisual {
    const uid = `swp_${Math.random().toString(36).slice(2, 7)}`;
    const torus = MeshBuilder.CreateTorus(
      `sw_${uid}`,
      { diameter: 2.0, thickness: 0.24, tessellation: 24 },
      scene,
    );
    torus.material = this.shockMat;

    const disc = MeshBuilder.CreateDisc(`sw_d_${uid}`, { radius: 1.0, tessellation: 24 }, scene);
    disc.rotation.x = Math.PI / 2;
    disc.material = this.shockDiscMat;

    return { torus, disc };
  }

  public async prebuildPowerupPoolAsync(
    itemBoxes: CarChaosMatchState['itemBoxes'],
    isCancelled?: () => boolean,
  ): Promise<void> {
    const scene = this.sceneRef;
    if (!scene || scene.isDisposed || !itemBoxes || itemBoxes.length === 0) return;
    const checkpoint = createFrameBudget(35, () => Boolean(isCancelled?.() || scene.isDisposed));
    const prevBlockDirty = scene.blockMaterialDirtyMechanism;
    scene.blockMaterialDirtyMechanism = true;
    try {
      for (let bi = 0; bi < itemBoxes.length; bi++) {
        const box = itemBoxes[bi];
        if (isCancelled?.() || scene.isDisposed) return;
        if (this.itemBoxPool.has(box.id)) continue;
        const root = new TransformNode(`ibox_root_${box.id}`, scene);
        const spinner = new TransformNode(`ibox_spin_${box.id}`, scene);
        spinner.parent = root;
        const ring = MeshBuilder.CreateTorus(
          `ibox_ring_${box.id}`,
          { diameter: 2.1, thickness: 0.1, tessellation: this.lowQualityMode ? 12 : 18 },
          scene,
        );
        ring.parent = root;
        const entry: PickupVisual = { root, spinner, ring, models: {} };
        for (const k of POWERUP_KINDS) {
          const model = this.ensurePowerupModel(box.id, entry, k, scene);
          model.setEnabled(k === box.kind);
        }
        const rMat = this.pickupRingMats[box.kind];
        if (rMat) ring.material = rMat;
        this.itemBoxPool.set(box.id, entry);
        if (await checkpoint()) return;
      }

      if (this.freeHomingProjectiles.length === 0 && this.projectilePool.size === 0) {
        for (let i = 0; i < 12; i++) {
          const pv = this.createProjectileVisual(scene);
          pv.root.setEnabled(false);
          this.freeHomingProjectiles.push(pv);
          if (i % 4 === 3 && (await checkpoint())) return;
        }
      }
      if (this.freeBombs.length === 0 && this.bombPool.size === 0) {
        for (let i = 0; i < 10; i++) {
          const bv = this.createBombVisual(scene);
          bv.root.setEnabled(false);
          this.freeBombs.push(bv);
          if (i % 4 === 3 && (await checkpoint())) return;
        }
      }
      if (this.freeLightnings.length === 0 && this.lightningPool.size === 0) {
        for (let i = 0; i < 4; i++) {
          const lt = this.createLightningVisual(scene);
          lt.disc.setEnabled(false);
          lt.ring.setEnabled(false);
          lt.boltGroup.setEnabled(false);
          this.freeLightnings.push(lt);
        }
        if (await checkpoint()) return;
      }
      if (this.freeShockwaves.length === 0 && this.shockwavePool.size === 0) {
        for (let i = 0; i < 4; i++) {
          const sw = this.createShockwaveVisual(scene);
          sw.torus.setEnabled(false);
          sw.disc.setEnabled(false);
          this.freeShockwaves.push(sw);
        }
        if (await checkpoint()) return;
      }
      if (this.freeFinishConfetti.length === 0 && this.finishConfetti.length === 0 && this.confettiMats.length > 0) {
        const cCount = this.lowQualityMode ? 18 : 36;
        for (let i = 0; i < cCount; i++) {
          const mesh = MeshBuilder.CreateBox(
            `fin_conf_pool_${i}`,
            { width: 0.34, height: 0.05, depth: 0.52 },
            scene,
          );
          mesh.material = this.confettiMats[i % this.confettiMats.length];
          mesh.isPickable = false;
          mesh.setEnabled(false);
          this.freeFinishConfetti.push(mesh);
        }
      }
      if (this.freeFinishSmokes.length === 0 && this.finishSmokes.length === 0 && this.smokePlumeMats.length > 0) {
        const sCount = this.lowQualityMode ? 8 : 14;
        for (let i = 0; i < sCount; i++) {
          const mesh = MeshBuilder.CreateSphere(
            `fin_smk_pool_${i}`,
            { diameter: 1.1, segments: 6 },
            scene,
          );
          mesh.material = this.smokePlumeMats[i % this.smokePlumeMats.length];
          mesh.isPickable = false;
          mesh.setEnabled(false);
          this.freeFinishSmokes.push(mesh);
        }
      }
    } finally {
      scene.blockMaterialDirtyMechanism = prevBlockDirty;
    }
  }

  public updateDynamicCircuitState(
    carChaos: CarChaosMatchState | undefined,
    elapsed: number,
    countdownSec = 0,
    cameraPos?: Vector3,
  ): void {
    const scene = this.sceneRef;
    if (!scene || scene.isDisposed) return;

    const dt =
      this.lastDynamicElapsed > 0
        ? Math.min(0.06, Math.max(0.004, elapsed - this.lastDynamicElapsed))
        : 0.016;
    this.lastDynamicElapsed = elapsed;

    if (this.boostTexRef) {
      this.boostTexRef.vOffset = -((elapsed * 1.85) % 1);
    }

    const turbineSpeed = this.activeWeather === 'windy' || this.activeWeather === 'storm' ? 2.65 : 0.9;
    for (const rotor of this.turbineRotors) {
      rotor.rotation.z = elapsed * turbineSpeed;
    }

    // Storm thunder lightning flash bursts (realistic double-flicker + rain glint)
    if (this.activeWeather === 'storm') {
      if (elapsed >= this.nextStormFlashAt) {
        this.stormFlashStrength = 1.0;
        this.nextStormFlashAt = elapsed + 5.2 + Math.random() * 5.8;
      }
      if (this.stormFlashStrength > 0.005) {
        this.stormFlashStrength *= Math.exp(-7.2 * dt);
        const flicker =
          this.stormFlashStrength > 0.35 && this.stormFlashStrength < 0.62
            ? this.stormFlashStrength * 0.42
            : this.stormFlashStrength;
        scene.clearColor.set(
          Math.min(1, this.baseClearColor.r + flicker * 0.58),
          Math.min(1, this.baseClearColor.g + flicker * 0.65),
          Math.min(1, this.baseClearColor.b + flicker * 0.78),
          1,
        );
        const kl = scene.getLightByName('sun_key') as DirectionalLight | null;
        if (kl) kl.intensity = this.baseKeyIntensity + flicker * 3.1;
        const hl = scene.getLightByName('sky_hemi') as HemisphericLight | null;
        if (hl) hl.intensity = this.baseHemiIntensity + flicker * 1.35;
        if (this.rainMat) {
          this.rainMat.emissiveColor.set(0.73 + flicker * 0.27, 0.90 + flicker * 0.1, 0.99);
        }
      } else if (this.stormFlashStrength > 0) {
        this.stormFlashStrength = 0;
        scene.clearColor.copyFrom(this.baseClearColor);
        const kl = scene.getLightByName('sun_key') as DirectionalLight | null;
        if (kl) kl.intensity = this.baseKeyIntensity;
        const hl = scene.getLightByName('sky_hemi') as HemisphericLight | null;
        if (hl) hl.intensity = this.baseHemiIntensity;
        if (this.rainMat) {
          this.rainMat.emissiveColor = Color3.FromHexString('#BAE6FD');
        }
      }
    }

    // Update thin-instance GPU multi-layer weather drops, curtains & ground splashes around camera
    if (this.rainMaster && this.rainMatrices && this.rainSeeds && cameraPos) {
      const boxW = 64;
      const boxH = 34;
      const fallSpeed = this.activeWeather === 'storm' ? 52 : 39;
      const windGust = this.activeWeather === 'storm' ? 14 + Math.sin(elapsed * 0.7) * 4.5 : 4.2 + Math.sin(elapsed * 0.5) * 1.5;
      const tilt = this.activeWeather === 'storm' ? -0.25 : -0.095;
      const c2 = Math.cos(tilt);
      const s2z = Math.sin(tilt);
      for (let i = 0; i < this.rainParticleCount; i++) {
        const s0 = this.rainSeeds[i * 4 + 0];
        const s1 = this.rainSeeds[i * 4 + 1];
        const s2 = this.rainSeeds[i * 4 + 2];
        const spd = this.rainSeeds[i * 4 + 3];
        const rx = cameraPos.x + ((((s0 + elapsed * windGust * spd) % boxW) + boxW) % boxW) - boxW * 0.5;
        const ry = cameraPos.y - 5 + ((((s1 - elapsed * fallSpeed * spd) % boxH) + boxH) % boxH);
        const rz = cameraPos.z + ((((s2 + elapsed * windGust * 0.25 * spd) % boxW) + boxW) % boxW) - boxW * 0.5;
        const lenScale = 0.8 + (i % 5) * 0.14;
        const wScale = 0.82 + (i % 3) * 0.18;
        const off = i * 16;
        this.rainMatrices[off + 0] = c2 * wScale;
        this.rainMatrices[off + 1] = s2z * wScale;
        this.rainMatrices[off + 2] = 0;
        this.rainMatrices[off + 3] = 0;
        this.rainMatrices[off + 4] = -s2z * lenScale;
        this.rainMatrices[off + 5] = c2 * lenScale;
        this.rainMatrices[off + 6] = 0;
        this.rainMatrices[off + 7] = 0;
        this.rainMatrices[off + 8] = 0;
        this.rainMatrices[off + 9] = 0;
        this.rainMatrices[off + 10] = wScale;
        this.rainMatrices[off + 11] = 0;
        this.rainMatrices[off + 12] = rx;
        this.rainMatrices[off + 13] = ry;
        this.rainMatrices[off + 14] = rz;
        this.rainMatrices[off + 15] = 1;
      }
      this.rainMaster.thinInstanceBufferUpdated('matrix');

      if (this.rainFarMaster && this.rainFarMatrices && this.rainFarSeeds) {
        const farFall = this.activeWeather === 'storm' ? 32 : 23;
        for (let i = 0; i < this.rainFarCount; i++) {
          const s0 = this.rainFarSeeds[i * 4 + 0];
          const s1 = this.rainFarSeeds[i * 4 + 1];
          const s2 = this.rainFarSeeds[i * 4 + 2];
          const spd = this.rainFarSeeds[i * 4 + 3];
          const rx = cameraPos.x + s0 + Math.sin(elapsed * 0.9 + i) * 2.2;
          const ry = cameraPos.y - 4 + ((((s1 - elapsed * farFall * spd) % 38) + 38) % 38);
          const rz = cameraPos.z + s2;
          const off = i * 16;
          this.rainFarMatrices[off + 0] = c2;
          this.rainFarMatrices[off + 1] = s2z;
          this.rainFarMatrices[off + 2] = 0;
          this.rainFarMatrices[off + 3] = 0;
          this.rainFarMatrices[off + 4] = -s2z;
          this.rainFarMatrices[off + 5] = c2;
          this.rainFarMatrices[off + 6] = 0;
          this.rainFarMatrices[off + 7] = 0;
          this.rainFarMatrices[off + 8] = 0;
          this.rainFarMatrices[off + 9] = 0;
          this.rainFarMatrices[off + 10] = 1;
          this.rainFarMatrices[off + 11] = 0;
          this.rainFarMatrices[off + 12] = rx;
          this.rainFarMatrices[off + 13] = ry;
          this.rainFarMatrices[off + 14] = rz;
          this.rainFarMatrices[off + 15] = 1;
        }
        this.rainFarMaster.thinInstanceBufferUpdated('matrix');
      }

      if (this.splashMaster && this.splashMatrices && this.splashData) {
        let splashSpawns = 0;
        for (let i = 0; i < this.splashCount; i++) {
          const b = i * 7;
          const spd = this.splashData[b + 6];
          const phaseRaw = elapsed * spd + i * 0.37;
          const cycle = Math.floor(phaseRaw);
          const frac = phaseRaw - cycle;
          if (cycle !== this.splashData[b + 3] && splashSpawns < 4) {
            this.splashData[b + 3] = cycle;
            splashSpawns++;
            const jx = ((Math.sin(cycle * 12.9898 + i * 78.233) * 43758.5453) % 1 + 1) % 1;
            const jz = ((Math.sin(cycle * 93.9898 + i * 19.133) * 24634.6345) % 1 + 1) % 1;
            const sx = cameraPos.x + (jx - 0.5) * 58;
            const sz = cameraPos.z + (jz - 0.5) * 58;
            const proj = projectToCircuit(sx, sz, false, this.lastSplashHint);
            this.lastSplashHint = proj.sample.idx;
            const onRoad = proj.absLateral <= proj.halfWidth + 2.5;
            this.splashData[b + 0] = sx;
            this.splashData[b + 1] = onRoad ? proj.groundY + 0.08 : -1.72;
            this.splashData[b + 2] = sz;
          }
          const hasSpawned = this.splashData[b + 3] >= 0;
          const scale = !hasSpawned
            ? 0.0001
            : (0.22 + frac * 0.92) * (frac < 0.78 ? 1 : Math.max(0.01, (1 - frac) / 0.22));
          const off = i * 16;
          this.splashMatrices[off + 0] = scale;
          this.splashMatrices[off + 1] = 0;
          this.splashMatrices[off + 2] = 0;
          this.splashMatrices[off + 3] = 0;
          this.splashMatrices[off + 4] = 0;
          this.splashMatrices[off + 5] = 1;
          this.splashMatrices[off + 6] = 0;
          this.splashMatrices[off + 7] = 0;
          this.splashMatrices[off + 8] = 0;
          this.splashMatrices[off + 9] = 0;
          this.splashMatrices[off + 10] = scale;
          this.splashMatrices[off + 11] = 0;
          this.splashMatrices[off + 12] = this.splashData[b + 0];
          this.splashMatrices[off + 13] = this.splashData[b + 1];
          this.splashMatrices[off + 14] = this.splashData[b + 2];
          this.splashMatrices[off + 15] = 1;
        }
        this.splashMaster.thinInstanceBufferUpdated('matrix');
      }
    }

    if (this.windMaster && this.windMatrices && this.windSeeds && cameraPos) {
      const boxW = 96;
      const windSpeed = 48;
      for (let i = 0; i < this.windParticleCount; i++) {
        const s0 = this.windSeeds[i * 4 + 0];
        const s1 = this.windSeeds[i * 4 + 1];
        const s2 = this.windSeeds[i * 4 + 2];
        const spd = this.windSeeds[i * 4 + 3];
        const wx = cameraPos.x + ((((s0 + elapsed * windSpeed * spd) % boxW) + boxW) % boxW) - boxW * 0.5;
        const wy = cameraPos.y - 2 + s1 * 0.75 + Math.sin(elapsed * 4 + i) * 0.6;
        const wz = cameraPos.z + s2;
        const off = i * 16;
        this.windMatrices[off + 0] = spd;
        this.windMatrices[off + 1] = 0;
        this.windMatrices[off + 2] = 0;
        this.windMatrices[off + 3] = 0;
        this.windMatrices[off + 4] = 0;
        this.windMatrices[off + 5] = 1;
        this.windMatrices[off + 6] = 0;
        this.windMatrices[off + 7] = 0;
        this.windMatrices[off + 8] = 0;
        this.windMatrices[off + 9] = 0;
        this.windMatrices[off + 10] = 1;
        this.windMatrices[off + 11] = 0;
        this.windMatrices[off + 12] = wx;
        this.windMatrices[off + 13] = wy;
        this.windMatrices[off + 14] = wz;
        this.windMatrices[off + 15] = 1;
      }
      this.windMaster.thinInstanceBufferUpdated('matrix');
    }

    if (this.finishFlashTimer > 0) {
      this.finishFlashTimer = Math.max(0, this.finishFlashTimer - dt);
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 22);
      if (this.finishFlashMat) {
        this.finishFlashMat.alpha = 0.12 + pulse * 0.24;
      }
      for (let bi = 0; bi < this.finishFlashBeams.length; bi++) {
        const beam = this.finishFlashBeams[bi];
        if (!beam.isEnabled()) beam.setEnabled(true);
        beam.rotation.z = (bi === 0 ? -1 : 1) * (0.34 + Math.sin(elapsed * 5 + bi * 2) * 0.22);
      }
    } else {
      for (const beam of this.finishFlashBeams) {
        if (beam.isEnabled()) beam.setEnabled(false);
      }
    }

    if (this.gantryLightMeshes.length > 0 && this.gantryRedMat && this.gantryGreenMat) {
      for (let li = 0; li < this.gantryLightMeshes.length; li++) {
        const bulb = this.gantryLightMeshes[li];
        const strobe = this.finishFlashTimer > 0 && ((Math.floor(elapsed * 12) + li) % 2 === 0);
        const targetMat = countdownSec > 0 ? this.gantryRedMat : strobe ? this.gantryRedMat : this.gantryGreenMat;
        if (bulb.material !== targetMat) bulb.material = targetMat;
      }
    }

    for (let i = this.finishConfetti.length - 1; i >= 0; i--) {
      const c = this.finishConfetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        if (!c.mesh.isDisposed()) {
          c.mesh.setEnabled(false);
          this.freeFinishConfetti.push(c.mesh);
        }
        this.finishConfetti.splice(i, 1);
        continue;
      }
      c.vy -= 10.5 * dt;
      c.vx *= 1 - 0.9 * dt;
      c.vz *= 1 - 0.9 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += c.rx * dt;
      c.mesh.rotation.y += c.ry * dt;
      const fade = c.life > c.maxLife * 0.72 ? Math.max(0.05, 1 - (c.life - c.maxLife * 0.72) / (c.maxLife * 0.28)) : 1;
      c.mesh.scaling.setAll(fade);
    }

    for (let i = this.finishSmokes.length - 1; i >= 0; i--) {
      const s = this.finishSmokes[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        if (!s.mesh.isDisposed()) {
          s.mesh.setEnabled(false);
          this.freeFinishSmokes.push(s.mesh);
        }
        this.finishSmokes.splice(i, 1);
        continue;
      }
      const p = s.life / s.maxLife;
      s.mesh.position.x += s.driftX * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.driftZ * dt;
      const sc = p < 0.7 ? 0.7 + p * 3.8 : Math.max(0.05, 3.36 * (1 - (p - 0.7) / 0.3));
      s.mesh.scaling.setAll(sc);
    }

    if (!carChaos) return;

    // 1. Visible 3D Powerup Pickups (exact powerup model spinning over glowing halo ring)
    if (carChaos.itemBoxes.length > 0) {
      for (const box of carChaos.itemBoxes) {
        let entry = this.itemBoxPool.get(box.id);
        if (!entry) {
          const root = new TransformNode(`ibox_root_${box.id}`, scene);
          const spinner = new TransformNode(`ibox_spin_${box.id}`, scene);
          spinner.parent = root;
          const ring = MeshBuilder.CreateTorus(
            `ibox_ring_${box.id}`,
            { diameter: 2.1, thickness: 0.1, tessellation: this.lowQualityMode ? 12 : 18 },
            scene,
          );
          ring.parent = root;
          entry = { root, spinner, ring, models: {} };
          this.itemBoxPool.set(box.id, entry);
        }
        entry.root.setEnabled(box.active);
        if (!box.active) continue;

        this.ensurePowerupModel(box.id, entry, box.kind, scene);
        for (const key in entry.models) {
          const k = key as CarPowerupKind;
          const node = entry.models[k];
          if (!node) continue;
          const shouldShow = k === box.kind;
          if (node.isEnabled() !== shouldShow) {
            node.setEnabled(shouldShow);
          }
        }
        const rMat = this.pickupRingMats[box.kind];
        if (rMat && entry.ring.material !== rMat) {
          entry.ring.material = rMat;
        }

        const dxCam = cameraPos ? box.pos.x - cameraPos.x : 0;
        const dzCam = cameraPos ? box.pos.z - cameraPos.z : 0;
        const nearCam = !cameraPos || dxCam * dxCam + dzCam * dzCam <= 260 * 260;
        if (!nearCam) {
          if (entry.root.position.x !== box.pos.x || entry.root.position.z !== box.pos.z) {
            entry.root.position.set(box.pos.x, box.pos.y, box.pos.z);
          }
          continue;
        }

        entry.root.position.set(
          box.pos.x,
          box.pos.y + Math.sin(elapsed * 3.4 + box.pos.x * 0.4) * 0.22,
          box.pos.z,
        );
        entry.spinner.rotation.y = elapsed * 2.4;
        entry.spinner.rotation.z = Math.sin(elapsed * 1.9 + box.pos.z) * 0.14;
        entry.ring.rotation.y = -elapsed * 2.8;
        entry.ring.rotation.z = elapsed * 1.5;
      }
    }

    // 2. Pooled Multi-Part Homing Missiles
    if (carChaos.projectiles.length > 0 || this.projectilePool.size > 0) {
      this.tmpProjIds.clear();
      for (const pr of carChaos.projectiles) this.tmpProjIds.add(pr.id);
      for (const [id, pv] of this.projectilePool.entries()) {
        if (!this.tmpProjIds.has(id)) {
          pv.root.setEnabled(false);
          this.projectilePool.delete(id);
          this.freeHomingProjectiles.push(pv);
        }
      }
    }
    for (const p of carChaos.projectiles) {
      let pv = this.projectilePool.get(p.id);
      if (!pv) {
        pv = this.freeHomingProjectiles.pop();
        if (!pv) {
          pv = this.createProjectileVisual(scene);
        } else {
          pv.root.setEnabled(true);
        }
        this.projectilePool.set(p.id, pv);
      }
      pv.root.position.set(p.pos.x, p.pos.y, p.pos.z);
      pv.root.rotation.y = p.yaw;
      pv.flame.scaling.y = 0.8 + Math.sin(elapsed * 42) * 0.35;
      pv.ring.rotation.z = elapsed * 6;
    }

    // 3. Pooled Track Bombs (persist until triggered by a racer)
    const activeBombs = carChaos.bombs || [];
    if (activeBombs.length > 0 || this.bombPool.size > 0) {
      this.tmpBombIds.clear();
      for (const bm of activeBombs) this.tmpBombIds.add(bm.id);
      for (const [id, bv] of this.bombPool.entries()) {
        if (!this.tmpBombIds.has(id)) {
          bv.root.setEnabled(false);
          this.bombPool.delete(id);
          this.freeBombs.push(bv);
        }
      }
    }
    for (const b of activeBombs) {
      let bv = this.bombPool.get(b.id);
      if (!bv) {
        bv = this.freeBombs.pop();
        if (!bv) {
          bv = this.createBombVisual(scene);
        } else {
          bv.root.setEnabled(true);
        }
        this.bombPool.set(b.id, bv);
      }

      const kind = b.kind ?? 'bomb';
      const showBomb = kind === 'bomb';
      const showOil = kind === 'oil_slick';
      const showMud = kind === 'mud_trap';
      if (bv.bombGroup.isEnabled() !== showBomb) bv.bombGroup.setEnabled(showBomb);
      if (bv.oilGroup.isEnabled() !== showOil) bv.oilGroup.setEnabled(showOil);
      if (bv.mudGroup.isEnabled() !== showMud) bv.mudGroup.setEnabled(showMud);

      bv.root.position.set(b.pos.x, b.pos.y, b.pos.z);
      if (showBomb) {
        const pulse = 0.85 + Math.sin(elapsed * 14) * 0.28;
        bv.beacon.scaling.setAll(pulse);
        bv.ring.scaling.set(0.9 + Math.sin(elapsed * 10) * 0.12, 1, 0.9 + Math.sin(elapsed * 10) * 0.12);
      } else if (showOil || showMud) {
        const hazardKey = `${b.id}_${b.pos.x.toFixed(1)}_${b.pos.z.toFixed(1)}`;
        if (bv.cachedHazardKey !== hazardKey || !bv.cachedSlopeQuat) {
          let idHash = 0;
          for (let hi = 0; hi < b.id.length; hi++) {
            idHash = (idHash * 31 + b.id.charCodeAt(hi)) | 0;
          }
          const stainAngle = ((idHash >>> 0) % 360) * (Math.PI / 180);
          const surfProj = projectToCircuit(b.pos.x, b.pos.z);
          const trackYaw = Math.atan2(surfProj.sample.dir.x, surfProj.sample.dir.z);
          bv.cachedSlopeQuat = Quaternion.RotationYawPitchRoll(
            trackYaw,
            -Math.atan(surfProj.sample.slopeY),
            0,
          ).multiply(Quaternion.RotationYawPitchRoll(stainAngle, 0, 0));
          bv.cachedHazardKey = hazardKey;
        }
        if (showOil) {
          bv.oilGroup.rotationQuaternion = bv.cachedSlopeQuat;
        } else {
          bv.mudGroup.rotationQuaternion = bv.cachedSlopeQuat;
        }
      }
    }

    // 4. Pooled Lightning Reticles & Jagged Bolts
    if (carChaos.lightningStrikes.length > 0 || this.lightningPool.size > 0) {
      this.tmpLightIds.clear();
      for (const lt of carChaos.lightningStrikes) this.tmpLightIds.add(lt.id);
      for (const [id, entry] of this.lightningPool.entries()) {
        if (!this.tmpLightIds.has(id)) {
          entry.disc.setEnabled(false);
          entry.ring.setEnabled(false);
          entry.boltGroup.setEnabled(false);
          this.lightningPool.delete(id);
          this.freeLightnings.push(entry);
        }
      }
    }
    for (const lt of carChaos.lightningStrikes) {
      let entry = this.lightningPool.get(lt.id);
      if (!entry) {
        entry = this.freeLightnings.pop();
        if (!entry) {
          entry = this.createLightningVisual(scene);
        } else {
          entry.disc.setEnabled(true);
          entry.ring.setEnabled(true);
        }
        this.lightningPool.set(lt.id, entry);
      }
      entry.disc.position.set(lt.pos.x, lt.pos.y + 0.08, lt.pos.z);
      entry.ring.position.set(lt.pos.x, lt.pos.y + 0.14, lt.pos.z);
      const scaleRad = lt.radius / 3.6;
      const pulse = (0.85 + Math.sin(elapsed * 22) * 0.15) * scaleRad;
      entry.disc.scaling.set(pulse, pulse, 1);
      entry.ring.scaling.set(pulse, 1, pulse);
      entry.boltGroup.setEnabled(lt.triggered);
      entry.boltGroup.position.set(lt.pos.x, lt.pos.y, lt.pos.z);
      entry.boltGroup.rotation.y = elapsed * 14;
    }

    // 5. Pooled Dual-Layer Electric Shockwaves
    if (carChaos.shockwaves.length > 0 || this.shockwavePool.size > 0) {
      this.tmpSwIds.clear();
      for (const sw of carChaos.shockwaves) this.tmpSwIds.add(sw.id);
      for (const [id, entry] of this.shockwavePool.entries()) {
        if (!this.tmpSwIds.has(id)) {
          entry.torus.setEnabled(false);
          entry.disc.setEnabled(false);
          this.shockwavePool.delete(id);
          this.freeShockwaves.push(entry);
        }
      }
    }
    for (const sw of carChaos.shockwaves) {
      let entry = this.shockwavePool.get(sw.id);
      if (!entry) {
        entry = this.freeShockwaves.pop();
        if (!entry) {
          entry = this.createShockwaveVisual(scene);
        } else {
          entry.torus.setEnabled(true);
          entry.disc.setEnabled(true);
        }
        this.shockwavePool.set(sw.id, entry);
      }
      entry.torus.position.set(sw.pos.x, sw.pos.y + 0.22, sw.pos.z);
      entry.torus.scaling.set(sw.radius, 1.2, sw.radius);
      entry.disc.position.set(sw.pos.x, sw.pos.y + 0.12, sw.pos.z);
      entry.disc.scaling.set(sw.radius, sw.radius, 1);
    }
  }

  public dispose(scene?: Scene): void {
    for (const entry of this.itemBoxPool.values()) {
      if (!entry.root.isDisposed()) entry.root.dispose(false, true);
    }
    this.itemBoxPool.clear();
    for (const pv of this.projectilePool.values()) {
      if (!pv.root.isDisposed()) pv.root.dispose(false, true);
    }
    this.projectilePool.clear();
    for (const pv of this.freeHomingProjectiles) {
      if (!pv.root.isDisposed()) pv.root.dispose(false, true);
    }
    this.freeHomingProjectiles = [];
    for (const bv of this.bombPool.values()) {
      if (!bv.root.isDisposed()) bv.root.dispose(false, true);
    }
    this.bombPool.clear();
    for (const bv of this.freeBombs) {
      if (!bv.root.isDisposed()) bv.root.dispose(false, true);
    }
    this.freeBombs = [];

    for (const entry of this.lightningPool.values()) {
      if (!entry.disc.isDisposed()) entry.disc.dispose();
      if (!entry.ring.isDisposed()) entry.ring.dispose();
      if (!entry.boltGroup.isDisposed()) entry.boltGroup.dispose(false, true);
    }
    this.lightningPool.clear();
    for (const entry of this.freeLightnings) {
      if (!entry.disc.isDisposed()) entry.disc.dispose();
      if (!entry.ring.isDisposed()) entry.ring.dispose();
      if (!entry.boltGroup.isDisposed()) entry.boltGroup.dispose(false, true);
    }
    this.freeLightnings = [];

    for (const entry of this.shockwavePool.values()) {
      if (!entry.torus.isDisposed()) entry.torus.dispose();
      if (!entry.disc.isDisposed()) entry.disc.dispose();
    }
    this.shockwavePool.clear();
    for (const entry of this.freeShockwaves) {
      if (!entry.torus.isDisposed()) entry.torus.dispose();
      if (!entry.disc.isDisposed()) entry.disc.dispose();
    }
    this.freeShockwaves = [];

    for (const c of this.finishConfetti) if (!c.mesh.isDisposed()) c.mesh.dispose();
    this.finishConfetti = [];
    for (const m of this.freeFinishConfetti) if (!m.isDisposed()) m.dispose();
    this.freeFinishConfetti = [];
    for (const s of this.finishSmokes) if (!s.mesh.isDisposed()) s.mesh.dispose();
    this.finishSmokes = [];
    for (const m of this.freeFinishSmokes) if (!m.isDisposed()) m.dispose();
    this.freeFinishSmokes = [];
    this.confettiMats = [];
    this.smokePlumeMats = [];
    this.finishFlashBeams = [];
    this.finishFlashMat = null;
    this.finishFlashTimer = 0;
    this.lastDynamicElapsed = 0;
    this.stormFlashStrength = 0;
    this.rainMaster = null;
    this.rainMat = null;
    this.rainMatrices = null;
    this.rainParticleCount = 0;
    this.rainSeeds = null;
    this.rainFarMaster = null;
    this.rainFarMat = null;
    this.rainFarMatrices = null;
    this.rainFarCount = 0;
    this.rainFarSeeds = null;
    this.splashMaster = null;
    this.splashMat = null;
    this.splashMatrices = null;
    this.splashCount = 0;
    this.splashData = null;
    this.lastSplashHint = 0;
    this.windMaster = null;
    this.windMat = null;
    this.windMatrices = null;
    this.windParticleCount = 0;
    this.windSeeds = null;

    this.boostPadMeshes = [];
    this.boostTexRef = null;
    this.gantryLightMeshes = [];
    this.gantryRedMat = null;
    this.gantryGreenMat = null;
    this.turbineRotors = [];
    this.pickupRingMats = {};
    this.pickupBodyMats = {};

    for (const n of this.nodes) if (!n.isDisposed()) n.dispose(false, false);
    this.nodes = [];
    for (const m of this.meshes) if (!m.isDisposed()) m.dispose();
    this.meshes = [];
    for (const mt of this.mats) mt.dispose();
    this.mats = [];
    for (const t of this.textures) t.dispose();
    this.textures = [];

    if (scene && !scene.isDisposed) {
      scene.fogMode = Scene.FOGMODE_NONE;
    }
    this.sceneRef = null;
  }
}
