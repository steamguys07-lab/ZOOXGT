/**
 * Candy World — procedural textures (small, mip-mapped, generated once on a canvas).
 * Every texture is tiny (<= 512 px) so it stays cheap on mid-range Android GPUs.
 */
import { DynamicTexture, Scene, Texture } from '@babylonjs/core';

export function candyRng(seed: number): () => number {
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
  clampU = false,
): DynamicTexture {
  const t = new DynamicTexture(name, { width: w, height: h }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  draw(g, w, h);
  t.update(true);
  t.wrapU = clampU ? Texture.CLAMP_ADDRESSMODE : Texture.WRAP_ADDRESSMODE;
  t.wrapV = Texture.WRAP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 4;
  return t;
}

/** Dark chocolate asphalt with sugar edge lines and a pink dashed centre line. u = across, v = along (24 m / tile). */
export function makeChocolateRoadTexture(scene: Scene): DynamicTexture {
  return make(
    scene,
    'candy_road_tex',
    256,
    512,
    (g, w, h) => {
      const r = candyRng(11);
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#3a2218');
      grad.addColorStop(0.5, '#47291c');
      grad.addColorStop(1, '#3a2218');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);
      // chocolate-bar segments (very subtle bevel grid)
      g.strokeStyle = 'rgba(20,10,6,0.55)';
      g.lineWidth = 3;
      for (let i = 0; i <= 4; i++) {
        g.beginPath();
        g.moveTo(0, (i * h) / 4);
        g.lineTo(w, (i * h) / 4);
        g.stroke();
      }
      g.strokeStyle = 'rgba(120,76,52,0.28)';
      g.lineWidth = 2;
      for (let i = 0; i <= 4; i++) {
        g.beginPath();
        g.moveTo(0, (i * h) / 4 + 3);
        g.lineTo(w, (i * h) / 4 + 3);
        g.stroke();
      }
      // tyre-polished racing groove (lighter, lower grain) on both lanes
      g.fillStyle = 'rgba(95,60,42,0.20)';
      g.fillRect(w * 0.24, 0, w * 0.12, h);
      g.fillRect(w * 0.64, 0, w * 0.12, h);
      // grain
      for (let i = 0; i < 2600; i++) {
        const a = 0.05 + r() * 0.12;
        g.fillStyle = r() > 0.5 ? `rgba(255,220,190,${a})` : `rgba(10,4,2,${a * 1.6})`;
        g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
      }
      // sugar edge lines
      g.fillStyle = '#fff6ea';
      g.fillRect(w * 0.055, 0, 7, h);
      g.fillRect(w * 0.945 - 7, 0, 7, h);
      // dashed pink/white centre line (2 dashes per tile = 12 m period)
      for (let i = 0; i < 2; i++) {
        g.fillStyle = '#ff8fc8';
        g.fillRect(w * 0.5 - 4, i * (h / 2) + h * 0.06, 8, h * 0.24);
      }
      // lane arrows (very faint sprinkles)
      for (let i = 0; i < 26; i++) {
        g.fillStyle = ['#ff8fc8', '#8ad4ff', '#ffe27a', '#9bf0c8'][i % 4];
        g.globalAlpha = 0.5;
        g.save();
        g.translate(w * (0.14 + r() * 0.72), r() * h);
        g.rotate(r() * Math.PI);
        g.fillRect(-4, -1.2, 8, 2.4);
        g.restore();
        g.globalAlpha = 1;
      }
    },
    true,
  );
}

/** Red / white candy-cane curb stripes. 1 tile = 4 m. */
export function makeCurbTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_curb_tex', 64, 64, (g, w, h) => {
    g.fillStyle = '#ff3d6e';
    g.fillRect(0, 0, w, h / 2);
    g.fillStyle = '#fff8f0';
    g.fillRect(0, h / 2, w, h / 2);
    g.fillStyle = 'rgba(255,255,255,0.28)';
    g.fillRect(0, 0, w, 6);
  });
}

