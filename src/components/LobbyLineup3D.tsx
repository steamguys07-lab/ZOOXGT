import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArcRotateCamera,
  Engine,
  Matrix,
  Mesh,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { Crown } from 'lucide-react';
import { BabylonCarRig, buildBabylonCarRig } from '../game/babylonCarRig.ts';
import {
  buildGarageStudioEnvironment,
  GarageStudioHandle,
  StudioPadSpec,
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
} from '../game/qualityDetect.ts';
import {
  CarModelId,
  DEFAULT_CAR_CONFIG,
  DEFAULT_SKIN,
  GraphicsQuality,
  normalizeCarConfig,
  RoomMember,
} from '../shared/types.ts';

interface LobbyLineup3DProps {
  members: RoomMember[];
  hostId: string;
  localPlayerId: string;
  quality?: GraphicsQuality;
}

interface SlotPos {
  x: number;
  z: number;
  rotY: number;
}

function computeLineupSlots(count: number, isNarrow: boolean): SlotPos[] {
  const n = Math.max(1, count);
  if (n === 1) {
    return [{ x: 0, z: 0, rotY: 0.25 }];
  }
  if (n === 2) {
    const dx = isNarrow ? 2.05 : 2.55;
    return [
      { x: -dx, z: 0, rotY: 0.22 },
      { x: dx, z: 0, rotY: -0.22 },
    ];
  }
  if (n === 3 && !isNarrow) {
    return [
      { x: -4.05, z: 0.4, rotY: 0.24 },
      { x: 0, z: -0.35, rotY: 0.08 },
      { x: 4.05, z: 0.4, rotY: -0.24 },
    ];
  }
  if (n <= 4 && !isNarrow) {
    return [
      { x: -5.7, z: 0.5, rotY: 0.28 },
      { x: -1.9, z: -0.28, rotY: 0.1 },
      { x: 1.9, z: -0.28, rotY: -0.1 },
      { x: 5.7, z: 0.5, rotY: -0.28 },
    ];
  }

  // Responsive 2-row grid formation with balanced clearance between cars & labels
  const frontCols = Math.ceil(n / 2);
  const backCols = n - frontCols;
  const xGap = isNarrow ? 3.55 : 4.2;
  const zFront = isNarrow ? 2.35 : 2.4;
  const zBack = isNarrow ? -2.35 : -2.4;

  const out: SlotPos[] = [];
  for (let i = 0; i < n; i++) {
    const isFront = i < frontCols;
    const rowCount = isFront ? frontCols : backCols;
    const col = isFront ? i : i - frontCols;
    const centerOffset = (rowCount - 1) * 0.5;
    const x = (col - centerOffset) * xGap;
    const z = isFront ? zFront : zBack;
    const rotY = -x * 0.04;
    out.push({ x, z, rotY });
  }
  return out;
}

function getLineupCameraRadius(count: number, isNarrow: boolean): number {
  if (count <= 1) return isNarrow ? 6.6 : 5.8;
  if (count === 2) return isNarrow ? 9.3 : 8.2;
  if (count <= 4) return isNarrow ? 12.1 : 12.6;
  return isNarrow ? 14.8 : 14.6;
}

