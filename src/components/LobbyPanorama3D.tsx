import React, { useEffect, useRef } from 'react';
import {
  AbstractMesh,
  ArcRotateCamera,
  Camera,
  Engine,
  Material,
  Mesh,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import {
  areAnimalRigTexturesReady,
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
  detectSoftwareGlCached,
  getEffectiveQuality,
  getMaxDprForQuality,
  isMobileDevice,
} from '../game/qualityDetect.ts';
import {
  CarConfig,
  CarModelId,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  GraphicsQuality,
  normalizeCarConfig,
} from '../shared/types.ts';

interface LobbyPanorama3DProps {
  skin: CharacterSkin;
  carConfig?: CarConfig;
  quality?: GraphicsQuality;
  onReady?: () => void;
}

function resolveHomeHardwareScaling(quality: GraphicsQuality, isSoft: boolean): number {
  if (isSoft) return 1.25;
  const mobile = isMobileDevice();
  const maxDpr = mobile
    ? quality === 'low'
      ? 1.0
      : quality === 'high'
        ? 1.2
        : 1.08
    : getMaxDprForQuality(quality);
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  return 1 / Math.max(0.75, dpr);
}

const LobbyPanorama3DInner: React.FC<LobbyPanorama3DProps> = ({
  skin,
  carConfig,
  quality,
  onReady,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const sceneRef = useRef<Scene | null>(null);
  const studioRef = useRef<GarageStudioHandle | null>(null);
  const carRigRef = useRef<BabylonCarRig | null>(null);
  const carPoolRef = useRef<Map<CarModelId, BabylonCarRig>>(new Map());
  const driverPoolRef = useRef<Map<string, BabylonAnimalRig>>(new Map());
  const driverTokenRef = useRef(0);
  const shadowPlaneRef = useRef<Mesh | null>(null);
  const shadowMatsRef = useRef<{ wheel: StandardMaterial; hover: StandardMaterial } | null>(null);
  const lastBuiltCarKeyRef = useRef<string>('');
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const effQuality = getEffectiveQuality(quality);
  const normalizedCar = normalizeCarConfig(carConfig || DEFAULT_CAR_CONFIG);
  const carKey = `${normalizedCar.modelId}_${normalizedCar.bodyColor}_${normalizedCar.paintFinish}_${normalizedCar.wheelId}_${normalizedCar.rimColor}_${normalizedCar.spoilerId}_${normalizedCar.decalId}_${normalizedCar.trailId}_${skin.characterId}_${skin.bodyColor || ''}_${effQuality}`;

  const latestPropsRef = useRef({
    skin,
    normalizedCar,
    effQuality,
    carKey,
  });
  latestPropsRef.current = {
    skin,
    normalizedCar,
    effQuality,
    carKey,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const init = latestPropsRef.current;
    const isSoft = detectSoftwareGlCached();
    const mobile = isMobileDevice();
    void preloadAnimalGlb(init.skin.characterId);
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    canvas.style.outline = 'none';
    canvas.style.border = 'none';
    canvas.tabIndex = -1;
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    let engine: Engine;
    try {
      engine = new Engine(canvas, !isSoft && !mobile, {
        preserveDrawingBuffer: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch {
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
      onReadyRef.current?.();
      return;
    }
    engineRef.current = engine;
    engine.setHardwareScalingLevel(resolveHomeHardwareScaling(effQuality, isSoft));

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.skipPointerMovePicking = true;
    scene.constantlyUpdateMeshUnderPointer = false;
    sceneRef.current = scene;

    const camera = new ArcRotateCamera(
      'home_car_cam',
      Math.PI * 0.31,
      1.2,
      6.45,
      new Vector3(0, 0.42, 0),
      scene,
    );
    camera.attachControl(canvas, false);
    canvas.tabIndex = -1;
    canvas.style.outline = 'none';
    camera.panningSensibility = 0;
    camera.inertia = 0.85;
    camera.lowerBetaLimit = 0.78;
    camera.upperBetaLimit = 1.44;
    camera.wheelPrecision = 40;

    const syncCameraFraming = () => {
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const aspect = w / h;
      if (aspect < 1.0) {
        camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
        camera.fov = 0.68;
        camera.lowerRadiusLimit = 5.4;
        camera.upperRadiusLimit = 8.4;
        camera.radius = 6.7;
        camera.setTarget(new Vector3(0, 0.36, 0));
      } else {
        camera.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
        camera.fov = aspect < 1.35 ? 0.64 : 0.62;
        camera.lowerRadiusLimit = 5.0;
        camera.upperRadiusLimit = 7.8;
        camera.radius = h < 580 ? 6.65 : 6.15;
        camera.setTarget(new Vector3(0, 0.42, 0));
      }
    };
    syncCameraFraming();

    const initialCar = init.normalizedCar;
    const initialSkin = init.skin;
    const initialQuality = init.effQuality;
    let initDriver!: BabylonAnimalRig;

    scene.blockMaterialDirtyMechanism = true;
    try {
      const studio = buildGarageStudioEnvironment(scene, {
        floorRadius: 32,
        pads: [{ x: 0, y: 0, z: 0, diameter: 4.5, rimColor: '#38BDF8' }],
        enableShadows: false,
        quality: initialQuality,
      });
      studioRef.current = studio;

      // Model-accurate contact shadow resting flush on studio pad top (pad top = -0.01)
      const wheelShMat = createCarContactShadowMaterial(scene, 'home_contact_shadow_wheel_m', {
        variant: 'wheel',
        freeze: true,
      });
      const hoverShMat = createCarContactShadowMaterial(scene, 'home_contact_shadow_hover_m', {
        variant: 'hover',
        freeze: true,
      });
      shadowMatsRef.current = { wheel: wheelShMat, hover: hoverShMat };

      const shadowPlane = createCarContactShadowMesh(
        scene,
        'home_contact_shadow',
        initialCar.modelId,
        initialCar.modelId === 'hover_delorean' ? hoverShMat : wheelShMat,
        0.92,
      );
      shadowPlane.position.set(0, -0.006, 0.02);
      shadowPlane.rotation.y = 0.28;
      shadowPlaneRef.current = shadowPlane;

      const initialRig = buildBabylonCarRig(
        scene,
        initialCar,
        initialSkin,
        null,
        `home_showcase_${initialCar.modelId}`,
        {
          lowDetail: initialQuality === 'low' || mobile,
          disableOutlines: initialQuality !== 'high' || mobile,
          skipDriverBuild: true,
        },
      );
      initialRig.root.position.set(0, -0.008, 0.02);
      initialRig.root.scaling.setAll(0.92);
      initialRig.root.rotation.y = 0.28;
      carPoolRef.current.set(initialCar.modelId, initialRig);

      const initDriverKey = `${initialSkin.characterId}_${initialSkin.bodyColor || ''}`;
      initDriver = buildBabylonAnimalRig(
        scene,
        initialSkin,
        initialSkin.bodyColor || '#F97316',
        null,
        `home_drv_${initDriverKey}`,
        false,
        false,
      );
      driverPoolRef.current.set(initDriverKey, initDriver);
      initialRig.attachDriverRig(initDriver, initialSkin);
      carRigRef.current = initialRig;
      lastBuiltCarKeyRef.current = init.carKey;
      initialRig.updateState({
        speed: 0,
        steer: 0,
        drifting: false,
        turboTimer: 0,
        shieldTimer: 0,
        hitTimer: 0,
        repairTimer: 0,
        destroyedTimer: 0,
        invulnTimer: 0,
        time: 0,
        dt: 0.016,
      });
    } finally {
      scene.blockMaterialDirtyMechanism = false;
    }

    engine.resize();

    let disposed = false;
    let notifiedReady = false;
    let last = performance.now();
    let elapsed = 0;
    let softTimer = 0;

    const step = () => {
      if (disposed || document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - last) / 1000));
      last = now;
      elapsed += dt;

      if (carRigRef.current && !carRigRef.current.disposed) {
        carRigRef.current.updateState({
          speed: 0,
          steer: Math.sin(elapsed * 0.7) * 0.14,
          drifting: false,
          turboTimer: 0,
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

    const startRenderLoop = () => {
      if (disposed || scene.isDisposed) return;
      last = performance.now();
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
    };

    const notifyReady = () => {
      if (notifiedReady || disposed) return;
      notifiedReady = true;
      startRenderLoop();
      onReadyRef.current?.();
    };

    const waitNextFrame = () =>
      new Promise<void>((res) => {
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => res());
        } else {
          window.setTimeout(res, 16);
        }
      });

    void (async () => {
      try {
        await Promise.race([
          initDriver.readyPromise.catch(() => undefined),
          new Promise<void>((res) => window.setTimeout(res, 3500)),
        ]);
        if (disposed || scene.isDisposed) return;

        // Ensure driver colormap/textures finish decoding before compiling & lifting boot curtain
        for (let attempt = 0; attempt < 10; attempt++) {
          if (disposed || scene.isDisposed) return;
          if (!carRigRef.current?.driverRig || areAnimalRigTexturesReady(carRigRef.current.driverRig)) {
            break;
          }
          await new Promise<void>((res) => window.setTimeout(res, 45));
        }
        if (disposed || scene.isDisposed) return;

        // Precompile every unique active/inactive Home material+mesh shader while BootLoading3D is up
        const compiledKeys = new Set<string>();
        const compilePairs: { mat: Material; mesh: AbstractMesh; useInstances: boolean }[] = [];
        for (const mesh of scene.meshes) {
          const mat = mesh.material;
          if (!mat || mesh.getTotalVertices() === 0) continue;
          if (typeof mat.forceCompilationAsync !== 'function') continue;
          const useInstances = Boolean(mesh.hasInstances || mesh.hasThinInstances);
          const key = `${mat.uniqueId}_${useInstances ? 1 : 0}`;
          if (compiledKeys.has(key)) continue;
          compiledKeys.add(key);
          compilePairs.push({ mat, mesh, useInstances });
        }

        const batchSize = mobile ? 10 : 18;
        for (let ci = 0; ci < compilePairs.length; ci += batchSize) {
          if (disposed || scene.isDisposed) return;
          const chunk = compilePairs.slice(ci, ci + batchSize);
          await Promise.allSettled(
            chunk.map((pair) =>
              pair.mat.forceCompilationAsync(pair.mesh, { useInstances: pair.useInstances }),
            ),
          );
          if (ci + batchSize < compilePairs.length) {
            await waitNextFrame();
          }
        }
        if (disposed || scene.isDisposed) return;

        await Promise.race([
          scene.whenReadyAsync(true).catch(() => undefined),
          new Promise<void>((res) => window.setTimeout(res, 900)),
        ]);
        if (disposed || scene.isDisposed) return;

        if (carRigRef.current && !carRigRef.current.disposed) {
          carRigRef.current.updateState({
            speed: 0,
            steer: 0,
            drifting: false,
            turboTimer: 0,
            shieldTimer: 0,
            hitTimer: 0,
            repairTimer: 0,
            destroyedTimer: 0,
            invulnTimer: 0,
            time: 0,
            dt: 0.016,
          });
        }
        scene.render();
        await waitNextFrame();
        if (disposed || scene.isDisposed) return;
        scene.render();
      } finally {
        notifyReady();
      }
    })();

    const onResize = () => {
      engine.resize();
      syncCameraFraming();
    };
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    return () => {
      disposed = true;
      clearTimeout(softTimer);
      engine.stopRenderLoop();
      ro.disconnect();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const pooledCar of carPoolRef.current.values()) {
        if (!pooledCar.disposed) pooledCar.dispose();
      }
      carPoolRef.current.clear();
      for (const pooledDrv of driverPoolRef.current.values()) {
        if (!pooledDrv.disposed) pooledDrv.dispose();
      }
      driverPoolRef.current.clear();
      if (carRigRef.current && !carRigRef.current.disposed) {
        carRigRef.current.dispose();
      }
      carRigRef.current = null;
      shadowPlaneRef.current?.dispose();
      shadowPlaneRef.current = null;
      shadowMatsRef.current?.wheel.dispose();
      shadowMatsRef.current?.hover.dispose();
      shadowMatsRef.current = null;
      lastBuiltCarKeyRef.current = '';
      studioRef.current?.dispose();
      studioRef.current = null;
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
      engineRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    const isSoft = detectSoftwareGlCached();
    if (!engine || isSoft) return;
    engine.setHardwareScalingLevel(resolveHomeHardwareScaling(effQuality, isSoft));
  }, [effQuality]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || scene.isDisposed) return;
    if (lastBuiltCarKeyRef.current === carKey) return;
    const mobile = isMobileDevice();
    void preloadAnimalGlb(skin.characterId);
    let cancelled = false;

    let carRig = carPoolRef.current.get(normalizedCar.modelId);
    if (!carRig || carRig.disposed) {
      carRig = buildBabylonCarRig(
        scene,
        normalizedCar,
        skin,
        null,
        `home_showcase_${normalizedCar.modelId}`,
        {
          lowDetail: effQuality === 'low' || mobile,
          disableOutlines: effQuality !== 'high' || mobile,
          skipDriverBuild: true,
        },
      );
      carRig.root.position.set(0, -0.008, 0.02);
      carRig.root.scaling.setAll(0.92);
      carRig.root.rotation.y = 0.28;
      carPoolRef.current.set(normalizedCar.modelId, carRig);
    } else {
      carRig.updateConfigInPlace(normalizedCar);
    }

    if (carRigRef.current !== carRig) {
      if (carRigRef.current && !carRigRef.current.disposed) {
        carRigRef.current.attachDriverRig(null);
        carRigRef.current.root.setEnabled(false);
      }
      carRig.root.setEnabled(true);
      carRigRef.current = carRig;
    }

    lastBuiltCarKeyRef.current = carKey;
    if (shadowPlaneRef.current && shadowMatsRef.current) {
      shadowPlaneRef.current.material =
        normalizedCar.modelId === 'hover_delorean'
          ? shadowMatsRef.current.hover
          : shadowMatsRef.current.wheel;
      updateCarContactShadowSize(shadowPlaneRef.current, normalizedCar.modelId, 0.92, 1);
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
        `home_drv_${driverKey}`,
        false,
        false,
      );
      driverPoolRef.current.set(driverKey, drv);
    }
    drv.root.setEnabled(true);
    carRig.attachDriverRig(drv, skin);

    carRig.updateState({
      speed: 0,
      steer: 0,
      drifting: false,
      turboTimer: 0,
      shieldTimer: 0,
      hitTimer: 0,
      repairTimer: 0,
      destroyedTimer: 0,
      invulnTimer: 0,
      time: 0,
      dt: 0.016,
    });
    scene.render();

    if (!drv.modelLoaded) {
      const targetRig = carRig;
      const targetDrv = drv;
      void targetDrv.readyPromise.then(() => {
        if (
          cancelled ||
          token !== driverTokenRef.current ||
          targetRig.disposed ||
          targetDrv.disposed ||
          scene.isDisposed ||
          carRigRef.current !== targetRig
        ) {
          return;
        }
        targetDrv.root.setEnabled(true);
        targetRig.attachDriverRig(targetDrv, skin);
        targetRig.updateState({
          speed: 0,
          steer: 0,
          drifting: false,
          turboTimer: 0,
          shieldTimer: 0,
          hitTimer: 0,
          repairTimer: 0,
          destroyedTimer: 0,
          invulnTimer: 0,
          time: 0,
          dt: 0.016,
        });
        scene.render();
      });
    }

    return () => {
      cancelled = true;
    };
  }, [carKey]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 w-full h-full pointer-events-auto cursor-grab active:cursor-grabbing touch-none"
      aria-label="Anteprima 3D auto e pilota"
    />
  );
};

export const LobbyPanorama3D = React.memo(LobbyPanorama3DInner);
