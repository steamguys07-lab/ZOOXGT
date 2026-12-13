import React, { useMemo } from 'react';
import { getTrackMinimapLayout } from '../shared/trackMap.ts';
import type { CircuitTrackId } from '../shared/types.ts';
import { useTrackPreview } from '../game/trackPreviewCapture.ts';

interface TrackPreviewImageProps {
  trackId: CircuitTrackId;
  alt: string;
  className?: string;
  enable3dCapture?: boolean;
}

export const TrackPreviewImage: React.FC<TrackPreviewImageProps> = ({
  trackId,
  alt,
  className = 'w-full h-full object-cover',
  enable3dCapture = true,
}) => {
  const realShotUrl = useTrackPreview(trackId, enable3dCapture);

  // Authentic real-coordinate SVG fallback while the 3D WebGL screenshot renders (~100ms)
  const fallbackSvg = useMemo(() => {
    const { mainPoints, altPoints, bounds } = getTrackMinimapLayout(trackId);
    const pad = 42;
    const minX = bounds.minX - pad;
    const maxX = bounds.maxX + pad;
    const minZ = bounds.minZ - pad;
    const maxZ = bounds.maxZ + pad;
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxZ - minZ);
    const scale = Math.min(140 / w, 82 / h);
    const ox = (160 - w * scale) * 0.5;
    const oy = (90 - h * scale) * 0.5;
    const mapPt = (p: { x: number; z: number }) =>
      `${(ox + (p.x - minX) * scale).toFixed(1)},${(oy + (p.z - minZ) * scale).toFixed(1)}`;
    const mainD =
      mainPoints.length > 1
        ? `M ${mainPoints.map(mapPt).join(' L ')}${trackId === 'rally' ? '' : ' Z'}`
        : '';
    const altD =
      altPoints.length > 1
        ? `M ${altPoints.map(mapPt).join(' L ')}`
        : '';
    const start = mainPoints[Math.min(1, mainPoints.length - 1)] || { x: 0, z: 0 };
    const sx = (ox + (start.x - minX) * scale).toFixed(1);
    const sy = (oy + (start.z - minZ) * scale).toFixed(1);
    return { mainD, altD, sx, sy };
  }, [trackId]);

  if (realShotUrl) {
    return (
      <img
        src={realShotUrl}
        alt={alt}
        className={className}
      />
    );
  }

  return (
    <div
      className="w-full h-full flex items-center justify-center"
      style={{
        background:
          trackId === 'candy'
            ? 'radial-gradient(circle at 50% 45%, #FF7EB6 0%, #7A3CFF 58%, #2E1065 100%)'
            : trackId === 'rally'
              ? 'radial-gradient(circle at 50% 40%, #64748B 0%, #334155 55%, #0F172A 100%)'
              : trackId === 'ring'
                ? 'radial-gradient(circle at 65% 35%, #155E75 0%, #0C2B5E 55%, #06133A 100%)'
                : 'radial-gradient(circle at 50% 45%, #1D4ED8 0%, #0E2A7D 58%, #06133A 100%)',
      }}
    >
      <svg viewBox="0 0 160 90" className="w-full h-full p-1" aria-label={alt}>
        {fallbackSvg.altD && (
          <path
            d={fallbackSvg.altD}
            fill="none"
            stroke="#38BDF8"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.75"
          />
        )}
        {fallbackSvg.mainD && (
          <>
            <path
              d={fallbackSvg.mainD}
              fill="none"
              stroke="#07153D"
              strokeWidth="6.2"
              strokeLinejoin="round"
            />
            <path
              d={fallbackSvg.mainD}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="3.6"
              strokeLinejoin="round"
            />
          </>
        )}
        <circle
          cx={fallbackSvg.sx}
          cy={fallbackSvg.sy}
          r="3.4"
          fill="#FACC15"
          stroke="#07153D"
          strokeWidth="1.4"
        />
      </svg>
    </div>
  );
};
