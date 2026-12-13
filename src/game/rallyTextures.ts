/**
 * Rally "Mountain Descent" - procedural textures (all <= 512 px, mip-mapped, generated once).
 * Natural, desaturated palette: worn asphalt, gravel/dirt with tyre tracks, mud, rock, forest floor.
 */
import { DynamicTexture, Scene, Texture } from '@babylonjs/core';

export function rallyRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function make(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void,
  aniso = 2,
): DynamicTexture {
  const t = new DynamicTexture(name, { width: w, height: h }, scene, true);
  draw(t.getContext() as CanvasRenderingContext2D, w, h);
  t.update(true);
  t.wrapU = Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = aniso;
  return t;
}

function grain(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, n: number, cols: string[], size: number): void {
  for (let i = 0; i < n; i++) {
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    const s = 0.6 + r() * size;
    g.fillRect(r() * w, r() * h, s, s);
  }
}

/** u = across the road (3 bands: edge gravel | asphalt | edge gravel are separate meshes, so full width asphalt), v = along (20 m). */
export function makeWornAsphaltTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 256 : 512;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_asphalt', sz, sz, (g, w, h) => {
    const r = rallyRng(11);
    g.fillStyle = '#4a4b4e';
    g.fillRect(0, 0, w, h);
    grain(g, w, h, r, Math.round(9000 * gScale), ['#5a5b5e', '#3c3d40', '#68696c', '#2f3033', '#55565a'], compact ? 1.5 : 2.2);
    // repaired patches
    for (let i = 0; i < 9; i++) {
      g.fillStyle = `rgba(${28 + r() * 14},${28 + r() * 14},${30 + r() * 14},0.55)`;
      g.fillRect(r() * w * 0.8, r() * h, (40 + r() * 110) * (w / 512), (14 + r() * 50) * (h / 512));
    }
    // two tyre tracks (polished, darker) at 30 % and 70 %
    for (const cx of [0.3, 0.7]) {
      const grd = g.createLinearGradient((cx - 0.09) * w, 0, (cx + 0.09) * w, 0);
      grd.addColorStop(0, 'rgba(20,20,22,0)');
      grd.addColorStop(0.5, 'rgba(20,20,22,0.38)');
      grd.addColorStop(1, 'rgba(20,20,22,0)');
      g.fillStyle = grd;
      g.fillRect((cx - 0.09) * w, 0, 0.18 * w, h);
    }
    // cracks
    g.strokeStyle = 'rgba(15,15,16,0.75)';
    for (let i = 0; i < 16; i++) {
      g.lineWidth = (0.8 + r() * 1.2) * (w / 512);
      g.beginPath();
      let x = r() * w;
      let y = r() * h;
      g.moveTo(x, y);
      for (let k = 0; k < 7; k++) {
        x += (r() - 0.5) * 50 * (w / 512);
        y += (r() - 0.2) * 40 * (h / 512);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // potholes
    for (let i = 0; i < 6; i++) {
      const x = r() * w;
      const y = r() * h;
      const rr = (8 + r() * 15) * (w / 512);
      g.fillStyle = 'rgba(14,14,15,0.85)';
      g.beginPath();
      g.ellipse(x, y, rr, rr * 0.7, r() * 3, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(110,110,112,0.5)';
      g.lineWidth = 1.2;
      g.stroke();
    }
    // faded centre line (dashed)
    const dashStep = Math.round(128 * (h / 512));
    g.fillStyle = 'rgba(205,200,180,0.5)';
    for (let y = 0; y < h; y += dashStep) g.fillRect(w / 2 - (compact ? 2 : 3), y, compact ? 4 : 6, dashStep / 2);
    // loose gravel specks
    grain(g, w, h, r, Math.round(700 * gScale), ['#9a8f7c', '#b3a890', '#7c7364'], compact ? 2 : 3);
  }, compact ? 1 : 2);
}

