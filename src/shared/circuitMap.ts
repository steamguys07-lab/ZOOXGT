import type { CarPowerupKind, Vec3, CircuitTrackId } from './types.ts';

export interface TrackControlNode {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
}

export interface TrackSample {
  idx: number;
  s: number; // cumulative arc distance in meters
  t: number; // normalized [0, 1) around main lap (mapped monotonically on branch)
  pos: Vec3;
  dir: Vec3; // unit forward tangent along track
  right: Vec3; // unit right normal in XZ plane
  halfWidth: number;
  slopeY: number; // vertical derivative dy/ds
}

export interface TrackBoostPad {
  id: string;
  pos: Vec3;
  yaw: number;
  slopeY: number;
  radius: number;
}

export interface TrackRampDef {
  id: string;
  pos: Vec3;
  yaw: number;
  slopeY: number;
  width: number;
  length: number;
  launchVelY: number;
  boostSpeed: number;
}

export interface TrackObstacleProp {
  id: string;
  kind: 'bumper_pillar' | 'crate_pile' | 'cone_cluster' | 'rock_boulder';
  pos: Vec3;
  radius: number;
  moveAxis?: 'x' | 'z';
  moveRange?: number;
  moveSpeed?: number;
  phase?: number;
  color: string;
}

export interface CircuitItemBoxDef {
  id: string;
  defaultKind: CarPowerupKind;
  pos: Vec3;
}

export interface CircuitMudZone {
  id: string;
  onAlt: boolean;
  startIdx: number;
  endIdx: number;
  minLatRatio: number; // -1..1 normalized across halfWidth
  maxLatRatio: number;
}



const CLASSIC_CONTROLS: TrackControlNode[] = [
  { x: 0, y: 0.0, z: 230, halfWidth: 12.2 },       // 0: Main Straight Entry
  { x: 0, y: 0.0, z: 0, halfWidth: 12.2 },         // 1: Start / Finish Line
  { x: 0, y: 0.2, z: -275, halfWidth: 11.8 },      // 2: End of Long Start Straight
  { x: 80, y: 2.8, z: -445, halfWidth: 11.2 },     // 3: Turn 1 High-Speed Sweeper
  { x: 230, y: 7.5, z: -545, halfWidth: 10.8 },    // 4: Elevated Viaduct Climb
  { x: 420, y: 10.2, z: -585, halfWidth: 10.8 },   // 5: Grand Viaduct Summit Bridge
  { x: 615, y: 8.4, z: -530, halfWidth: 10.8 },    // 6: North-East Ridge Sweeper
  { x: 765, y: 3.8, z: -405, halfWidth: 11.0 },    // 7: Viaduct Descent Chicane
  { x: 830, y: 1.6, z: -245, halfWidth: 11.2 },    // 8: East Canyon Approach
  { x: 785, y: 1.2, z: -85, halfWidth: 11.6 },     // 9: FORK SPLIT (East Coastal vs Canyon/Mud)
  { x: 895, y: 2.4, z: 65, halfWidth: 11.0 },      // 10: East Coastal S-Bend
  { x: 945, y: 4.6, z: 245, halfWidth: 11.0 },     // 11: Coastal Cliff Straight
  { x: 885, y: 6.2, z: 420, halfWidth: 11.0 },     // 12: Outer Stadium Crest
  { x: 745, y: 4.5, z: 555, halfWidth: 10.8 },     // 13: South-East Grandstand Sweeper
  { x: 565, y: 2.2, z: 610, halfWidth: 10.8 },     // 14: Windmill Ridge Turn
  { x: 410, y: 1.3, z: 545, halfWidth: 11.0 },     // 15: South Bridge Approach
  { x: 295, y: 1.2, z: 615, halfWidth: 11.6 },     // 16: FORK MERGE
  { x: 145, y: 2.4, z: 675, halfWidth: 11.0 },     // 17: South Amphitheater Bend
  { x: -35, y: 4.8, z: 660, halfWidth: 11.0 },     // 18: Lakeside Panoramic Crest
  { x: -205, y: 6.4, z: 585, halfWidth: 10.8 },    // 19: Twin Pines Overlook
  { x: -365, y: 4.2, z: 465, halfWidth: 10.8 },    // 20: West Forest Sweeper
  { x: -475, y: 2.0, z: 315, halfWidth: 11.0 },    // 21: West Timber Switchback
  { x: -505, y: 1.4, z: 145, halfWidth: 11.0 },    // 22: West Alpine Hairpin Entry
  { x: -415, y: 0.9, z: 15, halfWidth: 10.8 },     // 23: West Hairpin Apex
  { x: -295, y: 0.8, z: 95, halfWidth: 10.8 },     // 24: Lakeside Valley S-Curve
  { x: -245, y: 0.7, z: 255, halfWidth: 11.0 },    // 25: West Mud & Chicane
  { x: -155, y: 0.5, z: 345, halfWidth: 11.2 },    // 26: Final Parabolica Entry
  { x: -45, y: 0.2, z: 335, halfWidth: 11.6 },     // 27: Final Straight Launch
];