/** Cookie / biscuit verge. */
export function makeBiscuitTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_biscuit_tex', 256, 256, (g, w, h) => {
    const r = candyRng(23);
    g.fillStyle = '#d9a35f';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = r() > 0.5 ? 'rgba(150,92,38,0.28)' : 'rgba(255,224,160,0.28)';
      g.fillRect(r() * w, r() * h, 2 + r() * 4, 2 + r() * 4);
    }
    for (let i = 0; i < 36; i++) {
      g.fillStyle = '#4a2a1a';
      g.beginPath();
      g.ellipse(r() * w, r() * h, 3 + r() * 5, 2 + r() * 4, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Pastel frosting ground with sprinkles. */
export function makeFrostingGroundTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_ground_tex', 512, 512, (g, w, h) => {
    const r = candyRng(37);
    g.fillStyle = '#ffd0e6';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 30 + r() * 80;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      const c = ['255,236,246', '255,190,222', '215,196,255', '190,236,255'][i % 4];
      gr.addColorStop(0, `rgba(${c},0.5)`);
      gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr;
      for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) {
        g.save();
        g.translate(ox, oy);
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        g.restore();
      }
    }
    const cols = ['#ff5fa2', '#4fc3f7', '#ffd54f', '#7be0b0', '#b388ff', '#ffffff'];
    for (let i = 0; i < 260; i++) {
      g.save();
      g.translate(r() * w, r() * h);
      g.rotate(r() * Math.PI);
      g.fillStyle = cols[i % cols.length];
      g.fillRect(-4, -1.4, 8, 2.8);
      g.restore();
    }
  });
}

/** Layered cake side wall: v tiles every 2 m of height. */
export function makeCakeLayersTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_cake_tex', 128, 128, (g, w, h) => {
    const r = candyRng(51);
    const bands: [string, number][] = [
      ['#fff1f6', 0.18],
      ['#f4c27a', 0.28],
      ['#ff8ab8', 0.12],
      ['#5a301d', 0.28],
      ['#f6e2b0', 0.14],
    ];
    let y = 0;
    for (const [c, f] of bands) {
      g.fillStyle = c;
      g.fillRect(0, y, w, f * h + 1);
      y += f * h;
    }
    for (let i = 0; i < 380; i++) {
      g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    // icing drip along the top
    g.fillStyle = '#fff1f6';
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.ellipse((i + 0.5) * (w / 8), h * 0.16, w / 18, 6 + r() * 10, 0, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Golden waffle grid used for tunnels. */
export function makeWaffleTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_waffle_tex', 128, 128, (g, w, h) => {
    g.fillStyle = '#e0a550';
    g.fillRect(0, 0, w, h);
    const n = 4;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const gr = g.createLinearGradient(0, 0, w / n, h / n);
      gr.addColorStop(0, '#b46f2a');
      gr.addColorStop(1, '#f0bd6b');
      g.fillStyle = gr;
      g.fillRect(i * (w / n) + 4, j * (h / n) + 4, w / n - 8, h / n - 8);
    }
  });
}

/** Black & white finish checker. u = across, v = along. */
export function makeCandyCheckerTexture(scene: Scene): DynamicTexture {
  return make(
    scene,
    'candy_checker_tex',
    256,
    64,
    (g, w, h) => {
      const cols = 16;
      const rows = 4;
      const cw = w / cols;
      const ch = h / rows;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        g.fillStyle = (i + j) % 2 === 0 ? '#fffaf2' : '#2a1610';
        g.fillRect(i * cw, j * ch, cw + 1, ch + 1);
      }
    },
    true,
  );
}

/** Animated boost chevrons (scrolled by vOffset). */
export function makeCandyBoostTexture(scene: Scene): DynamicTexture {
  return make(
    scene,
    'candy_boost_tex',
    128,
    256,
    (g, w, h) => {
      const bg = g.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, '#2b0f4a');
      bg.addColorStop(0.5, '#4b1a86');
      bg.addColorStop(1, '#2b0f4a');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        const y = i * (h / 4);
        g.fillStyle = i % 2 === 0 ? '#5ef2ff' : '#ff7ad9';
        g.beginPath();
        g.moveTo(w * 0.1, y + h / 4);
        g.lineTo(w * 0.5, y + h / 16);
        g.lineTo(w * 0.9, y + h / 4);
        g.lineTo(w * 0.9, y + h / 4 - 22);
        g.lineTo(w * 0.5, y - 6 + h / 16);
        g.lineTo(w * 0.1, y + h / 4 - 22);
        g.closePath();
        g.fill();
      }
      g.strokeStyle = '#fff3a0';
      g.lineWidth = 6;
      g.strokeRect(3, 0, w - 6, h);
    },
    true,
  );
}

