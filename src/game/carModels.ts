/**
 * Hand-designed "Hot Wheels premium" car bodies.
 *
 * Every body is a smooth lofted shell (see carGeometry.ts) plus dozens of
 * secondary details – intakes, splitters, light units, wings, pipes… – merged
 * per material by `GeoBatch`. Nothing here is a stack of plain cubes: the main
 * surfaces are curved, tapered and blended into the wheel arches.
 *
 * Coordinates: +z = front of the car, +y = up, x = lateral (symmetric parts are
 * authored for +x and mirrored with the *Sym helpers).
 */
import { Vector3 } from '@babylonjs/core';
import {
  airfoilVD,
  boxVD,
  cylVD,
  GeoBatch,
  loftVD,
  sphereVD,
  Station,
  surfacePatchVD,
  taperBoxVD,
  torusVD,
  tubeVD,
  V3,
  xf,
} from './carGeometry.ts';
import type { CarModelId } from '../shared/types.ts';

export interface CarMetrics {
  bodyWidth: number;
  bodyLength: number;
  wheelBaseFrontZ: number;
  wheelBaseRearZ: number;
  trackHalfX: number;
  wheelRadius: number;
  wheelWidth: number;
  hoodY: number;
  hoodZ: number;
  hoodPitch: number;
  hoodSize: number;
  rearDecalY: number;
  rearDecalZ: number;
  rearDecalSize: number;
  doorX: number;
  doorY: number;
  doorZ: number;
  seatY: number;
  seatZ: number;
  driverScale: number;
  wheelCenterY: number;
  wheelCenterZ: number;
  spoilerY: number;
  spoilerZ: number;
  exhaustY: number;
  exhaustZ: number;
  exhaustSpreadX: number;
}

export interface DecalPatch {
  z0: number;
  z1: number;
  a0: number;
  a1: number;
}

export interface CarBuildResult {
  /** Stations of the main shell – used to wrap decals onto the paint. */
  body: Station[];
  hood: DecalPatch;
  deck: DecalPatch;
  door: DecalPatch;
  /** Open-wheel cars expose their suspension arms. */
  openWheels: boolean;
  /** Anchor on the chassis for the suspension arms (x, y relative to wheel z). */
  armAnchor: { x: number; y: number };
  beacons: { red: V3; blue: V3; size: V3 } | null;
}

/* -------------------------------------------------------------------------- */
/* Builder helper                                                             */
/* -------------------------------------------------------------------------- */

class CB {
  readonly ring: number;
  readonly sub: number;
  readonly tess: number;
  readonly W: number;
  readonly Wb: number;

  constructor(
    readonly b: GeoBatch,
    readonly m: CarMetrics,
    readonly low: boolean,
  ) {
    this.ring = low ? 14 : 24;
    this.sub = low ? 2 : 3;
    this.tess = low ? 8 : 14;
    this.W = m.trackHalfX + m.wheelWidth / 2;
    this.Wb = m.trackHalfX - m.wheelWidth / 2 - 0.01;
  }

  loft(key: string, st: Station[], at?: V3, rot?: V3, detail = false): void {
    this.b.add(key, loftVD(st, this.ring, this.sub), at || rot ? xf(at, rot) : undefined, detail);
  }

  /** Loft authored on +x (use cx) and mirrored. */
  loftSym(key: string, st: Station[], detail = false): void {
    this.b.addSym(key, loftVD(st, this.ring, this.sub), undefined, detail);
  }

  box(key: string, size: V3, at: V3, rot?: V3, detail = false): void {
    this.b.add(key, boxVD(size[0], size[1], size[2]), xf(at, rot), detail);
  }

  boxSym(key: string, size: V3, at: V3, rot?: V3, detail = false): void {
    this.b.addSym(key, boxVD(size[0], size[1], size[2]), xf(at, rot), detail);
  }

  /** Cylinder along Z (pipes, lamps). */
  cylZ(key: string, len: number, d: number, at: V3, detail = false, dBack = d): void {
    this.b.add(key, cylVD(len, d, dBack, this.tess), xf(at, [Math.PI / 2, 0, 0]), detail);
  }

  cylZSym(key: string, len: number, d: number, at: V3, detail = false, dBack = d): void {
    this.b.addSym(key, cylVD(len, d, dBack, this.tess), xf(at, [Math.PI / 2, 0, 0]), detail);
  }

  /** Cylinder along X. */
  cylX(key: string, len: number, d: number, at: V3, detail = false): void {
    this.b.add(key, cylVD(len, d, d, this.tess), xf(at, [0, 0, Math.PI / 2]), detail);
  }

  /** Vertical cylinder. */
  cylY(key: string, h: number, dTop: number, dBot: number, at: V3, detail = false): void {
    this.b.add(key, cylVD(h, dTop, dBot, this.tess), xf(at), detail);
  }

  tube(key: string, path: V3[], r: number, detail = false): void {
    this.b.add(key, tubeVD(path, r, this.low ? 6 : 8), undefined, detail);
  }

  tubeSym(key: string, path: V3[], r: number, detail = false): void {
    this.b.addSym(key, tubeVD(path, r, this.low ? 6 : 8), undefined, detail);
  }

  wing(key: string, span: number, chord: number, thick: number, at: V3, rot?: V3, detail = false): void {
    this.b.add(key, airfoilVD(span, chord, thick, this.low ? 8 : 14), xf(at, rot), detail);
  }

  sphere(key: string, d: V3, at: V3, detail = false): void {
    this.b.add(key, sphereVD(d[0], d[1], d[2], this.low ? 6 : 10), xf(at), detail);
  }

  /**
   * Fender hump around a wheel. The underside is an arch concentric with the
   * wheel, the top blends back into the body line.
   */
  fender(
    zw: number,
    bodyTop: number,
    opts: { hump?: number; raScale?: number; inner?: number; outerGap?: number; key?: string } = {},
  ): void {
    const R = this.m.wheelRadius;
    const Ra = R * (opts.raScale ?? 1.22);
    const hump = opts.hump ?? 0.09;
    const innerX = opts.inner ?? this.Wb - 0.22;
    const outerX = this.W - (opts.outerGap ?? 0.015);
    const cx = (innerX + outerX) / 2;
    const w = (outerX - innerX) / 2;
    const us = [-1.5, -1.2, -0.9, -0.55, -0.25, 0, 0.25, 0.55, 0.9, 1.2, 1.5];
    const st: Station[] = us.map((u) => {
      const a = Math.abs(u);
      const archYb = a <= 1 ? R + Ra * Math.sqrt(1 - u * u) : R * (1 - 0.22 * ((a - 1) / 0.5));
      const archTop = R + Ra + hump;
      const s = Math.min(1, a / 1.5);
      const smooth = s * s * (3 - 2 * s);
      const yt = Math.max(archYb + 0.035, archTop + (bodyTop - archTop) * smooth);
      const taper = a > 1.2 ? 0.6 : 1;
      return {
        z: zw + u * Ra,
        yb: archYb,
        yt,
        w: w * taper,
        cx,
        n: 3.2,
        tt: 0.9,
      };
    });
    this.loftSym(opts.key ?? 'paint', st);
  }

  /** Two round / slim light units. */
  exhaust(count: 2 | 4, spread: number, y: number, z: number, d: number): void {
    const xs = count === 2 ? [spread] : [spread, spread * 0.55];
    for (const x of xs) {
      this.cylZSym('chrome', 0.34, d, [x, y, z + 0.04], false, d * 0.92);
      this.cylZSym('dark', 0.05, d * 0.74, [x, y, z - 0.13], true);
    }
  }

  mirrors(x: number, y: number, z: number): void {
    this.boxSym('dark', [0.14, 0.02, 0.025], [x - 0.07, y - 0.03, z - 0.02], undefined, true);
    this.b.addSym('paint', sphereVD(0.17, 0.095, 0.11, this.low ? 6 : 8), xf([x, y, z]), true);
  }

  /** Slim LED headlamp strip. */
  headStrip(x: number, y: number, z: number, len: number, yaw = 0.2, pitch = -0.14): void {
    this.b.addSym('head', boxVD(len, 0.055, 0.065), xf([x, y, z], [pitch, yaw, 0]));
    this.b.addSym('chrome', boxVD(len + 0.045, 0.08, 0.04), xf([x, y, z - 0.028], [pitch, yaw, 0]), true);
  }

  /** Round projector lamp (chrome bezel + emissive lens). */
  roundLamp(x: number, y: number, z: number, d: number, rotX = Math.PI / 2): void {
    this.b.addSym('chrome', cylVD(0.055, d * 1.2, d * 1.2, this.tess), xf([x, y, z], [rotX, 0, 0]), true);
    this.b.addSym('head', cylVD(0.065, d, d, this.tess), xf([x, y, z + 0.02], [rotX, 0, 0]));
  }