const RING_CONTROLS: TrackControlNode[] = [
  { x: 0, y: 0.0, z: 230, halfWidth: 12.5 },       // 0: ingresso rettilineo
  { x: 0, y: 0.0, z: 0, halfWidth: 12.5 },         // 1: START / FINISH
  { x: 0, y: 0.52, z: -210, halfWidth: 12 },      // 2: fine rettilineo
  { x: 14, y: 2.34, z: -330, halfWidth: 11.5 },   // 3: inizio salita
  { x: 70, y: 5.85, z: -415, halfWidth: 11 },     // 4: curva destra veloce
  { x: 165, y: 10.4, z: -455, halfWidth: 11 },      // 5: salita panoramica
  { x: 262, y: 14.3, z: -440, halfWidth: 10.8 },   // 6: cresta
  { x: 335, y: 14.95, z: -385, halfWidth: 10.8 }, // 7: curva in quota
  { x: 358, y: 11.7, z: -305, halfWidth: 10.8 },    // 8: discesa
  { x: 322, y: 8.45, z: -245, halfWidth: 10.5 },  // 9: chicane (sinistra)
  { x: 352, y: 5.85, z: -190, halfWidth: 10.5 },  // 10: chicane (destra)
  { x: 410, y: 3.9, z: -125, halfWidth: 11 },      // 11: uscita chicane
  { x: 425, y: 1.95, z: -40, halfWidth: 11 },     // 12: BIVIO scorciatoia
  { x: 395, y: 0.78, z: 45, halfWidth: 11 },      // 13: S lato est
  { x: 330, y: 0.26, z: 95, halfWidth: 10.8 },    // 14: ingresso tornante
  { x: 275, y: 0.0, z: 160, halfWidth: 10.5 },     // 15: apice tornante
  { x: 300, y: -0.65, z: 235, halfWidth: 10.5 },  // 16: uscita tornante
  { x: 375, y: 1.04, z: 300, halfWidth: 10.8 },   // 17: curva sud-est
  { x: 400, y: 3.25, z: 390, halfWidth: 11 },     // 18: RIENTRO scorciatoia
  { x: 350, y: 5.85, z: 480, halfWidth: 11 },     // 19: curva ampia
  { x: 250, y: 8.45, z: 540, halfWidth: 11 },     // 20: rettilineo sud
  { x: 130, y: 10.4, z: 545, halfWidth: 11 },       // 21: cresta sud
  { x: 20, y: 7.8, z: 520, halfWidth: 11 },        // 22: discesa
  { x: -90, y: 5.2, z: 540, halfWidth: 11 },       // 23: curva dolce
  { x: -200, y: 3.9, z: 555, halfWidth: 11 },      // 24: rettilineo ovest
  { x: -310, y: 5.2, z: 520, halfWidth: 11 },      // 25: curva sud-ovest
  { x: -385, y: 7.15, z: 440, halfWidth: 10.8 },  // 26: salita ovest
  { x: -400, y: 9.1, z: 330, halfWidth: 10.8 },    // 27
  { x: -395, y: 11.05, z: 190, halfWidth: 10.5 },  // 28
  { x: -392, y: 11.05, z: 60, halfWidth: 10.5 },   // 29
  { x: -388, y: 11.44, z: -70, halfWidth: 10.5 },   // 30: ingresso tornante alto
  { x: -325, y: 10.92, z: -150, halfWidth: 10.5 },  // 31: TORNANTE
  { x: -255, y: 9.62, z: -105, halfWidth: 10.5 },  // 32: uscita tornante
  { x: -235, y: 8.19, z: -20, halfWidth: 10.8 },   // 33: discesa
  { x: -215, y: 6.24, z: 90, halfWidth: 10.8 },    // 34
  { x: -205, y: 4.55, z: 190, halfWidth: 11 },    // 35
  { x: -195, y: 2.6, z: 280, halfWidth: 11 },      // 36
  { x: -150, y: 1.3, z: 350, halfWidth: 11.5 },    // 37: parabolica
  { x: -70, y: 0.52, z: 365, halfWidth: 12 },     // 38
  { x: -15, y: 0.0, z: 320, halfWidth: 12.3 },     // 39: lancio verso il traguardo
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function buildClosedSamples(controls: TrackControlNode[], subPerSeg = 16): {
  samples: TrackSample[];
  totalLength: number;
} {
  const n = controls.length;
  const raw: { pos: Vec3; halfWidth: number }[] = [];
  for (let i = 0; i < n; i++) {
    const c0 = controls[(i - 1 + n) % n];
    const c1 = controls[i];
    const c2 = controls[(i + 1) % n];
    const c3 = controls[(i + 2) % n];
    for (let j = 0; j < subPerSeg; j++) {
      const u = j / subPerSeg;
      raw.push({
        pos: {
          x: catmullRom(c0.x, c1.x, c2.x, c3.x, u),
          y: catmullRom(c0.y, c1.y, c2.y, c3.y, u),
          z: catmullRom(c0.z, c1.z, c2.z, c3.z, u),
        },
        halfWidth: c1.halfWidth + (c2.halfWidth - c1.halfWidth) * u,
      });
    }
  }

  let totalLength = 0;
  const cumS: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].pos;
    const b = raw[i].pos;
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(totalLength);
  }
  const closeDist = Math.hypot(
    raw[0].pos.x - raw[raw.length - 1].pos.x,
    raw[0].pos.z - raw[raw.length - 1].pos.z,
  );
  totalLength += closeDist;

  const samples: TrackSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[(i - 1 + raw.length) % raw.length].pos;
    const next = raw[(i + 1) % raw.length].pos;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const xzLen = Math.max(0.001, Math.hypot(dx, dz));
    const dirX = dx / xzLen;
    const dirZ = dz / xzLen;
    const rightX = -dirZ;
    const rightZ = dirX;
    samples.push({
      idx: i,
      s: cumS[i],
      t: cumS[i] / totalLength,
      pos: raw[i].pos,
      dir: { x: dirX, y: dy / xzLen, z: dirZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: raw[i].halfWidth,
      slopeY: dy / xzLen,
    });
  }

  return { samples, totalLength };
}

function buildOpenBranchSamples(
  controls: TrackControlNode[],
  startMainT: number,
  endMainT: number,
  subPerSeg = 18,
): { samples: TrackSample[]; totalLength: number } {
  const raw: { pos: Vec3; halfWidth: number }[] = [];
  // Segment i from controls[i] to controls[i+1], skipping phantom lead-in/out segments (0->1 and last-1->last)
  for (let i = 1; i < controls.length - 2; i++) {
    const c0 = controls[i - 1];
    const c1 = controls[i];
    const c2 = controls[i + 1];
    const c3 = controls[i + 2];
    const count = i === controls.length - 3 ? subPerSeg + 1 : subPerSeg;
    for (let j = 0; j < count; j++) {
      const u = j / subPerSeg;
      raw.push({
        pos: {
          x: catmullRom(c0.x, c1.x, c2.x, c3.x, u),
          y: catmullRom(c0.y, c1.y, c2.y, c3.y, u),
          z: catmullRom(c0.z, c1.z, c2.z, c3.z, u),
        },
        halfWidth: c1.halfWidth + (c2.halfWidth - c1.halfWidth) * u,
      });
    }
  }

  let totalLength = 0;
  const cumS: number[] = [0];
  for (let i = 1; i < raw.length; i++) {
    const a = raw[i - 1].pos;
    const b = raw[i].pos;
    totalLength += Math.hypot(b.x - a.x, b.z - a.z);
    cumS.push(totalLength);
  }
  const safeLen = Math.max(1, totalLength);
  const deltaT = ((endMainT - startMainT) % 1 + 1) % 1;

  const samples: TrackSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[Math.max(0, i - 1)].pos;
    const next = raw[Math.min(raw.length - 1, i + 1)].pos;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const xzLen = Math.max(0.001, Math.hypot(dx, dz));
    const dirX = dx / xzLen;
    const dirZ = dz / xzLen;
    const rightX = -dirZ;
    const rightZ = dirX;
    const frac = cumS[i] / safeLen;
    samples.push({
      idx: i,
      s: cumS[i],
      t: (startMainT + deltaT * frac) % 1,
      pos: raw[i].pos,
      dir: { x: dirX, y: dy / xzLen, z: dirZ },
      right: { x: rightX, y: 0, z: rightZ },
      halfWidth: raw[i].halfWidth,
      slopeY: dy / xzLen,
    });
  }
  return { samples, totalLength };
}


// Determine which side (+1 or -1 along main.right) the alternate road exits/enters on
function computeJunctionSide(main: TrackSample[], alt: TrackSample[], mainIdx: number, altIdx: number): 1 | -1 {
  const ms = main[mainIdx];
  const as = alt[altIdx];
  const dot = (as.pos.x - ms.pos.x) * ms.right.x + (as.pos.z - ms.pos.z) * ms.right.z;
  return dot >= 0 ? 1 : -1;
}


const SUB_PER_SEG = 16;

export interface ForkConnectorWall {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  nx: number;
  nz: number;
  len: number;
  twoSided: boolean;
}