/** Launch ramp surface: candy wafer with diagonal stripes. */
export function makeCandyRampTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_ramp_tex', 128, 128, (g, w, h) => {
    g.fillStyle = '#fff3d6';
    g.fillRect(0, 0, w, h);
    for (let i = -4; i < 8; i++) {
      g.fillStyle = i % 2 === 0 ? '#ff6fa8' : '#59d3ff';
      g.beginPath();
      g.moveTo(i * 32, 0);
      g.lineTo(i * 32 + 22, 0);
      g.lineTo(i * 32 + 22 - h, h);
      g.lineTo(i * 32 - h, h);
      g.closePath();
      g.fill();
    }
  });
}

/** Swirl for lollipop discs (light greys so vertex colours tint it). */
export function makeSwirlTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_swirl_tex', 128, 128, (g, w, h) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    g.translate(w / 2, h / 2);
    const arms = 6;
    for (let a = 0; a < arms; a++) {
      g.fillStyle = '#b9b9b9';
      g.beginPath();
      g.moveTo(0, 0);
      for (let s = 0; s <= 40; s++) {
        const t = s / 40;
        const ang = (a / arms) * Math.PI * 2 + t * 2.4;
        g.lineTo(Math.cos(ang) * t * w * 0.5, Math.sin(ang) * t * w * 0.5);
      }
      for (let s = 40; s >= 0; s--) {
        const t = s / 40;
        const ang = (a / arms) * Math.PI * 2 + t * 2.4 + 0.5;
        g.lineTo(Math.cos(ang) * t * w * 0.5, Math.sin(ang) * t * w * 0.5);
      }
      g.closePath();
      g.fill();
    }
  });
}

export function makeBannerTexture(scene: Scene, text: string, bg: string, fg: string): DynamicTexture {
  const t = new DynamicTexture('candy_banner_' + text, { width: 512, height: 128 }, scene, true);
  const g = t.getContext() as CanvasRenderingContext2D;
  const gr = g.createLinearGradient(0, 0, 512, 0);
  gr.addColorStop(0, bg);
  gr.addColorStop(1, '#ff9ad2');
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 8;
  g.strokeRect(6, 6, 500, 116);
  let fs = 64;
  g.font = `bold ${fs}px sans-serif`;
  while (g.measureText(text).width > 440 && fs > 24) {
    fs -= 2;
    g.font = `bold ${fs}px sans-serif`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillText(text, 258, 70);
  g.fillStyle = fg;
  g.fillText(text, 256, 66);
  t.update(true);
  return t;
}

/** Chevron signboard (curve warning). */
export function makeChevronTexture(scene: Scene): DynamicTexture {
  return make(
    scene,
    'candy_chevron_tex',
    128,
    128,
    (g, w, h) => {
      g.fillStyle = '#ffe27a';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#3a2218';
      g.lineWidth = 16;
      g.lineJoin = 'round';
      for (let i = 0; i < 2; i++) {
        g.beginPath();
        g.moveTo(w * 0.28, h * (0.12 + i * 0.4));
        g.lineTo(w * 0.72, h * (0.34 + i * 0.4));
        g.lineTo(w * 0.28, h * (0.56 + i * 0.4));
        g.stroke();
      }
      g.strokeStyle = '#ff3d6e';
      g.lineWidth = 10;
      g.strokeRect(5, 5, w - 10, h - 10);
    },
    true,
  );
}

/** Sticky caramel: amber gradient with glossy streaks and bubbles. v tiles every 8 m. */
export function makeCaramelTexture(scene: Scene): DynamicTexture {
  return make(scene, 'candy_caramel_tex', 256, 256, (g, w, h) => {
    const r = candyRng(77);
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#f0a22e');
    gr.addColorStop(0.5, '#d9801a');
    gr.addColorStop(1, '#f2b04a');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = `rgba(255,226,150,${0.18 + r() * 0.25})`;
      g.lineWidth = 3 + r() * 6;
      g.beginPath();
      const y0 = r() * h;
      g.moveTo(-10, y0);
      g.bezierCurveTo(w * 0.3, y0 + (r() - 0.5) * 80, w * 0.6, y0 + (r() - 0.5) * 80, w + 10, y0 + (r() - 0.5) * 60);
      g.stroke();
    }
    for (let i = 0; i < 40; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 2 + r() * 6;
      g.fillStyle = 'rgba(120,60,0,0.25)';
      g.beginPath();
      g.arc(x, y, rad, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,240,190,0.55)';
      g.beginPath();
      g.arc(x - rad * 0.3, y - rad * 0.3, rad * 0.35, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = 'rgba(120,60,0,0.45)';
    g.lineWidth = 10;
    g.strokeRect(0, -4, w, h + 8);
  }, true);
}
