import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
} from '@babylonjs/core';
import { CarModelId } from '../shared/types.ts';
import { getCarModelMetrics } from './babylonCarRig.ts';

export type CarShadowVariant = 'wheel' | 'hover';

interface SceneShadowTexCache {
  wheel?: DynamicTexture;
  hover?: DynamicTexture;
}

const shadowTexCache = new WeakMap<Scene, SceneShadowTexCache>();

export interface CarShadowDimensions {
  width: number;
  depth: number;
  variant: CarShadowVariant;
}

export function getCarShadowDimensions(
  modelId: CarModelId,
  carScale = 1,
): CarShadowDimensions {
  const m = getCarModelMetrics(modelId);
  const footprintW = Math.max(m.bodyWidth, m.trackHalfX * 2 + m.wheelWidth);
  const variant: CarShadowVariant = modelId === 'hover_delorean' ? 'hover' : 'wheel';
  // Texture draws the core car silhouette inside ~[0.14..0.86] of the canvas (72% span),
  // leaving a clean 14% feathered penumbra margin on every side so quad edges are never visible.
  return {
    width: footprintW * 1.44 * carScale,
    depth: m.bodyLength * 1.32 * carScale,
    variant,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function drawBlurredOval(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  centerRgba: string,
  midRgba: string,
  edgeRgba: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
  g.addColorStop(0, centerRgba);
  g.addColorStop(0.58, midRgba);
  g.addColorStop(1, edgeRgba);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function getCarContactShadowTexture(
  scene: Scene,
  variant: CarShadowVariant = 'wheel',
): DynamicTexture {
  let cache = shadowTexCache.get(scene);
  if (!cache) {
    cache = {};
    shadowTexCache.set(scene, cache);
  }
  const existing = cache[variant];
  if (existing && scene.textures.includes(existing)) return existing;

  const size = 256;
  const half = size * 0.5;
  const tex = new DynamicTexture(
    `car_contact_shadow_tex_${variant}`,
    { width: size, height: size },
    scene,
    false,
  );
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);

  if (variant === 'hover') {
    // Smooth dark ambient repulsor cushion shadow under floating hover chassis
    drawBlurredOval(
      ctx,
      half,
      half,
      size * 0.44,
      size * 0.46,
      'rgba(4, 8, 22, 0.34)',
      'rgba(4, 8, 22, 0.14)',
      'rgba(4, 8, 22, 0)',
    );
    drawBlurredOval(
      ctx,
      half,
      half,
      size * 0.31,
      size * 0.36,
      'rgba(3, 6, 18, 0.42)',
      'rgba(3, 6, 18, 0.22)',
      'rgba(3, 6, 18, 0)',
    );
    // Four subtle thruster pad anchor shadows
    for (const [tx, ty] of [
      [size * 0.29, size * 0.26],
      [size * 0.71, size * 0.26],
      [size * 0.29, size * 0.74],
      [size * 0.71, size * 0.74],
    ]) {
      drawBlurredOval(
        ctx,
        tx,
        ty,
        22,
        26,
        'rgba(2, 6, 18, 0.26)',
        'rgba(2, 6, 18, 0.1)',
        'rgba(2, 6, 18, 0)',
      );
    }
  } else {
    // 1. Wide soft ambient penumbra tapering smoothly to zero well inside quad bounds
    drawBlurredOval(
      ctx,
      half,
      half,
      size * 0.47,
      size * 0.48,
      'rgba(4, 7, 16, 0.32)',
      'rgba(4, 7, 16, 0.12)',
      'rgba(4, 7, 16, 0)',
    );

    // 2. Layered rounded underbody floorpan occlusion (matches chassis footprint, not a circle)
    const layers = [
      { insetX: 0.16, insetY: 0.14, rad: 34, alpha: 0.16 },
      { insetX: 0.2, insetY: 0.17, rad: 28, alpha: 0.22 },
      { insetX: 0.24, insetY: 0.2, rad: 22, alpha: 0.26 },
      { insetX: 0.28, insetY: 0.23, rad: 16, alpha: 0.2 },
    ];
    for (const l of layers) {
      const x = size * l.insetX;
      const y = size * l.insetY;
      const w = size * (1 - l.insetX * 2);
      const h = size * (1 - l.insetY * 2);
      drawRoundedRectPath(ctx, x, y, w, h, l.rad);
      ctx.fillStyle = `rgba(3, 6, 14, ${l.alpha})`;
      ctx.fill();
    }

    // 3. Four subtle tire contact patches anchoring wheels firmly to asphalt/pad
    for (const [wx, wy] of [
      [size * 0.245, size * 0.245],
      [size * 0.755, size * 0.245],
      [size * 0.245, size * 0.755],
      [size * 0.755, size * 0.755],
    ]) {
      drawBlurredOval(
        ctx,
        wx,
        wy,
        22,
        28,
        'rgba(2, 4, 10, 0.42)',
        'rgba(2, 4, 10, 0.16)',
        'rgba(2, 4, 10, 0)',
      );
    }
  }

  tex.hasAlpha = true;
  tex.wrapU = DynamicTexture.CLAMP_ADDRESSMODE;
  tex.wrapV = DynamicTexture.CLAMP_ADDRESSMODE;
  tex.update();
  cache[variant] = tex;
  return tex;
}

export function createCarContactShadowMaterial(
  scene: Scene,
  name: string,
  opts: { variant?: CarShadowVariant; freeze?: boolean } = {},
): StandardMaterial {
  const variant = opts.variant ?? 'wheel';
  const tex = getCarContactShadowTexture(scene, variant);
  const mat = new StandardMaterial(name, scene);
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.disableLighting = true;
  mat.emissiveColor = Color3.Black();
  mat.backFaceCulling = true;
  mat.disableDepthWrite = true;
  mat.zOffset = -3;
  if (opts.freeze) mat.freeze();
  return mat;
}

export function updateCarContactShadowSize(
  mesh: Mesh,
  modelId: CarModelId,
  carScale = 1,
  spread = 1,
): void {
  const dim = getCarShadowDimensions(modelId, carScale);
  mesh.scaling.set(dim.width * spread, 1, dim.depth * spread);
}

export function createCarContactShadowMesh(
  scene: Scene,
  name: string,
  modelId: CarModelId,
  material: StandardMaterial,
  carScale = 1,
): Mesh {
  const mesh = MeshBuilder.CreateGround(name, { width: 1, height: 1 }, scene);
  mesh.material = material;
  mesh.isPickable = false;
  updateCarContactShadowSize(mesh, modelId, carScale, 1);
  return mesh;
}
