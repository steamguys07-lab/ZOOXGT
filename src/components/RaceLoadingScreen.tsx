import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CarConfig, CharacterSkin, GraphicsQuality } from '../shared/types.ts';

interface RaceLoadingScreenProps {
  visible: boolean;
  carConfig?: CarConfig;
  skin?: CharacterSkin;
  quality?: GraphicsQuality;
  externalProgress?: number;
  statusLabel?: string;
  syncDetail?: string | null;
  onStageReady?: () => void;
  onCancel?: () => void;
}

export const RaceLoadingScreen: React.FC<RaceLoadingScreenProps> = ({
  visible,
  externalProgress,
  statusLabel,
  syncDetail,
  onStageReady,
  onCancel,
}) => {
  const [mounted, setMounted] = useState(visible);
  const barFillRef = useRef<HTMLDivElement | null>(null);
  const onStageReadyRef = useRef(onStageReady);
  onStageReadyRef.current = onStageReady;
  const externalProgressRef = useRef<number>(
    typeof externalProgress === 'number' ? externalProgress : 8,
  );
  externalProgressRef.current =
    typeof externalProgress === 'number' ? externalProgress : externalProgressRef.current;

  const visualProgressRef = useRef<number>(visible ? 8 : 100);
  const wasVisibleRef = useRef<boolean>(false);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      if (!wasVisibleRef.current) {
        wasVisibleRef.current = true;
        const startPct = Math.max(8, Math.min(99, externalProgressRef.current || 8));
        visualProgressRef.current = startPct;
        if (barFillRef.current) {
          barFillRef.current.style.transform = `scaleX(${(startPct / 100).toFixed(4)})`;
        }
        onStageReadyRef.current?.();
      }
      return;
    }

    wasVisibleRef.current = false;
    visualProgressRef.current = 100;
    if (barFillRef.current) {
      barFillRef.current.style.transform = 'scaleX(1)';
    }
    const t = window.setTimeout(() => setMounted(false), 140);
    return () => window.clearTimeout(t);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const cur = visualProgressRef.current;
      const ext = Math.min(100, Math.max(cur, externalProgressRef.current || 0));

      let next = cur;
      if (ext >= 100) {
        next = Math.min(100, cur + Math.max(120 * dt, (100 - cur) * 14 * dt));
      } else if (ext > cur + 0.15) {
        const catchup = (ext - cur) * Math.min(1, 12 * dt) + 28 * dt;
        next = Math.min(99, Math.min(ext, cur + catchup));
      } else if (cur < 92) {
        const creepRate = cur < 50 ? 22 : cur < 80 ? 10 : 3.5;
        next = Math.min(92, cur + creepRate * dt);
      }

      visualProgressRef.current = next;
      if (barFillRef.current) {
        barFillRef.current.style.transform = `scaleX(${Math.max(0.04, Math.min(1, next / 100)).toFixed(4)})`;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [visible]);

  if (!mounted) return null;

  return (
    <div
      className={`fixed inset-0 z-[55] overflow-hidden bg-[radial-gradient(ellipse_82%_72%_at_50%_46%,#153EA8_0%,#0B2268_52%,#050E2D_100%)] flex flex-col justify-between transition-opacity duration-150 ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
    >
      {/* Calm soft ambient radial glow */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="w-[340px] h-[340px] sm:w-[480px] sm:h-[480px] rounded-full bg-sky-400/10 blur-3xl" />
      </div>

      {/* Top-Right Cancel & Exit Button */}
      <div className="relative z-10 pt-safe px-safe px-3 sm:px-5 pt-2 flex justify-end">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="game-btn game-btn-red px-3.5 py-2 rounded-xl font-display text-xs sm:text-sm font-extrabold uppercase tracking-wide text-stroke-sm flex items-center gap-1.5"
          >
            <X className="w-4 h-4 stroke-[3]" />
            <span>Annulla ed Esci</span>
          </button>
        )}
      </div>

      {/* Centered Calm VELTRIX Logo & Smooth GPU Progress Bar */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 -mt-6">
        <div className="veltrix-logo-pop flex flex-col items-center text-center">
          {/* Subtle Checkered Racing Ribbon */}
          <div className="mb-3 flex items-center gap-1.5 opacity-90">
            {Array.from({ length: 10 }, (_, idx) => (
              <span
                key={idx}
                className={`h-2 w-4 -skew-x-12 rounded-[2px] border border-[#07153D] ${
                  idx % 2 === 0 ? 'bg-amber-300' : 'bg-white'
                }`}
              />
            ))}
          </div>

          {/* Bold VELTRIX Title */}
          <h1 className="font-display text-5xl min-[420px]:text-6xl sm:text-7xl font-extrabold italic tracking-wider text-white text-stroke-lg drop-shadow-[0_8px_0_#07153D] select-none">
            <span className="text-amber-300">V</span>
            EL
            <span className="text-cyan-300">T</span>
            RI
            <span className="text-amber-300">X</span>
          </h1>

          <p className="mt-1 font-display text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.34em] text-sky-200/90 text-stroke-sm">
            GRAND PRIX RACING
          </p>
        </div>

        {/* 60fps GPU-Scaled Progress Bar + Calm Status Label */}
        <div className="mt-8 w-64 sm:w-80 flex flex-col items-center gap-2.5">
          <div className="w-full h-3.5 rounded-full bg-[#06133A] border-2 border-[#38BDF8]/75 p-0.5 shadow-[0_4px_0_#07153D] overflow-hidden">
            <div
              ref={barFillRef}
              className="w-full h-full origin-left rounded-full bg-gradient-to-r from-cyan-400 via-sky-300 to-amber-300 will-change-transform"
              style={{ transform: 'scaleX(0.08)' }}
            />
          </div>

          <div className="flex flex-col items-center gap-0.5 text-center">
            <p className="font-display text-xs sm:text-sm font-extrabold uppercase tracking-[0.18em] text-white/95 text-stroke-sm">
              {statusLabel || 'Caricamento'}
            </p>
            {syncDetail && (
              <p className="font-sans text-[11px] sm:text-xs font-semibold text-sky-200/85">
                {syncDetail}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom spacer for optical centering */}
      <div className="pb-safe h-8 sm:h-10" />
    </div>
  );
};