  interior(seatY: number, seatZ: number, dashZ: number, dashY: number, width: number): void {
    // bucket seat: base + back + headrest
    this.b.add(
      'seat',
      loftVD(
        [
          { z: seatZ + 0.28, yb: seatY - 0.04, yt: seatY + 0.05, w: 0.2, n: 3 },
          { z: seatZ, yb: seatY - 0.05, yt: seatY + 0.09, w: 0.24, n: 3 },
          { z: seatZ - 0.2, yb: seatY - 0.04, yt: seatY + 0.07, w: 0.23, n: 3 },
        ],
        this.low ? 10 : 14,
        2,
      ),
    );
    this.b.add(
      'seat',
      loftVD(
        [
          { z: seatZ - 0.14, yb: seatY + 0.02, yt: seatY + 0.55, w: 0.2, n: 3 },
          { z: seatZ - 0.2, yb: seatY + 0.02, yt: seatY + 0.6, w: 0.23, n: 3 },
          { z: seatZ - 0.27, yb: seatY + 0.03, yt: seatY + 0.55, w: 0.2, n: 3 },
        ],
        this.low ? 10 : 14,
        2,
      ),
      xf([0, 0, 0], [-0.14, 0, 0]),
    );
    this.b.add('dark', boxVD(width * 0.9, 0.04, 1.2), xf([0, seatY - 0.08, seatZ + 0.1]), true);
    // dash
    this.b.add('seat', airfoilVD(width, 0.34, 0.14, 10), xf([0, dashY, dashZ], [-0.12, 0, 0]));
    this.b.add('dark', airfoilVD(width * 0.84, 0.2, 0.05, 8), xf([0, dashY + 0.085, dashZ - 0.02], [-0.12, 0, 0]), true);
  }
}

/* -------------------------------------------------------------------------- */
/* 1. TURBO FORMULA – open-wheel race car                                      */
/* -------------------------------------------------------------------------- */

