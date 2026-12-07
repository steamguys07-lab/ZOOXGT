import React, { useEffect, useMemo, useRef } from 'react';
import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { Crown, Trophy } from 'lucide-react';
import { BabylonCarRig, buildBabylonCarRig } from '../game/babylonCarRig.ts';
import { buildGarageStudioEnvironment } from '../game/babylonGarageStudio.ts';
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
  CarStandingEntry,
  DEFAULT_CAR_CONFIG,
  DEFAULT_SKIN,
  GraphicsQuality,
  PlayerSimState,
  getCarModelDef,
  normalizeCarConfig,
} from '../shared/types.ts';

interface PodiumCeremony3DProps {
  standings: CarStandingEntry[];
  players: PlayerSimState[];
  localPlayerId: string;
  quality?: GraphicsQuality;
}

interface PodiumSlot {
  rank: number;
  x: number;
  z: number;
  pedestalH: number;
  rotY: number;
  rimColor: string;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function getPodiumSlots(count: number, isNarrow: boolean): PodiumSlot[] {
  const dx = isNarrow ? 2.15 : 2.65;
  if (count <= 1) {
    return [{ rank: 1, x: 0, z: 0, pedestalH: 1.0, rotY: 0.22, rimColor: '#FACC15' }];
  }
  if (count === 2) {
    return [
      { rank: 1, x: -dx * 0.48, z: -0.22, pedestalH: 1.08, rotY: 0.16, rimColor: '#FACC15' },
      { rank: 2, x: dx * 0.5, z: 0.2, pedestalH: 0.65, rotY: -0.2, rimColor: '#E2E8F0' },
    ];
  }
  return [
    { rank: 1, x: 0, z: -0.35, pedestalH: 1.12, rotY: 0.08, rimColor: '#FACC15' },
    { rank: 2, x: -dx, z: 0.25, pedestalH: 0.7, rotY: 0.24, rimColor: '#E2E8F0' },
    { rank: 3, x: dx, z: 0.35, pedestalH: 0.42, rotY: -0.24, rimColor: '#F59E0B' },
  ];
}

interface ConfettiPiece {
  mesh: Mesh;
  baseX: number;
  baseZ: number;
  y: number;
  speedY: number;
  phase: number;
  spin: number;
}

const PodiumCeremony3DInner: React.FC<PodiumCeremony3DProps> = ({
  standings,
  players,
  localPlayerId,
  quality,
}) => {
  const effQuality = getEffectiveQuality(quality);
  const containerRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const topThree = useMemo(() => standings.slice(0, 3), [standings]);
  const topSignature = useMemo(
    () =>
      topThree
        .map((st) => {
          const pl = players.find((p) => p.playerId === st.playerId);
          const cfg = normalizeCarConfig(st.carConfig || pl?.carConfig || DEFAULT_CAR_CONFIG);
          const skin = st.skin || pl?.skin || DEFAULT_SKIN;
          return `${st.playerId}:${st.rank}:${cfg.modelId}:${cfg.bodyColor}:${cfg.wheelId}:${cfg.rimColor}:${cfg.spoilerId}:${cfg.decalId}:${skin.characterId}`;
        })
        .join('|'),
    [topThree, players],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container || topThree.length === 0) return;

    const isSoft = detectSoftwareGlCached();
    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => e.preventDefault();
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

    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    scene.skipPointerMovePicking = true;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    const isNarrow = w / h < 1.15;

    const slots = getPodiumSlots(topThree.length, isNarrow);
    const studio = buildGarageStudioEnvironment(scene, {
      floorRadius: 34,
      clearColor: new Color4(0.035, 0.11, 0.34, 1),
      pads: slots.map((s) => ({
        x: s.x,
        y: s.pedestalH,
        z: s.z,
        diameter: s.rank === 1 ? 3.2 : 2.75,
        rimColor: s.rimColor,
      })),
      enableShadows: false,
      quality: effQuality,
    });

    // Extra celebratory overhead spotlight
    const topSpot = new DirectionalLight('podium_spot', new Vector3(0.15, -0.95, -0.25), scene);
    topSpot.position = new Vector3(0, 12, 5);
    topSpot.intensity = 1.15;
    topSpot.diffuse = Color3.FromHexString('#FEF08A');

    const camera = new ArcRotateCamera(
      'podium_cam',
      Math.PI * 0.5,
      1.18,
      isNarrow ? 10.6 : 9.2,
      new Vector3(0, 1.0, 0),
      scene,
    );
    camera.fov = isNarrow ? 0.68 : 0.62;
    camera.attachControl(canvas, false);
    camera.panningSensibility = 0;
    camera.lowerBetaLimit = 0.88;
    camera.upperBetaLimit = 1.36;
    camera.lowerAlphaLimit = Math.PI * 0.3;
    camera.upperAlphaLimit = Math.PI * 0.7;
    camera.lowerRadiusLimit = 6.5;
    camera.upperRadiusLimit = 14.5;

    // Stepped 3D Pedestal Columns underneath each pad
    const disposables: Array<{ dispose: () => void }> = [];
    const columnMat = new PBRMaterial('podium_col_mat', scene);
    columnMat.albedoColor = Color3.FromHexString('#12369A');
    columnMat.metallic = 0.42;
    columnMat.roughness = 0.38;
    disposables.push(columnMat);

    const trimColors: Record<number, string> = {
      1: '#FACC15',
      2: '#CBD5E1',
      3: '#F59E0B',
    };

    slots.forEach((slot, idx) => {
      const colDia = slot.rank === 1 ? 3.28 : 2.86;
      const col = MeshBuilder.CreateCylinder(
        `podium_col_${idx}`,
        { diameter: colDia, height: slot.pedestalH, tessellation: 36 },
        scene,
      );
      col.position.set(slot.x, slot.pedestalH * 0.5 - 0.08, slot.z);
      col.material = columnMat;
      disposables.push(col);

      const bandMat = new StandardMaterial(`podium_band_m_${idx}`, scene);
      const hex = trimColors[slot.rank] || '#38BDF8';
      bandMat.diffuseColor = Color3.FromHexString(hex);
      bandMat.emissiveColor = Color3.FromHexString(hex).scale(0.55);
      bandMat.disableLighting = true;
      disposables.push(bandMat);

      const band = MeshBuilder.CreateTorus(
        `podium_band_${idx}`,
        { diameter: colDia + 0.06, thickness: 0.075, tessellation: 40 },
        scene,
      );
      band.position.set(slot.x, 0.06, slot.z);
      band.material = bandMat;
      disposables.push(band);
    });

    // Celebratory floating confetti particles
    const confettiPalette = ['#FACC15', '#38BDF8', '#22C55E', '#FFFFFF', '#F43F5E'];
    const confettiMats = confettiPalette.map((hex, i) => {
      const m = new StandardMaterial(`conf_m_${i}`, scene);
      m.diffuseColor = Color3.FromHexString(hex);
      m.emissiveColor = Color3.FromHexString(hex).scale(0.65);
      m.disableLighting = true;
      disposables.push(m);
      return m;
    });

    const confetti: ConfettiPiece[] = [];
    for (let i = 0; i < 34; i++) {
      const piece = MeshBuilder.CreateBox(
        `confetti_${i}`,
        { width: 0.14, height: 0.05, depth: 0.1 },
        scene,
      );
      piece.material = confettiMats[i % confettiMats.length];
      disposables.push(piece);
      const bx = (Math.random() - 0.5) * 10.5;
      const bz = (Math.random() - 0.5) * 4.8;
      const py = 0.5 + Math.random() * 5.2;
      confetti.push({
        mesh: piece,
        baseX: bx,
        baseZ: bz,
        y: py,
        speedY: 0.8 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        spin: 2.2 + Math.random() * 3.0,
      });
    }

    const wheelShMat = createCarContactShadowMaterial(scene, 'podium_sh_wheel_m', {
      variant: 'wheel',
      freeze: true,
    });
    const hoverShMat = createCarContactShadowMaterial(scene, 'podium_sh_hover_m', {
      variant: 'hover',
      freeze: true,
    });
    disposables.push(wheelShMat, hoverShMat);

    // Build real customized 3D cars + drivers for the top 3
    interface PodiumCarEntry {
      playerId: string;
      rig: BabylonCarRig;
      shadow: Mesh;
      modelId: CarModelId;
      carScale: number;
      slot: PodiumSlot;
    }
    const carEntries: PodiumCarEntry[] = topThree.map((st, idx) => {
      const slot = slots[idx] || slots[0];
      const pl = players.find((p) => p.playerId === st.playerId);
      const cfg = normalizeCarConfig(st.carConfig || pl?.carConfig || DEFAULT_CAR_CONFIG);
      const skin = st.skin || pl?.skin || DEFAULT_SKIN;
      const rig = buildBabylonCarRig(scene, cfg, skin, null, `podium_${st.playerId}_${idx}`, {
        lowDetail: effQuality === 'low',
        disableOutlines: effQuality !== 'high',
      });
      const carScale = slot.rank === 1 ? 0.78 : 0.72;
      rig.root.scaling.setAll(carScale);
      rig.root.position.set(slot.x, slot.pedestalH - 0.008, slot.z - 4.2);
      rig.root.rotation.y = slot.rotY;
      const shadow = createCarContactShadowMesh(
        scene,
        `podium_sh_${st.playerId}_${idx}`,
        cfg.modelId,
        cfg.modelId === 'hover_delorean' ? hoverShMat : wheelShMat,
        carScale,
      );
      shadow.position.set(slot.x, slot.pedestalH - 0.006, slot.z - 4.2);
      shadow.rotation.y = slot.rotY;
      disposables.push(shadow);
      return { playerId: st.playerId, rig, shadow, modelId: cfg.modelId, carScale, slot };
    });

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

      for (const entry of carEntries) {
        const el = labelRefs.current.get(entry.playerId);
        if (!el) continue;
        const anchor = new Vector3(
          entry.rig.root.position.x,
          entry.slot.pedestalH + 1.48,
          entry.slot.z,
        );
        const projected = Vector3.Project(anchor, Matrix.Identity(), transform, vp);
        if (projected.z < 0 || projected.z > 1) {
          el.style.opacity = '0';
        } else {
          const sx = projected.x * scaleX;
          const sy = projected.y * scaleY;
          el.style.opacity = '1';
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }
    };

    const step = () => {
      if (disposed || document.hidden) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.005, (now - last) / 1000));
      last = now;
      elapsed += dt;

