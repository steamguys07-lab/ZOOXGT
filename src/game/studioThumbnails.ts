import { useEffect, useState } from 'react';
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Scene,
  Vector3,
} from '@babylonjs/core';
import {
  ANIMAL_CHARACTERS,
  CAR_MODELS,
  CarConfig,
  CarModelId,
  CarPaintFinish,
  DEFAULT_CAR_CONFIG,
  getAnimalDef,
  getCarModelDef,
} from '../shared/types.ts';
import {
  areAnimalRigTexturesReady,
  buildBabylonAnimalRig,
  updateBabylonAnimalPose,
} from './babylonAnimalCharacter.ts';
import { buildBabylonCarRig } from './babylonCarRig.ts';
import { isMobileDevice } from './qualityDetect.ts';

const carThumbCache = new Map<string, string>();
const animalThumbCache = new Map<string, string>();

type Job = () => Promise<void>;
const jobQueue: Job[] = [];
const queuedKeys = new Set<string>();
const pendingListeners = new Map<string, Array<(url: string) => void>>();
let workerRunning = false;
let queuePaused = false;

export function setStudioThumbnailsPaused(paused: boolean): void {
  queuePaused = paused;
  if (!paused && jobQueue.length > 0 && !workerRunning) {
    void drainQueue();
  }
}

interface SharedThumbContext {
  canvas: HTMLCanvasElement;
  engine: Engine;
  scene: Scene;
  camera: ArcRotateCamera;
}

let sharedCtx: SharedThumbContext | null = null;

function getSharedContext(width: number, height: number): SharedThumbContext {
  if (!sharedCtx || sharedCtx.scene.isDisposed) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const mobile = isMobileDevice();
    const engine = new Engine(canvas, !mobile, {
      preserveDrawingBuffer: true,
      stencil: false,
      alpha: true,
      powerPreference: 'default',
    });

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.clearColor = new Color4(0.05, 0.14, 0.36, 0);

    const camera = new ArcRotateCamera(
      'thumb_cam',
      Math.PI * 0.25,
      1.12,
      4.4,
      new Vector3(0, 0.46, 0),
      scene,
    );
    camera.fov = 0.6;

    const hemi = new HemisphericLight('thumb_hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 1.65;
    hemi.diffuse = Color3.FromHexString('#FFFFFF');
    hemi.groundColor = Color3.FromHexString('#1E3A8A');

    const key = new DirectionalLight('thumb_key', new Vector3(-0.38, -0.78, -0.52), scene);
    key.intensity = 2.25;
    key.diffuse = Color3.FromHexString('#FFFFFF');

    const rim = new DirectionalLight('thumb_rim', new Vector3(0.45, -0.35, 0.68), scene);
    rim.intensity = 1.1;
    rim.diffuse = Color3.FromHexString('#38BDF8');

    sharedCtx = { canvas, engine, scene, camera };
  }

  if (sharedCtx.canvas.width !== width || sharedCtx.canvas.height !== height) {
    sharedCtx.canvas.width = width;
    sharedCtx.canvas.height = height;
    sharedCtx.engine.setSize(width, height, true);
  }

  return sharedCtx;
}

async function waitWithTimeout(p: Promise<void>, ms: number): Promise<void> {
  await Promise.race([
    p.catch(() => undefined),
    new Promise<void>((res) => window.setTimeout(res, ms)),
  ]);
}

function notifyPendingListeners(key: string, url: string): void {
  const listeners = pendingListeners.get(key);
  if (!listeners) return;
  pendingListeners.delete(key);
  for (const cb of listeners) {
    try {
      cb(url);
    } catch {
      // ignore listener failure
    }
  }
}

function enqueueKeyedJob(key: string, onReady: (url: string) => void, job: Job): void {
  let list = pendingListeners.get(key);
  if (!list) {
    list = [];
    pendingListeners.set(key, list);
  }
  list.push(onReady);

  if (queuedKeys.has(key)) return;
  queuedKeys.add(key);

  jobQueue.push(async () => {
    try {
      await job();
    } finally {
      queuedKeys.delete(key);
      pendingListeners.delete(key);
    }
  });
  if (!workerRunning && !queuePaused) {
    void drainQueue();
  }
}

