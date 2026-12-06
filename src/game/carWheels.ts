/**
 * Wheel and spoiler geometry for the Hot-Wheels style cars.
 *
 * A wheel is authored on the X axis with the outer face looking towards +x.
 * The rig builds the master meshes once per car and instances them four times,
 * so a whole set of wheels costs only a handful of draw calls.
 */
import { Matrix } from '@babylonjs/core';
import type { CarSpoilerId, CarWheelId } from '../shared/types.ts';
import {
  airfoilVD,
  boxVD,
  cylVD,
  GeoBatch,
  latheVD,
  loftVD,
  taperBoxVD,
  torusVD,
  tubeVD,
  xf,
} from './carGeometry.ts';

export interface WheelDims {
  tireRadius: number;
  tireWidth: number;
  /** Visual rim radius (inside the tire). */
  rimRadius: number;
}

export function wheelDims(wheelId: CarWheelId, radius: number, width: number): WheelDims {
  const isTruck = wheelId === 'truck' || wheelId === 'offroad_spike';
  const isRace = wheelId === 'racing' || wheelId === 'aero_disc' || wheelId === 'sawblade';
  const isFut = wheelId === 'future' || wheelId === 'holo_ring';
  const tireScale = isTruck ? 1.14 : isRace ? 1.02 : isFut ? 0.99 : 1.0;
  const r = radius * tireScale;
  const w = width * (isTruck ? 1.2 : isRace ? 1.12 : 1.0);
  return { tireRadius: r, tireWidth: w, rimRadius: r * 0.68 };
}

/**
 * Material keys used: rubber, rim, rimdark, chrome, disc, glow (spinning part)
 * and cal (caliper, static).
 */