      // Confetti drift
      for (const c of confetti) {
        c.y -= c.speedY * dt;
        if (c.y < 0.15) c.y = 5.4;
        c.mesh.position.set(
          c.baseX + Math.sin(elapsed * 1.8 + c.phase) * 0.45,
          c.y,
          c.baseZ + Math.cos(elapsed * 1.4 + c.phase) * 0.3,
        );
        c.mesh.rotation.y += c.spin * dt;
        c.mesh.rotation.x += c.spin * 0.7 * dt;
      }

      // Cars roll onto podium over 0.9s, then celebrate atop their pedestals
      const arriveT = Math.min(1, elapsed / 0.95);
      const easeOut = 1 - Math.pow(1 - arriveT, 3);
      for (const entry of carEntries) {
        const currentZ = entry.slot.z - 4.2 * (1 - easeOut);
        const bounce =
          arriveT >= 1 && entry.slot.rank === 1
            ? Math.abs(Math.sin(elapsed * 3.8)) * 0.035
            : 0;
        entry.rig.root.position.set(entry.slot.x, entry.slot.pedestalH - 0.008 + bounce, currentZ);
        entry.rig.root.rotation.y =
          entry.slot.rotY + Math.sin(elapsed * 0.8 + entry.slot.rank) * 0.08;
        entry.shadow.position.set(entry.slot.x, entry.slot.pedestalH - 0.006, currentZ);
        entry.shadow.rotation.y = entry.rig.root.rotation.y;
        entry.shadow.visibility = Math.max(0.74, 1 - bounce * 5);
        updateCarContactShadowSize(
          entry.shadow,
          entry.modelId,
          entry.carScale,
          1 + bounce * 1.4,
        );
        entry.rig.updateState({
          speed: arriveT < 1 ? 10 : 0,
          steer: Math.sin(elapsed * 1.5 + entry.slot.rank) * 0.14,
          drifting: false,
          turboTimer: entry.slot.rank === 1 ? 0.5 : 0,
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
        softTimer = window.setTimeout(tickSoft, 50);
      };
      softTimer = window.setTimeout(tickSoft, 16);
    } else {
      engine.runRenderLoop(step);
    }

    const onResize = () => {
      engine.resize();
      const nw = Math.max(1, container.clientWidth || window.innerWidth);
      const nh = Math.max(1, container.clientHeight || window.innerHeight);
      const narrow = nw / nh < 1.15;
      camera.radius = narrow ? 10.6 : 9.2;
      camera.fov = narrow ? 0.68 : 0.62;
    };
    window.addEventListener('resize', onResize);
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    ro?.observe(container);

    return () => {
      disposed = true;
      clearTimeout(softTimer);
      engine.stopRenderLoop();
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const e of carEntries) e.rig.dispose();
      for (const d of disposables) d.dispose();
      topSpot.dispose();
      studio.dispose();
      scene.dispose();
      engine.dispose();
      if (canvas.parentElement === container) container.removeChild(canvas);
    };
  }, [topSignature, effQuality]);

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden select-none">
      {/* Projected Top-3 Rank + Username + Car Name Badges */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        {topThree.map((st) => {
          const isMe = st.playerId === localPlayerId;
          const model = getCarModelDef(st.carModelId);
          const rankColors =
            st.rank === 1
              ? 'bg-amber-400 text-[#07153D] border-white'
              : st.rank === 2
                ? 'bg-slate-200 text-[#07153D] border-white'
                : 'bg-amber-600 text-white border-amber-200';
          return (
            <div
              key={st.playerId}
              ref={(el) => {
                if (el) labelRefs.current.set(st.playerId, el);
                else labelRefs.current.delete(st.playerId);
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className="absolute will-change-transform flex flex-col items-center"
            >
              <div
                className={`px-2 py-0.5 rounded-lg border-2 font-display text-[11px] sm:text-xs font-extrabold flex items-center gap-1 shadow-md mb-0.5 ${rankColors}`}
              >
                {st.rank === 1 ? (
                  <Crown className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Trophy className="w-3 h-3 shrink-0" />
                )}
                <span>{st.rank}°</span>
              </div>

              <div
                className={`px-2 py-0.5 rounded-lg border shadow-lg text-center whitespace-nowrap ${
                  isMe
                    ? 'bg-[#07153D]/95 border-amber-300 text-white'
                    : 'bg-[#07153D]/90 border-[#38BDF8]/80 text-white'
                }`}
              >
                <p className="font-display text-[10px] sm:text-[11px] font-extrabold leading-tight max-w-[110px] truncate">
                  {st.username} {isMe && <span className="text-amber-300">(Tu)</span>}
                </p>
                <p className="text-[9px] font-bold text-sky-200 leading-tight">
                  {model.name}
                  {st.finished && st.finishTimeMs ? ` · ${formatMs(st.finishTimeMs)}` : ''}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const PodiumCeremony3D = React.memo(PodiumCeremony3DInner);
