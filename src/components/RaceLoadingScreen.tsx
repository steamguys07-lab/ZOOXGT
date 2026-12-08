import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  FreeCamera,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { X } from 'lucide-react';
import { BabylonCarRig, buildBabylonCarRig } from '../game/babylonCarRig.ts';
import {
  areAnimalRigTexturesReady,
  preloadAnimalGlb,
} from '../game/babylonAnimalCharacter.ts';
import {
  createCarContactShadowMaterial,
  createCarContactShadowMesh,
} from '../game/carShadow.ts';
import {
  detectSoftwareGlCached,
  getEffectiveQuality,
} from '../game/qualityDetect.ts';
import {
  CarConfig,
  CharacterSkin,
  DEFAULT_CAR_CONFIG,
  GraphicsQuality,
  normalizeCarConfig,
} from '../shared/types.ts';

interface RaceLoadingScreenProps {
  visible: boolean;
  carConfig?: CarConfig;
  skin: CharacterSkin;
  quality?: GraphicsQuality;
  externalProgress?: number;
  statusLabel?: string;
  onStageReady?: () => void;
  onCancel?: () => void;
}

export const RaceLoadingScreen: React.FC<RaceLoadingScreenProps> = ({
  visible,
  carConfig,
  skin,
  quality,
  externalProgress,
  statusLabel,
  onStageReady,
  onCancel,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(visible);
  const [stageVisible, setStageVisible] = useState(false);
  const [visualProgress, setVisualProgress] = useState(visible ? 8 : 100);
  const onStageReadyRef = useRef(onStageReady);
  onStageReadyRef.current = onStageReady;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const effQ = getEffectiveQuality(quality);
  const normalizedCfg = useMemo(
    () => normalizeCarConfig(carConfig || DEFAULT_CAR_CONFIG),
    [carConfig],
  );
  const sceneKey = `${normalizedCfg.modelId}_${normalizedCfg.bodyColor}_${normalizedCfg.paintFinish}_${normalizedCfg.wheelId}_${normalizedCfg.rimColor}_${normalizedCfg.spoilerId}_${normalizedCfg.decalId}_${normalizedCfg.trailId}_${skin.characterId}_${skin.bodyColor || ''}_${effQ}`;

  const latestPropsRef = useRef({
    normalizedCfg,
    skin,
    effQ,
  });
  latestPropsRef.current = {
    normalizedCfg,
    skin,
    effQ,
  };

  useEffect(() => {
    if (visible) {
      setMounted(true);
      setStageVisible(false);
      setVisualProgress(8);
      return;
    }
    setVisualProgress(100);
    const t = window.setTimeout(() => setMounted(false), 80);
    return () => window.clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const id = window.setInterval(() => {
      setVisualProgress((prev) => {
        const target =
          typeof externalProgress === 'number'
            ? Math.min(99, Math.max(prev, externalProgress))
            : prev;
        if (target > prev + 0.5) {
          return Math.min(99, Math.round((prev + (target - prev) * 0.55 + 2.4) * 10) / 10);
        }
        if (prev >= 95) return prev;
        const step = prev < 55 ? 8.5 : prev < 85 ? 4.2 : 1.5;
        return Math.min(95, Math.round((prev + step) * 10) / 10);
      });
    }, 45);
    return () => window.clearInterval(id);
  }, [visible, externalProgress]);

  useEffect(() => {
    if (!mounted) return;
    const container = stageRef.current;
    if (!container) return;

    const init = latestPropsRef.current;
    const isSoft = detectSoftwareGlCached();
    preloadAnimalGlb(init.skin.characterId);

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.outline = 'none';
    canvas.style.background = 'transparent';
    canvas.tabIndex = -1;
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    let engine: Engine | null = null;
    try {
      engine = new Engine(canvas, !isSoft, {
        preserveDrawingBuffer: false,
        stencil: false,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      canvas.remove();
      onStageReadyRef.current?.();
      return;
    }

    if (isSoft) {
      engine.setHardwareScalingLevel(1.25);
    } else {
      const dpr = Math.min(window.devicePixelRatio || 1, init.effQ === 'low' ? 1 : 1.25);
      engine.setHardwareScalingLevel(1 / Math.max(0.75, dpr));
    }

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.skipPointerMovePicking = true;
    scene.constantlyUpdateMeshUnderPointer = false;
    scene.clearColor = new Color4(0, 0, 0, 0);

    // Side-front 3/4 camera angle ahead of the running equipped car (+Z is front of car)
    const camera = new FreeCamera('loading_car_cam', new Vector3(3.45, 1.42, 4.15), scene);
    camera.minZ = 0.1;
    camera.maxZ = 180;
    const camTarget = new Vector3(0, 0.52, 0.2);

    const syncFraming = () => {
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const aspect = w / h;
      if (aspect < 1.0) {
        camera.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
        camera.fov = 0.72;
      } else {
        camera.fovMode = Camera.FOVMODE_VERTICAL_FIXED;
        camera.fov = aspect < 1.35 ? 0.64 : 0.6;
      }
      camera.setTarget(camTarget);
    };
    syncFraming();

    const hemi = new HemisphericLight('load_hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 1.65;
    hemi.diffuse = Color3.FromHexString('#F8FAFC');
    hemi.groundColor = Color3.FromHexString('#1E3A8A');

    const key = new DirectionalLight('load_key', new Vector3(-0.34, -0.82, -0.46), scene);
    key.position = new Vector3(7, 14, 9);
    key.intensity = 2.4;
    key.diffuse = Color3.FromHexString('#FFFFFF');

    const rim = new DirectionalLight('load_rim', new Vector3(0.45, -0.38, 0.65), scene);
    rim.intensity = 1.25;
    rim.diffuse = Color3.FromHexString('#38BDF8');

    // Deep-blue track strip with glowing side edges & moving yellow center dashes
    const roadMat = new StandardMaterial('load_road_m', scene);
    roadMat.diffuseColor = Color3.FromHexString('#0B1B4B');
    roadMat.emissiveColor = Color3.FromHexString('#08153B');
    roadMat.specularColor = new Color3(0.15, 0.25, 0.45);
    roadMat.freeze();
    const road = MeshBuilder.CreateBox('load_road', { width: 5.4, height: 0.14, depth: 76 }, scene);
    road.position.set(0, -0.07, 4);
    road.material = roadMat;
    road.isPickable = false;

    const curbMat = new StandardMaterial('load_curb_m', scene);
    curbMat.diffuseColor = Color3.FromHexString('#38BDF8');
    curbMat.emissiveColor = Color3.FromHexString('#0EA5E9');
    curbMat.freeze();

    const dashMat = new StandardMaterial('load_dash_m', scene);
    dashMat.diffuseColor = Color3.FromHexString('#FDE047');
    dashMat.emissiveColor = Color3.FromHexString('#FACC15');
    dashMat.freeze();

    for (const sx of [-2.68, 2.68]) {
      const rail = MeshBuilder.CreateBox('load_edge', { width: 0.16, height: 0.08, depth: 76 }, scene);
      rail.position.set(sx, 0.02, 4);
      rail.material = curbMat;
      rail.isPickable = false;
    }

    const dashes: Mesh[] = [];
    const dashCount = 13;
    const dashSpacing = 5.8;
    for (let i = 0; i < dashCount; i++) {
      const dash = MeshBuilder.CreateBox(`load_dash_${i}`, { width: 0.24, height: 0.03, depth: 2.3 }, scene);
      dash.position.set(0, 0.012, -26 + i * dashSpacing);
      dash.material = dashMat;
      dash.isPickable = false;
      dashes.push(dash);
    }

    // Model-accurate contact shadow directly on the track top (y = 0)
    const shMat = createCarContactShadowMaterial(scene, 'load_contact_shadow_m', {
      variant: init.normalizedCfg.modelId === 'hover_delorean' ? 'hover' : 'wheel',
      freeze: true,
    });
    const shadowPlane = createCarContactShadowMesh(
      scene,
      'load_contact_shadow',
      init.normalizedCfg.modelId,
      shMat,
      1,
    );
    shadowPlane.position.y = 0.004;

    const rig: BabylonCarRig = buildBabylonCarRig(
      scene,
      init.normalizedCfg,
      init.skin,
      null,
      'loading_equipped_car',
      {
        lowDetail: true,
        disableOutlines: true,
        simplifyPbr: true,
      },
    );
    rig.root.position.set(0, 0.002, 0);
    rig.root.rotation.y = 0;

    rig.updateState({
      speed: 36,
      steer: 0,
      drifting: false,
      turboTimer: 0.4,
      shieldTimer: 0,
      hitTimer: 0,
      repairTimer: 0,
      destroyedTimer: 0,
      invulnTimer: 0,
      time: 0,
      dt: 0.016,
      pitch: -0.012,
      roll: 0,
      suspOffset: 0,
      slipRatio: 0,
      hpRatio: 1,
      braking: false,
      throttle: 1,
    });

    engine.resize();

    let disposed = false;
    let notifiedStageReady = false;
    let readyToNotify = false;
    let framesSinceReady = 0;
    const notifyStageReady = () => {
      if (notifiedStageReady || disposed) return;
      notifiedStageReady = true;
      setStageVisible(true);
      onStageReadyRef.current?.();
    };

    const driverReady = rig.driverRig?.readyPromise ?? Promise.resolve();
    const prepareFastStageAsync = async () => {
      await Promise.race([
        driverReady.catch(() => undefined),
        new Promise<void>((res) => window.setTimeout(res, 450)),
      ]);
      if (disposed || scene.isDisposed) return;
      if (rig.driverRig && !areAnimalRigTexturesReady(rig.driverRig)) {
        await new Promise<void>((res) => window.setTimeout(res, 60));
      }
    };

    void prepareFastStageAsync().then(() => {
      if (disposed || scene.isDisposed) return;
      engine?.resize();
      syncFraming();
      rig.updateState({
        speed: 36,
        steer: 0,
        drifting: false,
        turboTimer: 0.45,
        shieldTimer: 0,
        hitTimer: 0,
        repairTimer: 0,
        destroyedTimer: 0,
        invulnTimer: 0,
        time: 0.016,
        dt: 0.016,
        pitch: -0.012,
        roll: 0,
        suspOffset: 0,
        slipRatio: 0,
        hpRatio: 1,
        braking: false,
        throttle: 1,
      });
      scene.render();
      readyToNotify = true;
    });

    let lastMs = performance.now();
    let lastRenderMs = 0;
    let elapsed = 0;

    const onResize = () => {
      if (disposed) return;
      engine?.resize();
      syncFraming();
    };
    window.addEventListener('resize', onResize);
    const resizeObs =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => onResize()) : null;
    resizeObs?.observe(container);

    let softTimer = 0;
    const step = () => {
      if (disposed || scene.isDisposed) return;
      if (notifiedStageReady && !visibleRef.current) return;
      const now = performance.now();
      if (!isSoft && notifiedStageReady && now - lastRenderMs < 28) return;
      lastRenderMs = now;
      const dt = Math.min(0.033, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;
      elapsed += dt;

      // Scroll road dashes backward briskly so the equipped car drives smoothly forward
      const roadSpeed = 56;
      for (const d of dashes) {
        d.position.z -= roadSpeed * dt;
        if (d.position.z < -30) {
          d.position.z += dashCount * dashSpacing;
        }
      }

      const susp = Math.sin(elapsed * 14) * 0.012;
      rig.root.position.y = 0.002 + susp;
      camera.position.set(
        3.45 + Math.sin(elapsed * 1.35) * 0.12,
        1.4 + Math.cos(elapsed * 1.8) * 0.035,
        4.15 + Math.cos(elapsed * 1.15) * 0.1,
      );
      camera.setTarget(camTarget);

      rig.updateState({
        speed: 36,
        steer: 0,
        drifting: false,
        turboTimer: 0.45,
        shieldTimer: 0,
        hitTimer: 0,
        repairTimer: 0,
        destroyedTimer: 0,
        invulnTimer: 0,
        time: elapsed,
        dt,
        pitch: -0.012,
        roll: 0,
        suspOffset: susp,
        slipRatio: 0,
        hpRatio: 1,
        braking: false,
        throttle: 1,
      });

      scene.render();

      if (readyToNotify && !notifiedStageReady) {
        framesSinceReady++;
        if (framesSinceReady >= 1) {
          notifyStageReady();
        }
      }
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

    return () => {
      disposed = true;
      window.clearTimeout(softTimer);
      try {
        engine?.stopRenderLoop();
      } catch {
        // ignore
      }
      resizeObs?.disconnect();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      try {
        rig.dispose();
      } catch {
        // ignore
      }
      try {
        shMat.dispose();
      } catch {
        // ignore
      }
      try {
        scene.dispose();
      } catch {
        // ignore
      }
      try {
        engine?.dispose();
      } catch {
        // ignore
      }
      canvas.remove();
    };
  }, [mounted, sceneKey]);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-[55] overflow-hidden bg-[radial-gradient(ellipse_86%_72%_at_50%_45%,#1E60E8_0%,#103399_50%,#06133A_100%)] flex flex-col justify-between transition-opacity duration-75 ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      {/* Kinetic speed streaks across blue background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-50">
        <div className="zoox-streak absolute top-[14%] left-[-30%] w-[52%] h-1 rounded-full bg-gradient-to-r from-transparent via-cyan-300 to-transparent" />
        <div className="zoox-streak zoox-streak-delay-1 absolute top-[32%] left-[-35%] w-[64%] h-1.5 rounded-full bg-gradient-to-r from-transparent via-amber-300 to-transparent" />
        <div className="zoox-streak zoox-streak-delay-2 absolute bottom-[30%] left-[-25%] w-[50%] h-1 rounded-full bg-gradient-to-r from-transparent via-sky-300 to-transparent" />
        <div className="zoox-streak zoox-streak-delay-3 absolute bottom-[16%] left-[-40%] w-[60%] h-1.5 rounded-full bg-gradient-to-r from-transparent via-yellow-300 to-transparent" />
      </div>

      {/* Live 3D Equipped Running Car Stage (Side-Front Angle, fades in once 100% loaded) */}
      <div
        ref={stageRef}
        className={`pointer-events-none absolute inset-0 w-full h-full transition-opacity duration-150 ${
          stageVisible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Top-Right Cancel & Exit Button Only */}
      <div className="relative z-10 pt-safe px-safe px-3 sm:px-5 pt-2 flex justify-end">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="game-btn game-btn-red px-3.5 py-2 rounded-xl font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide text-stroke-sm flex items-center gap-1.5"
          >
            <X className="w-4 h-4 stroke-[3]" />
            <span>Annulla ed Esci</span>
          </button>
        )}
      </div>

      {/* Bottom Progress Bar & Status Label Only (No Logo) */}
      <div className="relative z-10 pb-safe px-safe px-4 pb-6 sm:pb-8 flex flex-col items-center gap-2">
        <p className="font-display text-sm sm:text-base font-extrabold uppercase tracking-[0.22em] text-white text-stroke-sm">
          {statusLabel || 'Caricamento'}
        </p>
        <div className="w-64 sm:w-80 h-3.5 rounded-full bg-[#06133A] border-2 border-[#38BDF8]/80 p-0.5 shadow-[0_4px_0_#07153D] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-amber-300 to-yellow-400 transition-[width] duration-75 ease-out"
            style={{ width: `${visualProgress}%` }}
          />
        </div>
      </div>
    </div>
  );
};
