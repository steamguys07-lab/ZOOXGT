import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';

import { getEffectiveQuality, detectSoftwareGlCached, isMobileDevice } from './qualityDetect.ts';
import type { GraphicsQuality } from '../shared/types.ts';

export interface StudioPadSpec {
  x: number;
  y?: number;
  z: number;
  diameter?: number;
  rimColor?: string;
}

export interface GarageStudioOptions {
  floorRadius?: number;
  clearColor?: Color4;
  pads?: StudioPadSpec[];
  enableShadows?: boolean;
  keyLightPos?: Vector3;
  quality?: GraphicsQuality;
}

export interface GarageStudioHandle {
  keyLight: DirectionalLight;
  shadowGen: ShadowGenerator | null;
  dispose: () => void;
}

export function detectSoftwareGl(): boolean {
  return detectSoftwareGlCached();
}

function makeGarageFloorTexture(scene: Scene, quality?: GraphicsQuality): DynamicTexture {
  const effQ = getEffectiveQuality(quality);
  const mobile = isMobileDevice();
  const size = mobile ? (effQ === 'low' ? 256 : 512) : effQ === 'low' ? 512 : effQ === 'high' ? 1024 : 768;
  const half = size * 0.5;
  const scale = size / 1024;
  const tex = new DynamicTexture('shared_garage_floor_tex', { width: size, height: size }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;

  const grad = ctx.createRadialGradient(half, half, 42 * scale, half, half, half);
  grad.addColorStop(0, '#1D4ED8');
  grad.addColorStop(0.52, '#1E3A8A');
  grad.addColorStop(0.84, '#0F2557');
  grad.addColorStop(1, '#0B142C');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric glowing tech rings matching the Garage/Armadietto aesthetic
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  ctx.lineWidth = Math.max(2, 4 * scale);
  for (const r of [140, 235, 330, 425]) {
    ctx.beginPath();
    ctx.arc(half, half, r * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Faint radial light beams on floor
  ctx.strokeStyle = 'rgba(96, 165, 250, 0.1)';
  ctx.lineWidth = Math.max(1.5, 3 * scale);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(a) * 90 * scale, half + Math.sin(a) * 90 * scale);
    ctx.lineTo(half + Math.cos(a) * 485 * scale, half + Math.sin(a) * 485 * scale);
    ctx.stroke();
  }

  tex.update();
  return tex;
}

export function buildGarageStudioEnvironment(
  scene: Scene,
  opts: GarageStudioOptions = {},
): GarageStudioHandle {
  const floorRadius = opts.floorRadius ?? 30;
  const pads = opts.pads ?? [{ x: 0, y: 0, z: 0, diameter: 4.7, rimColor: '#38BDF8' }];
  const enableShadows = opts.enableShadows ?? false;

  scene.clearColor = opts.clearColor ?? new Color4(0.055, 0.155, 0.41, 1);
  scene.skipPointerMovePicking = true;

  const hemi = new HemisphericLight('studio_hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 1.48;
  hemi.diffuse = Color3.FromHexString('#EFF6FF');
  hemi.groundColor = Color3.FromHexString('#1E3A8A');

  const keyLight = new DirectionalLight('studio_key', new Vector3(-0.34, -0.82, -0.46), scene);
  keyLight.position = opts.keyLightPos ?? new Vector3(7, 14, 9);
  keyLight.intensity = 2.25;
  keyLight.diffuse = Color3.FromHexString('#FFFFFF');

  const rimLight = new DirectionalLight('studio_rim', new Vector3(0.45, -0.38, 0.65), scene);
  rimLight.intensity = 1.1;
  rimLight.diffuse = Color3.FromHexString('#38BDF8');

  let shadowGen: ShadowGenerator | null = null;
  if (enableShadows) {
    shadowGen = new ShadowGenerator(1024, keyLight);
    shadowGen.usePercentageCloserFiltering = true;
    shadowGen.bias = 0.0008;
  }

  const meshes: Mesh[] = [];
  const floorTex = makeGarageFloorTexture(scene, opts.quality);
  const floorMat = new StandardMaterial('studio_floor_m', scene);
  floorMat.diffuseTexture = floorTex;
  floorMat.specularColor = new Color3(0.16, 0.28, 0.5);
  floorMat.freeze();

  const floor = MeshBuilder.CreateDisc(
    'studio_floor',
    { radius: floorRadius, tessellation: 44 },
    scene,
  );
  floor.rotation.x = Math.PI / 2;
  floor.position.y = -0.18;
  floor.material = floorMat;
  floor.receiveShadows = enableShadows;
  floor.freezeWorldMatrix();
  meshes.push(floor);

  const padMat = new PBRMaterial('studio_pad_m', scene);
  padMat.albedoColor = Color3.FromHexString('#0F172A');
  padMat.metallic = 0.58;
  padMat.roughness = 0.34;
  padMat.freeze();

  const extraMats: StandardMaterial[] = [];

  pads.forEach((p, idx) => {
    const diameter = p.diameter ?? 4.7;
    const py = p.y ?? 0;

    const pad = MeshBuilder.CreateCylinder(
      `studio_pad_${idx}`,
      { diameter, height: 0.16, tessellation: 32 },
      scene,
    );
    pad.position.set(p.x, py - 0.09, p.z);
    pad.material = padMat;
    pad.receiveShadows = enableShadows;
    pad.freezeWorldMatrix();
    meshes.push(pad);

    const rimHex = p.rimColor ?? '#38BDF8';
    const rimMat = new StandardMaterial(`studio_pad_rim_m_${idx}`, scene);
    rimMat.diffuseColor = Color3.FromHexString(rimHex);
    rimMat.emissiveColor = Color3.FromHexString(rimHex).scale(0.85);
    rimMat.disableLighting = true;
    rimMat.freeze();
    extraMats.push(rimMat);

    const rim = MeshBuilder.CreateTorus(
      `studio_pad_rim_${idx}`,
      { diameter: diameter + 0.04, thickness: 0.085, tessellation: 36 },
      scene,
    );
    rim.position.set(p.x, py - 0.01, p.z);
    rim.material = rimMat;
    rim.freezeWorldMatrix();
    meshes.push(rim);
  });

  // Subtle ambient horizon backdrop cylinder (vertical deep-blue studio gradient feel)
  const backdropTex = new DynamicTexture('studio_bg_tex', { width: 64, height: 256 }, scene, false);
  const bctx = backdropTex.getContext() as CanvasRenderingContext2D;
  const bgrad = bctx.createLinearGradient(0, 0, 0, 256);
  bgrad.addColorStop(0, '#0B1636');
  bgrad.addColorStop(0.55, '#132A63');
  bgrad.addColorStop(1, '#1D4ED8');
  bctx.fillStyle = bgrad;
  bctx.fillRect(0, 0, 64, 256);
  backdropTex.update();

  const wallMat = new StandardMaterial('studio_wall_m', scene);
  wallMat.diffuseTexture = backdropTex;
  wallMat.emissiveTexture = backdropTex;
  wallMat.disableLighting = true;
  wallMat.backFaceCulling = false;
  wallMat.freeze();

  const wall = MeshBuilder.CreateCylinder(
    'studio_backdrop_wall',
    {
      diameter: floorRadius * 1.95,
      height: floorRadius * 1.1,
      tessellation: 28,
      cap: Mesh.NO_CAP,
    },
    scene,
  );
  wall.position.y = floorRadius * 0.42;
  wall.material = wallMat;
  wall.freezeWorldMatrix();
  meshes.push(wall);

  return {
    keyLight,
    shadowGen,
    dispose: () => {
      shadowGen?.dispose();
      for (const m of meshes) {
        if (!m.isDisposed()) m.dispose();
      }
      floorMat.dispose();
      floorTex.dispose();
      padMat.dispose();
      wallMat.dispose();
      backdropTex.dispose();
      for (const em of extraMats) em.dispose();
      hemi.dispose();
      keyLight.dispose();
      rimLight.dispose();
    },
  };
}
