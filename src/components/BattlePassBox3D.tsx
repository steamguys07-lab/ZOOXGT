import React, { useEffect, useRef } from 'react';
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { ensureStudioEnvironment } from '../game/babylonCarRig.ts';
import { detectSoftwareGlCached, getMaxDprForQuality } from '../game/qualityDetect.ts';
import { CAR_RARITY_META, CarRarity } from '../shared/types.ts';

interface BattlePassBox3DProps {
  rarity: CarRarity;
  stage: 'closed' | 'shaking' | 'revealed';
  onOpenClick?: () => void;
}

interface SparkOrb {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const BattlePassBox3DInner: React.FC<BattlePassBox3DProps> = ({
  rarity,
  stage,
  onOpenClick,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoft = detectSoftwareGlCached();
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const engine = new Engine(canvas, !isSoft, {
      alpha: true,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      antialias: !isSoft,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, getMaxDprForQuality(isSoft ? 'low' : 'high'));
    engine.setHardwareScalingLevel(1 / Math.max(0.75, dpr));

    const scene = new Scene(engine);
    scene.clearColor = new Color4(0, 0, 0, 0);
    if (!isSoft) {
      ensureStudioEnvironment(scene);
    }

    const cam = new ArcRotateCamera('bp_box_cam', -Math.PI * 0.36, 1.06, 4.35, new Vector3(0, 0.32, 0), scene);
    cam.fov = 0.68;

    const hemi = new HemisphericLight('bp_box_hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 1.15;
    hemi.diffuse = Color3.FromHexString('#F8FAFC');
    hemi.groundColor = Color3.FromHexString('#1E3A8A');

    const key = new DirectionalLight('bp_box_key', new Vector3(-0.4, -0.8, -0.5), scene);
    key.intensity = 2.0;

    const rim = new DirectionalLight('bp_box_rim', new Vector3(0.6, -0.3, 0.7), scene);
    rim.intensity = 0.9;
    const rMeta = CAR_RARITY_META[rarity] || CAR_RARITY_META.rare;
    const accentColor = Color3.FromHexString(rMeta.border);
    rim.diffuse = accentColor;

    const root = new TransformNode('bp_chest_root', scene);
    const bodyGroup = new TransformNode('bp_chest_body', scene);
    bodyGroup.parent = root;

    const shellMat = new PBRMaterial('bp_shell_m', scene);
    shellMat.albedoColor = Color3.FromHexString(rMeta.bg).scale(1.15);
    shellMat.metallic = 0.55;
    shellMat.roughness = 0.28;
    shellMat.emissiveColor = accentColor.scale(0.18);

    const trimMat = new PBRMaterial('bp_trim_m', scene);
    trimMat.albedoColor = Color3.FromHexString('#FACC15');
    trimMat.metallic = 0.88;
    trimMat.roughness = 0.18;

    const coreGlowMat = new StandardMaterial('bp_core_glow_m', scene);
    coreGlowMat.diffuseColor = accentColor;
    coreGlowMat.emissiveColor = Color3.Lerp(accentColor, Color3.White(), 0.45);
    coreGlowMat.disableLighting = true;

    const beamMat = new StandardMaterial('bp_beam_m', scene);
    beamMat.diffuseColor = Color3.FromHexString('#FEF08A');
    beamMat.emissiveColor = accentColor;
    beamMat.alpha = 0;
    beamMat.disableLighting = true;

    // Chest base box
    const baseBox = MeshBuilder.CreateBox('bp_base', { width: 1.56, height: 0.92, depth: 1.18 }, scene);
    baseBox.position.y = 0;
    baseBox.material = shellMat;
    baseBox.parent = bodyGroup;

    // Metallic corner & center bands
    for (const bx of [-0.72, 0, 0.72]) {
      const band = MeshBuilder.CreateBox(
        `bp_band_${bx}`,
        { width: bx === 0 ? 0.14 : 0.16, height: 0.96, depth: 1.24 },
        scene,
      );
      band.position.x = bx;
      band.material = trimMat;
      band.parent = bodyGroup;
    }
    const basePlinth = MeshBuilder.CreateBox('bp_plinth', { width: 1.66, height: 0.14, depth: 1.28 }, scene);
    basePlinth.position.y = -0.44;
    basePlinth.material = trimMat;
    basePlinth.parent = bodyGroup;

    // Front glowing emblem lock
    const lockPlate = MeshBuilder.CreateBox('bp_lock', { width: 0.34, height: 0.36, depth: 0.12 }, scene);
    lockPlate.position.set(0, 0.26, -0.61);
    lockPlate.material = trimMat;
    lockPlate.parent = bodyGroup;

    const lockGem = MeshBuilder.CreateSphere('bp_gem', { diameter: 0.22, segments: 8 }, scene);
    lockGem.position.set(0, 0.26, -0.66);
    lockGem.scaling.set(1, 1.2, 0.55);
    lockGem.material = coreGlowMat;
    lockGem.parent = bodyGroup;

    // Inner glowing energy core revealed when lid opens
    const innerCore = MeshBuilder.CreateBox('bp_inner_core', { width: 1.38, height: 0.2, depth: 0.98 }, scene);
    innerCore.position.y = 0.42;
    innerCore.material = coreGlowMat;
    innerCore.parent = bodyGroup;

    // Light beam cone
    const lightBeam = MeshBuilder.CreateCylinder(
      'bp_light_beam',
      { height: 2.3, diameterTop: 2.0, diameterBottom: 0.95, tessellation: 16 },
      scene,
    );
    lightBeam.position.y = 1.5;
    lightBeam.material = beamMat;
    lightBeam.parent = bodyGroup;
    lightBeam.isVisible = false;

    // Hinged lid
    const lidPivot = new TransformNode('bp_lid_pivot', scene);
    lidPivot.position.set(0, 0.46, 0.58);
    lidPivot.parent = bodyGroup;

    const lidBox = MeshBuilder.CreateBox('bp_lid', { width: 1.62, height: 0.34, depth: 1.22 }, scene);
    lidBox.position.set(0, 0.17, -0.58);
    lidBox.material = shellMat;
    lidBox.parent = lidPivot;

    const lidTop = MeshBuilder.CreateCylinder(
      'bp_lid_crest',
      { height: 1.6, diameter: 0.85, tessellation: 12 },
      scene,
    );
    lidTop.rotation.z = Math.PI / 2;
    lidTop.position.set(0, 0.34, -0.58);
    lidTop.scaling.set(0.55, 1, 1.2);
    lidTop.material = shellMat;
    lidTop.parent = lidPivot;

    for (const bx of [-0.72, 0, 0.72]) {
      const lBand = MeshBuilder.CreateBox(
        `bp_lband_${bx}`,
        { width: bx === 0 ? 0.14 : 0.17, height: 0.44, depth: 1.26 },
        scene,
      );
      lBand.position.set(bx, 0.2, -0.58);
      lBand.material = trimMat;
      lBand.parent = lidPivot;
    }

    // Sparks emitted as chest opens
    const sparks: SparkOrb[] = [];
    const sparkCount = isSoft ? 10 : 18;
    for (let i = 0; i < sparkCount; i++) {
      const m = MeshBuilder.CreateSphere(`bp_spk_${i}`, { diameter: 0.11, segments: 6 }, scene);
      m.material = coreGlowMat;
      m.isVisible = false;
      m.parent = root;
      sparks.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 99, maxLife: 0.9 });
    }

    let elapsed = 0;
    let shakeTime = 0;
    let openProgress = 0;
    let sparksSpawned = false;
    let lastTime = performance.now();

    const ro = new ResizeObserver(() => engine.resize());
    ro.observe(container);

    engine.runRenderLoop(() => {
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const cur = stageRef.current;

      if (cur === 'closed') {
        shakeTime = 0;
        openProgress = 0;
        sparksSpawned = false;
        lightBeam.isVisible = false;
        root.position.y = Math.sin(elapsed * 2.8) * 0.08;
        root.rotation.y = Math.sin(elapsed * 1.1) * 0.24 - 0.12;
        root.rotation.z = 0;
        root.scaling.setAll(1 + Math.sin(elapsed * 3.4) * 0.02);
        lidPivot.rotation.x = 0.03 + Math.max(0, Math.sin(elapsed * 3.8)) * 0.05;
      } else if (cur === 'shaking') {
        shakeTime += dt;
        const ramp = Math.min(1, shakeTime / 0.55);
        root.rotation.z = Math.sin(elapsed * 46) * (0.14 + ramp * 0.14);
        root.rotation.y = Math.cos(elapsed * 34) * 0.22;
        root.position.y = Math.abs(Math.sin(elapsed * 28)) * 0.18;
        const swell = 1 + ramp * 0.16;
        root.scaling.set(swell, 1 - ramp * 0.06, swell);

        if (shakeTime > 0.36) {
          openProgress = Math.min(1, openProgress + dt * 5.2);
          lidPivot.rotation.x = openProgress * 1.75;
          lightBeam.isVisible = true;
          beamMat.alpha = openProgress * 0.52;
          lightBeam.rotation.y = elapsed * 2.5;
          if (!sparksSpawned && openProgress > 0.2) {
            sparksSpawned = true;
            sparks.forEach((s, idx) => {
              const ang = (idx / sparks.length) * Math.PI * 2 + Math.random() * 0.3;
              s.mesh.isVisible = true;
              s.mesh.position.set(0, 0.5, 0);
              s.vx = Math.cos(ang) * (1.2 + Math.random() * 1.8);
              s.vy = 2.6 + Math.random() * 2.6;
              s.vz = Math.sin(ang) * (1.2 + Math.random() * 1.8);
              s.life = 0;
              s.maxLife = 0.7 + Math.random() * 0.4;
            });
          }
        }
      } else {
        openProgress = Math.min(1, openProgress + dt * 6);
        lidPivot.rotation.x = openProgress * 1.85;
        root.rotation.z *= 0.85;
        root.rotation.y += dt * 0.8;
        root.scaling.setAll(1.06);
        lightBeam.isVisible = true;
        beamMat.alpha = 0.42 + Math.sin(elapsed * 8) * 0.12;
      }

      for (const s of sparks) {
        if (!s.mesh.isVisible) continue;
        s.life += dt;
        if (s.life >= s.maxLife) {
          s.mesh.isVisible = false;
          continue;
        }
        s.vy -= 5.2 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y += s.vy * dt;
        s.mesh.position.z += s.vz * dt;
        s.mesh.scaling.setAll(Math.max(0.05, 1 - s.life / s.maxLife));
      }

      scene.render();
    });

    return () => {
      ro.disconnect();
      engine.stopRenderLoop();
      scene.dispose();
      engine.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [rarity]);

  return (
    <div
      ref={containerRef}
      onClick={onOpenClick}
      role={onOpenClick ? 'button' : undefined}
      tabIndex={onOpenClick ? 0 : undefined}
      onKeyDown={
        onOpenClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenClick();
              }
            }
          : undefined
      }
      aria-label="Apri cassa premio 3D"
      className={`w-48 h-48 mx-auto relative select-none ${
        onOpenClick ? 'cursor-pointer active:scale-95 transition-transform' : ''
      }`}
    />
  );
};

export const BattlePassBox3D = React.memo(BattlePassBox3DInner);