const LobbyLineup3DInner: React.FC<LobbyLineup3DProps> = ({
  members,
  hostId,
  localPlayerId,
  quality,
}) => {
  const effQuality = getEffectiveQuality(quality);
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const cameraRef = useRef<ArcRotateCamera | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const studioRef = useRef<GarageStudioHandle | null>(null);
  const rigsRef = useRef<
    Map<
      string,
      {
        rig: BabylonCarRig;
        shadow: Mesh;
        modelId: CarModelId;
        cfgKey: string;
        targetSlot: SlotPos;
      }
    >
  >(new Map());
  const shadowMatsRef = useRef<{ wheel: StandardMaterial; hover: StandardMaterial } | null>(null);
  const labelDomRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const membersRef = useRef<RoomMember[]>(members);
  membersRef.current = members;
  const lastCameraLayoutKeyRef = useRef<string>('');

  const formationSignature = useMemo(
    () =>
      members
        .map((m) => {
          const cfg = normalizeCarConfig(m.carConfig || DEFAULT_CAR_CONFIG);
          const skin = m.skin || DEFAULT_SKIN;
          return `${m.playerId}:${cfg.modelId}:${cfg.bodyColor}:${cfg.paintFinish}:${cfg.wheelId}:${cfg.rimColor}:${cfg.spoilerId}:${cfg.decalId}:${cfg.trailId}:${skin.characterId}`;
        })
        .join('|'),
    [members],
  );

  // Initialize single shared Babylon Scene for the private room lineup
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoft = detectSoftwareGlCached();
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

    const engine = new Engine(canvas, !isSoft, {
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
    engineRef.current = engine;

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.skipPointerMovePicking = true;
    sceneRef.current = scene;
    shadowMatsRef.current = {
      wheel: createCarContactShadowMaterial(scene, 'lobby_car_sh_wheel_m', {
        variant: 'wheel',
        freeze: true,
      }),
      hover: createCarContactShadowMaterial(scene, 'lobby_car_sh_hover_m', {
        variant: 'hover',
        freeze: true,
      }),
    };

    const camera = new ArcRotateCamera(
      'lobby_lineup_cam',
      Math.PI * 0.5,
      1.12,
      10.5,
      new Vector3(0, 0.35, 0),
      scene,
    );
    camera.attachControl(canvas, false);
    camera.panningSensibility = 0;
    camera.inertia = 0.85;
    camera.lowerBetaLimit = 0.72;
    camera.upperBetaLimit = 1.38;
    camera.lowerAlphaLimit = Math.PI * 0.25;
    camera.upperAlphaLimit = Math.PI * 0.75;
    camera.lowerRadiusLimit = 5.5;
    camera.upperRadiusLimit = 26;
    cameraRef.current = camera;

    let disposed = false;
    let last = performance.now();
    let elapsed = 0;
    let softTimer = 0;

    const syncLabels = () => {
      const rw = engine.getRenderWidth();
      const rh = engine.getRenderHeight();
      const cw = container.clientWidth || window.innerWidth;
      const ch = container.clientHeight || window.innerHeight;
      if (rw <= 0 || rh <= 0) return;
      const vp = camera.viewport.toGlobal(rw, rh);
      const scaleX = cw / rw;
      const scaleY = ch / rh;
      const transform = scene.getTransformMatrix();

      for (const m of membersRef.current) {
        const el = labelDomRefs.current.get(m.playerId);
        const entry = rigsRef.current.get(m.playerId);
        if (!el || !entry) continue;
        const anchor = new Vector3(
          entry.rig.root.position.x,
          entry.rig.root.position.y - 0.16,
          entry.rig.root.position.z + 1.38,
        );
        const projected = Vector3.Project(anchor, Matrix.Identity(), transform, vp);
        if (projected.z < 0 || projected.z > 1) {
          el.style.opacity = '0';
        } else {
          const sx = projected.x * scaleX;
          const sy = projected.y * scaleY;
          el.style.opacity = '1';
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -10%)`;
        }
      }
    };

    const step = () => {
      if (disposed || document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - last) / 1000));
      last = now;
      elapsed += dt;

      for (const entry of rigsRef.current.values()) {
        const blend = Math.min(1, dt * 8);
        entry.rig.root.position.x += (entry.targetSlot.x - entry.rig.root.position.x) * blend;
        entry.rig.root.position.z += (entry.targetSlot.z - entry.rig.root.position.z) * blend;
        entry.rig.root.rotation.y += (entry.targetSlot.rotY - entry.rig.root.rotation.y) * blend;
        entry.shadow.position.set(
          entry.rig.root.position.x,
          -0.006,
          entry.rig.root.position.z,
        );
        entry.shadow.rotation.y = entry.rig.root.rotation.y;
        entry.rig.updateState({
          speed: 0,
          steer: Math.sin(elapsed * 0.9 + entry.targetSlot.x) * 0.12,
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
      syncLabels();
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
      const w = Math.max(1, container.clientWidth || window.innerWidth);
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      const aspect = w / h;
      const count = membersRef.current.length;
      const slots = computeLineupSlots(count, aspect < 0.95);
      membersRef.current.forEach((mb, idx) => {
        const entry = rigsRef.current.get(mb.playerId);
        if (entry && slots[idx]) entry.targetSlot = slots[idx];
      });
      camera.radius = getLineupCameraRadius(count, aspect < 0.95);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      clearTimeout(softTimer);
      engine.stopRenderLoop();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const entry of rigsRef.current.values()) {
        entry.rig.dispose();
        if (!entry.shadow.isDisposed()) entry.shadow.dispose();
      }
      rigsRef.current.clear();
      shadowMatsRef.current?.wheel.dispose();
      shadowMatsRef.current?.hover.dispose();
      shadowMatsRef.current = null;
      studioRef.current?.dispose();
      studioRef.current = null;
      scene.dispose();
      engine.dispose();
      sceneRef.current = null;
      cameraRef.current = null;
      engineRef.current = null;
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  // Synchronize studio pads, camera framing, and every participant's real 3D car + driver
  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const container = containerRef.current;
    if (!scene || !camera || !container || scene.isDisposed) return;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    const aspect = w / h;
    const isNarrow = aspect < 0.95;
    const count = members.length;
    const slots = computeLineupSlots(count, isNarrow);

    // Rebuild shared Garage studio pads aligned cleanly under each active player
    studioRef.current?.dispose();
    const pads: StudioPadSpec[] = members.map((mb, idx) => ({
      x: slots[idx]?.x ?? 0,
      y: 0,
      z: slots[idx]?.z ?? 0,
      diameter: count <= 2 ? 3.9 : 3.2,
      rimColor: mb.ready ? '#22C55E' : '#38BDF8',
    }));
    studioRef.current = buildGarageStudioEnvironment(scene, {
      floorRadius: 46,
      pads: pads.length > 0 ? pads : [{ x: 0, y: 0, z: 0, diameter: 4.0, rimColor: '#38BDF8' }],
      enableShadows: false,
      quality: effQuality,
    });

    // Adaptive framing ONLY when participant count or screen orientation changes (never reset user orbit on Pronto!)
    const layoutKey = `${count}_${isNarrow ? 'p' : 'l'}`;
    if (lastCameraLayoutKeyRef.current !== layoutKey) {
      lastCameraLayoutKeyRef.current = layoutKey;
      camera.fov = isNarrow ? 0.72 : 0.64;
      camera.alpha = Math.PI * 0.5;
      camera.beta = count > 4 ? 1.06 : 1.14;
      camera.setTarget(new Vector3(0, 0.35, 0));
      camera.radius = getLineupCameraRadius(count, isNarrow);
    }

    const activeIds = new Set(members.map((m) => m.playerId));
    for (const [id, entry] of rigsRef.current.entries()) {
      if (!activeIds.has(id)) {
        entry.rig.dispose();
        if (!entry.shadow.isDisposed()) entry.shadow.dispose();
        rigsRef.current.delete(id);
      }
    }

    const carScale = count <= 1 ? 0.92 : count === 2 ? 0.85 : count <= 4 ? 0.76 : 0.7;

    members.forEach((mb, idx) => {
      const cfg = normalizeCarConfig(mb.carConfig || DEFAULT_CAR_CONFIG);
      const skin = mb.skin || DEFAULT_SKIN;
      const cfgKey = `${cfg.modelId}_${cfg.bodyColor}_${cfg.paintFinish}_${cfg.wheelId}_${cfg.rimColor}_${cfg.spoilerId}_${cfg.decalId}_${cfg.trailId}_${skin.characterId}_${skin.bodyColor || ''}`;
      const slot = slots[idx] || { x: 0, z: 0, rotY: 0 };

      let entry = rigsRef.current.get(mb.playerId);
      if (entry && entry.cfgKey !== cfgKey) {
        entry.rig.dispose();
        if (!entry.shadow.isDisposed()) entry.shadow.dispose();
        rigsRef.current.delete(mb.playerId);
        entry = undefined;
      }

      if (!entry) {
        const rig = buildBabylonCarRig(
          scene,
          cfg,
          skin,
          null,
          `lobby_${mb.playerId}`,
          {
            disableOutlines: members.length >= 4 || effQuality !== 'high',
            lowDetail: effQuality === 'low',
          },
        );
        rig.root.position.set(slot.x, -0.008, slot.z);
        rig.root.rotation.y = slot.rotY;
        rig.root.scaling.setAll(carScale);
        const shMat =
          cfg.modelId === 'hover_delorean'
            ? shadowMatsRef.current!.hover
            : shadowMatsRef.current!.wheel;
        const shadow = createCarContactShadowMesh(
          scene,
          `lobby_sh_${mb.playerId}`,
          cfg.modelId,
          shMat,
          carScale,
        );
        shadow.position.set(slot.x, -0.006, slot.z);
        shadow.rotation.y = slot.rotY;
        entry = { rig, shadow, modelId: cfg.modelId, cfgKey, targetSlot: slot };
        rigsRef.current.set(mb.playerId, entry);
      } else {
        entry.targetSlot = slot;
        entry.rig.root.scaling.setAll(carScale);
        updateCarContactShadowSize(entry.shadow, entry.modelId, carScale, 1);
      }
    });
  }, [formationSignature, effQuality]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || detectSoftwareGlCached()) return;
    const dpr = Math.min(window.devicePixelRatio || 1, getMaxDprForQuality(effQuality));
    engine.setHardwareScalingLevel(1 / dpr);
  }, [effQuality]);

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden select-none">
      {/* Projected Player Name + PRONTO / NON PRONTO badges directly beneath each 3D car */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {members.map((mb) => {
          const isMe = mb.playerId === localPlayerId;
          const isHost = mb.playerId === hostId;
          return (
            <div
              key={mb.playerId}
              ref={(el) => {
                if (el) labelDomRefs.current.set(mb.playerId, el);
                else labelDomRefs.current.delete(mb.playerId);
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className="absolute will-change-transform flex flex-col items-center gap-0.5"
            >
              <div
                className={`px-2.5 py-0.5 rounded-lg border-2 shadow-lg flex items-center gap-1 whitespace-nowrap ${
                  isMe
                    ? 'bg-[#091848]/95 border-amber-300 text-white'
                    : 'bg-[#061238]/92 border-[#38BDF8]/80 text-white'
                }`}
              >
                {isHost && <Crown className="w-3 h-3 text-amber-300 shrink-0" />}
                <span className="font-display text-[11px] sm:text-xs font-extrabold tracking-wide max-w-[115px] truncate">
                  {mb.username}
                </span>
              </div>

              <span
                className={`px-2 py-0.5 rounded-md border font-display text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider shadow ${
                  mb.ready
                    ? 'bg-emerald-500 border-white text-[#052e16]'
                    : 'bg-slate-800/95 border-rose-400/80 text-rose-200'
                }`}
              >
                {mb.ready ? 'PRONTO' : 'NON PRONTO'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const LobbyLineup3D = React.memo(LobbyLineup3DInner);
