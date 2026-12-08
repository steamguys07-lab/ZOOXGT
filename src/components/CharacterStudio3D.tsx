import React, { useEffect, useRef } from 'react';
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import {
  BabylonAnimalRig,
  buildBabylonAnimalRig,
  updateBabylonAnimalPose,
} from '../game/babylonAnimalCharacter.ts';
import { CharacterSkin } from '../shared/types.ts';

interface CharacterStudio3DProps {
  skin: CharacterSkin;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export const CharacterStudio3D: React.FC<CharacterStudio3DProps> = ({ skin }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const rigRef = useRef<BabylonAnimalRig | null>(null);
  const rigPoolRef = useRef<Map<string, BabylonAnimalRig>>(new Map());
  const skinTokenRef = useRef(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoft = detectSoftwareGl();
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.background = 'transparent';
    canvas.style.touchAction = 'none';
    canvas.style.outline = 'none';
    canvas.style.border = 'none';
    canvas.tabIndex = -1;
    container.appendChild(canvas);

    const engine = new Engine(canvas, !isSoft, {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    if (!isSoft) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      engine.setHardwareScalingLevel(1 / dpr);
    }

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0, 0, 0, 0);
    sceneRef.current = scene;

    const camera = new ArcRotateCamera(
      'studio_cam',
      Math.PI * 0.44,
      1.32,
      5.1,
      new Vector3(0, 0.56, 0),
      scene,
    );
    camera.attachControl(canvas, false);
    canvas.style.outline = 'none';
    canvas.style.border = 'none';
    canvas.tabIndex = -1;
    camera.lowerRadiusLimit = 3.5;
    camera.upperRadiusLimit = 9.0;
    camera.lowerBetaLimit = 0.88;
    camera.upperBetaLimit = 1.55;
    camera.panningSensibility = 0;
    camera.inertia = 0.84;

    const syncCameraFraming = () => {
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const aspect = w / h;
      if (aspect >= 1.1) {
        camera.fov = 0.66;
        camera.radius = 4.9;
        camera.setTarget(new Vector3(0, 0.55, 0));
      } else if (aspect >= 0.72) {
        camera.fov = 0.72;
        camera.radius = 5.4;
        camera.setTarget(new Vector3(0, 0.54, 0));
      } else {
        // Tall portrait columns need extra pull-back so ears/arms stay unclipped horizontally
        camera.fov = 0.76;
        camera.radius = Math.min(8.4, Math.max(5.5, 4.1 / Math.max(0.42, aspect)));
        camera.setTarget(new Vector3(0, 0.56, 0));
      }
    };
    syncCameraFraming();

    const hemi = new HemisphericLight('studio_hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 1.38;
    hemi.diffuse = Color3.FromHexString('#F0F9FF');
    hemi.groundColor = Color3.FromHexString('#1E3A8A');

    const key = new DirectionalLight('studio_key', new Vector3(-0.32, -0.85, -0.42), scene);
    key.position = new Vector3(5, 11, 7);
    key.intensity = 1.75;
    key.diffuse = Color3.FromHexString('#FFFBEB');

    const rim = new DirectionalLight('studio_rim', new Vector3(0.45, -0.35, 0.75), scene);
    rim.intensity = 0.65;
    rim.diffuse = Color3.FromHexString('#7DD3FC');

    // Soft transparent contact shadow disc directly on screen backdrop
    const shadowTex = new DynamicTexture('studio_char_shadow_tex', { width: 128, height: 128 }, scene, false);
    const shCtx = shadowTex.getContext() as CanvasRenderingContext2D;
    const shGrad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 58);
    shGrad.addColorStop(0, 'rgba(4, 12, 42, 0.52)');
    shGrad.addColorStop(0.55, 'rgba(4, 12, 42, 0.22)');
    shGrad.addColorStop(1, 'rgba(4, 12, 42, 0)');
    shCtx.fillStyle = shGrad;
    shCtx.fillRect(0, 0, 128, 128);
    shadowTex.hasAlpha = true;
    shadowTex.update();

    const shadowMat = new StandardMaterial('studio_shadow_mat', scene);
    shadowMat.diffuseTexture = shadowTex;
    shadowMat.opacityTexture = shadowTex;
    shadowMat.disableLighting = true;
    shadowMat.useAlphaFromDiffuseTexture = true;

    const shadowDisc = MeshBuilder.CreateDisc(
      'studio_shadow_disc',
      { radius: 0.95, tessellation: 28 },
      scene,
    );
    shadowDisc.rotation.x = Math.PI / 2;
    shadowDisc.position.set(0, -0.02, 0);
    shadowDisc.material = shadowMat;
    shadowDisc.isPickable = false;

    let disposed = false;
    let last = performance.now();
    let elapsed = 0;
    let softTimer = 0;

    const step = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - last) / 1000));
      last = now;
      elapsed += dt;

      if (rigRef.current) {
        updateBabylonAnimalPose(rigRef.current, 'idle', elapsed, dt, 0);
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
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            onResize();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      disposed = true;
      clearTimeout(softTimer);
      engine.stopRenderLoop();
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();
      for (const pooledRig of rigPoolRef.current.values()) {
        if (!pooledRig.disposed) pooledRig.dispose();
      }
      rigPoolRef.current.clear();
      if (rigRef.current && !rigRef.current.disposed) {
        rigRef.current.dispose();
      }
      rigRef.current = null;
      shadowDisc.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || scene.isDisposed) return;
    const key = `${skin.characterId}_${skin.bodyColor || ''}`;
    const token = ++skinTokenRef.current;

    for (const [k, r] of rigPoolRef.current) {
      if (k !== key && !r.disposed) {
        r.root.setEnabled(false);
      }
    }

    let rig = rigPoolRef.current.get(key);
    if (!rig || rig.disposed) {
      rig = buildBabylonAnimalRig(
        scene,
        skin,
        skin.bodyColor || '#F97316',
        null,
        `studio_animal_${key}`,
        false,
      );
      rig.root.scaling.setAll(0.84);
      rigPoolRef.current.set(key, rig);
    }

    rig.root.setEnabled(true);
    rigRef.current = rig;
    scene.render();

    if (!rig.modelLoaded) {
      const targetRig = rig;
      void targetRig.readyPromise.then(() => {
        if (token !== skinTokenRef.current || scene.isDisposed || targetRig.disposed) return;
        targetRig.root.setEnabled(true);
        scene.render();
      });
    }
  }, [skin.characterId, skin.bodyColor]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full cursor-grab active:cursor-grabbing touch-none bg-transparent"
      aria-label="Anteprima 3D personaggio"
    />
  );
};
