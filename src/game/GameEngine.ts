import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  FreeCamera,
  HemisphericLight,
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
  computeCarOBBOverlap,
  driveCarChaosBots,
  stepCarPhysicsKinematics,
} from '../shared/carChaosSim.ts';
import {
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_SAMPLES,
  isForkJunctionOpen,
  projectToCircuit,
  sampleRampFloorAt,
} from '../shared/circuitMap.ts';
import {
  COMPLEX_BOT_WAYPOINTS,
  COMPLEX_HIDING_SPOTS,
  hasComplexLineOfSight,
} from '../shared/complexMap.ts';
import { HideSeekWorld } from '../shared/hideSeekSim.ts';
import {
  CarPredictor,
  SnapshotInterpolator,
  jsonSnapshotToNetFrame,
  projectileNumericId,
  NF_DESTROYED,
  NF_FINISHED,
  NF_SHORTCUT,
  quantizeAxis,
} from '../shared/netcode.ts';
import type { NetFrame, PredPose, RemotePose } from '../shared/netcode.ts';
import { InfectionWorld } from '../shared/infectionSim.ts';
import { LAB_BOT_WAYPOINTS, LAB_DEVICES } from '../shared/labMap.ts';
import { resolveWorldDef } from '../shared/levels.ts';
import { PhysicsWorld, PlayerInitConfig } from '../shared/physics.ts';
import {
  ANIMAL_CHARACTERS,
  CarConfig,
  CarItemBoxState,
  CarPowerupKind,
  CarProjectileState,
  CarStandingEntry,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  DEFAULT_CARCHAOS_SETTINGS,
  DEFAULT_HIDESEEK_SETTINGS,
  DEFAULT_INFECTION_SETTINGS,
  GameMode,
  GraphicsQuality,
  MatchSnapshot,
  PlayerInput,
  PlayerInputStep,
  PlayerSimState,
  TEAM_META,
  WorldId,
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
    }
  > = new Map();
  private contactShadowMat: StandardMaterial;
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
  private prevSentMoveX = 0;
  private prevSentMoveZ = 0;
  private pendingInputForceSend = false;
  private localHitTimer = 0;
  private lastLocalWallFxMs = 0;
  private lastLocalCarColFxMs = 0;
  private lastLocalBoxFxMs = 0;
  private lastLocalMissileFxMs = 0;
  private lastLocalJumpFxMs = 0;
  private lastLocalTurboFxMs = 0;
  private prevPredPosX = 0;
  private prevPredPosZ = 0;
  private hasPrevPredPos = false;
  private optimisticPickedBoxes = new Map<string, { kind: CarPowerupKind; slot: 1 | 2; expiresAtMs: number }>();
  private optimisticSlotOverride: {
    slot1?: { kind: CarPowerupKind | null; expiresAtMs: number; isClear?: boolean };
    slot2?: { kind: CarPowerupKind | null; expiresAtMs: number; isClear?: boolean };
  } = {};
  private optimisticLocalMissiles: Array<{
    id: string;
    pos: { x: number; y: number; z: number };
    yaw: number;
    speed: number;
    life: number;
    onShortcut: boolean;
    sampleHint: number;
  }> = [];
  private optMissileSeq = 0;
  private knownLocalServerProjIds = new Set<string>();
  private forceHudRefresh = false;
  private get localCarPred() {
    return this.predictor.state;
  }
  private cachedItemBoxes: CarItemBoxState[] = [];
  private cachedStandings: CarStandingEntry[] = [];
  private cachedIntroOrderIds: string[] = [];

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
  private carCamZoomMode: 0 | 1 | 2 = 2;
  private carCamScale = 0.8;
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

  public setCarCameraScale(scale: number): void {
    this.carCamScale = Math.max(0.8, Math.min(1.4, Number(scale) || 0.8));
    if (Math.abs(this.carCamScale - 1.28) <= 0.04) this.carCamZoomMode = 1;
    else if (Math.abs(this.carCamScale - 0.8) <= 0.04) this.carCamZoomMode = 2;
    else this.carCamZoomMode = 0;
  }

  public setNetworkRttMs(rttMs: number): void {
    this.predictor.setMeasuredRtt(rttMs);
  }

  public cycleSpectateTarget(dir: 1 | -1 = 1): void {
    this.spectateIndex = (this.spectateIndex + dir + 1000) % 1000;
  }

  public getCarFinishCamPhase(): 'none' | 'arrival' | 'spectate' {
    return this.finishCamPhase;
  }

  public getCarSpectateTarget(snap: MatchSnapshot | null): PlayerSimState | null {
    if (!snap?.carChaos || this.finishCamPhase !== 'spectate') return null;
    const unfinished = snap.players.filter(
      (pl) => !pl.finished && pl.playerId !== this.localPlayerId,
    );
    if (unfinished.length === 0) return null;
    return unfinished[this.spectateIndex % unfinished.length] || null;
  }

  public resetCarCamera(): void {
    this.carCamUserYaw = 0;
    this.carCamUserPitch = 0;
  }

  public cycleCarCameraZoom(): { mode: 0 | 1 | 2; label: string; scale: number } {
    this.carCamZoomMode = ((this.carCamZoomMode + 1) % 3) as 0 | 1 | 2;
    const scales = [1.0, 1.28, 0.8] as const;
    const labels = ['Normale', 'Ampia', 'Vicina'] as const;
    this.carCamScale = scales[this.carCamZoomMode];
    return { mode: this.carCamZoomMode, label: labels[this.carCamZoomMode], scale: this.carCamScale };
  }

  public getCarCameraZoomLabel(): string {
    return (['Normale', 'Ampia', 'Vicina'] as const)[this.carCamZoomMode];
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
      this.keyLight.shadowOrthoScale = 0.14;
      this.keyLight.shadowMinZ = 4;
      this.keyLight.shadowMaxZ = 72;
    } else {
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
        if (this.activeWorldId === 'circuit') {
          // Fast hardware shadow map lookup without expensive multi-tap Poisson sampling
          this.shadowGen.usePoissonSampling = false;
          this.shadowGen.usePercentageCloserFiltering = false;
          this.shadowGen.bias = 0.0012;
        } else {
          this.shadowGen.usePercentageCloserFiltering = q === 'high' && !isMobileDevice();
          this.shadowGen.bias = 0.0008;
        }
      } else if (this.activeWorldId === 'circuit') {
        this.shadowGen.usePoissonSampling = false;
        this.shadowGen.usePercentageCloserFiltering = false;
        this.shadowGen.bias = 0.0012;
      }
    }
  }

  public startLocalTraining(
    worldId: WorldId,
    mode: GameMode,
    playerId: string,
    username: string,
    skin: CharacterSkin,
    carConfig?: CarConfig,
  ): void {
    this.clearMatch();
    this.activeWorldId = worldId;
    this.localPlayerId = playerId;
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
      const botCars = isNoBotsSolo
        ? []
        : [
            { name: 'Blitz', car: { modelId: 'vortex_gt' as const, bodyColor: '#06B6D4', wheelId: 'holo_ring' as const, rimColor: '#FFFFFF', spoilerId: 'vortex_blades' as const, decalId: 'circuit_pulse' as const, trailId: 'hyper_warp' as const } },
            { name: 'TurboMax', car: { modelId: 'sedan_sports' as const, bodyColor: '#F59E0B', wheelId: 'default' as const, rimColor: '#0F172A', spoilerId: 'street' as const, decalId: 'stripes' as const, trailId: 'fire' as const } },
            { name: 'BajaRex', car: { modelId: 'truck' as const, bodyColor: '#22C55E', wheelId: 'offroad_spike' as const, rimColor: '#FACC15', spoilerId: 'none' as const, decalId: 'flames' as const, trailId: 'smoke' as const } },
            { name: 'DocFlux', car: { modelId: 'hover_delorean' as const, bodyColor: '#38BDF8', wheelId: 'racing' as const, rimColor: '#FFFFFF', spoilerId: 'jet_thrusters' as const, decalId: 'phoenix' as const, trailId: 'void_lightning' as const } },
            { name: 'Hyperion', car: { modelId: 'hyperion_x' as const, bodyColor: '#EC4899', wheelId: 'aero_disc' as const, rimColor: '#38BDF8', spoilerId: 'plasma_arch' as const, decalId: 'zodiac_apex' as const, trailId: 'sakura_neon' as const } },
          ];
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
      this.carChaosSim = new CarChaosWorld(racers, DEFAULT_CARCHAOS_SETTINGS);
      this.buildWorldScene('circuit');
      soundEngine.stopMusic();
      this.prewarmMatchScene('circuit');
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
      this.buildWorldScene('complex');
      soundEngine.stopMusic();
      this.prewarmMatchScene('complex');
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
      this.buildWorldScene('lab');
      soundEngine.stopMusic();
      this.prewarmMatchScene('lab');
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
    this.buildWorldScene(worldId);
    soundEngine.stopMusic();
    this.prewarmMatchScene(worldId);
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
    this.buildWorldScene(initialSnapshot.worldId);
    soundEngine.stopMusic();
    this.prewarmMatchScene(initialSnapshot.worldId);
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
          this.predictor.setSlotCarConfig(p.slotIndex, normalizeCarConfig(p.carConfig));
        }
      }
    }
  }

  private getEffectiveLocalHeldItems(
    localP: PlayerSimState,
    nowMs: number,
  ): { slot1: CarPowerupKind | null; slot2: CarPowerupKind | null } {
    let slot1: CarPowerupKind | null = localP.carHeldItem ?? null;
    let slot2: CarPowerupKind | null = localP.carHeldItem2 ?? null;
    const ov1 = this.optimisticSlotOverride.slot1;
    if (ov1) {
      if (nowMs >= ov1.expiresAtMs || (ov1.isClear ? slot1 === null : slot1 === ov1.kind)) {
        delete this.optimisticSlotOverride.slot1;
      } else {
        slot1 = ov1.kind;
      }
    }
    const ov2 = this.optimisticSlotOverride.slot2;
    if (ov2) {
      if (nowMs >= ov2.expiresAtMs || (ov2.isClear ? slot2 === null : slot2 === ov2.kind)) {
        delete this.optimisticSlotOverride.slot2;
      } else {
        slot2 = ov2.kind;
      }
    }
    return { slot1, slot2 };
  }

  private enrichSnapForHud(snap: MatchSnapshot): MatchSnapshot {
    if (this.carChaosSim || !snap.carChaos) {
      return snap;
    }
    const nowMs = performance.now();
    let changed = false;
    const players = snap.players.map((pl) => {
      let nextPl = pl;
      if (!pl.carConfig) {
        const cached = this.cachedCarCosmetics.get(pl.playerId);
        if (cached) {
          nextPl = { ...nextPl, carConfig: cached.carConfig, skin: pl.skin || cached.skin };
          changed = true;
        }
      }
      if (pl.playerId === this.localPlayerId && snap.status === 'playing') {
        const eff = this.getEffectiveLocalHeldItems(pl, nowMs);
        if (eff.slot1 !== (nextPl.carHeldItem ?? null) || eff.slot2 !== (nextPl.carHeldItem2 ?? null)) {
          nextPl = { ...nextPl, carHeldItem: eff.slot1, carHeldItem2: eff.slot2 };
          changed = true;
        }
      }
      return nextPl;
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

    const activeIds = new Set(snap.players.map((p) => p.playerId));
    if (standings.length > 0) {
      const filtered = standings.filter((s) => activeIds.has(s.playerId));
      this.cachedStandings = filtered;
      if (filtered.length !== standings.length) {
        standings = filtered;
        changed = true;
      }
    } else if (this.cachedStandings.length > 0) {
      const filtered = this.cachedStandings.filter((s) => activeIds.has(s.playerId));
      this.cachedStandings = filtered;
      standings = filtered;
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
      const cfg = p.carConfig ?? this.cachedCarCosmetics.get(p.playerId)?.carConfig;
      if (cfg) this.predictor.setSlotCarConfig(p.slotIndex, normalizeCarConfig(cfg));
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
      };
    });
    return { ...snap, players };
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
    if ((me.flags & NF_DESTROYED) !== 0) {
      this.predictor.deactivate();
      this.pendingUseItemEdge = false;
      this.pendingUseItem2Edge = false;
      return;
    }
    const cfg =
      this.carRigs.get(serverP.playerId)?.normalizedCfg ||
      this.predictor.state?.carConfig ||
      this.cachedCarCosmetics.get(serverP.playerId)?.carConfig ||
      normalizeCarConfig(serverP.carConfig || DEFAULT_CAR_CONFIG);
    const finished = (me.flags & NF_FINISHED) !== 0;
    const mx = quantizeAxis(this.input.moveX || 0);
    const mz = quantizeAxis(this.input.moveZ || 0);
    let respawn = false;
    for (const ev of snap.events) {
      if (ev.type === 'car_respawn' && (ev.playerId === this.localPlayerId || ev.targetId === this.localPlayerId)) {
        respawn = true;
      }
    }
    if (!this.predictor.active) {
      this.predictor.init(frame, me, cfg, finished, mx, mz, now);
      this.sendPredictedInputs(now, true);
      return;
    }
    this.predictor.reconcile(frame, me, { carConfig: cfg, finished, respawn, impact: false, nowMs: now });
    if (this.predictor.isBehindServer()) {
      this.predictor.init(frame, me, cfg, finished, mx, mz, now);
      this.sendPredictedInputs(now, true);
    }
  }

  private sendPredictedInputs(now: number, force = false): void {
    if (!this.onSendInput) return;
    if (!force && this.stepsSinceSend < 2) return;
    const steps = this.predictor.pendingSteps(28);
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

  private buildWorldScene(worldId: WorldId): void {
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
      this.camera.maxZ = 1550;
      this.hemiLight.intensity = 1.38;
      this.hemiLight.diffuse = Color3.FromHexString('#F0F9FF');
      this.hemiLight.groundColor = Color3.FromHexString('#4D7C0F');
      this.keyLight.intensity = 2.45;
      this.keyLight.diffuse = Color3.FromHexString('#FEF3C7');
      this.rimLight.intensity = 0.72;
      this.circuitBuilder.buildCircuitWorld(this.scene, this.quality, this.isSoftwareGl, this.shadowGen, {
        weather,
        timeOfDay,
      });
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

  private prewarmMatchScene(worldId: WorldId): void {
    const token = ++this.prewarmToken;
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

    const warmupPromises: Promise<unknown>[] = [];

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

        for (const p of initSnap.players) {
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
            const shadow = MeshBuilder.CreateDisc(
              `carshadow_${p.playerId}`,
              { radius: 1.5, tessellation: 12 },
              this.scene,
            );
            shadow.scaling.z = 1.45;
            shadow.rotation.x = Math.PI / 2;
            shadow.material = this.contactShadowMat;
            shadow.isPickable = false;
            entry = {
              rig,
              shadow,
              configKey: cfgKey,
              rawCarRef: p.carConfig,
              skinId: p.skin?.characterId,
              skinColor: p.skin?.bodyColor,
              normalizedCfg: cfg,
            };
            this.carRigs.set(p.playerId, entry);
          }
          if (entry.rig.driverRig?.readyPromise) {
            warmupPromises.push(entry.rig.driverRig.readyPromise.catch(() => undefined));
          }
          if (p.skin?.characterId) {
            warmupPromises.push(preloadAnimalGlb(p.skin.characterId));
          }
        }

        if (initSnap.carChaos?.itemBoxes) {
          this.circuitBuilder.prebuildPowerupPool(initSnap.carChaos.itemBoxes);
          this.circuitBuilder.updateDynamicCircuitState(
            initSnap.carChaos,
            0,
            initSnap.countdownSec,
            this.camera.position,
          );
        }
      }
      this.callbacks.onHudUpdate?.(initSnap, this.localPlayerId);
      this.lastHudStatus = initSnap.status;
    }

    warmupPromises.push(this.scene.whenReadyAsync(true));
    const timeoutPromise = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 5500);
    });

    void Promise.race([Promise.all(warmupPromises), timeoutPromise]).then(() => {
      if (this.disposed || token !== this.prewarmToken) return;
      // Render one warm frame while all car/driver/powerup rigs are active to compile every shader upfront
      this.scene.render();
      // Sync against freshest snapshot before lifting curtain so intro starts cleanly
      const syncSnap = this.latestServerSnap || initSnap;
      if (syncSnap && worldId === 'circuit') {
        this.introAnimSec = (syncSnap.carChaos?.introElapsedMs ?? 0) / 1000;
        this.syncSceneToSnapshot(syncSnap, 0, 0.016);
      }
      this.lastTime = performance.now();
      this.sceneReady = true;
      this.callbacks.onSceneReady?.();
    });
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
    this.netInterp.reset();
    this.predictor = new CarPredictor();
    this.latestNetFrame = null;
    this.lastNetFrameMs = 0;
    this.slotToPlayerId.clear();
    this.playerIdToSlot.clear();
    this.stepsSinceSend = 0;
    this.pendingUseItemEdge = false;
    this.pendingUseItem2Edge = false;
    this.inputSeqCounter = 0;
    this.prevSentUseItem = false;
    this.prevSentUseItem2 = false;
    this.prevSentMoveX = 0;
    this.prevSentMoveZ = 0;
    this.pendingInputForceSend = false;
    this.localHitTimer = 0;
    this.lastLocalWallFxMs = 0;
    this.lastLocalCarColFxMs = 0;
    this.lastLocalBoxFxMs = 0;
    this.lastLocalMissileFxMs = 0;
    this.lastLocalJumpFxMs = 0;
    this.lastLocalTurboFxMs = 0;
    this.prevPredPosX = 0;
    this.prevPredPosZ = 0;
    this.hasPrevPredPos = false;
    this.optimisticPickedBoxes.clear();
    this.optimisticSlotOverride = {};
    this.optimisticLocalMissiles = [];
    this.knownLocalServerProjIds.clear();
    this.forceHudRefresh = false;
    this.cachedItemBoxes = [];
    this.cachedStandings = [];
    this.cachedIntroOrderIds = [];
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

  private handleEvents(snap: MatchSnapshot): void {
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
        const alreadyPlayedLocal =
          ev.playerId === this.localPlayerId && performance.now() - this.lastLocalBoxFxMs < 1100;
        if (!alreadyPlayedLocal) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarBox();
          if (ev.pos) this.spawnBurst(ev.pos, '#FACC15', 10);
        }
      } else if (ev.type === 'car_missile') {
        const alreadyPlayedLocal =
          ev.playerId === this.localPlayerId && performance.now() - this.lastLocalMissileFxMs < 1100;
        if (!alreadyPlayedLocal) {
          soundEngine.playCarMissile();
          if (ev.pos) this.spawnBurst(ev.pos, '#F97316', 8);
        }
      } else if (ev.type === 'car_bomb_drop') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarBox();
        if (ev.pos) this.spawnBurst(ev.pos, '#F97316', 6);
      } else if (ev.type === 'car_bomb_explode') {
        soundEngine.playCarExplode();
        if (ev.pos) {
          this.spawnExplosion(ev.pos, 'bomb');
          this.spawnBurst(ev.pos, '#EF4444', 18);
          this.spawnBurst(ev.pos, '#F97316', 14);
          this.spawnBurst(ev.pos, '#475569', 10);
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
        const alreadyPlayedLocal =
          ev.playerId === this.localPlayerId && performance.now() - this.lastLocalTurboFxMs < 950;
        if (!alreadyPlayedLocal) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarTurbo();
          if (ev.pos) this.spawnBurst(ev.pos, '#38BDF8', 10);
        }
      } else if (ev.type === 'car_shockwave') {
        soundEngine.playCarShockwave();
        if (ev.pos) this.spawnBurst(ev.pos, '#8B5CF6', 14);
      } else if (ev.type === 'car_repair') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarRepair();
        if (ev.pos) this.spawnBurst(ev.pos, '#22C55E', 12);
      } else if (ev.type === 'car_shield') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarShield();
        if (ev.pos) this.spawnBurst(ev.pos, '#06B6D4', 10);
      } else if (ev.type === 'car_shield_block') {
        soundEngine.playCarShieldBlock();
        if (ev.pos) {
          this.spawnExplosion(ev.pos, 'collision');
          this.spawnBurst(ev.pos, '#38BDF8', 14);
        }
      } else if (ev.type === 'car_hit') {
        const nowPerf = performance.now();
        const isRecentLocalWallCrash =
          ev.playerId === this.localPlayerId && nowPerf - this.lastLocalWallFxMs < 750;
        const isRecentLocalCarCol =
          ev.playerId === this.localPlayerId && nowPerf - this.lastLocalCarColFxMs < 750;
        if (!isRecentLocalWallCrash && !isRecentLocalCarCol) {
          soundEngine.playHit();
          if (ev.pos) {
            this.spawnExplosion(ev.pos, 'missile');
            this.spawnBurst(ev.pos, '#EF4444', 16);
            this.spawnBurst(ev.pos, '#FACC15', 12);
            this.spawnBurst(ev.pos, '#475569', 8);
          }
        }
      } else if (ev.type === 'car_explode') {
        soundEngine.playCarExplode();
        if (ev.pos) {
          this.spawnExplosion(ev.pos, 'explode');
          this.spawnBurst(ev.pos, '#EF4444', 20);
          this.spawnBurst(ev.pos, '#FACC15', 16);
          this.spawnBurst(ev.pos, '#334155', 12);
        }
      } else if (ev.type === 'car_respawn') {
        if (ev.playerId === this.localPlayerId) soundEngine.playRevive();
        if (ev.pos) this.spawnBurst(ev.pos, '#38BDF8', 10);
      } else if (ev.type === 'car_jump') {
        const alreadyPlayedLocal =
          ev.playerId === this.localPlayerId && performance.now() - this.lastLocalJumpFxMs < 650;
        if (!alreadyPlayedLocal) {
          if (ev.playerId === this.localPlayerId) soundEngine.playCarJump();
          if (ev.pos) this.spawnBurst(ev.pos, '#38BDF8', 8);
        }
      } else if (ev.type === 'car_land') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarLand();
        if (ev.pos) this.spawnBurst(ev.pos, '#CBD5E1', 6);
      } else if (ev.type === 'car_collision') {
        const involvesLocal = ev.playerId === this.localPlayerId || ev.targetId === this.localPlayerId;
        const alreadyPlayedLocal =
          involvesLocal && performance.now() - this.lastLocalCarColFxMs < 750;
        if (!alreadyPlayedLocal) {
          if (involvesLocal) soundEngine.playCarCollision();
          if (ev.pos) {
            this.spawnExplosion(ev.pos, 'collision');
            this.spawnBurst(ev.pos, '#FACC15', 10);
            this.spawnBurst(ev.pos, '#FFFFFF', 6);
          }
        }
      } else if (ev.type === 'car_lap') {
        if (ev.playerId === this.localPlayerId) soundEngine.playCarLap();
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
        driveCarChaosBots(this.carChaosSim, this.carBotIds, preSnap);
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
        if (useItemEdge) this.pendingUseItemEdge = true;
        if (useItem2Edge) this.pendingUseItem2Edge = true;
        const mx = quantizeAxis(this.input.moveX || 0);
        const mz = quantizeAxis(this.input.moveZ || 0);
        if (mx !== this.prevSentMoveX || mz !== this.prevSentMoveZ || useItemEdge || useItem2Edge) {
          this.prevSentMoveX = mx;
          this.prevSentMoveZ = mz;
          this.pendingInputForceSend = true;
        }
        const predDt = Math.min(Math.max(rawDtMs / 1000, 0.001), 0.30);

        // Remote entities: advance the playout clock on the simulation timeline
        this.netInterp.advance(predDt, now);

        if (this.localHitTimer > 0) {
          this.localHitTimer = Math.max(0, this.localHitTimer - dt);
        }

        if (snap.carChaos && snap.status === 'playing') {
          const localP = snap.players.find((p) => p.playerId === this.localPlayerId);
          if (this.predictor.active && localP) {
            // Trigger immediate optimistic launch/consume when pressing UseItem / UseItem2
            if ((useItemEdge || useItem2Edge) && !localP.finished && (localP.carDestroyedTimer ?? 0) <= 0) {
              const effHeld = this.getEffectiveLocalHeldItems(localP, now);
              const handleFire = (slotNum: 1 | 2, kind: CarPowerupKind | null) => {
                if (!kind) return;
                if (slotNum === 1) {
                  this.optimisticSlotOverride.slot1 = { kind: null, expiresAtMs: now + 950, isClear: true };
                } else {
                  this.optimisticSlotOverride.slot2 = { kind: null, expiresAtMs: now + 950, isClear: true };
                }
                this.forceHudRefresh = true;
                if (kind === 'homing_missile' && this.localCarPred) {
                  const pose = this.getInterpolatedLocalCarPose(false);
                  const yaw = pose ? pose.yaw : this.localCarPred.yaw;
                  const cx = pose ? pose.x : this.localCarPred.pos.x;
                  const cz = pose ? pose.z : this.localCarPred.pos.z;
                  const spd = pose ? pose.speed : this.localCarPred.speed;
                  const fwdX = Math.sin(yaw);
                  const fwdZ = Math.cos(yaw);
                  const mProj = projectToCircuit(
                    cx + fwdX * 3.5,
                    cz + fwdZ * 3.5,
                    this.localCarPred.onShortcut,
                    this.localCarPred.sampleHint,
                  );
                  const maxLat = Math.max(1.2, mProj.halfWidth - 1.15);
                  const clampedLat = Math.max(-maxLat, Math.min(maxLat, mProj.signedLateral));
                  const sx = mProj.sample.pos.x + mProj.sample.right.x * clampedLat;
                  const sz = mProj.sample.pos.z + mProj.sample.right.z * clampedLat;
                  this.optimisticLocalMissiles.push({
                    id: `opt_hm_${++this.optMissileSeq}`,
                    pos: { x: sx, y: mProj.groundY + 0.72, z: sz },
                    yaw,
                    speed: Math.max(66, spd + 24),
                    life: 1.0,
                    onShortcut: mProj.onShortcut,
                    sampleHint: mProj.sample.idx,
                  });
                  this.lastLocalMissileFxMs = now;
                  soundEngine.playCarMissile();
                  this.spawnBurst({ x: sx, y: mProj.groundY + 0.72, z: sz }, '#F97316', 8);
                }
              };
              if (useItemEdge) handleFire(1, effHeld.slot1);
              if (useItem2Edge) handleFire(2, effHeld.slot2);
            }

            // Fixed-step (60 Hz) client-side prediction: the car responds instantly to input
            const n = this.predictor.advance(
              predDt,
              mx,
              mz,
              () => {
                const v = this.pendingUseItemEdge;
                this.pendingUseItemEdge = false;
                return v;
              },
              () => {
                const v = this.pendingUseItem2Edge;
                this.pendingUseItem2Edge = false;
                return v;
              },
              Boolean(localP.finished),
              now,
            );
            this.stepsSinceSend += n;
            const forceNow = (this.pendingInputForceSend && n > 0) || useItemEdge || useItem2Edge;
            if (forceNow) this.pendingInputForceSend = false;
            this.sendPredictedInputs(now, forceNow);

            // Immediate 0ms local collision, guardrail crash, jump, and boost pad visual/audio FX
            const impacts = this.predictor.drainLocalImpacts();
            for (const imp of impacts) {
              if (imp.kind === 'wall' && now - this.lastLocalWallFxMs > 550) {
                this.lastLocalWallFxMs = now;
                this.localHitTimer = Math.max(this.localHitTimer, 0.45);
                soundEngine.playCarCollision();
                this.spawnExplosion(imp.pos, 'collision');
                this.spawnBurst(imp.pos, '#FACC15', 10);
                this.spawnBurst(imp.pos, '#EF4444', 6);
              } else if (imp.kind === 'car' && now - this.lastLocalCarColFxMs > 420) {
                this.lastLocalCarColFxMs = now;
                this.localHitTimer = Math.max(this.localHitTimer, imp.intensity > 3.8 ? 0.45 : 0.28);
                soundEngine.playCarCollision();
                this.spawnExplosion(imp.pos, 'collision');
                this.spawnBurst(imp.pos, '#FACC15', 10);
                this.spawnBurst(imp.pos, '#FFFFFF', 6);
              } else if (imp.kind === 'jump' && now - this.lastLocalJumpFxMs > 550) {
                this.lastLocalJumpFxMs = now;
                soundEngine.playCarJump();
                this.spawnBurst(imp.pos, '#38BDF8', 8);
              } else if (imp.kind === 'land' && imp.intensity > 5.0) {
                soundEngine.playCarLand();
                this.spawnBurst(imp.pos, '#CBD5E1', 6);
              } else if (imp.kind === 'turbo' && now - this.lastLocalTurboFxMs > 900) {
                this.lastLocalTurboFxMs = now;
                soundEngine.playCarTurbo();
                this.spawnBurst(imp.pos, '#38BDF8', 10);
              }
            }

            // Immediate 0ms optimistic powerup box pickup when predicted car crosses active boxes
            if (!localP.finished && (localP.carDestroyedTimer ?? 0) <= 0 && this.localCarPred) {
              const effHeld = this.getEffectiveLocalHeldItems(localP, now);
              const predX = this.localCarPred.pos.x;
              const predY = this.localCarPred.pos.y;
              const predZ = this.localCarPred.pos.z;
              const midX = this.hasPrevPredPos ? (this.prevPredPosX + predX) * 0.5 : predX;
              const midZ = this.hasPrevPredPos ? (this.prevPredPosZ + predZ) * 0.5 : predZ;
              this.prevPredPosX = predX;
              this.prevPredPosZ = predZ;
              this.hasPrevPredPos = true;

              for (const [bid, cl] of this.optimisticPickedBoxes.entries()) {
                const srvBox = snap.carChaos.itemBoxes.find((b) => b.id === bid);
                if (now >= cl.expiresAtMs || (srvBox && !srvBox.active)) {
                  this.optimisticPickedBoxes.delete(bid);
                }
              }

              if (!effHeld.slot1 || !effHeld.slot2) {
                const pickupR2 = 2.65 * 2.65;
                for (const box of snap.carChaos.itemBoxes) {
                  if (!box.active || this.optimisticPickedBoxes.has(box.id)) continue;
                  const dxEnd = predX - box.pos.x;
                  const dzEnd = predZ - box.pos.z;
                  const dxMid = midX - box.pos.x;
                  const dzMid = midZ - box.pos.z;
                  if (
                    (dxEnd * dxEnd + dzEnd * dzEnd <= pickupR2 || dxMid * dxMid + dzMid * dzMid <= pickupR2) &&
                    Math.abs(predY - box.pos.y) < 2.6
                  ) {
                    const freeSlot: 1 | 2 = !effHeld.slot1 ? 1 : 2;
                    this.optimisticPickedBoxes.set(box.id, {
                      kind: box.kind,
                      slot: freeSlot,
                      expiresAtMs: now + 950,
                    });
                    if (freeSlot === 1) {
                      this.optimisticSlotOverride.slot1 = { kind: box.kind, expiresAtMs: now + 950 };
                    } else {
                      this.optimisticSlotOverride.slot2 = { kind: box.kind, expiresAtMs: now + 950 };
                    }
                    this.lastLocalBoxFxMs = now;
                    this.forceHudRefresh = true;
                    soundEngine.playCarBox();
                    this.spawnBurst(box.pos, '#FACC15', 10);
                    break;
                  }
                }
              }
            } else {
              this.hasPrevPredPos = false;
            }
          } else if (this.onSendInput && now - this.lastHeartbeatMs > 100) {
            // Nothing to simulate (wreck / waiting for first frame): keep the server input watchdog fed
            this.lastHeartbeatMs = now;
            this.onSendInput({ ...this.input, moveX: 0, moveZ: 0, steps: [], netInterpMs: this.netInterp.delayMs });
          }
        } else if (this.onSendInput) {
          // Lobby-like phases (intro / countdown): lightweight JSON input at 20 Hz
          this.inputSendAcc += dt;
          if (this.inputSendAcc >= 0.05 || useItemEdge || useItem2Edge) {
            this.inputSendAcc = 0;
            this.prevSentMoveX = mx;
            this.prevSentMoveZ = mz;
            this.inputSeqCounter += 1;
            this.pendingUseItemEdge = false;
            this.pendingUseItem2Edge = false;
            this.onSendInput({ ...this.input, moveX: mx, moveZ: mz, seq: this.inputSeqCounter });
          }
        }
      }

      if (snap) {
        this.syncSceneToSnapshot(snap, this.elapsed, dt);
        this.hudThrottle += dt;
        const statusChanged = this.lastHudStatus !== snap.status;
        const hudInterval = snap.status === 'intro' ? 0.1 : 0.085;
        if (statusChanged || this.forceHudRefresh || this.hudThrottle >= hudInterval) {
          this.forceHudRefresh = false;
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
              players: baseHudSnap.players.map((pl) =>
                pl.playerId === this.localPlayerId
                  ? {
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
                    }
                  : pl,
              ),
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
      const netActive =
        !this.carChaosSim && snap.status === 'playing' && this.netInterp.framesReceived > 0;

      let renderCarChaos = snap.carChaos;
      if (renderCarChaos && !this.carChaosSim) {
        const nowPerf = performance.now();
        // Step optimistic missiles while waiting ~1 RTT for server projectile confirmation
        if (this.optimisticLocalMissiles.length > 0) {
          const aliveOpt: typeof this.optimisticLocalMissiles = [];
          for (const om of this.optimisticLocalMissiles) {
            om.life -= dt;
            if (om.life <= 0) continue;
            const proj = projectToCircuit(om.pos.x, om.pos.z, om.onShortcut, om.sampleHint);
            om.onShortcut = proj.onShortcut;
            om.sampleHint = proj.sample.idx;
            const aheadIdx = om.onShortcut
              ? Math.min(CIRCUIT_ALT_SAMPLES.length - 1, proj.sample.idx + 6)
              : (proj.sample.idx + 6) % CIRCUIT_SAMPLES.length;
            const aheadS = om.onShortcut ? CIRCUIT_ALT_SAMPLES[aheadIdx] : CIRCUIT_SAMPLES[aheadIdx];
            const desiredYaw = Math.atan2(aheadS.pos.x - om.pos.x, aheadS.pos.z - om.pos.z);
            const diff = wrapAngleRad(desiredYaw - om.yaw);
            const maxTurn = 5.0 * dt;
            om.yaw = wrapAngleRad(om.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff)));
            om.pos.x += Math.sin(om.yaw) * om.speed * dt;
            om.pos.z += Math.cos(om.yaw) * om.speed * dt;
            const p2 = projectToCircuit(om.pos.x, om.pos.z, om.onShortcut, om.sampleHint);
            om.onShortcut = p2.onShortcut;
            om.sampleHint = p2.sample.idx;
            const maxLat = Math.max(1.2, p2.halfWidth - 0.85);
            if (p2.absLateral > maxLat) {
              const sgn = p2.signedLateral >= 0 ? 1 : -1;
              om.pos.x = p2.sample.pos.x + p2.sample.right.x * sgn * maxLat;
              om.pos.z = p2.sample.pos.z + p2.sample.right.z * sgn * maxLat;
            }
            om.pos.y = p2.groundY + 0.72;
            aliveOpt.push(om);
          }
          this.optimisticLocalMissiles = aliveOpt;
        }

        // Hide optimistically claimed item boxes immediately
        let nextBoxes = renderCarChaos.itemBoxes;
        if (this.optimisticPickedBoxes.size > 0 && nextBoxes.length > 0) {
          nextBoxes = nextBoxes.map((b) => {
            const cl = this.optimisticPickedBoxes.get(b.id);
            return cl && nowPerf < cl.expiresAtMs && b.active ? { ...b, active: false } : b;
          });
        }

        const predPoseForProj =
          snap.status === 'playing' && this.predictor.active
            ? this.getInterpolatedLocalCarPose(false)
            : null;
        const serverProjs = renderCarChaos.projectiles;
        const nextProjs: CarProjectileState[] = serverProjs.map((pr) => {
          const isLocalOwner = pr.ownerId === this.localPlayerId;
          if (isLocalOwner && !this.knownLocalServerProjIds.has(pr.id)) {
            this.knownLocalServerProjIds.add(pr.id);
            if (this.optimisticLocalMissiles.length > 0) {
              this.optimisticLocalMissiles.shift();
            }
          }
          const numId = projectileNumericId(pr.id);
          const q =
            isLocalOwner && this.predictor.active
              ? this.netInterp.sampleProjectileAt(numId, this.predictor.renderTime)
              : netActive
                ? this.netInterp.sampleProjectile(numId)
                : null;
          let px = q ? q.x : pr.pos.x;
          let py = q ? q.y : pr.pos.y;
          let pz = q ? q.z : pr.pos.z;
          const pyaw = q ? q.yaw : pr.yaw;

          // Guarantee freshly fired local missile NEVER renders behind local car bumper
          if (isLocalOwner && predPoseForProj && pr.life > 7.95) {
            const fx = Math.sin(predPoseForProj.yaw);
            const fz = Math.cos(predPoseForProj.yaw);
            const fwdDist = (px - predPoseForProj.x) * fx + (pz - predPoseForProj.z) * fz;
            if (fwdDist < 3.4) {
              const safeP = projectToCircuit(
                predPoseForProj.x + fx * 3.5,
                predPoseForProj.z + fz * 3.5,
                Boolean(this.localCarPred?.onShortcut),
                this.localCarPred?.sampleHint,
              );
              const maxLat = Math.max(1.2, safeP.halfWidth - 0.85);
              const lat = Math.max(-maxLat, Math.min(maxLat, safeP.signedLateral));
              px = safeP.sample.pos.x + safeP.sample.right.x * lat;
              pz = safeP.sample.pos.z + safeP.sample.right.z * lat;
              py = safeP.groundY + 0.72;
            }
          }
          return { ...pr, pos: { x: px, y: py, z: pz }, yaw: pyaw };
        });

        for (const om of this.optimisticLocalMissiles) {
          nextProjs.push({
            id: om.id,
            kind: 'homing_missile',
            ownerId: this.localPlayerId,
            targetId: null,
            pos: { ...om.pos },
            yaw: om.yaw,
            speed: om.speed,
            life: om.life,
          });
        }

        renderCarChaos = {
          ...renderCarChaos,
          itemBoxes: nextBoxes,
          projectiles: nextProjs,
        };
      }

      this.circuitBuilder.updateDynamicCircuitState(
        renderCarChaos,
        elapsed,
        snap.countdownSec,
        this.camera.position,
      );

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
          entry.rig.dispose();
          entry.shadow.dispose();
          this.carRigs.delete(id);
          this.prevCarSpeeds.delete(id);
          this.celebratedFinishIds.delete(id);
          this.cachedCarCosmetics.delete(id);
        }
      }

      const dtLead =
        netActive && this.predictor.active && this.netInterp.playTime >= 0
          ? Math.max(0, Math.min(0.28, this.predictor.renderTime - this.netInterp.playTime))
          : 0;

      interface CarRenderTarget {
        p: PlayerSimState;
        entry: NonNullable<ReturnType<GameEngine['carRigs']['get']>>;
        usePred: boolean;
        rp: RemotePose | null;
        predPose: PredPose | null;
        modelId: CarConfig['modelId'];
        targetX: number;
        targetY: number;
        targetZ: number;
        targetYaw: number;
        remoteSpd: number;
        remoteSteer: number;
        remotePitch: number | undefined;
        remoteRoll: number | undefined;
        remoteSusp: number | undefined;
        remoteSlip: number | undefined;
      }

      const carTargets: CarRenderTarget[] = [];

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
            const shadow = MeshBuilder.CreateDisc(
              `carshadow_${p.playerId}`,
              { radius: 1.5, tessellation: 12 },
              this.scene,
            );
            shadow.scaling.z = 1.45;
            shadow.rotation.x = Math.PI / 2;
            shadow.material = this.contactShadowMat;
            shadow.isPickable = false;
            entry = {
              rig,
              shadow,
              configKey: cfgKey,
              rawCarRef: p.carConfig,
              skinId,
              skinColor,
              normalizedCfg: cfg,
            };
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

          entry.shadow.position.set(visX, visY + 0.06, visZ);
          entry.shadow.rotation.y = entry.rig.root.rotation.y;
          entry.shadow.isVisible = true;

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

        const rp = !usePred && netActive ? this.netInterp.sample(p.slotIndex) : null;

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

          const activeRemote = !p.finished && (p.carDestroyedTimer ?? 0) <= 0;
          if (activeRemote && rp.mode !== 'hold' && dtLead > 0.001) {
            // Align interpolated remote cars onto the same timeline as the locally predicted car
            const eff = dtLead * 0.92;
            const dYaw = Math.max(-2.6, Math.min(2.6, rp.yawVel)) * dtLead * 0.65;
            const cs = Math.cos(dYaw);
            const sn = Math.sin(dYaw);
            const nvx = rp.vx * cs + rp.vz * sn;
            const nvz = -rp.vx * sn + rp.vz * cs;
            targetX += ((rp.vx + nvx) * 0.5) * eff;
            targetZ += ((rp.vz + nvz) * 0.5) * eff;
            if (!rp.grounded) {
              targetY += rp.vy * eff - 0.5 * 24 * eff * eff;
            }
            targetYaw = wrapAngleRad(targetYaw + dYaw);
          }

          if (activeRemote && (rp.mode !== 'interp' || dtLead > 0.001)) {
            const onSc = (rp.flags & NF_SHORTCUT) !== 0 || Boolean(p.carOnShortcut);
            const exProj = projectToCircuit(targetX, targetZ, onSc, p.carSampleHint);
            const maxExLat = Math.max(1.5, exProj.halfWidth - 1.05);
            const sideSign = exProj.signedLateral >= 0 ? 1 : -1;
            const forkOpen = isForkJunctionOpen(exProj.onShortcut, exProj.sample.idx, sideSign);
            if (exProj.absLateral > maxExLat && !forkOpen) {
              targetX = exProj.sample.pos.x + exProj.sample.right.x * sideSign * maxExLat;
              targetZ = exProj.sample.pos.z + exProj.sample.right.z * sideSign * maxExLat;
            }
            const exRamp = sampleRampFloorAt(targetX, targetZ, targetY, rp.vy);
            const exFloorY = exRamp.onRamp ? Math.max(exProj.groundY, exRamp.floorY) : exProj.groundY;
            if (rp.grounded || targetY <= exFloorY + 0.08) {
              targetY = exFloorY + 0.08;
            }
          }
        }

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

        carTargets.push({
          p,
          entry,
          usePred,
          rp,
          predPose,
          modelId: entry.normalizedCfg.modelId,
          targetX,
          targetY,
          targetZ,
          targetYaw,
          remoteSpd,
          remoteSteer,
          remotePitch,
          remoteRoll,
          remoteSusp,
          remoteSlip,
        });
      }

      if (netActive && !isIntro) {
        const localT = carTargets.find(
          (t) => t.usePred && !t.p.finished && (t.p.carDestroyedTimer ?? 0) <= 0,
        );
        if (localT) {
          for (let pass = 0; pass < 2; pass++) {
            for (const other of carTargets) {
              if (other === localT || other.p.finished || (other.p.carDestroyedTimer ?? 0) > 0) {
                continue;
              }
              const hit = computeCarOBBOverlap(
                { x: localT.targetX, y: localT.targetY, z: localT.targetZ },
                localT.targetYaw,
                localT.modelId,
                { x: other.targetX, y: other.targetY, z: other.targetZ },
                other.targetYaw,
                other.modelId,
              );
              if (hit) {
                const push = hit.overlap + 0.02;
                localT.targetX -= hit.nx * push;
                localT.targetZ -= hit.nz * push;
                const nowMs = performance.now();
                if (nowMs - this.lastLocalCarColFxMs > 420 && Math.abs(localT.p.carSpeed ?? 0) + Math.abs(other.p.carSpeed ?? 0) > 6) {
                  this.lastLocalCarColFxMs = nowMs;
                  this.localHitTimer = Math.max(this.localHitTimer, 0.32);
                  const cPos = {
                    x: (localT.targetX + other.targetX) * 0.5,
                    y: (localT.targetY + other.targetY) * 0.5 + 0.7,
                    z: (localT.targetZ + other.targetZ) * 0.5,
                  };
                  soundEngine.playCarCollision();
                  this.spawnExplosion(cPos, 'collision');
                  this.spawnBurst(cPos, '#FACC15', 10);
                  this.spawnBurst(cPos, '#FFFFFF', 6);
                }
              }
            }
          }
          const lpProj = projectToCircuit(
            localT.targetX,
            localT.targetZ,
            Boolean(this.localCarPred?.onShortcut),
            this.localCarPred?.sampleHint,
          );
          const maxLat = Math.max(1.5, lpProj.halfWidth - 1.05);
          const sideSign = lpProj.signedLateral >= 0 ? 1 : -1;
          if (
            lpProj.absLateral > maxLat &&
            !isForkJunctionOpen(lpProj.onShortcut, lpProj.sample.idx, sideSign)
          ) {
            localT.targetX = lpProj.sample.pos.x + lpProj.sample.right.x * sideSign * maxLat;
            localT.targetZ = lpProj.sample.pos.z + lpProj.sample.right.z * sideSign * maxLat;
          }
          const lpRamp = sampleRampFloorAt(
            localT.targetX,
            localT.targetZ,
            localT.targetY,
            this.localCarPred?.velY ?? 0,
          );
          const lpFloorY = lpRamp.onRamp ? Math.max(lpProj.groundY, lpRamp.floorY) : lpProj.groundY;
          if (this.localCarPred?.grounded || localT.targetY <= lpFloorY + 0.08) {
            localT.targetY = lpFloorY + 0.08;
          }
        }
      }

      for (const ct of carTargets) {
        const {
          p,
          entry,
          usePred,
          rp,
          predPose,
          targetX,
          targetY,
          targetZ,
          targetYaw,
          remoteSpd,
          remoteSteer,
          remotePitch,
          remoteRoll,
          remoteSusp,
          remoteSlip,
        } = ct;

        entry.rig.root.setEnabled(true);
        const visDist = Math.hypot(
          targetX - entry.rig.root.position.x,
          targetZ - entry.rig.root.position.z,
        );
        // Predicted local car and net-interpolated remote cars are already smooth: apply directly
        // (no extra low-pass filter, which would add lag and irregular follow-through).
        const alpha = this.carChaosSim || usePred || rp || visDist > 16 ? 1 : 1 - Math.exp(-14 * dt);
        entry.rig.root.position.x += (targetX - entry.rig.root.position.x) * alpha;
        entry.rig.root.position.y += (targetY - entry.rig.root.position.y) * alpha;
        entry.rig.root.position.z += (targetZ - entry.rig.root.position.z) * alpha;

        let dyaw = targetYaw - entry.rig.root.rotation.y;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        entry.rig.root.rotation.y += dyaw * alpha;

        const isGrounded = usePred ? this.localCarPred!.grounded : rp ? rp.grounded : p.grounded;
        const wasAirborne = !entry.shadow.isVisible;
        if (wasAirborne && isGrounded) {
          entry.rig.suspDip = -0.065;
        }

        entry.shadow.position.set(
          entry.rig.root.position.x,
          entry.rig.root.position.y + 0.06,
          entry.rig.root.position.z,
        );
        entry.shadow.rotation.y = entry.rig.root.rotation.y;
        entry.shadow.isVisible = isGrounded;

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
          const rPos = entry.rig.root.position;
          const dx = cp.x - rPos.x;
          const dy = cp.y - rPos.y;
          const dz = cp.z - rPos.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          const isLocal = p.playerId === this.localPlayerId;
          const lod = isLocal || d2 < 28 * 28 ? 0 : d2 < 65 * 65 ? 1 : 2;
          entry.rig.setLodLevel(lod);
        }

        entry.rig.updateState({
          speed: spd,
          steer: predPose ? predPose.steerAngle : remoteSteer,
          drifting: isDrifting,
          turboTimer: usePred ? this.localCarPred!.turboTimer : (p.carTurboTimer ?? 0),
          shieldTimer: p.carShieldTimer ?? 0,
          hitTimer: isLocalCar ? Math.max(p.carHitTimer ?? 0, this.localHitTimer) : (p.carHitTimer ?? 0),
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

      if (isIntro && localPlayer) {
        this.updateIntroCameraAndAudio(sortedIntroPlayers, localPlayer, introCount, dt);
        return;
      }

      if (localPlayer) {
        const aspect =
          Math.max(1, this.canvas.clientWidth || window.innerWidth) /
          Math.max(1, this.canvas.clientHeight || window.innerHeight);

        const localFinishedLive = snap.status === 'playing' && Boolean(localPlayer.finished);
        const ARRIVAL_CINE_SEC = 2.85;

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
          this.keyLight.position.set(lpPos.x + 22, lpPos.y + 38, lpPos.z + 22);

          const modelId = this.getCachedModelId(localPlayer);
          const coastSpd = localPlayer.carSpeed ?? 0;
          if (u < 0.72 && Math.abs(coastSpd) > 2.5) {
            soundEngine.updateCarEngine(coastSpd, 0, false, coastSpd > 6, false, false, 1, modelId);
          } else {
            soundEngine.stopCarEngine();
          }
          return;
        }

        let cameraTarget = localPlayer;
        if (this.finishCamPhase === 'spectate') {
          const unfinished = snap.players.filter(
            (pl) => !pl.finished && pl.playerId !== this.localPlayerId,
          );
          if (unfinished.length > 0) {
            cameraTarget = unfinished[this.spectateIndex % unfinished.length];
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

        const zoomFovAdd = Math.max(-0.04, (this.carCamScale - 1.0) * 0.18);
        const zoomDistMult = this.carCamScale;
        const zoomHeightAdd = (this.carCamScale - 1.0) * 4.5;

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
        const shake = (cameraTarget.carHitTimer ?? 0) > 0 ? Math.sin(elapsed * 55) * 0.28 : 0;

        const desiredX = lpPos.x - camFwdX * camDist + shake;
        const desiredY = lpPos.y + camHeight + shake * 0.5;
        const desiredZ = lpPos.z - camFwdZ * camDist;

        this.cameraPosSmooth.x = damp(this.cameraPosSmooth.x, desiredX, 12, dt);
        this.cameraPosSmooth.y = damp(this.cameraPosSmooth.y, desiredY, 10, dt);
        this.cameraPosSmooth.z = damp(this.cameraPosSmooth.z, desiredZ, 12, dt);

        const orbitFocusBlend = Math.min(
          1,
          Math.abs(Math.sin(this.carCamUserYawSmooth * 0.5)) * 1.45,
        );
        const lookAhead = 3.8 * (1 - orbitFocusBlend);
        const lookX = lpPos.x + carFwdX * lookAhead;
        const lookY = lpPos.y + 1.2 - orbitFocusBlend * 0.2;
        const lookZ = lpPos.z + carFwdZ * lookAhead;

        this.cameraLookSmooth.x = damp(this.cameraLookSmooth.x, lookX, 14, dt);
        this.cameraLookSmooth.y = damp(this.cameraLookSmooth.y, lookY, 14, dt);
        this.cameraLookSmooth.z = damp(this.cameraLookSmooth.z, lookZ, 14, dt);

        this.camera.position.copyFrom(this.cameraPosSmooth);
        this.camera.upVector.set(0, 1, 0);
        this.camera.setTarget(this.cameraLookSmooth);
        const snapLx = Math.round(lpPos.x * 0.5) * 2;
        const snapLy = Math.round(lpPos.y * 0.5) * 2;
        const snapLz = Math.round(lpPos.z * 0.5) * 2;
        this.keyLight.position.set(snapLx + 22, snapLy + 38, snapLz + 22);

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
        focusPlayer = aliveCandidates[this.spectateIndex % aliveCandidates.length];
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
    this.keyLight.position.set(focusPosForLight.x + 22, focusPosForLight.y + 38, focusPosForLight.z + 22);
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
    this.shadowGen?.dispose();
    this.scene.dispose();
    this.engine.dispose();
    if (this.canvas.parentElement === this.container) {
      this.container.removeChild(this.canvas);
    }
  }
}