function formula(cb: CB): CarBuildResult {
  const body: Station[] = [
    { z: 1.64, yb: 0.2, yt: 0.265, w: 0.05, n: 2.4 },
    { z: 1.52, yb: 0.19, yt: 0.31, w: 0.12, n: 2.6 },
    { z: 1.2, yb: 0.19, yt: 0.36, w: 0.19 },
    { z: 0.8, yb: 0.19, yt: 0.42, w: 0.25, n: 3 },
    { z: 0.35, yb: 0.19, yt: 0.47, w: 0.29, n: 3.2 },
    { z: -0.15, yb: 0.2, yt: 0.5, w: 0.32, n: 3.2 },
    { z: -0.62, yb: 0.22, yt: 0.56, w: 0.34, n: 3 },
    { z: -1.05, yb: 0.26, yt: 0.52, w: 0.27, n: 3 },
    { z: -1.38, yb: 0.3, yt: 0.44, w: 0.15, n: 2.8 },
    { z: -1.52, yb: 0.31, yt: 0.4, w: 0.07, n: 2.6 },
  ];
  cb.loft('paint', body);

  // under-tray / plank
  cb.loft('carbon', [
    { z: 1.4, yb: 0.14, yt: 0.2, w: 0.2, n: 4 },
    { z: 0.2, yb: 0.12, yt: 0.2, w: 0.38, n: 4 },
    { z: -1.0, yb: 0.12, yt: 0.22, w: 0.36, n: 4 },
    { z: -1.46, yb: 0.2, yt: 0.28, w: 0.16, n: 4 },
  ]);

  // side pods
  cb.loftSym('paint', [
    { z: 0.55, yb: 0.21, yt: 0.3, w: 0.07, cx: 0.46, n: 2.6 },
    { z: 0.3, yb: 0.2, yt: 0.42, w: 0.14, cx: 0.46 },
    { z: -0.3, yb: 0.2, yt: 0.47, w: 0.19, cx: 0.46 },
    { z: -0.9, yb: 0.23, yt: 0.42, w: 0.15, cx: 0.45 },
    { z: -1.14, yb: 0.28, yt: 0.36, w: 0.05, cx: 0.44 },
  ]);
  cb.boxSym('dark', [0.16, 0.17, 0.05], [0.46, 0.33, 0.55]);
  cb.boxSym('carbon', [0.015, 0.2, 0.34], [0.34, 0.3, 0.34], undefined, true);
  cb.boxSym('carbon', [0.015, 0.16, 0.26], [0.33, 0.28, 0.08], undefined, true);
  cb.boxSym('sec', [0.03, 0.04, 0.9], [0.46, 0.2, -0.3], undefined, true);

  // nose pylons + front wing (stacked planes + end plates)
  cb.wing('carbon', 1.96, 0.42, 0.05, [0, 0.16, 1.54]);
  cb.wing('paint', 1.86, 0.26, 0.035, [0, 0.235, 1.47], [-0.08, 0, 0]);
  cb.wing('sec', 1.7, 0.16, 0.03, [0, 0.3, 1.43], [-0.14, 0, 0], true);
  cb.boxSym('paint', [0.04, 0.24, 0.58], [0.98, 0.26, 1.5]);
  cb.boxSym('sec', [0.045, 0.06, 0.4], [0.98, 0.3, 1.52], undefined, true);
  cb.boxSym('carbon', [0.04, 0.12, 0.16], [0.14, 0.2, 1.36], [0, 0, 0.1], true);

  // cockpit coaming + halo
  cb.b.add('dark', torusVD(0.58, 0.07, cb.low ? 14 : 22), xf([0, 0.49, 0.0], [0, 0, 0], [0.92, 1, 1.55]));
  cb.tubeSym(
    'carbon',
    [
      [0.27, 0.52, -0.3],
      [0.3, 0.74, -0.1],
      [0.22, 0.9, 0.24],
      [0.05, 0.93, 0.44],
    ],
    0.028,
  );
  cb.tube(
    'carbon',
    [
      [0, 0.93, 0.44],
      [0, 0.72, 0.56],
      [0, 0.47, 0.62],
    ],
    0.03,
  );

  // airbox + shark fin
  cb.loft('paint', [
    { z: -0.28, yb: 0.52, yt: 0.7, w: 0.13, n: 2.6 },
    { z: -0.45, yb: 0.52, yt: 0.9, w: 0.14, n: 2.6 },
    { z: -0.8, yb: 0.52, yt: 0.82, w: 0.1, n: 2.6 },
    { z: -1.08, yb: 0.5, yt: 0.62, w: 0.05, n: 2.6 },
  ]);
  cb.box('dark', [0.14, 0.2, 0.04], [0, 0.74, -0.285], undefined, true);
  cb.loft('sec', [
    { z: -0.5, yb: 0.88, yt: 0.93, w: 0.012, n: 2.2 },
    { z: -1.12, yb: 0.62, yt: 0.66, w: 0.012, n: 2.2 },
  ], undefined, undefined, true);

  // rear crash structure & rain light
  cb.box('dark', [0.22, 0.12, 0.2], [0, 0.4, -1.58]);
  cb.box('tail', [0.16, 0.06, 0.03], [0, 0.44, -1.69]);
  // nose cam / headlights (twin nose lamps + sidepod intake DRLs)
  cb.b.addSym('chrome', boxVD(0.16, 0.065, 0.045), xf([0.16, 0.35, 1.32], [0.15, 0.32, 0]), true);
  cb.b.addSym('head', boxVD(0.13, 0.045, 0.065), xf([0.17, 0.36, 1.35], [0.15, 0.32, 0]));
  cb.b.addSym('head', boxVD(0.14, 0.04, 0.05), xf([0.46, 0.39, 0.58], [0, 0.1, 0]));
  cb.b.addSym('tail', boxVD(0.05, 0.045, 0.04), xf([0.44, 0.32, -1.16], [0, 0, 0]), true);
  // number roundel on nose
  cb.b.add('sec', cylVD(0.012, 0.3, 0.3, 16), xf([0, 0.358, 0.95], [0, 0, 0]), true);

  // brake duct / rear wheel bodywork
  cb.boxSym('carbon', [0.05, 0.14, 0.36], [0.92, 0.35, -1.04], undefined, true);

  cb.interior(0.3, -0.18, 0.4, 0.46, 0.5);

  return {
    body,
    hood: { z0: -0.05, z1: 1.2, a0: Math.PI / 2 - 0.52, a1: Math.PI / 2 + 0.52 },
    deck: { z0: -1.28, z1: -0.7, a0: Math.PI / 2 - 0.5, a1: Math.PI / 2 + 0.5 },
    door: { z0: -0.7, z1: 0.15, a0: -0.3, a1: 0.72 },
    openWheels: true,
    armAnchor: { x: 0.3, y: 0.32 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. CYBER DART – futuristic hypercar                                         */
/* -------------------------------------------------------------------------- */

function hypercar(cb: CB): CarBuildResult {
  const body: Station[] = [
    { z: 1.66, yb: 0.15, yt: 0.22, w: 0.1, n: 2.4 },
    { z: 1.5, yb: 0.13, yt: 0.28, w: 0.3, n: 2.8 },
    { z: 1.24, yb: 0.12, yt: 0.33, w: 0.5, n: 3 },
    { z: 0.98, yb: 0.12, yt: 0.38, w: 0.6, n: 3.2, tt: 0.92 },
    { z: 0.5, yb: 0.12, yt: 0.42, w: 0.66, n: 3.3, tt: 0.9 },
    { z: 0.0, yb: 0.12, yt: 0.45, w: 0.72, n: 3.4, tt: 0.88 },
    { z: -0.55, yb: 0.12, yt: 0.47, w: 0.7, n: 3.3, tt: 0.9 },
    { z: -0.98, yb: 0.13, yt: 0.52, w: 0.64, n: 3.2 },
    { z: -1.3, yb: 0.14, yt: 0.53, w: 0.56, n: 3 },
    { z: -1.54, yb: 0.17, yt: 0.46, w: 0.42, n: 2.8 },
    { z: -1.66, yb: 0.21, yt: 0.4, w: 0.28, n: 2.6 },
  ];
  cb.loft('paint', body);

  cb.fender(cb.m.wheelBaseFrontZ, 0.4, { hump: 0.06, raScale: 1.24 });
  cb.fender(cb.m.wheelBaseRearZ, 0.5, { hump: 0.08, raScale: 1.24 });

  // glass bubble canopy
  const canopy: Station[] = [
    { z: 0.7, yb: 0.4, yt: 0.46, w: 0.4, n: 3 },
    { z: 0.46, yb: 0.42, yt: 0.78, w: 0.5, n: 2.8, tt: 0.74 },
    { z: 0.1, yb: 0.44, yt: 1.0, w: 0.52, n: 2.6, tt: 0.7 },
    { z: -0.28, yb: 0.46, yt: 0.96, w: 0.52, n: 2.6, tt: 0.68 },
    { z: -0.62, yb: 0.48, yt: 0.74, w: 0.46, n: 2.8, tt: 0.74 },
    { z: -0.82, yb: 0.5, yt: 0.58, w: 0.34, n: 3 },
  ];
  cb.loft('glass', canopy);
  cb.loft('carbon', [
    { z: 0.34, yb: 0.985, yt: 1.0, w: 0.09, n: 2.4 },
    { z: -0.28, yb: 0.95, yt: 0.965, w: 0.09, n: 2.4 },
  ]);
  cb.tubeSym(
    'carbon',
    [
      [0.42, 0.45, 0.66],
      [0.36, 0.7, 0.4],
      [0.31, 0.93, 0.08],
    ],
    0.03,
  );
  cb.tubeSym(
    'carbon',
    [
      [0.31, 0.93, 0.08],
      [0.3, 0.88, -0.36],
      [0.34, 0.6, -0.76],
    ],
    0.028,
    true,
  );

  // twin tail fins + wing-lets
  cb.b.addSym(
    'paint',
    loftVD(
      [
        { z: 0.3, yb: -0.0, yt: 0.05, w: 0.015, n: 2.2 },
        { z: 0.0, yb: -0.28, yt: 0.2, w: 0.022, n: 2.2 },
        { z: -0.4, yb: -0.28, yt: 0.02, w: 0.01, n: 2.2 },
      ],
      10,
      2,
    ),
    xf([0.32, 0.8, -1.15], [0.25, 0, 0.12]),
  );
  // glowing vents on engine deck
  for (let i = 0; i < 4; i++) {
    cb.box('accent', [0.5, 0.012, 0.045], [0, 0.545 - i * 0.012, -0.85 - i * 0.13], [-0.2, 0, 0], true);
  }
  // front: split-level splitter, neon slits, canards
  cb.wing('carbon', 1.5, 0.34, 0.035, [0, 0.14, 1.52]);
  cb.boxSym('accent', [0.5, 0.025, 0.03], [0.34, 0.27, 1.5], [0, 0.35, 0]);
  cb.boxSym('carbon', [0.02, 0.16, 0.22], [0.6, 0.2, 1.3], [0, 0.3, 0], true);
  cb.boxSym('accent', [0.04, 0.03, 1.9], [0.77, 0.25, 0.0], undefined, true);
  // headlights: angry light blades sitting proud on the front fender nose
  cb.headStrip(0.41, 0.4, 1.53, 0.32, 0.42, -0.18);
  // rear light bar + diffuser
  cb.box('tail', [1.0, 0.05, 0.06], [0, 0.46, -1.69]);
  cb.loft('carbon', [
    { z: -1.3, yb: 0.13, yt: 0.2, w: 0.4, n: 4 },
    { z: -1.68, yb: 0.17, yt: 0.27, w: 0.4, n: 4 },
  ]);
  for (let i = -2; i <= 2; i++) cb.box('carbon', [0.02, 0.1, 0.3], [i * 0.1, 0.2, -1.58], undefined, true);
  // glow underbody strips
  cb.boxSym('accent', [0.035, 0.02, 1.4], [0.5, 0.11, 0.0], undefined, true);

  cb.mirrors(0.56, 0.62, 0.52);
  cb.interior(0.2, -0.12, 0.34, 0.5, 0.7);

  return {
    body,
    hood: { z0: 0.55, z1: 1.45, a0: Math.PI / 2 - 0.55, a1: Math.PI / 2 + 0.55 },
    deck: { z0: -1.5, z1: -0.9, a0: Math.PI / 2 - 0.5, a1: Math.PI / 2 + 0.5 },
    door: { z0: -0.45, z1: 0.4, a0: -0.3, a1: 0.72 },
    openWheels: false,
    armAnchor: { x: 0.5, y: 0.3 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. COUPE GT – mid-engine supercar                                           */
/* -------------------------------------------------------------------------- */

function supercar(cb: CB): CarBuildResult {
  const Wb = cb.Wb;
  const body: Station[] = [
    { z: 1.58, yb: 0.17, yt: 0.26, w: 0.2, n: 2.6 },
    { z: 1.46, yb: 0.15, yt: 0.33, w: 0.4, n: 3 },
    { z: 1.24, yb: 0.14, yt: 0.4, w: 0.55, n: 3.2, tt: 0.92 },
    { z: 0.94, yb: 0.14, yt: 0.46, w: Wb, n: 3.3, tt: 0.9 },
    { z: 0.5, yb: 0.13, yt: 0.5, w: Wb + 0.05, n: 3.4, tt: 0.88 },
    { z: 0.0, yb: 0.12, yt: 0.52, w: Wb + 0.11, n: 3.5, tt: 0.86 },
    { z: -0.5, yb: 0.13, yt: 0.53, w: Wb + 0.06, n: 3.4, tt: 0.88 },
    { z: -0.94, yb: 0.14, yt: 0.57, w: Wb + 0.01, n: 3.3 },
    { z: -1.26, yb: 0.15, yt: 0.58, w: Wb - 0.04, n: 3.1 },
    { z: -1.46, yb: 0.19, yt: 0.52, w: 0.5, n: 2.9 },
    { z: -1.58, yb: 0.24, yt: 0.45, w: 0.36, n: 2.7 },
  ];
  cb.loft('paint', body);
  cb.fender(cb.m.wheelBaseFrontZ, 0.46, { hump: 0.07 });
  cb.fender(cb.m.wheelBaseRearZ, 0.58, { hump: 0.1 });

  // glass greenhouse + roof
  cb.loft('glass', [
    { z: 0.66, yb: 0.47, yt: 0.55, w: 0.46, n: 3 },
    { z: 0.42, yb: 0.49, yt: 0.78, w: 0.55, n: 2.8, tt: 0.76 },
    { z: 0.1, yb: 0.5, yt: 0.98, w: 0.56, n: 2.6, tt: 0.7 },
    { z: -0.25, yb: 0.52, yt: 0.96, w: 0.56, n: 2.6, tt: 0.68 },
    { z: -0.6, yb: 0.54, yt: 0.78, w: 0.54, n: 2.8, tt: 0.74 },
    { z: -0.82, yb: 0.56, yt: 0.62, w: 0.44, n: 3 },
  ]);
  cb.loft(
    'sec',
    [
      { z: 0.3, yb: 0.972, yt: 0.99, w: 0.1, n: 2.4 },
      { z: -0.3, yb: 0.95, yt: 0.968, w: 0.1, n: 2.4 },
    ],
  );
  cb.tubeSym('carbon', [[0.46, 0.5, 0.68], [0.4, 0.72, 0.42], [0.32, 0.93, 0.14]], 0.032);
  cb.tubeSym('carbon', [[0.32, 0.93, 0.14], [0.3, 0.92, -0.3], [0.36, 0.64, -0.78]], 0.03, true);
  // hood vents + central scoop
  cb.loft('dark', [
    { z: 1.12, yb: 0.45, yt: 0.46, w: 0.16, n: 3 },
    { z: 0.76, yb: 0.47, yt: 0.495, w: 0.16, n: 3 },
  ], undefined, undefined, true);
  for (let i = 0; i < 4; i++) cb.box('carbon', [0.3, 0.012, 0.025], [0, 0.5 + i * 0.002, 0.84 + i * 0.07], [0.04, 0, 0], true);
  // front end
  cb.box('dark', [0.92, 0.1, 0.07], [0, 0.23, 1.5], [0.2, 0, 0]);
  for (let i = -2; i <= 2; i++) cb.box('carbon', [0.015, 0.1, 0.075], [i * 0.17, 0.23, 1.52], [0.2, 0, 0], true);
  cb.wing('carbon', 1.36, 0.36, 0.035, [0, 0.12, 1.54]);
  cb.boxSym('carbon', [0.018, 0.13, 0.3], [0.67, 0.2, 1.36], [0, 0.25, 0], true);
  cb.headStrip(0.39, 0.39, 1.53, 0.3, 0.36, -0.18);
  // side blades / skirts / intakes
  cb.boxSym('carbon', [0.05, 0.07, 1.2], [Wb + 0.1, 0.17, 0.0]);
  cb.boxSym('dark', [0.03, 0.15, 0.46], [Wb + 0.11, 0.39, -0.42], [0, 0.0, 0]);
  for (let i = 0; i < 3; i++) cb.boxSym('chrome', [0.032, 0.012, 0.42], [Wb + 0.115, 0.34 + i * 0.05, -0.42], undefined, true);
  cb.boxSym('sec', [0.012, 0.025, 1.4], [Wb + 0.108, 0.3, 0.05], undefined, true);
  cb.mirrors(0.62, 0.62, 0.42);
  // rear: light bar, diffuser, pipes
  cb.box('tail', [0.98, 0.045, 0.05], [0, 0.52, -1.58], [0.12, 0, 0]);
  cb.boxSym('tail', [0.17, 0.08, 0.05], [0.38, 0.47, -1.57], [0.12, 0, 0.0]);
  cb.box('carbon', [0.96, 0.09, 0.3], [0, 0.17, -1.5], [-0.25, 0, 0]);
  for (let i = -3; i <= 3; i++) cb.box('carbon', [0.015, 0.1, 0.3], [i * 0.12, 0.17, -1.52], [-0.25, 0, 0], true);
  cb.exhaust(4, 0.34, 0.25, -1.55, 0.1);
  // engine louvres
  for (let i = 0; i < 5; i++) cb.box('carbon', [0.5, 0.012, 0.04], [0, 0.585 - i * 0.01, -0.95 - i * 0.09], [-0.12, 0, 0], true);

  cb.interior(0.2, -0.12, 0.38, 0.5, 0.72);

  return {
    body,
    hood: { z0: 0.5, z1: 1.38, a0: Math.PI / 2 - 0.5, a1: Math.PI / 2 + 0.5 },
    deck: { z0: -1.3, z1: -0.85, a0: Math.PI / 2 - 0.42, a1: Math.PI / 2 + 0.42 },
    door: { z0: -0.35, z1: 0.35, a0: -0.3, a1: 0.72 },
    openWheels: false,
    armAnchor: { x: 0.45, y: 0.3 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. RALLY SPRINT – wide-body hot hatch                                       */
/* -------------------------------------------------------------------------- */

function hatch(cb: CB): CarBuildResult {
  const Wb = cb.Wb;
  const body: Station[] = [
    { z: 1.4, yb: 0.2, yt: 0.34, w: 0.3, n: 2.8 },
    { z: 1.3, yb: 0.18, yt: 0.43, w: 0.46, n: 3 },
    { z: 1.1, yb: 0.17, yt: 0.52, w: Wb - 0.04, n: 3.2, tt: 0.92 },
    { z: 0.84, yb: 0.16, yt: 0.56, w: Wb, n: 3.3, tt: 0.9 },
    { z: 0.45, yb: 0.16, yt: 0.6, w: Wb + 0.05, n: 3.4, tt: 0.9 },
    { z: 0.0, yb: 0.15, yt: 0.62, w: Wb + 0.09, n: 3.5, tt: 0.88 },
    { z: -0.45, yb: 0.16, yt: 0.64, w: Wb + 0.06, n: 3.4, tt: 0.88 },
    { z: -0.84, yb: 0.17, yt: 0.67, w: Wb + 0.01, n: 3.3 },
    { z: -1.12, yb: 0.18, yt: 0.7, w: Wb - 0.02, n: 3.1 },
    { z: -1.3, yb: 0.22, yt: 0.64, w: 0.5, n: 2.9 },
    { z: -1.4, yb: 0.27, yt: 0.55, w: 0.38, n: 2.7 },
  ];
  cb.loft('paint', body);
  cb.fender(cb.m.wheelBaseFrontZ, 0.54, { hump: 0.09, raScale: 1.24 });
  cb.fender(cb.m.wheelBaseRearZ, 0.64, { hump: 0.1, raScale: 1.24 });

  // tall hatch greenhouse
  cb.loft('glass', [
    { z: 0.62, yb: 0.56, yt: 0.64, w: 0.5, n: 3 },
    { z: 0.4, yb: 0.58, yt: 0.86, w: 0.58, n: 2.8, tt: 0.8 },
    { z: 0.05, yb: 0.6, yt: 1.04, w: 0.6, n: 2.7, tt: 0.74 },
    { z: -0.4, yb: 0.62, yt: 1.06, w: 0.6, n: 2.7, tt: 0.74 },
    { z: -0.8, yb: 0.64, yt: 0.98, w: 0.58, n: 2.8, tt: 0.76 },
    { z: -1.08, yb: 0.66, yt: 0.8, w: 0.52, n: 3 },
    { z: -1.18, yb: 0.67, yt: 0.7, w: 0.42, n: 3 },
  ]);
  cb.loft(
    'paint',
    [
      { z: 0.28, yb: 1.03, yt: 1.065, w: 0.46, n: 2.6, tt: 0.9 },
      { z: -0.2, yb: 1.04, yt: 1.08, w: 0.5, n: 2.6, tt: 0.9 },
      { z: -0.62, yb: 1.0, yt: 1.045, w: 0.48, n: 2.6, tt: 0.9 },
    ],
  );
  cb.tubeSym('carbon', [[0.5, 0.58, 0.64], [0.44, 0.84, 0.4], [0.36, 1.02, 0.12]], 0.034);
  cb.tubeSym('carbon', [[0.36, 1.02, 0.12], [0.38, 1.04, -0.7], [0.4, 0.7, -1.18]], 0.032, true);
  // hood scoop + vents + rally lamp pod
  cb.loft('paint', [
    { z: 1.05, yb: 0.52, yt: 0.55, w: 0.12, n: 3 },
    { z: 0.84, yb: 0.54, yt: 0.64, w: 0.19, n: 3 },
    { z: 0.55, yb: 0.58, yt: 0.62, w: 0.15, n: 3 },
  ]);
  cb.box('dark', [0.22, 0.05, 0.05], [0, 0.605, 1.0], [-0.5, 0, 0], true);
  cb.boxSym('carbon', [0.02, 0.02, 0.28], [0.34, 0.585, 0.78], [0.04, 0.1, 0], true);
  // front bumper
  cb.box('dark', [0.84, 0.13, 0.07], [0, 0.27, 1.34], [0.18, 0, 0]);
  for (let i = -2; i <= 2; i++) cb.box('chrome', [0.012, 0.11, 0.075], [i * 0.16, 0.27, 1.36], [0.18, 0, 0], true);
  cb.wing('carbon', 1.3, 0.3, 0.04, [0, 0.14, 1.36]);
  cb.headStrip(0.41, 0.44, 1.36, 0.26, 0.42, -0.14);
  cb.roundLamp(0.35, 0.28, 1.39, 0.13);
  cb.boxSym('sec', [0.09, 0.03, 0.04], [0.11, 0.26, 1.4], undefined, true);
  // tow hook
  cb.b.add('tail', cylVD(0.07, 0.05, 0.05, 8), xf([-0.1, 0.25, 1.42], [Math.PI / 2, 0, 0]), true);
  // fender flares with bolts
  for (const zw of [cb.m.wheelBaseFrontZ, cb.m.wheelBaseRearZ]) {
    for (let i = 0; i < 6; i++) {
      const a = 0.3 + (i / 5) * 2.55;
      const R = cb.m.wheelRadius * 1.27;
      cb.b.addSym(
        'chrome',
        cylVD(0.015, 0.03, 0.03, 8),
        xf([cb.W, cb.m.wheelRadius + Math.sin(a) * R * 0.98, zw + Math.cos(a) * R], [0, 0, Math.PI / 2]),
        true,
      );
    }
  }
  // side skirts, mirror, mud flaps
  cb.boxSym('carbon', [0.05, 0.07, 0.9], [Wb + 0.1, 0.2, 0.0]);
  cb.boxSym('sec', [0.012, 0.025, 1.1], [Wb + 0.106, 0.36, 0.0], undefined, true);
  cb.mirrors(0.66, 0.7, 0.4);
  cb.boxSym('dark', [0.02, 0.22, 0.14], [cb.W - 0.02, 0.24, cb.m.wheelBaseRearZ - 0.36], undefined, true);
  // rear
  cb.boxSym('tail', [0.22, 0.13, 0.06], [0.38, 0.57, -1.39], [0.22, 0, 0]);
  cb.box('carbon', [0.9, 0.1, 0.24], [0, 0.22, -1.34], [-0.2, 0, 0]);
  for (let i = -3; i <= 3; i++) cb.box('carbon', [0.014, 0.1, 0.25], [i * 0.12, 0.22, -1.35], [-0.2, 0, 0], true);
  cb.exhaust(2, 0.34, 0.26, -1.34, 0.12);
  cb.box('dark', [0.9, 0.04, 0.05], [0, 0.66, -1.19], [0.5, 0, 0], true);

  cb.interior(0.2, -0.1, 0.4, 0.58, 0.8);

  return {
    body,
    hood: { z0: 0.35, z1: 1.2, a0: Math.PI / 2 - 0.5, a1: Math.PI / 2 + 0.5 },
    deck: { z0: -1.22, z1: -0.8, a0: Math.PI / 2 - 0.45, a1: Math.PI / 2 + 0.45 },
    door: { z0: -0.4, z1: 0.4, a0: -0.3, a1: 0.72 },
    openWheels: false,
    armAnchor: { x: 0.45, y: 0.3 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. INTERCEPTOR – muscle car police cruiser                                  */
/* -------------------------------------------------------------------------- */

function muscle(cb: CB): CarBuildResult {
  const Wb = cb.Wb;
  const body: Station[] = [
    { z: 1.52, yb: 0.2, yt: 0.36, w: 0.28, n: 2.8 },
    { z: 1.42, yb: 0.18, yt: 0.46, w: 0.52, n: 3 },
    { z: 1.2, yb: 0.17, yt: 0.55, w: Wb - 0.02, n: 3.3, tt: 0.92 },
    { z: 0.94, yb: 0.17, yt: 0.59, w: Wb, n: 3.4, tt: 0.9 },
    { z: 0.5, yb: 0.16, yt: 0.61, w: Wb + 0.05, n: 3.5, tt: 0.9 },
    { z: 0.0, yb: 0.16, yt: 0.63, w: Wb + 0.1, n: 3.6, tt: 0.88 },
    { z: -0.5, yb: 0.16, yt: 0.64, w: Wb + 0.07, n: 3.5, tt: 0.88 },
    { z: -0.94, yb: 0.17, yt: 0.66, w: Wb + 0.02, n: 3.4 },
    { z: -1.3, yb: 0.18, yt: 0.64, w: Wb - 0.03, n: 3.2 },
    { z: -1.46, yb: 0.24, yt: 0.56, w: 0.52, n: 3 },
    { z: -1.52, yb: 0.3, yt: 0.5, w: 0.38, n: 2.8 },
  ];
  cb.loft('paint', body);
  cb.fender(cb.m.wheelBaseFrontZ, 0.58, { hump: 0.08, raScale: 1.22 });
  cb.fender(cb.m.wheelBaseRearZ, 0.66, { hump: 0.1, raScale: 1.22 });

  // fastback glass cabin
  cb.loft('glass', [
    { z: 0.5, yb: 0.6, yt: 0.67, w: 0.52, n: 3 },
    { z: 0.28, yb: 0.62, yt: 0.9, w: 0.6, n: 2.8, tt: 0.78 },
    { z: -0.08, yb: 0.63, yt: 1.02, w: 0.62, n: 2.7, tt: 0.74 },
    { z: -0.46, yb: 0.64, yt: 1.0, w: 0.62, n: 2.7, tt: 0.74 },
    { z: -0.76, yb: 0.66, yt: 0.82, w: 0.58, n: 2.9, tt: 0.8 },
    { z: -0.9, yb: 0.67, yt: 0.7, w: 0.46, n: 3 },
  ]);
  cb.loft(
    'paint',
    [
      { z: 0.2, yb: 1.0, yt: 1.035, w: 0.5, n: 2.6, tt: 0.9 },
      { z: -0.22, yb: 1.01, yt: 1.045, w: 0.52, n: 2.6, tt: 0.9 },
      { z: -0.55, yb: 0.98, yt: 1.02, w: 0.5, n: 2.6, tt: 0.9 },
    ],
  );
  cb.tubeSym('carbon', [[0.52, 0.6, 0.5], [0.46, 0.84, 0.3], [0.38, 1.0, 0.04]], 0.034);
  cb.tubeSym('carbon', [[0.38, 1.0, 0.04], [0.4, 1.0, -0.5], [0.42, 0.7, -0.9]], 0.032, true);

  // power dome + twin hood stripes + intake
  cb.loft('paint', [
    { z: 1.18, yb: 0.57, yt: 0.6, w: 0.14, n: 3 },
    { z: 0.88, yb: 0.58, yt: 0.7, w: 0.22, n: 3 },
    { z: 0.5, yb: 0.6, yt: 0.66, w: 0.18, n: 3 },
  ]);
  cb.box('dark', [0.26, 0.06, 0.05], [0, 0.68, 1.04], [-0.55, 0, 0], true);
  // grille and front end
  cb.box('dark', [0.92, 0.16, 0.08], [0, 0.31, 1.46], [0.12, 0, 0]);
  for (let i = -3; i <= 3; i++) cb.box('chrome', [0.014, 0.14, 0.085], [i * 0.13, 0.31, 1.48], [0.12, 0, 0], true);
  cb.box('carbon', [1.1, 0.07, 0.2], [0, 0.17, 1.5], [0.1, 0, 0]);
  cb.headStrip(0.44, 0.48, 1.48, 0.28, 0.28, -0.1);
  cb.roundLamp(0.29, 0.47, 1.48, 0.12);
  // push bar (chrome)
  cb.tube('dark', [[-0.4, 0.2, 1.46], [-0.42, 0.4, 1.58], [0.42, 0.4, 1.58], [0.4, 0.2, 1.46]], 0.045);
  cb.tube('dark', [[-0.2, 0.28, 1.57], [-0.2, 0.46, 1.57]], 0.035, true);
  cb.tube('dark', [[0.2, 0.28, 1.57], [0.2, 0.46, 1.57]], 0.035, true);
  // side: livery panels follow the surface (white doors)
  cb.mirrors(0.68, 0.74, 0.36);
  cb.boxSym('carbon', [0.05, 0.07, 1.2], [Wb + 0.09, 0.2, 0.0]);
  // spotlight on A pillar
  cb.b.add('chrome', cylVD(0.1, 0.07, 0.07, 10), xf([0.6, 0.88, 0.38], [0.5, 0.7, 0.0]), true);
  // rear
  cb.box('tail', [1.0, 0.06, 0.06], [0, 0.56, -1.5], [0.1, 0, 0]);
  cb.boxSym('tail', [0.22, 0.1, 0.06], [0.4, 0.53, -1.49], [0.1, 0, 0]);
  cb.box('carbon', [0.96, 0.1, 0.18], [0, 0.22, -1.46], [-0.2, 0, 0]);
  cb.exhaust(2, 0.36, 0.27, -1.5, 0.13);
  // trunk lip
  cb.loft('paint', [
    { z: -1.0, yb: 0.64, yt: 0.67, w: 0.5, n: 3 },
    { z: -1.4, yb: 0.62, yt: 0.7, w: 0.46, n: 3 },
  ], undefined, undefined, true);

  // light bar
  cb.box('dark', [0.92, 0.05, 0.2], [0, 1.065, -0.12]);
  cb.box('head', [0.06, 0.05, 0.14], [0.47, 1.07, -0.12]);
  cb.box('head', [0.06, 0.05, 0.14], [-0.47, 1.07, -0.12]);
  cb.box('chrome', [0.03, 0.09, 0.04], [0.22, 1.045, -0.12], undefined, true);
  cb.box('chrome', [0.03, 0.09, 0.04], [-0.22, 1.045, -0.12], undefined, true);

  cb.interior(0.18, -0.1, 0.38, 0.62, 0.8);

  return {
    body,
    hood: { z0: 0.55, z1: 1.3, a0: Math.PI / 2 - 0.52, a1: Math.PI / 2 + 0.52 },
    deck: { z0: -1.35, z1: -0.95, a0: Math.PI / 2 - 0.45, a1: Math.PI / 2 + 0.45 },
    door: { z0: -0.4, z1: 0.4, a0: -0.3, a1: 0.72 },
    openWheels: false,
    armAnchor: { x: 0.45, y: 0.3 },
    beacons: {
      red: [-0.27, 1.12, -0.12],
      blue: [0.27, 1.12, -0.12],
      size: [0.34, 0.1, 0.17],
    },
  };
}

/* -------------------------------------------------------------------------- */
/* 6. BAJA 4x4 – desert racer                                                  */
/* -------------------------------------------------------------------------- */

function baja(cb: CB): CarBuildResult {
  const Wb = cb.Wb;
  const body: Station[] = [
    { z: 1.5, yb: 0.34, yt: 0.58, w: 0.4, n: 3 },
    { z: 1.36, yb: 0.3, yt: 0.72, w: 0.56, n: 3.2 },
    { z: 1.1, yb: 0.28, yt: 0.82, w: Wb, n: 3.4, tt: 0.92 },
    { z: 0.62, yb: 0.28, yt: 0.86, w: Wb + 0.06, n: 3.5, tt: 0.9 },
    { z: 0.0, yb: 0.28, yt: 0.86, w: Wb + 0.1, n: 3.6, tt: 0.9 },
    { z: -0.62, yb: 0.28, yt: 0.88, w: Wb + 0.08, n: 3.5, tt: 0.9 },
    { z: -1.05, yb: 0.28, yt: 0.9, w: Wb + 0.04, n: 3.4 },
    { z: -1.34, yb: 0.3, yt: 0.86, w: Wb - 0.02, n: 3.2 },
    { z: -1.5, yb: 0.34, yt: 0.76, w: 0.5, n: 3 },
  ];
  cb.loft('paint', body);
  cb.fender(cb.m.wheelBaseFrontZ, 0.8, { hump: 0.1, raScale: 1.22, outerGap: 0.0 });
  cb.fender(cb.m.wheelBaseRearZ, 0.86, { hump: 0.1, raScale: 1.22, outerGap: 0.0 });
  // dark over-fender flares
  for (const zw of [cb.m.wheelBaseFrontZ, cb.m.wheelBaseRearZ]) {
    const R = cb.m.wheelRadius * 1.27;
    cb.b.addSym(
      'dark',
      loftVD(
        [
          { z: zw - R * 1.2, yb: cb.m.wheelRadius * 1.06, yt: cb.m.wheelRadius * 1.2, w: 0.04, cx: cb.W - 0.02, n: 3 },
          { z: zw - R * 0.6, yb: cb.m.wheelRadius + R * 0.82, yt: cb.m.wheelRadius + R * 0.82 + 0.06, w: 0.06, cx: cb.W - 0.02, n: 3 },
          { z: zw, yb: cb.m.wheelRadius + R * 1.0, yt: cb.m.wheelRadius + R * 1.0 + 0.07, w: 0.07, cx: cb.W - 0.02, n: 3 },
          { z: zw + R * 0.6, yb: cb.m.wheelRadius + R * 0.82, yt: cb.m.wheelRadius + R * 0.82 + 0.06, w: 0.06, cx: cb.W - 0.02, n: 3 },
          { z: zw + R * 1.2, yb: cb.m.wheelRadius * 1.06, yt: cb.m.wheelRadius * 1.2, w: 0.04, cx: cb.W - 0.02, n: 3 },
        ],
        cb.low ? 8 : 10,
        2,
      ),
    );
  }

  // windshield glass + roll cage
  cb.loft('glass', [
    { z: 0.58, yb: 0.84, yt: 0.9, w: 0.5, n: 3 },
    { z: 0.42, yb: 0.86, yt: 1.2, w: 0.54, n: 3, tt: 0.82 },
    { z: 0.34, yb: 0.86, yt: 1.18, w: 0.52, n: 3, tt: 0.82 },
  ]);
  const cageTop = 1.5;
  cb.tubeSym('dark', [[0.5, 0.86, 0.42], [0.45, 1.22, 0.3], [0.4, cageTop, -0.1]], 0.05);
  cb.tubeSym('dark', [[0.4, cageTop, -0.1], [0.4, cageTop, -0.62], [0.52, 0.88, -1.04]], 0.05);
  cb.tubeSym('dark', [[0.45, 1.22, 0.3], [0.48, 1.0, -0.2]], 0.035, true);
  cb.tube('dark', [[-0.4, cageTop, -0.1], [0.4, cageTop, -0.1]], 0.05);
  cb.tube('dark', [[-0.4, cageTop, -0.62], [0.4, cageTop, -0.62]], 0.05);
  cb.tube('dark', [[-0.44, 1.2, -0.4], [0.44, 1.2, -0.4]], 0.035, true);
  // roof light bar
  cb.box('dark', [0.88, 0.1, 0.12], [0, cageTop + 0.09, 0.08]);
  for (const x of [-0.33, -0.11, 0.11, 0.33]) {
    cb.b.add('chrome', cylVD(0.04, 0.2, 0.2, 12), xf([x, cageTop + 0.09, 0.15], [Math.PI / 2, 0, 0]), true);
    cb.b.add('head', cylVD(0.05, 0.16, 0.16, 12), xf([x, cageTop + 0.09, 0.165], [Math.PI / 2, 0, 0]));
  }
  // hood: raised ribs and scoop
  cb.loft('paint', [
    { z: 1.2, yb: 0.8, yt: 0.84, w: 0.2, n: 3 },
    { z: 0.95, yb: 0.82, yt: 0.96, w: 0.26, n: 3 },
    { z: 0.62, yb: 0.84, yt: 0.9, w: 0.2, n: 3 },
  ]);
  cb.box('dark', [0.28, 0.07, 0.06], [0, 0.93, 1.07], [-0.6, 0, 0], true);
  // front bumper + bull bar + skid plate
  cb.box('dark', [1.1, 0.2, 0.2], [0, 0.4, 1.5]);
  cb.tube('dark', [[-0.52, 0.34, 1.52], [-0.5, 0.78, 1.64], [0.5, 0.78, 1.64], [0.52, 0.34, 1.52]], 0.05);
  cb.tube('dark', [[0, 0.4, 1.62], [0, 0.78, 1.64]], 0.04, true);
  cb.box('carbon', [0.7, 0.05, 0.7], [0, 0.21, 1.1], undefined, true);
  cb.roundLamp(0.4, 0.58, 1.5, 0.16);
  cb.roundLamp(0.22, 0.58, 1.5, 0.12);
  cb.box('chrome', [0.72, 0.16, 0.05], [0, 0.6, 1.47], undefined, true);
  // rear: spare tire, bumper
  cb.box('dark', [1.1, 0.2, 0.2], [0, 0.4, -1.5]);
  cb.b.add('rubber', cylVD(0.22, 0.58, 0.58, 16), xf([0, 0.96, -1.52], [Math.PI / 2, 0, 0]));
  cb.b.add('rimdark', cylVD(0.24, 0.3, 0.3, 12), xf([0, 0.96, -1.52], [Math.PI / 2, 0, 0]), true);
  cb.boxSym('tail', [0.12, 0.2, 0.05], [0.44, 0.7, -1.5]);
  // side steps + side exhaust
  cb.boxSym('dark', [0.1, 0.05, 1.2], [Wb + 0.16, 0.26, 0.0]);
  cb.cylZSym('chrome', 0.9, 0.09, [Wb + 0.18, 0.34, -0.1], true);
  // interior (open cockpit)
  cb.interior(0.38, -0.08, 0.32, 0.8, 0.9);

  return {
    body,
    hood: { z0: 0.5, z1: 1.3, a0: Math.PI / 2 - 0.55, a1: Math.PI / 2 + 0.55 },
    deck: { z0: -1.3, z1: -0.7, a0: Math.PI / 2 - 0.55, a1: Math.PI / 2 + 0.55 },
    door: { z0: -0.4, z1: 0.4, a0: -0.3, a1: 0.72 },
    openWheels: false,
    armAnchor: { x: 0.5, y: 0.45 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 7. MONSTER PICK-UP – lifted hot-rod pickup                                  */
/* -------------------------------------------------------------------------- */

function pickup(cb: CB): CarBuildResult {
  const Wb = cb.Wb;
  const body: Station[] = [
    { z: 1.6, yb: 0.4, yt: 0.7, w: 0.46, n: 3 },
    { z: 1.46, yb: 0.38, yt: 0.88, w: 0.6, n: 3.2 },
    { z: 1.2, yb: 0.37, yt: 0.99, w: Wb, n: 3.4, tt: 0.92 },
    { z: 0.85, yb: 0.37, yt: 1.03, w: Wb + 0.02, n: 3.5, tt: 0.9 },
    { z: 0.4, yb: 0.37, yt: 1.0, w: Wb + 0.05, n: 3.5, tt: 0.9 },
    { z: 0.0, yb: 0.38, yt: 0.9, w: Wb + 0.06, n: 3.5, tt: 0.92 },
    { z: -0.4, yb: 0.4, yt: 0.88, w: Wb + 0.06, n: 3.5 },
    { z: -1.0, yb: 0.42, yt: 0.86, w: Wb + 0.05, n: 3.5 },
    { z: -1.5, yb: 0.42, yt: 0.84, w: Wb + 0.02, n: 3.4 },
    { z: -1.62, yb: 0.44, yt: 0.78, w: 0.5, n: 3 },
  ];
  cb.loft('paint', body);
  cb.fender(cb.m.wheelBaseFrontZ, 1.0, { hump: 0.12, raScale: 1.22, outerGap: 0.0 });
  cb.fender(cb.m.wheelBaseRearZ, 0.9, { hump: 0.12, raScale: 1.22, outerGap: 0.0 });

  // cab glass + roll bar
  cb.loft('glass', [
    { z: 0.52, yb: 0.98, yt: 1.04, w: 0.52, n: 3 },
    { z: 0.34, yb: 1.0, yt: 1.28, w: 0.56, n: 3, tt: 0.82 },
    { z: 0.0, yb: 1.0, yt: 1.34, w: 0.58, n: 2.8, tt: 0.78 },
    { z: -0.34, yb: 1.0, yt: 1.3, w: 0.58, n: 2.8, tt: 0.78 },
    { z: -0.5, yb: 0.98, yt: 1.1, w: 0.52, n: 3 },
  ]);
  cb.loft('paint', [
    { z: 0.24, yb: 1.325, yt: 1.365, w: 0.46, n: 2.6, tt: 0.9 },
    { z: -0.28, yb: 1.29, yt: 1.33, w: 0.46, n: 2.6, tt: 0.9 },
  ]);
  cb.tubeSym('dark', [[0.54, 0.98, 0.5], [0.46, 1.2, 0.3], [0.38, 1.34, 0.08]], 0.04);
  cb.tubeSym('dark', [[0.38, 1.34, 0.08], [0.4, 1.3, -0.34], [0.5, 1.0, -0.52]], 0.04, true);

  // bed walls & hot-rod rear roll hoop with light bar
  cb.box('dark', [Wb * 2 + 0.06, 0.04, 1.1], [0, 0.86, -1.08]);
  cb.boxSym('paint', [0.1, 0.24, 1.14], [Wb + 0.0, 0.98, -1.05]);
  cb.box('paint', [Wb * 2 + 0.1, 0.24, 0.1], [0, 0.97, -1.63]);
  cb.box('paint', [Wb * 2 + 0.1, 0.26, 0.1], [0, 1.0, -0.5]);
  cb.tubeSym('chrome', [[0.5, 0.9, -0.68], [0.5, 1.52, -0.68], [-0.0, 1.52, -0.68]], 0.04);
  cb.box('dark', [0.86, 0.09, 0.1], [0, 1.58, -0.68]);
  for (const x of [-0.31, -0.1, 0.1, 0.31]) {
    cb.b.add('chrome', cylVD(0.04, 0.17, 0.17, 12), xf([x, 1.58, -0.64], [Math.PI / 2, 0, 0]), true);
    cb.b.add('head', cylVD(0.05, 0.14, 0.14, 12), xf([x, 1.58, -0.62], [Math.PI / 2, 0, 0]));
  }

  // hot-rod: blown engine through the hood
  cb.loft('chrome', [
    { z: 1.02, yb: 1.0, yt: 1.14, w: 0.18, n: 3 },
    { z: 0.88, yb: 0.98, yt: 1.3, w: 0.26, n: 2.6 },
    { z: 0.6, yb: 0.98, yt: 1.3, w: 0.26, n: 2.6 },
    { z: 0.48, yb: 1.0, yt: 1.14, w: 0.18, n: 3 },
  ]);
  for (let i = 0; i < 4; i++) {
    cb.b.add('dark', cylVD(0.14, 0.11, 0.1, 10), xf([-0.14 + (i % 2) * 0.28, 1.38, 0.64 + Math.floor(i / 2) * 0.24]), true);
  }
  cb.b.add('chrome', cylVD(0.5, 0.2, 0.2, 14), xf([0, 1.38, 0.76], [Math.PI / 2, 0, 0]), true);
  // tall chrome grille & bumpers
  cb.box('chrome', [0.92, 0.32, 0.08], [0, 0.66, 1.58], [0.1, 0, 0]);
  for (let i = -3; i <= 3; i++) cb.box('dark', [0.04, 0.3, 0.09], [i * 0.13, 0.66, 1.6], [0.1, 0, 0], true);
  cb.box('chrome', [1.24, 0.12, 0.12], [0, 0.44, 1.66]);
  cb.tube('dark', [[-0.58, 0.4, 1.56], [-0.6, 0.9, 1.62], [0.6, 0.9, 1.62], [0.58, 0.4, 1.56]], 0.05);
  cb.roundLamp(0.46, 0.74, 1.62, 0.2);
  cb.box('chrome', [1.2, 0.1, 0.1], [0, 0.46, -1.7]);
  cb.boxSym('tail', [0.12, 0.2, 0.06], [0.5, 0.75, -1.66]);
  // axles and leaf springs
  for (const zw of [cb.m.wheelBaseFrontZ, cb.m.wheelBaseRearZ]) {
    cb.cylX('dark', cb.W * 2 - 0.2, 0.12, [0, cb.m.wheelRadius, zw]);
    cb.b.add('chrome', sphereVD(0.28, 0.24, 0.24, 8), xf([0, cb.m.wheelRadius, zw]), true);
    cb.tubeSym('dark', [[0.52, cb.m.wheelRadius + 0.06, zw - 0.3], [0.52, cb.m.wheelRadius + 0.12, zw], [0.52, cb.m.wheelRadius + 0.06, zw + 0.3]], 0.03, true);
  }
  // side pipes
  cb.cylZSym('chrome', 1.3, 0.12, [Wb + 0.18, 0.4, 0.0], true);
  cb.cylZSym('dark', 0.05, 0.09, [Wb + 0.18, 0.4, -0.67], true);
  // running boards
  cb.boxSym('dark', [0.14, 0.05, 1.1], [Wb + 0.13, 0.34, 0.0]);
  cb.mirrors(0.7, 1.06, 0.46);

  cb.interior(0.44, -0.04, 0.3, 0.9, 0.9);

  return {
    body,
    hood: { z0: 0.35, z1: 1.35, a0: Math.PI / 2 - 0.5, a1: Math.PI / 2 + 0.5 },
    deck: { z0: -1.5, z1: -1.0, a0: Math.PI / 2 - 0.45, a1: Math.PI / 2 + 0.45 },
    door: { z0: -0.35, z1: 0.35, a0: -0.3, a1: 0.72 },
    openWheels: false,
    armAnchor: { x: 0.5, y: 0.48 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* 8. MEGA KART – open hot-rod kart                                            */
/* -------------------------------------------------------------------------- */

function kart(cb: CB): CarBuildResult {
  const body: Station[] = [
    { z: 1.16, yb: 0.26, yt: 0.34, w: 0.16, n: 2.6 },
    { z: 1.05, yb: 0.24, yt: 0.4, w: 0.3, n: 2.8 },
    { z: 0.72, yb: 0.22, yt: 0.46, w: 0.4, n: 3 },
    { z: 0.3, yb: 0.2, yt: 0.4, w: 0.36, n: 3.2 },
    { z: -0.1, yb: 0.2, yt: 0.34, w: 0.34, n: 3.4 },
    { z: -0.5, yb: 0.2, yt: 0.4, w: 0.4, n: 3.2 },
    { z: -0.88, yb: 0.24, yt: 0.5, w: 0.38, n: 3 },
    { z: -1.08, yb: 0.28, yt: 0.46, w: 0.26, n: 2.8 },
  ];
  cb.loft('paint', body);
  // pontoon side pods
  cb.loftSym('paint', [
    { z: 0.62, yb: 0.2, yt: 0.3, w: 0.08, cx: 0.5, n: 2.6 },
    { z: 0.3, yb: 0.18, yt: 0.42, w: 0.15, cx: 0.5 },
    { z: -0.35, yb: 0.18, yt: 0.44, w: 0.17, cx: 0.5 },
    { z: -0.7, yb: 0.2, yt: 0.34, w: 0.1, cx: 0.49 },
  ]);
  cb.boxSym('dark', [0.14, 0.14, 0.04], [0.5, 0.3, 0.6], undefined, true);
  // floor pan
  cb.loft('carbon', [
    { z: 1.0, yb: 0.14, yt: 0.2, w: 0.3, n: 4 },
    { z: -0.9, yb: 0.14, yt: 0.2, w: 0.42, n: 4 },
  ]);
  // front nose fairing + big number plate
  cb.b.add('sec', cylVD(0.02, 0.34, 0.34, 20), xf([0, 0.5, 0.78], [-0.9, 0, 0]));
  cb.b.add('dark', cylVD(0.025, 0.22, 0.22, 20), xf([0, 0.505, 0.775], [-0.9, 0, 0]), true);
  // bumpers (chrome tubes)
  cb.tube('chrome', [[-0.56, 0.24, 0.9], [-0.5, 0.26, 1.2], [0, 0.27, 1.28], [0.5, 0.26, 1.2], [0.56, 0.24, 0.9]], 0.05);
  cb.tube('chrome', [[-0.62, 0.3, -0.92], [-0.54, 0.32, -1.24], [0, 0.33, -1.3], [0.54, 0.32, -1.24], [0.62, 0.3, -0.92]], 0.05);
  cb.tubeSym('chrome', [[0.5, 0.26, 1.2], [0.52, 0.3, 0.3]], 0.035, true);
  // hot-rod blown engine on the back
  cb.box('dark', [0.46, 0.3, 0.46], [0, 0.46, -0.78]);
  cb.loft('chrome', [
    { z: -0.58, yb: 0.62, yt: 0.78, w: 0.14, n: 2.6 },
    { z: -0.76, yb: 0.62, yt: 0.9, w: 0.2, n: 2.4 },
    { z: -0.96, yb: 0.62, yt: 0.9, w: 0.2, n: 2.4 },
    { z: -1.06, yb: 0.62, yt: 0.78, w: 0.14, n: 2.6 },
  ]);
  for (let i = 0; i < 3; i++) cb.b.add('dark', cylVD(0.16, 0.1, 0.085, 10), xf([-0.12 + i * 0.12, 0.96, -0.82]), true);
  // header pipes
  cb.tubeSym('chrome', [[0.16, 0.5, -0.78], [0.34, 0.46, -0.92], [0.34, 0.36, -1.2], [0.3, 0.3, -1.42]], 0.04);
  // roll hoop
  cb.tube('chrome', [[-0.42, 0.34, -0.42], [-0.4, 0.96, -0.54], [0.4, 0.96, -0.54], [0.42, 0.34, -0.42]], 0.04);
  // front axle & steering rods
  cb.cylX('dark', cb.W * 1.5, 0.05, [0, 0.27, cb.m.wheelBaseFrontZ], true);
  cb.cylX('dark', cb.W * 1.5, 0.07, [0, 0.27, cb.m.wheelBaseRearZ], true);
  // lights
  cb.b.addSym('head', cylVD(0.05, 0.13, 0.13, 12), xf([0.22, 0.38, 1.12], [Math.PI / 2 - 0.3, 0, 0]));
  cb.b.addSym('chrome', cylVD(0.04, 0.16, 0.16, 12), xf([0.22, 0.38, 1.09], [Math.PI / 2 - 0.3, 0, 0]), true);
  cb.boxSym('tail', [0.12, 0.07, 0.04], [0.24, 0.46, -1.06]);
  cb.exhaust(2, 0.24, 0.34, -1.12, 0.09);
  cb.interior(0.26, -0.12, 0.34, 0.5, 0.5);

  return {
    body,
    hood: { z0: 0.35, z1: 1.0, a0: Math.PI / 2 - 0.5, a1: Math.PI / 2 + 0.5 },
    deck: { z0: -1.0, z1: -0.55, a0: Math.PI / 2 - 0.4, a1: Math.PI / 2 + 0.4 },
    door: { z0: -0.3, z1: 0.3, a0: -0.3, a1: 0.72 },
    openWheels: true,
    armAnchor: { x: 0.4, y: 0.28 },
    beacons: null,
  };
}

/* -------------------------------------------------------------------------- */
/* Extra ZOOX variants (re-using / enhancing Hot Wheels bodies)               */
/* -------------------------------------------------------------------------- */

function vortex(cb: CB): CarBuildResult {
  const res = hypercar(cb);
  cb.wing('paint', 1.64, 0.2, 0.03, [0, 0.19, 1.56], [-0.08, 0, 0]);
  cb.box('carbon', [0.03, 0.28, 0.64], [0, 0.72, -1.16], [0.14, 0, 0], true);
  cb.boxSym('accent', [0.025, 0.22, 0.42], [0.64, 0.32, -0.68], [0, 0.22, 0], true);
  cb.boxSym('head', [0.22, 0.035, 0.05], [0.36, 0.25, 1.55], [0, 0.35, 0]);
  return res;
}

function hyperion(cb: CB): CarBuildResult {
  const res = supercar(cb);
  cb.loft('carbon', [
    { z: 0.04, yb: 0.96, yt: 1.09, w: 0.11, n: 2.6 },
    { z: -0.34, yb: 0.94, yt: 1.04, w: 0.14, n: 2.6 },
    { z: -0.78, yb: 0.76, yt: 0.88, w: 0.09, n: 2.6 },
  ]);
  cb.box('accent', [0.16, 0.06, 0.03], [0, 1.03, 0.05], undefined, true);
  cb.boxSym('accent', [0.04, 0.035, 1.2], [cb.Wb + 0.12, 0.2, 0.0], undefined, true);
  cb.box('accent', [0.76, 0.03, 0.045], [0, 0.23, 1.56]);
  return res;
}

function hoverDelorean(cb: CB): CarBuildResult {
  const res = hypercar(cb);
  // Iconic front grille + quad rectangular headlights + rear flux louvres + cyan flux coils
  cb.box('dark', [0.9, 0.12, 0.06], [0, 0.28, 1.54], [0.1, 0, 0]);
  for (const fx of [0.22, 0.38]) {
    cb.boxSym('chrome', [0.13, 0.085, 0.05], [fx, 0.29, 1.56], [0.1, 0, 0], true);
    cb.boxSym('head', [0.1, 0.06, 0.055], [fx, 0.29, 1.58], [0.1, 0, 0]);
  }
  for (let i = 0; i < 5; i++) {
    cb.box('dark', [0.68, 0.025, 0.08], [0, 0.56 - i * 0.02, -0.76 - i * 0.14], [-0.18, 0, 0]);
  }
  cb.box('accent', [0.88, 0.035, 0.055], [0, 0.515, -1.67]);
  cb.boxSym('chrome', [0.12, 0.18, 0.42], [0.22, 0.62, -1.28], [0.1, 0, 0], true);
  cb.boxSym('accent', [0.045, 0.045, 2.2], [0.76, 0.22, -0.05]);
  return res;
}

/* -------------------------------------------------------------------------- */

export function buildCarGeometry(
  modelId: CarModelId,
  batch: GeoBatch,
  metrics: CarMetrics,
  lowDetail: boolean,
): CarBuildResult {
  const cb = new CB(batch, metrics, lowDetail);
  switch (modelId) {
    case 'race':
      return formula(cb);
    case 'race_future':
      return hypercar(cb);
    case 'vortex_gt':
      return vortex(cb);
    case 'hyperion_x':
      return hyperion(cb);
    case 'hover_delorean':
      return hoverDelorean(cb);
    case 'sedan_sports':
      return supercar(cb);
    case 'hatchback_sports':
      return hatch(cb);
    case 'police':
      return muscle(cb);
    case 'suv':
      return baja(cb);
    case 'truck':
      return pickup(cb);
    case 'kart':
    default:
      return kart(cb);
  }
}

/** Patch geometry for the livery decals (hood / deck / doors). */
export function decalPatch(body: Station[], p: DecalPatch, offset = 0.007, low = false) {
  return surfacePatchVD(body, p.z0, p.z1, p.a0, p.a1, offset, low ? 4 : 6, low ? 6 : 10);
}

/** Dummy usage so tree-shaking never drops helper imports that only matter at runtime. */
export const _carModelHelpers = { taperBoxVD, Vector3 };
