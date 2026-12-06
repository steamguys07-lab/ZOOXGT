/**
 * Hot-Wheels style artwork for paint finishes and decals.
 * Pure canvas code (no Babylon dependency) so the garage UI can render the very
 * same artwork as small previews.
 *
 * Decal canvases are painted for the hood: canvas top = REAR of the car,
 * canvas bottom = FRONT, x = across the car.
 */
import type { CarDecalId, CarPaintFinish } from '../shared/types.ts';

type Ctx = CanvasRenderingContext2D;

const INK = '#0B1020';

/* ----------------------------- colour helpers ----------------------------- */

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full || 'EF4444', 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function shade(hex: string, amt: number): string {
  const { r, g, b } = hexToRgb(hex);
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  const f = (v: number) => Math.round(v + (t - v) * p);
  return `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}

function hue(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn;
  let h = 0;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

export function isLight(hex: string): boolean {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.66;
}

interface Palette {
  main: string; // big shapes
  hi: string; // gradient highlight
  lo: string; // gradient low
  ink: string;
  white: string;
}

function palette(body: string): Palette {
  const h = hue(body);
  const warm = h >= 15 && h <= 70;
  if (isLight(body) || warm) {
    return { main: '#E11D2E', hi: '#FF6A5C', lo: '#8E0B18', ink: INK, white: '#FFFFFF' };
  }
  return { main: '#FFB703', hi: '#FFF06A', lo: '#FF6A00', ink: INK, white: '#FFFFFF' };
}

/* --------------------------------- Decals --------------------------------- */

function outline(ctx: Ctx, w = 7): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = w;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function flame(ctx: Ctx, cx: number, baseW: number, top: number, lean: number, pal: Palette): void {
  const bottom = 262;
  const l = cx - baseW / 2;
  const r = cx + baseW / 2;
  const build = (k: number) => {
    const bw = (baseW * k) / 2;
    const tipX = cx + lean * k;
    const tipY = bottom - (bottom - top) * k;
    ctx.beginPath();
    ctx.moveTo(cx - bw, bottom);
    ctx.bezierCurveTo(cx - bw * 1.1, bottom - 70 * k, cx - bw * 0.2 + lean * 0.2, tipY + 90 * k, tipX - lean * 0.15, tipY + 30 * k);
    ctx.bezierCurveTo(tipX - 4, tipY + 12 * k, tipX + lean * 0.3, tipY + 4, tipX + lean * 0.5, tipY);
    ctx.bezierCurveTo(tipX + lean * 0.15, tipY + 48 * k, cx + bw * 1.0, tipY + 80 * k, cx + bw * 0.95, bottom - 60 * k);
    ctx.bezierCurveTo(cx + bw * 1.1, bottom - 30 * k, cx + bw, bottom - 6, cx + bw, bottom);
    ctx.closePath();
  };
  void l;
  void r;
  build(1);
  const g = ctx.createLinearGradient(0, bottom, 0, top);
  g.addColorStop(0, pal.hi);
  g.addColorStop(0.5, pal.main);
  g.addColorStop(1, pal.lo);
  ctx.fillStyle = g;
  ctx.fill();
  outline(ctx, 7);
  build(0.62);
  const g2 = ctx.createLinearGradient(0, bottom, 0, top);
  g2.addColorStop(0, '#FFFFFF');
  g2.addColorStop(0.7, pal.hi);
  g2.addColorStop(1, pal.main);
  ctx.fillStyle = g2;
  ctx.fill();
}

function star(ctx: Ctx, cx: number, cy: number, R: number, r: number, fill: string | CanvasGradient): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? R : r;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  outline(ctx, 7);
}

function hexagon(ctx: Ctx, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export type DecalVariant = 'top' | 'doorR' | 'doorL';

export function drawDecal(
  ctx: Ctx,
  size: number,
  decalId: CarDecalId,
  bodyColor: string,
  variant: DecalVariant = 'top',
): void {
  const k = size / 256;
  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.scale(k, k);
  if (variant !== 'top') {
    // door patches are about twice as long as they are tall: pre-squeeze so art isn't stretched
    ctx.translate(128, 128);
    ctx.scale(1, 0.5);
    ctx.translate(-128, -128);
  }
  const pal = palette(bodyColor);

  switch (decalId) {
    case 'stripes': {
      // twin wide stripes with ink edge + accent pinstripes
      for (const x of [58, 150]) {
        ctx.fillStyle = INK;
        ctx.fillRect(x - 5, -4, 56, 270);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(x, -4, 46, 270);
        ctx.fillStyle = pal.main;
        ctx.fillRect(x + 17, -4, 12, 270);
      }
      ctx.fillStyle = pal.main;
      ctx.fillRect(120, -4, 4, 270);
      ctx.fillRect(132, -4, 4, 270);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(66, -4, 5, 270);
      ctx.fillRect(158, -4, 5, 270);
      break;
    }
    case 'flames': {
      flame(ctx, 128, 92, 8, 4, pal);
      flame(ctx, 52, 70, 64, -26, pal);
      flame(ctx, 204, 70, 64, 26, pal);
      break;
    }
    case 'bolt': {
      const g = ctx.createLinearGradient(0, 20, 0, 240);
      g.addColorStop(0, '#FFF27A');
      g.addColorStop(0.55, '#FFC400');
      g.addColorStop(1, '#FF7A00');
      ctx.beginPath();
      ctx.moveTo(162, 6);
      ctx.lineTo(66, 138);
      ctx.lineTo(124, 138);
      ctx.lineTo(92, 252);
      ctx.lineTo(196, 104);
      ctx.lineTo(136, 104);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      outline(ctx, 9);
      ctx.beginPath();
      ctx.moveTo(150, 30);
      ctx.lineTo(96, 118);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.fillStyle = pal.white;
      for (const [x, y, w] of [
        [26, 60, 28],
        [214, 150, 24],
        [30, 190, 20],
      ]) {
        ctx.fillStyle = INK;
        ctx.fillRect(x - 3, y - 3, w + 6, 10);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(x, y, w, 4);
      }
      break;
    }
    case 'checkers': {
      const cols = 6;
      const rows = 12;
      const cw = 192 / cols;
      const ch = 256 / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#FFFFFF' : INK;
          ctx.fillRect(32 + c * cw, r * ch, cw + 0.5, ch + 0.5);
        }
      }
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(32, -2, 192, 262);
      ctx.fillStyle = pal.main;
      ctx.fillRect(22, -2, 6, 262);
      ctx.fillRect(228, -2, 6, 262);
      // fade out both ends
      ctx.globalCompositeOperation = 'destination-out';
      const f1 = ctx.createLinearGradient(0, 0, 0, 56);
      f1.addColorStop(0, 'rgba(0,0,0,1)');
      f1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = f1;
      ctx.fillRect(0, 0, 256, 56);
      const f2 = ctx.createLinearGradient(0, 256, 0, 214);
      f2.addColorStop(0, 'rgba(0,0,0,0.9)');
      f2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = f2;
      ctx.fillRect(0, 214, 256, 42);
      ctx.globalCompositeOperation = 'source-over';
      break;
    }
    case 'star': {
      ctx.beginPath();
      ctx.arc(128, 128, 112, 0, Math.PI * 2);
      ctx.lineWidth = 12;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.lineWidth = 6;
      ctx.strokeStyle = pal.main;
      ctx.stroke();
      const g = ctx.createLinearGradient(0, 40, 0, 220);
      g.addColorStop(0, '#FFF27A');
      g.addColorStop(1, '#FF9F0A');
      star(ctx, 128, 132, 84, 36, g);
      star(ctx, 128, 132, 46, 20, '#FFFFFF');
      break;
    }
    case 'tribal': {
      const half = () => {
        ctx.beginPath();
        ctx.moveTo(128, 256);
        ctx.bezierCurveTo(150, 220, 190, 210, 214, 150);
        ctx.bezierCurveTo(196, 160, 176, 156, 168, 140);
        ctx.bezierCurveTo(196, 120, 204, 80, 196, 36);
        ctx.bezierCurveTo(176, 70, 150, 84, 140, 110);
        ctx.bezierCurveTo(140, 70, 134, 40, 128, 4);
        ctx.lineTo(128, 256);
        ctx.closePath();
      };
      for (const s of [1, -1]) {
        ctx.save();
        ctx.translate(128, 0);
        ctx.scale(s, 1);
        ctx.translate(-128, 0);
        half();
        const g = ctx.createLinearGradient(0, 256, 0, 0);
        g.addColorStop(0, pal.lo);
        g.addColorStop(1, pal.hi);
        ctx.fillStyle = g;
        ctx.fill();
        outline(ctx, 7);
        ctx.beginPath();
        ctx.moveTo(134, 236);
        ctx.bezierCurveTo(158, 200, 184, 176, 200, 150);
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'number': {
      ctx.save();
      // text must read upright for the viewer: hood is seen from behind, doors from the side
      ctx.translate(128, 128);
      ctx.rotate(variant === 'top' ? Math.PI : variant === 'doorR' ? Math.PI / 2 : -Math.PI / 2);
      ctx.translate(-128, -128);
      ctx.beginPath();
      ctx.arc(128, 128, 104, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.lineWidth = 12;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(128, 128, 86, 0, Math.PI * 2);
      ctx.lineWidth = 8;
      ctx.strokeStyle = pal.main;
      ctx.stroke();
      ctx.font = 'italic 900 120px "Arial Black", Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText('07', 128, 136);
      ctx.fillStyle = INK;
      ctx.fillText('07', 128, 136);
      ctx.restore();
      break;
    }
    case 'speed': {
      const lines: [number, number, number, number][] = [
        [128, 0, 256, 14],
        [96, 30, 226, 10],
        [160, 20, 236, 10],
        [62, 70, 200, 8],
        [194, 60, 210, 8],
        [32, 110, 170, 6],
        [224, 100, 180, 6],
        [128, 40, 190, 5],
      ];
      for (const [x, y0, y1, w] of lines) {
        const g = ctx.createLinearGradient(0, y1, 0, y0);
        g.addColorStop(0, '#FFFFFF');
        g.addColorStop(0.5, pal.hi);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = INK;
        ctx.fillRect(x - w / 2 - 3, y0, w + 6, y1 - y0);
        ctx.fillStyle = g;
        ctx.fillRect(x - w / 2, y0, w, y1 - y0);
      }
      break;
    }
    case 'hex': {
      const r = 22;
      const dx = r * Math.sqrt(3);
      const dy = r * 1.5;
      for (let row = 0; row < 9; row++) {
        for (let col = -1; col < 8; col++) {
          const cx = col * dx + (row % 2 ? dx / 2 : 0) + 6;
          const cy = 250 - row * dy;
          const fade = 1 - row / 9;
          hexagon(ctx, cx, cy, r - 2.5);
          ctx.fillStyle = (row + col) % 3 === 0 ? pal.main : 'rgba(255,255,255,0.9)';
          ctx.globalAlpha = Math.max(0, fade);
          ctx.fill();
          ctx.lineWidth = 3;
          ctx.strokeStyle = INK;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      break;
    }
    case 'tiger_claw': {
      const slashes: [number, number, number, number][] = [
        [44, 24, 96, 232],
        [102, 12, 152, 244],
        [162, 26, 210, 230],
      ];
      for (const [x0, y0, x1, y1] of slashes) {
        ctx.beginPath();
        ctx.moveTo(x0 - 12, y0);
        ctx.quadraticCurveTo((x0 + x1) / 2 + 12, (y0 + y1) / 2, x1 + 4, y1);
        ctx.quadraticCurveTo((x0 + x1) / 2 - 14, (y0 + y1) / 2, x0 - 12, y0);
        ctx.closePath();
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, pal.hi);
        g.addColorStop(0.6, '#F97316');
        g.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = g;
        ctx.fill();
        outline(ctx, 6);
      }
      break;
    }
    case 'shark_teeth': {
      const yTop = 86;
      const yBot = 178;
      ctx.fillStyle = '#E11D2E';
      ctx.beginPath();
      ctx.ellipse(128, 132, 112, 54, 0, 0, Math.PI * 2);
      ctx.fill();
      outline(ctx, 8);
      for (let i = 0; i < 6; i++) {
        const x = 36 + i * 36;
        ctx.beginPath();
        ctx.moveTo(x, yTop);
        ctx.lineTo(x + 18, 134);
        ctx.lineTo(x + 36, yTop);
        ctx.closePath();
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        outline(ctx, 4);
        ctx.beginPath();
        ctx.moveTo(x + 4, yBot);
        ctx.lineTo(x + 18, 136);
        ctx.lineTo(x + 32, yBot);
        ctx.closePath();
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        outline(ctx, 4);
      }
      break;
    }
    case 'drift_kanji': {
      ctx.fillStyle = '#EC4899';
      ctx.fillRect(36, 48, 184, 30);
      outline(ctx, 6);
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(108, 32, 40, 194);
      outline(ctx, 6);
      ctx.beginPath();
      ctx.moveTo(42, 198);
      ctx.lineTo(214, 140);
      ctx.lineTo(214, 174);
      ctx.lineTo(42, 232);
      ctx.closePath();
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      outline(ctx, 6);
      break;
    }
    case 'cyber_grid': {
      ctx.strokeStyle = '#22D3EE';
      ctx.lineWidth = 6;
      for (let p = 32; p <= 224; p += 48) {
        ctx.beginPath();
        ctx.moveTo(p, 16);
        ctx.lineTo(p, 240);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(16, p);
        ctx.lineTo(240, p);
        ctx.stroke();
      }
      ctx.fillStyle = '#00F5A0';
      ctx.fillRect(88, 88, 80, 80);
      outline(ctx, 7);
      break;
    }
    case 'gold_crest': {
      const g = ctx.createLinearGradient(0, 44, 0, 212);
      g.addColorStop(0, '#FEF08A');
      g.addColorStop(0.55, '#FACC15');
      g.addColorStop(1, '#D97706');
      ctx.beginPath();
      ctx.moveTo(32, 196);
      ctx.lineTo(54, 72);
      ctx.lineTo(100, 128);
      ctx.lineTo(128, 44);
      ctx.lineTo(156, 128);
      ctx.lineTo(202, 72);
      ctx.lineTo(224, 196);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      outline(ctx, 8);
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(38, 202, 180, 24);
      outline(ctx, 7);
      break;
    }
    case 'phoenix': {
      const g = ctx.createLinearGradient(0, 28, 0, 228);
      g.addColorStop(0, '#FEF08A');
      g.addColorStop(0.5, '#F97316');
      g.addColorStop(1, '#DC2626');
      ctx.beginPath();
      ctx.moveTo(128, 232);
      ctx.bezierCurveTo(60, 196, 18, 134, 30, 50);
      ctx.lineTo(96, 108);
      ctx.lineTo(128, 24);
      ctx.lineTo(160, 108);
      ctx.lineTo(226, 50);
      ctx.bezierCurveTo(238, 134, 196, 196, 128, 232);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      outline(ctx, 8);
      break;
    }
    case 'circuit_pulse': {
      ctx.beginPath();
      ctx.moveTo(16, 128);
      ctx.lineTo(74, 128);
      ctx.lineTo(102, 54);
      ctx.lineTo(148, 206);
      ctx.lineTo(182, 98);
      ctx.lineTo(236, 98);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 22;
      ctx.stroke();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(236, 98, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#00F5A0';
      ctx.fill();
      outline(ctx, 6);
      break;
    }
    case 'zodiac_apex': {
      ctx.beginPath();
      ctx.moveTo(128, 20);
      ctx.lineTo(216, 224);
      ctx.lineTo(128, 178);
      ctx.lineTo(40, 224);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, 20, 0, 224);
      g.addColorStop(0, '#C084FC');
      g.addColorStop(1, '#7E22CE');
      ctx.fillStyle = g;
      ctx.fill();
      outline(ctx, 8);
      star(ctx, 128, 126, 34, 15, '#FEF08A');
      break;
    }
    case 'carbon_stripe': {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(54, -4, 62, 270);
      ctx.fillRect(140, -4, 62, 270);
      ctx.fillStyle = '#334155';
      for (let y = 0; y < 256; y += 16) {
        ctx.fillRect(60, y, 22, 8);
        ctx.fillRect(146, y + 8, 22, 8);
      }
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(122, -4, 12, 270);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/* --------------------------------- Finishes -------------------------------- */

function speckle(ctx: Ctx, S: number, count: number, alpha: number, color = '#FFFFFF'): void {
  let seed = 1337;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.3 + rnd() * 0.7);
    const s = 0.6 + rnd() * 1.4;
    ctx.fillRect(rnd() * S, rnd() * S, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Returns false when the finish is pure PBR (no texture needed). */
export function drawFinish(ctx: Ctx, S: number, hex: string, finish: CarPaintFinish): boolean {
  const { r, g, b } = hexToRgb(hex);
  switch (finish) {
    case 'spectraflame': {
      // Candy translucent paint over bright metal: lighter centre, deeper edges + metal flake
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, shade(hex, 0.28));
      grad.addColorStop(0.5, hex);
      grad.addColorStop(1, shade(hex, -0.22));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
      speckle(ctx, S, 1400, 0.55);
      speckle(ctx, S, 500, 0.5, shade(hex, 0.6));
      return true;
    }
    case 'chrome': {
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, shade(hex, 0.7));
      grad.addColorStop(0.35, shade(hex, 0.18));
      grad.addColorStop(0.5, '#FFFFFF');
      grad.addColorStop(0.7, shade(hex, -0.25));
      grad.addColorStop(1, shade(hex, 0.6));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
      return true;
    }
    case 'pearlescent': {
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, shade(hex, 0.25));
      grad.addColorStop(0.3, '#7DD3FC');
      grad.addColorStop(0.55, '#F9A8D4');
      grad.addColorStop(0.8, '#FDE68A');
      grad.addColorStop(1, shade(hex, 0.2));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, S, S);
      ctx.globalAlpha = 1;
      speckle(ctx, S, 700, 0.5);
      return true;
    }
    case 'prism_holo':
    case 'holo': {
      const grad = ctx.createLinearGradient(0, 0, S, S * 0.6);
      const stops = ['#FF6AD5', '#C774E8', '#94D0FF', '#8DF5C7', '#FFF68A', '#FFA7A7', '#FF6AD5'];
      stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, S, S);
      ctx.globalAlpha = 0.18;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 6;
      for (let i = -S; i < S * 2; i += 36) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + S, S);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      speckle(ctx, S, 900, 0.6);
      return true;
    }
    case 'fire_fade': {
      // Body colour fading into flames towards the sills (v small = bottom of canvas)
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, S, S);
      const fire = ctx.createLinearGradient(0, S, 0, S * 0.2);
      fire.addColorStop(0, '#FFF27A');
      fire.addColorStop(0.25, '#FFB300');
      fire.addColorStop(0.55, '#FF4A12');
      fire.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = fire;
      ctx.beginPath();
      ctx.moveTo(0, S);
      const tongues = 9;
      for (let i = 0; i <= tongues; i++) {
        const x = (i / tongues) * S;
        const y = S * (0.4 + 0.12 * Math.sin(i * 2.1) + (i % 2 ? 0.1 : -0.05));
        ctx.quadraticCurveTo(x - S / (tongues * 2), S * 0.78, x, y);
      }
      ctx.lineTo(S, S);
      ctx.closePath();
      ctx.fill();
      return true;
    }
    case 'neon_carbon': {
      ctx.fillStyle = '#080B14';
      ctx.fillRect(0, 0, S, S);
      const cell = S / 16;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const alt = (x + y) % 2 === 0;
          const gg = ctx.createLinearGradient(x * cell, y * cell, alt ? (x + 1) * cell : x * cell, alt ? y * cell : (y + 1) * cell);
          gg.addColorStop(0, '#2B3550');
          gg.addColorStop(0.5, '#0E131F');
          gg.addColorStop(1, '#2B3550');
          ctx.fillStyle = gg;
          ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
        }
      }
      ctx.strokeStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.shadowColor = `rgb(${r}, ${g}, ${b})`;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, S - 12, S - 12);
      ctx.shadowBlur = 0;
      return true;
    }
    case 'galaxy': {
      const grad = ctx.createRadialGradient(S * 0.35, S * 0.35, 8, S * 0.5, S * 0.5, S * 0.75);
      grad.addColorStop(0, `rgb(${Math.min(255, r + 60)}, ${Math.min(255, g + 60)}, 255)`);
      grad.addColorStop(0.35, '#6D28D9');
      grad.addColorStop(0.7, '#1E1B4B');
      grad.addColorStop(1, '#030617');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
      const neb = ctx.createRadialGradient(S * 0.75, S * 0.7, 4, S * 0.75, S * 0.7, S * 0.4);
      neb.addColorStop(0, 'rgba(244,114,182,0.7)');
      neb.addColorStop(1, 'rgba(244,114,182,0)');
      ctx.fillStyle = neb;
      ctx.fillRect(0, 0, S, S);
      speckle(ctx, S, 520, 0.95);
      for (let i = 0; i < 26; i++) {
        const sx = (i * 73) % S;
        const sy = (i * 137) % S;
        ctx.fillStyle = i % 3 === 0 ? '#7DD3FC' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(sx, sy, i % 5 === 0 ? 3 : 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      return true;
    }
    case 'camo': {
      ctx.fillStyle = hex;
      ctx.fillRect(0, 0, S, S);
      const cols = [INK, '#F8FAFC', shade(hex, -0.45), shade(hex, 0.35)];
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = cols[i % cols.length];
        const cx = (i * 53) % S;
        const cy = (i * 97) % S;
        ctx.beginPath();
        ctx.moveTo(cx - 34, cy - 14);
        ctx.lineTo(cx + 40, cy - 30);
        ctx.lineTo(cx + 56, cy + 24);
        ctx.lineTo(cx - 12, cy + 40);
        ctx.closePath();
        ctx.fill();
      }
      return true;
    }
    case 'plasma_wave': {
      const grad = ctx.createLinearGradient(0, 0, S, S);
      grad.addColorStop(0, '#0F172A');
      grad.addColorStop(0.35, hex);
      grad.addColorStop(0.68, '#06B6D4');
      grad.addColorStop(1, '#EC4899');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 6; i++) {
        const y0 = (i / 5) * S;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.bezierCurveTo(S * 0.33, y0 - 24, S * 0.66, y0 + 24, S, y0);
        ctx.stroke();
      }
      speckle(ctx, S, 350, 0.65);
      return true;
    }
    case 'toxic_circuit': {
      ctx.fillStyle = shade(hex, -0.58);
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 4;
      for (let i = 1; i <= 5; i++) {
        const y = (i / 6) * S;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(S * 0.35, y);
        ctx.lineTo(S * 0.5, y - 16);
        ctx.lineTo(S, y - 16);
        ctx.stroke();
        ctx.fillStyle = '#00F5A0';
        ctx.beginPath();
        ctx.arc(S * 0.5, y - 16, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      return true;
    }
    case 'magma_core': {
      ctx.fillStyle = '#1B1715';
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = '#EA580C';
      ctx.lineWidth = 8;
      for (let i = 0; i < 6; i++) {
        const sx = (i * 47) % S;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo((sx + 40) % S, S * 0.45);
        ctx.lineTo((sx + 15) % S, S);
        ctx.stroke();
      }
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 3;
      for (let i = 0; i < 6; i++) {
        const sx = (i * 47) % S;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo((sx + 40) % S, S * 0.45);
        ctx.lineTo((sx + 15) % S, S);
        ctx.stroke();
      }
      return true;
    }
    case 'gold_marble': {
      ctx.fillStyle = shade(hex, -0.52);
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 4;
      for (let i = 0; i < 7; i++) {
        const y = (i / 7) * S;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(S * 0.3, y + 26, S * 0.7, y - 28, S, y + 8);
        ctx.stroke();
      }
      speckle(ctx, S, 420, 0.55, '#FEF08A');
      return true;
    }
    default:
      return false;
  }
}

/* --------------------------- UI preview renderers --------------------------- */

const previewCache = new Map<string, string>();

/** Small PNG data URL of a decal on a body-colour tile (for the garage UI). */
export function decalPreviewUrl(decalId: CarDecalId, bodyColor: string, px = 96): string {
  const key = `${decalId}|${bodyColor}|${px}`;
  const hit = previewCache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = px;
  c.height = px;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const grad = ctx.createLinearGradient(0, 0, px, px);
  grad.addColorStop(0, shade(bodyColor, 0.25));
  grad.addColorStop(0.5, bodyColor);
  grad.addColorStop(1, shade(bodyColor, -0.3));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, px, px);
  const layer = document.createElement('canvas');
  layer.width = px;
  layer.height = px;
  const lctx = layer.getContext('2d');
  if (lctx) {
    // show it with the front of the car pointing UP in the preview
    drawDecal(lctx, px, decalId, bodyColor, 'top');
    ctx.save();
    ctx.translate(px / 2, px / 2);
    ctx.rotate(Math.PI);
    ctx.drawImage(layer, -px / 2, -px / 2);
    ctx.restore();
  }
  const url = c.toDataURL('image/png');
  previewCache.set(key, url);
  return url;
}