async function drainQueue(): Promise<void> {
  if (workerRunning || queuePaused) return;
  workerRunning = true;
  const mobile = isMobileDevice();
  const stepPauseMs = mobile ? 32 : 8;
  try {
    while (jobQueue.length > 0) {
      if (queuePaused) break;
      const next = jobQueue.shift();
      if (next) {
        try {
          await next();
        } catch {
          // ignore snapshot error cleanly
        }
      }
      await new Promise<void>((res) => {
        const schedule = () => window.setTimeout(res, stepPauseMs);
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(schedule);
        } else {
          schedule();
        }
      });
    }
  } finally {
    workerRunning = false;
  }
}

const CAR_THUMB_FRAMING: Record<CarModelId, { radius: number; targetY: number; alpha: number; beta: number }> = {
  kart: { radius: 3.35, targetY: 0.40, alpha: Math.PI * 0.24, beta: 1.08 },
  hatchback_sports: { radius: 4.05, targetY: 0.46, alpha: Math.PI * 0.25, beta: 1.09 },
  sedan_sports: { radius: 4.2, targetY: 0.44, alpha: Math.PI * 0.25, beta: 1.09 },
  race: { radius: 4.3, targetY: 0.42, alpha: Math.PI * 0.24, beta: 1.08 },
  race_future: { radius: 4.35, targetY: 0.44, alpha: Math.PI * 0.24, beta: 1.08 },
  vortex_gt: { radius: 4.35, targetY: 0.44, alpha: Math.PI * 0.24, beta: 1.08 },
  hyperion_x: { radius: 4.45, targetY: 0.44, alpha: Math.PI * 0.24, beta: 1.08 },
  hover_delorean: { radius: 4.5, targetY: 0.62, alpha: Math.PI * 0.24, beta: 1.08 },
  police: { radius: 4.25, targetY: 0.46, alpha: Math.PI * 0.25, beta: 1.09 },
  suv: { radius: 4.5, targetY: 0.54, alpha: Math.PI * 0.25, beta: 1.1 },
  truck: { radius: 4.65, targetY: 0.56, alpha: Math.PI * 0.25, beta: 1.1 },
};

function makeCarThumbKey(
  modelId: CarModelId,
  bodyColor: string,
  paintFinish: CarPaintFinish,
  extra?: Partial<CarConfig>,
): string {
  return [
    'v6',
    modelId,
    bodyColor,
    paintFinish,
    extra?.wheelId ?? 'racing',
    extra?.rimColor ?? '#FACC15',
    extra?.spoilerId ?? (modelId === 'kart' || modelId === 'truck' ? 'none' : 'gt_wing'),
    extra?.decalId ?? 'stripes',
  ].join('|');
}

export function getCachedCarThumbnail(
  modelId: CarModelId,
  bodyColor?: string,
  paintFinish: CarPaintFinish = 'gloss',
  extra?: Partial<CarConfig>,
): string | null {
  const def = getCarModelDef(modelId);
  const col = bodyColor || def.accentColor;
  return carThumbCache.get(makeCarThumbKey(modelId, col, paintFinish, extra)) ?? null;
}

function makeAnimalThumbKey(characterId: string): string {
  return `v7_${characterId}`;
}

export function getCachedAnimalThumbnail(characterId: string): string | null {
  return animalThumbCache.get(makeAnimalThumbKey(characterId)) ?? null;
}

