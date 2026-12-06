import { DynamicTexture, Scene, Texture } from '@babylonjs/core';

function makeCanvasTexture(
  name: string,
  scene: Scene,
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  uScale = 1,
  vScale = 1,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  draw(ctx, size);
  tex.update();
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

export function getGraniteTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'granite_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#4B5563';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 650; i++) {
        const x = ((i * 73) % s);
        const y = ((i * 137) % s);
        const r = 2 + (i % 6);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.18)';
        ctx.fillRect(x, y, r, r);
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, s - 8, s - 8);
      ctx.beginPath();
      ctx.moveTo(0, s / 2);
      ctx.lineTo(s, s / 2);
      ctx.moveTo(s / 2, 0);
      ctx.lineTo(s / 2, s / 2);
      ctx.stroke();
    },
    2,
    2,
  );
}

export function getWoodTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'wood_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#78350F';
      ctx.fillRect(0, 0, s, s);
      const planks = 6;
      const ph = s / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#92400E' : '#7C2D12';
        ctx.fillRect(0, i * ph + 2, s, ph - 4);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fillRect(0, i * ph, s, 3);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        for (let g = 0; g < 18; g++) {
          ctx.fillRect((g * 29 + i * 17) % s, i * ph + 8 + (g % 3) * 7, 26, 2);
        }
      }
    },
    2,
    2,
  );
}

export function getCityDeckTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'city_deck_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      for (let x = 0; x <= s; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, s);
        ctx.stroke();
      }
      for (let y = 0; y <= s; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(s, y);
        ctx.stroke();
      }
      // Subtle safety trim dashes
      ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
      ctx.fillRect(0, 0, s, 8);
      ctx.fillRect(0, s - 8, s, 8);
    },
    2,
    2,
  );
}

export function getSkyscraperFacadeTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'skyscraper_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, s, s);
      const cols = 8;
      const rows = 16;
      const cw = s / cols;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const lit = ((r * 13 + c * 7) % 5) !== 0;
          if (lit) {
            ctx.fillStyle = (r + c) % 4 === 0 ? '#FDE68A' : '#38BDF8';
            ctx.globalAlpha = 0.35 + ((r * c) % 4) * 0.14;
            ctx.fillRect(c * cw + 4, r * rh + 3, cw - 8, rh - 6);
          }
        }
      }
      ctx.globalAlpha = 1;
    },
    1,
    3,
  );
}

export function getBasaltTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'basalt_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#1C1917';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 400; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.28)';
        ctx.fillRect((i * 59) % s, (i * 97) % s, 8, 8);
      }
      // Subtle ember fissures
      ctx.strokeStyle = 'rgba(249, 115, 22, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(95, 110);
      ctx.lineTo(70, 256);
      ctx.moveTo(190, 0);
      ctx.lineTo(155, 145);
      ctx.lineTo(220, 256);
      ctx.stroke();
    },
    2,
    2,
  );
}

export function getIceTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'ice_tex',
    scene,
    256,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, s, s);
      grad.addColorStop(0, '#BAE6FD');
      grad.addColorStop(0.5, '#7DD3FC');
      grad.addColorStop(1, '#E0F2FE');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 12; i++) {
        ctx.beginPath();
        ctx.moveTo((i * 43) % s, 0);
        ctx.lineTo(((i + 3) * 57) % s, s);
        ctx.stroke();
      }
    },
    2,
    2,
  );
}

export function getTempleTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'temple_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 4;
      for (let y = 0; y < s; y += 64) {
        for (let x = 0; x < s; x += 64) {
          ctx.fillStyle = ((x + y) / 64) % 2 === 0 ? '#475569' : '#334155';
          ctx.fillRect(x + 2, y + 2, 60, 60);
          ctx.strokeRect(x, y, 64, 64);
        }
      }
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
      ctx.lineWidth = 3;
      ctx.strokeRect(6, 6, s - 12, s - 12);
    },
    2,
    2,
  );
}

export function getFinishTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'finish_tex',
    scene,
    256,
    (ctx, s) => {
      const cells = 8;
      const step = s / cells;
      for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#F8FAFC' : '#0F172A';
          ctx.fillRect(x * step, y * step, step, step);
        }
      }
    },
    3,
    1,
  );
}

export function getTetherTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'tether_tex',
    scene,
    128,
    (ctx, s) => {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 7;
      for (let i = -s; i < s * 2; i += 22) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + s, s);
        ctx.stroke();
      }
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 3;
      for (let i = -s + 11; i < s * 2; i += 22) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + s, s);
        ctx.stroke();
      }
    },
    1,
    10,
  );
}

export function getHazardStripeTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'hazard_tex',
    scene,
    128,
    (ctx, s) => {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#F59E0B';
      for (let i = -s; i < s * 2; i += 32) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + 16, 0);
        ctx.lineTo(i + 16 + s, s);
        ctx.lineTo(i + s, s);
        ctx.closePath();
        ctx.fill();
      }
    },
    2,
    1,
  );
}

export function getConveyorTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'conveyor_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = '#0F172A';
      for (let y = 0; y < s; y += 32) {
        ctx.fillRect(0, y, s, 4);
      }
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      for (let y = 24; y < s; y += 64) {
        ctx.beginPath();
        ctx.moveTo(36, y + 26);
        ctx.lineTo(s * 0.5, y);
        ctx.lineTo(s - 36, y + 26);
        ctx.stroke();
      }
    },
    1,
    3,
  );
}

export function getMudTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'mud_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#5C3A21';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 90; i++) {
        const x = (i * 79) % s;
        const y = (i * 113) % s;
        const r = 10 + (i % 20);
        ctx.fillStyle = i % 3 === 0 ? 'rgba(63, 98, 18, 0.36)' : 'rgba(41, 24, 12, 0.45)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    2,
    2,
  );
}

export function getCaveRockTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'cave_rock_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#1E1B4B';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(56, 189, 248, 0.08)' : 'rgba(15, 23, 42, 0.36)';
        ctx.fillRect((i * 53) % s, (i * 89) % s, 10, 10);
      }
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(80, 120);
      ctx.lineTo(40, 256);
      ctx.moveTo(185, 0);
      ctx.lineTo(150, 130);
      ctx.lineTo(225, 256);
      ctx.stroke();
    },
    2,
    2,
  );
}

export function getJungleTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'jungle_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#365314';
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(20, 83, 45, 0.55)';
      ctx.lineWidth = 4;
      for (let y = 0; y < s; y += 64) {
        for (let x = 0; x < s; x += 64) {
          ctx.fillStyle = ((x + y) / 64) % 2 === 0 ? '#3F6212' : '#4D7C0F';
          ctx.fillRect(x + 2, y + 2, 60, 60);
          ctx.strokeRect(x, y, 64, 64);
        }
      }
      ctx.fillStyle = 'rgba(132, 204, 22, 0.25)';
      for (let i = 0; i < 36; i++) {
        ctx.beginPath();
        ctx.arc((i * 71) % s, (i * 97) % s, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    2,
    2,
  );
}

export function getPortContainerTexture(scene: Scene): DynamicTexture {
  return makeCanvasTexture(
    'port_container_tex',
    scene,
    256,
    (ctx, s) => {
      ctx.fillStyle = '#64748B';
      ctx.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 16) {
        ctx.fillStyle = (x / 16) % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.18)';
        ctx.fillRect(x, 0, 8, s);
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, s - 8, s - 8);
    },
    2,
    2,
  );
}
