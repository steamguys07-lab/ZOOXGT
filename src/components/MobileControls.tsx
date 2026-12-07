import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Biohazard,
  Bomb,
  Crosshair,
  Crown,
  Droplet,
  EyeOff,
  Flame,
  Hand,
  LogOut,
  Magnet,
  OctagonAlert,
  Radio,
  Rocket,
  Shield,
  Sword,
  Wrench,
  Zap,
} from 'lucide-react';
import { GameEngine } from '../game/GameEngine.ts';
import { soundEngine } from '../game/audio.ts';
import {
  CAR_POWERUP_META,
  CarPowerupKind,
  ControlLayout,
  DriveControlStyle,
  GameMode,
  MatchSnapshot,
  WorldId,
} from '../shared/types.ts';
import { clampControlBounds, getResponsiveControlScale } from './ControlLayoutEditor.tsx';

interface MobileControlsProps {
  engineRef: React.RefObject<GameEngine | null>;
  controlScale: number;
  controlLayout: ControlLayout;
  driveControl?: DriveControlStyle;
  hudSnap?: MatchSnapshot | null;
  localPlayerId?: string;
  mode?: GameMode;
  worldId?: WorldId;
}

function renderPowerupIcon(kind: CarPowerupKind | null | undefined) {
  switch (kind) {
    case 'homing_missile':
      return <Rocket className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'triple_missile':
      return <Crosshair className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'leader_missile':
      return <Crown className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'bomb':
      return <Bomb className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'oil_slick':
      return <Droplet className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'mud_trap':
      return <Magnet className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'lightning':
      return <Zap className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'turbo':
      return <Flame className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'shockwave':
      return <Radio className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'wrench':
      return <Wrench className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    case 'shield':
      return <Shield className="w-5 h-5 sm:w-6 sm:h-6 stroke-[2.5]" />;
    default:
      return <Zap className="w-5 h-5 opacity-40" />;
  }
}

