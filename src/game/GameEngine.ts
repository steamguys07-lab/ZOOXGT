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
  CarKinematicsState,
  INTRO_CAR_STEP_SEC,
  INTRO_LINEUP_PHASE_SEC,
  INTRO_TRACK_PHASE_SEC,
  RemoteCarProxyState,
  advanceRemoteCarProxy,
  driveCarChaosBots,
  getBotCarModelForDifficulty,
  resolveCarBodyPair,
  stepCarPhysicsKinematics,
} from '../shared/carChaosSim.ts';
import {
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_SAMPLES,
  projectToCircuit,
  setCircuitTrack,
} from '../shared/circuitMap.ts';
import { getPreferredCircuitTrack } from './circuitTrackPref.ts';
import {
  COMPLEX_BOT_WAYPOINTS,
  COMPLEX_HIDING_SPOTS,
  hasComplexLineOfSight,
} from '../shared/complexMap.ts';
import { HideSeekWorld } from '../shared/hideSeekSim.ts';
import { InfectionWorld } from '../shared/infectionSim.ts';
import { LAB_BOT_WAYPOINTS, LAB_DEVICES } from '../shared/labMap.ts';
import { resolveWorldDef } from '../shared/levels.ts';
import { PhysicsWorld, PlayerInitConfig } from '../shared/physics.ts';
import {
  ANIMAL_CHARACTERS,
  BotDifficulty,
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
import { BabylonCircuitWorldBuilder } from './babylonCircuitWorld.ts';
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

  // Multiplayer CarChaos step-indexed client prediction & snapshot interpolation buffer
  private smoothedRttSec = 0.045;
  private predSimStep = 0;
  private predTimeScale = 1.0;
  private lastServerTick = 0;
  private lastSnapServerMs = 0;
  private serverClockOffsetMs: number | null = null;
  private snapClockSamples = 0;
  private snapJitterMs = 10;
  private localCarPred: CarKinematicsState | null = null;
  private localCarPredPrev: {
    pos: { x: number; y: number; z: number };
    yaw: number;
    speed: number;
    steerAngle: number;
    pitch: number;
    roll: number;
    suspPos: number;
    slipRatio: number;
  } | null = null;
  private predAcc = 0;
  private pendingUseItemEdge = false;
  private pendingUseItem2Edge = false;
  private localCarInputHistory: Array<{
    simStep: number;
    dt: number;
    input: PlayerInput;
    finished: boolean;
  }> = [];
  private predErrX = 0;
  private predErrY = 0;
  private predErrZ = 0;
  private predErrYaw = 0;
  private prevSentUseItem = false;
  private prevSentUseItem2 = false;
  private pendingNetUseItem = false;
  private pendingNetUseItem2 = false;
  private prevSentMoveX = 0;
  private prevSentMoveZ = 0;
  private snapBuffer: Array<{ recvMs: number; serverMs: number; snap: MatchSnapshot }> = [];
  private interpDelayMs = 96;
  private remoteVisErr: Map<
    string,
    { x: number; y: number; z: number; yaw: number; wasExtrap: boolean }
  > = new Map();
  private predOpponents: Map<string, RemoteCarProxyState> = new Map();
  private remoteColBump: Map<string, { dx: number; dz: number; dyaw: number; timer: number }> =
    new Map();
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
  private optimisticSeq = 1;
  private lastOptBoxTime = 0;
  private lastOptMissileTime = 0;
  private lastOptShockwaveTime = 0;
  private lastOptTurboTime = 0;
  private lastOptRepairTime = 0;
  private lastOptShieldTime = 0;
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
  private carCamScale = 1.0;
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
  private lastCountdownSpoken = -1;
  private lastMatchStatus: MatchSnapshot['status'] | null = null;
  private lastHudStatus: MatchSnapshot['status'] | null = null;
  private celebratedFinishIds: Set<string> = new Set();
  private localFinishCinematicTimer = 0;
  private finishCamPhase: 'none' | 'arrival' | 'spectate' = 'none';
  private sceneReady = false;
  private prewarmToken = 0;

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
    const clamped = Number.isFinite(scale) ? Math.min(1.4, Math.max(0.8, scale)) : 1.0;
    this.carCamScale = Math.round(clamped * 100) / 100;
    return this.carCamScale;
  }

  public getCarCameraScale(): number {
    return this.carCamScale;
  }

  public cycleCarCameraZoom(): { scale: number; label: string } {
    const presets = [0.8, 1.0, 1.28] as const;
    const next = presets.find((p) => p > this.carCamScale + 0.04) ?? presets[0];
    this.carCamScale = next;
    return { scale: this.carCamScale, label: this.getCarCameraZoomLabel() };
  }

  public getCarCameraZoomLabel(): string {
    const s = this.carCamScale;
    if (Math.abs(s - 0.8) <= 0.04) return 'Vicina';
    if (Math.abs(s - 1.0) <= 0.04) return 'Normale';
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
    this.callbacks.onHudUpdate?.(snap, this.localPlayerId);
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
    const initServerMs = initialSnapshot.serverTimeMs ?? initialSnapshot.elapsedMs ?? initTime;
    this.latestServerSnap = initialSnapshot;
    this.lastServerSnapTime = initTime;
    this.lastServerTick = initialSnapshot.tick;
    this.lastSnapServerMs = initServerMs;
    this.serverClockOffsetMs = initServerMs - initTime;
    this.snapClockSamples = 1;
    this.snapBuffer = [{ recvMs: initTime, serverMs: initServerMs, snap: initialSnapshot }];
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

  private buildRemoteCarProxy(p: PlayerSimState): RemoteCarProxyState {
    const modelId = this.getCachedModelId(p);
    const baseCfg =
      this.cachedCarCosmetics.get(p.playerId)?.carConfig ?? p.carConfig ?? DEFAULT_CAR_CONFIG;
    const carConfig: CarConfig = baseCfg.modelId === modelId ? baseCfg : { ...baseCfg, modelId };
    const initProj = projectToCircuit(
      p.pos.x,
      p.pos.z,
      Boolean(p.carOnShortcut),
      p.carSampleHint ?? CIRCUIT_FINISH_SAMPLE_IDX,
    );
    return {
      carConfig,
      pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z },
      vx: p.vel.x,
      vz: p.vel.z,
      yaw: p.yaw,
      yawVel: p.carYawVel ?? 0,
      speed: p.carSpeed ?? Math.hypot(p.vel.x, p.vel.z),
      suspVel: p.carSuspVel ?? 0,
      grounded: p.grounded,
      onShortcut: p.carOnShortcut ?? initProj.onShortcut,
      sampleHint: p.carSampleHint ?? initProj.sample.idx,
      finished: Boolean(p.finished),
    };
  }

  private buildActiveRemoteProxies(snap: MatchSnapshot): Map<string, RemoteCarProxyState> {
    const map = new Map<string, RemoteCarProxyState>();
    for (const p of snap.players) {
      if (p.playerId === this.localPlayerId) continue;
      if (p.finished || p.carEliminated || (p.carDestroyedTimer ?? 0) > 0) continue;
      map.set(p.playerId, this.buildRemoteCarProxy(p));
    }
    return map;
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

  private syncPrevToCurrPred(): void {
    const p = this.localCarPred;
    if (!p) {
      this.localCarPredPrev = null;
      return;
    }
    this.localCarPredPrev = {
      pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z },
      yaw: p.yaw,
      speed: p.speed,
      steerAngle: p.steerAngle,
      pitch: p.pitch,
      roll: p.roll,
      suspPos: p.suspPos,
      slipRatio: p.slipRatio,
    };
  }

  private getInterpolatedLocalCarPose(includeErr = true): {
    x: number;
    y: number;
    z: number;
    yaw: number;
    speed: number;
    steerAngle: number;
    pitch: number;
    roll: number;
    suspPos: number;
    slipRatio: number;
  } | null {
    const curr = this.localCarPred;
    if (!curr) return null;
    const prev = this.localCarPredPrev;
    const alpha = prev ? Math.max(0, Math.min(1, this.predAcc / CAR_FIXED_DT)) : 1;
    const errX = includeErr ? this.predErrX : 0;
    const errY = includeErr ? this.predErrY : 0;
    const errZ = includeErr ? this.predErrZ : 0;
    const errYaw = includeErr ? this.predErrYaw : 0;

    if (!prev || alpha >= 0.9999) {
      return {
        x: curr.pos.x + errX,
        y: curr.pos.y + errY,
        z: curr.pos.z + errZ,
        yaw: wrapAngleRad(curr.yaw + errYaw),
        speed: curr.speed,
        steerAngle: curr.steerAngle,
        pitch: curr.pitch,
        roll: curr.roll,
        suspPos: curr.suspPos,
        slipRatio: curr.slipRatio,
      };
    }

    const dyaw = wrapAngleRad(curr.yaw - prev.yaw);
    return {
      x: prev.pos.x + (curr.pos.x - prev.pos.x) * alpha + errX,
      y: prev.pos.y + (curr.pos.y - prev.pos.y) * alpha + errY,
      z: prev.pos.z + (curr.pos.z - prev.pos.z) * alpha + errZ,
      yaw: wrapAngleRad(prev.yaw + dyaw * alpha + errYaw),
      speed: prev.speed + (curr.speed - prev.speed) * alpha,
      steerAngle: prev.steerAngle + (curr.steerAngle - prev.steerAngle) * alpha,
      pitch: prev.pitch + (curr.pitch - prev.pitch) * alpha,
      roll: prev.roll + (curr.roll - prev.roll) * alpha,
      suspPos: prev.suspPos + (curr.suspPos - prev.suspPos) * alpha,
      slipRatio: prev.slipRatio + (curr.slipRatio - prev.slipRatio) * alpha,
    };
  }

  public setNetworkRttMs(rttMs: number): void {
    if (!Number.isFinite(rttMs)) return;
    const clampedSec = Math.min(0.32, Math.max(0.012, rttMs / 1000));
    this.smoothedRttSec = this.smoothedRttSec * 0.7 + clampedSec * 0.3;
  }

  public pushServerSnapshot(rawSnap: MatchSnapshot): void {
    const now = performance.now();
    const prevStatus = this.latestServerSnap?.status;
    if (
      this.lastServerTick > 0 &&
      rawSnap.tick <= this.lastServerTick &&
      rawSnap.status === prevStatus &&
      rawSnap.tick > 1
    ) {
      return;
    }
    this.lastServerTick = rawSnap.tick;

    // Reset clock/buffer cleanly when phase transitions (e.g. countdown wall clock -> playing simTimeMs)
    if (prevStatus && prevStatus !== rawSnap.status) {
      this.snapBuffer = [];
      this.serverClockOffsetMs = null;
      this.snapClockSamples = 0;
      this.lastSnapServerMs = 0;
      this.remoteVisErr.clear();
    }

    const snap = this.hydrateCompactCarChaos(rawSnap);
    const serverMs = snap.serverTimeMs ?? snap.elapsedMs ?? now;
    const sampleOffset = serverMs - now;
    if (this.serverClockOffsetMs === null) {
      this.serverClockOffsetMs = sampleOffset;
      this.snapClockSamples = 1;
    } else {
      this.snapClockSamples += 1;
      const offsetDelta = sampleOffset - this.serverClockOffsetMs;
      const isInitial = this.snapClockSamples <= 8;
      const clampedDelta = isInitial
        ? offsetDelta
        : Math.max(-45, Math.min(45, offsetDelta));
      const offsetRate = isInitial ? 0.25 : 0.06;
      this.serverClockOffsetMs += clampedDelta * offsetRate;
    }

    if (this.lastServerSnapTime > 0 && this.lastSnapServerMs > 0) {
      const dtArr = now - this.lastServerSnapTime;
      const dtSrv = serverMs - this.lastSnapServerMs;
      if (dtArr > 0 && dtArr < 500 && dtSrv > 0 && dtSrv < 500) {
        const jitterSample = Math.min(80, Math.abs(dtArr - dtSrv));
        this.snapJitterMs = this.snapJitterMs * 0.85 + jitterSample * 0.15;
        const targetDelay = Math.min(175, Math.max(84, 72 + this.snapJitterMs * 2.3));
        this.interpDelayMs = this.interpDelayMs * 0.85 + targetDelay * 0.15;
      }
    }

    this.latestServerSnap = snap;
    this.lastServerSnapTime = now;
    this.lastSnapServerMs = serverMs;

    if (this.snapBuffer.length === 0 || serverMs > this.snapBuffer[this.snapBuffer.length - 1].serverMs) {
      this.snapBuffer.push({ recvMs: now, serverMs, snap });
    }
    if (this.snapBuffer.length > 20) {
      this.snapBuffer.shift();
    }

    this.cacheCosmeticsFromSnap(snap);
    if (snap.carChaos && !this.carChaosSim) {
      this.reconcileLocalCarPrediction(snap);
    }
    this.handleEvents(snap);
  }

  private getDesiredLeadSteps(): number {
    return Math.max(
      3,
      Math.min(7, Math.ceil((this.smoothedRttSec * 0.5 + 0.042) / CAR_FIXED_DT)),
    );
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
    this.optimisticConsumedSlots.set(slot, { consumedKind: kind, expiresAt: now + 550 });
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
      soundEngine.playCarBox();
      const burstCol =
        kind === 'oil_slick' ? '#38BDF8' : kind === 'mud_trap' ? '#D97706' : '#F97316';
      this.spawnBurst({ x: px - fwdX * 2.5, y: py + 0.5, z: pz - fwdZ * 2.5 }, burstCol, 6);
      return;
    }

    if (kind === 'triple_missile') {
      this.lastOptMissileTime = now;
      soundEngine.playCarMissile();
      for (const spread of [-0.08, 0, 0.08]) {
        const sYaw = wrapAngleRad(pyaw + spread);
        const fX = Math.sin(sYaw);
        const fZ = Math.cos(sYaw);
        const rawX = px + fX * 3.5;
        const rawZ = pz + fZ * 3.5;
        const mProj = projectToCircuit(
          rawX,
          rawZ,
          this.localCarPred.onShortcut,
          this.localCarPred.sampleHint,
        );
        const spawnY = mProj.groundY + 0.72;
        if (spread === 0) {
          this.spawnBurst({ x: rawX, y: spawnY, z: rawZ }, '#F97316', 10);
        }
        this.optimisticMissiles.push({
          id: `opttm_${this.optimisticSeq++}`,
          kind: 'straight_rocket',
          ownerId: this.localPlayerId,
          targetId: null,
          pos: { x: rawX, y: spawnY, z: rawZ },
          yaw: sYaw,
          speed: Math.max(82, pspeed + 36),
          life: 3.2,
          onShortcut: mProj.onShortcut,
          sampleHint: mProj.sample.idx,
          expiresAt: now + 650,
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
      const spawnY = mProj.groundY + (isLeader ? 2.8 : 0.72);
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
        speed: isLeader ? Math.max(84, pspeed + 34) : Math.max(72, pspeed + 26),
        life: isLeader ? 10.0 : 8.5,
        onShortcut: mProj.onShortcut,
        sampleHint: mProj.sample.idx,
        expiresAt: now + 650,
      });
    }
  }

  private stepLocalCarPredOnce(
    moveX: number,
    moveZ: number,
    useItem: boolean,
    useItem2: boolean,
    finished: boolean,
  ): void {
    if (!this.localCarPred) return;
    this.syncPrevToCurrPred();
    this.predSimStep += 1;
    const stepInp: PlayerInput = {
      ...this.input,
      seq: this.predSimStep,
      moveX,
      moveZ,
      useItem,
      useItem2,
    };
    this.localCarPred.turboTimer = Math.max(0, this.localCarPred.turboTimer - CAR_FIXED_DT);
    this.localCarPred.slowTimer = Math.max(0, this.localCarPred.slowTimer - CAR_FIXED_DT);
    this.localCarPred.oilSpinTimer = Math.max(0, (this.localCarPred.oilSpinTimer ?? 0) - CAR_FIXED_DT);
    for (const opp of this.predOpponents.values()) {
      advanceRemoteCarProxy(opp, CAR_FIXED_DT);
    }
    const preX = this.localCarPred.pos.x;
    const preY = this.localCarPred.pos.y;
    const preZ = this.localCarPred.pos.z;
    const stepRes = stepCarPhysicsKinematics(this.localCarPred, stepInp, CAR_FIXED_DT, finished);
    if (!finished && stepRes.wallImpactSpeed > 1.8) {
      const nowMs = performance.now();
      const lastWallFx = this.localColFxCooldown.get('__wall__') ?? 0;
      if (nowMs - lastWallFx > 260) {
        this.localColFxCooldown.set('__wall__', nowMs);
        const cPos = stepRes.wallContactPos || this.localCarPred.pos;
        soundEngine.playCarCollision();
        this.spawnExplosion(cPos, 'collision');
        this.spawnBurst(cPos, '#FACC15', 10);
        this.spawnBurst(cPos, '#FFFFFF', 6);
        const localRig = this.carRigs.get(this.localPlayerId);
        if (localRig) localRig.rig.suspDip = -0.09;
        this.carCamHitShake = Math.max(
          this.carCamHitShake,
          Math.min(0.85, stepRes.wallImpactSpeed * 0.08),
        );
      }
    }
    if (!finished && this.latestServerSnap?.carChaos) {
      const serverPl = this.latestServerSnap.players.find((p) => p.playerId === this.localPlayerId);
      if (!serverPl || (serverPl.carDestroyedTimer ?? 0) <= 0) {
        const held = this.getEffectiveHeldItems(serverPl);
        if (!held.item1 || !held.item2) {
          for (const box of this.latestServerSnap.carChaos.itemBoxes) {
            if (!box.active || this.optimisticBoxes.has(box.id)) continue;
            let hitBox = false;
            for (let k = 1; k <= 3; k++) {
              const f = k / 3;
              const sx = preX + (this.localCarPred.pos.x - preX) * f;
              const sy = preY + (this.localCarPred.pos.y - preY) * f;
              const sz = preZ + (this.localCarPred.pos.z - preZ) * f;
              const dx = sx - box.pos.x;
              const dz = sz - box.pos.z;
              if (dx * dx + dz * dz <= 2.65 * 2.65 && Math.abs(sy - box.pos.y) < 2.8) {
                hitBox = true;
                break;
              }
            }
            if (hitBox) {
              const slot: 1 | 2 = !held.item1 ? 1 : 2;
              this.optimisticBoxes.set(box.id, {
                slot,
                kind: box.kind,
                expiresAt: performance.now() + 550,
              });
              this.lastOptBoxTime = performance.now();
              soundEngine.playCarBox();
              this.spawnBurst(box.pos, '#FACC15', 10);
              break;
            }
          }
        }
      }
    }
    if (!finished) {
      const nowMs = performance.now();
      for (const [oppId, opp] of this.predOpponents.entries()) {
        const preX = opp.pos.x;
        const preZ = opp.pos.z;
        const preYawVel = opp.yawVel;
        const col = resolveCarBodyPair(this.localCarPred, opp);
        if (col.collided) {
          const pushX = opp.pos.x - preX;
          const pushZ = opp.pos.z - preZ;
          const dYaw = Math.max(-0.18, Math.min(0.18, (opp.yawVel - preYawVel) * 0.08));
          const prevBump = this.remoteColBump.get(oppId);
          if (prevBump) {
            prevBump.dx = Math.max(-2.0, Math.min(2.0, prevBump.dx + pushX));
            prevBump.dz = Math.max(-2.0, Math.min(2.0, prevBump.dz + pushZ));
            prevBump.dyaw = Math.max(-0.35, Math.min(0.35, prevBump.dyaw + dYaw));
            prevBump.timer = 0.24;
          } else {
            this.remoteColBump.set(oppId, {
              dx: Math.max(-2.0, Math.min(2.0, pushX)),
              dz: Math.max(-2.0, Math.min(2.0, pushZ)),
              dyaw: dYaw,
              timer: 0.24,
            });
          }
          if (col.impactMag > 2.2) {
            const lastFx = this.localColFxCooldown.get(oppId) ?? 0;
            if (nowMs - lastFx > 300) {
              this.localColFxCooldown.set(oppId, nowMs);
              soundEngine.playCarCollision();
              this.spawnExplosion(col.contactPos, 'collision');
              this.spawnBurst(col.contactPos, '#FACC15', 10);
              this.spawnBurst(col.contactPos, '#FFFFFF', 6);
            }
          }
        }
      }
    }
    this.localCarInputHistory.push({
      simStep: this.predSimStep,
      dt: CAR_FIXED_DT,
      input: stepInp,
      finished,
    });
    if (this.localCarInputHistory.length > 120) {
      this.localCarInputHistory.shift();
    }
  }

  private reconcileLocalCarPrediction(snap: MatchSnapshot): void {
    const serverP = snap.players.find((p) => p.playerId === this.localPlayerId);
    if (!serverP) return;

    if (snap.status !== 'playing' || (serverP.carDestroyedTimer ?? 0) > 0 || Boolean(serverP.carEliminated)) {
      this.localCarPred = null;
      this.localCarPredPrev = null;
      this.localCarInputHistory = [];
      this.predOpponents.clear();
      this.remoteColBump.clear();
      this.predAcc = 0;
      this.predSimStep = 0;
      this.predTimeScale = 1.0;
      this.pendingUseItemEdge = false;
      this.pendingUseItem2Edge = false;
      this.pendingNetUseItem = false;
      this.pendingNetUseItem2 = false;
      this.optimisticBoxes.clear();
      this.optimisticConsumedSlots.clear();
      this.optimisticMissiles = [];
      this.optimisticShockwaves = [];
      this.predErrX = 0;
      this.predErrY = 0;
      this.predErrZ = 0;
      this.predErrYaw = 0;
      return;
    }

    const serverSimStep = snap.carChaos?.simStep ?? 0;
    const queueDepth = snap.carChaos?.inputQueueDepth?.[this.localPlayerId];
    if (this.localCarInputHistory.length > 0 && serverSimStep > 0) {
      this.localCarInputHistory = this.localCarInputHistory.filter((h) => h.simStep > serverSimStep);
    }

    const cachedCfg =
      this.carRigs.get(serverP.playerId)?.normalizedCfg ||
      this.localCarPred?.carConfig ||
      this.cachedCarCosmetics.get(serverP.playerId)?.carConfig ||
      normalizeCarConfig(serverP.carConfig || DEFAULT_CAR_CONFIG);

    const buildExpectedFromServer = (): CarKinematicsState => {
      const initProj = projectToCircuit(
        serverP.pos.x,
        serverP.pos.z,
        Boolean(serverP.carOnShortcut),
        serverP.carSampleHint ?? this.localCarPred?.sampleHint ?? CIRCUIT_FINISH_SAMPLE_IDX,
      );
      return {
        carConfig: cachedCfg,
        pos: { x: serverP.pos.x, y: serverP.pos.y, z: serverP.pos.z },
        vx: serverP.vel.x,
        vz: serverP.vel.z,
        velY: serverP.vel.y,
        yaw: serverP.yaw,
        yawVel: serverP.carYawVel ?? 0,
        speed: serverP.carSpeed ?? Math.hypot(serverP.vel.x, serverP.vel.z),
        gear: serverP.carGear ?? 1,
        gearShiftTimer: serverP.carGearShiftTimer ?? 0,
        steerAngle: serverP.carSteer ?? 0,
        grounded: serverP.grounded,
        onShortcut: serverP.carOnShortcut ?? initProj.onShortcut,
        onMud: Boolean(serverP.onMud),
        sampleHint: serverP.carSampleHint ?? initProj.sample.idx,
        pitch: serverP.carPitch ?? 0,
        roll: serverP.carRoll ?? 0,
        suspPos: serverP.carSuspOffset ?? 0,
        suspVel: serverP.carSuspVel ?? 0,
        slipRatio: serverP.carSlipRatio ?? 0,
        drifting: Boolean(serverP.carDrifting),
        driftCharge: 0,
        turboTimer: serverP.carTurboTimer ?? 0,
        slowTimer: serverP.carSlowTimer ?? 0,
        oilSpinTimer: serverP.carOilSpinTimer ?? 0,
        oilSpinDir: serverP.carOilSpinDir ?? 1,
      };
    };

    if (!this.localCarPred) {
      this.localCarPred = buildExpectedFromServer();
      this.predSimStep = serverSimStep;
      this.predAcc = 0;
      this.predTimeScale = 1.0;
      this.localCarInputHistory = [];
      this.predOpponents = this.buildActiveRemoteProxies(snap);
      const leadSteps = this.getDesiredLeadSteps();
      const mx = Math.round(Math.max(-1, Math.min(1, this.input.moveX || 0)) * 1000) / 1000;
      const mz = Math.round(Math.max(-1, Math.min(1, this.input.moveZ || 0)) * 1000) / 1000;
      for (let i = 0; i < leadSteps; i++) {
        this.stepLocalCarPredOnce(mx, mz, false, false, Boolean(serverP.finished));
      }
      this.syncPrevToCurrPred();
      this.predErrX = 0;
      this.predErrY = 0;
      this.predErrZ = 0;
      this.predErrYaw = 0;
      if (this.onSendInput && this.localCarInputHistory.length > 0) {
        const steps: PlayerInputStep[] = this.localCarInputHistory.map((h) => ({
          seq: h.simStep,
          moveX: h.input.moveX,
          moveZ: h.input.moveZ,
        }));
        this.onSendInput({ ...this.input, moveX: mx, moveZ: mz, seq: this.predSimStep, steps });
      }
      return;
    }

    const pred = this.localCarPred;
    pred.carConfig = cachedCfg;

    const leadSteps = this.getDesiredLeadSteps();
    const stepsAhead = this.predSimStep - serverSimStep;

    // Proportional clock pacer keeps server input queue cleanly buffered without starving or drifting
    if (queueDepth !== undefined) {
      const targetQueue = Math.max(2, leadSteps - 1.5);
      if (stepsAhead > leadSteps + 4) {
        this.predTimeScale = 0.96;
      } else if (queueDepth === 0 || stepsAhead < leadSteps - 1) {
        this.predTimeScale = 1.03;
      } else {
        const errQ = targetQueue - queueDepth;
        const adj = Math.max(-0.025, Math.min(0.025, errQ * 0.012));
        this.predTimeScale = Math.abs(adj) < 0.005 ? 1.0 : 1.0 + adj;
      }
    }

    // Re-anchor cleanly if client paused/backgrounded and fell behind or jumped absurdly far
    if (stepsAhead < 0 || stepsAhead > 28) {
      this.localCarPred = buildExpectedFromServer();
      this.predSimStep = serverSimStep;
      this.predAcc = 0;
      this.localCarInputHistory = [];
      this.predOpponents = this.buildActiveRemoteProxies(snap);
      const mx = Math.round(Math.max(-1, Math.min(1, this.input.moveX || 0)) * 1000) / 1000;
      const mz = Math.round(Math.max(-1, Math.min(1, this.input.moveZ || 0)) * 1000) / 1000;
      for (let i = 0; i < leadSteps; i++) {
        this.stepLocalCarPredOnce(mx, mz, false, false, Boolean(serverP.finished));
      }
      this.syncPrevToCurrPred();
      this.predErrX = 0;
      this.predErrY = 0;
      this.predErrZ = 0;
      this.predErrYaw = 0;
      return;
    }

    let hasRespawn = false;
    let hasImpact = (serverP.carHitTimer ?? 0) > 0.35;
    for (const ev of snap.events) {
      if (ev.playerId === this.localPlayerId || ev.targetId === this.localPlayerId) {
        if (ev.type === 'car_respawn') {
          hasRespawn = true;
          break;
        }
        if (
          ev.type === 'car_collision' ||
          ev.type === 'car_wall_hit' ||
          ev.type === 'car_hit' ||
          ev.type === 'car_bomb_explode' ||
          ev.type === 'car_lightning_hit' ||
          ev.type === 'car_shockwave' ||
          ev.type === 'car_oil_slip' ||
          ev.type === 'car_mud_hit'
        ) {
          hasImpact = true;
        }
      }
    }

    // Replay exact 1:1 unacknowledged steps (serverSimStep + 1 .. predSimStep) on top of server state
    const replayOpponents = this.buildActiveRemoteProxies(snap);
    const expected = buildExpectedFromServer();
    for (let i = 0; i < this.localCarInputHistory.length; i++) {
      const h = this.localCarInputHistory[i];
      for (const opp of replayOpponents.values()) {
        advanceRemoteCarProxy(opp, h.dt);
      }
      expected.turboTimer = Math.max(0, expected.turboTimer - h.dt);
      expected.slowTimer = Math.max(0, expected.slowTimer - h.dt);
      expected.oilSpinTimer = Math.max(0, (expected.oilSpinTimer ?? 0) - h.dt);
      stepCarPhysicsKinematics(expected, h.input, h.dt, h.finished);
      if (!h.finished) {
        for (const opp of replayOpponents.values()) {
          resolveCarBodyPair(expected, opp);
        }
      }
    }
    this.predOpponents = replayOpponents;

    // Sync discrete server-owned timers against post-replay expected state (never clobber fresh boost-pad hits)
    if (
      expected.turboTimer > pred.turboTimer + 0.12 ||
      Math.abs(expected.turboTimer - pred.turboTimer) > 0.25
    ) {
      pred.turboTimer = expected.turboTimer;
    }
    if (
      expected.slowTimer > pred.slowTimer + 0.12 ||
      Math.abs(expected.slowTimer - pred.slowTimer) > 0.25
    ) {
      pred.slowTimer = expected.slowTimer;
    }
    if ((expected.oilSpinTimer ?? 0) > (pred.oilSpinTimer ?? 0) + 0.1) {
      pred.oilSpinTimer = expected.oilSpinTimer;
      pred.oilSpinDir = expected.oilSpinDir;
    }

    const dx = expected.pos.x - pred.pos.x;
    const dy = expected.pos.y - pred.pos.y;
    const dz = expected.pos.z - pred.pos.z;
    const errDist = Math.hypot(dx, dz);
    const velDiff = Math.hypot(expected.vx - pred.vx, expected.vz - pred.vz);
    const dyaw = wrapAngleRad(expected.yaw - pred.yaw);

    if (hasRespawn || errDist > 8.5 || Boolean(serverP.finished)) {
      pred.pos.x = expected.pos.x;
      pred.pos.y = expected.pos.y;
      pred.pos.z = expected.pos.z;
      pred.vx = expected.vx;
      pred.vz = expected.vz;
      pred.velY = expected.velY;
      pred.yaw = expected.yaw;
      pred.yawVel = expected.yawVel;
      pred.speed = expected.speed;
      pred.gear = expected.gear;
      pred.gearShiftTimer = expected.gearShiftTimer;
      pred.steerAngle = expected.steerAngle;
      pred.grounded = expected.grounded;
      pred.onShortcut = expected.onShortcut;
      pred.onMud = expected.onMud;
      pred.sampleHint = expected.sampleHint;
      pred.pitch = expected.pitch;
      pred.roll = expected.roll;
      pred.suspPos = expected.suspPos;
      pred.suspVel = expected.suspVel;
      pred.slipRatio = expected.slipRatio;
      pred.drifting = expected.drifting;
      this.syncPrevToCurrPred();
      this.predErrX = 0;
      this.predErrY = 0;
      this.predErrZ = 0;
      this.predErrYaw = 0;
      return;
    }

    const errProj = projectToCircuit(
      expected.pos.x,
      expected.pos.z,
      expected.onShortcut,
      expected.sampleHint,
    );
    const errFwd = Math.abs(dx * errProj.sample.dir.x + dz * errProj.sample.dir.z);
    const errLat = Math.abs(dx * errProj.sample.right.x + dz * errProj.sample.right.z);

    // 1:1 simStep prediction matches server deterministically within <0.01m; catch velocity divergence too
    if (!hasImpact && errLat <= 0.20 && errFwd <= 0.32 && Math.abs(dyaw) <= 0.05 && velDiff <= 1.1) {
      return;
    }

    const prevPose = this.getInterpolatedLocalCarPose(true)!;
    const blend =
      hasImpact || velDiff > 2.2
        ? 0.78
        : Math.min(0.45, Math.max(0.18, Math.max(errDist, velDiff * 0.12) * 0.16));

    const deltaX = dx * blend;
    const deltaY = dy * blend;
    const deltaZ = dz * blend;
    const deltaYaw = dyaw * blend;

    pred.pos.x += deltaX;
    pred.pos.y += deltaY;
    pred.pos.z += deltaZ;
    pred.vx += (expected.vx - pred.vx) * blend;
    pred.vz += (expected.vz - pred.vz) * blend;
    pred.velY += (expected.velY - pred.velY) * blend;
    pred.yaw = wrapAngleRad(pred.yaw + deltaYaw);
    pred.yawVel += (expected.yawVel - pred.yawVel) * blend;
    pred.steerAngle += (expected.steerAngle - pred.steerAngle) * blend;
    pred.speed = pred.vx * Math.sin(pred.yaw) + pred.vz * Math.cos(pred.yaw);
    pred.grounded = expected.grounded;
    pred.onShortcut = expected.onShortcut;
    pred.onMud = expected.onMud;
    pred.sampleHint = expected.sampleHint;

    if (this.localCarPredPrev) {
      this.localCarPredPrev.pos.x += deltaX;
      this.localCarPredPrev.pos.y += deltaY;
      this.localCarPredPrev.pos.z += deltaZ;
      this.localCarPredPrev.yaw = wrapAngleRad(this.localCarPredPrev.yaw + deltaYaw);
    }

    const newBasePose = this.getInterpolatedLocalCarPose(false)!;
    this.predErrX = prevPose.x - newBasePose.x;
    this.predErrY = prevPose.y - newBasePose.y;
    this.predErrZ = prevPose.z - newBasePose.z;
    this.predErrYaw = wrapAngleRad(prevPose.yaw - newBasePose.yaw);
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
      this.camera.maxZ = 1550;
      this.hemiLight.intensity = 1.38;
      this.hemiLight.diffuse = Color3.FromHexString('#F0F9FF');
      this.hemiLight.groundColor = Color3.FromHexString('#4D7C0F');
      this.keyLight.intensity = 2.45;
      this.keyLight.diffuse = Color3.FromHexString('#FEF3C7');
      this.rimLight.intensity = 0.72;
      await this.circuitBuilder.buildCircuitWorldAsync(
        this.scene,
        this.quality,
        this.isSoftwareGl,
        this.shadowGen,
        {
          weather,
          timeOfDay,
          budgetMs: 5,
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

  private async prepareMatchSceneAsync(worldId: WorldId): Promise<void> {
    const token = ++this.prewarmToken;
    this.sceneReady = false;
    this.callbacks.onLoadProgress?.(18);
    await this.nextAnimFrame();
    if (this.disposed || token !== this.prewarmToken) return;
    await this.buildWorldSceneAsync(worldId, token);
    if (this.disposed || token !== this.prewarmToken) return;
    this.callbacks.onLoadProgress?.(45);
    await this.nextAnimFrame();
    if (this.disposed || token !== this.prewarmToken) return;
    await this.prewarmMatchScene(worldId, token);
  }

  private async prewarmMatchScene(worldId: WorldId, token: number): Promise<void> {
    const startMs = performance.now();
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
        const finSample = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX];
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
          this.callbacks.onLoadProgress?.(45 + Math.round(((i + 1) / totalPlayers) * 32));
          await this.nextAnimFrame();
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
        await this.nextAnimFrame();
        if (this.disposed || token !== this.prewarmToken) return;
      }
      this.callbacks.onHudUpdate?.(initSnap, this.localPlayerId);
      this.lastHudStatus = initSnap.status;
    }

    if (assetWarmupPromises.length > 0) {
      await Promise.race([
        Promise.all(assetWarmupPromises),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1600)),
      ]);
      if (this.disposed || token !== this.prewarmToken) return;
    }

    // Pre-compile unique material/mesh shaders in small ~5ms slices so scene.render() does not freeze the loading car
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

    let sliceStart = performance.now();
    for (let ci = 0; ci < compilePairs.length; ci++) {
      if (this.disposed || token !== this.prewarmToken) return;
      const pair = compilePairs[ci];
      try {
        await pair.mat.forceCompilationAsync(pair.mesh, { useInstances: pair.useInstances });
      } catch {
        // ignore individual shader pre-compilation fallback
      }
      if (this.disposed || token !== this.prewarmToken) return;
      if (performance.now() - sliceStart >= 5) {
        this.callbacks.onLoadProgress?.(
          83 + Math.round(((ci + 1) / Math.max(1, compilePairs.length)) * 13),
        );
        await this.nextAnimFrame();
        sliceStart = performance.now();
      }
    }
    if (this.disposed || token !== this.prewarmToken) return;

    const finalWarmup: Promise<unknown>[] = [this.scene.whenReadyAsync(true)];
    if (this.carChaosSim) {
      const elapsedSoFar = performance.now() - startMs;
      const minLeft = Math.max(180, 1050 - elapsedSoFar);
      finalWarmup.push(
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, minLeft);
        }),
      );
    }
    const timeoutPromise = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 1800);
    });

    this.callbacks.onLoadProgress?.(96);
    await Promise.race([Promise.all(finalWarmup), timeoutPromise]);
    if (this.disposed || token !== this.prewarmToken) return;

    this.callbacks.onLoadProgress?.(98);
    // Render one warm frame while all car/driver/powerup shaders are compiled
    this.scene.render();
    // Sync against freshest snapshot before lifting curtain so intro starts cleanly
    const syncSnap = this.latestServerSnap || initSnap;
    if (syncSnap && worldId === 'circuit') {
      this.introAnimSec = (syncSnap.carChaos?.introElapsedMs ?? 0) / 1000;
      this.syncSceneToSnapshot(syncSnap, 0, 0.016);
    }
    this.lastTime = performance.now();
    this.sceneReady = true;
    this.callbacks.onLoadProgress?.(100);
    this.callbacks.onSceneReady?.();
  }

  private clearMatch(): void {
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
    this.lastSnapServerMs = 0;
    this.serverClockOffsetMs = null;
    this.snapClockSamples = 0;
    this.snapJitterMs = 10;
    this.localCarPred = null;
    this.localCarPredPrev = null;
    this.localCarInputHistory = [];
    this.predAcc = 0;
    this.predSimStep = 0;
    this.predTimeScale = 1.0;
    this.pendingUseItemEdge = false;
    this.pendingUseItem2Edge = false;
    this.smoothedRttSec = 0.045;
    this.predErrX = 0;
    this.predErrY = 0;
    this.predErrZ = 0;
    this.predErrYaw = 0;
    this.prevSentUseItem = false;
    this.prevSentUseItem2 = false;
    this.pendingNetUseItem = false;
    this.pendingNetUseItem2 = false;
    this.prevSentMoveX = 0;
    this.prevSentMoveZ = 0;
    this.snapBuffer = [];
    this.interpDelayMs = 96;
    this.remoteVisErr.clear();
    this.predOpponents.clear();
    this.remoteColBump.clear();
    this.localColFxCooldown.clear();
    this.cachedItemBoxes = [];
    this.cachedStandings = [];
    this.cachedIntroOrderIds = [];
    this.optimisticBoxes.clear();
    this.optimisticConsumedSlots.clear();
    this.optimisticMissiles = [];
    this.optimisticShockwaves = [];
    this.lastOptBoxTime = 0;
    this.lastOptMissileTime = 0;
    this.lastOptShockwaveTime = 0;
    this.lastOptTurboTime = 0;
    this.lastOptRepairTime = 0;
    this.lastOptShieldTime = 0;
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
          x: this.localCarPred.pos.x + this.predErrX,
          y: this.localCarPred.pos.y + this.predErrY,
          z: this.localCarPred.pos.z + this.predErrZ,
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
        if (ev.playerId === this.localPlayerId) soundEngine.playCarBox();
        if (ev.pos) this.spawnBurst(ev.pos, '#F97316', 6);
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
            this.carCamHitShake = Math.max(this.carCamHitShake, 0.55);
          }
          const wPos = ev.pos || this.resolveCarEventPos(ev);
          if (wPos) {
            this.spawnExplosion(wPos, 'collision');
            this.spawnBurst(wPos, '#FACC15', 10);
            this.spawnBurst(wPos, '#FFFFFF', 6);
          }
          const hitRig = ev.playerId ? this.carRigs.get(ev.playerId) : undefined;
          if (hitRig) hitRig.rig.suspDip = -0.09;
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
        }
        if (ev.pos && !recentLocalFx) {
          this.spawnExplosion(ev.pos, 'collision');
          this.spawnBurst(ev.pos, '#FACC15', 10);
          this.spawnBurst(ev.pos, '#FFFFFF', 6);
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

      const dt = Math.min(Math.max(rawDtMs / 1000, 0.001), 0.05);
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
        if (useItemEdge) {
          this.pendingUseItemEdge = true;
          this.pendingNetUseItem = true;
          if (snap.carChaos && snap.status === 'playing') {
            this.triggerOptimisticItemUse(1, snap);
          }
        }
        if (useItem2Edge) {
          this.pendingUseItem2Edge = true;
          this.pendingNetUseItem2 = true;
          if (snap.carChaos && snap.status === 'playing') {
            this.triggerOptimisticItemUse(2, snap);
          }
        }
        this.inputSendAcc += dt;

        const mx = Math.round(Math.max(-1, Math.min(1, this.input.moveX || 0)) * 1000) / 1000;
        const mz = Math.round(Math.max(-1, Math.min(1, this.input.moveZ || 0)) * 1000) / 1000;
        const driveChanged =
          Math.abs(mx - this.prevSentMoveX) > 0.25 ||
          Math.abs(mz - this.prevSentMoveZ) > 0.25 ||
          (mx === 0 && this.prevSentMoveX !== 0) ||
          (mz === 0 && this.prevSentMoveZ !== 0);

        // Deterministic fixed-timestep (60Hz) client-side CarChaos prediction with simStep & seq tracking
        if (snap.carChaos && snap.status === 'playing' && this.localCarPred) {
          const localP = snap.players.find((p) => p.playerId === this.localPlayerId);
          if (localP && (localP.carDestroyedTimer ?? 0) <= 0) {
            this.predAcc = Math.min(CAR_FIXED_DT * 4, this.predAcc + dt * this.predTimeScale);
            while (this.predAcc >= CAR_FIXED_DT) {
              const stepUseItem = this.pendingUseItemEdge;
              const stepUseItem2 = this.pendingUseItem2Edge;
              this.pendingUseItemEdge = false;
              this.pendingUseItem2Edge = false;
              this.stepLocalCarPredOnce(
                mx,
                mz,
                stepUseItem,
                stepUseItem2,
                Boolean(localP.finished),
              );
              this.predAcc -= CAR_FIXED_DT;
            }
            const errBlend = Math.exp(-10 * dt);
            this.predErrX *= errBlend;
            this.predErrY *= errBlend;
            this.predErrZ *= errBlend;
            this.predErrYaw *= errBlend;
          }
        }

        const SEND_INTERVAL = 0.020;
        const shouldSendNow = Boolean(
          this.onSendInput &&
            (this.inputSendAcc >= SEND_INTERVAL ||
              useItemEdge ||
              useItem2Edge ||
              (driveChanged && this.inputSendAcc >= 0.008)),
        );

        if (shouldSendNow && this.onSendInput) {
          this.inputSendAcc = this.inputSendAcc >= SEND_INTERVAL
            ? Math.min(SEND_INTERVAL * 0.5, this.inputSendAcc - SEND_INTERVAL)
            : 0;
          this.prevSentMoveX = mx;
          this.prevSentMoveZ = mz;
          const sendUse1 = Boolean(this.input.useItem || this.pendingNetUseItem);
          const sendUse2 = Boolean(this.input.useItem2 || this.pendingNetUseItem2);
          this.pendingNetUseItem = false;
          this.pendingNetUseItem2 = false;
          if (!snap.carChaos || snap.status !== 'playing') {
            this.predSimStep += 1;
            this.pendingUseItemEdge = false;
            this.pendingUseItem2Edge = false;
            this.onSendInput({
              ...this.input,
              moveX: mx,
              moveZ: mz,
              useItem: sendUse1,
              useItem2: sendUse2,
              seq: this.predSimStep,
            });
          } else {
            const steps: PlayerInputStep[] = this.localCarInputHistory.slice(-24).map((h) => ({
              seq: h.simStep,
              moveX: h.input.moveX,
              moveZ: h.input.moveZ,
              ...(h.input.useItem ? { useItem: true } : {}),
              ...(h.input.useItem2 ? { useItem2: true } : {}),
            }));
            this.onSendInput({
              ...this.input,
              moveX: mx,
              moveZ: mz,
              useItem: sendUse1,
              useItem2: sendUse2,
              seq: this.predSimStep,
              ...(steps.length > 0 ? { steps } : {}),
            });
          }
        }
      }

      if (snap) {
        this.syncSceneToSnapshot(snap, this.elapsed, dt);
        this.hudThrottle += dt;
        const statusChanged = this.lastHudStatus !== snap.status;
        const hudInterval = snap.status === 'intro' ? 0.1 : 0.085;
        if (statusChanged || this.hudThrottle >= hudInterval) {
          this.hudThrottle = 0;
          this.lastHudStatus = snap.status;
          const baseHudSnap = this.enrichSnapForHud(snap);
          const predPose =
            !this.carChaosSim && baseHudSnap.carChaos && baseHudSnap.status === 'playing'
              ? this.getInterpolatedLocalCarPose(true)
              : null;
          if (predPose && this.localCarPred) {
            const pred = this.localCarPred;
            const hudSnap: MatchSnapshot = {
              ...baseHudSnap,
              players: baseHudSnap.players.map((pl) => {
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
            this.callbacks.onHudUpdate?.(baseHudSnap, this.localPlayerId);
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
      let interpS0: MatchSnapshot | null = null;
      let interpS1: MatchSnapshot | null = null;
      let interpFrac = 0;
      let interpSegSec = 0.025;
      let remoteExtrapSec = 0;
      let renderServerMs = this.lastSnapServerMs;
      if (!this.carChaosSim && snap.status === 'playing' && this.snapBuffer.length >= 1) {
        const buf = this.snapBuffer;
        const estServerNow =
          this.serverClockOffsetMs !== null
            ? performance.now() + this.serverClockOffsetMs
            : this.lastSnapServerMs;
        renderServerMs = estServerNow - this.interpDelayMs;
        const newest = buf[buf.length - 1];
        if (renderServerMs <= newest.serverMs && buf.length >= 2) {
          let idx1 = buf.length - 1;
          for (let bi = 1; bi < buf.length; bi++) {
            if (buf[bi].serverMs >= renderServerMs) {
              idx1 = bi;
              break;
            }
          }
          const a = buf[Math.max(0, idx1 - 1)];
          const b = buf[idx1];
          if (a && b && b.serverMs > a.serverMs) {
            interpS0 = a.snap;
            interpS1 = b.snap;
            interpSegSec = Math.max(0.008, (b.serverMs - a.serverMs) / 1000);
            interpFrac = Math.min(1.0, Math.max(0, (renderServerMs - a.serverMs) / (b.serverMs - a.serverMs)));
          }
        } else if (renderServerMs > newest.serverMs) {
          // Buffer depleted by packet loss/jitter: smoothly transition into dead-reckoning instead of freezing!
          remoteExtrapSec = Math.min(0.38, Math.max(0, (renderServerMs - newest.serverMs) / 1000));
        }
      }
      const localPredAlpha = this.localCarPredPrev
        ? Math.max(0, Math.min(1, this.predAcc / CAR_FIXED_DT))
        : 1;
      const localPredServerMs =
        !this.carChaosSim && this.localCarPred && this.predSimStep > 0
          ? (this.predSimStep - 1 + localPredAlpha) * (1000 / 60)
          : renderServerMs;

      let renderCarChaos = snap.carChaos;
      let baseProjServerMs = this.lastSnapServerMs;
      if (renderCarChaos && interpS0?.carChaos && interpS1?.carChaos) {
        baseProjServerMs = renderServerMs;
        if (renderCarChaos.projectiles.length > 0) {
          const prevProjs = interpS0.carChaos.projectiles;
          const nextProjs = interpS1.carChaos.projectiles;
          if (nextProjs.length > 0) {
            const prevMap = new Map(prevProjs.map((pr) => [pr.id, pr]));
            const interpProjs = nextProjs.map((pr1) => {
              const pr0 = prevMap.get(pr1.id);
              if (!pr0) return pr1;
              const dy = wrapAngleRad(pr1.yaw - pr0.yaw);
              return {
                ...pr1,
                pos: {
                  x: pr0.pos.x + (pr1.pos.x - pr0.pos.x) * interpFrac,
                  y: pr0.pos.y + (pr1.pos.y - pr0.pos.y) * interpFrac,
                  z: pr0.pos.z + (pr1.pos.z - pr0.pos.z) * interpFrac,
                },
                yaw: wrapAngleRad(pr0.yaw + dy * interpFrac),
              };
            });
            renderCarChaos = { ...renderCarChaos, projectiles: interpProjs };
          }
        }
      }

      // Sync countdown & GO! audio cues cleanly once per transition
      const prevMatchStatus = this.lastMatchStatus;
      if (snap.status === 'countdown') {
        if (snap.countdownSec > 0 && snap.countdownSec !== this.lastCountdownSpoken) {
          this.lastCountdownSpoken = snap.countdownSec;
          soundEngine.playCountdownBeep(false);
        }
      } else if (snap.status === 'playing' && this.lastMatchStatus === 'countdown') {
        soundEngine.playCountdownBeep(true);
      }
      this.lastMatchStatus = snap.status;
      const justLeftIntro = prevMatchStatus === 'intro' && snap.status !== 'intro';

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
          // Waiting briefly for all room clients to finish prewarm at t=0
          this.introAnimSec = 0;
        } else {
          // Smooth monotonic 60fps local clock progression corrected gently against server intro time
          this.introAnimSec += dt;
          const diff = serverIntroSec - this.introAnimSec;
          if (Math.abs(diff) > 0.6) {
            this.introAnimSec = serverIntroSec;
          } else if (diff > 0) {
            this.introAnimSec += diff * Math.min(1, dt * 3.0);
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

      const interpP0Map = interpS0 ? new Map(interpS0.players.map((pl) => [pl.playerId, pl])) : null;
      const interpP1Map = interpS1 ? new Map(interpS1.players.map((pl) => [pl.playerId, pl])) : null;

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
          const orderIdx = introSlotOrder.get(p.playerId) ?? 0;
          const carStart = INTRO_TRACK_PHASE_SEC + orderIdx * INTRO_CAR_STEP_SEC;
          const carEnd = carStart + INTRO_CAR_STEP_SEC;
          const t = this.introAnimSec;

          if (t < carStart) {
            // Parked hidden off-grid until its individual dramatic entrance cue
            entry.rig.root.setEnabled(false);
            entry.shadow.isVisible = false;
            continue;
          }

          entry.rig.root.setEnabled(true);
          const u = Math.max(0, Math.min(1, (t - carStart) / INTRO_CAR_STEP_SEC));
          const isArriving = t < carEnd && u < 0.995;

          const fwdX = Math.sin(p.yaw);
          const fwdZ = Math.cos(p.yaw);
          const rightX = fwdZ;
          const rightZ = -fwdX;

          // Arrival travel (0..0.94 arrives cleanly to grid line; 0.94..1.0 settles suspension)
          const s = Math.min(1, u / 0.94);
          const sShaped = Math.pow(s, 0.82);
          const smoothArrival = 3 * sShaped * sShaped - 2 * sShaped * sShaped * sShaped;
          const backDist = 25.0 * (1 - smoothArrival);
          const latSway = Math.sin(s * Math.PI) * (orderIdx % 2 === 0 ? -0.45 : 0.45) * (1 - s);

          const visX = p.pos.x - fwdX * backDist + rightX * latSway;
          const visZ = p.pos.z - fwdZ * backDist + rightZ * latSway;
          const proj =
            backDist > 0.05 ? projectToCircuit(visX, visZ, false, CIRCUIT_FINISH_SAMPLE_IDX) : null;
          const visY = proj ? proj.groundY + 0.08 : p.pos.y;
          const yawWeave = isArriving ? Math.cos(s * Math.PI * 1.5) * 0.032 * (1 - s) : 0;

          entry.rig.root.position.set(visX, visY, visZ);
          entry.rig.root.rotation.y = p.yaw + yawWeave;
          this.updateCarContactShadow(entry, true, 0);

          // Instantaneous realistic speed & brake dive curve
          const visSpeed = !isArriving
            ? 0
            : u < 0.94
              ? 32.0 * Math.pow(Math.sin(Math.min(1, s) * Math.PI), 0.72) * (1 - Math.max(0, (s - 0.65) / 0.35) * 0.75)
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

          if (isArriving && u >= 0.03 && !this.introApproachTriggered.has(orderIdx)) {
            this.introApproachTriggered.add(orderIdx);
            soundEngine.playIntroCarApproach(0.94 + (orderIdx % 4) * 0.06);
          }
          if (isArriving && u >= 0.58 && !this.introBrakeTriggered.has(orderIdx)) {
            this.introBrakeTriggered.add(orderIdx);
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
          this.localCarPred !== null;

        const ip0 = !usePred && interpP0Map ? interpP0Map.get(p.playerId) : undefined;
        const ip1 = !usePred && interpP1Map ? interpP1Map.get(p.playerId) : undefined;
        const interpSegDist = ip0 && ip1 ? Math.hypot(ip1.pos.x - ip0.pos.x, ip1.pos.z - ip0.pos.z) : 999;
        const canInterpRemote = Boolean(ip0 && ip1) && interpSegDist < 16;

        const useExtrap =
          !this.carChaosSim &&
          !usePred &&
          !canInterpRemote &&
          remoteExtrapSec > 0 &&
          !p.finished &&
          (p.carDestroyedTimer ?? 0) <= 0;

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
        } else if (canInterpRemote && ip0 && ip1) {
          const t = interpFrac;
          if (interpSegSec <= 0.14 && interpSegDist > 0.01) {
            // Cubic Hermite spline interpolation for buttery cornering between server snapshots
            const t2 = t * t;
            const t3 = t2 * t;
            const h00 = 2 * t3 - 3 * t2 + 1;
            const h10 = t3 - 2 * t2 + t;
            const h01 = -2 * t3 + 3 * t2;
            const h11 = t3 - t2;
            targetX = h00 * ip0.pos.x + h10 * (ip0.vel.x * interpSegSec) + h01 * ip1.pos.x + h11 * (ip1.vel.x * interpSegSec);
            targetZ = h00 * ip0.pos.z + h10 * (ip0.vel.z * interpSegSec) + h01 * ip1.pos.z + h11 * (ip1.vel.z * interpSegSec);
          } else {
            targetX = ip0.pos.x + (ip1.pos.x - ip0.pos.x) * t;
            targetZ = ip0.pos.z + (ip1.pos.z - ip0.pos.z) * t;
          }
          targetY = ip0.pos.y + (ip1.pos.y - ip0.pos.y) * t;
          let rdy = ip1.yaw - ip0.yaw;
          while (rdy > Math.PI) rdy -= Math.PI * 2;
          while (rdy < -Math.PI) rdy += Math.PI * 2;
          targetYaw = wrapAngleRad(ip0.yaw + rdy * t);
          remoteSpd = (ip0.carSpeed ?? 0) + ((ip1.carSpeed ?? 0) - (ip0.carSpeed ?? 0)) * t;
          remoteSteer = (ip0.carSteer ?? 0) + ((ip1.carSteer ?? 0) - (ip0.carSteer ?? 0)) * t;
          if (ip0.carPitch !== undefined && ip1.carPitch !== undefined) {
            remotePitch = ip0.carPitch + (ip1.carPitch - ip0.carPitch) * t;
          }
          if (ip0.carRoll !== undefined && ip1.carRoll !== undefined) {
            remoteRoll = ip0.carRoll + (ip1.carRoll - ip0.carRoll) * t;
          }
          if (ip0.carSuspOffset !== undefined && ip1.carSuspOffset !== undefined) {
            remoteSusp = ip0.carSuspOffset + (ip1.carSuspOffset - ip0.carSuspOffset) * t;
          }
          if (ip0.carSlipRatio !== undefined && ip1.carSlipRatio !== undefined) {
            remoteSlip = ip0.carSlipRatio + (ip1.carSlipRatio - ip0.carSlipRatio) * t;
          }

          // Align opponent forward to the same prediction timeline as the local car so collisions meet visually & physically
          if (this.localCarPred && !p.finished && (p.carDestroyedTimer ?? 0) <= 0) {
            const projSec = Math.max(0, Math.min(0.28, (localPredServerMs - renderServerMs) / 1000));
            if (projSec > 0.002) {
              const baseVx = ip0.vel.x + (ip1.vel.x - ip0.vel.x) * t;
              const baseVz = ip0.vel.z + (ip1.vel.z - ip0.vel.z) * t;
              const baseYawVel = (ip0.carYawVel ?? 0) + ((ip1.carYawVel ?? 0) - (ip0.carYawVel ?? 0)) * t;
              const srcP = t >= 0.5 ? ip1 : ip0;
              const proxy: RemoteCarProxyState = {
                carConfig: entry.normalizedCfg,
                pos: { x: targetX, y: targetY, z: targetZ },
                vx: baseVx,
                vz: baseVz,
                yaw: targetYaw,
                yawVel: baseYawVel,
                speed: remoteSpd,
                suspVel: 0,
                grounded: srcP.grounded,
                onShortcut: Boolean(srcP.carOnShortcut),
                sampleHint: srcP.carSampleHint ?? p.carSampleHint ?? CIRCUIT_FINISH_SAMPLE_IDX,
                finished: false,
              };
              const subSteps = projSec > 0.08 ? 2 : 1;
              const subDt = projSec / subSteps;
              for (let si = 0; si < subSteps; si++) {
                advanceRemoteCarProxy(proxy, subDt);
              }
              targetX = proxy.pos.x;
              if (proxy.grounded) targetY = proxy.pos.y;
              targetZ = proxy.pos.z;
              targetYaw = proxy.yaw;
            }
          }
        } else if (useExtrap) {
          // Track-aware curved dead-reckoning aligned to local prediction timeline during packet delay
          const totalAheadSec = Math.max(
            remoteExtrapSec,
            Math.min(0.42, (localPredServerMs - this.lastSnapServerMs) / 1000),
          );
          const effDt = (1 - Math.exp(-totalAheadSec * 1.8)) / 1.8;
          const proxy = this.buildRemoteCarProxy(p);
          const subSteps = effDt > 0.08 ? 2 : 1;
          const subDt = effDt / subSteps;
          for (let si = 0; si < subSteps; si++) {
            advanceRemoteCarProxy(proxy, subDt);
          }
          targetX = proxy.pos.x;
          if (proxy.grounded) targetY = proxy.pos.y;
          targetZ = proxy.pos.z;
          targetYaw = proxy.yaw;
        }

        if (!usePred && !this.carChaosSim) {
          const bump = this.remoteColBump.get(p.playerId);
          if (bump) {
            const decay = Math.exp(-10 * dt);
            bump.dx *= decay;
            bump.dz *= decay;
            bump.dyaw *= decay;
            bump.timer -= dt;
            if (
              p.finished ||
              (p.carDestroyedTimer ?? 0) > 0 ||
              bump.timer <= 0 ||
              (Math.hypot(bump.dx, bump.dz) < 0.008 && Math.abs(bump.dyaw) < 0.004)
            ) {
              this.remoteColBump.delete(p.playerId);
            } else {
              targetX += bump.dx;
              targetZ += bump.dz;
              targetYaw = wrapAngleRad(targetYaw + bump.dyaw);
            }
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
        if (this.carChaosSim || usePred || justLeftIntro || visDist > 16) {
          this.remoteVisErr.delete(p.playerId);
          entry.rig.root.position.set(targetX, targetY, targetZ);
          entry.rig.root.rotation.y = targetYaw;
        } else if (canInterpRemote) {
          // Direct Cubic Hermite spline evaluation (no second low-pass filter lag); smooth one-shot seam on extrap recovery
          let rve = this.remoteVisErr.get(p.playerId);
          if (rve?.wasExtrap) {
            rve.x = entry.rig.root.position.x - targetX;
            rve.y = entry.rig.root.position.y - targetY;
            rve.z = entry.rig.root.position.z - targetZ;
            rve.yaw = wrapAngleRad(entry.rig.root.rotation.y - targetYaw);
            rve.wasExtrap = false;
          }
          if (rve) {
            const errBlend = Math.exp(-12 * dt);
            rve.x *= errBlend;
            rve.y *= errBlend;
            rve.z *= errBlend;
            rve.yaw *= errBlend;
            if (Math.hypot(rve.x, rve.z) < 0.008 && Math.abs(rve.yaw) < 0.004) {
              this.remoteVisErr.delete(p.playerId);
              rve = undefined;
            }
          }
          entry.rig.root.position.set(
            targetX + (rve?.x ?? 0),
            targetY + (rve?.y ?? 0),
            targetZ + (rve?.z ?? 0),
          );
          entry.rig.root.rotation.y = wrapAngleRad(targetYaw + (rve?.yaw ?? 0));
        } else {
          if (useExtrap) {
            const prevRve = this.remoteVisErr.get(p.playerId);
            if (!prevRve) {
              this.remoteVisErr.set(p.playerId, { x: 0, y: 0, z: 0, yaw: 0, wasExtrap: true });
            } else {
              prevRve.wasExtrap = true;
            }
          }
          const alpha = 1 - Math.exp(-(visDist > 0.8 ? 12 : 18) * dt);
          entry.rig.root.position.x += (targetX - entry.rig.root.position.x) * alpha;
          entry.rig.root.position.y += (targetY - entry.rig.root.position.y) * alpha;
          entry.rig.root.position.z += (targetZ - entry.rig.root.position.z) * alpha;

          let dyaw = targetYaw - entry.rig.root.rotation.y;
          while (dyaw > Math.PI) dyaw -= Math.PI * 2;
          while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          entry.rig.root.rotation.y += dyaw * alpha;
        }

        const isGrounded = usePred ? this.localCarPred!.grounded : p.grounded;
        if (entry.wasGrounded === false && isGrounded) {
          entry.rig.suspDip = -0.065;
        }
        entry.wasGrounded = isGrounded;

        const carPitchVal = predPose ? predPose.pitch : (remotePitch ?? 0);
        this.updateCarContactShadow(entry, isGrounded, carPitchVal);

        const spd = predPose ? predPose.speed : remoteSpd;
        const isDrifting = usePred ? this.localCarPred!.drifting : Boolean(p.carDrifting);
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

      if (renderCarChaos) {
        const nowPerf = performance.now();
        const leadProjSec =
          !this.carChaosSim && snap.status === 'playing' && this.localCarPred
            ? Math.max(0, Math.min(0.32, (localPredServerMs - baseProjServerMs) / 1000))
            : 0;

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

        // 2) Timeline-align projectiles to live rendered cars + ensure launch ahead of shooter bumper
        let alignedProjs: CarProjectileState[] = renderCarChaos.projectiles.map((pr) => {
          let px = pr.pos.x;
          let py = pr.pos.y;
          let pz = pr.pos.z;
          let pyaw = pr.yaw;

          if (leadProjSec > 0.002) {
            const tgtEntry = pr.targetId ? this.carRigs.get(pr.targetId) : undefined;
            const tgtPos = tgtEntry ? tgtEntry.rig.root.position : null;
            const subSteps = leadProjSec > 0.09 ? 2 : 1;
            const subDt = leadProjSec / subSteps;
            for (let si = 0; si < subSteps; si++) {
              if (pr.kind === 'straight_rocket') {
                px += Math.sin(pyaw) * pr.speed * subDt;
                pz += Math.cos(pyaw) * pr.speed * subDt;
                const pProj = projectToCircuit(px, pz, false);
                py = pProj.groundY + 0.72;
                continue;
              }
              if (pr.kind === 'leader_missile') {
                if (tgtPos) {
                  const distToTgt = Math.hypot(tgtPos.x - px, tgtPos.z - pz);
                  if (distToTgt < 1.35) break;
                  const desiredYaw = Math.atan2(tgtPos.x - px, tgtPos.z - pz);
                  const diff = wrapAngleRad(desiredYaw - pyaw);
                  const maxTurn = 8.4 * subDt;
                  pyaw = wrapAngleRad(pyaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
                }
                const stepMove = pr.speed * subDt;
                px += Math.sin(pyaw) * stepMove;
                pz += Math.cos(pyaw) * stepMove;
                const pProj = projectToCircuit(px, pz, false);
                const dToTarget = tgtPos ? Math.hypot(tgtPos.x - px, tgtPos.z - pz) : 999;
                const diveAlpha = Math.max(0, Math.min(1, (dToTarget - 4) / 22));
                py = pProj.groundY + 0.9 + diveAlpha * 2.5;
                continue;
              }
              if (tgtPos) {
                const distToTgt = Math.hypot(tgtPos.x - px, tgtPos.z - pz);
                if (distToTgt < 1.25) break;
                if (distToTgt < 28) {
                  const desiredYaw = Math.atan2(tgtPos.x - px, tgtPos.z - pz);
                  const diff = wrapAngleRad(desiredYaw - pyaw);
                  const maxTurn = 6.4 * subDt;
                  pyaw = wrapAngleRad(pyaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
                }
              }
              const stepMove = pr.speed * subDt;
              if (tgtPos) {
                const distNow = Math.hypot(tgtPos.x - px, tgtPos.z - pz);
                if (stepMove >= Math.max(0.1, distNow - 1.0)) {
                  const ratio = Math.max(0, (distNow - 1.0) / Math.max(0.01, stepMove));
                  px += Math.sin(pyaw) * stepMove * ratio;
                  pz += Math.cos(pyaw) * stepMove * ratio;
                  py = Math.max(py, tgtPos.y + 0.72);
                  break;
                }
              }
              px += Math.sin(pyaw) * stepMove;
              pz += Math.cos(pyaw) * stepMove;
              const pProj = projectToCircuit(px, pz, false);
              py = pProj.groundY + 0.72;
            }
          }

          const ownerEntry = this.carRigs.get(pr.ownerId);
          if (ownerEntry && pr.life > 7.7) {
            const op = ownerEntry.rig.root.position;
            const oYaw = ownerEntry.rig.root.rotation.y;
            const fX = Math.sin(oYaw);
            const fZ = Math.cos(oYaw);
            const fwdProj = (px - op.x) * fX + (pz - op.z) * fZ;
            if (fwdProj < 2.8) {
              const push = 2.8 - fwdProj;
              px += fX * push;
              pz += fZ * push;
              const mProj = projectToCircuit(px, pz, false);
              py = mProj.groundY + (pr.kind === 'leader_missile' ? 2.8 : 0.72);
            }
          }

          return { ...pr, pos: { x: px, y: py, z: pz }, yaw: pyaw };
        });

        if (!this.carChaosSim && this.optimisticMissiles.length > 0) {
          const hasSrvLocalMissile = alignedProjs.some((pr) => pr.ownerId === this.localPlayerId);
          if (hasSrvLocalMissile) {
            this.optimisticMissiles = [];
          } else {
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
                  ? Math.hypot(tgtEntry.rig.root.position.x - om.pos.x, tgtEntry.rig.root.position.z - om.pos.z)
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
        }

        // 3) Center all electric shockwaves strictly around their caster car's live rendered position
        let alignedShockwaves: CarShockwaveState[] = renderCarChaos.shockwaves.map((sw) => {
          const ownerEntry = this.carRigs.get(sw.ownerId);
          const adjLife = Math.max(0.01, sw.life - leadProjSec);
          const frac = 1 - adjLife / Math.max(0.01, sw.maxLife);
          const adjRadius = 1.6 + (sw.maxRadius - 1.6) * Math.max(0, Math.min(1, frac));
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
            life: adjLife,
            radius: adjRadius,
          };
        });

        if (!this.carChaosSim && this.optimisticShockwaves.length > 0) {
          const hasSrvLocalSw = alignedShockwaves.some((sw) => sw.ownerId === this.localPlayerId);
          if (hasSrvLocalSw) {
            this.optimisticShockwaves = [];
          } else {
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
                      x: this.localCarPred.pos.x + this.predErrX,
                      y: this.localCarPred.pos.y + 0.55,
                      z: this.localCarPred.pos.z + this.predErrZ,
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
        }

        if (
          alignedBoxes !== renderCarChaos.itemBoxes ||
          alignedProjs !== renderCarChaos.projectiles ||
          alignedShockwaves !== renderCarChaos.shockwaves
        ) {
          renderCarChaos = {
            ...renderCarChaos,
            itemBoxes: alignedBoxes,
            projectiles: alignedProjs,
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

        const extraZoom = this.carCamScale - 1.0;
        const zoomFovAdd =
          extraZoom >= 0 ? Math.min(0.18, extraZoom * 0.21) : extraZoom * 0.18;
        const zoomDistMult = Math.max(0.75, this.carCamScale);
        const zoomHeightAdd = extraZoom >= 0 ? extraZoom * 5.2 : extraZoom * 2.5;

        const targetUsesPred =
          !this.carChaosSim &&
          cameraTarget.playerId === this.localPlayerId &&
          snap.status === 'playing' &&
          (cameraTarget.carDestroyedTimer ?? 0) <= 0 &&
          this.localCarPred !== null;
        const baseFov = (aspect < 0.85 ? 1.12 : aspect < 1.2 ? 0.98 : 0.88) + zoomFovAdd;
        const targetTurbo = targetUsesPred ? this.localCarPred!.turboTimer : (cameraTarget.carTurboTimer ?? 0);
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
        this.carCamHitShake = Math.max(0, this.carCamHitShake - dt * 2.4);
        const shakeAmp = Math.max(
          (cameraTarget.carHitTimer ?? 0) > 0 ? 0.28 : 0,
          this.carCamHitShake * 0.34,
        );
        const shake = shakeAmp > 0 ? Math.sin(elapsed * 55) * shakeAmp : 0;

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
    sortedPlayers: PlayerSimState[],
    localPlayer: PlayerSimState,
    introCount: number,
    dt: number,
  ): void {
    const t = this.introAnimSec;
    const carsEndSec = INTRO_TRACK_PHASE_SEC + introCount * INTRO_CAR_STEP_SEC;
    const finishSample = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX];
    const finPos = finishSample.pos;
    const finDir = finishSample.dir;
    const finRight = finishSample.right;

    const aspect =
      Math.max(1, this.canvas.clientWidth || window.innerWidth) /
      Math.max(1, this.canvas.clientHeight || window.innerHeight);

    let desiredX = finPos.x;
    let desiredY = finPos.y + 6;
    let desiredZ = finPos.z;
    let lookX = finPos.x;
    let lookY = finPos.y + 1.5;
    let lookZ = finPos.z;
    let targetFov = aspect < 0.85 ? 0.98 : 0.82;
    let shotKey = 'track_reveal';
    let focusPosForLight = finPos;

    if (t < INTRO_TRACK_PHASE_SEC) {
      const p1 = Math.max(0, Math.min(1, t / INTRO_TRACK_PHASE_SEC));
      const e1 = p1 * p1 * (3 - 2 * p1);
      desiredX = finPos.x + finRight.x * (-15 + 26 * e1) + finDir.x * (-14 - 12 * e1);
      desiredY = finPos.y + (9.2 - 4.7 * e1);
      desiredZ = finPos.z + finRight.z * (-15 + 26 * e1) + finDir.z * (-14 - 12 * e1);

      lookX = finPos.x + finDir.x * (4 - 20 * e1);
      lookY = finPos.y + (2.5 - 1.1 * e1);
      lookZ = finPos.z + finDir.z * (4 - 20 * e1);
      targetFov = aspect < 0.85 ? 1.02 : 0.86;
      shotKey = 'track_reveal';

      const localModel = this.getCachedModelId(localPlayer);
      soundEngine.updateCarEngine(0, 0.08, false, false, false, false, 1, localModel);
    } else if (t < carsEndSec) {
      const activeIdx = Math.min(
        introCount - 1,
        Math.max(0, Math.floor((t - INTRO_TRACK_PHASE_SEC) / INTRO_CAR_STEP_SEC)),
      );
      const localU = Math.max(
        0,
        Math.min(1, (t - (INTRO_TRACK_PHASE_SEC + activeIdx * INTRO_CAR_STEP_SEC)) / INTRO_CAR_STEP_SEC),
      );
      shotKey = `car_${activeIdx}`;
      const activePl = sortedPlayers[activeIdx] || localPlayer;
      const entry = this.carRigs.get(activePl.playerId);
      const carPos = entry ? entry.rig.root.position : activePl.pos;
      const carYaw = entry ? entry.rig.root.rotation.y : activePl.yaw;
      focusPosForLight = carPos;

      const fwdX = Math.sin(carYaw);
      const fwdZ = Math.cos(carYaw);
      const rightX = fwdZ;
      const rightZ = -fwdX;

      const shotType = activeIdx % 3;
      if (shotType === 0) {
        // Low front-3/4 tracking sweep capturing grille, headlights & seated driver
        const fDist = 6.2 - 1.6 * localU;
        const rDist = (activeIdx % 2 === 0 ? 1 : -1) * (3.2 - 0.75 * localU);
        desiredX = carPos.x + fwdX * fDist + rightX * rDist;
        desiredY = carPos.y + 1.25 + 0.35 * localU;
        desiredZ = carPos.z + fwdZ * fDist + rightZ * rDist;
        lookX = carPos.x + fwdX * 0.25;
        lookY = carPos.y + 0.65;
        lookZ = carPos.z + fwdZ * 0.25;
        targetFov = aspect < 0.85 ? 0.9 : 0.76;
      } else if (shotType === 1) {
        // Tight side wheel & decal close-up dolly highlighting spinning rims & brake dip
        const sideSign = activeIdx % 2 === 0 ? 1 : -1;
        const rDist = sideSign * (4.1 - 0.85 * localU);
        const fDist = 1.55 - 2.5 * localU;
        desiredX = carPos.x + rightX * rDist + fwdX * fDist;
        desiredY = carPos.y + 0.78 + 0.38 * localU;
        desiredZ = carPos.z + rightZ * rDist + fwdZ * fDist;
        lookX = carPos.x + fwdX * 0.15;
        lookY = carPos.y + 0.54;
        lookZ = carPos.z + fwdZ * 0.15;
        targetFov = aspect < 0.85 ? 0.82 : 0.68;
      } else {
        // Low rear-quarter spoiler & exhaust pan with finish gantry framing ahead
        const sideSign = activeIdx % 2 === 0 ? -1 : 1;
        const bDist = 5.7 - 0.9 * localU;
        const rDist = sideSign * (2.8 - 0.65 * localU);
        desiredX = carPos.x - fwdX * bDist + rightX * rDist;
        desiredY = carPos.y + 1.42 + 0.45 * localU;
        desiredZ = carPos.z - fwdZ * bDist + rightZ * rDist;
        lookX = carPos.x + fwdX * 1.45;
        lookY = carPos.y + 0.72;
        lookZ = carPos.z + fwdZ * 1.45;
        targetFov = aspect < 0.85 ? 0.94 : 0.80;
      }

      const demoSpeed = localU < 0.94 ? 26 * (1 - localU * 0.85) : 0;
      const activeModel = this.getCachedModelId(activePl);
      soundEngine.updateCarEngine(
        demoSpeed,
        localU < 0.56 ? 0.7 : 0,
        false,
        localU >= 0.56 && localU < 0.92,
        false,
        false,
        localU < 0.4 ? 2 : 1,
        activeModel,
      );
    } else {
      shotKey = 'grid_lineup';
      const p3 = Math.max(0, Math.min(1, (t - carsEndSec) / INTRO_LINEUP_PHASE_SEC));

      // Centroid of all grid cars
      let sumX = 0;
      let sumY = 0;
      let sumZ = 0;
      for (const pl of sortedPlayers) {
        sumX += pl.pos.x;
        sumY += pl.pos.y;
        sumZ += pl.pos.z;
      }
      const midX = sumX / sortedPlayers.length;
      const midY = sumY / sortedPlayers.length;
      const midZ = sumZ / sortedPlayers.length;
      focusPosForLight = { x: midX, y: midY, z: midZ };

      // Sweeping wide grid lineup arc
      const arcU = Math.min(1, p3 / 0.68);
      const arcEase = arcU * arcU * (3 - 2 * arcU);
      const latSweep = -7.5 + 15.0 * arcEase;
      const arcCamX = finPos.x + finDir.x * (-2.5 - 6.0 * arcEase) + finRight.x * latSweep;
      const arcCamY = midY + 3.1 + 1.1 * arcEase;
      const arcCamZ = finPos.z + finDir.z * (-2.5 - 6.0 * arcEase) + finRight.z * latSweep;

      // Exact countdown chase-cam destination for localPlayer
      const lpEntry = this.carRigs.get(localPlayer.playerId);
      const lpPos = lpEntry ? lpEntry.rig.root.position : localPlayer.pos;
      const lpYaw = lpEntry ? lpEntry.rig.root.rotation.y : localPlayer.yaw;
      const lpFwdX = Math.sin(lpYaw);
      const lpFwdZ = Math.cos(lpYaw);
      const baseDist = aspect < 0.85 ? 9.4 : 8.2;
      const baseHeight = aspect < 0.85 ? 4.3 : 3.6;
      const chaseX = lpPos.x - lpFwdX * baseDist;
      const chaseY = lpPos.y + baseHeight;
      const chaseZ = lpPos.z - lpFwdZ * baseDist;
      const chaseLookX = lpPos.x + lpFwdX * 3.8;
      const chaseLookY = lpPos.y + 1.2;
      const chaseLookZ = lpPos.z + lpFwdZ * 3.8;

      if (p3 <= 0.68) {
        desiredX = arcCamX;
        desiredY = arcCamY;
        desiredZ = arcCamZ;
        lookX = midX;
        lookY = midY + 1.05;
        lookZ = midZ;
        targetFov = aspect < 0.85 ? 1.02 : 0.86;
      } else {
        const blendU = (p3 - 0.68) / 0.32;
        const b = blendU * blendU * (3 - 2 * blendU);
        desiredX = arcCamX + (chaseX - arcCamX) * b;
        desiredY = arcCamY + (chaseY - arcCamY) * b;
        desiredZ = arcCamZ + (chaseZ - arcCamZ) * b;
        lookX = midX + (chaseLookX - midX) * b;
        lookY = midY + 1.05 + (chaseLookY - (midY + 1.05)) * b;
        lookZ = midZ + (chaseLookZ - midZ) * b;
        targetFov = (aspect < 0.85 ? 1.02 : 0.86) + ((aspect < 0.85 ? 1.12 : 0.88) - (aspect < 0.85 ? 1.02 : 0.86)) * b;
      }

      if (p3 > 0.85 && !this.introFinalCamSeeded) {
        this.introFinalCamSeeded = true;
        this.carCamYawSmooth = lpYaw;
      }

      const localModel = this.getCachedModelId(localPlayer);
      soundEngine.updateCarEngine(0, 0.14, false, false, false, false, 1, localModel);
    }

    const hardCut = this.introLastShotKey !== shotKey;
    if (hardCut) {
      this.introLastShotKey = shotKey;
      this.cameraPosSmooth.set(desiredX, desiredY, desiredZ);
      this.cameraLookSmooth.set(lookX, lookY, lookZ);
      this.camera.fov = targetFov;
      soundEngine.playIntroCameraWhoosh();
    } else {
      this.cameraPosSmooth.x = damp(this.cameraPosSmooth.x, desiredX, 11, dt);
      this.cameraPosSmooth.y = damp(this.cameraPosSmooth.y, desiredY, 11, dt);
      this.cameraPosSmooth.z = damp(this.cameraPosSmooth.z, desiredZ, 11, dt);
      this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, lookX, 13, dt);
      this.cameraLookSmooth.y = damp(this.cameraLookSmooth.y, lookY, 13, dt);
      this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, lookZ, 13, dt);
      this.camera.fov = damp(this.camera.fov, targetFov, 9, dt);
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