export function fillWheel(
  wheelId: CarWheelId,
  radius: number,
  width: number,
  low: boolean,
  spin: GeoBatch,
  stat: GeoBatch,
): void {
  const { tireRadius: r, tireWidth: w, rimRadius: rr } = wheelDims(wheelId, radius, width);
  const seg = low ? 18 : 32;
  const tess = low ? 10 : 18;
  const isTruck = wheelId === 'truck' || wheelId === 'offroad_spike';
  const isSlick = wheelId === 'racing' || wheelId === 'future' || wheelId === 'aero_disc' || wheelId === 'holo_ring';

  /* ---- Tire: rounded sidewalls + tread grooves ---- */
  const groove = isSlick ? 0 : isTruck ? 0.045 : 0.025;
  const prof: [number, number][] = [
    [-0.46 * w, 0.66 * r],
    [-0.5 * w, 0.74 * r],
    [-0.5 * w, 0.88 * r],
    [-0.43 * w, 0.975 * r],
    [-0.33 * w, r],
  ];
  if (groove > 0 && !low) {
    for (const cx of [-0.17 * w, 0.17 * w]) {
      prof.push([cx - 0.09 * w, r], [cx - 0.05 * w, r - groove * r], [cx + 0.05 * w, r - groove * r], [cx + 0.09 * w, r]);
    }
    prof.push([0.33 * w, r]);
  } else {
    prof.push([0.33 * w, r]);
  }
  prof.push([0.43 * w, 0.975 * r], [0.5 * w, 0.88 * r], [0.5 * w, 0.74 * r], [0.46 * w, 0.66 * r], [-0.46 * w, 0.66 * r], [-0.46 * w, 0.66 * r + 0.0001]);
  prof.pop();
  spin.add('rubber', latheVD(prof, seg));

  if (isTruck && !low) {
    const n = 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      spin.add(
        wheelId === 'offroad_spike' && i % 2 === 0 ? 'chrome' : 'rubber',
        boxVD(w * 0.34, 0.07, r * 0.16),
        xf([w * (i % 2 === 0 ? -0.3 : 0.3), Math.cos(a) * (r + 0.012), Math.sin(a) * (r + 0.012)], [a, 0, 0]),
        true,
      );
    }
  }
  if (wheelId === 'future' || wheelId === 'holo_ring' || wheelId === 'aero_disc') {
    spin.add('glow', torusVD(r * 1.7, 0.028, low ? 18 : 32), xf([0.495 * w, 0, 0], [0, 0, Math.PI / 2]));
  }
  if (wheelId === 'racing' || wheelId === 'sawblade') {
    // sidewall stripe
    spin.add('chrome', torusVD(r * 1.62, 0.014, low ? 18 : 32), xf([0.499 * w, 0, 0], [0, 0, Math.PI / 2]), true);
  }

  /* ---- Rim hoop ---- */
  const hoopKey = wheelId === 'dark' || wheelId === 'future' || wheelId === 'sawblade' ? 'rimdark' : 'rim';
  spin.add(
    hoopKey,
    latheVD(
      [
        [-0.46 * w, rr * 0.78],
        [-0.5 * w, rr * 0.84],
        [-0.5 * w, rr * 1.02],
        [0.5 * w, rr * 1.02],
        [0.5 * w, rr * 0.84],
        [0.46 * w, rr * 0.78],
        [-0.46 * w, rr * 0.78],
      ],
      seg,
    ),
  );
  if (wheelId === 'dark' || wheelId === 'sawblade') {
    spin.add('rim', torusVD(rr * 2.04, 0.022, seg), xf([0.5 * w, 0, 0], [0, 0, Math.PI / 2]), true);
  }
  // barrel disc behind the spokes (dark) so the wheel never looks hollow (skip for hubless holo_ring)
  if (wheelId !== 'holo_ring') {
    spin.add('disc', cylVD(0.02, rr * 1.5, rr * 1.5, seg), xf([-0.2 * w, 0, 0], [0, 0, Math.PI / 2]), true);
  }

  /* ---- Spokes ---- */
  const faceX = 0.34 * w;
  const spokeKey = wheelId === 'dark' || wheelId === 'future' ? 'rimdark' : 'rim';
  const spoke = (theta: number, len: number, thick: number, wBase: number, wTip: number, rad: number, key: string, twist = 0, xOff = 0) => {
    const vd = taperBoxVD(thick, len, wBase, wTip);
    if (twist) vd.transform(Matrix.RotationY(twist));
    spin.add(key, vd, xf([faceX + xOff, Math.cos(theta) * rad, Math.sin(theta) * rad], [theta, 0, 0]));
  };
  const spokeStart = rr * 0.16;
  const spokeEnd = rr * 0.86;
  const spokeLen = spokeEnd - spokeStart;
  const spokeMid = (spokeEnd + spokeStart) / 2;

  if (wheelId === 'racing') {
    // five twin-spoke pairs, centre-lock nut
    for (let s = 0; s < 5; s++) {
      const base = (s / 5) * Math.PI * 2;
      for (const d of [-0.12, 0.12]) {
        spoke(base + d, spokeLen, 0.05 * w + 0.012, 0.05, 0.035, spokeMid, spokeKey, 0, 0);
      }
    }
    spin.add('rim', cylVD(0.07 * w + 0.03, rr * 0.34, rr * 0.34, 8), xf([faceX + 0.04, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('cal', cylVD(0.04, rr * 0.18, rr * 0.18, 6), xf([faceX + 0.075 * w + 0.03, 0, 0], [0, 0, Math.PI / 2]), true);
  } else if (wheelId === 'default') {
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2;
      spoke(a, spokeLen, 0.06 * w + 0.012, 0.14, 0.07, spokeMid, spokeKey);
    }
    spin.add('chrome', cylVD(0.08 * w + 0.03, rr * 0.34, rr * 0.3, tess), xf([faceX + 0.04, 0, 0], [0, 0, Math.PI / 2]));
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + 0.5;
      spin.add('chrome', cylVD(0.02, 0.03, 0.03, 6), xf([0.5 * w + 0.002, Math.cos(a) * rr * 0.92, Math.sin(a) * rr * 0.92], [0, 0, Math.PI / 2]), true);
    }
  } else if (wheelId === 'truck' || wheelId === 'offroad_spike') {
    for (let s = 0; s < 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      spoke(a, spokeLen, 0.09 * w + 0.02, 0.26, 0.13, spokeMid, 'rim');
    }
    spin.add('chrome', cylVD(0.1 * w + 0.03, rr * 0.5, rr * 0.5, tess), xf([faceX + 0.045, 0, 0], [0, 0, Math.PI / 2]));
    for (let b = 0; b < 10; b++) {
      const a = (b / 10) * Math.PI * 2;
      spin.add('chrome', cylVD(0.035, 0.05, 0.05, 6), xf([0.5 * w + 0.006, Math.cos(a) * rr * 0.9, Math.sin(a) * rr * 0.9], [0, 0, Math.PI / 2]), true);
    }
    spin.add('rimdark', torusVD(rr * 1.84, 0.04, seg), xf([0.5 * w, 0, 0], [0, 0, Math.PI / 2]), true);
    if (wheelId === 'offroad_spike') {
      spin.add('chrome', cylVD(0.16 * w, 0.015, rr * 0.32, 8), xf([faceX + 0.14 * w, 0, 0], [0, 0, -Math.PI / 2]));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        spin.add('rim', cylVD(0.08 * w, 0.01, 0.055, 6), xf([0.52 * w, Math.cos(a) * rr * 0.88, Math.sin(a) * rr * 0.88], [0, 0, -Math.PI / 2]), true);
      }
    }
  } else if (wheelId === 'future') {
    for (let s = 0; s < 14; s++) {
      const a = (s / 14) * Math.PI * 2;
      spoke(a, spokeLen, 0.03 * w + 0.01, 0.12, 0.05, spokeMid, 'rim', 0.9);
    }
    spin.add('glow', torusVD(rr * 0.5, 0.03, tess), xf([faceX + 0.03, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('rimdark', cylVD(0.08 * w + 0.03, rr * 0.3, rr * 0.3, tess), xf([faceX + 0.04, 0, 0], [0, 0, Math.PI / 2]));
  } else if (wheelId === 'aero_disc') {
    spin.add('rim', cylVD(0.04 * w, rr * 1.86, rr * 1.86, seg), xf([faceX + 0.03, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('rimdark', cylVD(0.045 * w, rr * 1.1, rr * 1.1, tess), xf([faceX + 0.045, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('glow', torusVD(rr * 1.25, 0.025, seg), xf([faceX + 0.06, 0, 0], [0, 0, Math.PI / 2]));
    for (let s = 0; s < 10; s++) {
      const a = (s / 10) * Math.PI * 2;
      spoke(a, spokeLen * 0.45, 0.03 * w, 0.08, 0.03, rr * 0.72, 'chrome', 0.35, 0.03);
    }
  } else if (wheelId === 'sawblade') {
    for (let s = 0; s < 8; s++) {
      const a = (s / 8) * Math.PI * 2;
      spoke(a, spokeLen, 0.045 * w + 0.012, 0.17, 0.025, spokeMid, 'rim', 0.65);
    }
    spin.add('rimdark', cylVD(0.08 * w + 0.03, rr * 0.38, rr * 0.38, tess), xf([faceX + 0.04, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('chrome', cylVD(0.03, rr * 0.2, rr * 0.2, 8), xf([faceX + 0.085 * w + 0.03, 0, 0], [0, 0, Math.PI / 2]), true);
  } else if (wheelId === 'holo_ring') {
    spin.add('glow', torusVD(rr * 1.56, 0.032, seg), xf([faceX + 0.02, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('rim', torusVD(rr * 1.05, 0.026, seg), xf([faceX + 0.03, 0, 0], [0, 0, Math.PI / 2]));
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2;
      spoke(a, rr * 0.36, 0.035 * w, 0.055, 0.035, rr * 0.72, 'rimdark', 0.25);
    }
  } else {
    // dark: ten thin multi-spoke
    for (let s = 0; s < 10; s++) {
      const a = (s / 10) * Math.PI * 2;
      spoke(a, spokeLen, 0.04 * w + 0.01, 0.09, 0.045, spokeMid, spokeKey, 0.25);
    }
    spin.add('rimdark', cylVD(0.07 * w + 0.03, rr * 0.34, rr * 0.34, tess), xf([faceX + 0.04, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('rim', cylVD(0.02, rr * 0.16, rr * 0.16, 6), xf([faceX + 0.085 * w + 0.03, 0, 0], [0, 0, Math.PI / 2]), true);
  }

  /* ---- Brake disc + hub ---- */
  if (wheelId !== 'holo_ring') {
    const rd = rr * 0.74;
    spin.add('disc', cylVD(0.07 * w, rd * 2, rd * 2, seg), xf([0.02 * w, 0, 0], [0, 0, Math.PI / 2]));
    spin.add('chrome', cylVD(0.07 * w, rd * 1.2, rd * 1.2, tess), xf([0.12 * w, 0, 0], [0, 0, Math.PI / 2]), true);
    if (!low) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        spin.add('chrome', cylVD(0.075 * w, 0.02, 0.02, 6), xf([0.02 * w, Math.cos(a) * rd * 0.84, Math.sin(a) * rd * 0.84], [0, 0, Math.PI / 2]), true);
      }
    }
    // brake caliper (does not spin)
    const calA = 0.55;
    stat.add(
      'cal',
      taperBoxVD(0.2 * w, rd * 0.5, rd * 0.5, rd * 0.36),
      xf([0.02 * w, Math.sin(calA) * rd * 0.8, Math.cos(calA) * rd * 0.8], [Math.PI / 2 - calA + 0.1, 0, 0]),
      true,
    );
    stat.add('chrome', cylVD(0.1 * w, 0.03, 0.03, 6), xf([0.02 * w, Math.sin(calA) * rd * 0.55, Math.cos(calA) * rd * 0.55], [0, 0, Math.PI / 2]), true);
  }
}

/* -------------------------------------------------------------------------- */
/* Spoilers (player-selectable)                                               */
/* -------------------------------------------------------------------------- */

export function fillSpoiler(
  b: GeoBatch,
  spoilerId: CarSpoilerId,
  baseY: number,
  rearZ: number,
  low: boolean,
): void {
  if (spoilerId === 'none') return;
  const seg = low ? 6 : 8;

  if (spoilerId === 'street' || spoilerId === 'ducktail') {
    const pitch = spoilerId === 'ducktail' ? 0.36 : 0.16;
    const hOff = spoilerId === 'ducktail' ? 0.13 : 0.09;
    b.add('paint', airfoilVD(1.26, 0.3, 0.06, low ? 8 : 14), xf([0, baseY + hOff, rearZ - 0.02], [pitch, 0, 0]));
    b.add('carbon', airfoilVD(1.2, 0.1, 0.03, 8), xf([0, baseY + hOff + 0.04, rearZ - 0.14], [pitch + 0.14, 0, 0]), true);
    for (const sx of [-1, 1]) {
      b.add('paint', boxVD(0.035, 0.1, 0.3), xf([sx * 0.64, baseY + hOff + 0.02, rearZ - 0.02], [pitch, 0, 0]));
      b.add('carbon', boxVD(0.07, 0.1, 0.12), xf([sx * 0.36, baseY + 0.04, rearZ + 0.04]), true);
    }
    return;
  }

  if (spoilerId === 'monster_rack') {
    for (const sx of [-1, 1]) {
      b.add('dark', tubeVD([[sx * 0.58, baseY - 0.02, rearZ + 0.24], [sx * 0.46, baseY + 0.44, rearZ + 0.1], [sx * 0.46, baseY + 0.44, rearZ - 0.08]], 0.035, seg));
    }
    b.add('dark', boxVD(1.06, 0.06, 0.12), xf([0, baseY + 0.46, rearZ + 0.04]));
    for (const x of [-0.36, -0.12, 0.12, 0.36]) {
      b.add('chrome', cylVD(0.04, 0.14, 0.14, 10), xf([x, baseY + 0.49, rearZ + 0.08], [Math.PI / 2, 0, 0]), true);
      b.add('head', cylVD(0.04, 0.1, 0.1, 10), xf([x, baseY + 0.49, rearZ + 0.1], [Math.PI / 2, 0, 0]));
    }
    return;
  }

  if (spoilerId === 'jet_thrusters') {
    b.add('carbon', boxVD(1.02, 0.07, 0.22), xf([0, baseY + 0.16, rearZ - 0.04]));
    for (const sx of [-1, 1]) {
      b.add('dark', cylVD(0.55, 0.28, 0.24, 14), xf([sx * 0.34, baseY + 0.24, rearZ - 0.08], [Math.PI / 2, 0, 0]));
      b.add('chrome', torusVD(0.27, 0.03, 14), xf([sx * 0.34, baseY + 0.24, rearZ - 0.35], [Math.PI / 2, 0, 0]), true);
      b.add('accent', cylVD(0.08, 0.18, 0.18, 12), xf([sx * 0.34, baseY + 0.24, rearZ - 0.34], [Math.PI / 2, 0, 0]));
    }
    return;
  }

  if (spoilerId === 'halo_wing') {
    b.add('carbon', boxVD(1.1, 0.06, 0.18), xf([0, baseY + 0.18, rearZ]));
    for (const sx of [-1, 1]) {
      b.add('dark', boxVD(0.07, 0.24, 0.16), xf([sx * 0.36, baseY + 0.08, rearZ]));
      b.add('accent', torusVD(0.46, 0.045, 18), xf([sx * 0.42, baseY + 0.36, rearZ - 0.06], [0, 0, Math.PI / 2]));
    }
    b.add('paint', airfoilVD(1.48, 0.22, 0.045, 10), xf([0, baseY + 0.36, rearZ - 0.06], [0.1, 0, 0]));
    return;
  }

  if (spoilerId === 'plasma_arch') {
    b.add('carbon', boxVD(0.14, 0.22, 0.16), xf([-0.58, baseY + 0.08, rearZ - 0.02]));
    b.add('carbon', boxVD(0.14, 0.22, 0.16), xf([0.58, baseY + 0.08, rearZ - 0.02]));
    b.add(
      'accent',
      tubeVD(
        [
          [-0.6, baseY + 0.14, rearZ - 0.04],
          [-0.36, baseY + 0.44, rearZ - 0.08],
          [0, baseY + 0.54, rearZ - 0.1],
          [0.36, baseY + 0.44, rearZ - 0.08],
          [0.6, baseY + 0.14, rearZ - 0.04],
        ],
        0.042,
        seg,
      ),
    );
    return;
  }

  if (spoilerId === 'vortex_blades' || spoilerId === 'bat_fins') {
    const finSpan = spoilerId === 'bat_fins' ? 0.68 : 0.56;
    const tilt = spoilerId === 'bat_fins' ? 0.35 : 0.22;
    for (const sx of [-1, 1]) {
      b.add(
        'paint',
        airfoilVD(finSpan, 0.36, 0.055, 10),
        xf([sx * 0.52, baseY + 0.34, rearZ - 0.06], [0.14, sx * 0.15, sx * tilt]),
      );
      b.add('carbon', boxVD(0.05, 0.34, 0.22), xf([sx * 0.32, baseY + 0.16, rearZ]));
      if (spoilerId === 'bat_fins') {
        b.add('tail', boxVD(0.03, 0.22, 0.32), xf([sx * 0.82, baseY + 0.42, rearZ - 0.08], [0, 0, sx * -0.2]), true);
      } else {
        b.add('accent', boxVD(finSpan * 0.8, 0.018, 0.03), xf([sx * 0.52, baseY + 0.37, rearZ - 0.06], [0.14, sx * 0.15, sx * tilt]), true);
      }
    }
    return;
  }

  const turbo = spoilerId === 'turbo_blade' || spoilerId === 'f1_triplane';
  const h = spoilerId === 'f1_triplane' ? 0.52 : turbo ? 0.44 : 0.36;
  const span = spoilerId === 'cyber_wing' ? 1.66 : turbo ? 1.64 : 1.54;
  const yMain = baseY + h;

  for (const sx of [-1, 1]) {
    // swan-neck struts
    b.add(
      'carbon',
      tubeVD(
        [
          [sx * 0.4, baseY - 0.02, rearZ + 0.2],
          [sx * 0.4, baseY + h * 0.55, rearZ + 0.1],
          [sx * 0.4, yMain - 0.04, rearZ - 0.02],
        ],
        0.026,
        seg,
      ),
    );
    // endplates
    b.add(
      'dark',
      loftVD(
        [
          { z: 0.3, yb: -0.08, yt: 0.05, w: 0.016, n: 2.4 },
          { z: 0.0, yb: -0.14, yt: turbo ? 0.28 : 0.2, w: 0.02, n: 2.4 },
          { z: -0.3, yb: -0.06, yt: turbo ? 0.2 : 0.14, w: 0.014, n: 2.4 },
        ],
        10,
        2,
      ),
      xf([sx * (span / 2 + 0.01), yMain + 0.02, rearZ - 0.04]),
    );
    b.add('sec', boxVD(0.022, 0.05, 0.16), xf([sx * (span / 2 + 0.014), yMain + 0.04, rearZ - 0.02]), true);
  }
  b.add(spoilerId === 'cyber_wing' ? 'dark' : 'paint', airfoilVD(span, 0.36, 0.07, low ? 8 : 14), xf([0, yMain, rearZ - 0.04], [0.12, 0, 0]));
  b.add('carbon', airfoilVD(span * 0.96, 0.1, 0.035, 8), xf([0, yMain + 0.015, rearZ - 0.22], [0.3, 0, 0]), true);
  if (spoilerId === 'cyber_wing') {
    b.add('accent', boxVD(span * 0.94, 0.024, 0.04), xf([0, yMain + 0.035, rearZ - 0.04], [0.12, 0, 0]));
  } else if (spoilerId === 'f1_triplane') {
    b.add('paint', airfoilVD(span * 0.94, 0.24, 0.05, low ? 8 : 12), xf([0, yMain + 0.17, rearZ - 0.12], [0.22, 0, 0]));
    b.add('sec', airfoilVD(span * 0.88, 0.18, 0.04, low ? 8 : 12), xf([0, yMain - 0.14, rearZ + 0.02], [0.06, 0, 0]));
    b.add('carbon', boxVD(0.035, 0.36, 0.22), xf([0, yMain + 0.02, rearZ - 0.04]), true);
  } else if (turbo) {
    b.add('paint', airfoilVD(span * 0.92, 0.24, 0.05, low ? 8 : 12), xf([0, yMain + 0.19, rearZ - 0.12], [0.22, 0, 0]));
    b.add('sec', boxVD(span * 0.5, 0.012, 0.02), xf([0, yMain + 0.2, rearZ - 0.001]), true);
  } else {
    b.add('sec', boxVD(span * 0.4, 0.012, 0.02), xf([0, yMain + 0.045, rearZ + 0.08], [0.12, 0, 0]), true);
  }
}