const MobileControlsInner: React.FC<MobileControlsProps> = ({
  engineRef,
  controlScale,
  controlLayout,
  driveControl = 'joystick',
  hudSnap,
  localPlayerId,
  mode,
  worldId,
}) => {
  const joyBaseRef = useRef<HTMLDivElement>(null);
  const joyPointerId = useRef<number | null>(null);
  const camPointerId = useRef<number | null>(null);
  const camLastPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const keysRef = useRef<Set<string>>(new Set());

  const lastJumpTapRef = useRef<number>(0);
  const rollTimeoutRef = useRef<number | null>(null);

  const gasHeldRef = useRef(false);
  const reverseHeldRef = useRef(false);
  const itemHeldRef = useRef(false);
  const item2HeldRef = useRef(false);
  const leftHeldRef = useRef(false);
  const rightHeldRef = useRef(false);
  const leftPointerId = useRef<number | null>(null);
  const rightPointerId = useRef<number | null>(null);
  const gasPointerId = useRef<number | null>(null);
  const reversePointerId = useRef<number | null>(null);
  const itemPointerId = useRef<number | null>(null);
  const item2PointerId = useRef<number | null>(null);

  const [knobPos, setKnobPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [leftHeld, setLeftHeld] = useState(false);
  const [rightHeld, setRightHeld] = useState(false);
  const [grabActive, setGrabActive] = useState(false);
  const [infectHeld, setInfectHeld] = useState(false);
  const [knifeHeld, setKnifeHeld] = useState(false);
  const [interactHeld, setInteractHeld] = useState(false);
  const [captureHeld, setCaptureHeld] = useState(false);
  const [hideHeld, setHideHeld] = useState(false);
  const [exitHideHeld, setExitHideHeld] = useState(false);
  const [gasHeld, setGasHeld] = useState(false);
  const [reverseHeld, setReverseHeld] = useState(false);
  const [itemHeld, setItemHeld] = useState(false);
  const [item2Held, setItem2Held] = useState(false);

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 800,
    h: typeof window !== 'undefined' ? window.innerHeight : 450,
  }));

  const carChaos = hudSnap?.carChaos;
  const isCarChaos =
    Boolean(carChaos) ||
    worldId === 'circuit' ||
    mode === 'carchaos' ||
    mode === 'solo_no_bots' ||
    mode === 'carchaos4' ||
    mode === 'carchaos6' ||
    mode === 'carchaos8';
  const infection = !isCarChaos ? hudSnap?.infection : undefined;
  const isInfection = Boolean(infection);
  const hideSeek = !isCarChaos ? hudSnap?.hideSeek : undefined;
  const isHideSeek = Boolean(hideSeek);
  const isTopDown = isInfection || isHideSeek;

  const localPlayer =
    hudSnap?.players.find((p) => p.playerId === localPlayerId) || hudSnap?.players[0];
  const isAlive = localPlayer?.alive !== false;
  const localRole = localPlayer?.role;
  const hsRole = localPlayer?.hsRole;
  const isHidden = Boolean(localPlayer?.hiddenSpotId);
  const canMove = isCarChaos
    ? (localPlayer?.carDestroyedTimer ?? 0) <= 0 && !localPlayer?.carEliminated
    : isAlive && !isHidden;

  const controlsContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => {
      const rect = controlsContainerRef.current?.getBoundingClientRect();
      setViewport({
        w: rect?.width || window.innerWidth,
        h: rect?.height || window.innerHeight,
      });
    };
    onResize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  useEffect(() => {
    const resetAllInputs = () => {
      keysRef.current.clear();
      joyPointerId.current = null;
      camPointerId.current = null;
      leftPointerId.current = null;
      rightPointerId.current = null;
      gasPointerId.current = null;
      reversePointerId.current = null;
      itemPointerId.current = null;
      item2PointerId.current = null;
      leftHeldRef.current = false;
      rightHeldRef.current = false;
      gasHeldRef.current = false;
      reverseHeldRef.current = false;
      itemHeldRef.current = false;
      item2HeldRef.current = false;
      setKnobPos({ x: 0, y: 0 });
      setLeftHeld(false);
      setRightHeld(false);
      setGasHeld(false);
      setReverseHeld(false);
      setItemHeld(false);
      setItem2Held(false);
      if (engineRef.current) {
        engineRef.current.input.moveX = 0;
        engineRef.current.input.moveZ = 0;
        engineRef.current.input.useItem = false;
        engineRef.current.input.useItem2 = false;
      }
    };

    if (!canMove) {
      resetAllInputs();
    }

    const onBlur = () => resetAllInputs();
    const onVisibility = () => {
      if (document.hidden) resetAllInputs();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [canMove, engineRef]);

  const triggerDiveRoll = () => {
    const eng = engineRef.current;
    if (!eng || isTopDown || isCarChaos) return;
    eng.input.roll = true;
    if (rollTimeoutRef.current !== null) {
      window.clearTimeout(rollTimeoutRef.current);
    }
    rollTimeoutRef.current = window.setTimeout(() => {
      if (engineRef.current) {
        engineRef.current.input.roll = false;
      }
    }, 180);
  };

  useEffect(() => {
    const syncKeys = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const ks = keysRef.current;
      let mx = 0;
      let mz = 0;
      if (canMove) {
        if (ks.has('KeyA') || ks.has('ArrowLeft') || (isCarChaos && leftHeldRef.current)) mx -= 1;
        if (ks.has('KeyD') || ks.has('ArrowRight') || (isCarChaos && rightHeldRef.current)) mx += 1;
        if (ks.has('KeyW') || ks.has('ArrowUp')) mz -= 1;
        if (ks.has('KeyS') || ks.has('ArrowDown')) mz += 1;
      }
      if (isHideSeek || isCarChaos) {
        eng.input.cameraYaw = 0;
      }
      if (joyPointerId.current === null || !canMove || (isCarChaos && driveControl === 'arrows')) {
        eng.input.moveX = Math.max(-1, Math.min(1, mx));
        if (isCarChaos) {
          eng.input.moveZ = !canMove
            ? 0
            : reverseHeldRef.current
              ? 1
              : gasHeldRef.current
                ? -1
                : mz;
        } else {
          eng.input.moveZ = mz;
        }
      } else if (isCarChaos) {
        if (reverseHeldRef.current) eng.input.moveZ = 1;
        else if (gasHeldRef.current) eng.input.moveZ = -1;
      }

      eng.input.jump = !isTopDown && !isCarChaos && ks.has('Space');
      eng.input.grab = !isTopDown && !isCarChaos && (ks.has('KeyF') || grabActive);

      const actionKey = ks.has('KeyF') || ks.has('KeyQ');
      eng.input.infect = (isInfection && localRole === 'infected' && actionKey) || infectHeld;
      eng.input.knife = (isInfection && localRole === 'survivor' && actionKey) || knifeHeld;
      eng.input.interact = ks.has('KeyE') || interactHeld;

      eng.input.capture = (isHideSeek && hsRole === 'seeker' && actionKey) || captureHeld;
      eng.input.hide =
        (isHideSeek && hsRole === 'hider' && !isHidden && (ks.has('KeyE') || ks.has('KeyF'))) ||
        hideHeld;
      eng.input.exitHide =
        (isHideSeek &&
          hsRole === 'hider' &&
          isHidden &&
          (ks.has('KeyE') || ks.has('Space') || ks.has('KeyF'))) ||
        exitHideHeld;

      eng.input.drift = false;
      eng.input.useItem =
        isCarChaos &&
        (ks.has('KeyF') || ks.has('KeyE') || ks.has('Space') || itemHeldRef.current);
      eng.input.useItem2 =
        isCarChaos &&
        (ks.has('KeyG') || ks.has('KeyX') || item2HeldRef.current);

      if (isCarChaos) {
        const rotL = ks.has('KeyQ');
        const rotR = ks.has('KeyC');
        eng.carCamOrbitKeyDir = rotL === rotR ? 0 : rotL ? 1 : -1;
        if (ks.has('KeyR') || ks.has('KeyV')) {
          eng.resetCarCamera();
        }
      } else {
        eng.carCamOrbitKeyDir = 0;
      }

      if (!isTopDown && !isCarChaos && (ks.has('ShiftLeft') || ks.has('ShiftRight'))) {
        eng.input.roll = true;
      } else if (rollTimeoutRef.current === null) {
        eng.input.roll = false;
      }
    };

    syncKeys();

    const onKeyDown = (e: KeyboardEvent) => {
      soundEngine.unlock();
      if (e.code === 'Space' && !e.repeat && !isTopDown && !isCarChaos) {
        const now = performance.now();
        if (now - lastJumpTapRef.current <= 280) {
          triggerDiveRoll();
          lastJumpTapRef.current = 0;
        } else {
          lastJumpTapRef.current = now;
        }
      }
      keysRef.current.add(e.code);
      syncKeys();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      syncKeys();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (rollTimeoutRef.current !== null) {
        window.clearTimeout(rollTimeoutRef.current);
      }
    };
  }, [
    engineRef,
    grabActive,
    infectHeld,
    knifeHeld,
    interactHeld,
    captureHeld,
    hideHeld,
    exitHideHeld,
    gasHeld,
    reverseHeld,
    leftHeld,
    rightHeld,
    itemHeld,
    item2Held,
    isInfection,
    isHideSeek,
    isCarChaos,
    driveControl,
    isTopDown,
    localRole,
    hsRole,
    isHidden,
    canMove,
  ]);

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyBaseRef.current;
    const eng = engineRef.current;
    if (!el || !eng || !canMove) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = Math.max(18, rect.width * 0.42);

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    const safeScale = Math.max(
      0.5,
      getResponsiveControlScale(controlScale, viewport.w, viewport.h),
    );
    setKnobPos({ x: dx / safeScale, y: dy / safeScale });
    eng.input.moveX = dx / maxR;
    if (isCarChaos) {
      const nx = dx / maxR;
      const ny = dy / maxR;
      eng.input.moveZ = reverseHeldRef.current
        ? 1
        : gasHeldRef.current
          ? -1
          : Math.abs(ny) >= 0.72 && Math.abs(ny) > Math.abs(nx) * 1.35
            ? ny
            : 0;
    } else {
      eng.input.moveZ = dy / maxR;
    }
  };

  const releaseLeft = () => {
    leftPointerId.current = null;
    leftHeldRef.current = false;
    setLeftHeld(false);
    if (engineRef.current) {
      engineRef.current.input.moveX = rightHeldRef.current ? 1 : 0;
    }
  };

  const releaseRight = () => {
    rightPointerId.current = null;
    rightHeldRef.current = false;
    setRightHeld(false);
    if (engineRef.current) {
      engineRef.current.input.moveX = leftHeldRef.current ? -1 : 0;
    }
  };

  const releaseGas = () => {
    gasPointerId.current = null;
    gasHeldRef.current = false;
    setGasHeld(false);
    if (engineRef.current) {
      engineRef.current.input.moveZ = reverseHeldRef.current ? 1 : 0;
    }
  };

  const releaseReverse = () => {
    reversePointerId.current = null;
    reverseHeldRef.current = false;
    setReverseHeld(false);
    if (engineRef.current) {
      engineRef.current.input.moveZ = gasHeldRef.current ? -1 : 0;
    }
  };

  const releaseItem = () => {
    itemPointerId.current = null;
    itemHeldRef.current = false;
    setItemHeld(false);
    if (engineRef.current) engineRef.current.input.useItem = false;
  };

  const releaseItem2 = () => {
    item2PointerId.current = null;
    item2HeldRef.current = false;
    setItem2Held(false);
    if (engineRef.current) engineRef.current.input.useItem2 = false;
  };

  const releaseJoy = () => {
    joyPointerId.current = null;
    setKnobPos({ x: 0, y: 0 });
    if (engineRef.current) {
      engineRef.current.input.moveX = 0;
      engineRef.current.input.moveZ = isCarChaos
        ? reverseHeldRef.current
          ? 1
          : gasHeldRef.current
            ? -1
            : 0
        : 0;
    }
  };

  useEffect(() => {
    const onGlobalPointerDone = (e: PointerEvent) => {
      const pid = e.pointerId;
      if (joyPointerId.current === pid) releaseJoy();
      if (camPointerId.current === pid) camPointerId.current = null;
      if (leftPointerId.current === pid) releaseLeft();
      if (rightPointerId.current === pid) releaseRight();
      if (gasPointerId.current === pid) releaseGas();
      if (reversePointerId.current === pid) releaseReverse();
      if (itemPointerId.current === pid) releaseItem();
      if (item2PointerId.current === pid) releaseItem2();
    };
    window.addEventListener('pointerup', onGlobalPointerDone, { passive: true });
    window.addEventListener('pointercancel', onGlobalPointerDone, { passive: true });
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerDone);
      window.removeEventListener('pointercancel', onGlobalPointerDone);
    };
  });

  const onJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canMove) return;
    e.stopPropagation();
    soundEngine.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic
    }
    joyPointerId.current = e.pointerId;
    updateJoystick(e.clientX, e.clientY);
  };

  const onJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateJoystick(e.clientX, e.clientY);
  };

  const onJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== null && joyPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    releaseJoy();
  };

  const onCamDown = (e: React.PointerEvent<HTMLDivElement>) => {
    soundEngine.unlock();
    if (isHideSeek) return;
    if (camPointerId.current !== null) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    camPointerId.current = e.pointerId;
    camLastPos.current = { x: e.clientX, y: e.clientY };
  };

  const onCamMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isHideSeek) return;
    if (camPointerId.current !== e.pointerId || !engineRef.current) return;
    const dx = e.clientX - camLastPos.current.x;
    const dy = e.clientY - camLastPos.current.y;
    camLastPos.current = { x: e.clientX, y: e.clientY };
    if (isCarChaos) {
      engineRef.current.carCamUserYaw -= dx * 0.0068;
      engineRef.current.carCamUserPitch = Math.min(
        0.45,
        Math.max(-0.22, engineRef.current.carCamUserPitch + dy * 0.0042),
      );
      return;
    }
    engineRef.current.input.cameraYaw -= dx * 0.0065;
    engineRef.current.cameraPitch = isTopDown
      ? Math.min(1.24, Math.max(0.75, engineRef.current.cameraPitch + dy * 0.004))
      : Math.min(0.95, Math.max(0.14, engineRef.current.cameraPitch + dy * 0.0045));
  };

  const onCamUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (camPointerId.current === e.pointerId) {
      camPointerId.current = null;
    }
  };

  const onJumpDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    soundEngine.unlock();
    const eng = engineRef.current;
    if (!eng || isTopDown || isCarChaos) return;

    const now = performance.now();
    if (now - lastJumpTapRef.current <= 280) {
      triggerDiveRoll();
      lastJumpTapRef.current = 0;
    } else {
      lastJumpTapRef.current = now;
    }
    eng.input.jump = true;
  };

  const onJumpUp = () => {
    if (engineRef.current) {
      engineRef.current.input.jump = false;
    }
  };

  const onGrabDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    soundEngine.unlock();
    setGrabActive(true);
    if (engineRef.current) {
      engineRef.current.input.grab = true;
    }
  };

  const onGrabUp = () => {
    setGrabActive(false);
    if (engineRef.current) {
      engineRef.current.input.grab = false;
    }
  };

  const effScale = getResponsiveControlScale(controlScale, viewport.w, viewport.h);
  const joyHalfW = Math.round((driveControl === 'arrows' ? 70 : 52) * effScale);
  const joyHalfH = Math.round((driveControl === 'arrows' ? 32 : 52) * effScale);
  const powerupHalfW = Math.round(72 * effScale);
  const powerupHalfH = Math.round(36 * effScale);
  const grabHalf = Math.round(32 * effScale);
  const jumpHalf = Math.round(42 * effScale);

  const joyPos = clampControlBounds(
    controlLayout.joystick,
    joyHalfW,
    joyHalfH,
    viewport.w,
    viewport.h,
  );
  const rawPowerup = controlLayout.powerup || {
    x: joyPos.x,
    y: Math.max(0.28, joyPos.y - 0.28),
  };
  const powerupPos = clampControlBounds(
    rawPowerup,
    powerupHalfW,
    powerupHalfH,
    viewport.w,
    viewport.h,
  );
  const grabPos = clampControlBounds(
    controlLayout.grab,
    grabHalf,
    grabHalf,
    viewport.w,
    viewport.h,
  );
  const jumpPos = clampControlBounds(
    controlLayout.jump,
    jumpHalf,
    jumpHalf,
    viewport.w,
    viewport.h,
  );

  const infectCooldown = localPlayer?.infectCooldown ?? 0;
  const infectProgress = localPlayer?.infectChannelProgress ?? 0;
  const canInfectNow = Boolean(infection?.canInfectTarget) && infectCooldown <= 0;

  const knifeCooldown = localPlayer?.knifeCooldown ?? 0;
  const canKnifeNow = Boolean(infection?.canKnifeTarget) && knifeCooldown <= 0;

  const nearbyDev = infection?.nearbyDevice;
  const interactProgress = localPlayer?.interactProgress ?? 0;

  const captureCooldown = localPlayer?.captureCooldown ?? 0;
  const canCaptureNow =
    Boolean(hideSeek?.phase === 'hunting' && hideSeek?.canCaptureTarget) && captureCooldown <= 0;
  const nearbySpot = hideSeek?.nearbyHidingSpot;

  const heldItem = localPlayer?.carHeldItem;
  const heldMeta = heldItem ? CAR_POWERUP_META[heldItem] : null;
  const heldItem2 = localPlayer?.carHeldItem2;
  const heldMeta2 = heldItem2 ? CAR_POWERUP_META[heldItem2] : null;

  useEffect(() => {
    if (!heldItem && (itemHeldRef.current || itemPointerId.current !== null)) {
      itemPointerId.current = null;
      itemHeldRef.current = false;
      setItemHeld(false);
      if (engineRef.current) engineRef.current.input.useItem = false;
    }
  }, [heldItem, engineRef]);

  useEffect(() => {
    if (!heldItem2 && (item2HeldRef.current || item2PointerId.current !== null)) {
      item2PointerId.current = null;
      item2HeldRef.current = false;
      setItem2Held(false);
      if (engineRef.current) engineRef.current.input.useItem2 = false;
    }
  }, [heldItem2, engineRef]);

  return (
    <div
      ref={controlsContainerRef}
      className="pointer-events-none absolute inset-0 z-20 select-none overflow-hidden touch-none"
    >
      {/* Camera touch orbit zone */}
      <div
        className="pointer-events-auto absolute inset-0 touch-none"
        onPointerDown={onCamDown}
        onPointerMove={onCamMove}
        onPointerUp={onCamUp}
        onPointerCancel={onCamUp}
        onLostPointerCapture={onCamUp}
      />

      {/* Customizable Virtual Steering: Joystick OR Dual Left/Right Arrows */}
      {canMove && (
        <div
          style={{
            left: `${joyPos.x * 100}%`,
            top: `${joyPos.y * 100}%`,
            transform: `translate(-50%, -50%) scale(${effScale})`,
          }}
          className="pointer-events-auto absolute origin-center"
        >
          {isCarChaos && driveControl === 'arrows' ? (
            <div className="flex items-center gap-3 touch-none">
              <button
                type="button"
                aria-label="Sterza a Sinistra"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.unlock();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore if synthetic
                  }
                  leftPointerId.current = e.pointerId;
                  leftHeldRef.current = true;
                  setLeftHeld(true);
                  if (engineRef.current) {
                    engineRef.current.input.moveX = rightHeldRef.current ? 0 : -1;
                  }
                }}
                onPointerUp={(e) => {
                  if (leftPointerId.current !== null && leftPointerId.current !== e.pointerId) return;
                  releaseLeft();
                }}
                onPointerCancel={(e) => {
                  if (leftPointerId.current !== null && leftPointerId.current !== e.pointerId) return;
                  releaseLeft();
                }}
                onLostPointerCapture={(e) => {
                  if (leftPointerId.current !== null && leftPointerId.current !== e.pointerId) return;
                  releaseLeft();
                }}
                className={`w-16 h-16 rounded-2xl border-[3px] border-black flex items-center justify-center touch-none transition-transform active:scale-95 shadow-[0_3px_0_rgba(0,0,0,0.65)] ${
                  leftHeld
                    ? 'bg-white/30 ring-2 ring-white text-white'
                    : 'bg-white/10 backdrop-blur-[1px] text-white'
                }`}
              >
                <ArrowLeft className="w-8 h-8 stroke-[3.2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
              </button>

              <button
                type="button"
                aria-label="Sterza a Destra"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.unlock();
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore if synthetic
                  }
                  rightPointerId.current = e.pointerId;
                  rightHeldRef.current = true;
                  setRightHeld(true);
                  if (engineRef.current) {
                    engineRef.current.input.moveX = leftHeldRef.current ? 0 : 1;
                  }
                }}
                onPointerUp={(e) => {
                  if (rightPointerId.current !== null && rightPointerId.current !== e.pointerId) return;
                  releaseRight();
                }}
                onPointerCancel={(e) => {
                  if (rightPointerId.current !== null && rightPointerId.current !== e.pointerId) return;
                  releaseRight();
                }}
                onLostPointerCapture={(e) => {
                  if (rightPointerId.current !== null && rightPointerId.current !== e.pointerId) return;
                  releaseRight();
                }}
                className={`w-16 h-16 rounded-2xl border-[3px] border-black flex items-center justify-center touch-none transition-transform active:scale-95 shadow-[0_3px_0_rgba(0,0,0,0.65)] ${
                  rightHeld
                    ? 'bg-white/30 ring-2 ring-white text-white'
                    : 'bg-white/10 backdrop-blur-[1px] text-white'
                }`}
              >
                <ArrowRight className="w-8 h-8 stroke-[3.2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
              </button>
            </div>
          ) : (
            <div
              ref={joyBaseRef}
              onPointerDown={onJoyDown}
              onPointerMove={onJoyMove}
              onPointerUp={onJoyUp}
              onPointerCancel={onJoyUp}
              onLostPointerCapture={onJoyUp}
              className="relative w-26 h-26 rounded-full bg-white/25 border-[2.5px] border-[#07153D] flex items-center justify-center touch-none shadow-[0_4px_0_#07153D]"
            >
              <div className="w-11 h-11 rounded-full border-2 border-dashed border-[#07153D]/45" />
              <div
                className="absolute w-11 h-11 rounded-full bg-sky-400 border-[2.5px] border-[#07153D] shadow-[0_3px_0_#07153D]"
                style={{
                  transform: `translate(${knobPos.x}px, ${knobPos.y}px)`,
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* CAR CHAOS DRIVING CONTROLS (Gas, Freno, Oggetto — NO Derapa) */}
      {isCarChaos && canMove && (
        <>
          {/* USA OGGETTI / DUAL POWERUP BUTTONS (Slot 1 + Slot 2 side-by-side) */}
          <div
            style={{
              left: `${powerupPos.x * 100}%`,
              top: `${powerupPos.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${effScale})`,
            }}
            className="pointer-events-auto absolute origin-center flex items-center gap-2 touch-none"
          >
            <button
              type="button"
              aria-label="Usa Oggetto 1"
              disabled={!heldItem}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                itemPointerId.current = e.pointerId;
                itemHeldRef.current = true;
                setItemHeld(true);
                if (engineRef.current) engineRef.current.input.useItem = true;
              }}
              onPointerUp={(e) => {
                if (itemPointerId.current !== null && itemPointerId.current !== e.pointerId) return;
                releaseItem();
              }}
              onPointerCancel={(e) => {
                if (itemPointerId.current !== null && itemPointerId.current !== e.pointerId) return;
                releaseItem();
              }}
              onLostPointerCapture={(e) => {
                if (itemPointerId.current !== null && itemPointerId.current !== e.pointerId) return;
                releaseItem();
              }}
              style={{ backgroundColor: heldMeta ? heldMeta.color : undefined }}
              className={`game-btn w-16 h-16 rounded-2xl font-display font-extrabold text-[9.5px] uppercase text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ${
                heldMeta
                  ? `text-white ring-2 ring-amber-200 ${itemHeld ? 'scale-95' : 'animate-pulse'}`
                  : 'bg-[#06133A]/80 text-white/55 opacity-70'
              }`}
            >
              {renderPowerupIcon(heldItem)}
              <span className="leading-none truncate max-w-[58px]">
                {heldMeta ? heldMeta.short : 'Slot 1'}
              </span>
            </button>

            <button
              type="button"
              aria-label="Usa Oggetto 2"
              disabled={!heldItem2}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
                item2PointerId.current = e.pointerId;
                item2HeldRef.current = true;
                setItem2Held(true);
                if (engineRef.current) engineRef.current.input.useItem2 = true;
              }}
              onPointerUp={(e) => {
                if (item2PointerId.current !== null && item2PointerId.current !== e.pointerId) return;
                releaseItem2();
              }}
              onPointerCancel={(e) => {
                if (item2PointerId.current !== null && item2PointerId.current !== e.pointerId) return;
                releaseItem2();
              }}
              onLostPointerCapture={(e) => {
                if (item2PointerId.current !== null && item2PointerId.current !== e.pointerId) return;
                releaseItem2();
              }}
              style={{ backgroundColor: heldMeta2 ? heldMeta2.color : undefined }}
              className={`game-btn w-16 h-16 rounded-2xl font-display font-extrabold text-[9.5px] uppercase text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ${
                heldMeta2
                  ? `text-white ring-2 ring-amber-200 ${item2Held ? 'scale-95' : 'animate-pulse'}`
                  : 'bg-[#06133A]/80 text-white/55 opacity-70'
              }`}
            >
              {renderPowerupIcon(heldItem2)}
              <span className="leading-none truncate max-w-[58px]">
                {heldMeta2 ? heldMeta2.short : 'Slot 2'}
              </span>
            </button>
          </div>

          {/* FRENO / RETROMARCIA Button */}
          <button
            type="button"
            aria-label="Freno e Retromarcia"
            onPointerDown={(e) => {
              e.stopPropagation();
              soundEngine.unlock();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              reversePointerId.current = e.pointerId;
              reverseHeldRef.current = true;
              setReverseHeld(true);
              if (engineRef.current) engineRef.current.input.moveZ = 1;
            }}
            onPointerUp={(e) => {
              if (reversePointerId.current !== null && reversePointerId.current !== e.pointerId) return;
              releaseReverse();
            }}
            onPointerCancel={(e) => {
              if (reversePointerId.current !== null && reversePointerId.current !== e.pointerId) return;
              releaseReverse();
            }}
            onLostPointerCapture={(e) => {
              if (reversePointerId.current !== null && reversePointerId.current !== e.pointerId) return;
              releaseReverse();
            }}
            style={{
              left: `${grabPos.x * 100}%`,
              top: `${grabPos.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${effScale})`,
            }}
            className={`pointer-events-auto absolute origin-center w-16 h-16 rounded-full border-[3px] border-black font-display font-extrabold text-[10px] uppercase text-white flex flex-col items-center justify-center touch-none transition-transform active:scale-95 shadow-[0_3px_0_rgba(0,0,0,0.65)] ${
              reverseHeld ? 'bg-white/30 ring-2 ring-white' : 'bg-white/10 backdrop-blur-[1px]'
            }`}
          >
            <OctagonAlert className="w-5 h-5 stroke-[2.8] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" />
            <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">Freno</span>
          </button>

          {/* GAS / ACCELERA Pedal Button */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              soundEngine.unlock();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              gasPointerId.current = e.pointerId;
              gasHeldRef.current = true;
              setGasHeld(true);
              if (engineRef.current) {
                engineRef.current.input.moveZ = reverseHeldRef.current ? 1 : -1;
              }
            }}
            onPointerUp={(e) => {
              if (gasPointerId.current !== null && gasPointerId.current !== e.pointerId) return;
              releaseGas();
            }}
            onPointerCancel={(e) => {
              if (gasPointerId.current !== null && gasPointerId.current !== e.pointerId) return;
              releaseGas();
            }}
            onLostPointerCapture={(e) => {
              if (gasPointerId.current !== null && gasPointerId.current !== e.pointerId) return;
              releaseGas();
            }}
            style={{
              left: `${jumpPos.x * 100}%`,
              top: `${jumpPos.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${effScale})`,
            }}
            className={`pointer-events-auto absolute origin-center w-21 h-21 rounded-full border-[3px] border-black font-display font-extrabold text-white flex flex-col items-center justify-center touch-none transition-transform active:scale-95 shadow-[0_3px_0_rgba(0,0,0,0.65)] ${
              gasHeld ? 'bg-white/30 ring-2 ring-white' : 'bg-white/10 backdrop-blur-[1px]'
            }`}
          >
            <ArrowUp className="w-7 h-7 stroke-[3.2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]" />
            <span className="text-xs tracking-wide leading-none uppercase drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">Gas</span>
          </button>
        </>
      )}

      {/* Classic Parkour Buttons */}
      {!isTopDown && !isCarChaos && (
        <>
          <button
            type="button"
            onPointerDown={onGrabDown}
            onPointerUp={onGrabUp}
            onPointerLeave={onGrabUp}
            onPointerCancel={onGrabUp}
            style={{
              left: `${grabPos.x * 100}%`,
              top: `${grabPos.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${effScale})`,
            }}
            className={`pointer-events-auto absolute origin-center game-btn w-16 h-16 rounded-full font-display font-extrabold text-[10px] uppercase text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ${
              grabActive ? 'game-btn-green' : 'game-btn-cyan'
            }`}
          >
            <Hand className="w-5 h-5 stroke-[2.8]" />
            <span>Afferra</span>
          </button>

          <button
            type="button"
            onPointerDown={onJumpDown}
            onPointerUp={onJumpUp}
            onPointerLeave={onJumpUp}
            onPointerCancel={onJumpUp}
            style={{
              left: `${jumpPos.x * 100}%`,
              top: `${jumpPos.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${effScale})`,
            }}
            className="pointer-events-auto absolute origin-center game-btn game-btn-yellow w-21 h-21 rounded-full font-display font-extrabold text-stroke-sm flex flex-col items-center justify-center touch-none"
          >
            <ArrowUp className="w-7 h-7 stroke-[3.2]" />
            <span className="text-xs tracking-wide leading-none">Salta</span>
          </button>
        </>
      )}

      {/* HIDE & SEEK BUTTONS (Role-Separated) */}
      {isHideSeek && isAlive && (
        <>
          {/* CATTURA Button — EXCLUSIVELY visible to Seeker */}
          {hsRole === 'seeker' && (
            <button
              type="button"
              disabled={!canCaptureNow}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setCaptureHeld(true);
              }}
              onPointerUp={() => setCaptureHeld(false)}
              onPointerLeave={() => setCaptureHeld(false)}
              onPointerCancel={() => setCaptureHeld(false)}
              style={{
                left: `${jumpPos.x * 100}%`,
                top: `${jumpPos.y * 100}%`,
                transform: `translate(-50%, -50%) scale(${effScale})`,
              }}
              className={`pointer-events-auto absolute origin-center game-btn w-22 h-22 rounded-full font-display font-extrabold text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ${
                canCaptureNow
                  ? 'game-btn-red ring-2 ring-rose-300'
                  : 'bg-[#06133A]/85 text-white/60 opacity-65'
              }`}
            >
              <Crosshair className="w-7 h-7 stroke-[2.6]" />
              <span className="text-[11px] leading-none uppercase">
                {hideSeek?.phase === 'hiding'
                  ? 'Attendi'
                  : captureCooldown > 0
                    ? `${Math.ceil(captureCooldown)}s`
                    : 'Cattura'}
              </span>
            </button>
          )}

          {/* ESCI Button — Visible to Hider when concealed inside a hiding spot */}
          {hsRole === 'hider' && isHidden && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setExitHideHeld(true);
              }}
              onPointerUp={() => setExitHideHeld(false)}
              onPointerLeave={() => setExitHideHeld(false)}
              onPointerCancel={() => setExitHideHeld(false)}
              style={{
                left: `${jumpPos.x * 100}%`,
                top: `${jumpPos.y * 100}%`,
                transform: `translate(-50%, -50%) scale(${effScale})`,
              }}
              className="pointer-events-auto absolute origin-center game-btn game-btn-yellow w-22 h-22 rounded-full font-display font-extrabold text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ring-2 ring-amber-200"
            >
              <LogOut className="w-7 h-7 stroke-[2.6]" />
              <span className="text-[11px] leading-none uppercase">Esci</span>
            </button>
          )}

          {/* NASCONDITI Button — Visible to Hider near an interactive hiding spot */}
          {hsRole === 'hider' && !isHidden && nearbySpot && (
            <button
              type="button"
              disabled={nearbySpot.occupied || nearbySpot.cooldown > 0}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setHideHeld(true);
              }}
              onPointerUp={() => setHideHeld(false)}
              onPointerLeave={() => setHideHeld(false)}
              onPointerCancel={() => setHideHeld(false)}
              style={{
                left: `${jumpPos.x * 100}%`,
                top: `${jumpPos.y * 100}%`,
                transform: `translate(-50%, -50%) scale(${effScale})`,
              }}
              className={`pointer-events-auto absolute origin-center game-btn min-w-[116px] px-3.5 py-2.5 rounded-2xl font-display font-extrabold text-[11px] uppercase text-stroke-sm flex flex-col items-center justify-center gap-1 touch-none ${
                nearbySpot.occupied || nearbySpot.cooldown > 0
                  ? 'bg-[#06133A]/85 text-white/60 opacity-65'
                  : 'game-btn-blue ring-2 ring-sky-300'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <EyeOff className="w-4 h-4 stroke-[2.6]" />
                <span className="whitespace-nowrap">
                  {nearbySpot.occupied
                    ? 'Occupato'
                    : nearbySpot.cooldown > 0
                      ? `${nearbySpot.cooldown}s`
                      : 'Nasconditi'}
                </span>
              </div>
              <span className="text-[9px] text-amber-200 max-w-[125px] truncate leading-none">
                {nearbySpot.label}
              </span>
            </button>
          )}
        </>
      )}

      {/* INFECTION MODE BUTTONS (Role-Separated & Privacy-Safe) */}
      {isInfection && isAlive && (
        <>
          {/* Contextual Map Interaction Button (only when standing next to a station/objective) */}
          {nearbyDev && (
            <button
              type="button"
              disabled={nearbyDev.cooldown > 0}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setInteractHeld(true);
              }}
              onPointerUp={() => setInteractHeld(false)}
              onPointerLeave={() => setInteractHeld(false)}
              onPointerCancel={() => setInteractHeld(false)}
              style={{
                left: `${grabPos.x * 100}%`,
                top: `${Math.max(0.56, grabPos.y - 0.14) * 100}%`,
                transform: `translate(-50%, -50%) scale(${effScale})`,
              }}
              className="pointer-events-auto absolute origin-center game-btn game-btn-blue min-w-[116px] px-3.5 py-2.5 rounded-2xl font-display font-extrabold text-[11px] uppercase text-stroke-sm flex flex-col items-center justify-center gap-1 touch-none disabled:opacity-55"
            >
              <div className="flex items-center gap-1.5">
                <Wrench className="w-4 h-4 stroke-[2.6]" />
                <span className="whitespace-nowrap">
                  {nearbyDev.cooldown > 0 ? `${nearbyDev.cooldown}s` : 'Interagisci'}
                </span>
              </div>
              <span className="text-[9px] text-amber-200 max-w-[120px] truncate leading-none">
                {nearbyDev.label}
              </span>
              {interactProgress > 0 && (
                <div className="w-full h-1.5 rounded-full bg-black/50 overflow-hidden mt-0.5">
                  <div
                    className="h-full bg-emerald-400"
                    style={{ width: `${Math.round(interactProgress * 100)}%` }}
                  />
                </div>
              )}
            </button>
          )}

          {/* CONTAGIA Button — EXCLUSIVELY visible to Infected */}
          {localRole === 'infected' && (
            <button
              type="button"
              disabled={!canInfectNow && infectProgress <= 0}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setInfectHeld(true);
              }}
              onPointerUp={() => setInfectHeld(false)}
              onPointerLeave={() => setInfectHeld(false)}
              onPointerCancel={() => setInfectHeld(false)}
              style={{
                left: `${jumpPos.x * 100}%`,
                top: `${jumpPos.y * 100}%`,
                transform: `translate(-50%, -50%) scale(${effScale})`,
              }}
              className={`pointer-events-auto absolute origin-center game-btn w-22 h-22 rounded-full font-display font-extrabold text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ${
                canInfectNow || infectProgress > 0
                  ? 'game-btn-red ring-2 ring-rose-300'
                  : 'bg-[#06133A]/85 text-white/60 opacity-65'
              }`}
            >
              <Biohazard className="w-7 h-7 stroke-[2.6]" />
              <span className="text-[11px] leading-none uppercase">
                {infectCooldown > 0
                  ? `${Math.ceil(infectCooldown)}s`
                  : infectProgress > 0
                    ? `${Math.round(infectProgress * 100)}%`
                    : 'Contagia'}
              </span>
            </button>
          )}

          {/* COLTELLO Button — EXCLUSIVELY visible to Survivors (ONLY survivor tool) */}
          {localRole === 'survivor' && (
            <button
              type="button"
              disabled={!canKnifeNow}
              onPointerDown={(e) => {
                e.stopPropagation();
                soundEngine.unlock();
                setKnifeHeld(true);
              }}
              onPointerUp={() => setKnifeHeld(false)}
              onPointerLeave={() => setKnifeHeld(false)}
              onPointerCancel={() => setKnifeHeld(false)}
              style={{
                left: `${jumpPos.x * 100}%`,
                top: `${jumpPos.y * 100}%`,
                transform: `translate(-50%, -50%) scale(${effScale})`,
              }}
              className={`pointer-events-auto absolute origin-center game-btn w-22 h-22 rounded-full font-display font-extrabold text-stroke-sm flex flex-col items-center justify-center gap-0.5 touch-none ${
                canKnifeNow
                  ? 'game-btn-yellow ring-2 ring-amber-200'
                  : 'bg-[#06133A]/85 text-white/60 opacity-65'
              }`}
            >
              <Sword className="w-7 h-7 stroke-[2.6]" />
              <span className="text-[11px] leading-none uppercase">
                {knifeCooldown > 0 ? `${Math.ceil(knifeCooldown)}s` : 'Coltello'}
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
};

export const MobileControls = React.memo(MobileControlsInner);