/** Gravel/dirt road with two worn wheel ruts + stones. */
export function makeDirtTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 256 : 512;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_dirt', sz, sz, (g, w, h) => {
    const r = rallyRng(23);
    g.fillStyle = '#8a7556';
    g.fillRect(0, 0, w, h);
    grain(g, w, h, r, Math.round(11000 * gScale), ['#9b8663', '#7a6747', '#a79473', '#665539', '#b3a283'], compact ? 1.8 : 2.6);
    for (const cx of [0.3, 0.7]) {
      const grd = g.createLinearGradient((cx - 0.1) * w, 0, (cx + 0.1) * w, 0);
      grd.addColorStop(0, 'rgba(60,45,28,0)');
      grd.addColorStop(0.5, 'rgba(60,45,28,0.5)');
      grd.addColorStop(1, 'rgba(60,45,28,0)');
      g.fillStyle = grd;
      g.fillRect((cx - 0.1) * w, 0, 0.2 * w, h);
    }
    // centre grass/gravel ridge
    const mg = g.createLinearGradient(0.44 * w, 0, 0.56 * w, 0);
    mg.addColorStop(0, 'rgba(100,110,70,0)');
    mg.addColorStop(0.5, 'rgba(100,110,70,0.35)');
    mg.addColorStop(1, 'rgba(100,110,70,0)');
    g.fillStyle = mg;
    g.fillRect(0.44 * w, 0, 0.12 * w, h);
    for (let i = 0; i < Math.round(160 * gScale); i++) {
      g.fillStyle = r() > 0.5 ? '#c4b79c' : '#5d5240';
      g.beginPath();
      g.ellipse(r() * w, r() * h, (1.5 + r() * 4) * (w / 512), (1 + r() * 3) * (h / 512), r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }, compact ? 1 : 2);
}

export function makeMudTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 128 : 256;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_mud', sz, sz, (g, w, h) => {
    const r = rallyRng(31);
    g.fillStyle = '#4a3a29';
    g.fillRect(0, 0, w, h);
    grain(g, w, h, r, Math.round(4500 * gScale), ['#5b4833', '#3a2c1e', '#6a553c', '#2f2418'], compact ? 1.8 : 2.5);
    for (let i = 0; i < 14; i++) {
      g.fillStyle = 'rgba(95,115,130,0.35)'; // puddles
      g.beginPath();
      g.ellipse(r() * w, r() * h, (8 + r() * 24) * (w / 256), (4 + r() * 10) * (h / 256), r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(25,18,10,0.6)';
    g.lineWidth = compact ? 4 : 7;
    for (const cx of [0.3, 0.7]) {
      g.beginPath();
      g.moveTo(cx * w, 0);
      g.lineTo(cx * w + (compact ? 3 : 6), h);
      g.stroke();
    }
  }, compact ? 1 : 2);
}

/** Cliff / rock face: layered strata, cracks, lichen. */
export function makeRockTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 256 : 512;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_rock', sz, sz, (g, w, h) => {
    const r = rallyRng(41);
    g.fillStyle = '#76736d';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; ) {
      const hh = (10 + r() * 38) * (h / 512);
      const l = 95 + r() * 55;
      g.fillStyle = `rgb(${l},${l - 3},${l - 10})`;
      g.fillRect(0, y, w, hh);
      y += hh;
    }
    grain(g, w, h, r, Math.round(9000 * gScale), ['#5c5a55', '#8c8981', '#4a4843', '#9f9b92'], compact ? 2 : 3);
    g.strokeStyle = 'rgba(20,20,18,0.7)';
    for (let i = 0; i < Math.round(40 * gScale); i++) {
      g.lineWidth = (1 + r() * 2) * (w / 512);
      g.beginPath();
      let x = r() * w;
      let y = r() * h;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (r() - 0.5) * 30 * (w / 512);
        y += (10 + r() * 30) * (h / 512);
        g.lineTo(x, y);
      }
      g.stroke();
    }
    for (let i = 0; i < Math.round(90 * gScale); i++) {
      g.fillStyle = `rgba(${70 + r() * 30},${90 + r() * 30},${50},0.3)`;
      g.fillRect(r() * w, r() * h, (3 + r() * 14) * (w / 512), (2 + r() * 5) * (h / 512));
    }
  }, compact ? 1 : 2);
}

