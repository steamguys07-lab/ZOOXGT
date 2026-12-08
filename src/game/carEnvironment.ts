import { Constants, RawCubeTexture, Scene } from '@babylonjs/core';

/**
 * Tiny procedural "showroom" cube map used for the reflections on the car paint,
 * chrome and glass. No assets, ~100 KB of RAM, shared by every car in a scene.
 *
 * It contains a soft sky/horizon gradient, a dark floor and a few bright
 * soft-boxes so the paint gets those long glossy highlights seen on collectible
 * die-cast cars.
 */

const cache = new WeakMap<Scene, RawCubeTexture>();
const faceBufferCache = new Map<number, Uint8Array[]>();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function envColor(dx: number, dy: number, dz: number): [number, number, number] {
  const len = Math.hypot(dx, dy, dz) || 1;
  const x = dx / len;
  const y = dy / len;
  const z = dz / len;

  let r: number;
  let g: number;
  let b: number;
  if (y >= 0) {
    const t = Math.pow(y, 0.65);
    r = mix(0.62, 0.34, t);
    g = mix(0.74, 0.55, t);
    b = mix(0.95, 1.0, t);
  } else {
    const t = Math.pow(-y, 0.5);
    r = mix(0.3, 0.05, t);
    g = mix(0.38, 0.09, t);
    b = mix(0.55, 0.2, t);
  }

  // Big overhead soft-box
  if (y > 0.72 && Math.abs(x) < 0.55 && Math.abs(z) < 0.85) {
    const e = clamp01((0.55 - Math.abs(x)) * 6) * clamp01((0.85 - Math.abs(z)) * 6);
    r = mix(r, 1, e);
    g = mix(g, 1, e);
    b = mix(b, 1, e);
  }
  // Side strip lights (left / right) – produce the long body-side highlights
  const side = Math.abs(x);
  if (side > 0.55 && y > 0.05 && y < 0.55 && Math.abs(z) < 0.7) {
    const e = clamp01((0.55 - Math.abs(y - 0.3)) * 5) * clamp01((0.7 - Math.abs(z)) * 5) * 0.95;
    r = mix(r, 1, e);
    g = mix(g, 0.98, e);
    b = mix(b, 0.95, e);
  }
  // Warm key light behind-left, cool rim front-right
  const keyD = x * -0.5 + y * 0.6 + z * -0.62;
  if (keyD > 0.93) {
    const e = clamp01((keyD - 0.93) * 30);
    r = mix(r, 1, e);
    g = mix(g, 0.92, e);
    b = mix(b, 0.78, e);
  }
  const rimD = x * 0.55 + y * 0.3 + z * 0.78;
  if (rimD > 0.94) {
    const e = clamp01((rimD - 0.94) * 30);
    r = mix(r, 0.6, e);
    g = mix(g, 0.9, e);
    b = mix(b, 1, e);
  }
  // Horizon glow line
  const hz = Math.exp(-Math.pow(y * 7, 2)) * 0.28;
  r += hz;
  g += hz;
  b += hz;

  return [clamp01(r), clamp01(g), clamp01(b)];
}

function getOrBuildFaces(size: number): Uint8Array[] {
  const existing = faceBufferCache.get(size);
  if (existing) return existing;

  const faces: Uint8Array[] = [];
  for (let f = 0; f < 6; f++) {
    const data = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const u = ((i + 0.5) / size) * 2 - 1;
        const v = ((j + 0.5) / size) * 2 - 1;
        let d: [number, number, number];
        switch (f) {
          case 0:
            d = [1, -v, -u];
            break;
          case 1:
            d = [-1, -v, u];
            break;
          case 2:
            d = [u, 1, v];
            break;
          case 3:
            d = [u, -1, -v];
            break;
          case 4:
            d = [u, -v, 1];
            break;
          default:
            d = [-u, -v, -1];
            break;
        }
        const [r, g, b] = envColor(d[0], d[1], d[2]);
        const o = (j * size + i) * 4;
        data[o] = Math.round(r * 255);
        data[o + 1] = Math.round(g * 255);
        data[o + 2] = Math.round(b * 255);
        data[o + 3] = 255;
      }
    }
    faces.push(data);
  }
  faceBufferCache.set(size, faces);
  return faces;
}

export function prewarmCarEnvironmentFaces(size = 64): void {
  getOrBuildFaces(size);
}

export function getCarEnvironment(scene: Scene, size = 64): RawCubeTexture {
  const cached = cache.get(scene);
  if (cached) return cached;

  const faces = getOrBuildFaces(size);
  const tex = new RawCubeTexture(
    scene,
    faces,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
  );
  tex.name = 'car_showroom_env';
  cache.set(scene, tex);
  return tex;
}