interface TrackData {
  id: CircuitTrackId;
  samples: TrackSample[];
  totalLength: number;
  finishIdx: number;
  finishT: number;
  splitIdx: number;
  mergeIdx: number;
  altSamples: TrackSample[];
  altLength: number;
  forkSplitSide: 1 | -1;
  forkMergeSide: 1 | -1;
  mudZones: CircuitMudZone[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  altBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  minimapPoints: { x: number; z: number }[];
  altMinimapPoints: { x: number; z: number }[];
  boostPads: TrackBoostPad[];
  ramps: TrackRampDef[];
  itemBoxes: CircuitItemBoxDef[];
  mainForkOpenL: boolean[];
  mainForkOpenR: boolean[];
  altForkOpenL: boolean[];
  altForkOpenR: boolean[];
  forkConnectors: ForkConnectorWall[];
}

function createTrack(
  id: CircuitTrackId,
  controls: TrackControlNode[],
  splitCtrl: number,
  mergeCtrl: number,
  altMiddleBuilder: (samples: TrackSample[]) => TrackControlNode[],
  altMudFrom: number,
  altMudTo: number,
  mainMudFrom: number,
  mainMudTo: number,
  mainMudLat: [number, number],
  boundsPad: [number, number],
  layoutBuilder: (
    sampleAtMainFrac: (frac: number, latOffset?: number) => { pos: Vec3; yaw: number; slopeY: number },
    sampleAtAltFrac: (frac: number, latOffset?: number) => { pos: Vec3; yaw: number; slopeY: number },
  ) => { pads: TrackBoostPad[]; ramps: TrackRampDef[]; boxes: CircuitItemBoxDef[] },
): TrackData {
  const built = buildClosedSamples(controls, SUB_PER_SEG);
  const samples = built.samples;
  const finishIdx = SUB_PER_SEG;
  const splitIdx = splitCtrl * SUB_PER_SEG;
  const mergeIdx = mergeCtrl * SUB_PER_SEG;
  const altNodes: TrackControlNode[] = [
    { ...samples[splitIdx - 6].pos, halfWidth: 11.4 },
    { ...samples[splitIdx].pos, halfWidth: 11.2 },
    ...altMiddleBuilder(samples),
    { ...samples[mergeIdx].pos, halfWidth: 11.2 },
    { ...samples[mergeIdx + 6].pos, halfWidth: 11.4 },
  ];
  const builtAlt = buildOpenBranchSamples(altNodes, samples[splitIdx].t, samples[mergeIdx].t, 16);
  const altSamples = builtAlt.samples;
  const main = samples;
  const alt = altSamples;

  // Allinea dolcemente la quota Y della diramazione al tracciato principale negli incroci (split & merge)
  // per evitare scalini o sporgenze di un lato pista sopra l'altro nell'apron del bivio.
  const closestOnMainXZ = (px: number, pz: number): { clear: number; y: number } => {
    let bestClear = 1e9;
    let bestY = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % samples.length];
      const vx = b.pos.x - a.pos.x;
      const vz = b.pos.z - a.pos.z;
      const l2 = vx * vx + vz * vz;
      const u = l2 < 1e-6 ? 0 : Math.max(0, Math.min(1, ((px - a.pos.x) * vx + (pz - a.pos.z) * vz) / l2));
      const qx = a.pos.x + vx * u;
      const qz = a.pos.z + vz * u;
      const hw = a.halfWidth + (b.halfWidth - a.halfWidth) * u;
      const clear = Math.hypot(px - qx, pz - qz) - hw;
      if (clear < bestClear) {
        bestClear = clear;
        bestY = a.pos.y + (b.pos.y - a.pos.y) * u;
      }
    }
    return { clear: bestClear, y: bestY };
  };
  for (let i = 0; i < alt.length; i++) {
    if (i > 24 && i < alt.length - 25) continue;
    const m = closestOnMainXZ(alt[i].pos.x, alt[i].pos.z);
    if (m.clear < 14.0) {
      const t = Math.max(0, Math.min(1, m.clear / 14.0));
      const w = 1 - t * t * (3 - 2 * t);
      alt[i].pos.y = alt[i].pos.y * (1 - w) + m.y * w;
    }
  }
  for (let i = 0; i < alt.length; i++) {
    const prev = alt[Math.max(0, i - 1)].pos;
    const next = alt[Math.min(alt.length - 1, i + 1)].pos;
    const xzLen = Math.max(0.001, Math.hypot(next.x - prev.x, next.z - prev.z));
    const slopeY = (next.y - prev.y) / xzLen;
    alt[i].dir.y = slopeY;
    alt[i].slopeY = slopeY;
  }

  const forkSplitSide = computeJunctionSide(samples, alt, splitIdx + 5, Math.min(alt.length - 1, 7));
  const forkMergeSide = computeJunctionSide(samples, alt, mergeIdx - 5, Math.max(0, alt.length - 8));
  const mudZones: CircuitMudZone[] = [
    {
      id: 'mud_alt_canyon',
      onAlt: true,
      startIdx: Math.floor(alt.length * altMudFrom),
      endIdx: Math.floor(alt.length * altMudTo),
      minLatRatio: -0.92,
      maxLatRatio: 0.92,
    },
    {
      id: 'mud_main_west_valley',
      onAlt: false,
      startIdx: Math.floor(samples.length * mainMudFrom),
      endIdx: Math.floor(samples.length * mainMudTo),
      minLatRatio: mainMudLat[0],
      maxLatRatio: mainMudLat[1],
    },
  ];
  const boundsOf = (list: TrackSample[], pad: number) => {
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const sp of list) {
      if (sp.pos.x < a) a = sp.pos.x;
      if (sp.pos.x > b) b = sp.pos.x;
      if (sp.pos.z < c) c = sp.pos.z;
      if (sp.pos.z > d) d = sp.pos.z;
    }
    return { minX: a - pad, maxX: b + pad, minZ: c - pad, maxZ: d + pad };
  };
  const bounds = boundsOf([...samples, ...alt], boundsPad[0]);
  const altBounds = boundsOf(alt, boundsPad[1]);
  const minimapPoints = samples.filter((_, idx) => idx % 3 === 0).map((sp) => ({ x: sp.pos.x, z: sp.pos.z }));
  const altMinimapPoints = alt
    .filter((_, idx) => idx % 2 === 0 || idx === alt.length - 1)
    .map((sp) => ({ x: sp.pos.x, z: sp.pos.z }));

  const mainAtT = (tNorm: number): TrackSample => {
    const wrapped = ((tNorm % 1) + 1) % 1;
    return samples[Math.floor(wrapped * samples.length) % samples.length];
  };
  const altAtFrac = (frac: number): TrackSample => {
    const clamped = Math.max(0, Math.min(0.9999, frac));
    return alt[Math.floor(clamped * alt.length)];
  };
  const sampleAtMainFrac = (frac: number, latOffset = 0) => {
    const s = mainAtT(frac);
    return {
      pos: { x: s.pos.x + s.right.x * latOffset, y: s.pos.y, z: s.pos.z + s.right.z * latOffset },
      yaw: Math.atan2(s.dir.x, s.dir.z),
      slopeY: s.slopeY,
    };
  };
  const sampleAtAltFrac = (frac: number, latOffset = 0) => {
    const s = altAtFrac(frac);
    return {
      pos: { x: s.pos.x + s.right.x * latOffset, y: s.pos.y, z: s.pos.z + s.right.z * latOffset },
      yaw: Math.atan2(s.dir.x, s.dir.z),
      slopeY: s.slopeY,
    };
  };
  const lay = layoutBuilder(sampleAtMainFrac, sampleAtAltFrac);

  // Calcolo geometrico esatto delle aperture ai bivi (nessuna staccionata attraversa l'altra strada, nessun buco scoperto)
  const distToSegXZ = (px: number, pz: number, a: TrackSample, b: TrackSample): number => {
    const vx = b.pos.x - a.pos.x;
    const vz = b.pos.z - a.pos.z;
    const l2 = vx * vx + vz * vz;
    if (l2 < 1e-6) return Math.hypot(px - a.pos.x, pz - a.pos.z);
    const u = Math.max(0, Math.min(1, ((px - a.pos.x) * vx + (pz - a.pos.z) * vz) / l2));
    return Math.hypot(px - (a.pos.x + vx * u), pz - (a.pos.z + vz * u));
  };
  const edgeClearOfList = (
    x: number,
    z: number,
    list: TrackSample[],
    closed: boolean,
  ): number => {
    let best = 1e9;
    const segCount = closed ? list.length : list.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = list[i];
      const b = list[(i + 1) % list.length];
      const hw = (a.halfWidth + b.halfWidth) * 0.5;
      const d = distToSegXZ(x, z, a, b) - hw;
      if (d < best) best = d;
    }
    return best;
  };
  const mainForkOpenL = samples.map((s) => {
    const rx = s.pos.x - s.right.x * (s.halfWidth + 0.42);
    const rz = s.pos.z - s.right.z * (s.halfWidth + 0.42);
    return edgeClearOfList(rx, rz, alt, false) < 0.05;
  });
  const mainForkOpenR = samples.map((s) => {
    const rx = s.pos.x + s.right.x * (s.halfWidth + 0.42);
    const rz = s.pos.z + s.right.z * (s.halfWidth + 0.42);
    return edgeClearOfList(rx, rz, alt, false) < 0.05;
  });
  const altForkOpenL = alt.map((s) => {
    const rx = s.pos.x - s.right.x * (s.halfWidth + 0.42);
    const rz = s.pos.z - s.right.z * (s.halfWidth + 0.42);
    return edgeClearOfList(rx, rz, samples, true) < 0.05;
  });
  const altForkOpenR = alt.map((s) => {
    const rx = s.pos.x + s.right.x * (s.halfWidth + 0.42);
    const rz = s.pos.z + s.right.z * (s.halfWidth + 0.42);
    return edgeClearOfList(rx, rz, samples, true) < 0.05;
  });

  const N = samples.length;
  const M = alt.length;
  const edgePt = (s: TrackSample, side: -1 | 1) => {
    const hw = s.halfWidth + 0.42;
    return {
      x: s.pos.x + s.right.x * side * hw,
      y: s.pos.y,
      z: s.pos.z + s.right.z * side * hw,
    };
  };
  const makeConnector = (
    p0: { x: number; y: number; z: number },
    p1: { x: number; y: number; z: number },
    roadRef: Vec3,
    twoSided: boolean,
  ): ForkConnectorWall => {
    const dx = p1.x - p0.x;
    const dz = p1.z - p0.z;
    const len = Math.max(0.001, Math.hypot(dx, dz));
    const tx = dx / len;
    const tz = dz / len;
    let nx = -tz;
    let nz = tx;
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    if ((roadRef.x - mx) * nx + (roadRef.z - mz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    return { ax: p0.x, ay: p0.y, az: p0.z, bx: p1.x, by: p1.y, bz: p1.z, nx, nz, len, twoSided };
  };

  const innerAtSplit = (forkSplitSide === 1 ? -1 : 1) as -1 | 1;
  const innerAtMerge = (forkMergeSide === 1 ? -1 : 1) as -1 | 1;

  let mSplitBefore = splitIdx;
  for (let k = 0; k < 25; k++) {
    const idx = (splitIdx - k + N) % N;
    if (!(forkSplitSide < 0 ? mainForkOpenL[idx] : mainForkOpenR[idx])) {
      mSplitBefore = idx;
      break;
    }
  }
  let mSplitAfter = splitIdx;
  for (let k = 0; k < 25; k++) {
    const idx = (splitIdx + k) % N;
    if (!(forkSplitSide < 0 ? mainForkOpenL[idx] : mainForkOpenR[idx])) {
      mSplitAfter = idx;
      break;
    }
  }
  let aSplitOuter = 0;
  for (let k = 0; k < Math.min(25, M); k++) {
    if (!(forkSplitSide < 0 ? altForkOpenL[k] : altForkOpenR[k])) {
      aSplitOuter = k;
      break;
    }
  }
  let aSplitInner = 0;
  for (let k = 0; k < Math.min(25, M); k++) {
    if (!(innerAtSplit < 0 ? altForkOpenL[k] : altForkOpenR[k])) {
      aSplitInner = k;
      break;
    }
  }

  let mMergeBefore = mergeIdx;
  for (let k = 0; k < 25; k++) {
    const idx = (mergeIdx - k + N) % N;
    if (!(forkMergeSide < 0 ? mainForkOpenL[idx] : mainForkOpenR[idx])) {
      mMergeBefore = idx;
      break;
    }
  }
  let mMergeAfter = mergeIdx;
  for (let k = 0; k < 25; k++) {
    const idx = (mergeIdx + k) % N;
    if (!(forkMergeSide < 0 ? mainForkOpenL[idx] : mainForkOpenR[idx])) {
      mMergeAfter = idx;
      break;
    }
  }
  let aMergeOuter = M - 1;
  for (let k = M - 1; k >= Math.max(0, M - 25); k--) {
    if (!(forkMergeSide < 0 ? altForkOpenL[k] : altForkOpenR[k])) {
      aMergeOuter = k;
      break;
    }
  }
  let aMergeInner = M - 1;
  for (let k = M - 1; k >= Math.max(0, M - 25); k--) {
    if (!(innerAtMerge < 0 ? altForkOpenL[k] : altForkOpenR[k])) {
      aMergeInner = k;
      break;
    }
  }

  const splitRoadRef = samples[splitIdx].pos;
  const mergeRoadRef = samples[mergeIdx].pos;
  const forkConnectors: ForkConnectorWall[] = [
    makeConnector(edgePt(samples[mSplitBefore], forkSplitSide), edgePt(alt[aSplitOuter], forkSplitSide), splitRoadRef, false),
    makeConnector(edgePt(samples[mSplitAfter], forkSplitSide), edgePt(alt[aSplitInner], innerAtSplit), splitRoadRef, true),
    makeConnector(edgePt(samples[mMergeBefore], forkMergeSide), edgePt(alt[aMergeInner], innerAtMerge), mergeRoadRef, true),
    makeConnector(edgePt(alt[aMergeOuter], forkMergeSide), edgePt(samples[mMergeAfter], forkMergeSide), mergeRoadRef, false),
  ];

  return {
    id,
    samples,
    totalLength: built.totalLength,
    finishIdx,
    finishT: samples[finishIdx].t,
    splitIdx,
    mergeIdx,
    altSamples,
    altLength: builtAlt.totalLength,
    forkSplitSide,
    forkMergeSide,
    mudZones,
    bounds,
    altBounds,
    minimapPoints,
    altMinimapPoints,
    boostPads: lay.pads,
    ramps: lay.ramps,
    itemBoxes: lay.boxes,
    mainForkOpenL,
    mainForkOpenR,
    altForkOpenL,
    altForkOpenR,
    forkConnectors,
  };
}

const TRACKS: Record<'classic' | 'ring', TrackData> = {
  classic: createTrack(
    'classic',
    CLASSIC_CONTROLS,
    9,
    16,
    () => [
  { x: 675, y: 1.5, z: 25, halfWidth: 10.4 },      // Canyon Entry
  { x: 580, y: 0.9, z: 165, halfWidth: 10.2 },     // Deep Muddy Valley 1
  { x: 475, y: 0.9, z: 315, halfWidth: 10.2 },     // Canyon S-Bend
  { x: 375, y: 1.1, z: 445, halfWidth: 10.2 },     // Deep Muddy Valley 2
  { x: 315, y: 2.3, z: 530, halfWidth: 10.6 },     // Canyon Exit Jump
    ],
    0.22,
    0.72,
    0.875,
    0.915,
    [-0.78, 0.42],
    [42, 48],
    (sampleAtMainFrac, sampleAtAltFrac) => {
const CIRCUIT_BOOST_PADS: TrackBoostPad[] = [
  { id: 'boost_1', ...sampleAtMainFrac(0.075, 0), radius: 3.6 },
  { id: 'boost_2', ...sampleAtMainFrac(0.18, -2.5), radius: 3.6 },
  { id: 'boost_3', ...sampleAtMainFrac(0.28, 2.2), radius: 3.6 },
  { id: 'boost_4', ...sampleAtMainFrac(0.39, 2.4), radius: 3.6 },
  { id: 'boost_5', ...sampleAtMainFrac(0.51, 0), radius: 3.6 },
  { id: 'boost_6', ...sampleAtMainFrac(0.62, -2.4), radius: 3.6 },
  { id: 'boost_7', ...sampleAtMainFrac(0.73, 2.0), radius: 3.6 },
  { id: 'boost_8', ...sampleAtMainFrac(0.84, -2.0), radius: 3.6 },
  { id: 'boost_9', ...sampleAtMainFrac(0.94, 0), radius: 3.6 },
  { id: 'boost_alt_1', ...sampleAtAltFrac(0.18, 0), radius: 3.6 },
  { id: 'boost_alt_2', ...sampleAtAltFrac(0.50, 0), radius: 3.6 },
  { id: 'boost_alt_3', ...sampleAtAltFrac(0.80, 0), radius: 3.6 },
];

const CIRCUIT_RAMPS: TrackRampDef[] = [
  {
    id: 'ramp_start_straight',
    ...sampleAtMainFrac(0.10, 0),
    width: 8.2,
    length: 6.8,
    launchVelY: 9.4,
    boostSpeed: 26.5,
  },
  {
    id: 'ramp_viaduct',
    ...sampleAtMainFrac(0.21, 0),
    width: 8.0,
    length: 6.6,
    launchVelY: 9.2,
    boostSpeed: 26.0,
  },
  {
    id: 'ramp_north_ridge',
    ...sampleAtMainFrac(0.30, 0),
    width: 7.8,
    length: 6.5,
    launchVelY: 9.0,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_east_straight',
    ...sampleAtMainFrac(0.42, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.2,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_stadium_crest',
    ...sampleAtMainFrac(0.54, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.0,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_alt_canyon_1',
    ...sampleAtAltFrac(0.32, 0),
    width: 7.6,
    length: 6.4,
    launchVelY: 9.2,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_alt_canyon_2',
    ...sampleAtAltFrac(0.84, 0),
    width: 7.6,
    length: 6.4,
    launchVelY: 9.8,
    boostSpeed: 27.0,
  },
  {
    id: 'ramp_lakeside',
    ...sampleAtMainFrac(0.66, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.2,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_alpine',
    ...sampleAtMainFrac(0.76, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.0,
    boostSpeed: 25.0,
  },
  {
    id: 'ramp_west_valley',
    ...sampleAtMainFrac(0.86, 0),
    width: 7.8,
    length: 6.4,
    launchVelY: 9.0,
    boostSpeed: 25.5,
  },
  {
    id: 'ramp_final',
    ...sampleAtMainFrac(0.95, 0),
    width: 8.0,
    length: 6.6,
    launchVelY: 9.4,
    boostSpeed: 26.0,
  },
];

// Rows of visible 3D powerup pickups along both the main Grand Prix road and the alternate Canyon/Mud route
const CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = [
  { id: 'box_r1_l', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.08, -4.5).pos },
  { id: 'box_r1_c', defaultKind: 'turbo', pos: sampleAtMainFrac(0.08, 0).pos },
  { id: 'box_r1_r', defaultKind: 'bomb', pos: sampleAtMainFrac(0.08, 4.5).pos },

  { id: 'box_r2_l', defaultKind: 'shield', pos: sampleAtMainFrac(0.17, -4.2).pos },
  { id: 'box_r2_c', defaultKind: 'lightning', pos: sampleAtMainFrac(0.17, 0).pos },
  { id: 'box_r2_r', defaultKind: 'wrench', pos: sampleAtMainFrac(0.17, 4.2).pos },

  { id: 'box_r3_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.27, -4.2).pos },
  { id: 'box_r3_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.27, 0).pos },
  { id: 'box_r3_r', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.27, 4.2).pos },

  // Main East Coastal Highway pickups
  { id: 'box_r4_l', defaultKind: 'bomb', pos: sampleAtMainFrac(0.38, -4.2).pos },
  { id: 'box_r4_c', defaultKind: 'turbo', pos: sampleAtMainFrac(0.38, 0).pos },
  { id: 'box_r4_r', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.38, 4.2).pos },

  { id: 'box_r5_l', defaultKind: 'wrench', pos: sampleAtMainFrac(0.47, -4.2).pos },
  { id: 'box_r5_c', defaultKind: 'lightning', pos: sampleAtMainFrac(0.47, 0).pos },
  { id: 'box_r5_r', defaultKind: 'shield', pos: sampleAtMainFrac(0.47, 4.2).pos },

  { id: 'box_r5b_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.55, -4.1).pos },
  { id: 'box_r5b_r', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.55, 4.1).pos },

  // Alternate Canyon & Mud Route high-value pickups
  { id: 'box_alt_1_l', defaultKind: 'turbo', pos: sampleAtAltFrac(0.22, -3.5).pos },
  { id: 'box_alt_1_r', defaultKind: 'homing_missile', pos: sampleAtAltFrac(0.22, 3.5).pos },
  { id: 'box_alt_2_c', defaultKind: 'shield', pos: sampleAtAltFrac(0.48, 0).pos },
  { id: 'box_alt_3_l', defaultKind: 'wrench', pos: sampleAtAltFrac(0.72, -3.5).pos },
  { id: 'box_alt_3_r', defaultKind: 'bomb', pos: sampleAtAltFrac(0.72, 3.5).pos },

  // Post-merge Lakeside & Alpine pickups
  { id: 'box_r6_l', defaultKind: 'shockwave', pos: sampleAtMainFrac(0.64, -4.2).pos },
  { id: 'box_r6_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.64, 0).pos },
  { id: 'box_r6_r', defaultKind: 'bomb', pos: sampleAtMainFrac(0.64, 4.2).pos },

  { id: 'box_r7_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.74, -4.1).pos },
  { id: 'box_r7_c', defaultKind: 'lightning', pos: sampleAtMainFrac(0.74, 0).pos },
  { id: 'box_r7_r', defaultKind: 'shield', pos: sampleAtMainFrac(0.74, 4.1).pos },

  { id: 'box_r8_l', defaultKind: 'wrench', pos: sampleAtMainFrac(0.83, -4.0).pos },
  { id: 'box_r8_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(0.83, 0).pos },
  { id: 'box_r8_r', defaultKind: 'bomb', pos: sampleAtMainFrac(0.83, 4.0).pos },

  { id: 'box_r9_l', defaultKind: 'turbo', pos: sampleAtMainFrac(0.92, -4.0).pos },
  { id: 'box_r9_c', defaultKind: 'shield', pos: sampleAtMainFrac(0.92, 0).pos },
  { id: 'box_r9_r', defaultKind: 'lightning', pos: sampleAtMainFrac(0.92, 4.0).pos },
];


      return { pads: CIRCUIT_BOOST_PADS, ramps: CIRCUIT_RAMPS, boxes: CIRCUIT_ITEM_BOXES };
    },
  ),
  ring: createTrack(
    'ring',
    RING_CONTROLS,
    12,
    18,
    () => [
  { x: 462, y: 1.3, z: 28, halfWidth: 10.4 },      // Ingresso sterrato
  { x: 476, y: 0.9, z: 125, halfWidth: 10.2 },     // Valle fangosa 1
  { x: 466, y: 0.7, z: 225, halfWidth: 10.2 },     // Curva dello sterrato
  { x: 446, y: 1.0, z: 318, halfWidth: 10.4 },     // Uscita in salto
    ],
    0.3,
    0.6,
    0.842,
    0.872,
    [-0.78, 0.42],
    [42, 48],
    (sampleAtMainFrac, sampleAtAltFrac) => {
const CIRCUIT_BOOST_PADS: TrackBoostPad[] = [
  { id: 'boost_1', ...sampleAtMainFrac(3.2/40, 0), radius: 3.6 },
  { id: 'boost_2', ...sampleAtMainFrac(6.0/40, -2.5), radius: 3.6 },
  { id: 'boost_3', ...sampleAtMainFrac(9.6/40, 2.2), radius: 3.6 },
  { id: 'boost_4', ...sampleAtMainFrac(12.8/40, -2.2), radius: 3.6 },
  { id: 'boost_5', ...sampleAtMainFrac(19.2/40, 2.4), radius: 3.6 },
  { id: 'boost_6', ...sampleAtMainFrac(22.6/40, 0), radius: 3.6 },
  { id: 'boost_7', ...sampleAtMainFrac(25.6/40, -2.4), radius: 3.6 },
  { id: 'boost_8', ...sampleAtMainFrac(29.2/40, 2.0), radius: 3.6 },
  { id: 'boost_9', ...sampleAtMainFrac(33.2/40, -2.0), radius: 3.6 },
  { id: 'boost_10', ...sampleAtMainFrac(36.0/40, 0), radius: 3.6 },
  { id: 'boost_11', ...sampleAtMainFrac(38.0/40, 2.2), radius: 3.6 },
  { id: 'boost_alt_1', ...sampleAtAltFrac(0.20, 0), radius: 3.6 },
  { id: 'boost_alt_2', ...sampleAtAltFrac(0.50, 0), radius: 3.6 },
  { id: 'boost_alt_3', ...sampleAtAltFrac(0.78, 0), radius: 3.6 },
];

const CIRCUIT_RAMPS: TrackRampDef[] = [
  { id: 'ramp_start_straight', ...sampleAtMainFrac(2.0/40, 0), width: 7.8, length: 6.5, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_east_straight', ...sampleAtMainFrac(16.5/40, 0), width: 7.8, length: 6.5, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_south_straight', ...sampleAtMainFrac(20.5/40, 0), width: 7.8, length: 6.5, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_south_west', ...sampleAtMainFrac(24.3/40, 0), width: 7.8, length: 6.5, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_west_climb', ...sampleAtMainFrac(28.3/40, 0), width: 7.8, length: 6.5, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_infield', ...sampleAtMainFrac(35.5/40, 0), width: 7.8, length: 6.5, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_alt_1', ...sampleAtAltFrac(0.34, 0), width: 7.6, length: 6.4, launchVelY: 9.2, boostSpeed: 25.5 },
  { id: 'ramp_alt_2', ...sampleAtAltFrac(0.84, 0), width: 7.6, length: 6.4, launchVelY: 9.6, boostSpeed: 26.5 },
];

// Rows of visible 3D powerup pickups along both the main Grand Prix road and the alternate Canyon/Mud route
const CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = [
  { id: 'box_r1_l', defaultKind: 'shockwave', pos: sampleAtMainFrac(2.6/40, -4.2).pos },
  { id: 'box_r1_c', defaultKind: 'turbo', pos: sampleAtMainFrac(2.6/40, 0).pos },
  { id: 'box_r1_r', defaultKind: 'bomb', pos: sampleAtMainFrac(2.6/40, 4.2).pos },
  { id: 'box_r2_l', defaultKind: 'shield', pos: sampleAtMainFrac(5.2/40, -4.2).pos },
  { id: 'box_r2_c', defaultKind: 'lightning', pos: sampleAtMainFrac(5.2/40, 0).pos },
  { id: 'box_r2_r', defaultKind: 'wrench', pos: sampleAtMainFrac(5.2/40, 4.2).pos },
  { id: 'box_r3_l', defaultKind: 'turbo', pos: sampleAtMainFrac(10.3/40, -4.2).pos },
  { id: 'box_r3_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(10.3/40, 0).pos },
  { id: 'box_r3_r', defaultKind: 'shockwave', pos: sampleAtMainFrac(10.3/40, 4.2).pos },
  { id: 'box_r4_l', defaultKind: 'bomb', pos: sampleAtMainFrac(13.8/40, -4.2).pos },
  { id: 'box_r4_c', defaultKind: 'turbo', pos: sampleAtMainFrac(13.8/40, 0).pos },
  { id: 'box_r4_r', defaultKind: 'homing_missile', pos: sampleAtMainFrac(13.8/40, 4.2).pos },
  { id: 'box_r5_l', defaultKind: 'wrench', pos: sampleAtMainFrac(19.6/40, -4.2).pos },
  { id: 'box_r5_c', defaultKind: 'lightning', pos: sampleAtMainFrac(19.6/40, 0).pos },
  { id: 'box_r5_r', defaultKind: 'shield', pos: sampleAtMainFrac(19.6/40, 4.2).pos },
  { id: 'box_r6_l', defaultKind: 'turbo', pos: sampleAtMainFrac(23.4/40, -4.2).pos },
  { id: 'box_r6_c', defaultKind: 'shockwave', pos: sampleAtMainFrac(23.4/40, 0).pos },
  { id: 'box_r6_r', defaultKind: 'bomb', pos: sampleAtMainFrac(23.4/40, 4.2).pos },
  { id: 'box_r7_l', defaultKind: 'homing_missile', pos: sampleAtMainFrac(27.2/40, -4.2).pos },
  { id: 'box_r7_c', defaultKind: 'shield', pos: sampleAtMainFrac(27.2/40, 0).pos },
  { id: 'box_r7_r', defaultKind: 'turbo', pos: sampleAtMainFrac(27.2/40, 4.2).pos },
  { id: 'box_r8_l', defaultKind: 'lightning', pos: sampleAtMainFrac(30.6/40, -4.2).pos },
  { id: 'box_r8_c', defaultKind: 'bomb', pos: sampleAtMainFrac(30.6/40, 0).pos },
  { id: 'box_r8_r', defaultKind: 'wrench', pos: sampleAtMainFrac(30.6/40, 4.2).pos },
  { id: 'box_r9_l', defaultKind: 'shockwave', pos: sampleAtMainFrac(34.4/40, -4.2).pos },
  { id: 'box_r9_c', defaultKind: 'homing_missile', pos: sampleAtMainFrac(34.4/40, 0).pos },
  { id: 'box_r9_r', defaultKind: 'turbo', pos: sampleAtMainFrac(34.4/40, 4.2).pos },
  { id: 'box_r10_l', defaultKind: 'shield', pos: sampleAtMainFrac(37.2/40, -4.2).pos },
  { id: 'box_r10_c', defaultKind: 'turbo', pos: sampleAtMainFrac(37.2/40, 0).pos },
  { id: 'box_r10_r', defaultKind: 'lightning', pos: sampleAtMainFrac(37.2/40, 4.2).pos },
  { id: 'box_alt_1_l', defaultKind: 'turbo', pos: sampleAtAltFrac(0.24, -3.5).pos },
  { id: 'box_alt_1_r', defaultKind: 'homing_missile', pos: sampleAtAltFrac(0.24, 3.5).pos },
  { id: 'box_alt_2_c', defaultKind: 'shield', pos: sampleAtAltFrac(0.50, 0).pos },
  { id: 'box_alt_3_l', defaultKind: 'wrench', pos: sampleAtAltFrac(0.70, -3.5).pos },
  { id: 'box_alt_3_r', defaultKind: 'bomb', pos: sampleAtAltFrac(0.70, 3.5).pos },
];


      return { pads: CIRCUIT_BOOST_PADS, ramps: CIRCUIT_RAMPS, boxes: CIRCUIT_ITEM_BOXES };
    },
  ),
};

// ============================================================================
// PISTA ATTIVA: gli export sono "live bindings", cambiano con setCircuitTrack().
// Il server (piu' stanze nello stesso processo) richiama setCircuitTrack prima di ogni
// passo di simulazione; il client la imposta all'inizio della partita.
// ============================================================================
export let CIRCUIT_TRACK_ID: CircuitTrackId = 'classic';
export let CIRCUIT_SAMPLES: TrackSample[] = TRACKS.classic.samples;
export let CIRCUIT_TOTAL_LENGTH: number = TRACKS.classic.totalLength;
export let CIRCUIT_FINISH_SAMPLE_IDX: number = TRACKS.classic.finishIdx;
export let CIRCUIT_FINISH_T: number = TRACKS.classic.finishT;
export let CIRCUIT_ALT_SPLIT_MAIN_IDX: number = TRACKS.classic.splitIdx;
export let CIRCUIT_ALT_MERGE_MAIN_IDX: number = TRACKS.classic.mergeIdx;
export let CIRCUIT_ALT_SAMPLES: TrackSample[] = TRACKS.classic.altSamples;
export let CIRCUIT_ALT_LENGTH: number = TRACKS.classic.altLength;
export let CIRCUIT_SHORTCUT_SAMPLES: TrackSample[] = TRACKS.classic.altSamples;
export let CIRCUIT_FORK_SPLIT_SIDE: 1 | -1 = TRACKS.classic.forkSplitSide;
export let CIRCUIT_FORK_MERGE_SIDE: 1 | -1 = TRACKS.classic.forkMergeSide;
export let CIRCUIT_MUD_ZONES: CircuitMudZone[] = TRACKS.classic.mudZones;
export let CIRCUIT_BOUNDS = TRACKS.classic.bounds;
export let CIRCUIT_ALT_BOUNDS = TRACKS.classic.altBounds;
export let CIRCUIT_MINIMAP_POINTS: { x: number; z: number }[] = TRACKS.classic.minimapPoints;
export let CIRCUIT_ALT_MINIMAP_POINTS: { x: number; z: number }[] = TRACKS.classic.altMinimapPoints;
export let CIRCUIT_BOOST_PADS: TrackBoostPad[] = TRACKS.classic.boostPads;
export let CIRCUIT_RAMPS: TrackRampDef[] = TRACKS.classic.ramps;
export let CIRCUIT_ITEM_BOXES: CircuitItemBoxDef[] = TRACKS.classic.itemBoxes;
export const CIRCUIT_OBSTACLES: TrackObstacleProp[] = [];
let CIRCUIT_MAIN_FORK_OPEN_L: boolean[] = TRACKS.classic.mainForkOpenL;
let CIRCUIT_MAIN_FORK_OPEN_R: boolean[] = TRACKS.classic.mainForkOpenR;
let CIRCUIT_ALT_FORK_OPEN_L: boolean[] = TRACKS.classic.altForkOpenL;
let CIRCUIT_ALT_FORK_OPEN_R: boolean[] = TRACKS.classic.altForkOpenR;
export let CIRCUIT_FORK_CONNECTORS: ForkConnectorWall[] = TRACKS.classic.forkConnectors;

export type { CircuitTrackId };

export function setCircuitTrack(id: CircuitTrackId | undefined | null): void {
  const t = TRACKS[id === 'ring' ? 'ring' : 'classic'];
  if (CIRCUIT_TRACK_ID === t.id) return;
  CIRCUIT_TRACK_ID = t.id;
  CIRCUIT_SAMPLES = t.samples;
  CIRCUIT_TOTAL_LENGTH = t.totalLength;
  CIRCUIT_FINISH_SAMPLE_IDX = t.finishIdx;
  CIRCUIT_FINISH_T = t.finishT;
  CIRCUIT_ALT_SPLIT_MAIN_IDX = t.splitIdx;
  CIRCUIT_ALT_MERGE_MAIN_IDX = t.mergeIdx;
  CIRCUIT_ALT_SAMPLES = t.altSamples;
  CIRCUIT_ALT_LENGTH = t.altLength;
  CIRCUIT_SHORTCUT_SAMPLES = t.altSamples;
  CIRCUIT_FORK_SPLIT_SIDE = t.forkSplitSide;
  CIRCUIT_FORK_MERGE_SIDE = t.forkMergeSide;
  CIRCUIT_MUD_ZONES = t.mudZones;
  CIRCUIT_BOUNDS = t.bounds;
  CIRCUIT_ALT_BOUNDS = t.altBounds;
  CIRCUIT_MINIMAP_POINTS = t.minimapPoints;
  CIRCUIT_ALT_MINIMAP_POINTS = t.altMinimapPoints;
  CIRCUIT_BOOST_PADS = t.boostPads;
  CIRCUIT_RAMPS = t.ramps;
  CIRCUIT_ITEM_BOXES = t.itemBoxes;
  CIRCUIT_MAIN_FORK_OPEN_L = t.mainForkOpenL;
  CIRCUIT_MAIN_FORK_OPEN_R = t.mainForkOpenR;
  CIRCUIT_ALT_FORK_OPEN_L = t.altForkOpenL;
  CIRCUIT_ALT_FORK_OPEN_R = t.altForkOpenR;
  CIRCUIT_FORK_CONNECTORS = t.forkConnectors;
}

export function normalizeCircuitTrackId(v: unknown): CircuitTrackId {
  return v === 'ring' ? 'ring' : 'classic';
}

export function getTrackMinimapLayout(id: CircuitTrackId | undefined | null): {
  mainPoints: { x: number; z: number }[];
  altPoints: { x: number; z: number }[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
} {
  const t = TRACKS[id === 'ring' ? 'ring' : 'classic'];
  return {
    mainPoints: t.minimapPoints,
    altPoints: t.altMinimapPoints,
    bounds: t.bounds,
  };
}

// Densita' campioni: finestre dell'incrocio e look-ahead dei bot sono tarati su ~13 m per campione.
export function junctionScale(): number {
  return Math.max(1, Math.round(13.3 / (CIRCUIT_TOTAL_LENGTH / CIRCUIT_SAMPLES.length)));
}

export function getMainSampleAtT(tNorm: number): TrackSample {
  const wrapped = ((tNorm % 1) + 1) % 1;
  const idx = Math.floor(wrapped * CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length;
  return CIRCUIT_SAMPLES[idx];
}

export function getAltSampleAtFrac(frac: number): TrackSample {
  const clamped = Math.max(0, Math.min(0.9999, frac));
  const idx = Math.floor(clamped * CIRCUIT_ALT_SAMPLES.length);
  return CIRCUIT_ALT_SAMPLES[idx];
}

export interface TrackProjection {
  onShortcut: boolean;
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
  lapProgressT: number;
}

function closestOnSegment(
  px: number,
  pz: number,
  a: TrackSample,
  b: TrackSample,
): { u: number; distSq: number } {
  const vx = b.pos.x - a.pos.x;
  const vz = b.pos.z - a.pos.z;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return { u: 0, distSq: (px - a.pos.x) ** 2 + (pz - a.pos.z) ** 2 };
  const u = Math.max(0, Math.min(1, ((px - a.pos.x) * vx + (pz - a.pos.z) * vz) / lenSq));
  const qx = a.pos.x + vx * u;
  const qz = a.pos.z + vz * u;
  return { u, distSq: (px - qx) ** 2 + (pz - qz) ** 2 };
}

function projectToSpline(
  x: number,
  z: number,
  samples: TrackSample[],
  closed: boolean,
  hintIdx?: number,
): {
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
  distSq: number;
  interpT: number;
} {
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIdx !== undefined && Number.isFinite(hintIdx)) {
    const center = closed
      ? ((Math.round(hintIdx) % n) + n) % n
      : Math.max(0, Math.min(n - 1, Math.round(hintIdx)));
    for (let off = -18; off <= 24; off++) {
      const i = closed ? (center + off + n) % n : center + off;
      if (i < 0 || i >= n) continue;
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  if (bestDistSq > 260) {
    bestIdx = 0;
    bestDistSq = Infinity;
    for (let i = 0; i < n; i++) {
      const sp = samples[i].pos;
      const d2 = (x - sp.x) * (x - sp.x) + (z - sp.z) * (z - sp.z);
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  const prevIdx = closed ? (bestIdx - 1 + n) % n : Math.max(0, bestIdx - 1);
  const nextIdx = closed ? (bestIdx + 1) % n : Math.min(n - 1, bestIdx + 1);
  const candA =
    prevIdx !== bestIdx
      ? closestOnSegment(x, z, samples[prevIdx], samples[bestIdx])
      : { u: 0, distSq: Infinity };
  const candB =
    nextIdx !== bestIdx
      ? closestOnSegment(x, z, samples[bestIdx], samples[nextIdx])
      : { u: 0, distSq: Infinity };

  const useA = candA.distSq <= candB.distSq;
  const sA = useA ? samples[prevIdx] : samples[bestIdx];
  const sB = useA ? samples[bestIdx] : samples[nextIdx];
  const u = useA ? candA.u : candB.u;
  const minDistSq = Math.min(candA.distSq, candB.distSq);

  const px = sA.pos.x + (sB.pos.x - sA.pos.x) * u;
  const py = sA.pos.y + (sB.pos.y - sA.pos.y) * u;
  const pz = sA.pos.z + (sB.pos.z - sA.pos.z) * u;

  const dx = sA.dir.x + (sB.dir.x - sA.dir.x) * u;
  const dy = sA.dir.y + (sB.dir.y - sA.dir.y) * u;
  const dz = sA.dir.z + (sB.dir.z - sA.dir.z) * u;
  const xzLen = Math.max(0.001, Math.hypot(dx, dz));
  const dirX = dx / xzLen;
  const dirZ = dz / xzLen;
  const rightX = -dirZ;
  const rightZ = dirX;
  const halfWidth = sA.halfWidth + (sB.halfWidth - sA.halfWidth) * u;

  const segDeltaT = ((sB.t - sA.t) % 1 + 1) % 1;
  const interpT = ((sA.t + segDeltaT * u) % 1 + 1) % 1;

  const sample: TrackSample = {
    idx: bestIdx,
    s: sA.s + Math.max(0, sB.s - sA.s) * u,
    t: interpT,
    pos: { x: px, y: py, z: pz },
    dir: { x: dirX, y: dy / xzLen, z: dirZ },
    right: { x: rightX, y: 0, z: rightZ },
    halfWidth,
    slopeY: dy / xzLen,
  };

  const lat = (x - px) * rightX + (z - pz) * rightZ;

  return {
    sample,
    signedLateral: lat,
    absLateral: Math.abs(lat),
    halfWidth,
    groundY: py,
    distSq: minDistSq,
    interpT,
  };
}

export function projectToCircuit(
  x: number,
  z: number,
  prevWasShortcut = false,
  hintIdx?: number,
): TrackProjection {
  const mainProj = projectToSpline(
    x,
    z,
    CIRCUIT_SAMPLES,
    true,
    prevWasShortcut ? undefined : hintIdx,
  );

  // Check alternate Canyon/Mud route only when reasonably near its bounding box
  let useAlt = false;
  let altProj: ReturnType<typeof projectToSpline> | null = null;
  if (
    x >= CIRCUIT_ALT_BOUNDS.minX &&
    x <= CIRCUIT_ALT_BOUNDS.maxX &&
    z >= CIRCUIT_ALT_BOUNDS.minZ &&
    z <= CIRCUIT_ALT_BOUNDS.maxZ
  ) {
    altProj = projectToSpline(
      x,
      z,
      CIRCUIT_ALT_SAMPLES,
      false,
      prevWasShortcut ? hintIdx : undefined,
    );
    // Away from exact junction ends, pick whichever spline is closer.
    // Near the Y-junction apron (<4.5m difference), apply mild hysteresis so steering cleanly locks onto chosen branch.
    const nearJunction =
      altProj.sample.idx <= 5 * junctionScale() || altProj.sample.idx >= CIRCUIT_ALT_SAMPLES.length - 1 - 5 * junctionScale();
    if (nearJunction) {
      if (prevWasShortcut) {
        useAlt = altProj.distSq <= mainProj.distSq * 1.15 && altProj.sample.idx > junctionScale() && altProj.sample.idx < CIRCUIT_ALT_SAMPLES.length - 1 - junctionScale();
      } else {
        useAlt = altProj.distSq < mainProj.distSq * 0.78;
      }
    } else {
      useAlt = altProj.distSq < mainProj.distSq * (prevWasShortcut ? 1.1 : 0.96);
    }
  }

  const chosen = useAlt && altProj ? altProj : mainProj;
  return {
    onShortcut: useAlt,
    sample: chosen.sample,
    signedLateral: chosen.signedLateral,
    absLateral: chosen.absLateral,
    halfWidth: chosen.halfWidth,
    groundY: chosen.groundY,
    lapProgressT: ((chosen.interpT - CIRCUIT_FINISH_T) % 1 + 1) % 1,
  };
}

export function isForkJunctionOpen(
  onShortcut: boolean,
  sampleIdx: number,
  sideSign: number,
): boolean {
  if (onShortcut) {
    const arr = sideSign < 0 ? CIRCUIT_ALT_FORK_OPEN_L : CIRCUIT_ALT_FORK_OPEN_R;
    if (arr.length === 0) return false;
    const clamped = Math.max(0, Math.min(arr.length - 1, sampleIdx));
    return arr[clamped];
  }
  const arr = sideSign < 0 ? CIRCUIT_MAIN_FORK_OPEN_L : CIRCUIT_MAIN_FORK_OPEN_R;
  if (arr.length === 0) return false;
  const wrapped = ((sampleIdx % arr.length) + arr.length) % arr.length;
  return arr[wrapped];
}

export function getOtherRoadEdgeSurface(
  currentOnShortcut: boolean,
  x: number,
  z: number,
): { clear: number; groundY: number } {
  const list = currentOnShortcut ? CIRCUIT_SAMPLES : CIRCUIT_ALT_SAMPLES;
  const closed = currentOnShortcut;
  const count = closed ? list.length : Math.max(0, list.length - 1);
  let bestClear = 1e9;
  let bestY = 0;
  for (let i = 0; i < count; i++) {
    const a = list[i];
    const b = list[(i + 1) % list.length];
    const vx = b.pos.x - a.pos.x;
    const vz = b.pos.z - a.pos.z;
    const lenSq = vx * vx + vz * vz;
    const u = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.pos.x) * vx + (z - a.pos.z) * vz) / lenSq)) : 0;
    const qx = a.pos.x + vx * u;
    const qz = a.pos.z + vz * u;
    const hw = a.halfWidth + (b.halfWidth - a.halfWidth) * u;
    const clear = Math.hypot(x - qx, z - qz) - hw;
    if (clear < bestClear) {
      bestClear = clear;
      bestY = a.pos.y + (b.pos.y - a.pos.y) * u;
    }
  }
  return { clear: bestClear, groundY: bestY };
}

export function projectToOtherBranch(
  x: number,
  z: number,
  currentOnShortcut: boolean,
): {
  sample: TrackSample;
  signedLateral: number;
  absLateral: number;
  halfWidth: number;
  groundY: number;
} {
  const list = currentOnShortcut ? CIRCUIT_SAMPLES : CIRCUIT_ALT_SAMPLES;
  const p = projectToSpline(x, z, list, currentOnShortcut);
  return {
    sample: p.sample,
    signedLateral: p.signedLateral,
    absLateral: p.absLateral,
    halfWidth: p.halfWidth,
    groundY: p.groundY,
  };
}

export interface CircuitSurfaceInfo {
  proj: TrackProjection;
  gripMult: number;
  dragMult: number;
  onCurb: boolean;
  onVerge: boolean;
  onMud: boolean;
}

export function sampleCircuitSurface(
  x: number,
  z: number,
  prevWasShortcut = false,
  hintIdx?: number,
): CircuitSurfaceInfo {
  const proj = projectToCircuit(x, z, prevWasShortcut, hintIdx);
  const absLat = proj.absLateral;
  const asphaltEdge = Math.max(3.0, proj.halfWidth - 2.35);
  const curbEdge = Math.max(3.5, proj.halfWidth - 1.55);
  const onVerge = absLat > curbEdge;
  const onCurb = !onVerge && absLat > asphaltEdge;

  let onMud = false;
  const latRatio = proj.signedLateral / Math.max(1, proj.halfWidth);
  for (const mz of CIRCUIT_MUD_ZONES) {
    if (
      mz.onAlt === proj.onShortcut &&
      proj.sample.idx >= mz.startIdx &&
      proj.sample.idx <= mz.endIdx &&
      latRatio >= mz.minLatRatio &&
      latRatio <= mz.maxLatRatio
    ) {
      onMud = true;
      break;
    }
  }

  let gripMult = onVerge ? 0.68 : onCurb ? 0.85 : 1.0;
  let dragMult = onVerge ? 1.32 : onCurb ? 1.07 : 1.0;
  if (onMud) {
    gripMult = Math.min(gripMult, 0.62);
    dragMult = Math.max(dragMult, 1.38);
  }

  return { proj, gripMult, dragMult, onCurb, onVerge, onMud };
}


export function getStartGridSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  const row = Math.floor(slotIdx / 2);
  const col = slotIdx % 2 === 0 ? -1 : 1;
  const s =
    CIRCUIT_SAMPLES[
      (CIRCUIT_FINISH_SAMPLE_IDX - 2 - row * 2 + CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length
    ];
  const lat = col * 3.6;
  return {
    pos: {
      x: s.pos.x + s.right.x * lat,
      y: s.pos.y + 0.08,
      z: s.pos.z + s.right.z * lat,
    },
    yaw: Math.atan2(s.dir.x, s.dir.z),
  };
}

export function getFinishParkingSlot(slotIdx: number): { pos: Vec3; yaw: number } {
  const row = Math.floor(Math.max(0, slotIdx) / 2);
  const col = slotIdx % 2 === 0 ? -1 : 1;
  const sampleOffset = 3 + row * 2;
  const s = CIRCUIT_SAMPLES[(CIRCUIT_FINISH_SAMPLE_IDX + sampleOffset) % CIRCUIT_SAMPLES.length];
  const lat = col * Math.min(7.8, Math.max(5.8, s.halfWidth - 3.6));
  const baseYaw = Math.atan2(s.dir.x, s.dir.z);
  return {
    pos: {
      x: s.pos.x + s.right.x * lat,
      y: s.pos.y + 0.08,
      z: s.pos.z + s.right.z * lat,
    },
    yaw: baseYaw - col * 0.22,
  };
}
