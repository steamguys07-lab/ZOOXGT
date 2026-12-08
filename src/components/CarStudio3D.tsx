import React, { useEffect, useRef } from 'react';
import {
  ArcRotateCamera,
  Camera,
  Engine,
  ImageProcessingConfiguration,
  Mesh,
  Scene,
  StandardMaterial,
  Vector2,
  Vector3,
} from '@babylonjs/core';
import {
  BabylonAnimalRig,
  buildBabylonAnimalRig,
  preloadAnimalGlb,
} from '../game/babylonAnimalCharacter.ts';
import { BabylonCarRig, buildBabylonCarRig } from '../game/babylonCarRig.ts';
import {
  buildGarageStudioEnvironment,
  GarageStudioHandle,
} from '../game/babylonGarageStudio.ts';
import {
  createCarContactShadowMaterial,
  createCarContactShadowMesh,
  updateCarContactShadowSize,
} from '../game/carShadow.ts';
import {
  detectRecommendedQuality,
  detectSoftwareGlCached,
  getMaxDprForQuality,
} from '../game/qualityDetect.ts';
import { setStudioThumbnailsPaused } from '../game/studioThumbnails.ts';
import { setTrackPreviewPaused } from '../game/trackPreviewCapture.ts';
import {
  CarConfig,
  CarModelId,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  GraphicsQuality,
  normalizeCarConfig,
} from '../shared/types.ts';

export type GarageFocusMode = 'auto' | 'driver' | 'color' | 'wheels' | 'trail';

interface CarStudio3DProps {
  carConfig: CarConfig;
  skin?: CharacterSkin;
  previewMotion?: boolean;
  focusMode?: GarageFocusMode;
  quality?: GraphicsQuality;
}

const DRIVER_FOCUS_OFFSETS: Record<CarModelId, { y: number; z: number; radius: number }> = {
  race: { y: 0.56, z: -0.10, radius: 2.35 },
  kart: { y: 0.52, z: -0.06, radius: 2.25 },
  race_future: { y: 0.58, z: -0.02, radius: 2.55 },
  vortex_gt: { y: 0.58, z: -0.02, radius: 2.55 },
  hover_delorean: { y: 0.74, z: -0.02, radius: 2.60 },
  hyperion_x: { y: 0.60, z: 0.0, radius: 2.55 },
  sedan_sports: { y: 0.60, z: 0.0, radius: 2.55 },
  hatchback_sports: { y: 0.66, z: 0.0, radius: 2.55 },
  police: { y: 0.64, z: -0.02, radius: 2.55 },
  suv: { y: 0.82, z: -0.04, radius: 2.70 },
  truck: { y: 0.86, z: 0.04, radius: 2.75 },
};

const shortestAngleDiff = (from: number, to: number): number => {
  const diff = (to - from) % (Math.PI * 2);
  return Math.atan2(Math.sin(diff), Math.cos(diff));
};