export function requestCarThumbnail(
  modelId: CarModelId,
  bodyColor: string | undefined,
  paintFinish: CarPaintFinish,
  onReady: (url: string) => void,
  extra?: Partial<CarConfig>,
): void {
  const def = getCarModelDef(modelId);
  const col = bodyColor || def.accentColor;
  const key = makeCarThumbKey(modelId, col, paintFinish, extra);
  const cached = carThumbCache.get(key);
  if (cached) {
    onReady(cached);
    return;
  }

  enqueueKeyedJob(key, onReady, async () => {
    const again = carThumbCache.get(key);
    if (again) {
      notifyPendingListeners(key, again);
      return;
    }

    const mobile = isMobileDevice();
    const width = mobile ? 200 : 300;
    const height = mobile ? 126 : 190;
    const ctx = getSharedContext(width, height);
    const frame = CAR_THUMB_FRAMING[modelId] || CAR_THUMB_FRAMING.race;
    ctx.camera.alpha = frame.alpha;
    ctx.camera.beta = frame.beta;
    ctx.camera.radius = frame.radius;
    ctx.camera.setTarget(new Vector3(0, frame.targetY, 0));

    const rig = buildBabylonCarRig(
      ctx.scene,
      {
        ...DEFAULT_CAR_CONFIG,
        ...extra,
        modelId,
        bodyColor: col,
        paintFinish,
        decalId: extra?.decalId ?? 'stripes',
        spoilerId:
          extra?.spoilerId ?? (modelId === 'kart' || modelId === 'truck' ? 'none' : 'gt_wing'),
      },
      { characterId: 'fox', bodyColor: '#F97316' },
      null,
      `thumb_car_${modelId}`,
    );

    try {
      let driverLoaded = !rig.driverRig;
      if (rig.driverRig) {
        await waitWithTimeout(rig.driverRig.readyPromise, 3500);
        if (!areAnimalRigTexturesReady(rig.driverRig)) {
          await new Promise<void>((res) => window.setTimeout(res, 60));
        }
        driverLoaded =
          rig.driverRig.modelLoaded &&
          !rig.driverRig.disposed &&
          areAnimalRigTexturesReady(rig.driverRig);
      }
      rig.updateState({
        speed: 0,
        steer: 0.14,
        drifting: false,
        turboTimer: 0,
        shieldTimer: 0,
        hitTimer: 0,
        repairTimer: 0,
        destroyedTimer: 0,
        invulnTimer: 0,
        time: 0.25,
        dt: 0.016,
      });

      // Fit camera cleanly around true visible bounding box of the car + driver + spoiler
      rig.root.computeWorldMatrix(true);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      const skipMeshes = new Set<unknown>([
        rig.shieldBubble,
        ...rig.boostFlames,
        ...rig.trailOrbs.map((o) => o.mesh),
      ]);
      for (const m of rig.meshes) {
        if (skipMeshes.has(m) || !m.isEnabled() || !m.isVisible || m.getTotalVertices() <= 0) continue;
        m.computeWorldMatrix(true);
        const bi = m.getBoundingInfo();
        if (!bi) continue;
        for (const v of bi.boundingBox.vectorsWorld) {
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.y < minY) minY = v.y;
          if (v.y > maxY) maxY = v.y;
          if (v.z < minZ) minZ = v.z;
          if (v.z > maxZ) maxZ = v.z;
        }
      }
      if (Number.isFinite(minX) && Number.isFinite(maxX)) {
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const center = new Vector3(cx, cy, cz);

        const sa = Math.sin(frame.alpha);
        const ca = Math.cos(frame.alpha);
        const sb = Math.sin(frame.beta);
        const cb = Math.cos(frame.beta);
        const camDir = new Vector3(sb * ca, cb, sb * sa).normalize();
        const fwd = camDir.scale(-1);
        const right = Vector3.Cross(new Vector3(0, 1, 0), fwd).normalize();
        const up = Vector3.Cross(right, fwd).normalize();

        const tanHalfV = Math.tan(ctx.camera.fov * 0.5);
        const tanHalfH = tanHalfV * (width / height);
        const fill = 0.8;

        let reqRadius = frame.radius;
        for (const x of [minX, maxX]) {
          for (const y of [minY, maxY]) {
            for (const z of [minZ, maxZ]) {
              const d = new Vector3(x - cx, y - cy, z - cz);
              const px = Math.abs(Vector3.Dot(d, right));
              const py = Math.abs(Vector3.Dot(d, up));
              const towardCam = Vector3.Dot(d, camDir);
              const rH = px / (fill * tanHalfH) + towardCam;
              const rV = py / (fill * tanHalfV) + towardCam;
              if (rH > reqRadius) reqRadius = rH;
              if (rV > reqRadius) reqRadius = rV;
            }
          }
        }
        ctx.camera.setTarget(center);
        ctx.camera.radius = reqRadius;
      }

      await waitWithTimeout(ctx.scene.whenReadyAsync(true), 1200);
      ctx.scene.render();
      ctx.scene.render();

      const url = ctx.canvas.toDataURL('image/png');
      if (url && url.length > 200) {
        if (driverLoaded) {
          carThumbCache.set(key, url);
        }
        notifyPendingListeners(key, url);
      }
    } finally {
      rig.dispose();
    }
  });
}