/** Mountain ground: alpine grass / forest floor / pine needles. Tinted per vertex. */
export function makeMountainGroundTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 256 : 512;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_ground', sz, sz, (g, w, h) => {
    const r = rallyRng(53);
    g.fillStyle = '#8f9a78';
    g.fillRect(0, 0, w, h);
    grain(g, w, h, r, Math.round(14000 * gScale), ['#a2ad88', '#7c8865', '#6f7a58', '#b2ba94', '#8a8c6e', '#6b6248'], compact ? 1.7 : 2.4);
    for (let i = 0; i < Math.round(260 * gScale); i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(60,50,35,0.28)' : 'rgba(150,150,150,0.28)';
      g.beginPath();
      g.ellipse(r() * w, r() * h, (2 + r() * 8) * (w / 512), (2 + r() * 5) * (h / 512), r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(70,85,50,0.35)';
    for (let i = 0; i < Math.round(500 * gScale); i++) {
      const x = r() * w;
      const y = r() * h;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 6 * (w / 512), y - (3 + r() * 6) * (h / 512));
      g.stroke();
    }
  }, compact ? 1 : 2);
}

export function makeConcreteTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 128 : 256;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_concrete', sz, sz, (g, w, h) => {
    const r = rallyRng(61);
    g.fillStyle = '#9a9a96';
    g.fillRect(0, 0, w, h);
    grain(g, w, h, r, Math.round(4000 * gScale), ['#a9a9a4', '#85857f', '#b5b4ae'], compact ? 1.5 : 2);
    g.fillStyle = 'rgba(40,40,38,0.35)';
    g.fillRect(0, 0, w, 2);
    g.fillRect(0, h / 2, w, 2);
    for (let i = 0; i < 12; i++) g.fillRect(r() * w, r() * h, 1.5, (20 + r() * 40) * (h / 256));
  }, compact ? 1 : 2);
}

export function makeStoneBlockTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 128 : 256;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_stone', sz, sz, (g, w, h) => {
    const r = rallyRng(71);
    g.fillStyle = '#6f6a62';
    g.fillRect(0, 0, w, h);
    const rows = 8;
    for (let y = 0; y < rows; y++) {
      let x = (y % 2) * (16 * (w / 256));
      const rh = h / rows;
      while (x < w) {
        const bw = (24 + r() * 26) * (w / 256);
        const l = 100 + r() * 50;
        g.fillStyle = `rgb(${l},${l - 4},${l - 12})`;
        g.fillRect(x + 1, y * rh + 1, bw - 2, rh - 2);
        x += bw;
      }
    }
    grain(g, w, h, r, Math.round(2500 * gScale), ['#4f4b45', '#9b968c'], compact ? 1.5 : 2);
  }, compact ? 1 : 2);
}

export function makeWoodTexture(scene: Scene, compact = false): DynamicTexture {
  const sz = compact ? 128 : 256;
  const gScale = compact ? 0.35 : 1;
  return make(scene, 'rally_wood', sz, sz, (g, w, h) => {
    const r = rallyRng(83);
    g.fillStyle = '#7b5a3a';
    g.fillRect(0, 0, w, h);
    const plankW = Math.max(8, Math.round(16 * (w / 256)));
    for (let x = 0; x < w; x += plankW) {
      const l = 90 + r() * 40;
      g.fillStyle = `rgb(${l + 35},${l - 5},${l - 40})`;
      g.fillRect(x, 0, plankW - 1, h);
      g.fillStyle = 'rgba(30,18,8,0.5)';
      g.fillRect(x + plankW - 1, 0, 1, h);
    }
    grain(g, w, h, r, Math.round(1200 * gScale), ['#5a3f26', '#9a7550'], compact ? 1.5 : 2);
  }, compact ? 1 : 2);
}