const CarStudio3DInner: React.FC<CarStudio3DProps> = ({
  carConfig,
  skin = { characterId: 'fox', bodyColor: '#F97316' },
  previewMotion = false,
  focusMode = 'auto',
  quality,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const studioRef = useRef<GarageStudioHandle | null>(null);
  const rigRef = useRef<BabylonCarRig | null>(null);
  const carPoolRef = useRef<Map<CarModelId, BabylonCarRig>>(new Map());
  const driverPoolRef = useRef<Map<string, BabylonAnimalRig>>(new Map());
  const driverTokenRef = useRef(0);
  const shadowPlaneRef = useRef<Mesh | null>(null);
  const shadowMatsRef = useRef<{ wheel: StandardMaterial; hover: StandardMaterial } | null>(null);

  const normalized = normalizeCarConfig(carConfig || DEFAULT_CAR_CONFIG);
  const previewMotionRef = useRef(previewMotion);
  const focusModeRef = useRef<GarageFocusMode>(focusMode);
  const modelIdRef = useRef<CarModelId>(normalized.modelId);
  const manualOrbitRef = useRef(false);
  const lastFocusModeRef = useRef<GarageFocusMode>(focusMode);

  previewMotionRef.current = previewMotion;
  focusModeRef.current = focusMode;
  modelIdRef.current = normalized.modelId;

  // Reset manual drag override ONLY when switching focus category (never on item swaps)
  if (lastFocusModeRef.current !== focusMode) {
    lastFocusModeRef.current = focusMode;
    manualOrbitRef.current = false;
  }

  const effQuality = quality ?? detectRecommendedQuality();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoft = detectSoftwareGlCached();
    preloadAnimalGlb(skin.characterId);
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    const engine = new Engine(canvas, !isSoft && effQuality !== 'low', {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (isSoft) {
      engine.setHardwareScalingLevel(1.25);
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, getMaxDprForQuality(effQuality));
      engine.setHardwareScalingLevel(1 / dpr);
    }

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    sceneRef.current = scene;

    // Showroom grading: filmic tone mapping + balanced contrast for paint finishes & drivers
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    ip.exposure = 0.94;
    ip.contrast = 1.15;

    const camera = new ArcRotateCamera(
      'car_studio_cam',
      Math.PI * 0.28,
      1.15,
      5.8,
      new Vector3(0, 0.36, 0),
      scene,
    );
    camera.attachControl(canvas, false);
    camera.lowerRadiusLimit = 1.9;
    camera.upperRadiusLimit = 9.5;
    camera.lowerBetaLimit = 0.35;
    camera.upperBetaLimit = 1.56;
    camera.wheelPrecision = 60;
    camera.panningSensibility = 0;
    camera.inertia = 0.85;

    const baseLayoutRef = {
      isMobile: false,
      baseRadius: 5.55,
      baseTargetY: 0.36,
    };

    const syncCameraFraming = () => {
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const aspect = w / h;
      if (w < 640) {
        camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
        camera.fov = 0.72;
        baseLayoutRef.isMobile = true;
        baseLayoutRef.baseRadius = aspect < 0.65 ? 6.15 : 5.7;
        baseLayoutRef.baseTargetY = 0.34;
        camera.targetScreenOffset = new Vector2(0, 0.52);
      } else {
        camera.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
        camera.fov = 0.6;
        baseLayoutRef.isMobile = false;
        baseLayoutRef.baseRadius = aspect > 1.45 ? 5.25 : 5.55;
        baseLayoutRef.baseTargetY = 0.36;
        const shiftX = aspect > 1.55 ? -0.72 : -0.54;
        const shiftY = h <= 580 ? 0.18 : 0.14;
        camera.targetScreenOffset = new Vector2(shiftX, shiftY);
      }
    };
    syncCameraFraming();
    camera.radius = baseLayoutRef.baseRadius;
    camera.setTarget(new Vector3(0, baseLayoutRef.baseTargetY, 0));

    const studio = buildGarageStudioEnvironment(scene, {
      floorRadius: 28,
      pads: [{ x: 0, y: 0, z: 0, diameter: 4.3, rimColor: '#38BDF8' }],
      enableShadows: false,
      quality: effQuality,
    });
    studioRef.current = studio;

    // Model-accurate contact shadow resting flush on studio pad top (pad top = -0.01)
    const wheelShMat = createCarContactShadowMaterial(scene, 'car_contact_shadow_wheel_m', {
      variant: 'wheel',
      freeze: true,
    });
    const hoverShMat = createCarContactShadowMaterial(scene, 'car_contact_shadow_hover_m', {
      variant: 'hover',
      freeze: true,
    });
    shadowMatsRef.current = { wheel: wheelShMat, hover: hoverShMat };
    const initModelId = modelIdRef.current;
    const shadowPlane = createCarContactShadowMesh(
      scene,
      'car_contact_shadow',
      initModelId,
      initModelId === 'hover_delorean' ? hoverShMat : wheelShMat,
      0.82,
    );
    shadowPlane.position.y = -0.006;
    shadowPlane.rotation.y = rigRef.current?.root.rotation.y ?? 0.35;
    shadowPlaneRef.current = shadowPlane;

    let disposed = false;
    let last = performance.now();
    let elapsed = 0;
    let softTimer = 0;

    const currentTarget = new Vector3(0, baseLayoutRef.baseTargetY, 0);

    const step = () => {
      if (disposed || document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - last) / 1000));
      last = now;
      elapsed += dt;

      const mode = focusModeRef.current;
      const mid = modelIdRef.current;
      const mobileScale = baseLayoutRef.isMobile ? 1.12 : 1.0;

      // Determine desired framing targets per active Garage section
      let wantCarSpin = mode === 'auto' || mode === 'color';
      let desiredAlpha = Math.PI * 0.28;
      let desiredBeta = 1.15;
      let desiredRadius = baseLayoutRef.baseRadius;
      let desiredTx = 0;
      let desiredTy = baseLayoutRef.baseTargetY;
      let desiredTz = 0;

      if (mode === 'driver') {
        wantCarSpin = false;
        const drv = DRIVER_FOCUS_OFFSETS[mid] || DRIVER_FOCUS_OFFSETS.race;
        desiredAlpha = Math.PI * 0.24;
        desiredBeta = 1.13;
        desiredRadius = drv.radius * (baseLayoutRef.isMobile ? 1.14 : 1.0);
        desiredTy = drv.y;
        desiredTz = drv.z;
      } else if (mode === 'wheels') {
        wantCarSpin = false;
        desiredAlpha = 0.14;
        desiredBeta = 1.26;
        desiredRadius = 4.25 * mobileScale;
        desiredTy = baseLayoutRef.baseTargetY - 0.04;
      } else if (mode === 'trail') {
        wantCarSpin = false;
        // Side-rear angle beside a rear wheel looking straight down the exhaust trail
        desiredAlpha = -Math.PI * 0.66;
        desiredBeta = 1.22;
        desiredRadius = 4.45 * mobileScale;
        desiredTx = 0;
        desiredTy = 0.34;
        desiredTz = -0.45;
      }

      const camBlend = Math.min(1, dt * 5.2);
      if (!manualOrbitRef.current) {
        if (mode !== 'auto' && mode !== 'color') {
          camera.alpha += shortestAngleDiff(camera.alpha, desiredAlpha) * camBlend;
        }
        camera.beta += (desiredBeta - camera.beta) * camBlend;
        camera.radius += (desiredRadius - camera.radius) * camBlend;
      }

      currentTarget.x += (desiredTx - currentTarget.x) * camBlend;
      currentTarget.y += (desiredTy - currentTarget.y) * camBlend;
      currentTarget.z += (desiredTz - currentTarget.z) * camBlend;
      camera.setTarget(currentTarget);

      if (rigRef.current) {
        const motion = previewMotionRef.current || mode === 'trail';
        if (wantCarSpin) {
          rigRef.current.root.rotation.y += dt * 0.34;
        } else {
          const rotDiff = shortestAngleDiff(rigRef.current.root.rotation.y, 0);
          rigRef.current.root.rotation.y += rotDiff * Math.min(1, dt * 5.5);
        }
        if (shadowPlaneRef.current) {
          shadowPlaneRef.current.rotation.y = rigRef.current.root.rotation.y;
        }
        rigRef.current.updateState({
          speed: motion ? 24 : 0,
          steer: motion ? Math.sin(elapsed * 2.2) * 0.22 : 0.12,
          drifting: false,
          turboTimer: motion ? 0.65 : 0,
          shieldTimer: 0,
          hitTimer: 0,
          repairTimer: 0,
          destroyedTimer: 0,
          invulnTimer: 0,
          time: elapsed,
          dt,
        });
      }
      scene.render();
    };

    if (isSoft) {
      const tickSoft = () => {
        if (disposed) return;
        step();
        softTimer = window.setTimeout(tickSoft, 55);
      };
      softTimer = window.setTimeout(tickSoft, 16);
    } else {
      engine.runRenderLoop(step);
    }

    const onResize = () => {
      engine.resize();
      syncCameraFraming();
    };
    window.addEventListener('resize', onResize);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            engine.resize();
            syncCameraFraming();
          })
        : null;
    ro?.observe(container);

    const unpauseThumbTimer = window.setTimeout(() => {
      if (!disposed) {
        setStudioThumbnailsPaused(false);
      }
    }, 350);
    setStudioThumbnailsPaused(true);
    setTrackPreviewPaused(true);

    return () => {
      disposed = true;
      window.clearTimeout(unpauseThumbTimer);
      setStudioThumbnailsPaused(false);
      setTrackPreviewPaused(false);
      clearTimeout(softTimer);
      engine.stopRenderLoop();
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const pooledCar of carPoolRef.current.values()) {
        if (!pooledCar.disposed) pooledCar.dispose();
      }
      carPoolRef.current.clear();
      for (const pooledDrv of driverPoolRef.current.values()) {
        if (!pooledDrv.disposed) pooledDrv.dispose();
      }
      driverPoolRef.current.clear();
      if (rigRef.current && !rigRef.current.disposed) {
        rigRef.current.dispose();
      }
      rigRef.current = null;
      shadowPlaneRef.current?.dispose();
      shadowPlaneRef.current = null;
      shadowMatsRef.current?.wheel.dispose();
      shadowMatsRef.current?.hover.dispose();
      shadowMatsRef.current = null;
      studioRef.current?.dispose();
      studioRef.current = null;
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [effQuality]);

  const configKey = `${normalized.modelId}_${normalized.bodyColor}_${normalized.paintFinish}_${normalized.wheelId}_${normalized.rimColor}_${normalized.spoilerId}_${normalized.decalId}_${normalized.trailId}_${skin.characterId}_${skin.bodyColor || ''}_${effQuality}`;

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || scene.isDisposed) return;
    let alive = true;
    preloadAnimalGlb(skin.characterId);

    let carRig = carPoolRef.current.get(normalized.modelId);
    if (!carRig || carRig.disposed) {
      carRig = buildBabylonCarRig(
        scene,
        normalized,
        skin,
        null,
        `studio_car_${normalized.modelId}`,
        { lowDetail: effQuality === 'low', skipDriverBuild: true },
      );
      carRig.root.position.y = -0.008;
      carRig.root.scaling.setAll(0.82);
      carPoolRef.current.set(normalized.modelId, carRig);
    } else {
      carRig.updateConfigInPlace(normalized);
    }

    if (rigRef.current !== carRig) {
      const prevRot = rigRef.current?.root.rotation.y ?? 0.35;
      const prevWheelPhase = rigRef.current?.wheelPhase ?? 0;
      if (rigRef.current && !rigRef.current.disposed) {
        rigRef.current.attachDriverRig(null);
        rigRef.current.root.setEnabled(false);
      }
      carRig.root.setEnabled(true);
      carRig.root.rotation.y = prevRot;
      carRig.wheelPhase = prevWheelPhase;
      rigRef.current = carRig;
    }

    if (shadowPlaneRef.current && shadowMatsRef.current) {
      shadowPlaneRef.current.material =
        normalized.modelId === 'hover_delorean'
          ? shadowMatsRef.current.hover
          : shadowMatsRef.current.wheel;
      updateCarContactShadowSize(shadowPlaneRef.current, normalized.modelId, 0.82, 1);
      shadowPlaneRef.current.rotation.y = carRig.root.rotation.y;
    }

    const driverKey = `${skin.characterId}_${skin.bodyColor || ''}`;
    const token = ++driverTokenRef.current;
    for (const [k, d] of driverPoolRef.current) {
      if (k !== driverKey && !d.disposed) {
        d.root.setEnabled(false);
      }
    }

    let drv = driverPoolRef.current.get(driverKey);
    if (!drv || drv.disposed) {
      drv = buildBabylonAnimalRig(
        scene,
        skin,
        skin.bodyColor || '#F97316',
        null,
        `studio_drv_${driverKey}`,
        false,
        false,
      );
      driverPoolRef.current.set(driverKey, drv);
    }
    drv.root.setEnabled(true);
    carRig.attachDriverRig(drv, skin);
    scene.render();

    if (!drv.modelLoaded) {
      const targetRig = carRig;
      const targetDrv = drv;
      void targetDrv.readyPromise.then(async () => {
        if (
          !alive ||
          token !== driverTokenRef.current ||
          scene.isDisposed ||
          targetRig.disposed ||
          targetDrv.disposed ||
          rigRef.current !== targetRig
        ) {
          return;
        }
        await scene.whenReadyAsync(true).catch(() => undefined);
        if (!alive || scene.isDisposed || targetRig.disposed || targetDrv.disposed) return;
        targetDrv.root.setEnabled(true);
        targetRig.attachDriverRig(targetDrv, skin);
        scene.render();
      });
    }

    return () => {
      alive = false;
    };
  }, [configKey]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
        aria-label="Anteprima 3D automobile e pilota"
        onPointerDown={() => {
          manualOrbitRef.current = true;
        }}
      />
    </div>
  );
};

export const CarStudio3D = React.memo(CarStudio3DInner);