export function requestAnimalThumbnail(
  characterId: string,
  onReady: (url: string) => void,
): void {
  const def = getAnimalDef(characterId);
  const key = makeAnimalThumbKey(def.id);
  const cached = animalThumbCache.get(key);
  if (cached) {
    onReady(cached);
    return;
  }

  enqueueKeyedJob(key, onReady, async () => {
    const again = animalThumbCache.get(key);
    if (again) {
      notifyPendingListeners(key, again);
      return;
    }

    const portSize = isMobileDevice() ? 128 : 180;
    const ctx = getSharedContext(portSize, portSize);
    // Uniform 3/4 portrait camera for ALL normalized 1.48m tall characters
    // so fox, bunny, panda, and procedural drivers have identical angle and scale.
    ctx.camera.alpha = Math.PI * 0.35;
    ctx.camera.beta = 1.18;
    ctx.camera.radius = 2.75;
    ctx.camera.setTarget(new Vector3(0, 0.78, 0));

    const rig = buildBabylonAnimalRig(
      ctx.scene,
      { characterId: def.id, bodyColor: def.accentColor },
      def.accentColor,
      null,
      `thumb_char_${def.id}`,
      false,
      false,
    );

    try {
      await waitWithTimeout(rig.readyPromise, 3500);
      if (!rig.modelLoaded || rig.disposed) {
        return;
      }
      if (!areAnimalRigTexturesReady(rig)) {
        await new Promise<void>((res) => window.setTimeout(res, 60));
      }
      updateBabylonAnimalPose(rig, 'idle', 0.2, 0.016, 0);

      // Fit portrait camera uniformly around core body/head meshes (excluding rear tail & rings)
      // so fox, bunny, panda, and procedural drivers have identical visual scale in icons.
      rig.root.computeWorldMatrix(true);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      const skipSet = new Set<unknown>([rig.teamRing, rig.stunRing, rig.infectedMarker]);
      for (const m of rig.meshes) {
        if (skipSet.has(m) || !m.isEnabled() || !m.isVisible || m.getTotalVertices() <= 0) continue;
        if (m.name.toLowerCase().includes('tail')) continue;
        m.computeWorldMatrix(true);
        const bi = m.getBoundingInfo();
        if (!bi) continue;
        for (const v of bi.boundingBox.vectorsWorld) {
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.y < minY) minY = v.y;
          if (v.y > maxY) maxY = v.y;
          if (v.z < minZ) minZ = v.z;
          if (v.z > maxZ) maxZ = v.z;
        }
      }
      if (Number.isFinite(minX) && Number.isFinite(maxX)) {
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const center = new Vector3(cx, cy, cz);

        const alpha = Math.PI * 0.35;
        const beta = 1.18;
        const sa = Math.sin(alpha);
        const ca = Math.cos(alpha);
        const sb = Math.sin(beta);
        const cb = Math.cos(beta);
        const camDir = new Vector3(sb * ca, cb, sb * sa).normalize();
        const fwd = camDir.scale(-1);
        const right = Vector3.Cross(new Vector3(0, 1, 0), fwd).normalize();
        const up = Vector3.Cross(right, fwd).normalize();

        const tanHalfV = Math.tan(ctx.camera.fov * 0.5);
        const tanHalfH = tanHalfV;
        const fill = 0.84;

        let reqRadius = 2.25;
        for (const x of [minX, maxX]) {
          for (const y of [minY, maxY]) {
            for (const z of [minZ, maxZ]) {
              const d = new Vector3(x - cx, y - cy, z - cz);
              const px = Math.abs(Vector3.Dot(d, right));
              const py = Math.abs(Vector3.Dot(d, up));
              const towardCam = Vector3.Dot(d, camDir);
              const rH = px / (fill * tanHalfH) + towardCam;
              const rV = py / (fill * tanHalfV) + towardCam;
              if (rH > reqRadius) reqRadius = rH;
              if (rV > reqRadius) reqRadius = rV;
            }
          }
        }
        ctx.camera.setTarget(center);
        ctx.camera.radius = Math.min(2.85, Math.max(2.15, reqRadius));
      }

      await waitWithTimeout(ctx.scene.whenReadyAsync(true), 1200);
      ctx.scene.render();
      ctx.scene.render();

      const url = ctx.canvas.toDataURL('image/png');
      if (url && url.length > 200) {
        if (areAnimalRigTexturesReady(rig)) {
          animalThumbCache.set(key, url);
        }
        notifyPendingListeners(key, url);
      }
    } finally {
      rig.dispose();
    }
  });
}

