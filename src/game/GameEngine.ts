import {
  AbstractMesh,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  FreeCamera,
  HemisphericLight,
  Material,
  Mesh,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import {
  CAR_FIXED_DT,
  CarChaosWorld,
  driveCarChaosBots,
  getBotCarModelForDifficulty,
  getCarChaosIntroTiming,
} from '../shared/carChaosSim.ts';
import {
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_POINT_TO_POINT,
  CIRCUIT_SAMPLES,
  CIRCUIT_TRACK_ID,
  getStartGridSlot,
  isForkJunctionOpen,
  projectToCircuit,
  setCircuitTrack,
} from '../shared/trackMap.ts';
import { evaluateMapIntroCinematic } from './introCinematic.ts';
import { getPreferredCircuitTrack } from './circuitTrackPref.ts';
import {
  COMPLEX_BOT_WAYPOINTS,
  COMPLEX_HIDING_SPOTS,
  hasComplexLineOfSight,
} from '../shared/complexMap.ts';
import { HideSeekWorld } from '../shared/hideSeekSim.ts';
import {
  CarPredictor,
  NF_DESTROYED,
  NF_FINISHED,
  NF_SHORTCUT,
  SnapshotInterpolator,
  jsonSnapshotToNetFrame,
  projectileNumericId,
  quantizeAxis,
} from '../shared/netcode.ts';
import type { NetFrame } from '../shared/netcode.ts';
import { InfectionWorld } from '../shared/infectionSim.ts';
import { LAB_BOT_WAYPOINTS, LAB_DEVICES } from '../shared/labMap.ts';
import { resolveWorldDef } from '../shared/levels.ts';
import { PhysicsWorld, PlayerInitConfig } from '../shared/physics.ts';
import {
  ANIMAL_CHARACTERS,
  BotDifficulty,
  CarBombKind,
  CarBombState,
  CarCameraMode,
  CarChaosKnockoutIntervalSec,
  CarChaosRaceFormat,
  CarConfig,
  CarItemBoxState,
  CarModelId,
  CarPowerupKind,
  CarProjectileKind,
  CarProjectileState,
  CarShockwaveState,
  CarStandingEntry,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  DEFAULT_CARCHAOS_SETTINGS,
  DEFAULT_HIDESEEK_SETTINGS,
  DEFAULT_INFECTION_SETTINGS,
  GameEvent,
  GameMode,
  GraphicsQuality,
  MatchSnapshot,
  PlayerInput,
  PlayerInputStep,
  PlayerSimState,
  TEAM_META,
  WorldId,
  getCarPhysicsSpec,
  normalizeCarConfig,
} from '../shared/types.ts';
import { soundEngine } from './audio.ts';
import {
  BabylonAnimalRig,
  buildBabylonAnimalRig,
  preloadAnimalGlb,
  updateBabylonAnimalPose,
} from './babylonAnimalCharacter.ts';
import { BabylonCarRig, buildBabylonCarRig } from './babylonCarRig.ts';
import {
  createCarContactShadowMaterial,
  createCarContactShadowMesh,
  updateCarContactShadowSize,
} from './carShadow.ts';
import { BabylonTrackWorldBuilder as BabylonCircuitWorldBuilder } from './babylonTrackWorld.ts';
import { BabylonComplexWorldBuilder } from './babylonComplexWorld.ts';
import { BabylonLabWorldBuilder } from './babylonLabWorld.ts';
import { BabylonWorldBuilder } from './babylonWorlds.ts';
import {
  detectSoftwareGlCached,
  getMaxDprForQuality,
  isMobileDevice,
} from './qualityDetect.ts';

export interface EngineCallbacks {
  onSceneReady?: () => void;
  onLoadProgress?: (progress: number) => void;
  onHudUpdate?: (snapshot: MatchSnapshot, localPlayerId: string) => void;
  onLocalFinish?: (snapshot: MatchSnapshot) => void;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngleRad(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function makeContactShadowTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('contact_shadow_tex', { width: 128, height: 128 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(5, 8, 16, 0.72)');
  grad.addColorStop(0.65, 'rgba(5, 8, 16, 0.28)');
  grad.addColorStop(1, 'rgba(5, 8, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

interface PooledParticle {
  mesh: Mesh;
  vel: Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

type ExplosionVariant = 'missile' | 'bomb' | 'explode' | 'lightning' | 'collision';

interface PooledExplosion {
  core: Mesh;
  outer: Mesh;
  ring: Mesh;
  coreMat: StandardMaterial;
  outerMat: StandardMaterial;
  ringMat: StandardMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
  active: boolean;
}

interface BotNavState {
  targetWpIdx: number;
  stuckTimer: number;
  lastX: number;
  lastZ: number;
  wanderTimer: number;
  targetSpotId?: string;
}

const HOOD_CAM_MOUNTS: Record<
  CarModelId,
  { z: number; y: number; lookAhead: number; lookDropY: number }
> = {
  race: { z: 0.30, y: 0.72, lookAhead: 12, lookDropY: 2.05 },
  race_future: { z: 0.46, y: 0.84, lookAhead: 12, lookDropY: 2.05 },
  vortex_gt: { z: 0.46, y: 0.84, lookAhead: 12, lookDropY: 2.05 },
  hyperion_x: { z: 0.42, y: 0.92, lookAhead: 12, lookDropY: 2.05 },
  hover_delorean: { z: 0.46, y: 0.84, lookAhead: 12, lookDropY: 2.05 },
  sedan_sports: { z: 0.42, y: 0.90, lookAhead: 12, lookDropY: 2.05 },
  hatchback_sports: { z: 0.42, y: 0.98, lookAhead: 12, lookDropY: 2.05 },
  police: { z: 0.40, y: 0.98, lookAhead: 12, lookDropY: 2.05 },
  suv: { z: 0.48, y: 1.24, lookAhead: 12, lookDropY: 2.15 },
  truck: { z: 0.38, y: 1.54, lookAhead: 12, lookDropY: 2.25 },
  kart: { z: 0.36, y: 0.80, lookAhead: 12, lookDropY: 2.05 },
};

export class GameEngine {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private engine: Engine;
  private scene: Scene;
  private camera: FreeCamera;
  private hemiLight: HemisphericLight;
  private keyLight: DirectionalLight;
  private rimLight: DirectionalLight;
  private shadowGen: ShadowGenerator | null = null;
  private isSoftwareGl: boolean;
  private worldBuilder: BabylonWorldBuilder;
  private labBuilder: BabylonLabWorldBuilder;
  private complexBuilder: BabylonComplexWorldBuilder;
  private circuitBuilder: BabylonCircuitWorldBuilder;
  private characterRigs: Map<string, { rig: BabylonAnimalRig; shadow: Mesh }> = new Map();
  private carRigs: Map<
    string,
    {
      rig: BabylonCarRig;
      shadow: Mesh;
      configKey: string;
      rawCarRef?: CarConfig;
      skinId?: string;
      skinColor?: string;
      normalizedCfg: CarConfig;
      wasGrounded?: boolean;
      lastTrackIdx?: number;
      lastOnShortcut?: boolean;
    }
  > = new Map();
  private contactShadowMat: StandardMaterial;
  private carContactShadowWheelMat: StandardMaterial;
  private carContactShadowHoverMat: StandardMaterial;
  private particlePool: PooledParticle[] = [];
  private particleCursor = 0;
  private particleMats: Map<string, StandardMaterial> = new Map();
  private explosionPool: PooledExplosion[] = [];
  private explosionCursor = 0;
  private prevCarSpeeds: Map<string, number> = new Map();

  private cachedCarCosmetics: Map<string, { carConfig: CarConfig; skin: CharacterSkin }> = new Map();

  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private stepSoundAcc = 0;
  private softTimerId = 0;

  private localSim: PhysicsWorld | null = null;
  private infectionSim: InfectionWorld | null = null;
  private hideSeekSim: HideSeekWorld | null = null;
  private carChaosSim: CarChaosWorld | null = null;
  private carBotIds: string[] = [];
  private botNav: Map<string, BotNavState> = new Map();
  private activeWorldId: WorldId = 'complex';
  private soloWithCPU = false;
  private latestServerSnap: MatchSnapshot | null = null;
  private lastServerSnapTime = 0;
  private localPlayerId = '';
  private spectateIndex = 0;
  private quality: GraphicsQuality = 'medium';
  private callbacks: EngineCallbacks = {};

  // Multiplayer CarChaos netcode: client-side prediction + server reconciliation (predictor),
  // entity interpolation of remote cars/projectiles on the sim timeline (netInterp)
  private predictor = new CarPredictor();
  private netInterp = new SnapshotInterpolator();
  private lastServerTick = 0;
  private latestNetFrame: NetFrame | null = null;
  private lastNetFrameMs = 0;
  private slotToPlayerId = new Map<number, string>();
  private playerIdToSlot = new Map<string, number>();
  private stepsSinceSend = 0;
  private lastHeartbeatMs = 0;
  private pendingUseItemEdge = false;
  private pendingUseItem2Edge = false;
  private inputSeqCounter = 0;
  private prevSentUseItem = false;
  private prevSentUseItem2 = false;
  private pendingNetUseItem = false;
  private pendingNetUseItem2 = false;
  private prevSentMoveX = 0;
  private prevSentMoveZ = 0;
  private get localCarPred() {
    return this.predictor.state;
  }
  private localColFxCooldown: Map<string, number> = new Map();
  private cachedItemBoxes: CarItemBoxState[] = [];
  private cachedStandings: CarStandingEntry[] = [];
  private cachedIntroOrderIds: string[] = [];
  private optimisticBoxes: Map<string, { slot: 1 | 2; kind: CarPowerupKind; expiresAt: number }> =
    new Map();
  private optimisticConsumedSlots: Map<1 | 2, { consumedKind: CarPowerupKind; expiresAt: number }> =
    new Map();
  private optimisticMissiles: Array<{
    id: string;
    kind: CarProjectileKind;
    ownerId: string;
    targetId: string | null;
    pos: { x: number; y: number; z: number };
    yaw: number;
    speed: number;
    life: number;
    onShortcut: boolean;
    sampleHint: number;
    expiresAt: number;
  }> = [];
  private optimisticShockwaves: Array<{
    id: string;
    ownerId: string;
    radius: number;
    maxRadius: number;
    life: number;
    maxLife: number;
    expiresAt: number;
  }> = [];
  private optimisticBombs: Array<{
    id: string;
    kind: CarBombKind;
    ownerId: string;
    pos: { x: number; y: number; z: number };
    armTimer: number;
    expiresAt: number;
  }> = [];
  private knownLocalProjIds: Set<string> = new Set();
  private knownLocalBombIds: Set<string> = new Set();
  private knownLocalSwIds: Set<string> = new Set();
  private optimisticSeq = 1;
  private lastOptBoxTime = 0;
  private lastOptMissileTime = 0;
  private lastOptHazardTime = 0;
  private lastOptShockwaveTime = 0;
  private lastOptTurboTime = 0;
  private lastOptRepairTime = 0;
  private lastOptShieldTime = 0;
  private lastOptUseSlot1Time = 0;
  private lastOptUseSlot2Time = 0;
  private measuredRttMs = 45;
  private lastHudCountdown = -1;
  private lastHudIntroActive = false;
  private localHitPulseUntil = 0;
  private carCamHitShake = 0;

  public input: PlayerInput = {
    seq: 0,
    moveX: 0,
    moveZ: 0,
    cameraYaw: 0,
    jump: false,
    roll: false,
    grab: false,
    infect: false,
    knife: false,
    interact: false,
    capture: false,
    hide: false,
    exitHide: false,
    drift: false,
    useItem: false,
    useItem2: false,
  };
  public cameraPitch = 0.96;
  public carCamUserYaw = 0;
  public carCamUserPitch = 0;
  public carCamOrbitKeyDir = 0;
  private carCamYawSmooth = Math.PI;
  private carCamUserYawSmooth = 0;
  private carCamUserPitchSmooth = 0;
  private carCamScale = 0.8;
  private carCamMode: CarCameraMode = 'chase';
  private cameraPosSmooth = new Vector3(0, 12, 10);
  private cameraLookSmooth = new Vector3(0, 1.0, 0);
  private hudThrottle = 0;
  private onSendInput?: (inp: PlayerInput) => void;
  private inputSendAcc = 0;
  private finishedEmitted = false;

  // Synchronized 3D cinematic intro animation state (visual-only, zero physics impact)
  private introAnimSec = 0;
  private introApproachTriggered = new Set<number>();
  private introBrakeTriggered = new Set<number>();
  private introLastShotKey = '';
  private introFinalCamSeeded = false;
  private introFogSaved = false;
  private introBaseFogStart = 0;
  private introBaseFogEnd = 0;
  private introBaseFogDensity = 0;
  private lastCountdownSpoken = -1;
  private lastMatchStatus: MatchSnapshot['status'] | null = null;
  private lastHudStatus: MatchSnapshot['status'] | null = null;
  private celebratedFinishIds: Set<string> = new Set();
  private localFinishCinematicTimer = 0;
  private finishCamPhase: 'none' | 'arrival' | 'spectate' = 'none';
  private sceneReady = false;
  private firstReadyFrame = false;
  private prewarmToken = 0;
  private loadingStageReadyFlag = false;
  private loadingStageReadyResolvers: Array<() => void> = [];

  constructor(
    container: HTMLElement,
    quality: GraphicsQuality,
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.quality = quality;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGlCached();

    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.outline = 'none';
    this.canvas.tabIndex = -1;
    this.container.appendChild(this.canvas);

    this.engine = new Engine(this.canvas, !this.isSoftwareGl, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance',
    });

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.skipPointerMovePicking = true;
    this.scene.constantlyUpdateMeshUnderPointer = false;
    this.scene.clearColor = new Color4(0.04, 0.06, 0.11, 1);

    this.camera = new FreeCamera('race_cam', new Vector3(0, 12, 10), this.scene);
    this.updateCameraProjection();
    this.camera.minZ = 0.15;
    this.camera.maxZ = 750;
    this.camera.setTarget(new Vector3(0, 1.0, 0));

    this.hemiLight = new HemisphericLight('sky_hemi', new Vector3(0, 1, 0), this.scene);
    this.hemiLight.intensity = 0.9;
    this.hemiLight.diffuse = Color3.FromHexString('#F0F9FF');
    this.hemiLight.groundColor = Color3.FromHexString('#334155');

    this.keyLight = new DirectionalLight('sun_key', new Vector3(-0.35, -0.88, -0.32), this.scene);
    this.keyLight.position = new Vector3(16, 28, 18);
    this.keyLight.intensity = 1.65;
    this.keyLight.diffuse = Color3.FromHexString('#FFFBEB');
    this.keyLight.shadowMinZ = 1;
    this.keyLight.shadowMaxZ = 110;
    this.keyLight.shadowOrthoScale = 0.25;

    this.rimLight = new DirectionalLight('sky_rim', new Vector3(0.5, -0.4, 0.7), this.scene);
    this.rimLight.intensity = 0.55;
    this.rimLight.diffuse = Color3.FromHexString('#7DD3FC');

    const shadowTex = makeContactShadowTexture(this.scene);
    this.contactShadowMat = new StandardMaterial('contact_shadow_mat', this.scene);
    this.contactShadowMat.diffuseTexture = shadowTex;
    this.contactShadowMat.opacityTexture = shadowTex;
    this.contactShadowMat.disableLighting = true;
    this.contactShadowMat.useAlphaFromDiffuseTexture = true;
    this.carContactShadowWheelMat = createCarContactShadowMaterial(
      this.scene,
      'car_contact_shadow_wheel_mat',
      { variant: 'wheel', freeze: true },
    );
    this.carContactShadowHoverMat = createCarContactShadowMaterial(
      this.scene,
      'car_contact_shadow_hover_mat',
      { variant: 'hover', freeze: true },
    );

    this.worldBuilder = new BabylonWorldBuilder();
    this.labBuilder = new BabylonLabWorldBuilder();
    this.complexBuilder = new BabylonComplexWorldBuilder();
    this.circuitBuilder = new BabylonCircuitWorldBuilder();
    this.initParticlePool();
    this.initExplosionPool();
    this.applyQualitySettings(quality);

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
    });
    window.addEventListener('resize', this.handleResize);
    this.startLoop();
  }

  public isInfectionActive(): boolean {
    return this.activeWorldId === 'lab' || Boolean(this.infectionSim) || Boolean(this.latestServerSnap?.infection);
  }

  public isHideSeekActive(): boolean {
    return (
      this.activeWorldId === 'complex' ||
      Boolean(this.hideSeekSim) ||
      Boolean(this.latestServerSnap?.hideSeek)
    );
  }

  public isCarChaosActive(): boolean {
    return (
      this.activeWorldId === 'circuit' ||
      Boolean(this.carChaosSim) ||
      Boolean(this.latestServerSnap?.carChaos)
    );
  }

  public cycleSpectateTarget(dir: 1 | -1 = 1): void {
    this.spectateIndex += dir;
  }

  public getCarFinishCamPhase(): 'none' | 'arrival' | 'spectate' {
    return this.finishCamPhase;
  }

  public getCarSpectateTarget(snap: MatchSnapshot | null): PlayerSimState | null {
    if (!snap?.carChaos || this.finishCamPhase !== 'spectate') return null;
    const unfinished = snap.players.filter(
      (pl) => !pl.finished && !pl.carEliminated && pl.playerId !== this.localPlayerId,
    );
    if (unfinished.length === 0) return null;
    const idx = ((this.spectateIndex % unfinished.length) + unfinished.length) % unfinished.length;
    return unfinished[idx] || null;
  }

  public resetCarCamera(): void {
    this.carCamUserYaw = 0;
    this.carCamUserPitch = 0;
  }

  public setCarCameraScale(scale: number): number {
    const clamped = Number.isFinite(scale) ? Math.min(1.4, Math.max(0.65, scale)) : 0.8;
    this.carCamScale = Math.round(clamped * 100) / 100;
    return this.carCamScale;
  }

  public getCarCameraScale(): number {
    return this.carCamScale;
  }

  public setCarCameraMode(mode: CarCameraMode): CarCameraMode {
    this.carCamMode = mode === 'hood' ? 'hood' : 'chase';
    return this.carCamMode;
  }

  public getCarCameraMode(): CarCameraMode {
    return this.carCamMode;
  }

  public cycleCarCameraZoom(): { mode: CarCameraMode; scale: number; label: string } {
    if (this.carCamMode === 'hood') {
      this.carCamMode = 'chase';
      this.carCamScale = 0.65;
    } else if (this.carCamScale < 0.72) {
      this.carCamMode = 'chase';
      this.carCamScale = 0.8;
    } else if (this.carCamScale < 1.08) {
      this.carCamMode = 'chase';
      this.carCamScale = 1.28;
    } else {
      this.carCamMode = 'hood';
    }
    return {
      mode: this.carCamMode,
      scale: this.carCamScale,
      label: this.getCarCameraZoomLabel(),
    };
  }

  public getCarCameraZoomLabel(): string {
    if (this.carCamMode === 'hood') return 'Cofano';
    const s = this.carCamScale;
    if (Math.abs(s - 0.65) <= 0.04) return 'Vicina';
    if (Math.abs(s - 0.8) <= 0.04) return 'Normale';
    if (Math.abs(s - 1.28) <= 0.04) return 'Ampia';
    return `${Math.round(s * 100)}%`;
  }

  public isCarCameraOrbited(): boolean {
    return (
      Math.abs(Math.sin(this.carCamUserYaw * 0.5)) > 0.03 ||
      Math.abs(this.carCamUserPitch) > 0.04
    );
  }

  public applyQualitySettings(q: GraphicsQuality): void {
    this.quality = q;
    if (this.isSoftwareGl) {
      this.engine.setHardwareScalingLevel(1.25);
      if (this.shadowGen) {
        this.shadowGen.dispose();
        this.shadowGen = null;
      }
      return;
    }
    const maxDpr = getMaxDprForQuality(q);
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.engine.setHardwareScalingLevel(1 / Math.max(0.75, dpr));

    if (this.activeWorldId === 'complex') {
      if (this.shadowGen) {
        this.shadowGen.dispose();
        this.shadowGen = null;
      }
      return;
    }

    if (this.activeWorldId === 'circuit') {
      // Lock a crisp 42m x 42m shadow frustum centered on the active car rather than stretching across all cars on the 1,500m track
      this.keyLight.autoUpdateExtends = false;
      this.keyLight.shadowFrustumSize = 42;
      this.keyLight.shadowOrthoScale = 0;
      this.keyLight.shadowMinZ = 6;
      this.keyLight.shadowMaxZ = 88;
    } else {
      this.keyLight.autoUpdateExtends = true;
      this.keyLight.shadowFrustumSize = 0;
      this.keyLight.shadowOrthoScale = 0.25;
      this.keyLight.shadowMinZ = 1;
      this.keyLight.shadowMaxZ = 110;
    }

    const useShadowMap = q === 'high' || (q === 'medium' && !isMobileDevice());
    if (!useShadowMap) {
      if (this.shadowGen) {
        this.shadowGen.dispose();
        this.shadowGen = null;
      }
    } else {
      const targetSize =
        this.activeWorldId === 'circuit'
          ? 1024
          : q === 'high'
            ? isMobileDevice()
              ? 1024
              : 2048
            : 1024;
      if (this.shadowGen && this.shadowGen.getShadowMap()?.getSize().width !== targetSize) {
        this.shadowGen.dispose();
        this.shadowGen = null;
      }
      if (!this.shadowGen) {
        this.shadowGen = new ShadowGenerator(targetSize, this.keyLight);
      }
      if (this.activeWorldId === 'circuit') {
        // Hardware 2x2 PCF filtering keeps car + wheel shadow edges smooth at high speed with minimal cost
        this.shadowGen.usePoissonSampling = false;
        this.shadowGen.usePercentageCloserFiltering = true;
        this.shadowGen.filteringQuality = ShadowGenerator.QUALITY_LOW;
        this.shadowGen.bias = 0.0006;
        this.shadowGen.normalBias = 0.015;
      } else {
        this.shadowGen.usePercentageCloserFiltering = q === 'high' && !isMobileDevice();
        this.shadowGen.bias = 0.0008;
        this.shadowGen.normalBias = 0.01;
      }
    }
  }

  private updateCircuitKeyLight(focusX: number, focusY: number, focusZ: number): void {
    // Snap focus target to a 0.25m grid to prevent directional shadow edge shimmer
    const sx = Math.round(focusX * 4) * 0.25;
    const sy = Math.round(focusY * 4) * 0.25;
    const sz = Math.round(focusZ * 4) * 0.25;
    // Offset along -keyLight.direction (0.35, 0.88, 0.32) * 42 so focus lies at depth = 42m inside [6, 88]
    this.keyLight.position.set(sx + 14.7, sy + 36.96, sz + 13.44);
  }

  private updateCarContactShadow(
    entry: {
      rig: BabylonCarRig;
      shadow: Mesh;
      normalizedCfg: CarConfig;
      lastTrackIdx?: number;
      lastOnShortcut?: boolean;
    },
    isGrounded: boolean,
    pitch: number,
  ): void {
    const rx = entry.rig.root.position.x;
    const ry = entry.rig.root.position.y;
    const rz = entry.rig.root.position.z;
    const carYaw = entry.rig.root.rotation.y;

    const proj = projectToCircuit(rx, rz, entry.lastOnShortcut ?? false, entry.lastTrackIdx);
    entry.lastTrackIdx = proj.sample.idx;
    entry.lastOnShortcut = proj.onShortcut;

    const roadY = proj.groundY;
    const dirX = proj.sample.dir.x;
    const dirZ = proj.sample.dir.z;
    const slopeY = proj.sample.slopeY;

    // Road upward surface normal along track direction
    const nLen = Math.hypot(-slopeY * dirX, 1, -slopeY * dirZ);
    const nx = (-slopeY * dirX) / nLen;
    const ny = 1 / nLen;
    const nz = (-slopeY * dirZ) / nLen;

    const sinY = Math.sin(carYaw);
    const cosY = Math.cos(carYaw);
    const dotFwd = nx * sinY + nz * cosY;
    const dotSide = nx * cosY - nz * sinY;

    const onRampDeck = isGrounded && ry - 0.08 > roadY + 0.22;
    const shadowPitch = onRampDeck
      ? Math.max(-0.34, Math.min(0.34, pitch))
      : Math.atan2(dotFwd, ny);
    const shadowRoll = onRampDeck ? 0 : -Math.atan2(dotSide, ny);

    const surfaceY = isGrounded ? ry - 0.08 : Math.min(ry - 0.05, roadY);
    const jumpHeight = isGrounded ? 0 : Math.max(0, ry - 0.08 - surfaceY);

    entry.shadow.position.set(rx, surfaceY + 0.015, rz);
    entry.shadow.rotation.set(shadowPitch, carYaw, shadowRoll);

    const fade = Math.max(0, 1 - jumpHeight / 4.2);
    const vis = fade * fade;
    entry.shadow.isVisible = vis > 0.02;
    entry.shadow.visibility = vis;
    const spread = 1 + Math.min(0.45, jumpHeight * 0.11);
    updateCarContactShadowSize(entry.shadow, entry.normalizedCfg.modelId, 1, spread);
  }

  private localBotDifficulty: BotDifficulty = 'medium';

  public startLocalTraining(
    worldId: WorldId,
    mode: GameMode,
    playerId: string,
    username: string,
    skin: CharacterSkin,
    carConfig?: CarConfig,
    botCount = 8,
    botDifficulty: BotDifficulty = 'medium',
    raceFormat: CarChaosRaceFormat = 'standard',
    knockoutIntervalSec: CarChaosKnockoutIntervalSec = 20,
  ): void {
    this.clearMatch();
    this.activeWorldId = worldId;
    this.localPlayerId = playerId;
    this.localBotDifficulty = botDifficulty;
    this.finishedEmitted = false;
    this.onSendInput = undefined;
    this.spectateIndex = 0;

    if (worldId === 'circuit' || mode === 'carchaos') {
      this.activeWorldId = 'circuit';
      this.cameraPitch = 0.28;
      this.input.cameraYaw = 0;
      this.carCamYawSmooth = Math.PI;
      this.carCamUserYaw = 0;
      this.carCamUserPitch = 0;
      this.carCamUserYawSmooth = 0;
      this.carCamUserPitchSmooth = 0;
      this.carCamOrbitKeyDir = 0;
      this.camera.upVector = new Vector3(0, 1, 0);
      this.applyQualitySettings(this.quality);
      this.updateCameraProjection();

      const isNoBotsSolo = mode === 'solo_no_bots' || mode === 'timetrial';
      const botPool = ANIMAL_CHARACTERS.filter((a) => a.id !== skin.characterId);
      const botPresetsByModel: Record<
        CarModelId,
        { name: string; car: Partial<CarConfig> }
      > = {
        kart: {
          name: 'MiniKart',
          car: { bodyColor: '#EC4899', wheelId: 'default', rimColor: '#FFFFFF', spoilerId: 'none', decalId: 'stripes', trailId: 'smoke' },
        },
        hatchback_sports: {
          name: 'SprintFox',
          car: { bodyColor: '#22C55E', wheelId: 'default', rimColor: '#0F172A', spoilerId: 'street', decalId: 'stripes', trailId: 'smoke' },
        },
        suv: {
          name: 'Dune4x4',
          car: { bodyColor: '#3B82F6', wheelId: 'offroad_spike', rimColor: '#FACC15', spoilerId: 'none', decalId: 'star', trailId: 'smoke' },
        },
        sedan_sports: {
          name: 'TurboMax',
          car: { bodyColor: '#F59E0B', wheelId: 'default', rimColor: '#0F172A', spoilerId: 'street', decalId: 'stripes', trailId: 'fire' },
        },
        truck: {
          name: 'BajaRex',
          car: { bodyColor: '#22C55E', wheelId: 'offroad_spike', rimColor: '#FACC15', spoilerId: 'none', decalId: 'flames', trailId: 'smoke' },
        },
        race: {
          name: 'CyberDrift',
          car: { bodyColor: '#EF4444', wheelId: 'racing', rimColor: '#FFFFFF', spoilerId: 'f1_triplane', decalId: 'carbon_stripe', trailId: 'sonic_boom' },
        },
        police: {
          name: 'Veloce99',
          car: { bodyColor: '#2563EB', wheelId: 'dark', rimColor: '#FACC15', spoilerId: 'gt_wing', decalId: 'star', trailId: 'nitro_blue' },
        },
        race_future: {
          name: 'NitroApex',
          car: { bodyColor: '#8B5CF6', wheelId: 'future', rimColor: '#22D3EE', spoilerId: 'cyber_wing', decalId: 'cyber_grid', trailId: 'plasma_violet' },
        },
        vortex_gt: {
          name: 'Blitz',
          car: { bodyColor: '#06B6D4', wheelId: 'holo_ring', rimColor: '#FFFFFF', spoilerId: 'vortex_blades', decalId: 'circuit_pulse', trailId: 'hyper_warp' },
        },
        hyperion_x: {
          name: 'Hyperion',
          car: { bodyColor: '#EC4899', wheelId: 'aero_disc', rimColor: '#38BDF8', spoilerId: 'plasma_arch', decalId: 'zodiac_apex', trailId: 'sakura_neon' },
        },
        hover_delorean: {
          name: 'DocFlux',
          car: { bodyColor: '#38BDF8', wheelId: 'racing', rimColor: '#FFFFFF', spoilerId: 'jet_thrusters', decalId: 'phoenix', trailId: 'void_lightning' },
        },
      };
      const botExtraNames = ['DriftKing', 'NovaDash', 'ViperX', 'ApexVolt', 'Rumble', 'Sparky', 'Comet', 'Titan'];
      const clampedBots = isNoBotsSolo ? 0 : Math.max(1, Math.min(8, Math.round(botCount)));
      const usedNames = new Set<string>();
      const botCars = Array.from({ length: clampedBots }, (_, idx) => {
        const modelId = getBotCarModelForDifficulty(idx, botDifficulty);
        const preset = botPresetsByModel[modelId];
        const baseName = usedNames.has(preset.name)
          ? botExtraNames[idx % botExtraNames.length]
          : preset.name;
        usedNames.add(baseName);
        return {
          name: baseName,
          car: {
            ...preset.car,
            modelId,
          },
        };
      });
      const racers = [
        { playerId, username, skin, carConfig: normalizeCarConfig(carConfig || DEFAULT_CAR_CONFIG) },
        ...botCars.map((b, idx) => {
          const animalDef = botPool[idx % Math.max(1, botPool.length)] || ANIMAL_CHARACTERS[idx % ANIMAL_CHARACTERS.length];
          return {
            playerId: `carbot_${idx}`,
            username: b.name,
            skin: { characterId: animalDef.id, bodyColor: animalDef.accentColor },
            carConfig: normalizeCarConfig(b.car),
          };
        }),
      ];
      this.carBotIds = botCars.map((_, idx) => `carbot_${idx}`);
      this.carChaosSim = new CarChaosWorld(racers, {
        ...DEFAULT_CARCHAOS_SETTINGS,
        trackId: getPreferredCircuitTrack(),
        botCount: clampedBots,
        botDifficulty,
        raceFormat: clampedBots > 0 ? raceFormat : 'standard',
        knockoutIntervalSec,
      });
      soundEngine.stopMusic();
      void this.prepareMatchSceneAsync('circuit');
      return;
    }

    if (worldId === 'complex' || mode === 'hideseek') {
      this.activeWorldId = 'complex';
      this.cameraPitch = Math.PI / 2;
      this.input.cameraYaw = 0;
      this.camera.upVector = new Vector3(0, 0, -1);
      this.applyQualitySettings(this.quality);
      this.updateCameraProjection();

      const botPool = ANIMAL_CHARACTERS.filter((a) => a.id !== skin.characterId).slice(0, 5);
      const players = [
        { playerId, username, skin },
        ...botPool.map((a, idx) => ({
          playerId: `bot_${idx}`,
          username: a.name.split(' ')[0],
          skin: { characterId: a.id, bodyColor: a.accentColor },
        })),
      ];

      this.hideSeekSim = new HideSeekWorld(players, DEFAULT_HIDESEEK_SETTINGS);
      for (const p of players) {
        this.botNav.set(p.playerId, {
          targetWpIdx: Math.floor(Math.random() * COMPLEX_BOT_WAYPOINTS.length),
          stuckTimer: 0,
          lastX: 0,
          lastZ: 0,
          wanderTimer: 0,
        });
      }
      soundEngine.stopMusic();
      void this.prepareMatchSceneAsync('complex');
      return;
    }

    if (worldId === 'lab' || mode === 'infection') {
      this.activeWorldId = 'lab';
      this.cameraPitch = 0.94;
      this.input.cameraYaw = 0;
      this.camera.upVector = new Vector3(0, 1, 0);
      this.applyQualitySettings(this.quality);
      this.updateCameraProjection();

      const botPool = ANIMAL_CHARACTERS.filter((a) => a.id !== skin.characterId).slice(0, 5);
      const players = [
        { playerId, username, skin },
        ...botPool.map((a, idx) => ({
          playerId: `bot_${idx}`,
          username: a.name.split(' ')[0],
          skin: { characterId: a.id, bodyColor: a.accentColor },
        })),
      ];

      this.infectionSim = new InfectionWorld(players, DEFAULT_INFECTION_SETTINGS);
      for (const p of players) {
        this.botNav.set(p.playerId, {
          targetWpIdx: Math.floor(Math.random() * LAB_BOT_WAYPOINTS.length),
          stuckTimer: 0,
          lastX: 0,
          lastZ: 0,
          wanderTimer: 0,
        });
      }
      soundEngine.stopMusic();
      void this.prepareMatchSceneAsync('lab');
      return;
    }

    this.camera.upVector = new Vector3(0, 1, 0);
    this.applyQualitySettings(this.quality);
    this.updateCameraProjection();
    this.cameraPitch = 0.42;
    this.soloWithCPU = mode === 'solo_race';

    const players: PlayerInitConfig[] = [
      { playerId, username, teamId: 0, slotIndex: 0, skin },
    ];

    if (mode !== 'training') {
      const partnerSkin: CharacterSkin = {
        characterId: skin.characterId === 'panda' ? 'fox' : 'panda',
        bodyColor: '#06B6D4',
      };
      players.push({
        playerId: `${playerId}_partner`,
        username: 'Compagno CPU',
        teamId: 0,
        slotIndex: 1,
        skin: partnerSkin,
      });
    }

    if (mode === 'solo_race') {
      players.push(
        {
          playerId: 'cpu_b1',
          username: 'Coniglio CPU',
          teamId: 1,
          slotIndex: 0,
          skin: { characterId: 'bunny', bodyColor: '#EC4899' },
        },
        {
          playerId: 'cpu_b2',
          username: 'Gatto CPU',
          teamId: 1,
          slotIndex: 1,
          skin: { characterId: 'cat', bodyColor: '#F59E0B' },
        },
        {
          playerId: 'cpu_c1',
          username: 'Leone CPU',
          teamId: 2,
          slotIndex: 0,
          skin: { characterId: 'lion', bodyColor: '#EAB308' },
        },
        {
          playerId: 'cpu_c2',
          username: 'Pinguino CPU',
          teamId: 2,
          slotIndex: 1,
          skin: { characterId: 'penguin', bodyColor: '#06B6D4' },
        },
      );
    }

    this.localSim = new PhysicsWorld(worldId, mode, players);
    soundEngine.stopMusic();
    void this.prepareMatchSceneAsync(worldId);
  }

  public skipCarChaosIntro(): void {
    if (!this.carChaosSim || this.carChaosSim.status !== 'intro') return;
    this.carChaosSim.skipIntro();
    this.introAnimSec = this.carChaosSim.introDurationMs / 1000;
    const snap = this.carChaosSim.getSnapshot(this.localPlayerId);
    this.lastHudStatus = snap.status;
    for (const p of snap.players) {
      const entry = this.carRigs.get(p.playerId);
      if (entry) {
        entry.rig.root.setEnabled(true);
        entry.rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
        entry.rig.root.rotation.y = p.yaw;
        this.updateCarContactShadow(entry, p.grounded, p.carPitch ?? 0);
      }
    }
    this.restoreIntroFog();
    const localPl = snap.players.find((pl) => pl.playerId === this.localPlayerId) || snap.players[0];
    if (localPl) {
      this.carCamYawSmooth = localPl.yaw;
      this.introFinalCamSeeded = true;
    }
    this.callbacks.onHudUpdate?.(snap, this.localPlayerId);
  }

  private restoreIntroFog(): void {
    if (!this.introFogSaved) return;
    this.scene.fogStart = this.introBaseFogStart;
    this.scene.fogEnd = this.introBaseFogEnd;
    this.scene.fogDensity = this.introBaseFogDensity;
    this.introFogSaved = false;
  }

  public startMultiplayerMatch(
    initialSnapshot: MatchSnapshot,
    localPlayerId: string,
    sendInput: (inp: PlayerInput) => void,
  ): void {
    this.clearMatch();
    this.activeWorldId = initialSnapshot.worldId;
    this.localSim = null;
    this.infectionSim = null;
    this.hideSeekSim = null;
    this.carChaosSim = null;
    this.carBotIds = [];
    this.soloWithCPU = false;
    this.localPlayerId = localPlayerId;
    const initTime = performance.now();
    this.latestServerSnap = initialSnapshot;
    this.lastServerSnapTime = initTime;
    this.lastServerTick = initialSnapshot.tick;
    this.netInterp.reset();
    this.predictor.deactivate();
    this.latestNetFrame = null;
    this.lastNetFrameMs = 0;
    this.slotToPlayerId.clear();
    this.playerIdToSlot.clear();
    this.rebuildSlotMap(initialSnapshot);
    this.cacheCosmeticsFromSnap(initialSnapshot);
    if (initialSnapshot.carChaos) {
      if (initialSnapshot.carChaos.itemBoxes.length > 0) {
        this.cachedItemBoxes = initialSnapshot.carChaos.itemBoxes;
      }
      if (initialSnapshot.carChaos.standings.length > 0) {
        this.cachedStandings = initialSnapshot.carChaos.standings;
      }
    }
    this.onSendInput = sendInput;
    this.finishedEmitted = false;
    this.spectateIndex = 0;

    if (initialSnapshot.worldId === 'circuit' || initialSnapshot.mode === 'carchaos') {
      this.cameraPitch = 0.28;
      this.input.cameraYaw = 0;
      this.carCamYawSmooth = Math.PI;
      this.carCamUserYaw = 0;
      this.carCamUserPitch = 0;
      this.carCamUserYawSmooth = 0;
      this.carCamUserPitchSmooth = 0;
      this.carCamOrbitKeyDir = 0;
      this.camera.upVector = new Vector3(0, 1, 0);
    } else if (initialSnapshot.worldId === 'complex' || initialSnapshot.mode === 'hideseek') {
      this.cameraPitch = Math.PI / 2;
      this.input.cameraYaw = 0;
      this.camera.upVector = new Vector3(0, 0, -1);
    } else if (initialSnapshot.worldId === 'lab' || initialSnapshot.mode === 'infection') {
      this.cameraPitch = 0.94;
      this.input.cameraYaw = 0;
      this.camera.upVector = new Vector3(0, 1, 0);
    } else {
      this.cameraPitch = 0.42;
      this.camera.upVector = new Vector3(0, 1, 0);
    }

    this.applyQualitySettings(this.quality);
    this.updateCameraProjection();
    soundEngine.stopMusic();
    void this.prepareMatchSceneAsync(initialSnapshot.worldId);
  }

  private cacheCosmeticsFromSnap(snap: MatchSnapshot): void {
    for (const p of snap.players) {
      if (p.carConfig) {
        const prev = this.cachedCarCosmetics.get(p.playerId);
        if (!prev || prev.carConfig !== p.carConfig || prev.skin !== p.skin) {
          this.cachedCarCosmetics.set(p.playerId, {
            carConfig: p.carConfig,
            skin: p.skin,
          });
        }
      }
    }
  }

  private enrichSnapForHud(snap: MatchSnapshot): MatchSnapshot {
    if (this.carChaosSim || !snap.carChaos || this.cachedCarCosmetics.size === 0) {
      return snap;
    }
    let changed = false;
    const players = snap.players.map((pl) => {
      if (pl.carConfig) return pl;
      const cached = this.cachedCarCosmetics.get(pl.playerId);
      if (!cached) return pl;
      changed = true;
      return { ...pl, carConfig: cached.carConfig, skin: pl.skin || cached.skin };
    });
    return changed ? { ...snap, players } : snap;
  }

  private getCachedModelId(player: PlayerSimState): CarConfig['modelId'] {
    return (
      this.carRigs.get(player.playerId)?.normalizedCfg.modelId ||
      this.cachedCarCosmetics.get(player.playerId)?.carConfig.modelId ||
      player.carConfig?.modelId ||
      DEFAULT_CAR_CONFIG.modelId
    );
  }

  private hydrateCompactCarChaos(snap: MatchSnapshot): MatchSnapshot {
    if (this.carChaosSim || !snap.carChaos) return snap;
    const cc = snap.carChaos;
    let itemBoxes = cc.itemBoxes;
    let standings = cc.standings;
    let changed = false;

    if (itemBoxes.length > 0) {
      this.cachedItemBoxes = itemBoxes;
    } else if (this.cachedItemBoxes.length > 0) {
      itemBoxes = this.cachedItemBoxes;
      changed = true;
    }

    if (standings.length > 0) {
      this.cachedStandings = standings;
    } else if (this.cachedStandings.length > 0) {
      standings = this.cachedStandings;
      changed = true;
    }

    if (!changed) return snap;
    return {
      ...snap,
      carChaos: {
        ...cc,
        itemBoxes,
        standings,
      },
    };
  }

  private getInterpolatedLocalCarPose(includeErr = true) {
    return this.predictor.getRenderPose(includeErr);
  }

  private rebuildSlotMap(snap: MatchSnapshot): void {
    if (this.slotToPlayerId.size === snap.players.length) return;
    this.slotToPlayerId.clear();
    this.playerIdToSlot.clear();
    for (const p of snap.players) {
      this.slotToPlayerId.set(p.slotIndex, p.playerId);
      this.playerIdToSlot.set(p.playerId, p.slotIndex);
      const cfg =
        this.carRigs.get(p.playerId)?.normalizedCfg ||
        this.cachedCarCosmetics.get(p.playerId)?.carConfig ||
        p.carConfig;
      if (cfg) {
        this.predictor.setSlotCarConfig(p.slotIndex, cfg);
      }
    }
  }

  /** Overlay the freshest 30 Hz binary state on a (10 Hz) JSON snapshot so HUD/minimap/camera see current data. */
  private patchSnapWithNet(snap: MatchSnapshot): MatchSnapshot {
    const f = this.latestNetFrame;
    if (!f || !snap.carChaos || snap.status !== 'playing') return snap;
    if (f.simStep < (snap.carChaos.simStep ?? 0)) return snap;
    const bySlot = new Map(f.cars.map((c) => [c.slot, c]));
    const players = snap.players.map((pl) => {
      const c = bySlot.get(pl.slotIndex);
      if (!c) return pl;
      return {
        ...pl,
        pos: { x: c.x, y: c.y, z: c.z },
        vel: { x: c.vx, y: c.vy, z: c.vz },
        yaw: c.yaw,
        carSpeed: c.speed,
        carSteer: c.steer,
        carPitch: c.pitch,
        carRoll: c.roll,
        carSuspOffset: c.susp,
        carSlipRatio: c.slip,
        carYawVel: c.yawVel,
        carTurboTimer: c.turbo,
        carSlowTimer: c.slow,
        carOnShortcut: (c.flags & NF_SHORTCUT) !== 0,
        carSampleHint: c.sampleHint,
      };
    });
    return { ...snap, players };
  }

  public setNetworkRttMs(rttMs: number): void {
    if (Number.isFinite(rttMs) && rttMs > 0) {
      this.measuredRttMs = rttMs;
    }
    this.predictor.setMeasuredRtt(rttMs);
  }

  public pushServerSnapshot(rawSnap: MatchSnapshot): void {
    const now = performance.now();
    if (rawSnap.netOnly && rawSnap.netFrame) {
      this.handleNetFrame(rawSnap.netFrame, now, false);
      return;
    }
    if (
      this.lastServerTick > 0 &&
      rawSnap.tick <= this.lastServerTick &&
      rawSnap.status === this.latestServerSnap?.status &&
      rawSnap.tick > 1
    ) {
      return;
    }
    this.lastServerTick = rawSnap.tick;

    const snap = this.hydrateCompactCarChaos(rawSnap);
    this.rebuildSlotMap(snap);
    this.cacheCosmeticsFromSnap(snap);
    if (snap.status !== 'playing' && this.predictor.active) {
      this.predictor.deactivate();
    }
    this.latestServerSnap = this.patchSnapWithNet(snap);
    this.lastServerSnapTime = now;

    // Fallback: if binary frames are not flowing, feed the pipeline from the JSON snapshots
    if (snap.carChaos && snap.status === 'playing' && now - this.lastNetFrameMs > 1200) {
      const f = jsonSnapshotToNetFrame(snap, this.localPlayerId);
      if (f) this.handleNetFrame(f, now, true);
    }
    this.handleEvents(snap);
  }

  private handleNetFrame(frame: NetFrame, now: number, fromJson: boolean): void {
    if (!fromJson) this.lastNetFrameMs = now;
    if (!this.netInterp.push(frame, now)) return;
    this.latestNetFrame = frame;
    const snap = this.latestServerSnap;
    if (!snap || !snap.carChaos || this.carChaosSim) return;
    if (snap.status === 'playing') this.reconcileFromFrame(snap, frame, now);
    this.latestServerSnap = this.patchSnapWithNet(snap);
  }

  private reconcileFromFrame(snap: MatchSnapshot, frame: NetFrame, now: number): void {
    const slot = this.playerIdToSlot.get(this.localPlayerId);
    if (slot === undefined) return;
    const me = frame.cars.find((c) => c.slot === slot);
    const serverP = snap.players.find((p) => p.playerId === this.localPlayerId);
    if (!me || !serverP) return;
    if ((me.flags & NF_DESTROYED) !== 0 || Boolean(serverP.carEliminated)) {
      this.predictor.deactivate();
      this.pendingUseItemEdge = false;
      this.pendingUseItem2Edge = false;
      this.pendingNetUseItem = false;
      this.pendingNetUseItem2 = false;
      this.optimisticBoxes.clear();
      this.optimisticConsumedSlots.clear();
      this.optimisticMissiles = [];
      this.optimisticShockwaves = [];
      this.optimisticBombs = [];
      return;
    }
    const cfg =
      this.carRigs.get(serverP.playerId)?.normalizedCfg ||
      this.predictor.state?.carConfig ||
      this.cachedCarCosmetics.get(serverP.playerId)?.carConfig ||
      normalizeCarConfig(serverP.carConfig || DEFAULT_CAR_CONFIG);
    for (const pl of snap.players) {
      const rCfg =
        this.carRigs.get(pl.playerId)?.normalizedCfg ||
        this.cachedCarCosmetics.get(pl.playerId)?.carConfig ||
        pl.carConfig;
      if (rCfg) this.predictor.setSlotCarConfig(pl.slotIndex, rCfg);
    }
    const finished = (me.flags & NF_FINISHED) !== 0;
    const mx = quantizeAxis(this.input.moveX || 0);
    const mz = quantizeAxis(this.input.moveZ || 0);
    let respawn = false;
    let impact = (serverP.carHitTimer ?? 0) > 0.35;
    for (const ev of snap.events) {
      if (ev.playerId === this.localPlayerId || ev.targetId === this.localPlayerId) {
        if (ev.type === 'car_respawn') {
          respawn = true;
        } else if (
          ev.type === 'car_collision' ||
          ev.type === 'car_wall_hit' ||
          ev.type === 'car_hit' ||
          ev.type === 'car_bomb_explode' ||
          ev.type === 'car_lightning_hit' ||
          ev.type === 'car_shockwave' ||
          ev.type === 'car_oil_slip' ||
          ev.type === 'car_mud_hit'
        ) {
          impact = true;
        }
      }
    }
    setCircuitTrack(snap.carChaos?.trackId ?? 'classic');
    if (!this.predictor.active) {
      this.predictor.init(frame, me, cfg, finished, mx, mz, now);
      this.sendPredictedInputs(now, true);
      return;
    }
    this.predictor.reconcile(frame, me, { carConfig: cfg, finished, respawn, impact, nowMs: now });
    if (this.predictor.isBehindServer()) {
      this.predictor.init(frame, me, cfg, finished, mx, mz, now);
      this.sendPredictedInputs(now, true);
    }
    if ((serverP.carOilSpinTimer ?? 0) > (this.predictor.state?.oilSpinTimer ?? 0) + 0.1 && this.predictor.state) {
      this.predictor.state.oilSpinTimer = serverP.carOilSpinTimer;
      this.predictor.state.oilSpinDir = serverP.carOilSpinDir;
    }
  }

  private sendPredictedInputs(now: number, force = false): void {
    if (!this.onSendInput) return;
    if (!force && this.stepsSinceSend < 2) return;
    const steps = this.predictor.pendingSteps(48);
    if (steps.length === 0) return;
    this.stepsSinceSend = 0;
    this.onSendInput({
      ...this.input,
      moveX: this.input.moveX,
      moveZ: this.input.moveZ,
      steps,
      netInterpMs: this.netInterp.delayMs,
    });
    this.lastHeartbeatMs = now;
  }

  private getEffectiveHeldItems(serverPl?: PlayerSimState): {
    item1: CarPowerupKind | null;
    item2: CarPowerupKind | null;
  } {
    const now = performance.now();
    let item1 = serverPl?.carHeldItem ?? null;
    let item2 = serverPl?.carHeldItem2 ?? null;

    const c1 = this.optimisticConsumedSlots.get(1);
    if (c1) {
      if (now > c1.expiresAt || item1 !== c1.consumedKind) {
        this.optimisticConsumedSlots.delete(1);
      } else {
        item1 = null;
      }
    }
    const c2 = this.optimisticConsumedSlots.get(2);
    if (c2) {
      if (now > c2.expiresAt || item2 !== c2.consumedKind) {
        this.optimisticConsumedSlots.delete(2);
      } else {
        item2 = null;
      }
    }

    const serverBoxes = this.latestServerSnap?.carChaos?.itemBoxes;
    for (const [boxId, ob] of this.optimisticBoxes.entries()) {
      const srvBox = serverBoxes?.find((b) => b.id === boxId);
      if (now > ob.expiresAt || (srvBox && !srvBox.active)) {
        this.optimisticBoxes.delete(boxId);
        continue;
      }
      if (ob.slot === 1 && !item1) item1 = ob.kind;
      else if (ob.slot === 2 && !item2) item2 = ob.kind;
    }

    return { item1, item2 };
  }

  private triggerOptimisticItemUse(slot: 1 | 2, snap: MatchSnapshot): void {
    if (this.carChaosSim || !this.localCarPred) return;
    const serverPl = snap.players.find((p) => p.playerId === this.localPlayerId);
    if (!serverPl || (serverPl.carDestroyedTimer ?? 0) > 0 || serverPl.finished || serverPl.carEliminated) return;

    const held = this.getEffectiveHeldItems(serverPl);
    const kind = slot === 1 ? held.item1 : held.item2;
    if (!kind) return;

    const now = performance.now();
    const lastSlotAt = slot === 1 ? this.lastOptUseSlot1Time : this.lastOptUseSlot2Time;
    if (now - lastSlotAt < 120) return;
    if (slot === 1) this.lastOptUseSlot1Time = now;
    else this.lastOptUseSlot2Time = now;

    this.optimisticConsumedSlots.set(slot, { consumedKind: kind, expiresAt: now + 1100 });
    for (const [boxId, ob] of this.optimisticBoxes.entries()) {
      if (ob.slot === slot) this.optimisticBoxes.delete(boxId);
    }

    const pose = this.getInterpolatedLocalCarPose(true);
    const px = pose ? pose.x : this.localCarPred.pos.x;
    const py = pose ? pose.y : this.localCarPred.pos.y;
    const pz = pose ? pose.z : this.localCarPred.pos.z;
    const pyaw = pose ? pose.yaw : this.localCarPred.yaw;
    const pspeed = pose ? pose.speed : this.localCarPred.speed;
    const fwdX = Math.sin(pyaw);
    const fwdZ = Math.cos(pyaw);

    if (kind === 'turbo') {
      this.lastOptTurboTime = now;
      soundEngine.playCarTurbo();
      const spec = getCarPhysicsSpec(this.localCarPred.carConfig.modelId);
      this.localCarPred.turboTimer = Math.max(this.localCarPred.turboTimer, 3.2);
      this.localCarPred.speed = Math.max(this.localCarPred.speed, spec.topSpeedMs + 9.0);
      this.localCarPred.vx = fwdX * this.localCarPred.speed;
      this.localCarPred.vz = fwdZ * this.localCarPred.speed;
      this.spawnBurst({ x: px, y: py + 0.4, z: pz }, '#38BDF8', 10);
      return;
    }

    if (kind === 'wrench') {
      this.lastOptRepairTime = now;
      soundEngine.playCarRepair();
      this.spawnBurst({ x: px, y: py + 0.5, z: pz }, '#22C55E', 12);
      return;
    }

    if (kind === 'shield') {
      this.lastOptShieldTime = now;
      soundEngine.playCarShield();
      this.spawnBurst({ x: px, y: py + 0.5, z: pz }, '#06B6D4', 10);
      return;
    }

    if (kind === 'shockwave') {
      this.lastOptShockwaveTime = now;
      soundEngine.playCarShockwave();
      this.spawnBurst({ x: px, y: py + 0.55, z: pz }, '#8B5CF6', 14);
      this.optimisticShockwaves.push({
        id: `optsw_${this.optimisticSeq++}`,
        ownerId: this.localPlayerId,
        radius: 1.6,
        maxRadius: 16.5,
        life: 0.72,
        maxLife: 0.72,
        expiresAt: now + 720,
      });
      return;
    }

    if (kind === 'bomb' || kind === 'oil_slick' || kind === 'mud_trap') {
      this.lastOptHazardTime = now;
      soundEngine.playCarBox();
      const dropBack = kind === 'bomb' ? 3.0 : 3.2;
      const rawBx = px - fwdX * dropBack;
      const rawBz = pz - fwdZ * dropBack;
      const bProj = projectToCircuit(
        rawBx,
        rawBz,
        this.localCarPred.onShortcut,
        this.localCarPred.sampleHint,
      );
      const maxLat = Math.max(1.2, bProj.halfWidth - 1.2);
      const clampedLat = Math.max(-maxLat, Math.min(maxLat, bProj.signedLateral));
      const bx = bProj.sample.pos.x + bProj.sample.right.x * clampedLat;
      const bz = bProj.sample.pos.z + bProj.sample.right.z * clampedLat;
      const yOff = kind === 'bomb' ? 0.55 : 0.14;
      const dropPos = { x: bx, y: bProj.groundY + yOff, z: bz };
      const burstCol =
        kind === 'oil_slick' ? '#38BDF8' : kind === 'mud_trap' ? '#A16207' : '#F97316';
      this.spawnBurst(dropPos, burstCol, 7);
      this.optimisticBombs.push({
        id: `opthz_${this.optimisticSeq++}`,
        kind,
        ownerId: this.localPlayerId,
        pos: dropPos,
        armTimer: kind === 'bomb' ? 0.75 : 0.55,
        expiresAt: now + 900,
      });
      return;
    }

    if (kind === 'triple_missile') {
      this.lastOptMissileTime = now;
      soundEngine.playCarMissile();
      const rawX = px + fwdX * 3.5;
      const rawZ = pz + fwdZ * 3.5;
      const mProj = projectToCircuit(
        rawX,
        rawZ,
        this.localCarPred.onShortcut,
        this.localCarPred.sampleHint,
      );
      const rightX = Math.cos(pyaw);
      const rightZ = -Math.sin(pyaw);
      const baseSpeed = Math.max(92, pspeed + 40);
      for (const offset of [-1, 0, 1]) {
        const ox = rawX + rightX * (offset * 1.45);
        const oz = rawZ + rightZ * (offset * 1.45);
        const oProj = projectToCircuit(ox, oz, this.localCarPred.onShortcut, mProj.sample.idx);
        const maxLat = Math.max(1.0, oProj.halfWidth - 0.9);
        const clampedLat = Math.max(-maxLat, Math.min(maxLat, oProj.signedLateral));
        const sx = oProj.sample.pos.x + oProj.sample.right.x * clampedLat;
        const sz = oProj.sample.pos.z + oProj.sample.right.z * clampedLat;
        const spawnY = oProj.groundY + 0.72;
        const sYaw = wrapAngleRad(pyaw + offset * 0.045);
        if (offset === 0) {
          this.spawnBurst({ x: sx, y: spawnY, z: sz }, '#F97316', 10);
        }
        this.optimisticMissiles.push({
          id: `opttm_${this.optimisticSeq++}`,
          kind: 'straight_rocket',
          ownerId: this.localPlayerId,
          targetId: null,
          pos: { x: sx, y: spawnY, z: sz },
          yaw: sYaw,
          speed: baseSpeed,
          life: 2.6,
          onShortcut: oProj.onShortcut,
          sampleHint: oProj.sample.idx,
          expiresAt: now + 900,
        });
      }
      return;
    }

    if (kind === 'homing_missile' || kind === 'leader_missile') {
      this.lastOptMissileTime = now;
      soundEngine.playCarMissile();
      const rawX = px + fwdX * 3.5;
      const rawZ = pz + fwdZ * 3.5;
      const mProj = projectToCircuit(
        rawX,
        rawZ,
        this.localCarPred.onShortcut,
        this.localCarPred.sampleHint,
      );
      const maxLat = Math.max(1.2, mProj.halfWidth - 1.15);
      const clampedLat = Math.max(-maxLat, Math.min(maxLat, mProj.signedLateral));
      const spawnX = mProj.sample.pos.x + mProj.sample.right.x * clampedLat;
      const spawnZ = mProj.sample.pos.z + mProj.sample.right.z * clampedLat;
      const isLeader = kind === 'leader_missile';
      const spawnY = mProj.groundY + (isLeader ? 3.4 : 0.72);
      const trackYaw = Math.atan2(mProj.sample.dir.x, mProj.sample.dir.z);
      const yawDiff = wrapAngleRad(trackYaw - pyaw);
      const safeYaw = Math.abs(yawDiff) > 0.75 ? wrapAngleRad(pyaw + yawDiff * 0.65) : pyaw;

      const activeRivals = snap.players.filter(
        (r) =>
          r.playerId !== this.localPlayerId &&
          (r.carDestroyedTimer ?? 0) <= 0 &&
          !r.finished &&
          !r.carEliminated,
      );
      const target = isLeader
        ? [...activeRivals].sort((a, b) => (a.carRank ?? 99) - (b.carRank ?? 99))[0] || null
        : (() => {
            const aheadRivals = activeRivals
              .filter((r) => (r.carProgress ?? 0) > (serverPl.carProgress ?? 0))
              .sort((a, b) => (a.carProgress ?? 0) - (b.carProgress ?? 0));
            const nearestRivals = [...activeRivals].sort((a, b) => {
              const da = Math.hypot(a.pos.x - px, a.pos.z - pz);
              const db = Math.hypot(b.pos.x - px, b.pos.z - pz);
              return da - db;
            });
            return aheadRivals[0] || nearestRivals[0] || null;
          })();

      this.spawnBurst({ x: spawnX, y: spawnY, z: spawnZ }, isLeader ? '#E11D48' : '#F97316', 10);
      this.optimisticMissiles.push({
        id: `opthm_${this.optimisticSeq++}`,
        kind,
        ownerId: this.localPlayerId,
        targetId: target ? target.playerId : null,
        pos: { x: spawnX, y: spawnY, z: spawnZ },
        yaw: safeYaw,
        speed: isLeader ? Math.max(82, pspeed + 32) : Math.max(76, pspeed + 26),
        life: isLeader ? 11.5 : 8.5,
        onShortcut: mProj.onShortcut,
        sampleHint: mProj.sample.idx,
        expiresAt: now + 900,
      });
    }
  }



  private initParticlePool(): void {
    if (this.particlePool.length > 0) return;
    const poolSize = 56;
    for (let i = 0; i < poolSize; i++) {
      const mesh = MeshBuilder.CreateBox(`ppool_${i}`, { size: 0.22 }, this.scene);
      mesh.isVisible = false;
      this.particlePool.push({
        mesh,
        vel: new Vector3(),
        life: 0,
        maxLife: 0.6,
        active: false,
      });
    }
  }

  private getParticleMaterial(hex: string): StandardMaterial {
    let mat = this.particleMats.get(hex);
    if (!mat) {
      mat = new StandardMaterial(`pmat_${hex}`, this.scene);
      const col = Color3.FromHexString(hex);
      mat.diffuseColor = col;
      mat.emissiveColor = col.scale(0.85);
      mat.disableLighting = true;
      mat.freeze();
      this.particleMats.set(hex, mat);
    }
    return mat;
  }

  private spawnBurst(pos: { x: number; y: number; z: number }, hex: string, count = 8): void {
    if (this.quality === 'low' || this.particlePool.length === 0) return;
    const actualCount = this.quality === 'medium' ? Math.min(count, 6) : Math.min(count, 10);
    const mat = this.getParticleMaterial(hex);
    for (let i = 0; i < actualCount; i++) {
      const p = this.particlePool[this.particleCursor % this.particlePool.length];
      this.particleCursor = (this.particleCursor + 1) % this.particlePool.length;
      p.mesh.position.set(pos.x, pos.y + 0.45, pos.z);
      p.mesh.scaling.setAll(1);
      p.mesh.material = mat;
      p.mesh.isVisible = true;
      const ang = (i / actualCount) * Math.PI * 2 + Math.random() * 0.4;
      p.vel.set(Math.cos(ang) * 3.8, 3.2 + Math.random() * 2.5, Math.sin(ang) * 3.8);
      p.life = 0;
      p.maxLife = 0.5 + Math.random() * 0.22;
      p.active = true;
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.particlePool.length; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.isVisible = false;
        continue;
      }
      p.vel.y -= 12 * dt;
      p.mesh.position.x += p.vel.x * dt;
      p.mesh.position.y += p.vel.y * dt;
      p.mesh.position.z += p.vel.z * dt;
      const s = Math.max(0.01, 1 - p.life / p.maxLife);
      p.mesh.scaling.setAll(s);
    }
  }

  private initExplosionPool(): void {
    if (this.explosionPool.length > 0) return;
    for (let i = 0; i < 8; i++) {
      const coreMat = new StandardMaterial(`exp_core_m_${i}`, this.scene);
      coreMat.disableLighting = true;
      const outerMat = new StandardMaterial(`exp_out_m_${i}`, this.scene);
      outerMat.disableLighting = true;
      const ringMat = new StandardMaterial(`exp_ring_m_${i}`, this.scene);
      ringMat.disableLighting = true;

      const core = MeshBuilder.CreateSphere(`exp_core_${i}`, { diameter: 1.0, segments: 10 }, this.scene);
      core.material = coreMat;
      core.isPickable = false;
      core.isVisible = false;

      const outer = MeshBuilder.CreateSphere(`exp_out_${i}`, { diameter: 1.4, segments: 10 }, this.scene);
      outer.material = outerMat;
      outer.isPickable = false;
      outer.isVisible = false;

      const ring = MeshBuilder.CreateTorus(
        `exp_ring_${i}`,
        { diameter: 1.8, thickness: 0.22, tessellation: 18 },
        this.scene,
      );
      ring.material = ringMat;
      ring.isPickable = false;
      ring.isVisible = false;

      this.explosionPool.push({
        core,
        outer,
        ring,
        coreMat,
        outerMat,
        ringMat,
        life: 0,
        maxLife: 0.5,
        maxScale: 3.5,
        active: false,
      });
    }
  }

  private spawnExplosion(pos: { x: number; y: number; z: number }, variant: ExplosionVariant): void {
    if (this.explosionPool.length === 0) return;
    const exp = this.explosionPool[this.explosionCursor % this.explosionPool.length];
    this.explosionCursor = (this.explosionCursor + 1) % this.explosionPool.length;

    const py = pos.y + 0.75;
    exp.core.position.set(pos.x, py, pos.z);
    exp.outer.position.set(pos.x, py + 0.12, pos.z);
    exp.ring.position.set(pos.x, pos.y + 0.35, pos.z);

    if (variant === 'lightning') {
      exp.coreMat.diffuseColor = Color3.FromHexString('#FEF08A');
      exp.coreMat.emissiveColor = Color3.FromHexString('#FFFFFF');
      exp.outerMat.diffuseColor = Color3.FromHexString('#38BDF8');
      exp.outerMat.emissiveColor = Color3.FromHexString('#0EA5E9');
      exp.ringMat.diffuseColor = Color3.FromHexString('#FACC15');
      exp.ringMat.emissiveColor = Color3.FromHexString('#FACC15');
      exp.maxScale = 3.8;
      exp.maxLife = 0.45;
    } else if (variant === 'collision') {
      exp.coreMat.diffuseColor = Color3.FromHexString('#FEF08A');
      exp.coreMat.emissiveColor = Color3.FromHexString('#FACC15');
      exp.outerMat.diffuseColor = Color3.FromHexString('#F97316');
      exp.outerMat.emissiveColor = Color3.FromHexString('#EA580C');
      exp.ringMat.diffuseColor = Color3.FromHexString('#FFFFFF');
      exp.ringMat.emissiveColor = Color3.FromHexString('#FDE047');
      exp.maxScale = 1.9;
      exp.maxLife = 0.28;
    } else if (variant === 'explode') {
      exp.coreMat.diffuseColor = Color3.FromHexString('#FEF08A');
      exp.coreMat.emissiveColor = Color3.FromHexString('#FFAA00');
      exp.outerMat.diffuseColor = Color3.FromHexString('#EF4444');
      exp.outerMat.emissiveColor = Color3.FromHexString('#DC2626');
      exp.ringMat.diffuseColor = Color3.FromHexString('#F97316');
      exp.ringMat.emissiveColor = Color3.FromHexString('#EF4444');
      exp.maxScale = 5.6;
      exp.maxLife = 0.78;
    } else if (variant === 'bomb') {
      exp.coreMat.diffuseColor = Color3.FromHexString('#FEF08A');
      exp.coreMat.emissiveColor = Color3.FromHexString('#FB923C');
      exp.outerMat.diffuseColor = Color3.FromHexString('#DC2626');
      exp.outerMat.emissiveColor = Color3.FromHexString('#B91C1C');
      exp.ringMat.diffuseColor = Color3.FromHexString('#FACC15');
      exp.ringMat.emissiveColor = Color3.FromHexString('#F97316');
      exp.maxScale = 4.9;
      exp.maxLife = 0.65;
    } else {
      // missile hit
      exp.coreMat.diffuseColor = Color3.FromHexString('#FEF08A');
      exp.coreMat.emissiveColor = Color3.FromHexString('#FACC15');
      exp.outerMat.diffuseColor = Color3.FromHexString('#F97316');
      exp.outerMat.emissiveColor = Color3.FromHexString('#EA580C');
      exp.ringMat.diffuseColor = Color3.FromHexString('#EF4444');
      exp.ringMat.emissiveColor = Color3.FromHexString('#F97316');
      exp.maxScale = 3.7;
      exp.maxLife = 0.52;
    }

    exp.core.scaling.setAll(0.4);
    exp.outer.scaling.setAll(0.45);
    exp.ring.scaling.set(0.35, 1, 0.35);
    exp.coreMat.alpha = 0.96;
    exp.outerMat.alpha = 0.78;
    exp.ringMat.alpha = 0.9;
    exp.core.isVisible = true;
    exp.outer.isVisible = true;
    exp.ring.isVisible = true;
    exp.life = 0;
    exp.active = true;
  }

  private updateExplosions(dt: number): void {
    for (let i = 0; i < this.explosionPool.length; i++) {
      const exp = this.explosionPool[i];
      if (!exp.active) continue;
      exp.life += dt;
      const t = exp.life / exp.maxLife;
      if (t >= 1) {
        exp.active = false;
        exp.core.isVisible = false;
        exp.outer.isVisible = false;
        exp.ring.isVisible = false;
        continue;
      }
      const easeOut = 1 - (1 - t) * (1 - t);
      const coreScale = (0.5 + easeOut * exp.maxScale * 0.72) * (1 - t * 0.35);
      const outerScale = 0.5 + easeOut * exp.maxScale;
      const ringScale = 0.5 + easeOut * exp.maxScale * 1.35;

      exp.core.scaling.setAll(Math.max(0.05, coreScale));
      exp.outer.scaling.setAll(Math.max(0.05, outerScale));
      exp.ring.scaling.set(ringScale, Math.max(0.2, 1.2 - t * 0.9), ringScale);

      exp.coreMat.alpha = Math.max(0, 1 - t * 1.15);
      exp.outerMat.alpha = Math.max(0, 0.78 * (1 - t));
      exp.ringMat.alpha = Math.max(0, 0.92 * (1 - t));
    }
  }

  private driveHideSeekBots(dt: number): void {
    if (!this.hideSeekSim || this.hideSeekSim.phase === 'finished') return;

    for (const p of this.hideSeekSim.players) {
      if (p.playerId === this.localPlayerId) continue;
      if (!p.alive) {
        this.hideSeekSim.setInput(p.playerId, {
          moveX: 0,
          moveZ: 0,
          cameraYaw: 0,
          jump: false,
          roll: false,
          grab: false,
        });
        continue;
      }

      const nav = this.botNav.get(p.playerId) || {
        targetWpIdx: 0,
        stuckTimer: 0,
        lastX: p.pos.x,
        lastZ: p.pos.z,
        wanderTimer: 0,
      };
      this.botNav.set(p.playerId, nav);

      const moved = Math.hypot(p.pos.x - nav.lastX, p.pos.z - nav.lastZ);
      nav.lastX = p.pos.x;
      nav.lastZ = p.pos.z;
      if (moved < 0.03 && !p.hiddenSpotId) {
        nav.stuckTimer += dt;
      } else {
        nav.stuckTimer = 0;
      }

      let goalX = p.pos.x;
      let goalZ = p.pos.z;
      let wantCapture = false;
      let wantHide = false;
      let wantExit = false;

      if (p.trueRole === 'seeker') {
        if (this.hideSeekSim.phase === 'hiding') {
          this.hideSeekSim.setInput(p.playerId, {
            moveX: 0,
            moveZ: 0,
            cameraYaw: 0,
            jump: false,
            roll: false,
            grab: false,
          });
          continue;
        }

        // Look for any visible unhidden hider within flashlight + LOS
        let bestTarget: typeof p | null = null;
        let bestDist = Infinity;
        for (const h of this.hideSeekSim.players) {
          if (!h.alive || h.trueRole !== 'hider' || h.hiddenSpotId) continue;
          const d = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
          if (
            d <= p.flashlightRadius &&
            d < bestDist &&
            hasComplexLineOfSight(p.pos.x, p.pos.z, h.pos.x, h.pos.z, this.hideSeekSim.doors)
          ) {
            bestDist = d;
            bestTarget = h;
          }
        }

        if (bestTarget) {
          goalX = bestTarget.pos.x;
          goalZ = bestTarget.pos.z;
          if (bestDist <= 2.45 && p.captureCooldown <= 0) {
            wantCapture = true;
          }
        } else {
          const wp = COMPLEX_BOT_WAYPOINTS[nav.targetWpIdx % COMPLEX_BOT_WAYPOINTS.length];
          goalX = wp.x;
          goalZ = wp.z;
          if (Math.hypot(goalX - p.pos.x, goalZ - p.pos.z) < 2.4) {
            nav.targetWpIdx = (nav.targetWpIdx + 1 + Math.floor(Math.random() * 2)) % COMPLEX_BOT_WAYPOINTS.length;
          }
        }
      } else {
        // Hider Bot: enter hiding spot, leave before breath expires and relocate!
        if (p.hiddenSpotId) {
          if (p.hideRemainingSec < 3.5) {
            wantExit = true;
            nav.targetSpotId = undefined;
          }
          this.hideSeekSim.setInput(p.playerId, {
            moveX: 0,
            moveZ: 0,
            cameraYaw: 0,
            jump: false,
            roll: false,
            grab: false,
            exitHide: wantExit,
          });
          continue;
        }

        if (!nav.targetSpotId) {
          const freeSpots = this.hideSeekSim.hidingSpots.filter(
            (s) => !s.occupied && s.cooldownTimer <= 0,
          );
          if (freeSpots.length > 0) {
            const pick = freeSpots[(p.slotIndex * 3 + Math.floor(Math.random() * freeSpots.length)) % freeSpots.length];
            nav.targetSpotId = pick.id;
          }
        }

        const spotDef = COMPLEX_HIDING_SPOTS.find((s) => s.id === nav.targetSpotId);
        if (spotDef) {
          goalX = spotDef.pos.x;
          goalZ = spotDef.pos.z;
          const distToSpot = Math.hypot(goalX - p.pos.x, goalZ - p.pos.z);
          if (distToSpot <= 2.15) {
            wantHide = true;
          }
        } else {
          const wp = COMPLEX_BOT_WAYPOINTS[nav.targetWpIdx % COMPLEX_BOT_WAYPOINTS.length];
          goalX = wp.x;
          goalZ = wp.z;
        }
      }

      if (nav.stuckTimer > 0.8) {
        nav.targetWpIdx = Math.floor(Math.random() * COMPLEX_BOT_WAYPOINTS.length);
        nav.stuckTimer = 0;
        nav.wanderTimer = 1.3;
      }
      if (nav.wanderTimer > 0) {
        nav.wanderTimer -= dt;
        const wp = COMPLEX_BOT_WAYPOINTS[nav.targetWpIdx % COMPLEX_BOT_WAYPOINTS.length];
        goalX = wp.x;
        goalZ = wp.z;
      }

      const dx = goalX - p.pos.x;
      const dz = goalZ - p.pos.z;
      const dist = Math.hypot(dx, dz);

      this.hideSeekSim.setInput(p.playerId, {
        moveX: dist > 0.5 ? (dx / dist) * 0.9 : 0,
        moveZ: dist > 0.5 ? (dz / dist) * 0.9 : 0,
        cameraYaw: 0,
        jump: false,
        roll: false,
        grab: false,
        capture: wantCapture,
        hide: wantHide,
        exitHide: wantExit,
      });
    }
  }

  private driveInfectionBots(dt: number): void {
    if (!this.infectionSim || this.infectionSim.status !== 'playing') return;

    const activeObjs = this.infectionSim.objectives.filter((o) => o.active && !o.completed);
    const exitDev = LAB_DEVICES.find((d) => d.kind === 'exit');

    for (const p of this.infectionSim.players) {
      if (p.playerId === this.localPlayerId) continue;
      if (!p.alive) {
        this.infectionSim.setInput(p.playerId, {
          moveX: 0,
          moveZ: 0,
          cameraYaw: 0,
          jump: false,
          roll: false,
          grab: false,
        });
        continue;
      }

      const nav = this.botNav.get(p.playerId) || {
        targetWpIdx: 0,
        stuckTimer: 0,
        lastX: p.pos.x,
        lastZ: p.pos.z,
        wanderTimer: 0,
      };
      this.botNav.set(p.playerId, nav);

      const moved = Math.hypot(p.pos.x - nav.lastX, p.pos.z - nav.lastZ);
      nav.lastX = p.pos.x;
      nav.lastZ = p.pos.z;
      if (moved < 0.03) {
        nav.stuckTimer += dt;
      } else {
        nav.stuckTimer = 0;
      }

      let goalX = 0;
      let goalZ = 0;
      let wantInfect = false;
      let wantInteract = false;

      if (p.trueRole === 'infected') {
        let bestTarget: typeof p | null = null;
        let bestDist = Infinity;
        for (const other of this.infectionSim.players) {
          if (!other.alive || other.trueRole !== 'survivor') continue;
          const d = Math.hypot(other.pos.x - p.pos.x, other.pos.z - p.pos.z);
          if (d < bestDist) {
            bestDist = d;
            bestTarget = other;
          }
        }
        if (bestTarget && (bestDist < 18 || nav.stuckTimer < 0.6)) {
          goalX = bestTarget.pos.x;
          goalZ = bestTarget.pos.z;
          if (bestDist <= 2.35 && p.infectCooldown <= 0) {
            wantInfect = true;
          }
        } else {
          const wp = LAB_BOT_WAYPOINTS[nav.targetWpIdx % LAB_BOT_WAYPOINTS.length];
          goalX = wp.x;
          goalZ = wp.z;
          if (Math.hypot(goalX - p.pos.x, goalZ - p.pos.z) < 2.2) {
            nav.targetWpIdx = (nav.targetWpIdx + 1) % LAB_BOT_WAYPOINTS.length;
          }
        }
      } else {
        const powerDev = this.infectionSim.blackoutActive
          ? LAB_DEVICES.find((d) => d.kind === 'generator')
          : null;
        if (this.infectionSim.exitUnlocked && exitDev) {
          goalX = exitDev.pos.x;
          goalZ = exitDev.pos.z;
          if (Math.hypot(goalX - p.pos.x, goalZ - p.pos.z) < 2.8) wantInteract = true;
        } else if (powerDev && Math.random() < 0.65) {
          goalX = powerDev.pos.x;
          goalZ = powerDev.pos.z;
          if (Math.hypot(goalX - p.pos.x, goalZ - p.pos.z) < 2.6) wantInteract = true;
        } else if (activeObjs.length > 0) {
          const obj = activeObjs[p.slotIndex % activeObjs.length];
          goalX = obj.pos.x;
          goalZ = obj.pos.z;
          if (Math.hypot(goalX - p.pos.x, goalZ - p.pos.z) < 2.6) wantInteract = true;
        } else {
          const wp = LAB_BOT_WAYPOINTS[nav.targetWpIdx % LAB_BOT_WAYPOINTS.length];
          goalX = wp.x;
          goalZ = wp.z;
        }
      }

      if (nav.stuckTimer > 0.75) {
        nav.targetWpIdx = Math.floor(Math.random() * LAB_BOT_WAYPOINTS.length);
        nav.stuckTimer = 0;
        nav.wanderTimer = 1.4;
      }
      if (nav.wanderTimer > 0) {
        nav.wanderTimer -= dt;
        const wp = LAB_BOT_WAYPOINTS[nav.targetWpIdx % LAB_BOT_WAYPOINTS.length];
        goalX = wp.x;
        goalZ = wp.z;
      }

      const dx = goalX - p.pos.x;
      const dz = goalZ - p.pos.z;
      const dist = Math.hypot(dx, dz);
      const speedMul = wantInteract ? 0.1 : 0.88;

      this.infectionSim.setInput(p.playerId, {
        moveX: dist > 0.6 ? (dx / dist) * speedMul : 0,
        moveZ: dist > 0.6 ? (dz / dist) * speedMul : 0,
        cameraYaw: 0,
        jump: false,
        roll: false,
        grab: false,
        infect: wantInfect,
        interact: wantInteract,
      });
    }
  }

  private driveSoloCPUInputs(elapsed: number): void {
    if (!this.localSim) return;
    const localP = this.localSim.players.find((p) => p.playerId === this.localPlayerId);
    const worldDef = resolveWorldDef(this.activeWorldId);
    const wps = worldDef.waypoints;

    for (const p of this.localSim.players) {
      if (p.playerId === this.localPlayerId) continue;

      if (!this.soloWithCPU) {
        this.localSim.setInput(p.playerId, {
          moveX: 0,
          moveZ: 0,
          cameraYaw: 0,
          jump: false,
          roll: false,
          grab: false,
        });
        continue;
      }

      if (p.teamId === 0 && localP) {
        const dx = localP.pos.x - p.pos.x;
        const dz = localP.pos.z - p.pos.z;
        const dist = Math.hypot(dx, dz);
        const shouldMove = dist > 2.2;
        const jumpNeeded = (!localP.grounded || localP.pos.y - p.pos.y > 0.35) && p.grounded && dist > 1.6;
        this.localSim.setInput(p.playerId, {
          moveX: shouldMove ? dx / Math.max(1, dist) : 0,
          moveZ: shouldMove ? dz / Math.max(1, dist) : 0,
          cameraYaw: 0,
          jump: jumpNeeded,
          roll: false,
          grab: false,
        });
      } else {
        let targetWp = wps[wps.length - 1];
        for (const wp of wps) {
          if (wp.z < p.pos.z - 2.2) {
            targetWp = wp;
            break;
          }
        }
        const laneOffset = (p.slotIndex === 0 ? -1.0 : 1.0) + Math.sin(elapsed * 1.1 + p.teamId) * 0.9;
        const tx = targetWp.x + laneOffset;
        const tz = targetWp.z;
        const dx = tx - p.pos.x;
        const dz = tz - p.pos.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        const jumpNeeded =
          (targetWp.y - p.pos.y > 0.45 && p.grounded) ||
          Math.sin(elapsed * 2.9 + p.teamId * 1.7 + p.slotIndex) > 0.88;

        this.localSim.setInput(p.playerId, {
          moveX: (dx / dist) * 0.88,
          moveZ: (dz / dist) * 0.88,
          cameraYaw: 0,
          jump: jumpNeeded,
          roll: false,
          grab: false,
        });
      }
    }
  }

  private async buildWorldSceneAsync(worldId: WorldId, token: number): Promise<void> {
    this.worldBuilder.dispose(this.scene);
    this.labBuilder.dispose(this.scene);
    this.complexBuilder.dispose(this.scene);
    this.circuitBuilder.dispose(this.scene);
    if (worldId === 'circuit') {
      const carChaosMeta =
        this.latestServerSnap?.carChaos ||
        this.carChaosSim?.getSnapshot(this.localPlayerId).carChaos;
      const weather = carChaosMeta?.weather ?? DEFAULT_CARCHAOS_SETTINGS.weather;
      const timeOfDay = carChaosMeta?.timeOfDay ?? DEFAULT_CARCHAOS_SETTINGS.timeOfDay;
      setCircuitTrack(carChaosMeta?.trackId ?? this.carChaosSim?.trackId ?? 'classic');
      this.camera.maxZ = 6500;
      this.hemiLight.intensity = 1.38;
      this.hemiLight.diffuse = Color3.FromHexString('#F0F9FF');
      this.hemiLight.groundColor = Color3.FromHexString('#4D7C0F');
      this.keyLight.intensity = 2.45;
      this.keyLight.diffuse = Color3.FromHexString('#FEF3C7');
      this.rimLight.intensity = 0.72;
      const mobile = isMobileDevice();
      await this.circuitBuilder.buildCircuitWorldAsync(
        this.scene,
        this.quality,
        this.isSoftwareGl,
        this.shadowGen,
        {
          weather,
          timeOfDay,
          budgetMs: mobile ? 7 : 18,
          isCancelled: () => this.disposed || token !== this.prewarmToken,
          onProgress: (pct) => this.callbacks.onLoadProgress?.(pct),
        },
      );
    } else if (worldId === 'complex') {
      this.camera.maxZ = 750;
      this.hemiLight.intensity = 0.02;
      this.keyLight.intensity = 0;
      this.rimLight.intensity = 0;
      this.complexBuilder.buildComplexWorld(this.scene, this.quality, this.isSoftwareGl);
    } else if (worldId === 'lab') {
      this.camera.maxZ = 750;
      this.hemiLight.intensity = 1.05;
      this.keyLight.intensity = 1.85;
      this.rimLight.intensity = 0.55;
      this.labBuilder.buildLabWorld(this.scene, this.quality, this.isSoftwareGl, this.shadowGen);
    } else {
      this.camera.maxZ = 750;
      this.hemiLight.intensity = 1.15;
      this.keyLight.intensity = 2.2;
      this.rimLight.intensity = 0.55;
      const worldDef = resolveWorldDef(worldId);
      this.worldBuilder.buildWorld(this.scene, worldDef, this.quality, this.isSoftwareGl, this.shadowGen);
    }
  }

  private nextAnimFrame(): Promise<void> {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });
  }

  public notifyLoadingStageReady(): void {
    this.loadingStageReadyFlag = true;
    const resolvers = this.loadingStageReadyResolvers.splice(0);
    for (const resolve of resolvers) {
      resolve();
    }
  }

  private waitLoadingStageReady(maxWaitMs = 950): Promise<void> {
    if (this.loadingStageReadyFlag) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      this.loadingStageReadyResolvers.push(finish);
      window.setTimeout(finish, maxWaitMs);
    });
  }

  private async prepareMatchSceneAsync(worldId: WorldId): Promise<void> {
    const token = ++this.prewarmToken;
    this.sceneReady = false;
    this.callbacks.onLoadProgress?.(14);
    await this.waitLoadingStageReady(1800);
    if (this.disposed || token !== this.prewarmToken) return;
    await this.nextAnimFrame();
    if (this.disposed || token !== this.prewarmToken) return;
    this.callbacks.onLoadProgress?.(20);
    await this.buildWorldSceneAsync(worldId, token);
    if (this.disposed || token !== this.prewarmToken) return;
    this.callbacks.onLoadProgress?.(48);
    await this.prewarmMatchScene(worldId, token);
  }

  private async prewarmMatchScene(worldId: WorldId, token: number): Promise<void> {
    this.sceneReady = false;

    let initSnap: MatchSnapshot | null = null;
    if (this.carChaosSim) {
      initSnap = this.carChaosSim.getSnapshot(this.localPlayerId);
    } else if (this.hideSeekSim) {
      initSnap = this.hideSeekSim.getSnapshotForPlayer(this.localPlayerId);
    } else if (this.infectionSim) {
      initSnap = this.infectionSim.getSnapshotForPlayer(this.localPlayerId);
    } else if (this.localSim) {
      initSnap = this.localSim.getSnapshot();
    } else if (this.latestServerSnap) {
      initSnap = this.latestServerSnap;
    }

    const assetWarmupPromises: Promise<unknown>[] = [];

    if (initSnap) {
      this.cacheCosmeticsFromSnap(initSnap);
      if (worldId === 'circuit') {
        const finSample = CIRCUIT_POINT_TO_POINT
          ? projectToCircuit(getStartGridSlot(0).pos.x, getStartGridSlot(0).pos.z, false).sample
          : CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX];
        this.cameraPosSmooth.set(
          finSample.pos.x - finSample.right.x * 15 - finSample.dir.x * 14,
          finSample.pos.y + 9.2,
          finSample.pos.z - finSample.right.z * 15 - finSample.dir.z * 14,
        );
        this.cameraLookSmooth.set(
          finSample.pos.x + finSample.dir.x * 4,
          finSample.pos.y + 2.5,
          finSample.pos.z + finSample.dir.z * 4,
        );
        this.camera.position.copyFrom(this.cameraPosSmooth);
        this.camera.setTarget(this.cameraLookSmooth);

        const totalPlayers = Math.max(1, initSnap.players.length);
        let rigSliceStart = performance.now();
        for (let i = 0; i < initSnap.players.length; i++) {
          if (this.disposed || token !== this.prewarmToken) return;
          const p = initSnap.players[i];
          const cfg = normalizeCarConfig(p.carConfig || DEFAULT_CAR_CONFIG);
          const cfgKey = `${cfg.modelId}_${cfg.bodyColor}_${cfg.paintFinish}_${cfg.wheelId}_${cfg.rimColor}_${cfg.spoilerId}_${cfg.decalId}_${cfg.trailId}_${p.skin?.characterId || 'fox'}_${p.skin?.bodyColor || ''}`;
          let entry = this.carRigs.get(p.playerId);
          if (!entry) {
            const rig = buildBabylonCarRig(this.scene, cfg, p.skin, this.shadowGen, p.playerId, {
              disableOutlines: this.quality !== 'high',
              lowDetail: this.quality === 'low',
            });
            rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
            rig.root.rotation.y = p.yaw;
            const shadowMat =
              cfg.modelId === 'hover_delorean'
                ? this.carContactShadowHoverMat
                : this.carContactShadowWheelMat;
            const shadow = createCarContactShadowMesh(
              this.scene,
              `carshadow_${p.playerId}`,
              cfg.modelId,
              shadowMat,
              1,
            );
            entry = {
              rig,
              shadow,
              configKey: cfgKey,
              rawCarRef: p.carConfig,
              skinId: p.skin?.characterId,
              skinColor: p.skin?.bodyColor,
              normalizedCfg: cfg,
              wasGrounded: true,
            };
            this.updateCarContactShadow(entry, true, 0);
            this.carRigs.set(p.playerId, entry);
          }
          if (entry.rig.driverRig?.readyPromise) {
            assetWarmupPromises.push(entry.rig.driverRig.readyPromise.catch(() => undefined));
          }
          if (p.skin?.characterId) {
            assetWarmupPromises.push(preloadAnimalGlb(p.skin.characterId));
          }
          const rigBudgetMs = isMobileDevice() ? 7 : 20;
          if (performance.now() - rigSliceStart >= rigBudgetMs) {
            this.callbacks.onLoadProgress?.(48 + Math.round(((i + 1) / totalPlayers) * 28));
            await this.nextAnimFrame();
            rigSliceStart = performance.now();
          }
        }

        if (this.disposed || token !== this.prewarmToken) return;
        if (initSnap.carChaos?.itemBoxes) {
          await this.circuitBuilder.prebuildPowerupPoolAsync(
            initSnap.carChaos.itemBoxes,
            () => this.disposed || token !== this.prewarmToken,
          );
          if (this.disposed || token !== this.prewarmToken) return;
          this.circuitBuilder.updateDynamicCircuitState(
            initSnap.carChaos,
            0,
            initSnap.countdownSec,
            this.camera.position,
          );
        }
        this.callbacks.onLoadProgress?.(82);
      }
      this.callbacks.onHudUpdate?.(initSnap, this.localPlayerId);
      this.lastHudStatus = initSnap.status;
    }

    if (assetWarmupPromises.length > 0) {
      await Promise.race([
        Promise.all(assetWarmupPromises),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1400)),
      ]);
      if (this.disposed || token !== this.prewarmToken) return;
    }

    // Pre-compile unique material/mesh shaders in small slices so scene.render() does not freeze the loading car
    const compiledKeys = new Set<string>();
    const compilePairs: { mat: Material; mesh: AbstractMesh; useInstances: boolean }[] = [];
    for (const mesh of this.scene.meshes) {
      const mat = mesh.material;
      if (!mat || mesh.getTotalVertices() === 0) continue;
      if (typeof mat.forceCompilationAsync !== 'function') continue;
      const useInstances = Boolean(mesh.hasInstances || mesh.hasThinInstances);
      const key = `${mat.uniqueId}_${useInstances ? 1 : 0}`;
      if (compiledKeys.has(key)) continue;
      compiledKeys.add(key);
      compilePairs.push({ mat, mesh, useInstances });
    }

    const mobileMode = isMobileDevice();
    let sliceStart = performance.now();
    const batchSize = mobileMode ? 6 : 16;
    const shaderSliceMs = mobileMode ? 7 : 18;
    for (let ci = 0; ci < compilePairs.length; ci += batchSize) {
      if (this.disposed || token !== this.prewarmToken) return;
      const chunk = compilePairs.slice(ci, ci + batchSize);
      await Promise.allSettled(
        chunk.map((pair) =>
          pair.mat.forceCompilationAsync(pair.mesh, { useInstances: pair.useInstances }),
        ),
      );
      if (this.disposed || token !== this.prewarmToken) return;
      if (performance.now() - sliceStart >= shaderSliceMs) {
        this.callbacks.onLoadProgress?.(
          83 + Math.round((Math.min(compilePairs.length, ci + batchSize) / Math.max(1, compilePairs.length)) * 13),
        );
        await this.nextAnimFrame();
        sliceStart = performance.now();
      }
    }
    if (this.disposed || token !== this.prewarmToken) return;

    const timeoutPromise = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 450);
    });

    this.callbacks.onLoadProgress?.(96);
    await Promise.race([this.scene.whenReadyAsync(true), timeoutPromise]);
    if (this.disposed || token !== this.prewarmToken) return;

    this.callbacks.onLoadProgress?.(98);
    // Warm grid car shadows and intro pose behind the loading curtain so race launch has zero shader hitching
    const syncSnap = this.latestServerSnap || initSnap;
    if (syncSnap && worldId === 'circuit') {
      const leadCar = syncSnap.players[0];
      if (leadCar) {
        this.updateCircuitKeyLight(leadCar.pos.x, leadCar.pos.y, leadCar.pos.z);
        this.camera.position.set(
          leadCar.pos.x - Math.sin(leadCar.yaw) * 10,
          leadCar.pos.y + 4.5,
          leadCar.pos.z - Math.cos(leadCar.yaw) * 10,
        );
        this.camera.setTarget(new Vector3(leadCar.pos.x, leadCar.pos.y + 1.0, leadCar.pos.z));
      }
      this.scene.render();
      this.introAnimSec = (syncSnap.carChaos?.introElapsedMs ?? 0) / 1000;
      this.syncSceneToSnapshot(syncSnap, 0, 0.016);
      this.scene.render();
      this.lastHudStatus = syncSnap.status;
      this.lastHudIntroActive = (syncSnap.carChaos?.introElapsedMs ?? 0) > 0;
      this.callbacks.onHudUpdate?.(this.enrichSnapForHud(syncSnap), this.localPlayerId);
    } else {
      this.scene.render();
    }
    this.lastTime = performance.now();
    this.firstReadyFrame = true;
    this.sceneReady = true;
    this.callbacks.onLoadProgress?.(100);
    this.callbacks.onSceneReady?.();
  }

  private clearMatch(): void {
    this.loadingStageReadyFlag = false;
    this.loadingStageReadyResolvers.length = 0;
    soundEngine.stopCarEngine();
    for (const entry of this.characterRigs.values()) {
      entry.rig.dispose();
      entry.shadow.dispose();
    }
    this.characterRigs.clear();
    for (const entry of this.carRigs.values()) {
      entry.rig.dispose();
      entry.shadow.dispose();
    }
    this.carRigs.clear();
    this.cachedCarCosmetics.clear();
    this.botNav.clear();
    for (const p of this.particlePool) {
      p.active = false;
      p.mesh.isVisible = false;
    }
    for (const e of this.explosionPool) {
      e.active = false;
      e.core.isVisible = false;
      e.outer.isVisible = false;
      e.ring.isVisible = false;
    }
    this.prevCarSpeeds.clear();
    this.latestServerSnap = null;
    this.lastServerSnapTime = 0;
    this.lastServerTick = 0;
    this.netInterp.reset();
    this.predictor = new CarPredictor();
    this.latestNetFrame = null;
    this.lastNetFrameMs = 0;
    this.slotToPlayerId.clear();
    this.playerIdToSlot.clear();
    this.stepsSinceSend = 0;
    this.lastHeartbeatMs = 0;
    this.pendingUseItemEdge = false;
    this.pendingUseItem2Edge = false;
    this.inputSeqCounter = 0;
    this.prevSentUseItem = false;
    this.prevSentUseItem2 = false;
    this.pendingNetUseItem = false;
    this.pendingNetUseItem2 = false;
    this.prevSentMoveX = 0;
    this.prevSentMoveZ = 0;
    this.localColFxCooldown.clear();
    this.cachedItemBoxes = [];
    this.cachedStandings = [];
    this.cachedIntroOrderIds = [];
    this.optimisticBoxes.clear();
    this.optimisticConsumedSlots.clear();
    this.optimisticMissiles = [];
    this.optimisticShockwaves = [];
    this.optimisticBombs = [];
    this.knownLocalProjIds.clear();
    this.knownLocalBombIds.clear();
    this.knownLocalSwIds.clear();
    this.lastOptBoxTime = 0;
    this.lastOptMissileTime = 0;
    this.lastOptHazardTime = 0;
    this.lastOptShockwaveTime = 0;
    this.lastOptTurboTime = 0;
    this.lastOptRepairTime = 0;
    this.lastOptShieldTime = 0;
    this.lastOptUseSlot1Time = 0;
    this.lastOptUseSlot2Time = 0;
    this.lastHudCountdown = -1;
    this.lastHudIntroActive = false;
    this.localHitPulseUntil = 0;
    this.carCamHitShake = 0;
    this.localSim = null;
    this.infectionSim = null;
    this.hideSeekSim = null;
    this.carChaosSim = null;
    this.carBotIds = [];
    this.carCamUserYaw = 0;
    this.carCamUserPitch = 0;
    this.carCamUserYawSmooth = 0;
    this.carCamUserPitchSmooth = 0;
    this.carCamOrbitKeyDir = 0;
    this.introAnimSec = 0;
    this.introApproachTriggered.clear();
    this.introBrakeTriggered.clear();
    this.introLastShotKey = '';
    this.introFinalCamSeeded = false;
    this.restoreIntroFog();
    this.lastCountdownSpoken = -1;
    this.lastMatchStatus = null;
    this.lastHudStatus = null;
    this.celebratedFinishIds.clear();
    this.localFinishCinematicTimer = 0;
    this.finishCamPhase = 'none';
    this.sceneReady = false;
    this.prewarmToken++;
  }

  private resolveCarEventPos(ev: GameEvent): { x: number; y: number; z: number } | undefined {
    if (ev.playerId) {
      if (ev.playerId === this.localPlayerId && !this.carChaosSim && this.localCarPred) {
        return {
          x: this.localCarPred.pos.x + this.predictor.errX,
          y: this.localCarPred.pos.y + this.predictor.errY,
          z: this.localCarPred.pos.z + this.predictor.errZ,
        };
      }
      const rigEntry = this.carRigs.get(ev.playerId);
      if (rigEntry) {
        const rp = rigEntry.rig.root.position;
        return { x: rp.x, y: rp.y, z: rp.z };
      }
    }
    return ev.pos;
  }

  private handleEvents(snap: MatchSnapshot): void {
    const nowMs = performance.now();
    for (const ev of snap.events) {
      if (ev.type === 'jump') {
        if (ev.playerId === this.localPlayerId) soundEngine.playJump();
        if (ev.pos) this.spawnBurst(ev.pos, '#FFFFFF', 5);
      } else if (ev.type === 'bounce') {
        soundEngine.playBounce();
        if (ev.pos) this.spawnBurst(ev.pos, '#FACC15', 10);
      } else if (ev.type === 'ko') {
        soundEngine.playKO();
        if (ev.pos) this.spawnBurst(ev.pos, '#EF4444', 10);
      } else if (ev.type === 'revive') {
        soundEngine.playRevive();
        if (ev.pos) this.spawnBurst(ev.pos, '#10B981', 12);
      } else if (ev.type === 'checkpoint') {
        soundEngine.playCheckpoint();
        if (ev.pos) this.spawnBurst(ev.pos, '#22C55E', 14);
      } else if (ev.type === 'hit') {
        soundEngine.playHit();
      } else if (ev.type === 'infect') {
        soundEngine.playInfect();
        if (ev.pos) this.spawnBurst(ev.pos, '#DC2626', 10);
      } else if (ev.type === 'knife') {
        soundEngine.playKnife();
        if (ev.pos) this.spawnBurst(ev.pos, '#EF4444', 14);
      } else if (ev.type === 'capture') {
        soundEngine.playCapture();
        if (ev.pos) this.spawnBurst(ev.pos, '#EF4444', 14);
      } else if (ev.type === 'hide_enter') {
        soundEngine.playHideEnter();
        if (ev.pos) this.spawnBurst(ev.pos, '#38BDF8', 8);
      } else if (ev.type === 'hide_exit') {
        soundEngine.playHideExit();
        if (ev.pos) this.spawnBurst(ev.pos, '#FACC15', 8);
      } else if (ev.type === 'hunt_start') {
        soundEngine.playHuntStart();
      } else if (ev.type === 'objective') {
        soundEngine.playObjective();
        if (ev.pos) this.spawnBurst(ev.pos, '#10B981', 14);
      } else if (ev.type === 'blackout') {
        soundEngine.playBlackout();
      } else if (ev.type === 'power_restored') {
        soundEngine.playPowerRestored();
        if (ev.pos) this.spawnBurst(ev.pos, '#FACC15', 12);
      } else if (ev.type === 'radar') {
        soundEngine.playRadar();
        if (ev.pos) this.spawnBurst(ev.pos, '#6366F1', 10);
      } else if (ev.type === 'door_lock') {
        soundEngine.playDoorLock();
        if (ev.pos) this.spawnBurst(ev.pos, '#F97316', 10);
      } else if (ev.type === 'escape') {
        soundEngine.playVictory();
        if (ev.pos) this.spawnBurst(ev.pos, '#10B981', 18);
      } else if (ev.type === 'car_box') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptBoxTime < 600;
        if (!isLocalOpt) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarBox();
          if (ev.pos) this.spawnBurst(ev.pos, '#FACC15', 10);
        }
      } else if (ev.type === 'car_missile') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptMissileTime < 700;
        if (!isLocalOpt) {
          soundEngine.playCarMissile();
          const pPos = this.resolveCarEventPos(ev);
          if (pPos) this.spawnBurst(pPos, '#F97316', 8);
        }
      } else if (ev.type === 'car_bomb_drop') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptHazardTime < 850;
        if (!isLocalOpt) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarBox();
          if (ev.pos) {
            const dropCol =
              ev.label === 'oil_slick'
                ? '#38BDF8'
                : ev.label === 'mud_trap'
                  ? '#A16207'
                  : '#F97316';
            this.spawnBurst(ev.pos, dropCol, 7);
          }
        }
      } else if (ev.type === 'car_bomb_explode') {
        soundEngine.playCarExplode();
        const bPos = this.resolveCarEventPos(ev);
        if (bPos) {
          this.spawnExplosion(bPos, 'bomb');
          this.spawnBurst(bPos, '#EF4444', 18);
          this.spawnBurst(bPos, '#F97316', 14);
          this.spawnBurst(bPos, '#475569', 10);
        }
        const hitRig = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
        if (hitRig) hitRig.rig.suspDip = -0.12;
        if (ev.playerId === this.localPlayerId) {
          this.localHitPulseUntil = nowMs + 700;
          this.carCamHitShake = 1.2;
        }
      } else if (ev.type === 'car_lightning_warn') {
        soundEngine.playCarLightning();
      } else if (ev.type === 'car_lightning_hit') {
        soundEngine.playCarLightning();
        if (ev.pos) {
          this.spawnExplosion(ev.pos, 'lightning');
          this.spawnBurst(ev.pos, '#FACC15', 16);
          this.spawnBurst(ev.pos, '#38BDF8', 10);
        }
      } else if (ev.type === 'car_turbo') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptTurboTime < 700;
        if (!isLocalOpt) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarTurbo();
          const tPos = this.resolveCarEventPos(ev);
          if (tPos) this.spawnBurst(tPos, '#38BDF8', 10);
        }
      } else if (ev.type === 'car_shockwave') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptShockwaveTime < 800;
        if (!isLocalOpt) {
          soundEngine.playCarShockwave();
          const swPos = this.resolveCarEventPos(ev);
          if (swPos) this.spawnBurst(swPos, '#8B5CF6', 14);
        }
      } else if (ev.type === 'car_repair') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptRepairTime < 700;
        if (!isLocalOpt) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarRepair();
          const rPos = this.resolveCarEventPos(ev);
          if (rPos) this.spawnBurst(rPos, '#22C55E', 12);
        }
      } else if (ev.type === 'car_shield') {
        const isLocalOpt = ev.playerId === this.localPlayerId && nowMs - this.lastOptShieldTime < 700;
        if (!isLocalOpt) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarShield();
          const shPos = this.resolveCarEventPos(ev);
          if (shPos) this.spawnBurst(shPos, '#06B6D4', 10);
        }
      } else if (ev.type === 'car_shield_block') {
        soundEngine.playCarShieldBlock();
        const sbPos = this.resolveCarEventPos(ev);
        if (sbPos) {
          this.spawnExplosion(sbPos, 'collision');
          this.spawnBurst(sbPos, '#38BDF8', 16);
        }
        const hitRig = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
        if (hitRig) hitRig.rig.suspDip = -0.09;
        if (ev.playerId === this.localPlayerId) {
          this.carCamHitShake = Math.max(this.carCamHitShake, 0.75);
        }
      } else if (ev.type === 'car_hit') {
        soundEngine.playHit();
        const hPos = this.resolveCarEventPos(ev);
        if (hPos) {
          const burstPos = { x: hPos.x, y: hPos.y + 0.65, z: hPos.z };
          this.spawnExplosion(burstPos, 'missile');
          this.spawnBurst(burstPos, '#EF4444', 16);
          this.spawnBurst(burstPos, '#FACC15', 12);
          this.spawnBurst(burstPos, '#475569', 8);
        }
        const hitRig = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
        if (hitRig) hitRig.rig.suspDip = -0.12;
        if (ev.playerId === this.localPlayerId) {
          this.localHitPulseUntil = nowMs + 650;
          this.carCamHitShake = 1.0;
        }
      } else if (ev.type === 'car_explode') {
        soundEngine.playCarExplode();
        const ePos = this.resolveCarEventPos(ev);
        if (ePos) {
          const burstPos = { x: ePos.x, y: ePos.y + 0.7, z: ePos.z };
          this.spawnExplosion(burstPos, 'explode');
          this.spawnBurst(burstPos, '#EF4444', 20);
          this.spawnBurst(burstPos, '#FACC15', 16);
          this.spawnBurst(burstPos, '#334155', 12);
        }
        const hitRig = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
        if (hitRig) hitRig.rig.suspDip = -0.14;
        if (ev.playerId === this.localPlayerId) {
          this.localHitPulseUntil = nowMs + 800;
          this.carCamHitShake = 1.35;
        }
      } else if (ev.type === 'car_respawn') {
        if (ev.playerId === this.localPlayerId) soundEngine.playRevive();
        if (ev.pos) this.spawnBurst(ev.pos, '#38BDF8', 10);
      } else if (ev.type === 'car_jump') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarJump();
        if (ev.pos) this.spawnBurst(ev.pos, '#38BDF8', 8);
      } else if (ev.type === 'car_land') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarLand();
        if (ev.pos) this.spawnBurst(ev.pos, '#CBD5E1', 6);
      } else if (ev.type === 'car_wall_hit') {
        const isLocal = ev.playerId === this.localPlayerId;
        const recentLocalWallFx =
          isLocal && nowMs - (this.localColFxCooldown.get('__wall__') ?? 0) < 420;
        if (!recentLocalWallFx) {
          if (isLocal) {
            soundEngine.playCarCollision();
            this.carCamHitShake = Math.max(this.carCamHitShake, 0.24);
          }
          const wPos = ev.pos || this.resolveCarEventPos(ev);
          if (wPos) {
            this.spawnBurst(wPos, '#FDE68A', 4);
            this.spawnBurst(wPos, '#CBD5E1', 3);
          }
          const hitRig = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
          if (hitRig) hitRig.rig.suspDip = -0.04;
        }
      } else if (ev.type === 'car_collision') {
        const involvesLocal =
          ev.playerId === this.localPlayerId || ev.targetId === this.localPlayerId;
        const partnerId =
          ev.playerId === this.localPlayerId ? ev.targetId : ev.playerId;
        const recentLocalFx =
          involvesLocal &&
          Boolean(partnerId) &&
          performance.now() - (this.localColFxCooldown.get(partnerId!) ?? 0) < 420;
        if (involvesLocal && !recentLocalFx) {
          soundEngine.playCarCollision();
          this.carCamHitShake = Math.max(this.carCamHitShake, 0.22);
        }
        if (ev.pos && !recentLocalFx) {
          this.spawnBurst(ev.pos, '#FDE68A', 4);
          this.spawnBurst(ev.pos, '#CBD5E1', 3);
        }
        if (!recentLocalFx) {
          const rigA = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
          const rigB = ev.targetId ? this.carRigs.get(ev.targetId) : undefined;
          if (rigA) rigA.rig.suspDip = -0.04;
          if (rigB) rigB.rig.suspDip = -0.04;
        }
      } else if (ev.type === 'car_lap') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarLap();
      } else if (ev.type === 'car_oil_slip') {
        if (ev.playerId === this.localPlayerId) {
          soundEngine.playCarOilSlip();
          this.carCamHitShake = Math.max(this.carCamHitShake, 0.45);
        }
        const oPos = this.resolveCarEventPos(ev);
        if (oPos) {
          this.spawnBurst(oPos, '#38BDF8', 10);
          this.spawnBurst(oPos, '#1E293B', 8);
        }
      } else if (ev.type === 'car_mud_hit') {
        const mPos = ev.pos || this.resolveCarEventPos(ev);
        if (mPos) {
          this.spawnBurst(mPos, '#78350F', 10);
          this.spawnBurst(mPos, '#D97706', 8);
        }
      } else if (ev.type === 'car_knockout') {
        soundEngine.playCarKnockout();
        const kPos = ev.pos || this.resolveCarEventPos(ev);
        if (kPos) {
          this.spawnExplosion(kPos, 'explode');
          this.spawnBurst(kPos, '#F43F5E', 18);
          this.spawnBurst(kPos, '#FACC15', 14);
        }
        if (ev.playerId === this.localPlayerId) {
          this.carCamHitShake = 1.4;
        }
      } else if (ev.type === 'finish') {
        const localPl = snap.players.find((p) => p.playerId === this.localPlayerId);
        if (snap.carChaos) {
          const finId = ev.playerId || 'finisher';
          if (!this.celebratedFinishIds.has(finId)) {
            this.celebratedFinishIds.add(finId);
            const finPl = snap.players.find((p) => p.playerId === finId);
            this.circuitBuilder.triggerFinishCelebration(finPl?.carRank ?? 1);
          }
          if (ev.playerId === this.localPlayerId) {
            if (localPl?.carRank === 1) soundEngine.playVictory();
            else soundEngine.playCheckpoint();
          }
        } else {
          if (localPl && ev.teamId === localPl.teamId) soundEngine.playVictory();
          else soundEngine.playDefeat();
        }
        if (ev.pos) {
          this.spawnBurst(ev.pos, '#FACC15', 16);
          this.spawnBurst(ev.pos, '#06B6D4', 12);
        }
      }
    }
  }

  private updateCameraProjection(): void {
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const aspect = w / h;
    if (this.isHideSeekActive()) {
      this.camera.fov = aspect < 0.85 ? 0.88 : aspect < 1.2 ? 0.78 : 0.72;
    } else {
      this.camera.fov = aspect < 0.85 ? 1.08 : aspect < 1.2 ? 0.96 : 0.86;
    }
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    this.engine.resize();
    this.updateCameraProjection();
  };

  private startLoop(): void {
    const stepFrame = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDtMs = now - this.lastTime;

      // Hold simulation & intro clock until initial shaders/GLBs are warmed up so intro starts smoothly at t=0
      if (!this.sceneReady) {
        this.lastTime = now;
        return;
      }

      const dt = this.firstReadyFrame
        ? 0.016
        : Math.min(Math.max(rawDtMs / 1000, 0.001), 0.05);
      this.firstReadyFrame = false;
      this.lastTime = now;
      this.elapsed += dt;

      if (this.carCamOrbitKeyDir !== 0 && this.isCarChaosActive()) {
        this.carCamUserYaw += this.carCamOrbitKeyDir * 1.95 * dt;
      }

      this.updateParticles(dt);
      this.updateExplosions(dt);

      let snap: MatchSnapshot | null = null;
      if (this.carChaosSim) {
        this.carChaosSim.setInput(this.localPlayerId, this.input);
        const preSnap = this.carChaosSim.getSnapshot(this.localPlayerId);
        driveCarChaosBots(this.carChaosSim, this.carBotIds, preSnap, this.localBotDifficulty);
        snap = this.carChaosSim.step(dt);
        this.handleEvents(snap);
        if (snap.status === 'finished' && !this.finishedEmitted) {
          this.finishedEmitted = true;
          const localPl = snap.players.find((p) => p.playerId === this.localPlayerId);
          soundEngine[(localPl?.carRank ?? 9) === 1 ? 'playVictory' : 'playDefeat']();
          this.callbacks.onLocalFinish?.(snap);
        }
      } else if (this.hideSeekSim) {
        this.hideSeekSim.setInput(this.localPlayerId, this.input);
        this.driveHideSeekBots(dt);
        this.hideSeekSim.step(dt);
        snap = this.hideSeekSim.getSnapshotForPlayer(this.localPlayerId);
        this.handleEvents(snap);
        if (snap.status === 'finished' && !this.finishedEmitted) {
          this.finishedEmitted = true;
          const localPl = snap.players.find((p) => p.playerId === this.localPlayerId);
          const won =
            (snap.hideSeek?.winnerFaction === 'seeker' && localPl?.hsRole === 'seeker') ||
            (snap.hideSeek?.winnerFaction === 'hiders' && localPl?.hsRole === 'hider');
          soundEngine[won ? 'playVictory' : 'playDefeat']();
          this.callbacks.onLocalFinish?.(snap);
        }
      } else if (this.infectionSim) {
        this.infectionSim.setInput(this.localPlayerId, this.input);
        this.driveInfectionBots(dt);
        this.infectionSim.step(dt);
        snap = this.infectionSim.getSnapshotForPlayer(this.localPlayerId);
        this.handleEvents(snap);
        if (snap.status === 'finished' && !this.finishedEmitted) {
          this.finishedEmitted = true;
          const localPl = snap.players.find((p) => p.playerId === this.localPlayerId);
          const won =
            (snap.infection?.winnerFaction === 'survivors' && localPl?.role === 'survivor') ||
            (snap.infection?.winnerFaction === 'infected' && localPl?.role === 'infected');
          soundEngine[won ? 'playVictory' : 'playDefeat']();
          this.callbacks.onLocalFinish?.(snap);
        }
      } else if (this.localSim) {
        this.localSim.setInput(this.localPlayerId, this.input);
        this.driveSoloCPUInputs(this.elapsed);
        snap = this.localSim.step(dt);
        this.handleEvents(snap);
        if (snap.status === 'finished' && !this.finishedEmitted) {
          this.finishedEmitted = true;
          this.callbacks.onLocalFinish?.(snap);
        }
      } else if (this.latestServerSnap) {
        snap = this.latestServerSnap;
        const useItemEdge = Boolean(this.input.useItem) && !this.prevSentUseItem;
        this.prevSentUseItem = Boolean(this.input.useItem);
        const useItem2Edge = Boolean(this.input.useItem2) && !this.prevSentUseItem2;
        this.prevSentUseItem2 = Boolean(this.input.useItem2);
        const localPlayerForUse =
          snap.carChaos && snap.status === 'playing'
            ? snap.players.find((p) => p.playerId === this.localPlayerId)
            : undefined;
        const effectiveHeldForUse =
          snap.carChaos && snap.status === 'playing'
            ? this.getEffectiveHeldItems(localPlayerForUse)
            : null;
        if (useItemEdge) {
          if (!effectiveHeldForUse || effectiveHeldForUse.item1) {
            this.pendingUseItemEdge = true;
            this.pendingNetUseItem = true;
            if (snap.carChaos && snap.status === 'playing') {
              this.triggerOptimisticItemUse(1, snap);
            }
          }
        }
        if (useItem2Edge) {
          if (!effectiveHeldForUse || effectiveHeldForUse.item2) {
            this.pendingUseItem2Edge = true;
            this.pendingNetUseItem2 = true;
            if (snap.carChaos && snap.status === 'playing') {
              this.triggerOptimisticItemUse(2, snap);
            }
          }
        }
        const mx = quantizeAxis(this.input.moveX || 0);
        const mz = quantizeAxis(this.input.moveZ || 0);

        // Remote entities: advance the playout clock on the simulation timeline
        this.netInterp.advance(dt, now);

        if (snap.carChaos && snap.status === 'playing') {
          setCircuitTrack(snap.carChaos.trackId ?? 'classic');
          const localP = snap.players.find((p) => p.playerId === this.localPlayerId);
          if (this.predictor.active && localP) {
            const prePos = {
              x: this.predictor.state!.pos.x,
              y: this.predictor.state!.pos.y,
              z: this.predictor.state!.pos.z,
            };
            // Fixed-step (60 Hz) client-side prediction: the car responds instantly to input
            const n = this.predictor.advance(
              dt,
              mx,
              mz,
              () => {
                const v = this.pendingUseItemEdge || this.pendingNetUseItem;
                this.pendingUseItemEdge = false;
                this.pendingNetUseItem = false;
                return v;
              },
              () => {
                const v = this.pendingUseItem2Edge || this.pendingNetUseItem2;
                this.pendingUseItem2Edge = false;
                this.pendingNetUseItem2 = false;
                return v;
              },
              Boolean(localP.finished),
              now,
            );
            if (n > 0) {
              // Optimistic local item-box pickup feedback + predicted collision/jump/land FX
              if (!localP.finished && (localP.carDestroyedTimer ?? 0) <= 0 && this.predictor.state && now - this.lastOptBoxTime > 220) {
                const held = this.getEffectiveHeldItems(localP);
                if (!held.item1 || !held.item2) {
                  const curPos = this.predictor.state.pos;
                  for (const box of snap.carChaos.itemBoxes) {
                    if (!box.active || this.optimisticBoxes.has(box.id)) continue;
                    let hitBox = false;
                    for (let k = 1; k <= 3; k++) {
                      const f = k / 3;
                      const sx = prePos.x + (curPos.x - prePos.x) * f;
                      const sy = prePos.y + (curPos.y - prePos.y) * f;
                      const sz = prePos.z + (curPos.z - prePos.z) * f;
                      const dx = sx - box.pos.x;
                      const dz = sz - box.pos.z;
                      if (dx * dx + dz * dz <= 2.20 * 2.20 && Math.abs(sy - box.pos.y) < 2.6) {
                        hitBox = true;
                        break;
                      }
                    }
                    if (hitBox) {
                      const slot: 1 | 2 = !held.item1 ? 1 : 2;
                      this.optimisticBoxes.set(box.id, {
                        slot,
                        kind: box.kind,
                        expiresAt: now + 1200,
                      });
                      this.lastOptBoxTime = now;
                      soundEngine.playCarBox();
                      this.spawnBurst(box.pos, '#FACC15', 10);
                      break;
                    }
                  }
                }
              }
              const impacts = this.predictor.drainLocalImpacts();
              for (const imp of impacts) {
                if (imp.kind === 'wall') {
                  const lastWallFx = this.localColFxCooldown.get('__wall__') ?? 0;
                  if (now - lastWallFx > 280) {
                    this.localColFxCooldown.set('__wall__', now);
                    soundEngine.playCarCollision();
                    this.spawnBurst(imp.pos, '#FDE68A', 4);
                    this.spawnBurst(imp.pos, '#CBD5E1', 3);
                    const localRig = this.carRigs.get(this.localPlayerId);
                    if (localRig) localRig.rig.suspDip = -0.04;
                    this.carCamHitShake = Math.max(
                      this.carCamHitShake,
                      Math.min(0.28, imp.intensity * 0.03),
                    );
                  }
                } else if (imp.kind === 'car') {
                  const partnerId =
                    imp.slot !== undefined
                      ? this.slotToPlayerId.get(imp.slot) ?? `slot_${imp.slot}`
                      : '__car__';
                  const lastFx = this.localColFxCooldown.get(partnerId) ?? 0;
                  if (now - lastFx > 320) {
                    this.localColFxCooldown.set(partnerId, now);
                    soundEngine.playCarCollision();
                    this.spawnBurst(imp.pos, '#FDE68A', 4);
                    this.spawnBurst(imp.pos, '#CBD5E1', 3);
                    const localRig = this.carRigs.get(this.localPlayerId);
                    if (localRig) localRig.rig.suspDip = -0.04;
                    const partnerRig = this.carRigs.get(partnerId);
                    if (partnerRig) partnerRig.rig.suspDip = -0.04;
                    this.carCamHitShake = Math.max(
                      this.carCamHitShake,
                      Math.min(0.28, imp.intensity * 0.03),
                    );
                    if (imp.intensity > 8.5) {
                      this.localHitPulseUntil = performance.now() + 140;
                    }
                  }
                } else if (imp.kind === 'jump') {
                  soundEngine.playCarJump();
                  this.spawnBurst(imp.pos, '#38BDF8', 8);
                } else if (imp.kind === 'land') {
                  soundEngine.playCarLand();
                  this.spawnBurst(imp.pos, '#CBD5E1', 6);
                } else if (imp.kind === 'turbo') {
                  soundEngine.playCarTurbo();
                  this.spawnBurst(imp.pos, '#38BDF8', 10);
                }
              }
            }
            this.stepsSinceSend += n;
            this.sendPredictedInputs(now, useItemEdge || useItem2Edge);
          } else if (this.onSendInput && now - this.lastHeartbeatMs > 100) {
            // Nothing to simulate (wreck / waiting for first frame): keep the server input watchdog fed
            this.lastHeartbeatMs = now;
            this.onSendInput({
              ...this.input,
              moveX: 0,
              moveZ: 0,
              steps: [],
              netInterpMs: this.netInterp.delayMs,
            });
          }
        } else if (this.onSendInput) {
          this.inputSendAcc += dt;
          const sendInterval = snap.carChaos ? 0.05 : 0.020;
          const driveChanged =
            !snap.carChaos &&
            (Math.abs(mx - this.prevSentMoveX) > 0.25 ||
              Math.abs(mz - this.prevSentMoveZ) > 0.25 ||
              (mx === 0 && this.prevSentMoveX !== 0) ||
              (mz === 0 && this.prevSentMoveZ !== 0));
          if (
            this.inputSendAcc >= sendInterval ||
            useItemEdge ||
            useItem2Edge ||
            (driveChanged && this.inputSendAcc >= 0.008)
          ) {
            this.inputSendAcc = 0;
            this.prevSentMoveX = mx;
            this.prevSentMoveZ = mz;
            this.inputSeqCounter += 1;
            const sendUse1 = Boolean(this.input.useItem || this.pendingNetUseItem);
            const sendUse2 = Boolean(this.input.useItem2 || this.pendingNetUseItem2);
            this.pendingUseItemEdge = false;
            this.pendingUseItem2Edge = false;
            this.pendingNetUseItem = false;
            this.pendingNetUseItem2 = false;
            this.onSendInput({
              ...this.input,
              moveX: mx,
              moveZ: mz,
              useItem: sendUse1,
              useItem2: sendUse2,
              seq: this.inputSeqCounter,
            });
          }
        }
      }

      if (snap) {
        this.syncSceneToSnapshot(snap, this.elapsed, dt);
        this.hudThrottle += dt;
        const statusChanged = this.lastHudStatus !== snap.status;
        const cdChanged = this.lastHudCountdown !== snap.countdownSec;
        const introActiveNow = (snap.carChaos?.introElapsedMs ?? 0) > 0;
        const introActiveChanged = this.lastHudIntroActive !== introActiveNow;
        const hudInterval = snap.status === 'intro' ? 0.05 : 0.085;
        if (statusChanged || cdChanged || introActiveChanged || this.hudThrottle >= hudInterval) {
          this.hudThrottle = 0;
          this.lastHudStatus = snap.status;
          this.lastHudCountdown = snap.countdownSec;
          this.lastHudIntroActive = introActiveNow;
          const baseHudSnap = this.enrichSnapForHud(snap);
          const syncedBaseHudSnap =
            baseHudSnap.carChaos && baseHudSnap.status === 'intro' && this.introAnimSec > 0
              ? {
                  ...baseHudSnap,
                  carChaos: {
                    ...baseHudSnap.carChaos,
                    introElapsedMs: Math.round(this.introAnimSec * 1000),
                  },
                }
              : baseHudSnap;
          const predPose =
            !this.carChaosSim && syncedBaseHudSnap.carChaos && syncedBaseHudSnap.status === 'playing'
              ? this.getInterpolatedLocalCarPose(true)
              : null;
          if (predPose && this.localCarPred) {
            const pred = this.localCarPred;
            const hudSnap: MatchSnapshot = {
              ...syncedBaseHudSnap,
              players: syncedBaseHudSnap.players.map((pl) => {
                if (pl.playerId !== this.localPlayerId) return pl;
                const held = this.getEffectiveHeldItems(pl);
                return {
                  ...pl,
                  pos: {
                    x: predPose.x,
                    y: predPose.y,
                    z: predPose.z,
                  },
                  yaw: predPose.yaw,
                  carSpeed: Number(predPose.speed.toFixed(2)),
                  carGear: pred.gear ?? 1,
                  carSteer: Number(predPose.steerAngle.toFixed(3)),
                  carDrifting: pred.drifting,
                  carTurboTimer: Number(pred.turboTimer.toFixed(2)),
                  carHeldItem: held.item1,
                  carHeldItem2: held.item2,
                };
              }),
            };
            this.callbacks.onHudUpdate?.(hudSnap, this.localPlayerId);
          } else {
            this.callbacks.onHudUpdate?.(syncedBaseHudSnap, this.localPlayerId);
          }
        }
      }

      this.scene.render();
    };

    if (this.isSoftwareGl) {
      const tickSoft = () => {
        if (this.disposed) return;
        stepFrame();
        this.softTimerId = window.setTimeout(tickSoft, 48);
      };
      this.softTimerId = window.setTimeout(tickSoft, 16);
    } else {
      this.engine.runRenderLoop(stepFrame);
    }
  }

  private syncSceneToSnapshot(snap: MatchSnapshot, elapsed: number, dt: number): void {
    const isCarChaos = Boolean(snap.carChaos) || snap.worldId === 'circuit';
    const isHideSeek = !isCarChaos && (Boolean(snap.hideSeek) || snap.worldId === 'complex');
    const isInfection = !isCarChaos && (Boolean(snap.infection) || snap.worldId === 'lab');
    const isTopDownMode = isHideSeek || isInfection;

    const localPlayer: PlayerSimState | undefined =
      snap.players.find((p) => p.playerId === this.localPlayerId) || snap.players[0];

    if (isCarChaos) {
      const netActive =
        !this.carChaosSim && snap.status === 'playing' && this.netInterp.framesReceived > 0;

      let renderCarChaos = snap.carChaos;

      // Sync countdown & GO! audio cues cleanly once per transition
      if (snap.status === 'countdown') {
        if (snap.countdownSec > 0 && snap.countdownSec !== this.lastCountdownSpoken) {
          this.lastCountdownSpoken = snap.countdownSec;
          soundEngine.playCountdownBeep(false);
        }
      } else if (snap.status === 'playing' && this.lastMatchStatus === 'countdown') {
        soundEngine.playCountdownBeep(true);
      }
      this.lastMatchStatus = snap.status;

      const isIntro = snap.status === 'intro';
      if (this.cachedIntroOrderIds.length !== snap.players.length) {
        this.cachedIntroOrderIds = [...snap.players]
          .sort((a, b) => a.slotIndex - b.slotIndex)
          .map((pl) => pl.playerId);
      }
      const introSlotOrder = new Map<string, number>();
      this.cachedIntroOrderIds.forEach((id, idx) => introSlotOrder.set(id, idx));
      const introCount = Math.max(1, this.cachedIntroOrderIds.length);
      const sortedIntroPlayers = isIntro
        ? this.cachedIntroOrderIds
            .map((id) => snap.players.find((pl) => pl.playerId === id))
            .filter((pl): pl is PlayerSimState => Boolean(pl))
        : snap.players;

      if (isIntro) {
        const serverIntroSec = (snap.carChaos?.introElapsedMs ?? 0) / 1000;
        if (this.carChaosSim) {
          this.introAnimSec = serverIntroSec;
        } else if (serverIntroSec <= 0.001) {
          // Hold at t=0 until server confirms every player in the room is loaded
          this.introAnimSec = 0;
        } else {
          const sinceSnapSec = Math.max(
            0,
            Math.min(0.25, (performance.now() - this.lastServerSnapTime) / 1000),
          );
          const halfRttSec = Math.min(0.12, (this.measuredRttMs * 0.5) / 1000);
          const targetIntroSec = serverIntroSec + sinceSnapSec + halfRttSec;
          if (this.introAnimSec <= 0.001) {
            this.introAnimSec = targetIntroSec;
          } else {
            this.introAnimSec += dt;
            const diff = targetIntroSec - this.introAnimSec;
            if (Math.abs(diff) > 0.35) {
              this.introAnimSec = targetIntroSec;
            } else {
              this.introAnimSec += diff * Math.min(1, dt * 6.0);
            }
          }
        }
      }

      const visibleIds = new Set(snap.players.map((p) => p.playerId));
      for (const [id, entry] of this.carRigs.entries()) {
        if (!visibleIds.has(id)) {
          entry.rig.root.setEnabled(false);
          entry.shadow.isVisible = false;
        }
      }

      for (const p of snap.players) {
        let entry = this.carRigs.get(p.playerId);
        const skinId = p.skin?.characterId || 'fox';
        const skinColor = p.skin?.bodyColor || '';
        const effectiveCarCfg =
          p.carConfig ?? this.cachedCarCosmetics.get(p.playerId)?.carConfig ?? entry?.normalizedCfg;
        if (
          !entry ||
          (p.carConfig && entry.rawCarRef !== p.carConfig) ||
          entry.skinId !== skinId ||
          entry.skinColor !== skinColor
        ) {
          const cfg = normalizeCarConfig(effectiveCarCfg || DEFAULT_CAR_CONFIG);
          const cfgKey = `${cfg.modelId}_${cfg.bodyColor}_${cfg.paintFinish}_${cfg.wheelId}_${cfg.rimColor}_${cfg.spoilerId}_${cfg.decalId}_${cfg.trailId}_${skinId}_${skinColor}`;
          if (entry && entry.configKey !== cfgKey) {
            entry.rig.dispose();
            entry.shadow.dispose();
            this.carRigs.delete(p.playerId);
            entry = undefined;
          } else if (entry) {
            entry.rawCarRef = p.carConfig ?? entry.rawCarRef;
            entry.skinId = skinId;
            entry.skinColor = skinColor;
            entry.normalizedCfg = cfg;
          }
          if (!entry) {
            const rig = buildBabylonCarRig(this.scene, cfg, p.skin, this.shadowGen, p.playerId, {
              disableOutlines: this.quality !== 'high',
              lowDetail: this.quality === 'low',
            });
            rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
            rig.root.rotation.y = p.yaw;
            const shadowMat =
              cfg.modelId === 'hover_delorean'
                ? this.carContactShadowHoverMat
                : this.carContactShadowWheelMat;
            const shadow = createCarContactShadowMesh(
              this.scene,
              `carshadow_${p.playerId}`,
              cfg.modelId,
              shadowMat,
              1,
            );
            entry = {
              rig,
              shadow,
              configKey: cfgKey,
              rawCarRef: p.carConfig,
              skinId,
              skinColor,
              normalizedCfg: cfg,
              wasGrounded: p.grounded,
            };
            this.updateCarContactShadow(entry, p.grounded, p.carPitch ?? 0);
            this.carRigs.set(p.playerId, entry);
          }
        }

        if (isIntro) {
          const introTrackId =
            this.carChaosSim?.trackId ?? snap.carChaos?.trackId ?? CIRCUIT_TRACK_ID;
          const introTiming = getCarChaosIntroTiming(introTrackId);
          const arrivalStart = introTiming.mapCinematicSec;
          const arrivalEnd = arrivalStart + introTiming.arrivalSec;
          const t = this.introAnimSec;
          const isLocalIntroCar = p.playerId === this.localPlayerId;

          if (!isLocalIntroCar) {
            // Opponents & bots stay parked cleanly on their starting grid slots throughout the map intro
            entry.rig.root.setEnabled(true);
            entry.rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
            entry.rig.root.rotation.y = p.yaw;
            this.updateCarContactShadow(entry, true, 0);
            entry.rig.updateState({
              speed: 0,
              steer: 0,
              drifting: false,
              turboTimer: 0,
              shieldTimer: 0,
              hitTimer: 0,
              repairTimer: 0,
              destroyedTimer: 0,
              invulnTimer: 0,
              time: elapsed,
              dt,
              pitch: 0,
              roll: 0,
              suspOffset: 0,
              slipRatio: 0,
              hpRatio: 1,
              braking: false,
            });
            continue;
          }

          if (t < arrivalStart) {
            // Keep only the local player's car staged behind the grid until the map flyover completes
            entry.rig.root.setEnabled(false);
            entry.shadow.isVisible = false;
            continue;
          }

          entry.rig.root.setEnabled(true);
          const u = Math.max(
            0,
            Math.min(1, (t - arrivalStart) / Math.max(0.1, introTiming.arrivalSec)),
          );
          const isArriving = t < arrivalEnd && u < 0.995;

          const fwdX = Math.sin(p.yaw);
          const fwdZ = Math.cos(p.yaw);
          const rightX = fwdZ;
          const rightZ = -fwdX;

          // Arrival travel (0..0.94 arrives cleanly to grid slot; 0.94..1.0 settles suspension)
          const s = Math.min(1, u / 0.94);
          const sShaped = Math.pow(s, 0.82);
          const smoothArrival = 3 * sShaped * sShaped - 2 * sShaped * sShaped * sShaped;
          const backDist = 25.0 * (1 - smoothArrival);
          const latSway = Math.sin(s * Math.PI) * (p.slotIndex % 2 === 0 ? -0.42 : 0.42) * (1 - s);

          const visX = p.pos.x - fwdX * backDist + rightX * latSway;
          const visZ = p.pos.z - fwdZ * backDist + rightZ * latSway;
          const proj =
            backDist > 0.05
              ? projectToCircuit(
                  visX,
                  visZ,
                  false,
                  CIRCUIT_POINT_TO_POINT ? undefined : CIRCUIT_FINISH_SAMPLE_IDX,
                )
              : null;
          const visY = proj ? proj.groundY + 0.08 : p.pos.y;
          const yawWeave = isArriving ? Math.cos(s * Math.PI * 1.5) * 0.032 * (1 - s) : 0;

          entry.rig.root.position.set(visX, visY, visZ);
          entry.rig.root.rotation.y = p.yaw + yawWeave;
          this.updateCarContactShadow(entry, true, 0);

          const visSpeed = !isArriving
            ? 0
            : u < 0.94
              ? 32.0 *
                Math.pow(Math.sin(Math.min(1, s) * Math.PI), 0.72) *
                (1 - Math.max(0, (s - 0.65) / 0.35) * 0.75)
              : 0;
          const isBrakingPhase = isArriving && u >= 0.56 && u <= 0.94;
          const isReboundPhase = isArriving && u > 0.92;
          const visPitch = !isArriving
            ? 0
            : u < 0.48
              ? 0.032 * Math.sin((u / 0.48) * Math.PI)
              : isBrakingPhase
                ? -0.088 * Math.sin(((u - 0.56) / 0.38) * Math.PI)
                : isReboundPhase
                  ? 0.022 * Math.sin(((u - 0.92) / 0.08) * Math.PI)
                  : 0;
          const visSteer = isArriving ? -yawWeave * 3.5 : 0;
          const visSusp = isBrakingPhase ? -0.028 * Math.sin(((u - 0.56) / 0.38) * Math.PI) : 0;

          if (isArriving && u >= 0.03 && !this.introApproachTriggered.has(0)) {
            this.introApproachTriggered.add(0);
            soundEngine.playIntroCarApproach(1.0);
          }
          if (isArriving && u >= 0.58 && !this.introBrakeTriggered.has(0)) {
            this.introBrakeTriggered.add(0);
            soundEngine.playIntroCarBrake();
          }

          entry.rig.updateState({
            speed: visSpeed,
            steer: visSteer,
            drifting: false,
            turboTimer: isArriving && u < 0.42 ? 0.35 : 0,
            shieldTimer: 0,
            hitTimer: 0,
            repairTimer: 0,
            destroyedTimer: 0,
            invulnTimer: 0,
            time: elapsed,
            dt,
            pitch: visPitch,
            roll: yawWeave * 0.6,
            suspOffset: visSusp,
            slipRatio: isBrakingPhase ? 0.42 : 0,
            hpRatio: 1,
            braking: isBrakingPhase,
          });
          continue;
        }

        const usePred =
          !this.carChaosSim &&
          p.playerId === this.localPlayerId &&
          snap.status === 'playing' &&
          (p.carDestroyedTimer ?? 0) <= 0 &&
          !p.carEliminated &&
          this.localCarPred !== null;

        const predRp =
          !usePred &&
          netActive &&
          this.predictor.active &&
          p.playerId !== this.localPlayerId &&
          !p.finished &&
          !p.carEliminated &&
          (p.carDestroyedTimer ?? 0) <= 0
            ? this.predictor.getRemoteRenderPose(p.slotIndex)
            : null;
        const rp = predRp ?? (!usePred && netActive ? this.netInterp.sample(p.slotIndex) : null);

        let targetX = p.pos.x;
        let targetY = p.pos.y;
        let targetZ = p.pos.z;
        let targetYaw = p.yaw;
        let remoteSpd = p.carSpeed ?? 0;
        let remoteSteer = p.carSteer ?? 0;
        let remotePitch = p.carPitch;
        let remoteRoll = p.carRoll;
        let remoteSusp = p.carSuspOffset;
        let remoteSlip = p.carSlipRatio;

        const predPose = usePred ? this.getInterpolatedLocalCarPose(true) : null;
        if (predPose) {
          targetX = predPose.x;
          targetY = predPose.y;
          targetZ = predPose.z;
          targetYaw = predPose.yaw;
        } else if (rp) {
          targetX = rp.x;
          targetY = rp.y;
          targetZ = rp.z;
          targetYaw = rp.yaw;
          remoteSpd = rp.speed;
          remoteSteer = rp.steer;
          remotePitch = rp.pitch;
          remoteRoll = rp.roll;
          remoteSusp = rp.susp;
          remoteSlip = rp.slip;
          if (rp.mode !== 'interp' && !p.finished && !p.carEliminated && (p.carDestroyedTimer ?? 0) <= 0) {
            // Dead-reckoning during a network stall: keep the car inside guardrails & on the road surface
            const exProj = projectToCircuit(targetX, targetZ, rp.onShortcut, rp.sampleHint);
            const maxExLat = Math.max(1.4, exProj.halfWidth - 1.05);
            const sideSign = exProj.signedLateral >= 0 ? 1 : -1;
            if (
              exProj.absLateral > maxExLat &&
              !isForkJunctionOpen(exProj.onShortcut, exProj.sample.idx, sideSign)
            ) {
              targetX = exProj.sample.pos.x + exProj.sample.right.x * sideSign * maxExLat;
              targetZ = exProj.sample.pos.z + exProj.sample.right.z * sideSign * maxExLat;
            }
            if (rp.grounded) targetY = exProj.groundY + 0.08;
          }
        }

        entry.rig.root.setEnabled(true);
        if (
          !Number.isFinite(targetX) ||
          !Number.isFinite(targetY) ||
          !Number.isFinite(targetZ) ||
          !Number.isFinite(targetYaw)
        ) {
          targetX = p.pos.x;
          targetY = p.pos.y;
          targetZ = p.pos.z;
          targetYaw = p.yaw;
        }
        const visDist = Math.hypot(
          targetX - entry.rig.root.position.x,
          targetZ - entry.rig.root.position.z,
        );
        // Predicted local car and net-interpolated remote cars are already smooth: apply directly
        const alpha = this.carChaosSim || usePred || rp || visDist > 16 ? 1 : 1 - Math.exp(-14 * dt);
        entry.rig.root.position.x += (targetX - entry.rig.root.position.x) * alpha;
        entry.rig.root.position.y += (targetY - entry.rig.root.position.y) * alpha;
        entry.rig.root.position.z += (targetZ - entry.rig.root.position.z) * alpha;

        let dyaw = targetYaw - entry.rig.root.rotation.y;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        entry.rig.root.rotation.y += dyaw * alpha;

        const isGrounded = usePred ? this.localCarPred!.grounded : rp ? rp.grounded : p.grounded;
        if (entry.wasGrounded === false && isGrounded) {
          entry.rig.suspDip = -0.065;
        }
        entry.wasGrounded = isGrounded;

        const carPitchVal = predPose ? predPose.pitch : (remotePitch ?? 0);
        this.updateCarContactShadow(entry, isGrounded, carPitchVal);

        const spd = predPose ? predPose.speed : remoteSpd;
        const isDrifting = usePred ? this.localCarPred!.drifting : rp ? rp.drifting : Boolean(p.carDrifting);
        const prevSpd = this.prevCarSpeeds.get(p.playerId) ?? spd;
        this.prevCarSpeeds.set(p.playerId, spd);
        const isLocalCar = p.playerId === this.localPlayerId;
        const carBraking = isLocalCar
          ? ((spd > 4 && (this.input.grab || this.input.moveZ > 0.15)) ||
             (spd < -4 && this.input.moveZ < -0.15) ||
             isDrifting)
          : isDrifting || (spd > 6 && prevSpd - spd > 8.5 * Math.max(dt, 0.016));
        const hpRatio = (p.carHp ?? 100) / Math.max(1, p.carMaxHp ?? 100);

        {
          const cp = this.camera.position;
          const rp = entry.rig.root.position;
          const dx = cp.x - rp.x;
          const dy = cp.y - rp.y;
          const dz = cp.z - rp.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          const isLocal = p.playerId === this.localPlayerId;
          const lod = isLocal || d2 < 28 * 28 ? 0 : d2 < 65 * 65 ? 1 : 2;
          entry.rig.setLodLevel(lod);
        }

        const nowPerfMs = performance.now();
        const effectiveHitTimer =
          p.playerId === this.localPlayerId && this.localHitPulseUntil > nowPerfMs
            ? Math.max(p.carHitTimer ?? 0, (this.localHitPulseUntil - nowPerfMs) / 1000)
            : (p.carHitTimer ?? 0);

        entry.rig.updateState({
          speed: spd,
          steer: predPose ? predPose.steerAngle : remoteSteer,
          drifting: isDrifting,
          turboTimer: usePred ? this.localCarPred!.turboTimer : (p.carTurboTimer ?? 0),
          shieldTimer: p.carShieldTimer ?? 0,
          hitTimer: effectiveHitTimer,
          repairTimer: p.carRepairTimer ?? 0,
          destroyedTimer: p.carDestroyedTimer ?? 0,
          invulnTimer: p.carInvulnTimer ?? 0,
          time: elapsed,
          dt,
          pitch: predPose ? predPose.pitch : remotePitch,
          roll: predPose ? predPose.roll : remoteRoll,
          suspOffset: predPose ? predPose.suspPos : remoteSusp,
          slipRatio: predPose ? predPose.slipRatio : remoteSlip,
          hpRatio,
          braking: carBraking,
        });

        if (p.finished && snap.status === 'playing' && !this.celebratedFinishIds.has(p.playerId)) {
          this.celebratedFinishIds.add(p.playerId);
          this.circuitBuilder.triggerFinishCelebration(p.carRank ?? 1);
        }
      }

      this.netInterp.endFrame();

      if (renderCarChaos) {
        const nowPerf = performance.now();

        // 1) Optimistic box hide until server confirms
        let alignedBoxes = renderCarChaos.itemBoxes;
        if (!this.carChaosSim && this.optimisticBoxes.size > 0) {
          for (const [bId, ob] of this.optimisticBoxes.entries()) {
            const srvB = alignedBoxes.find((b) => b.id === bId);
            if (nowPerf > ob.expiresAt || (srvB && !srvB.active)) {
              this.optimisticBoxes.delete(bId);
            }
          }
          if (this.optimisticBoxes.size > 0) {
            alignedBoxes = alignedBoxes.map((b) =>
              this.optimisticBoxes.has(b.id) ? { ...b, active: false } : b,
            );
          }
        }

        // 2) Missiles: sample local-owner missiles onto predictor.renderTime & retire optimistic ones 1:1
        const currentSrvProjIds = new Set(renderCarChaos.projectiles.map((pr) => pr.id));
        for (const oldId of this.knownLocalProjIds) {
          if (!currentSrvProjIds.has(oldId)) this.knownLocalProjIds.delete(oldId);
        }
        const localPredTime =
          netActive && this.predictor.active ? this.predictor.renderTime : null;
        const sinceSnapSec = Math.max(
          0,
          Math.min(0.25, (nowPerf - this.lastServerSnapTime) / 1000),
        );

        let alignedProjs: CarProjectileState[] = renderCarChaos.projectiles.map((pr) => {
          const isLocalOwner = pr.ownerId === this.localPlayerId;
          if (isLocalOwner && !this.knownLocalProjIds.has(pr.id)) {
            this.knownLocalProjIds.add(pr.id);
            const matchIdx = this.optimisticMissiles.findIndex((om) => om.kind === pr.kind);
            if (matchIdx >= 0) {
              this.optimisticMissiles.splice(matchIdx, 1);
            }
          }

          const q = netActive
            ? isLocalOwner && localPredTime !== null
              ? this.netInterp.sampleProjectileAt(projectileNumericId(pr.id), localPredTime)
              : this.netInterp.sampleProjectile(projectileNumericId(pr.id))
            : null;
          let px = q ? q.x : pr.pos.x;
          let py = q ? q.y : pr.pos.y;
          let pz = q ? q.z : pr.pos.z;
          const pyaw = q ? q.yaw : pr.yaw;

          if (!q && isLocalOwner && !this.carChaosSim && sinceSnapSec > 0.002) {
            px += Math.sin(pyaw) * pr.speed * sinceSnapSec;
            pz += Math.cos(pyaw) * pr.speed * sinceSnapSec;
          }

          const maxLife =
            pr.kind === 'straight_rocket' ? 2.6 : pr.kind === 'leader_missile' ? 11.5 : 8.5;
          const isFresh = pr.life > maxLife - 0.35;
          const ownerEntry = this.carRigs.get(pr.ownerId);
          if (ownerEntry && isFresh) {
            const op = ownerEntry.rig.root.position;
            const oYaw = ownerEntry.rig.root.rotation.y;
            const fX = Math.sin(oYaw);
            const fZ = Math.cos(oYaw);
            const fwdProj = (px - op.x) * fX + (pz - op.z) * fZ;
            if (fwdProj < 2.8) {
              const push = 2.8 - fwdProj;
              px += fX * push;
              pz += fZ * push;
              const mProj = projectToCircuit(px, pz);
              py = mProj.groundY + (pr.kind === 'leader_missile' ? 3.4 : 0.72);
            }
          }

          return q || px !== pr.pos.x || pz !== pr.pos.z
            ? { ...pr, pos: { x: px, y: py, z: pz }, yaw: pyaw }
            : pr;
        });

        if (!this.carChaosSim && this.optimisticMissiles.length > 0) {
          const activeOpt: typeof this.optimisticMissiles = [];
          for (const om of this.optimisticMissiles) {
            if (nowPerf > om.expiresAt) continue;
            om.life -= dt;
            if (om.life <= 0) continue;
            const tgtEntry = om.targetId ? this.carRigs.get(om.targetId) : undefined;
            if (om.kind === 'straight_rocket') {
              om.pos.x += Math.sin(om.yaw) * om.speed * dt;
              om.pos.z += Math.cos(om.yaw) * om.speed * dt;
            } else if (tgtEntry) {
              const tp = tgtEntry.rig.root.position;
              const dTgt = Math.hypot(tp.x - om.pos.x, tp.z - om.pos.z);
              if (dTgt > 1.2) {
                const desiredYaw = Math.atan2(tp.x - om.pos.x, tp.z - om.pos.z);
                const diff = wrapAngleRad(desiredYaw - om.yaw);
                const maxTurn = (om.kind === 'leader_missile' ? 8.4 : 6.4) * dt;
                om.yaw = wrapAngleRad(om.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
                const move = Math.min(om.speed * dt, Math.max(0, dTgt - 1.0));
                om.pos.x += Math.sin(om.yaw) * move;
                om.pos.z += Math.cos(om.yaw) * move;
              }
            } else {
              om.pos.x += Math.sin(om.yaw) * om.speed * dt;
              om.pos.z += Math.cos(om.yaw) * om.speed * dt;
            }
            const pProj = projectToCircuit(om.pos.x, om.pos.z, om.onShortcut, om.sampleHint);
            om.onShortcut = pProj.onShortcut;
            om.sampleHint = pProj.sample.idx;
            if (om.kind === 'leader_missile') {
              const dToTgt = tgtEntry
                ? Math.hypot(
                    tgtEntry.rig.root.position.x - om.pos.x,
                    tgtEntry.rig.root.position.z - om.pos.z,
                  )
                : 999;
              const diveAlpha = Math.max(0, Math.min(1, (dToTgt - 4) / 22));
              om.pos.y = pProj.groundY + 0.9 + diveAlpha * 2.5;
            } else {
              om.pos.y = pProj.groundY + 0.72;
            }
            activeOpt.push(om);
            alignedProjs.push({
              id: om.id,
              kind: om.kind,
              ownerId: om.ownerId,
              targetId: om.targetId,
              pos: { ...om.pos },
              yaw: om.yaw,
              speed: om.speed,
              life: om.life,
            });
          }
          this.optimisticMissiles = activeOpt;
        }

        // 2b) Placed hazards (oil slick, mud trap, bomb): optimistic drop + 1:1 server ID retirement
        let alignedBombs: CarBombState[] = renderCarChaos.bombs || [];
        const currentSrvBombIds = new Set(alignedBombs.map((b) => b.id));
        for (const oldId of this.knownLocalBombIds) {
          if (!currentSrvBombIds.has(oldId)) this.knownLocalBombIds.delete(oldId);
        }
        for (const b of alignedBombs) {
          if (b.ownerId === this.localPlayerId && !this.knownLocalBombIds.has(b.id)) {
            this.knownLocalBombIds.add(b.id);
            const bKind = b.kind ?? 'bomb';
            const matchIdx = this.optimisticBombs.findIndex((ob) => ob.kind === bKind);
            if (matchIdx >= 0) {
              this.optimisticBombs.splice(matchIdx, 1);
            }
          }
        }
        if (!this.carChaosSim && this.optimisticBombs.length > 0) {
          const activeOptBombs: typeof this.optimisticBombs = [];
          const nextBombs: CarBombState[] = [...alignedBombs];
          for (const ob of this.optimisticBombs) {
            if (nowPerf > ob.expiresAt) continue;
            activeOptBombs.push(ob);
            nextBombs.push({
              id: ob.id,
              kind: ob.kind,
              ownerId: ob.ownerId,
              pos: ob.pos,
              armTimer: ob.armTimer,
            });
          }
          this.optimisticBombs = activeOptBombs;
          alignedBombs = nextBombs;
        }

        // 3) Center all electric shockwaves strictly around their caster car's live rendered position + 1:1 retirement
        const currentSrvSwIds = new Set(renderCarChaos.shockwaves.map((sw) => sw.id));
        for (const oldId of this.knownLocalSwIds) {
          if (!currentSrvSwIds.has(oldId)) this.knownLocalSwIds.delete(oldId);
        }
        let alignedShockwaves: CarShockwaveState[] = renderCarChaos.shockwaves.map((sw) => {
          if (sw.ownerId === this.localPlayerId && !this.knownLocalSwIds.has(sw.id)) {
            this.knownLocalSwIds.add(sw.id);
            if (this.optimisticShockwaves.length > 0) {
              this.optimisticShockwaves.shift();
            }
          }
          const ownerEntry = this.carRigs.get(sw.ownerId);
          const pos = ownerEntry
            ? {
                x: ownerEntry.rig.root.position.x,
                y: ownerEntry.rig.root.position.y + 0.55,
                z: ownerEntry.rig.root.position.z,
              }
            : sw.pos;
          return {
            ...sw,
            pos,
          };
        });

        if (!this.carChaosSim && this.optimisticShockwaves.length > 0) {
          const activeSwOpt: typeof this.optimisticShockwaves = [];
          for (const osw of this.optimisticShockwaves) {
            osw.life -= dt;
            if (osw.life <= 0 || nowPerf > osw.expiresAt) continue;
            const frac = 1 - osw.life / osw.maxLife;
            osw.radius = 1.6 + (osw.maxRadius - 1.6) * Math.max(0, Math.min(1, frac));
            const ownerEntry = this.carRigs.get(osw.ownerId);
            const op = ownerEntry?.rig.root.position;
            const pos = op
              ? { x: op.x, y: op.y + 0.55, z: op.z }
              : this.localCarPred
                ? {
                    x: this.localCarPred.pos.x + this.predictor.errX,
                    y: this.localCarPred.pos.y + 0.55,
                    z: this.localCarPred.pos.z + this.predictor.errZ,
                  }
                : { x: 0, y: 0.55, z: 0 };
            activeSwOpt.push(osw);
            alignedShockwaves.push({
              id: osw.id,
              ownerId: osw.ownerId,
              pos,
              radius: osw.radius,
              maxRadius: osw.maxRadius,
              life: osw.life,
              maxLife: osw.maxLife,
            });
          }
          this.optimisticShockwaves = activeSwOpt;
        }

        if (
          alignedBoxes !== renderCarChaos.itemBoxes ||
          alignedProjs !== renderCarChaos.projectiles ||
          alignedBombs !== renderCarChaos.bombs ||
          alignedShockwaves !== renderCarChaos.shockwaves
        ) {
          renderCarChaos = {
            ...renderCarChaos,
            itemBoxes: alignedBoxes,
            projectiles: alignedProjs,
            bombs: alignedBombs,
            shockwaves: alignedShockwaves,
          };
        }
      }

      this.circuitBuilder.updateDynamicCircuitState(
        renderCarChaos,
        elapsed,
        snap.countdownSec,
        this.camera.position,
      );

      if (isIntro && localPlayer) {
        this.updateIntroCameraAndAudio(sortedIntroPlayers, localPlayer, introCount, dt);
        return;
      }
      this.restoreIntroFog();

      if (localPlayer) {
        const aspect =
          Math.max(1, this.canvas.clientWidth || window.innerWidth) /
          Math.max(1, this.canvas.clientHeight || window.innerHeight);

        const localFinishedLive =
          snap.status === 'playing' &&
          (Boolean(localPlayer.finished) || Boolean(localPlayer.carEliminated));
        const ARRIVAL_CINE_SEC = localPlayer.carEliminated && !localPlayer.finished ? 1.2 : 2.85;

        if (localFinishedLive) {
          this.localFinishCinematicTimer += dt;
          if (this.localFinishCinematicTimer < ARRIVAL_CINE_SEC) {
            this.finishCamPhase = 'arrival';
          } else {
            this.finishCamPhase = 'spectate';
          }
        } else {
          this.localFinishCinematicTimer = 0;
          this.finishCamPhase = 'none';
        }

        if (this.finishCamPhase === 'arrival') {
          const focusEntry = this.carRigs.get(localPlayer.playerId);
          const lpPos = focusEntry ? focusEntry.rig.root.position : localPlayer.pos;
          const lpYaw = focusEntry ? focusEntry.rig.root.rotation.y : localPlayer.yaw;
          const u = Math.max(0, Math.min(1, this.localFinishCinematicTimer / ARRIVAL_CINE_SEC));
          const ease = u * u * (3 - 2 * u);

          // Dramatic sweeping arc around the car as it glides across the finish into its parking bay
          const orbitSign = (localPlayer.slotIndex % 2 === 0 ? 1 : -1);
          const sweepAngle = lpYaw + orbitSign * (0.42 + ease * 1.48);
          const camDist = 7.6 - 1.4 * ease;
          const camHeight = 3.2 - 1.15 * Math.sin(ease * Math.PI * 0.75) + 0.6 * ease;
          const desiredX = lpPos.x - Math.sin(sweepAngle) * camDist;
          const desiredY = lpPos.y + camHeight;
          const desiredZ = lpPos.z - Math.cos(sweepAngle) * camDist;

          this.cameraPosSmooth.x = damp(this.cameraPosSmooth.x, desiredX, 6.5, dt);
          this.cameraPosSmooth.y = damp(this.cameraPosSmooth.y, desiredY, 6.5, dt);
          this.cameraPosSmooth.z = damp(this.cameraPosSmooth.z, desiredZ, 6.5, dt);

          this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, lpPos.x, 10, dt);
          this.cameraLookSmooth.y = damp(this.cameraLookSmooth.y, lpPos.y + 0.95, 10, dt);
          this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, lpPos.z, 10, dt);

          this.camera.fov = damp(this.camera.fov, aspect < 0.85 ? 0.96 : 0.80, 7, dt);
          this.camera.position.copyFrom(this.cameraPosSmooth);
          this.camera.upVector.set(0, 1, 0);
          this.camera.setTarget(this.cameraLookSmooth);
          this.updateCircuitKeyLight(lpPos.x, lpPos.y, lpPos.z);

          const modelId = this.getCachedModelId(localPlayer);
          const coastSpd = localPlayer.carSpeed ?? 0;
          if (!localPlayer.carEliminated && u < 0.72 && Math.abs(coastSpd) > 2.5) {
            soundEngine.updateCarEngine(coastSpd, 0, false, coastSpd > 6, false, false, 1, modelId);
          } else {
            soundEngine.stopCarEngine();
          }
          return;
        }

        let cameraTarget = localPlayer;
        if (this.finishCamPhase === 'spectate') {
          const unfinished = snap.players.filter(
            (pl) => !pl.finished && !pl.carEliminated && pl.playerId !== this.localPlayerId,
          );
          if (unfinished.length > 0) {
            const idx = ((this.spectateIndex % unfinished.length) + unfinished.length) % unfinished.length;
            cameraTarget = unfinished[idx];
          }
        }

        const focusEntry = this.carRigs.get(cameraTarget.playerId);
        const lpPos = focusEntry ? focusEntry.rig.root.position : cameraTarget.pos;
        const targetCarYaw = focusEntry ? focusEntry.rig.root.rotation.y : cameraTarget.yaw;

        let cyDiff = targetCarYaw - this.carCamYawSmooth;
        while (cyDiff > Math.PI) cyDiff -= Math.PI * 2;
        while (cyDiff < -Math.PI) cyDiff += Math.PI * 2;
        this.carCamYawSmooth += cyDiff * Math.min(1, dt * 7.5);

        let uyDiff = this.carCamUserYaw - this.carCamUserYawSmooth;
        while (uyDiff > Math.PI) uyDiff -= Math.PI * 2;
        while (uyDiff < -Math.PI) uyDiff += Math.PI * 2;
        this.carCamUserYawSmooth += uyDiff * Math.min(1, dt * 16);
        this.carCamUserPitchSmooth = damp(
          this.carCamUserPitchSmooth,
          Math.max(-0.22, Math.min(0.45, this.carCamUserPitch)),
          14,
          dt,
        );

        const targetUsesPred =
          !this.carChaosSim &&
          cameraTarget.playerId === this.localPlayerId &&
          snap.status === 'playing' &&
          (cameraTarget.carDestroyedTimer ?? 0) <= 0 &&
          this.localCarPred !== null;
        const targetTurbo = targetUsesPred ? this.localCarPred!.turboTimer : (cameraTarget.carTurboTimer ?? 0);

        this.carCamHitShake = Math.max(0, this.carCamHitShake - dt * 2.6);
        const shakeAmp = Math.max(
          (cameraTarget.carHitTimer ?? 0) > 0 ? 0.14 : 0,
          this.carCamHitShake * 0.24,
        );
        const shake = shakeAmp > 0 ? Math.sin(elapsed * 55) * shakeAmp : 0;

        if (this.carCamMode === 'hood') {
          const targetModelId = this.getCachedModelId(cameraTarget);
          const mount = HOOD_CAM_MOUNTS[targetModelId] || HOOD_CAM_MOUNTS.race;
          const bodyOffY = focusEntry ? focusEntry.rig.bodyPivot.position.y : 0;
          const carFwdX = Math.sin(targetCarYaw);
          const carFwdZ = Math.cos(targetCarYaw);

          const hoodBaseFov = aspect < 0.85 ? 1.14 : aspect < 1.2 ? 1.02 : 0.94;
          const hoodFov = targetTurbo > 0 ? hoodBaseFov + 0.11 : hoodBaseFov;
          this.camera.fov = damp(this.camera.fov, hoodFov, 8, dt);

          const camX = lpPos.x + carFwdX * mount.z + shake * 0.35;
          const camY = lpPos.y + bodyOffY + mount.y + shake * 0.2;
          const camZ = lpPos.z + carFwdZ * mount.z;

          const lookYaw = targetCarYaw + this.carCamUserYawSmooth;
          const lookFwdX = Math.sin(lookYaw);
          const lookFwdZ = Math.cos(lookYaw);
          const pitchDrop = mount.lookDropY + Math.sin(this.carCamUserPitchSmooth) * 4.2;
          const lookX = camX + lookFwdX * mount.lookAhead;
          const lookY = camY - pitchDrop;
          const lookZ = camZ + lookFwdZ * mount.lookAhead;

          this.cameraPosSmooth.set(camX, camY, camZ);
          this.cameraLookSmooth.set(lookX, lookY, lookZ);
          this.carCamYawSmooth = targetCarYaw;

          this.camera.position.copyFrom(this.cameraPosSmooth);
          this.camera.upVector.set(0, 1, 0);
          this.camera.setTarget(this.cameraLookSmooth);
          this.updateCircuitKeyLight(lpPos.x, lpPos.y, lpPos.z);
        } else {
          const extraZoom = this.carCamScale - 1.0;
          const zoomFovAdd =
            extraZoom >= 0 ? Math.min(0.18, extraZoom * 0.21) : extraZoom * 0.18;
          const zoomDistMult = Math.max(0.55, this.carCamScale);
          const zoomHeightAdd = extraZoom >= 0 ? extraZoom * 5.2 : extraZoom * 2.5;

          const baseFov = (aspect < 0.85 ? 1.12 : aspect < 1.2 ? 0.98 : 0.88) + zoomFovAdd;
          const targetFov = targetTurbo > 0 ? baseFov + 0.14 : baseFov;
          this.camera.fov = damp(this.camera.fov, targetFov, 7, dt);

          const camYaw = this.carCamYawSmooth + this.carCamUserYawSmooth;
          const baseDist = (aspect < 0.85 ? 9.4 : 8.2) * zoomDistMult;
          const baseHeight = (aspect < 0.85 ? 4.3 : 3.6) + zoomHeightAdd;
          const camDist = baseDist * Math.cos(this.carCamUserPitchSmooth * 0.65);
          const camHeight = baseHeight + Math.sin(this.carCamUserPitchSmooth) * 3.8;
          const camFwdX = Math.sin(camYaw);
          const camFwdZ = Math.cos(camYaw);
          const carFwdX = Math.sin(this.carCamYawSmooth);
          const carFwdZ = Math.cos(this.carCamYawSmooth);

          const desiredX = lpPos.x - camFwdX * camDist + shake;
          const desiredY = lpPos.y + camHeight + shake * 0.55;
          const desiredZ = lpPos.z - camFwdZ * camDist;

          this.cameraPosSmooth.x = damp(this.cameraPosSmooth.x, desiredX, 12, dt);
          this.cameraPosSmooth.y = damp(this.cameraPosSmooth.y, desiredY, 10, dt);
          this.cameraPosSmooth.z = damp(this.cameraPosSmooth.z, desiredZ, 12, dt);

          const orbitFocusBlend = Math.min(
            1,
            Math.abs(Math.sin(this.carCamUserYawSmooth * 0.5)) * 1.45,
          );
          const lookAhead =
            (3.8 + (extraZoom >= 0 ? extraZoom * 2.8 : extraZoom * 2.0)) * (1 - orbitFocusBlend);
          const lookX = lpPos.x + carFwdX * lookAhead;
          const lookY = lpPos.y + 1.2 - orbitFocusBlend * 0.2;
          const lookZ = lpPos.z + carFwdZ * lookAhead;

          this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, lookX, 14, dt);
          this.cameraLookSmooth.y = damp(this.cameraLookSmooth.y, lookY, 14, dt);
          this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, lookZ, 14, dt);

          this.camera.position.copyFrom(this.cameraPosSmooth);
          this.camera.upVector.set(0, 1, 0);
          this.camera.setTarget(this.cameraLookSmooth);
          this.updateCircuitKeyLight(lpPos.x, lpPos.y, lpPos.z);
        }

        const localModelId = this.getCachedModelId(localPlayer);
        if (snap.status === 'finished') {
          soundEngine.stopCarEngine();
          soundEngine.startPodiumMusic();
        } else if (localFinishedLive) {
          soundEngine.stopCarEngine();
        } else if (snap.status === 'playing') {
          const usePred =
            !this.carChaosSim &&
            (localPlayer.carDestroyedTimer ?? 0) <= 0 &&
            this.localCarPred !== null;
          const speed = usePred ? this.localCarPred!.speed : localPlayer.carSpeed ?? 0;
          const isDrifting = usePred ? this.localCarPred!.drifting : Boolean(localPlayer.carDrifting);
          const braking =
            (speed > 4 && this.input.moveZ > 0.15) ||
            (speed < -4 && this.input.moveZ < -0.15) ||
            isDrifting;
          const gear = usePred ? (this.localCarPred!.gear ?? 1) : (localPlayer.carGear ?? 1);
          const activeTurbo = usePred
            ? this.localCarPred!.turboTimer > 0
            : (localPlayer.carTurboTimer ?? 0) > 0;
          soundEngine.updateCarEngine(
            speed,
            -this.input.moveZ,
            activeTurbo,
            braking,
            (localPlayer.carDestroyedTimer ?? 0) > 0,
            isDrifting,
            gear,
            localModelId,
          );
        } else {
          soundEngine.updateCarEngine(
            0,
            this.input.moveZ < -0.15 ? 0.35 : 0,
            false,
            false,
            false,
            false,
            1,
            localModelId,
          );
        }
      }
      return;
    }

    let focusPlayer: PlayerSimState | undefined = localPlayer;
    if (localPlayer && isHideSeek && localPlayer.alive === false) {
      const aliveCandidates = snap.players.filter((pl) => pl.alive !== false);
      if (aliveCandidates.length > 0) {
        const idx =
          ((this.spectateIndex % aliveCandidates.length) + aliveCandidates.length) %
          aliveCandidates.length;
        focusPlayer = aliveCandidates[idx];
      }
    } else if (localPlayer && isInfection && localPlayer.alive === false) {
      focusPlayer = snap.players.find((pl) => pl.alive !== false) || localPlayer;
    }

    if (isHideSeek) {
      const focusRig = focusPlayer ? this.characterRigs.get(focusPlayer.playerId) : undefined;
      this.complexBuilder.updateComplexDynamicState(
        snap.hideSeek,
        localPlayer,
        focusPlayer,
        focusRig?.rig.root.position,
        dt,
        this.hemiLight,
        this.keyLight,
        this.rimLight,
        this.scene,
      );
    } else if (isInfection) {
      this.labBuilder.updateLabDynamicState(
        snap.infection,
        elapsed,
        dt,
        this.hemiLight,
        this.keyLight,
        this.scene,
      );
    } else {
      this.worldBuilder.updateDynamicObstacles(
        snap.dynamicObstacles,
        elapsed,
        dt,
        localPlayer?.teamId ?? 0,
      );
      this.worldBuilder.updateRopes(this.scene, snap.teams);
    }

    const visibleIds = new Set(snap.players.map((p) => p.playerId));
    for (const [id, entry] of this.characterRigs.entries()) {
      if (!visibleIds.has(id)) {
        entry.rig.setHidden?.(true);
        entry.shadow.isVisible = false;
      }
    }

    for (const p of snap.players) {
      let entry = this.characterRigs.get(p.playerId);
      const teamMeta = TEAM_META[p.teamId % TEAM_META.length];
      if (!entry) {
        const rig = buildBabylonAnimalRig(
          this.scene,
          p.skin,
          teamMeta.color,
          this.shadowGen,
          p.playerId,
          !isTopDownMode,
          isHideSeek,
        );
        const shadow = MeshBuilder.CreateDisc(
          `cshadow_${p.playerId}`,
          { radius: 0.62, tessellation: 14 },
          this.scene,
        );
        shadow.rotation.x = Math.PI / 2;
        shadow.material = this.contactShadowMat;
        entry = { rig, shadow };
        this.characterRigs.set(p.playerId, entry);
      }

      const isConcealed = Boolean(p.hiddenSpotId);
      entry.rig.setHidden?.(isConcealed);

      const alpha = this.localSim || this.infectionSim || this.hideSeekSim ? 1 : Math.min(1, dt * 16);
      entry.rig.root.position.x += (p.pos.x - entry.rig.root.position.x) * alpha;
      entry.rig.root.position.y += (p.pos.y - entry.rig.root.position.y) * alpha;
      entry.rig.root.position.z += (p.pos.z - entry.rig.root.position.z) * alpha;

      let dyaw = p.yaw - entry.rig.root.rotation.y;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      entry.rig.root.rotation.y += dyaw * Math.min(1, dt * 14);

      if (isHideSeek) {
        const isSeeker = p.hsRole === 'seeker';
        entry.rig.teamRing.isVisible = isSeeker && p.alive !== false;
        entry.rig.infectedMarker.isVisible = isSeeker && p.alive !== false;
      } else {
        entry.rig.teamRing.isVisible = !isInfection;
        entry.rig.infectedMarker.isVisible =
          isInfection && p.role === 'infected' && p.alive !== false && p.playerId !== this.localPlayerId;
      }

      entry.shadow.position.set(
        entry.rig.root.position.x,
        entry.rig.root.position.y + 0.03,
        entry.rig.root.position.z,
      );
      entry.shadow.isVisible = p.grounded && !isConcealed;

      const team = snap.teams.find((t) => t.teamId === p.teamId);
      updateBabylonAnimalPose(entry.rig, p.animState, elapsed, dt, team?.ropeTension ?? 0);
    }

    if (localPlayer && focusPlayer) {
      if (
        localPlayer.alive !== false &&
        !localPlayer.hiddenSpotId &&
        localPlayer.grounded &&
        (localPlayer.animState === 'run' ||
          localPlayer.animState === 'walk' ||
          localPlayer.animState === 'drag')
      ) {
        this.stepSoundAcc += dt;
        if (this.stepSoundAcc > (localPlayer.animState === 'run' ? 0.24 : 0.36)) {
          this.stepSoundAcc = 0;
          soundEngine.playStep(localPlayer.onIce);
        }
      }

      const focusEntry = this.characterRigs.get(focusPlayer.playerId);
      const lpPos = focusEntry ? focusEntry.rig.root.position : focusPlayer.pos;

      const aspect =
        Math.max(1, this.canvas.clientWidth || window.innerWidth) /
        Math.max(1, this.canvas.clientHeight || window.innerHeight);

      if (isHideSeek) {
        // Strict fixed 90-degree vertical Top-Down camera (no tilt, no perspective skew, North = -Z)
        const camHeight = aspect < 0.85 ? 18.5 : 15.8;
        this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, lpPos.x, 12, dt);
        this.cameraLookSmooth.y = 0.5;
        this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, lpPos.z, 12, dt);

        this.cameraPosSmooth.set(this.cameraLookSmooth.x, camHeight, this.cameraLookSmooth.z);
        this.camera.position.copyFrom(this.cameraPosSmooth);
        this.camera.upVector.set(0, 0, -1);
        this.camera.setTarget(this.cameraLookSmooth);
        return;
      }

      let targetX = lpPos.x;
      const targetY = lpPos.y + (isTopDownMode ? 1.05 : 1.3);
      let targetZ = lpPos.z;

      if (!isTopDownMode) {
        const partner = snap.players.find(
          (p) => p.teamId === localPlayer.teamId && p.playerId !== localPlayer.playerId,
        );
        if (partner) {
          const partnerEntry = this.characterRigs.get(partner.playerId);
          const pPos = partnerEntry ? partnerEntry.rig.root.position : partner.pos;
          const dist = Math.hypot(pPos.x - lpPos.x, pPos.z - lpPos.z);
          if (dist < 14) {
            targetX = lpPos.x * 0.72 + pPos.x * 0.28;
            targetZ = lpPos.z * 0.72 + pPos.z * 0.28;
          }
        }
      }

      const pitch = isTopDownMode
        ? Math.max(0.75, Math.min(1.24, this.cameraPitch))
        : Math.max(0.14, Math.min(0.95, this.cameraPitch));
      const camDist = isTopDownMode
        ? aspect < 0.9
          ? 16.5
          : 14.2
        : aspect < 0.9
          ? 10.6
          : 9.2;

      const horiz = Math.cos(pitch) * camDist;
      const vert = Math.sin(pitch) * camDist;
      const desiredX = targetX + Math.sin(this.input.cameraYaw) * horiz;
      const desiredY = targetY + vert + (isTopDownMode ? 1.8 : 1.15);
      const desiredZ = targetZ + Math.cos(this.input.cameraYaw) * horiz;

      this.cameraPosSmooth.x = damp(this.cameraPosSmooth.x, desiredX, 9, dt);
      this.cameraPosSmooth.y = damp(this.cameraPosSmooth.y, desiredY, 9, dt);
      this.cameraPosSmooth.z = damp(this.cameraPosSmooth.z, desiredZ, 9, dt);

      this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, targetX, 12, dt);
      this.cameraLookSmooth.y = damp(this.cameraLookSmooth.y, targetY, 12, dt);
      this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, targetZ, 12, dt);

      this.camera.position.copyFrom(this.cameraPosSmooth);
      this.camera.upVector.set(0, 1, 0);
      this.camera.setTarget(this.cameraLookSmooth);

      this.keyLight.position.set(lpPos.x + 14, lpPos.y + 28, lpPos.z + 14);
    }
  }

  private updateIntroCameraAndAudio(
    _sortedPlayers: PlayerSimState[],
    localPlayer: PlayerSimState,
    _introCount: number,
    dt: number,
  ): void {
    const t = this.introAnimSec;
    const trackId =
      this.carChaosSim?.trackId ?? this.latestServerSnap?.carChaos?.trackId ?? CIRCUIT_TRACK_ID;
    const timing = getCarChaosIntroTiming(trackId);
    const arrivalStart = timing.mapCinematicSec;
    const arrivalEnd = arrivalStart + timing.arrivalSec;

    const aspect =
      Math.max(1, this.canvas.clientWidth || window.innerWidth) /
      Math.max(1, this.canvas.clientHeight || window.innerHeight);

    const lpEntry = this.carRigs.get(localPlayer.playerId);
    const lpPos = lpEntry ? lpEntry.rig.root.position : localPlayer.pos;
    const lpYaw = lpEntry ? lpEntry.rig.root.rotation.y : localPlayer.yaw;
    const lpFwdX = Math.sin(lpYaw);
    const lpFwdZ = Math.cos(lpYaw);
    const lpRightX = lpFwdZ;
    const lpRightZ = -lpFwdX;

    let desiredX = lpPos.x;
    let desiredY = lpPos.y + 6;
    let desiredZ = lpPos.z;
    let lookX = lpPos.x;
    let lookY = lpPos.y + 1.5;
    let lookZ = lpPos.z;
    let targetFov = aspect < 0.85 ? 0.98 : 0.82;
    let shotKey = 'map_cinematic';
    let focusPosForLight = { x: lpPos.x, y: lpPos.y, z: lpPos.z };
    const localModel = this.getCachedModelId(localPlayer);

    const computeArrivalPose = (localU: number, carX: number, carY: number, carZ: number) => {
      const sideSign = localPlayer.slotIndex % 2 === 0 ? -1 : 1;
      const bDist = 7.8 - 1.4 * localU;
      const rDist = sideSign * (3.5 - 2.3 * localU);
      return {
        x: carX - lpFwdX * bDist + lpRightX * rDist,
        y: carY + 2.35 + 0.95 * localU,
        z: carZ - lpFwdZ * bDist + lpRightZ * rDist,
        lx: carX + lpFwdX * (1.8 + 1.8 * localU),
        ly: carY + 0.8 + 0.35 * localU,
        lz: carZ + lpFwdZ * (1.8 + 1.8 * localU),
        fov: aspect < 0.85 ? 0.98 : 0.82,
      };
    };

    if (t < arrivalStart) {
      if (!this.introFogSaved) {
        this.introFogSaved = true;
        this.introBaseFogStart = this.scene.fogStart;
        this.introBaseFogEnd = this.scene.fogEnd;
        this.introBaseFogDensity = this.scene.fogDensity;
      }
      const fogRelax = 1 - Math.max(0, Math.min(1, (t / Math.max(0.1, arrivalStart) - 0.52) / 0.48));
      this.scene.fogStart = this.introBaseFogStart + (1800 - this.introBaseFogStart) * fogRelax;
      this.scene.fogEnd = this.introBaseFogEnd + (3800 - this.introBaseFogEnd) * fogRelax;
      this.scene.fogDensity = this.introBaseFogDensity * (1 - 0.86 * fogRelax);

      const cine = evaluateMapIntroCinematic(trackId, t, arrivalStart, aspect);
      desiredX = cine.pos.x;
      desiredY = cine.pos.y;
      desiredZ = cine.pos.z;
      lookX = cine.lookAt.x;
      lookY = cine.lookAt.y;
      lookZ = cine.lookAt.z;
      targetFov = cine.fov;
      focusPosForLight = cine.focusPos;
      shotKey = 'map_cinematic';

      soundEngine.updateCarEngine(0, 0.05, false, false, false, false, 1, localModel);
    } else if (t < arrivalEnd) {
      this.restoreIntroFog();
      shotKey = 'local_arrival';
      const localU = Math.max(
        0,
        Math.min(1, (t - arrivalStart) / Math.max(0.1, timing.arrivalSec)),
      );
      const arr = computeArrivalPose(localU, lpPos.x, lpPos.y, lpPos.z);

      // Blend smoothly out of the map flyover's final grid-approach pose to avoid any jarring cut
      const blendT = Math.max(0, Math.min(1, (t - arrivalStart) / 0.45));
      const b = blendT * blendT * (3 - 2 * blendT);
      const endCine = evaluateMapIntroCinematic(trackId, arrivalStart, arrivalStart, aspect);

      desiredX = endCine.pos.x + (arr.x - endCine.pos.x) * b;
      desiredY = endCine.pos.y + (arr.y - endCine.pos.y) * b;
      desiredZ = endCine.pos.z + (arr.z - endCine.pos.z) * b;
      lookX = endCine.lookAt.x + (arr.lx - endCine.lookAt.x) * b;
      lookY = endCine.lookAt.y + (arr.ly - endCine.lookAt.y) * b;
      lookZ = endCine.lookAt.z + (arr.lz - endCine.lookAt.z) * b;
      targetFov = endCine.fov + (arr.fov - endCine.fov) * b;
      focusPosForLight = { x: lpPos.x, y: lpPos.y, z: lpPos.z };

      const demoSpeed = localU < 0.94 ? 26 * (1 - localU * 0.85) : 0;
      soundEngine.updateCarEngine(
        demoSpeed,
        localU < 0.56 ? 0.7 : 0,
        false,
        localU >= 0.56 && localU < 0.92,
        false,
        false,
        localU < 0.4 ? 2 : 1,
        localModel,
      );
    } else {
      shotKey = 'grid_settle';
      const p3 = Math.max(
        0,
        Math.min(1, (t - arrivalEnd) / Math.max(0.1, timing.settleSec)),
      );
      const b = p3 * p3 * (3 - 2 * p3);

      const arrEnd = computeArrivalPose(1, localPlayer.pos.x, localPlayer.pos.y, localPlayer.pos.z);

      // Exact countdown chase-cam destination for localPlayer
      const baseDist = aspect < 0.85 ? 9.4 : 8.2;
      const baseHeight = aspect < 0.85 ? 4.3 : 3.6;
      const chaseX = localPlayer.pos.x - Math.sin(localPlayer.yaw) * baseDist;
      const chaseY = localPlayer.pos.y + baseHeight;
      const chaseZ = localPlayer.pos.z - Math.cos(localPlayer.yaw) * baseDist;
      const chaseLookX = localPlayer.pos.x + Math.sin(localPlayer.yaw) * 3.8;
      const chaseLookY = localPlayer.pos.y + 1.2;
      const chaseLookZ = localPlayer.pos.z + Math.cos(localPlayer.yaw) * 3.8;
      const chaseFov = aspect < 0.85 ? 1.12 : 0.88;

      desiredX = arrEnd.x + (chaseX - arrEnd.x) * b;
      desiredY = arrEnd.y + (chaseY - arrEnd.y) * b;
      desiredZ = arrEnd.z + (chaseZ - arrEnd.z) * b;
      lookX = arrEnd.lx + (chaseLookX - arrEnd.lx) * b;
      lookY = arrEnd.ly + (chaseLookY - arrEnd.ly) * b;
      lookZ = arrEnd.lz + (chaseLookZ - arrEnd.lz) * b;
      targetFov = arrEnd.fov + (chaseFov - arrEnd.fov) * b;
      focusPosForLight = { x: localPlayer.pos.x, y: localPlayer.pos.y, z: localPlayer.pos.z };

      if (p3 > 0.7 && !this.introFinalCamSeeded) {
        this.introFinalCamSeeded = true;
        this.carCamYawSmooth = localPlayer.yaw;
      }

      soundEngine.updateCarEngine(0, 0.14, false, false, false, false, 1, localModel);
    }

    const isInitialFrame = this.introLastShotKey === '';
    if (isInitialFrame) {
      this.introLastShotKey = shotKey;
      this.cameraPosSmooth.set(desiredX, desiredY, desiredZ);
      this.cameraLookSmooth.set(lookX, lookY, lookZ);
      this.camera.fov = targetFov;
    } else {
      if (this.introLastShotKey !== shotKey) {
        this.introLastShotKey = shotKey;
        if (shotKey === 'local_arrival') {
          soundEngine.playIntroCameraWhoosh();
        }
      }
      const posRate = shotKey === 'map_cinematic' ? 9 : 11;
      const lookRate = shotKey === 'map_cinematic' ? 10 : 12;
      this.cameraPosSmooth.x = damp(this.cameraPosSmooth.x, desiredX, posRate, dt);
      this.cameraPosSmooth.y = damp(this.cameraPosSmooth.y, desiredY, posRate, dt);
      this.cameraPosSmooth.z = damp(this.cameraPosSmooth.z, desiredZ, posRate, dt);
      this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, lookX, lookRate, dt);
      this.cameraLookSmooth.y = damp(this.cameraLookSmooth.y, lookY, lookRate, dt);
      this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, lookZ, lookRate, dt);
      this.camera.fov = damp(this.camera.fov, targetFov, 10, dt);
    }

    this.camera.position.copyFrom(this.cameraPosSmooth);
    this.camera.upVector.set(0, 1, 0);
    this.camera.setTarget(this.cameraLookSmooth);
    this.updateCircuitKeyLight(focusPosForLight.x, focusPosForLight.y, focusPosForLight.z);
  }

  public dispose(): void {
    this.disposed = true;
    clearTimeout(this.softTimerId);
    this.engine.stopRenderLoop();
    window.removeEventListener('resize', this.handleResize);
    soundEngine.stopCarEngine();
    this.clearMatch();
    for (const p of this.particlePool) {
      if (!p.mesh.isDisposed()) p.mesh.dispose();
    }
    this.particlePool = [];
    for (const m of this.particleMats.values()) m.dispose();
    this.particleMats.clear();
    for (const e of this.explosionPool) {
      if (!e.core.isDisposed()) e.core.dispose();
      if (!e.outer.isDisposed()) e.outer.dispose();
      if (!e.ring.isDisposed()) e.ring.dispose();
      e.coreMat.dispose();
      e.outerMat.dispose();
      e.ringMat.dispose();
    }
    this.explosionPool = [];
    this.worldBuilder.dispose(this.scene);
    this.labBuilder.dispose(this.scene);
    this.complexBuilder.dispose(this.scene);
    this.circuitBuilder.dispose(this.scene);
    this.contactShadowMat.dispose();
    this.carContactShadowWheelMat.dispose();
    this.carContactShadowHoverMat.dispose();
    this.shadowGen?.dispose();
    this.scene.dispose();
    this.engine.dispose();
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
