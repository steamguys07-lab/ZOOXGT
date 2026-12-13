import { useEffect, useState } from 'react';
import {
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  FreeCamera,
  HemisphericLight,
  Scene,
  Vector3,
} from '@babylonjs/core';
import {
  CIRCUIT_ITEM_BOXES,
  CIRCUIT_TRACK_ID,
  setCircuitTrack,
} from '../shared/trackMap.ts';
import type { CircuitTrackId } from '../shared/types.ts';
import { BabylonTrackWorldBuilder as BabylonCircuitWorldBuilder } from './babylonTrackWorld.ts';

const previewCache = new Map<CircuitTrackId, string>();
const inFlight = new Map<CircuitTrackId, Promise<string | null>>();
let serialQueue: Promise<unknown> = Promise.resolve();
let previewCapturePaused = false;

export function setTrackPreviewPaused(paused: boolean): void {
  previewCapturePaused = paused;
}

async function renderRealTrackSnapshot(trackId: CircuitTrackId): Promise<string | null> {
  if (typeof document === 'undefined' || previewCapturePaused) return null;
  const cached = previewCache.get(trackId);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 270;
  canvas.style.position = 'fixed';
  canvas.style.left = '-9999px';
  canvas.style.top = '-9999px';
  canvas.style.pointerEvents = 'none';
  document.body.appendChild(canvas);

  const prevTrack = CIRCUIT_TRACK_ID;
  let engine: Engine | null = null;
  let scene: Scene | null = null;
  let builder: BabylonCircuitWorldBuilder | null = null;

  try {
    engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: false,
      antialias: true,
      powerPreference: 'default',
    });

    scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.skipPointerMovePicking = true;
    scene.constantlyUpdateMeshUnderPointer = false;
    scene.clearColor = new Color4(0.32, 0.65, 0.96, 1);

    const camera = new FreeCamera('track_preview_cam', new Vector3(-20, 16, 42), scene);
    camera.fov = 0.9;
    camera.minZ = 0.25;
    camera.maxZ = 1550;

    if (trackId === 'ring') {
      camera.position.set(-30, 24, 54);
      camera.setTarget(new Vector3(68, 4.0, -195));
    } else if (trackId === 'candy') {
      camera.position.set(-18, 14.5, 44);
      camera.setTarget(new Vector3(28, 4.5, -160));
    } else if (trackId === 'rally') {
      camera.position.set(-16, 549, -955);
      camera.setTarget(new Vector3(20, 536, -825));
    } else {
      camera.position.set(-19, 15.5, 42);
      camera.setTarget(new Vector3(44, 4.0, -210));
    }

    const hemi = new HemisphericLight('sky_hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 1.38;
    hemi.diffuse = Color3.FromHexString('#F0F9FF');
    hemi.groundColor = Color3.FromHexString('#4D7C0F');

    const key = new DirectionalLight('sun_key', new Vector3(-0.35, -0.88, -0.32), scene);
    key.position = new Vector3(16, 28, 18);
    key.intensity = 2.45;
    key.diffuse = Color3.FromHexString('#FEF3C7');

    const rim = new DirectionalLight('sky_rim', new Vector3(0.5, -0.4, 0.7), scene);
    rim.intensity = 0.72;
    rim.diffuse = Color3.FromHexString('#7DD3FC');

    setCircuitTrack(trackId);
    builder = new BabylonCircuitWorldBuilder();
    await builder.buildCircuitWorldAsync(scene, 'medium', false, null, {
      weather: 'sunny',
      timeOfDay: 'day',
      budgetMs: 5,
      isCancelled: () => previewCapturePaused,
    });
    if (previewCapturePaused) return null;

    const previewBoxes = CIRCUIT_ITEM_BOXES.slice(0, 12).map((b) => ({
      id: b.id,
      kind: b.defaultKind,
      pos: { x: b.pos.x, y: b.pos.y + 1.05, z: b.pos.z },
      active: true,
      respawnTimer: 0,
    }));
    await builder.prebuildPowerupPoolAsync(previewBoxes, () => previewCapturePaused);
    if (previewCapturePaused) return null;
    builder.updateDynamicCircuitState(
      {
        trackId,
        weather: 'sunny',
        timeOfDay: 'day',
        totalLaps: trackId === 'rally' ? 1 : 3,
        timeRemainingMs: 180000,
        finishCountdownMs: null,
        winnerPlayerId: null,
        introElapsedMs: 0,
        introDurationMs: 0,
        itemBoxes: previewBoxes,
        projectiles: [],
        bombs: [],
        lightningStrikes: [],
        shockwaves: [],
        standings: [],
      },
      0,
      0,
      camera.position,
    );

    await scene.whenReadyAsync(true);
    scene.render();
    scene.render();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    if (dataUrl && dataUrl.startsWith('data:image/jpeg')) {
      previewCache.set(trackId, dataUrl);
      return dataUrl;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (!previewCapturePaused) {
      setCircuitTrack(prevTrack);
    }
    try {
      builder?.dispose(scene as Scene);
    } catch {
      // ignore
    }
    try {
      scene?.dispose();
    } catch {
      // ignore
    }
    try {
      engine?.dispose();
    } catch {
      // ignore
    }
    canvas.remove();
  }
}

export function captureTrackPreview(trackId: CircuitTrackId): Promise<string | null> {
  const cached = previewCache.get(trackId);
  if (cached) return Promise.resolve(cached);
  if (previewCapturePaused) return Promise.resolve(null);

  const existing = inFlight.get(trackId);
  if (existing) return existing;

  const job = serialQueue.then(() => renderRealTrackSnapshot(trackId));
  serialQueue = job.catch(() => null);
  inFlight.set(trackId, job);
  void job.finally(() => {
    inFlight.delete(trackId);
  });
  return job;
}

export function getCachedTrackPreview(trackId: CircuitTrackId): string | null {
  return previewCache.get(trackId) ?? null;
}

export function useTrackPreview(trackId: CircuitTrackId): string | null {
  const [src, setSrc] = useState<string | null>(() => previewCache.get(trackId) ?? null);

  useEffect(() => {
    const cached = previewCache.get(trackId);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(null);
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || previewCapturePaused) return;
      void captureTrackPreview(trackId).then((url) => {
        if (!cancelled && url) {
          setSrc(url);
        }
        if (!cancelled && !previewCapturePaused) {
          const others: CircuitTrackId[] = (['classic', 'ring', 'candy', 'rally'] as CircuitTrackId[]).filter(
            (id) => id !== trackId && !previewCache.has(id),
          );
          others.forEach((other, idx) => {
            window.setTimeout(() => void captureTrackPreview(other), 120 * (idx + 1));
          });
        }
      });
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trackId]);

  return src;
}