let garageThumbsPrewarmed = false;
export function prewarmGarageThumbnails(
  prioritySkinId?: string,
  priorityCarId?: CarModelId,
): void {
  if (garageThumbsPrewarmed) return;
  garageThumbsPrewarmed = true;
  const noop = () => undefined;

  if (prioritySkinId) requestAnimalThumbnail(prioritySkinId, noop);
  if (priorityCarId) {
    const def = getCarModelDef(priorityCarId);
    requestCarThumbnail(def.id, def.accentColor, 'gloss', noop);
  }
  for (const car of CAR_MODELS) {
    if (car.id !== priorityCarId) {
      requestCarThumbnail(car.id, car.accentColor, 'gloss', noop);
    }
  }
  for (const animal of ANIMAL_CHARACTERS) {
    if (animal.id !== prioritySkinId) {
      requestAnimalThumbnail(animal.id, noop);
    }
  }
}

export function useCarThumbnail(
  modelId: CarModelId,
  bodyColor?: string,
  paintFinish: CarPaintFinish = 'gloss',
  extra?: Partial<CarConfig>,
): string | null {
  const def = getCarModelDef(modelId);
  const col = bodyColor || def.accentColor;
  const wheelId = extra?.wheelId;
  const rimColor = extra?.rimColor;
  const spoilerId = extra?.spoilerId;
  const decalId = extra?.decalId;

  const [url, setUrl] = useState<string | null>(() =>
    getCachedCarThumbnail(modelId, col, paintFinish, extra),
  );

  useEffect(() => {
    let active = true;
    const extraCfg: Partial<CarConfig> | undefined =
      wheelId || rimColor || spoilerId || decalId
        ? { wheelId, rimColor, spoilerId, decalId }
        : undefined;
    const cached = getCachedCarThumbnail(modelId, col, paintFinish, extraCfg);
    setUrl(cached);
    if (!cached) {
      requestCarThumbnail(
        modelId,
        col,
        paintFinish,
        (generated) => {
          if (active) setUrl(generated);
        },
        extraCfg,
      );
    }
    return () => {
      active = false;
    };
  }, [modelId, col, paintFinish, wheelId, rimColor, spoilerId, decalId]);

  return url;
}

export function useAnimalThumbnail(characterId: string): string | null {
  const [url, setUrl] = useState<string | null>(() => getCachedAnimalThumbnail(characterId));

  useEffect(() => {
    let active = true;
    const cached = getCachedAnimalThumbnail(characterId);
    setUrl(cached);
    if (!cached) {
      requestAnimalThumbnail(characterId, (generated) => {
        if (active) setUrl(generated);
      });
    }
    return () => {
      active = false;
    };
  }, [characterId]);

  return url;
}