/** Sign atlas 512x256: [chevron L][chevron R][hairpin triangle][danger !] each 128 wide x 128 high, row 2 = rally banners. */
export function makeSignAtlas(scene: Scene): DynamicTexture {
  return make(scene, 'rally_signs', 512, 256, (g) => {
    const board = (x: number, y: number, bg: string): void => {
      g.fillStyle = '#f4f4f0';
      g.fillRect(x, y, 128, 128);
      g.fillStyle = bg;
      g.fillRect(x + 6, y + 6, 116, 116);
    };
    const chev = (x: number, dir: number): void => {
      board(x, 0, '#f5c518');
      g.strokeStyle = '#111';
      g.lineWidth = 14;
      g.lineJoin = 'miter';
      for (const oy of [-24, 18]) {
        g.beginPath();
        g.moveTo(x + 64 - dir * 22, 22 + 28 + oy);
        g.lineTo(x + 64 + dir * 22, 64 + oy + 14);
        g.lineTo(x + 64 - dir * 22, 64 + oy + 50 - 14 + 14);
        g.stroke();
      }
    };
    chev(0, -1);
    chev(128, 1);
    // triangle warning
    g.fillStyle = '#f4f4f0';
    g.fillRect(256, 0, 128, 128);
    g.fillStyle = '#d62a24';
    g.beginPath();
    g.moveTo(320, 8);
    g.lineTo(378, 114);
    g.lineTo(262, 114);
    g.closePath();
    g.fill();
    g.fillStyle = '#fafafa';
    g.beginPath();
    g.moveTo(320, 30);
    g.lineTo(362, 106);
    g.lineTo(278, 106);
    g.closePath();
    g.fill();
    g.strokeStyle = '#111';
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(300, 100);
    g.lineTo(300, 70);
    g.quadraticCurveTo(300, 50, 322, 50);
    g.lineTo(340, 50);
    g.stroke();
    // danger
    board(384, 0, '#d62a24');
    g.fillStyle = '#fff';
    g.font = 'bold 96px sans-serif';
    g.textAlign = 'center';
    g.fillText('!', 448, 98);
    // banners (row 2)
    g.fillStyle = '#1b2a3a';
    g.fillRect(0, 128, 512, 128);
    g.fillStyle = '#f2f2f2';
    g.font = 'bold 54px sans-serif';
    g.fillText('MOUNTAIN DESCENT', 256, 196);
    g.fillStyle = '#e8532a';
    g.fillRect(0, 128, 512, 10);
    g.fillRect(0, 246, 512, 10);
  });
}

export function makeBannerTexture(scene: Scene, text: string, bg: string, fg: string): DynamicTexture {
  return make(scene, 'rally_banner_' + text, 512, 128, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.fillRect(0, 0, w, 8);
    g.fillRect(0, h - 8, w, 8);
    let size = 64;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    do {
      g.font = `bold ${size}px sans-serif`;
      size -= 4;
    } while (g.measureText(text).width > w - 40 && size > 14);
    g.fillText(text, w / 2, h / 2 + 2);
  });
}

export function makeTapeTexture(scene: Scene): DynamicTexture {
  return make(scene, 'rally_tape', 64, 64, (g, w, h) => {
    g.fillStyle = '#f4f4f4';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#d62a24';
    for (let i = -2; i < 6; i++) {
      g.beginPath();
      g.moveTo(i * 16, 0);
      g.lineTo(i * 16 + 8, 0);
      g.lineTo(i * 16 + 8 + h, h);
      g.lineTo(i * 16 + h, h);
      g.fill();
    }
  });
}

export function makeCheckerTexture(scene: Scene): DynamicTexture {
  return make(scene, 'rally_checker', 128, 128, (g) => {
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4';
        g.fillRect(x * 16, y * 16, 16, 16);
      }
  });
}

export function makeWaterTexture(scene: Scene): DynamicTexture {
  return make(scene, 'rally_water', 128, 256, (g, w, h) => {
    const r = rallyRng(97);
    g.fillStyle = '#6ea3b8';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(235,245,250,${0.12 + r() * 0.35})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 3, 8 + r() * 30);
    }
  });
}
