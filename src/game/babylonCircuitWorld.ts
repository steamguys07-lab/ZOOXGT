import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import {
  CIRCUIT_ALT_SAMPLES,
  CIRCUIT_ALT_SPLIT_MAIN_IDX,
  CIRCUIT_BOOST_PADS,
  CIRCUIT_FINISH_SAMPLE_IDX,
  CIRCUIT_MUD_ZONES,
  CIRCUIT_RAMPS,
  CIRCUIT_SAMPLES,
  CircuitMudZone,
  TrackSample,
  isForkJunctionOpen,
  projectToCircuit,
} from '../shared/circuitMap.ts';
import type {
  CarChaosMatchState,
  CarPowerupKind,
  CircuitTimeOfDay,
  CircuitWeather,
  GraphicsQuality,
} from '../shared/types.ts';

function buildRibbonRoadMesh(
  name: string,
  samples: TrackSample[],
  closed: boolean,
  lateralPadding: number,
  yOffset: number,
  uvRepeatPerMeter: number,
  scene: Scene,
): Mesh {
  const count = closed ? samples.length + 1 : samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i % samples.length];
    const hw = s.halfWidth + lateralPadding;
    const lx = s.pos.x - s.right.x * hw;
    const lz = s.pos.z - s.right.z * hw;
    const rx = s.pos.x + s.right.x * hw;
    const rz = s.pos.z + s.right.z * hw;
    const y = s.pos.y + yOffset;
    const vCoord =
      (i === samples.length ? samples[samples.length - 1].s + 3 : s.s) * uvRepeatPerMeter;

    positions.push(lx, y, lz, rx, y, rz);
    uvs.push(0, vCoord, 1, vCoord);
  }

  for (let i = 0; i < count - 1; i++) {
    const b0 = i * 2;
    const b1 = b0 + 1;
    const t0 = b0 + 2;
    const t1 = b0 + 3;
    indices.push(b0, t0, b1, b1, t0, t1);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function buildMudZoneRibbonMesh(
  name: string,
  samples: TrackSample[],
  zone: CircuitMudZone,
  scene: Scene,
): Mesh {
  const start = Math.max(0, zone.startIdx);
  const end = Math.min(samples.length - 1, zone.endIdx);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = start; i <= end; i++) {
    const s = samples[i];
    const lOff = s.halfWidth * zone.minLatRatio;
    const rOff = s.halfWidth * zone.maxLatRatio;
    const lx = s.pos.x + s.right.x * lOff;
    const lz = s.pos.z + s.right.z * lOff;
    const rx = s.pos.x + s.right.x * rOff;
    const rz = s.pos.z + s.right.z * rOff;
    const y = s.pos.y + 0.022;
    const v = s.s * 0.14;
    positions.push(lx, y, lz, rx, y, rz);
    uvs.push(0, v, 1, v);
  }

  const count = end - start + 1;
  for (let i = 0; i < count - 1; i++) {
    const b0 = i * 2;
    const b1 = b0 + 1;
    const t0 = b0 + 2;
    const t1 = b0 + 3;
    indices.push(b0, t0, b1, b1, t0, t1);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function buildDeckSkirtRibbon(
  name: string,
  samples: TrackSample[],
  closed: boolean,
  sideSign: -1 | 1,
  lateralOffset: number,
  skirtDepth: number,
  scene: Scene,
): Mesh {
  const count = closed ? samples.length + 1 : samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i % samples.length];
    const hw = s.halfWidth + lateralOffset;
    const wx = s.pos.x + s.right.x * sideSign * hw;
    const wz = s.pos.z + s.right.z * sideSign * hw;
    const yTop = s.pos.y - 0.04;
    const yBot = Math.min(-2.2, s.pos.y - skirtDepth);
    const v = (i === samples.length ? samples[samples.length - 1].s + 3 : s.s) * 0.2;
    positions.push(wx, yBot, wz, wx, yTop, wz);
    uvs.push(0, v, 1, v);
  }

  for (let i = 0; i < count - 1; i++) {
    const b0 = i * 2;
    const t0 = b0 + 1;
    const b1 = b0 + 2;
    const t1 = b0 + 3;
    if (sideSign > 0) {
      indices.push(b0, t0, b1, b1, t0, t1);
    } else {
      indices.push(b0, b1, t0, b1, t1, t0);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function buildGuardrailRibbon(
  name: string,
  samples: TrackSample[],
  closed: boolean,
  sideSign: -1 | 1,
  wallHeight: number,
  shouldSkipSeg: (idx: number) => boolean,
  scene: Scene,
): Mesh {
  const count = closed ? samples.length + 1 : samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i % samples.length];
    const hw = s.halfWidth + 0.42;
    const wx = s.pos.x + s.right.x * sideSign * hw;
    const wz = s.pos.z + s.right.z * sideSign * hw;
    const yBot = s.pos.y + 0.14;
    const yTop = s.pos.y + wallHeight;
    const v = (i === samples.length ? samples[samples.length - 1].s + 3 : s.s) * 0.28;

    positions.push(wx, yBot, wz, wx, yTop, wz);
    uvs.push(0, v, 1, v);
  }

  for (let i = 0; i < count - 1; i++) {
    if (shouldSkipSeg(i % samples.length)) continue;
    const b0 = i * 2;
    const t0 = b0 + 1;
    const b1 = b0 + 2;
    const t1 = b0 + 3;
    if (sideSign > 0) {
      indices.push(b0, t0, b1, b1, t0, t1);
    } else {
      indices.push(b0, b1, t0, b1, t1, t0);
    }
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function createBannerSignQuad(
  name: string,
  width: number,
  height: number,
  facing: -1 | 1,
  scene: Scene,
): Mesh {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const lx = facing < 0 ? hw : -hw;
  const rx = facing < 0 ? -hw : hw;
  const positions = [
    lx, -hh, 0,
    rx, -hh, 0,
    rx, hh, 0,
    lx, hh, 0,
  ];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const indices = [0, 1, 2, 0, 2, 3];
  const normals = [
    0, 0, facing,
    0, 0, facing,
    0, 0, facing,
    0, 0, facing,
  ];
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function createGroundForwardQuad(
  name: string,
  width: number,
  depth: number,
  scene: Scene,
): Mesh {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const positions = [
    hw, 0, -hd,
    -hw, 0, -hd,
    -hw, 0, hd,
    hw, 0, hd,
  ];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const indices = [0, 1, 2, 0, 2, 3];
  const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function createRampWedgeMesh(
  name: string,
  width: number,
  length: number,
  height: number,
  scene: Scene,
): Mesh {
  const hw = width * 0.5;
  const hl = length * 0.5;

  const positions = [
    hw, 0.0, -hl,
    -hw, 0.0, -hl,
    -hw, height, hl,
    hw, height, hl,

    -hw, 0, hl,
    hw, 0, hl,
    hw, height, hl,
    -hw, height, hl,

    hw, 0, -hl,
    hw, height, hl,
    hw, 0, hl,

    -hw, 0, -hl,
    -hw, 0, hl,
    -hw, height, hl,
  ];

  const uvs = [
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 0.15, 0, 0.15,
    0, 0, 0.1, 1, 0.1, 0,
    0, 0, 0.1, 0, 0.1, 1,
  ];

  const indices = [
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10,
    11, 12, 13,
  ];

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

function makeTerrainTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_grass_tex', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#2E7D32';
  ctx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? 'rgba(74, 222, 128, 0.14)' : 'rgba(20, 83, 45, 0.15)';
    ctx.fillRect(0, y, 512, 64);
  }
  for (let i = 0; i < 1800; i++) {
    const x = (i * 89) % 512;
    const y = (i * 157) % 512;
    ctx.fillStyle =
      i % 4 === 0
        ? 'rgba(134, 239, 172, 0.18)'
        : i % 4 === 1
          ? 'rgba(22, 101, 52, 0.22)'
          : i % 4 === 2
            ? 'rgba(250, 204, 21, 0.08)'
            : 'rgba(120, 53, 15, 0.09)';
    ctx.fillRect(x, y, 3, 4);
  }
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.uScale = 56;
  tex.vScale = 56;
  tex.update();
  return tex;
}

function makeGravelVergeTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_gravel_tex', { width: 256, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = (i * 53) % 256;
    const y = (i * 113) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(226, 232, 240, 0.26)' : 'rgba(51, 65, 85, 0.25)';
    ctx.fillRect(x, y, 3, 3);
  }
  ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
  ctx.fillRect(0, 0, 18, 256);
  ctx.fillRect(238, 0, 18, 256);
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

function makeAsphaltTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_road_tex', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  // base catrame
  ctx.fillStyle = '#2A313D';
  ctx.fillRect(0, 0, 512, 512);

  // grana dell'asfalto (aggregato chiaro/scuro)
  for (let i = 0; i < 4200; i++) {
    const v = (i * 2654435761) >>> 0;
    const x = v % 512;
    const y = (v >>> 9) % 512;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.07)' : i % 3 === 1 ? 'rgba(8,12,22,0.16)' : 'rgba(148,163,184,0.06)';
    ctx.fillRect(x, y, 1 + (i % 2), 1 + (i % 3 === 0 ? 1 : 0));
  }

  // zone di usura: corsie scure dove passano le gomme + traiettoria ideale più lucida
  for (const [cx, w] of [[150, 64], [362, 64]] as const) {
    const g = ctx.createLinearGradient(cx - w, 0, cx + w, 0);
    g.addColorStop(0, 'rgba(8,12,24,0)');
    g.addColorStop(0.5, 'rgba(8,12,24,0.34)');
    g.addColorStop(1, 'rgba(8,12,24,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - w, 0, w * 2, 512);
  }
  const gl = ctx.createLinearGradient(196, 0, 316, 0);
  gl.addColorStop(0, 'rgba(120,130,150,0)');
  gl.addColorStop(0.5, 'rgba(120,130,150,0.10)');
  gl.addColorStop(1, 'rgba(120,130,150,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(196, 0, 120, 512);

  // toppe di riparazione (variazioni di superficie)
  const patches: [number, number, number, number, string][] = [
    [88, 70, 70, 46, 'rgba(15,20,30,0.40)'],
    [330, 210, 84, 38, 'rgba(60,66,80,0.34)'],
    [120, 372, 58, 64, 'rgba(12,16,26,0.38)'],
    [380, 452, 74, 40, 'rgba(70,76,92,0.30)'],
  ];
  for (const [px, py, pw, ph, col] of patches) {
    ctx.fillStyle = col;
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, pw, ph);
  }

  // crepe sottili
  ctx.strokeStyle = 'rgba(8,10,16,0.55)';
  ctx.lineWidth = 1;
  for (let c = 0; c < 9; c++) {
    let cx = 70 + ((c * 97) % 380);
    let cy = (c * 61) % 480;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 6; k++) {
      cx += ((k * 13 + c * 7) % 17) - 8;
      cy += 9 + ((k * 5 + c) % 8);
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // macchie d'olio / gomma sulla linea di frenata
  for (let o = 0; o < 6; o++) {
    ctx.fillStyle = 'rgba(2,4,10,0.20)';
    ctx.beginPath();
    ctx.ellipse(170 + ((o * 71) % 180), 40 + o * 80, 12 + (o % 3) * 5, 22 + (o % 2) * 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // cordoli rosso/bianchi + banda esterna
  for (let y = 0; y < 512; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#DC2626' : '#F8FAFC';
    ctx.fillRect(0, y, 24, 64);
    ctx.fillRect(488, y, 24, 64);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(24, 0, 3, 512);
  ctx.fillRect(485, 0, 3, 512);

  // linee di bordo continue (doppie) e centrale tratteggiata
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(30, 0, 7, 512);
  ctx.fillRect(41, 0, 2, 512);
  ctx.fillRect(469, 0, 2, 512);
  ctx.fillRect(475, 0, 7, 512);
  ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
  for (let y = 14; y < 512; y += 128) {
    ctx.fillRect(251, y, 9, 72);
  }

  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

function makeMudTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_mud_tex', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#5B3A24';
  ctx.fillRect(0, 0, 512, 512);

  // Muddy tire ruts & puddles
  ctx.fillStyle = 'rgba(42, 24, 13, 0.65)';
  ctx.fillRect(72, 0, 58, 512);
  ctx.fillRect(195, 0, 48, 512);
  ctx.fillRect(298, 0, 54, 512);
  ctx.fillRect(398, 0, 42, 512);

  for (let i = 0; i < 650; i++) {
    const x = (i * 83) % 512;
    const y = (i * 149) % 512;
    const r = 6 + (i % 16);
    ctx.fillStyle =
      i % 3 === 0
        ? 'rgba(120, 79, 48, 0.45)'
        : i % 3 === 1
          ? 'rgba(35, 20, 11, 0.48)'
          : 'rgba(146, 104, 72, 0.3)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.65, (i % 5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft mud edge fade
  ctx.fillStyle = 'rgba(69, 42, 24, 0.55)';
  ctx.fillRect(0, 0, 14, 512);
  ctx.fillRect(498, 0, 14, 512);

  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

function makeGuardrailTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_rail_tex', { width: 128, height: 256 }, scene, true);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(0, 0, 128, 256);

  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(22, 0, 16, 256);
  ctx.fillRect(62, 0, 16, 256);

  for (let y = 0; y < 256; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#EF4444' : '#F8FAFC';
    ctx.fillRect(92, y, 36, 64);
  }

  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

function makeCheckeredFinishTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_finish_tex', { width: 512, height: 192 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const cell = 32;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 16; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#FFFFFF' : '#0F172A';
      ctx.fillRect(c * cell, r * cell, cell, cell);
    }
  }
  tex.update();
  return tex;
}

function makeBannerSignTexture(scene: Scene, title: string, accentHex: string): DynamicTexture {
  const tex = new DynamicTexture(
    `banner_${title}_${Math.random()}`,
    { width: 512, height: 128 },
    scene,
    false,
  );
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillRect(0, 112, 512, 16);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 42px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 66);
  tex.update();
  return tex;
}

function makeBoostPadTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_boost_tex', { width: 256, height: 256 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#0284C7';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#0369A1';
  ctx.fillRect(28, 0, 200, 256);

  ctx.fillStyle = '#67E8F9';
  ctx.fillRect(0, 0, 18, 256);
  ctx.fillRect(238, 0, 18, 256);

  const drawChevron = (tipY: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(48, tipY + 56);
    ctx.lineTo(128, tipY);
    ctx.lineTo(208, tipY + 56);
    ctx.stroke();
  };
  drawChevron(24, '#FACC15');
  drawChevron(104, '#67E8F9');
  drawChevron(184, '#FACC15');
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

function makeRampTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('circuit_ramp_tex', { width: 256, height: 256 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#F59E0B';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#0F172A';
  for (let y = 0; y < 256; y += 32) {
    if ((y / 32) % 2 === 0) {
      ctx.fillRect(0, y, 26, 32);
      ctx.fillRect(230, y, 26, 32);
    }
  }
  ctx.strokeStyle = '#FEF08A';
  ctx.lineWidth = 20;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const ty of [38, 128]) {
    ctx.beginPath();
    ctx.moveTo(64, ty + 78);
    ctx.lineTo(128, ty);
    ctx.lineTo(192, ty + 78);
    ctx.stroke();
  }
  tex.update();
  return tex;
}

function isClearOfTrack(x: number, z: number, extraMargin = 11): boolean {
  for (let i = 0; i < CIRCUIT_SAMPLES.length; i++) {
    const sp = CIRCUIT_SAMPLES[i];
    const minDist = sp.halfWidth + extraMargin;
    const dx = x - sp.pos.x;
    const dz = z - sp.pos.z;
    if (dx * dx + dz * dz < minDist * minDist) return false;
  }
  for (let i = 0; i < CIRCUIT_ALT_SAMPLES.length; i++) {
    const sp = CIRCUIT_ALT_SAMPLES[i];
    const minDist = sp.halfWidth + extraMargin;
    const dx = x - sp.pos.x;
    const dz = z - sp.pos.z;
    if (dx * dx + dz * dz < minDist * minDist) return false;
  }
  return true;
}

function makeRainStreakTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('wx_rain_streak_tex', { width: 64, height: 256 }, scene, false);
  tex.hasAlpha = true;
  tex.wrapU = 0;
  tex.wrapV = 0;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 64, 256);

  // Soft outer mist glow tapered vertically
  const outerGrad = ctx.createLinearGradient(0, 0, 0, 256);
  outerGrad.addColorStop(0.0, 'rgba(200, 230, 255, 0)');
  outerGrad.addColorStop(0.18, 'rgba(210, 236, 255, 0.25)');
  outerGrad.addColorStop(0.68, 'rgba(232, 245, 255, 0.62)');
  outerGrad.addColorStop(0.92, 'rgba(255, 255, 255, 0.85)');
  outerGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(32, 4);
  ctx.quadraticCurveTo(42, 130, 38, 244);
  ctx.lineTo(26, 244);
  ctx.quadraticCurveTo(22, 130, 32, 4);
  ctx.closePath();
  ctx.fillStyle = outerGrad;
  ctx.fill();

  // Sharp bright specular core streak
  const coreGrad = ctx.createLinearGradient(0, 0, 0, 256);
  coreGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
  coreGrad.addColorStop(0.25, 'rgba(225, 245, 255, 0.45)');
  coreGrad.addColorStop(0.84, 'rgba(255, 255, 255, 0.96)');
  coreGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = coreGrad;
  ctx.fillRect(29, 18, 6, 230);
  ctx.restore();

  tex.update();
  return tex;
}

function makeSplashRippleTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('wx_splash_ring_tex', { width: 128, height: 128 }, scene, false);
  tex.hasAlpha = true;
  tex.wrapU = 0;
  tex.wrapV = 0;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 128, 128);

  // Outer soft water ring
  const rad = ctx.createRadialGradient(64, 64, 24, 64, 64, 60);
  rad.addColorStop(0.0, 'rgba(224, 242, 254, 0)');
  rad.addColorStop(0.62, 'rgba(224, 242, 254, 0.18)');
  rad.addColorStop(0.80, 'rgba(240, 249, 255, 0.88)');
  rad.addColorStop(0.92, 'rgba(200, 232, 255, 0.32)');
  rad.addColorStop(1.0, 'rgba(200, 232, 255, 0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 128, 128);

  // Inner secondary ripple
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 26, 0, Math.PI * 2);
  ctx.stroke();

  tex.update();
  return tex;
}

function buildCrossedRainCard(name: string, width: number, height: number, scene: Scene): Mesh {
  const p1 = MeshBuilder.CreatePlane(
    `${name}_a`,
    { width, height, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  const p2 = MeshBuilder.CreatePlane(
    `${name}_b`,
    { width, height, sideOrientation: Mesh.DOUBLESIDE },
    scene,
  );
  p2.rotation.y = Math.PI * 0.5;
  p1.computeWorldMatrix(true);
  p2.computeWorldMatrix(true);
  const merged = Mesh.MergeMeshes([p1, p2], true, true, undefined, false, false);
  if (merged) {
    merged.name = name;
    return merged;
  }
  return p1;
}

interface PickupVisual {
  root: TransformNode;
  spinner: TransformNode;
  ring: Mesh;
  models: Record<CarPowerupKind, TransformNode>;
}

interface ProjectileVisual {
  root: TransformNode;
  flame: Mesh;
  ring: Mesh;
}

interface BombVisual {
  root: TransformNode;
  beacon: Mesh;
  ring: Mesh;
}

interface LightningVisual {
  disc: Mesh;
  ring: Mesh;
  boltGroup: TransformNode;
}

interface ShockwaveVisual {
  torus: Mesh;
  disc: Mesh;
}

interface FinishConfettiOrb {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
}

interface FinishSmokePlume {
  mesh: Mesh;
  vy: number;
  driftX: number;
  driftZ: number;
  life: number;
  maxLife: number;
}

const POWERUP_KINDS: CarPowerupKind[] = [
  'homing_missile',
  'bomb',
  'lightning',
  'turbo',
  'shockwave',
  'wrench',
  'shield',
];

export class BabylonCircuitWorldBuilder {
  private meshes: Mesh[] = [];
  private nodes: TransformNode[] = [];
  private mats: (StandardMaterial | PBRMaterial)[] = [];
  private textures: DynamicTexture[] = [];

  private boostPadMeshes: Mesh[] = [];
  private boostTexRef: DynamicTexture | null = null;
  private gantryLightMeshes: Mesh[] = [];
  private gantryRedMat: StandardMaterial | null = null;
  private gantryGreenMat: StandardMaterial | null = null;
  private turbineRotors: TransformNode[] = [];

  private itemBoxPool: Map<string, PickupVisual> = new Map();
  private projectilePool: Map<string, ProjectileVisual> = new Map();
  private freeHomingProjectiles: ProjectileVisual[] = [];
  private bombPool: Map<string, BombVisual> = new Map();
  private freeBombs: BombVisual[] = [];
  private lightningPool: Map<string, LightningVisual> = new Map();
  private freeLightnings: LightningVisual[] = [];
  private shockwavePool: Map<string, ShockwaveVisual> = new Map();
  private freeShockwaves: ShockwaveVisual[] = [];
  private lowQualityMode = false;

  private sceneRef: Scene | null = null;
  private pickupRingMats: Partial<Record<CarPowerupKind, StandardMaterial>> = {};
  private pickupBodyMats: Record<string, StandardMaterial> = {};
  private homingMat: StandardMaterial | null = null;
  private rocketFinMat: StandardMaterial | null = null;
  private rocketFlameMat: StandardMaterial | null = null;
  private bombBodyMat: StandardMaterial | null = null;
  private bombFuseMat: StandardMaterial | null = null;
  private bombBeaconMat: StandardMaterial | null = null;
  private warnMat: StandardMaterial | null = null;
  private warnRingMat: StandardMaterial | null = null;
  private boltMat: StandardMaterial | null = null;
  private shockMat: StandardMaterial | null = null;
  private shockDiscMat: StandardMaterial | null = null;
  private finishFlashMat: StandardMaterial | null = null;
  private finishFlashBeams: Mesh[] = [];
  private finishFlashTimer = 0;
  private finishConfetti: FinishConfettiOrb[] = [];
  private finishSmokes: FinishSmokePlume[] = [];
  private confettiMats: StandardMaterial[] = [];
  private smokePlumeMats: StandardMaterial[] = [];
  private lastDynamicElapsed = 0;

  // Dynamic weather & time-of-day atmosphere + GPU ThinInstance FX
  private activeWeather: CircuitWeather = 'sunny';
  private activeTimeOfDay: CircuitTimeOfDay = 'day';
  private baseClearColor = new Color4(0.45, 0.76, 0.98, 1);
  private baseKeyIntensity = 2.45;
  private baseHemiIntensity = 1.38;
  private stormFlashStrength = 0;
  private nextStormFlashAt = 6.5;
  private rainMaster: Mesh | null = null;
  private rainMat: StandardMaterial | null = null;
  private rainMatrices: Float32Array | null = null;
  private rainParticleCount = 0;
  private rainSeeds: Float32Array | null = null;
  private rainFarMaster: Mesh | null = null;
  private rainFarMat: StandardMaterial | null = null;
  private rainFarMatrices: Float32Array | null = null;
  private rainFarCount = 0;
  private rainFarSeeds: Float32Array | null = null;
  private splashMaster: Mesh | null = null;
  private splashMat: StandardMaterial | null = null;
  private splashMatrices: Float32Array | null = null;
  private splashCount = 0;
  private splashData: Float32Array | null = null; // [sx, sy, sz, lastCycle, offX, offZ, spd]
  private lastSplashHint = 0;
  private windMaster: Mesh | null = null;
  private windMat: StandardMaterial | null = null;
  private windMatrices: Float32Array | null = null;
  private windParticleCount = 0;
  private windSeeds: Float32Array | null = null;

  public buildCircuitWorld(
    scene: Scene,
    quality: GraphicsQuality,
    isSoftwareGl: boolean,
    _shadowGen?: ShadowGenerator | null,
    envOptions?: { weather?: CircuitWeather; timeOfDay?: CircuitTimeOfDay },
  ): void {
    this.dispose(scene);
    this.sceneRef = scene;
    const weather: CircuitWeather = envOptions?.weather ?? 'sunny';
    const timeOfDay: CircuitTimeOfDay = envOptions?.timeOfDay ?? 'day';
    this.activeWeather = weather;
    this.activeTimeOfDay = timeOfDay;
    this.stormFlashStrength = 0;
    this.nextStormFlashAt = 4.5 + Math.random() * 4.0;

    const prevBlockDirty = scene.blockMaterialDirtyMechanism;
    scene.blockMaterialDirtyMechanism = true;
    try {
    const isLow = quality === 'low' || isSoftwareGl;
    this.lowQualityMode = isLow;
    const propLodDist = quality === 'low' ? 175 : quality === 'medium' ? 280 : 390;
    const structLodDist = quality === 'low' ? 260 : quality === 'medium' ? 420 : 580;
    const staticFreezeMats: (StandardMaterial | PBRMaterial)[] = [];

    const makeSurfaceMat = (
      name: string,
      opts: {
        hex?: string;
        tex?: DynamicTexture;
        metallic?: number;
        roughness?: number;
        alpha?: number;
        backFaceCulling?: boolean;
      },
    ): StandardMaterial | PBRMaterial => {
      if (isLow) {
        const mat = new StandardMaterial(name, scene);
        if (opts.tex) mat.diffuseTexture = opts.tex;
        if (opts.hex) mat.diffuseColor = Color3.FromHexString(opts.hex);
        mat.specularColor = new Color3(0.08, 0.08, 0.08);
        if (opts.alpha !== undefined) mat.alpha = opts.alpha;
        if (opts.backFaceCulling === false) mat.backFaceCulling = false;
        this.mats.push(mat);
        staticFreezeMats.push(mat);
        return mat;
      }
      const mat = new PBRMaterial(name, scene);
      if (opts.tex) mat.albedoTexture = opts.tex;
      if (opts.hex) mat.albedoColor = Color3.FromHexString(opts.hex);
      mat.metallic = opts.metallic ?? 0.05;
      mat.roughness = opts.roughness ?? 0.82;
      if (opts.alpha !== undefined) mat.alpha = opts.alpha;
      if (opts.backFaceCulling === false) mat.backFaceCulling = false;
      this.mats.push(mat);
      staticFreezeMats.push(mat);
      return mat;
    };

    // Sky, Fog & Scene Lighting tuned for Time-of-Day + Weather
    let skyR = 0.45, skyG = 0.76, skyB = 0.98;
    let fogHex = '#BFDBFE';
    let fogStart = 460;
    let fogEnd = 1120;
    let useExpFog = false;
    let fogDensity = 0.004;
    let hemiInt = 1.38;
    let hemiDiffHex = '#F0F9FF';
    let hemiGroundHex = '#4D7C0F';
    let keyInt = 2.45;
    let keyDiffHex = '#FEF3C7';
    let rimInt = 0.72;

    if (timeOfDay === 'sunset') {
      skyR = 0.89; skyG = 0.51; skyB = 0.34;
      fogHex = '#FDBA74';
      fogStart = 360; fogEnd = 980;
      hemiInt = 1.15; hemiDiffHex = '#FED7AA'; hemiGroundHex = '#3F4B24';
      keyInt = 2.25; keyDiffHex = '#FB923C';
      rimInt = 0.92;
    } else if (timeOfDay === 'night') {
      skyR = 0.05; skyG = 0.09; skyB = 0.21;
      fogHex = '#0F172A';
      fogStart = 240; fogEnd = 820;
      hemiInt = 0.62; hemiDiffHex = '#93C5FD'; hemiGroundHex = '#0F172A';
      keyInt = 1.05; keyDiffHex = '#BAE6FD';
      rimInt = 0.85;
    }

    if (weather === 'rain') {
      skyR *= 0.66; skyG *= 0.72; skyB *= 0.80;
      fogHex = timeOfDay === 'night' ? '#0F172A' : '#94A3B8';
      fogStart = 240; fogEnd = 780;
      hemiInt *= 0.86;
      keyInt *= 0.72;
    } else if (weather === 'storm') {
      skyR = timeOfDay === 'night' ? 0.03 : 0.14;
      skyG = timeOfDay === 'night' ? 0.05 : 0.18;
      skyB = timeOfDay === 'night' ? 0.12 : 0.27;
      fogHex = '#1E293B';
      useExpFog = true;
      fogDensity = 0.0028;
      hemiInt = Math.max(0.54, hemiInt * 0.68);
      keyInt = Math.max(0.85, keyInt * 0.52);
    } else if (weather === 'windy') {
      fogHex = timeOfDay === 'sunset' ? '#FDE68A' : timeOfDay === 'night' ? '#1E293B' : '#CBD5E1';
      fogStart = 340; fogEnd = 920;
    } else if (weather === 'foggy') {
      skyR = timeOfDay === 'night' ? 0.12 : 0.68;
      skyG = timeOfDay === 'night' ? 0.16 : 0.74;
      skyB = timeOfDay === 'night' ? 0.24 : 0.80;
      fogHex = timeOfDay === 'night' ? '#1E293B' : timeOfDay === 'sunset' ? '#FDE68A' : '#CBD5E1';
      useExpFog = true;
      fogDensity = 0.0052;
      keyInt *= 0.76;
    }

    this.baseClearColor.set(skyR, skyG, skyB, 1);
    this.baseKeyIntensity = keyInt;
    this.baseHemiIntensity = hemiInt;
    scene.clearColor = this.baseClearColor.clone();

    if (isSoftwareGl) {
      scene.fogMode = Scene.FOGMODE_NONE;
    } else if (useExpFog) {
      scene.fogMode = Scene.FOGMODE_EXP2;
      scene.fogColor = Color3.FromHexString(fogHex);
      scene.fogDensity = fogDensity;
    } else {
      scene.fogMode = Scene.FOGMODE_LINEAR;
      scene.fogColor = Color3.FromHexString(fogHex);
      scene.fogStart = fogStart;
      scene.fogEnd = fogEnd;
    }

    const hemiLight = scene.getLightByName('sky_hemi') as HemisphericLight | null;
    if (hemiLight) {
      hemiLight.intensity = hemiInt;
      hemiLight.diffuse = Color3.FromHexString(hemiDiffHex);
      hemiLight.groundColor = Color3.FromHexString(hemiGroundHex);
    }
    const keyLight = scene.getLightByName('sun_key') as DirectionalLight | null;
    if (keyLight) {
      keyLight.intensity = keyInt;
      keyLight.diffuse = Color3.FromHexString(keyDiffHex);
    }
    const rimLight = scene.getLightByName('sky_rim') as DirectionalLight | null;
    if (rimLight) {
      rimLight.intensity = rimInt;
    }

    const isWet = weather === 'rain' || weather === 'storm';
    const isDimLights = timeOfDay === 'night' || timeOfDay === 'sunset' || weather === 'storm' || weather === 'foggy';

    // 1. Lush Procedural Meadow Terrain covering the expanded 6,000m Grand Prix complex
    const grassTex = makeTerrainTexture(scene);
    grassTex.uScale = 86;
    grassTex.vScale = 86;
    const gravelTex = makeGravelVergeTexture(scene);
    const roadTex = makeAsphaltTexture(scene);
    const mudTex = makeMudTexture(scene);
    const railTex = makeGuardrailTexture(scene);
    const finishTex = makeCheckeredFinishTexture(scene);
    const boostTex = makeBoostPadTexture(scene);
    this.boostTexRef = boostTex;
    const rampTex = makeRampTexture(scene);
    this.textures.push(grassTex, gravelTex, roadTex, mudTex, railTex, finishTex, boostTex, rampTex);

    const groundMat = makeSurfaceMat('circuit_grass_m', {
      tex: grassTex,
      metallic: isWet ? 0.10 : 0.02,
      roughness: isWet ? 0.44 : 0.94,
    });

    const ground = MeshBuilder.CreateGround('circuit_ground', { width: 2850, height: 2850 }, scene);
    ground.position.set(220, -1.8, 45);
    ground.material = groundMat;
    ground.receiveShadows = quality !== 'low';
    ground.isPickable = false;
    ground.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
    ground.freezeWorldMatrix();
    this.meshes.push(ground);

    // 2. Track Surface, Alternate Canyon/Mud Route, Mud Ribbons, Gravel Verge & Viaduct Structure
    const vergeMat = makeSurfaceMat('circuit_verge_m', {
      tex: gravelTex,
      metallic: isWet ? 0.14 : 0.02,
      roughness: isWet ? 0.36 : 0.9,
    });
    const roadMat = makeSurfaceMat('circuit_road_m', {
      tex: roadTex,
      metallic: weather === 'storm' ? 0.36 : isWet ? 0.28 : 0.05,
      roughness: weather === 'storm' ? 0.14 : isWet ? 0.19 : 0.72,
    });
    const mudMat = makeSurfaceMat('circuit_mud_m', {
      tex: mudTex,
      metallic: 0.14,
      roughness: 0.34,
    });
    mudMat.zOffset = -2;
    const concreteMat = makeSurfaceMat('circuit_conc_m', {
      hex: '#94A3B8',
      metallic: 0.06,
      roughness: 0.85,
    });
    const railMat = makeSurfaceMat('circuit_rail_m', {
      tex: railTex,
      metallic: 0.35,
      roughness: 0.48,
      backFaceCulling: false,
    });
    const postMat = makeSurfaceMat('circuit_post_m', {
      hex: '#334155',
      metallic: 0.65,
      roughness: 0.42,
    });

    const mergeChunk = (
      chunkName: string,
      items: Mesh[],
      lodDist?: number,
    ): Mesh | null => {
      if (items.length === 0) return null;
      for (const m of items) {
        if (m.parent && 'computeWorldMatrix' in m.parent) {
          m.parent.computeWorldMatrix(true);
        }
        m.computeWorldMatrix(true);
      }
      const merged = items.length === 1 ? items[0] : Mesh.MergeMeshes(items, true, true);
      if (!merged) return null;
      merged.name = chunkName;
      merged.isPickable = false;
      merged.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY;
      if (lodDist && lodDist > 0) merged.addLODLevel(lodDist, null);
      merged.freezeWorldMatrix();
      this.meshes.push(merged);
      return merged;
    };

    // Main loop road & deck
    const vergeMesh = buildRibbonRoadMesh('circuit_verge', CIRCUIT_SAMPLES, true, 3.2, -0.05, 0.08, scene);
    vergeMesh.material = vergeMat;
    vergeMesh.receiveShadows = quality !== 'low';
    vergeMesh.freezeWorldMatrix();
    this.meshes.push(vergeMesh);

    const skirtL = buildDeckSkirtRibbon('circuit_skirt_l', CIRCUIT_SAMPLES, true, -1, 0.82, 2.2, scene);
    const skirtR = buildDeckSkirtRibbon('circuit_skirt_r', CIRCUIT_SAMPLES, true, 1, 0.82, 2.2, scene);
    skirtL.material = concreteMat;
    skirtR.material = concreteMat;
    skirtL.freezeWorldMatrix();
    skirtR.freezeWorldMatrix();
    this.meshes.push(skirtL, skirtR);

    const mainRoad = buildRibbonRoadMesh('circuit_main_road', CIRCUIT_SAMPLES, true, 0.35, 0, 0.07, scene);
    mainRoad.material = roadMat;
    mainRoad.receiveShadows = quality !== 'low';
    mainRoad.freezeWorldMatrix();
    this.meshes.push(mainRoad);

    const railL = buildGuardrailRibbon(
      'circuit_rail_l',
      CIRCUIT_SAMPLES,
      true,
      -1,
      1.05,
      (idx) => isForkJunctionOpen(false, idx, -1),
      scene,
    );
    const railR = buildGuardrailRibbon(
      'circuit_rail_r',
      CIRCUIT_SAMPLES,
      true,
      1,
      1.05,
      (idx) => isForkJunctionOpen(false, idx, 1),
      scene,
    );
    railL.material = railMat;
    railR.material = railMat;
    railL.freezeWorldMatrix();
    railR.freezeWorldMatrix();
    this.meshes.push(railL, railR);

    // Alternate Canyon & Mud road + open-ended guardrails
    const altVerge = buildRibbonRoadMesh('circuit_alt_verge', CIRCUIT_ALT_SAMPLES, false, 3.0, -0.055, 0.08, scene);
    altVerge.material = vergeMat;
    altVerge.receiveShadows = quality !== 'low';
    altVerge.freezeWorldMatrix();
    this.meshes.push(altVerge);

    const altSkirtL = buildDeckSkirtRibbon('circuit_alt_skirt_l', CIRCUIT_ALT_SAMPLES, false, -1, 0.78, 2.2, scene);
    const altSkirtR = buildDeckSkirtRibbon('circuit_alt_skirt_r', CIRCUIT_ALT_SAMPLES, false, 1, 0.78, 2.2, scene);
    altSkirtL.material = concreteMat;
    altSkirtR.material = concreteMat;
    altSkirtL.freezeWorldMatrix();
    altSkirtR.freezeWorldMatrix();
    this.meshes.push(altSkirtL, altSkirtR);

    const altRoad = buildRibbonRoadMesh('circuit_alt_road', CIRCUIT_ALT_SAMPLES, false, 0.35, 0.004, 0.07, scene);
    altRoad.material = roadMat;
    altRoad.receiveShadows = quality !== 'low';
    altRoad.freezeWorldMatrix();
    this.meshes.push(altRoad);

    const altRailL = buildGuardrailRibbon(
      'circuit_alt_rail_l',
      CIRCUIT_ALT_SAMPLES,
      false,
      -1,
      1.05,
      (idx) => isForkJunctionOpen(true, idx, -1),
      scene,
    );
    const altRailR = buildGuardrailRibbon(
      'circuit_alt_rail_r',
      CIRCUIT_ALT_SAMPLES,
      false,
      1,
      1.05,
      (idx) => isForkJunctionOpen(true, idx, 1),
      scene,
    );
    altRailL.material = railMat;
    altRailR.material = railMat;
    altRailL.freezeWorldMatrix();
    altRailR.freezeWorldMatrix();
    this.meshes.push(altRailL, altRailR);

    // Render Muddy Road Zones ("strada fangosa") on main & alternate branches
    const mudStakes: Mesh[] = [];
    const mudWoodMat = makeSurfaceMat('circuit_mud_wood_m', { hex: '#78350F', metallic: 0.05, roughness: 0.88 });
    CIRCUIT_MUD_ZONES.forEach((zone) => {
      const spline = zone.onAlt ? CIRCUIT_ALT_SAMPLES : CIRCUIT_SAMPLES;
      const mudMesh = buildMudZoneRibbonMesh(`mud_zone_${zone.id}`, spline, zone, scene);
      mudMesh.material = mudMat;
      mudMesh.receiveShadows = quality !== 'low';
      mudMesh.freezeWorldMatrix();
      this.meshes.push(mudMesh);

      if (quality !== 'low') {
        for (let i = zone.startIdx; i <= zone.endIdx; i += 6) {
          const s = spline[i];
          for (const latR of [zone.minLatRatio, zone.maxLatRatio]) {
            const side: -1 | 1 = latR >= 0 ? 1 : -1;
            if (isForkJunctionOpen(zone.onAlt, i, side)) continue;
            const stake = MeshBuilder.CreateCylinder(
              `mud_stake_${zone.id}_${i}_${latR}`,
              { height: 0.9, diameter: 0.24, tessellation: 6 },
              scene,
            );
            const off = side * (s.halfWidth + 0.72);
            stake.position.set(s.pos.x + s.right.x * off, s.pos.y + 0.42, s.pos.z + s.right.z * off);
            stake.material = mudWoodMat;
            mudStakes.push(stake);
          }
        }
      }
    });
    mergeChunk('mud_stakes_merged', mudStakes, propLodDist);

    // Viaduct Support Piers & Guardrail Posts (main + alt)
    const SECTOR_COUNT = 6;
    const pierSectors: Mesh[][] = Array.from({ length: SECTOR_COUNT }, () => []);
    const postSectors: Mesh[][] = Array.from({ length: SECTOR_COUNT }, () => []);
    for (let i = 0; i < CIRCUIT_SAMPLES.length; i += 6) {
      const s = CIRCUIT_SAMPLES[i];
      const sec = Math.min(SECTOR_COUNT - 1, Math.floor((i / CIRCUIT_SAMPLES.length) * SECTOR_COUNT));
      if (s.pos.y > 0.75 && i % 12 === 0) {
        const pierHeight = s.pos.y + 2.2;
        for (const sx of [-1, 1]) {
          const pier = MeshBuilder.CreateCylinder(
            `viaduct_pier_${i}_${sx}`,
            { height: pierHeight, diameter: 1.45, tessellation: isLow ? 7 : 10 },
            scene,
          );
          pier.position.set(
            s.pos.x + s.right.x * sx * (s.halfWidth * 0.62),
            s.pos.y - pierHeight * 0.5 - 0.1,
            s.pos.z + s.right.z * sx * (s.halfWidth * 0.62),
          );
          pier.material = concreteMat;
          pierSectors[sec].push(pier);
        }
        const cap = MeshBuilder.CreateBox(
          `viaduct_cap_${i}`,
          { width: s.halfWidth * 1.8, height: 0.55, depth: 1.6 },
          scene,
        );
        cap.position.set(s.pos.x, s.pos.y - 0.35, s.pos.z);
        cap.rotation.y = Math.atan2(s.dir.x, s.dir.z);
        cap.material = concreteMat;
        pierSectors[sec].push(cap);
      }

      if (quality !== 'low') {
        for (const sx of [-1, 1] as const) {
          if (isForkJunctionOpen(false, i, sx)) continue;
          const post = MeshBuilder.CreateBox(
            `rail_post_${i}_${sx}`,
            { width: 0.22, height: 1.25, depth: 0.22 },
            scene,
          );
          const offset = s.halfWidth + 0.52;
          post.position.set(
            s.pos.x + s.right.x * sx * offset,
            s.pos.y + 0.52,
            s.pos.z + s.right.z * sx * offset,
          );
          post.rotation.y = Math.atan2(s.dir.x, s.dir.z);
          post.material = postMat;
          postSectors[sec].push(post);
        }
      }
    }
    if (quality !== 'low') {
      for (let i = 6; i < CIRCUIT_ALT_SAMPLES.length - 6; i += 6) {
        const s = CIRCUIT_ALT_SAMPLES[i];
        for (const sx of [-1, 1] as const) {
          const post = MeshBuilder.CreateBox(
            `alt_rail_post_${i}_${sx}`,
            { width: 0.22, height: 1.25, depth: 0.22 },
            scene,
          );
          const offset = s.halfWidth + 0.52;
          post.position.set(
            s.pos.x + s.right.x * sx * offset,
            s.pos.y + 0.52,
            s.pos.z + s.right.z * sx * offset,
          );
          post.rotation.y = Math.atan2(s.dir.x, s.dir.z);
          post.material = postMat;
          postSectors[2].push(post);
        }
      }
    }
    for (let sec = 0; sec < SECTOR_COUNT; sec++) {
      mergeChunk(`viaduct_sec_${sec}`, pierSectors[sec], structLodDist);
      mergeChunk(`rail_posts_sec_${sec}`, postSectors[sec], propLodDist);
    }

    // 3. Checkered Start/Finish Line + Starting Grid + Gantry Sign
    const finishSample = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX];
    const finishYaw = Math.atan2(finishSample.dir.x, finishSample.dir.z);

    const finishMat = new StandardMaterial('circuit_fin_m', scene);
    finishMat.diffuseTexture = finishTex;
    finishMat.specularColor = Color3.Black();
    staticFreezeMats.push(finishMat);
    this.mats.push(finishMat);

    const finStrip = MeshBuilder.CreateBox(
      'circuit_fin_strip',
      { width: finishSample.halfWidth * 1.9, height: 0.04, depth: 3.4 },
      scene,
    );
    finStrip.position.set(finishSample.pos.x, finishSample.pos.y + 0.025, finishSample.pos.z);
    finStrip.rotation.y = finishYaw;
    finStrip.material = finishMat;
    finStrip.isPickable = false;
    finStrip.freezeWorldMatrix();
    this.meshes.push(finStrip);

    const gridMat = new StandardMaterial('grid_paint_m', scene);
    gridMat.diffuseColor = Color3.FromHexString('#F8FAFC');
    gridMat.specularColor = Color3.Black();
    gridMat.freeze();
    this.mats.push(gridMat);
    const gridBars: Mesh[] = [];
    for (let slot = 0; slot < 8; slot++) {
      const row = Math.floor(slot / 2);
      const col = slot % 2;
      const lat = col === 0 ? -3.6 : 3.6;
      const backDist = 5.5 + row * 6.0;
      const gx = finishSample.pos.x - finishSample.dir.x * backDist + finishSample.right.x * lat;
      const gz = finishSample.pos.z - finishSample.dir.z * backDist + finishSample.right.z * lat;
      const bar = MeshBuilder.CreateBox(
        `grid_box_${slot}`,
        { width: 2.3, height: 0.03, depth: 0.32 },
        scene,
      );
      bar.position.set(gx, finishSample.pos.y + 0.025, gz);
      bar.rotation.y = finishYaw;
      bar.material = gridMat;
      gridBars.push(bar);
    }
    mergeChunk('grid_boxes_merged', gridBars);

    const finArch = new TransformNode('circuit_fin_arch', scene);
    finArch.position.set(finishSample.pos.x, finishSample.pos.y, finishSample.pos.z);
    finArch.rotation.y = finishYaw;
    this.nodes.push(finArch);

    const gantryRedSideMat = new PBRMaterial('gantry_pillar_m', scene);
    gantryRedSideMat.albedoColor = Color3.FromHexString('#DC2626');
    gantryRedSideMat.metallic = 0.45;
    gantryRedSideMat.roughness = 0.38;

    const bannerSignTex = makeBannerSignTexture(scene, 'ZOOX GRAND PRIX', '#FACC15');
    this.textures.push(bannerSignTex);
    const bannerSignMat = new StandardMaterial('gantry_banner_m', scene);
    bannerSignMat.diffuseTexture = bannerSignTex;
    bannerSignMat.emissiveColor = new Color3(0.24, 0.24, 0.24);

    this.gantryRedMat = new StandardMaterial('gantry_light_red', scene);
    this.gantryRedMat.diffuseColor = Color3.FromHexString('#EF4444');
    this.gantryRedMat.emissiveColor = Color3.FromHexString('#FF2222');

    this.gantryGreenMat = new StandardMaterial('gantry_light_green', scene);
    this.gantryGreenMat.diffuseColor = Color3.FromHexString('#22C55E');
    this.gantryGreenMat.emissiveColor = Color3.FromHexString('#10B981');

    this.mats.push(gantryRedSideMat, bannerSignMat, this.gantryRedMat, this.gantryGreenMat);

    for (const sx of [-1, 1]) {
      const groundDrop = Math.max(0, finishSample.pos.y + 1.85);
      const colH = 8.6 + groundDrop;
      const tower = MeshBuilder.CreateCylinder(
        `arch_post_${sx}`,
        { height: colH, diameter: 1.05, tessellation: 12 },
        scene,
      );
      tower.position.set(sx * (finishSample.halfWidth + 1.05), 8.6 - colH * 0.5, 0);
      tower.material = gantryRedSideMat;
      tower.parent = finArch;
      this.meshes.push(tower);
    }

    const gantryW = finishSample.halfWidth * 2 + 2.9;
    const gantryBeam = MeshBuilder.CreateBox(
      'arch_banner_frame',
      { width: gantryW, height: 2.0, depth: 0.95 },
      scene,
    );
    gantryBeam.position.set(0, 7.9, 0);
    gantryBeam.material = postMat;
    gantryBeam.parent = finArch;
    this.meshes.push(gantryBeam);

    for (const faceDir of [-1, 1] as const) {
      const quad = createBannerSignQuad(`arch_sign_${faceDir}`, gantryW - 0.6, 1.85, faceDir, scene);
      quad.position.set(0, 7.9, faceDir * 0.5);
      quad.material = bannerSignMat;
      quad.parent = finArch;
      this.meshes.push(quad);
    }

    const podBar = MeshBuilder.CreateBox(
      'gantry_light_pod',
      { width: 5.6, height: 0.72, depth: 0.55 },
      scene,
    );
    podBar.position.set(0, 6.45, 0);
    podBar.material = postMat;
    podBar.parent = finArch;
    this.meshes.push(podBar);

    this.gantryLightMeshes = [];
    for (let li = 0; li < 5; li++) {
      const bulb = MeshBuilder.CreateSphere(`gantry_bulb_${li}`, { diameter: 0.48, segments: 10 }, scene);
      bulb.position.set(-2.0 + li * 1.0, 6.45, -0.3);
      bulb.material = this.gantryRedMat;
      bulb.parent = finArch;
      this.meshes.push(bulb);
      this.gantryLightMeshes.push(bulb);
    }

    this.finishFlashMat = new StandardMaterial('finish_flash_beam_m', scene);
    this.finishFlashMat.diffuseColor = Color3.FromHexString('#FEF08A');
    this.finishFlashMat.emissiveColor = Color3.FromHexString('#FACC15');
    this.finishFlashMat.alpha = 0.28;
    this.finishFlashMat.disableLighting = true;
    this.mats.push(this.finishFlashMat);

    this.finishFlashBeams = [];
    for (const sx of [-1, 1]) {
      const beam = MeshBuilder.CreateCylinder(
        `fin_beam_${sx}`,
        { height: 15, diameterTop: 0.45, diameterBottom: 4.8, tessellation: 12 },
        scene,
      );
      beam.position.set(sx * (finishSample.halfWidth + 0.5), 4.6, 1.5);
      beam.rotation.z = sx * 0.34;
      beam.rotation.x = 0.22;
      beam.material = this.finishFlashMat;
      beam.parent = finArch;
      beam.setEnabled(false);
      this.meshes.push(beam);
      this.finishFlashBeams.push(beam);
    }

    // 4. Sponsor Arches & Fork Choice Gantry
    const sponsorDefs = [
      { idx: Math.floor(CIRCUIT_SAMPLES.length * 0.145), title: 'VIADOTTO TURBO', color: '#38BDF8' },
      { idx: Math.max(0, CIRCUIT_ALT_SPLIT_MAIN_IDX - 5), title: '< CANYON FANGO | PISTA EST >', color: '#F59E0B' },
      { idx: Math.floor(CIRCUIT_SAMPLES.length * 0.45), title: 'SETTORE NITRO', color: '#F97316' },
      { idx: Math.floor(CIRCUIT_SAMPLES.length * 0.745), title: 'ALPI APEX GP', color: '#22C55E' },
    ];
    for (const sp of sponsorDefs) {
      const s = CIRCUIT_SAMPLES[sp.idx % CIRCUIT_SAMPLES.length];
      const yaw = Math.atan2(s.dir.x, s.dir.z);
      const arch = new TransformNode(`spon_${sp.title}`, scene);
      arch.position.set(s.pos.x, s.pos.y, s.pos.z);
      arch.rotation.y = yaw;
      this.nodes.push(arch);

      const tex = makeBannerSignTexture(scene, sp.title, sp.color);
      this.textures.push(tex);
      const mat = new StandardMaterial(`spon_m_${sp.title}`, scene);
      mat.diffuseTexture = tex;
      mat.emissiveColor = new Color3(0.2, 0.2, 0.2);
      this.mats.push(mat);

      const groundDrop = Math.max(0, s.pos.y + 1.9);
      const colH = 7.2 + groundDrop;
      for (const sx of [-1, 1]) {
        const p = MeshBuilder.CreateCylinder(
          `sp_post_${sp.title}_${sx}`,
          { height: colH, diameter: 0.74, tessellation: 10 },
          scene,
        );
        p.position.set(sx * (s.halfWidth + 1.05), 7.2 - colH * 0.5, 0);
        p.material = postMat;
        p.parent = arch;
        this.meshes.push(p);
      }

      const signW = s.halfWidth * 2 + 2.5;
      const signFrame = MeshBuilder.CreateBox(
        `sp_frame_${sp.title}`,
        { width: signW, height: 1.55, depth: 0.7 },
        scene,
      );
      signFrame.position.set(0, 6.8, 0);
      signFrame.material = postMat;
      signFrame.parent = arch;
      this.meshes.push(signFrame);

      for (const faceDir of [-1, 1] as const) {
        const q = createBannerSignQuad(
          `sp_sign_${sp.title}_${faceDir}`,
          signW - 0.5,
          1.42,
          faceDir,
          scene,
        );
        q.position.set(0, 6.8, faceDir * 0.37);
        q.material = mat;
        q.parent = arch;
        this.meshes.push(q);
      }
    }

    // Tunnel Aero Truss Arches over East Approach
    const tunnelGlowMat = new StandardMaterial('tunnel_glow_m', scene);
    tunnelGlowMat.diffuseColor = Color3.FromHexString(isDimLights ? '#7DD3FC' : '#38BDF8');
    tunnelGlowMat.emissiveColor = Color3.FromHexString(isDimLights ? '#38BDF8' : '#0284C7');
    tunnelGlowMat.disableLighting = true;
    staticFreezeMats.push(tunnelGlowMat);
    this.mats.push(tunnelGlowMat);
    const tunnelFrames: Mesh[] = [];
    const tunnelStrips: Mesh[] = [];
    for (const frac of [0.700, 0.712, 0.724]) {
      const s = CIRCUIT_SAMPLES[Math.floor(frac * CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length];
      const yaw = Math.atan2(s.dir.x, s.dir.z);
      const tNode = new TransformNode(`tunnel_${frac}`, scene);
      tNode.position.set(s.pos.x, s.pos.y, s.pos.z);
      tNode.rotation.y = yaw;
      this.nodes.push(tNode);
      const groundDrop = Math.max(0, s.pos.y + 1.9);
      const colH = 6.4 + groundDrop;
      for (const sx of [-1, 1]) {
        const col = MeshBuilder.CreateBox(
          `tun_col_${frac}_${sx}`,
          { width: 0.9, height: colH, depth: 1.8 },
          scene,
        );
        col.position.set(sx * (s.halfWidth + 1.05), 6.4 - colH * 0.5, 0);
        col.material = postMat;
        col.parent = tNode;
        tunnelFrames.push(col);
      }
      const roof = MeshBuilder.CreateBox(
        `tun_roof_${frac}`,
        { width: s.halfWidth * 2 + 3.0, height: 0.8, depth: 2.1 },
        scene,
      );
      roof.position.set(0, 6.4, 0);
      roof.material = postMat;
      roof.parent = tNode;
      tunnelFrames.push(roof);

      const strip = MeshBuilder.CreateBox(
        `tun_str_${frac}`,
        { width: s.halfWidth * 2 + 0.6, height: 0.16, depth: 0.3 },
        scene,
      );
      strip.position.set(0, 5.95, 0);
      strip.material = tunnelGlowMat;
      strip.parent = tNode;
      tunnelStrips.push(strip);
    }
    mergeChunk('tunnel_frames_merged', tunnelFrames, structLodDist);
    mergeChunk('tunnel_strips_merged', tunnelStrips, structLodDist);

    // 5. Pit Lane, Control Tower & Grandstands
    const pitWallMat = makeSurfaceMat('pit_wall_m', { hex: '#F1F5F9', metallic: 0.1, roughness: 0.75 });
    const pitRoofMat = makeSurfaceMat('pit_roof_m', { hex: '#1E293B', metallic: 0.4, roughness: 0.45 });
    const pitAccentMat = makeSurfaceMat('pit_acc_m', { hex: '#EF4444', metallic: 0.2, roughness: 0.5 });

    const paddock = new TransformNode('paddock_complex', scene);
    paddock.position.set(-32, -1.8, -14);
    this.nodes.push(paddock);

    const mainBuilding = MeshBuilder.CreateBox('paddock_bldg', { width: 10, height: 6.5, depth: 62 }, scene);
    mainBuilding.position.set(0, 3.25, 0);
    mainBuilding.material = pitWallMat;
    mainBuilding.parent = paddock;
    mainBuilding.addLODLevel(structLodDist, null);
    mainBuilding.freezeWorldMatrix();
    this.meshes.push(mainBuilding);

    const canopy = MeshBuilder.CreateBox('paddock_canopy', { width: 13.5, height: 0.8, depth: 64 }, scene);
    canopy.position.set(1.5, 6.7, 0);
    canopy.material = pitRoofMat;
    canopy.parent = paddock;
    canopy.addLODLevel(structLodDist, null);
    canopy.freezeWorldMatrix();
    this.meshes.push(canopy);

    const roofStripe = MeshBuilder.CreateBox('paddock_stripe', { width: 1.0, height: 0.9, depth: 64 }, scene);
    roofStripe.position.set(7.8, 6.7, 0);
    roofStripe.material = pitAccentMat;
    roofStripe.parent = paddock;
    roofStripe.addLODLevel(structLodDist, null);
    roofStripe.freezeWorldMatrix();
    this.meshes.push(roofStripe);

    // Race Control Tower next to paddock
    const towerBase = MeshBuilder.CreateBox('ctrl_tower_base', { width: 7.5, height: 15, depth: 7.5 }, scene);
    towerBase.position.set(-3, 7.5, 38);
    towerBase.material = pitWallMat;
    towerBase.parent = paddock;
    towerBase.addLODLevel(structLodDist, null);
    towerBase.freezeWorldMatrix();
    this.meshes.push(towerBase);

    const towerPod = MeshBuilder.CreateBox('ctrl_tower_pod', { width: 10.5, height: 3.4, depth: 10.5 }, scene);
    towerPod.position.set(-3, 15.8, 38);
    towerPod.material = pitRoofMat;
    towerPod.parent = paddock;
    towerPod.addLODLevel(structLodDist, null);
    towerPod.freezeWorldMatrix();
    this.meshes.push(towerPod);

    const towerGlass = MeshBuilder.CreateBox('ctrl_tower_glass', { width: 10.8, height: 1.8, depth: 10.8 }, scene);
    towerGlass.position.set(-3, 15.8, 38);
    towerGlass.material = tunnelGlowMat;
    towerGlass.parent = paddock;
    towerGlass.addLODLevel(structLodDist, null);
    towerGlass.freezeWorldMatrix();
    this.meshes.push(towerGlass);

    const pitShutters: Mesh[] = [];
    for (let bay = -2; bay <= 2; bay++) {
      const shutter = MeshBuilder.CreateBox(`pit_bay_${bay}`, { width: 0.5, height: 3.6, depth: 7.4 }, scene);
      shutter.position.set(5.1, 1.8, bay * 11.2);
      shutter.material = postMat;
      shutter.parent = paddock;
      pitShutters.push(shutter);
    }
    mergeChunk('pit_bays_merged', pitShutters, propLodDist);

    const standMat = makeSurfaceMat('stand_tier_m', { hex: '#2563EB', metallic: 0.15, roughness: 0.65 });
    const buildGrandstandAt = (x: number, y: number, z: number, rotY: number, tag: string) => {
      if (!isClearOfTrack(x, z, 12.5)) return;
      const stand = new TransformNode(`grandstand_${tag}`, scene);
      stand.position.set(x, y, z);
      stand.rotation.y = rotY;
      this.nodes.push(stand);
      const blueTiers: Mesh[] = [];
      const whiteTiers: Mesh[] = [];
      for (let tier = 0; tier < 4; tier++) {
        const step = MeshBuilder.CreateBox(
          `st_tier_${tag}_${tier}`,
          { width: 2.2, height: 1.2 + tier * 1.1, depth: 24 },
          scene,
        );
        step.position.set(tier * 2.1, (1.2 + tier * 1.1) * 0.5, 0);
        if (tier % 2 === 0) {
          step.material = standMat;
          blueTiers.push(step);
        } else {
          step.material = pitWallMat;
          whiteTiers.push(step);
        }
        step.parent = stand;
      }
      mergeChunk(`st_blue_${tag}`, blueTiers, structLodDist);
      mergeChunk(`st_white_${tag}`, whiteTiers, structLodDist);

      const roof = MeshBuilder.CreateBox(`st_roof_${tag}`, { width: 9.5, height: 0.45, depth: 25 }, scene);
      roof.position.set(3.2, 7.6, 0);
      roof.rotation.z = 0.14;
      roof.material = pitRoofMat;
      roof.parent = stand;
      roof.addLODLevel(structLodDist, null);
      roof.freezeWorldMatrix();
      this.meshes.push(roof);
    };

    buildGrandstandAt(28, -1.8, -32, 0, 'main_1');
    buildGrandstandAt(28, -1.8, 18, 0, 'main_2');
    // Tribune lungo il nuovo tracciato: fuori curva, rivolte verso la pista
    const standSpots: [number, number, string][] = [
      [0.13, 1, 'viaduct_climb'],
      [0.30, 1, 'east_sweeper'],
      [0.41, 1, 'coast_s'],
      [0.64, 1, 'u_hairpin'],
      [0.83, 1, 'alpine_hairpin'],
      [0.955, -1, 'final_parabolica'],
    ];
    for (const [fr, side, tag] of standSpots) {
      const ss = CIRCUIT_SAMPLES[Math.floor(fr * CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length];
      const off = ss.halfWidth + 17;
      const sx = ss.pos.x + ss.right.x * side * off;
      const sz = ss.pos.z + ss.right.z * side * off;
      // asse locale +x deve puntare lontano dalla pista (verso l'esterno)
      const ox = ss.right.x * side;
      const oz = ss.right.z * side;
      buildGrandstandAt(sx, -1.8, sz, Math.atan2(-oz, ox), tag);
    }

    // Stadium floodlight towers
    const floodSpots: [number, number, number][] = [
      [26, -120, -Math.PI * 0.5],
      [-26, -120, Math.PI * 0.5],
      [26, 95, -Math.PI * 0.5],
    ];
    for (const fr of [0.15, 0.36, 0.43, 0.62, 0.84, 0.95]) {
      const fs = CIRCUIT_SAMPLES[Math.floor(fr * CIRCUIT_SAMPLES.length) % CIRCUIT_SAMPLES.length];
      const fo = fs.halfWidth + 9;
      floodSpots.push([
        fs.pos.x + fs.right.x * fo,
        fs.pos.z + fs.right.z * fo,
        Math.atan2(-fs.right.x, -fs.right.z),
      ]);
    }
    const floodPoles: Mesh[] = [];
    const floodLamps: Mesh[] = [];
    floodSpots.forEach(([fx, fz, fRot], fi) => {
      if (!isClearOfTrack(fx, fz, 11.5)) return;
      const tower = new TransformNode(`flood_tower_${fi}`, scene);
      tower.position.set(fx, -1.8, fz);
      tower.rotation.y = fRot;
      this.nodes.push(tower);
      const pole = MeshBuilder.CreateCylinder(
        `ft_pole_${fi}`,
        { height: 14, diameter: 0.65, tessellation: isLow ? 7 : 10 },
        scene,
      );
      pole.position.y = 7;
      pole.material = postMat;
      pole.parent = tower;
      const head = MeshBuilder.CreateBox(`ft_head_${fi}`, { width: 3.6, height: 1.2, depth: 0.5 }, scene);
      head.position.set(0, 14.2, 0.35);
      head.rotation.x = 0.28;
      head.material = postMat;
      head.parent = tower;
      const lampBar = MeshBuilder.CreateBox(`ft_lamp_${fi}`, { width: 3.1, height: 0.72, depth: 0.18 }, scene);
      lampBar.position.set(0, 14.15, 0.62);
      lampBar.rotation.x = 0.28;
      lampBar.material = tunnelGlowMat;
      lampBar.parent = tower;
      floodPoles.push(pole, head);
      floodLamps.push(lampBar);
    });
    mergeChunk('flood_poles_merged', floodPoles, structLodDist);
    mergeChunk('flood_lamps_merged', floodLamps, structLodDist);

    // 6. Expanded Scenic Alpine Lake, River Under Viaduct, Sailboats & Beach Dock
    const waterMat = makeSurfaceMat('circuit_lake_m', {
      hex: timeOfDay === 'night' ? '#0369A1' : timeOfDay === 'sunset' ? '#0284C7' : '#0EA5E9',
      metallic: 0.42,
      roughness: 0.1,
      alpha: 0.88,
    });
    const shoreMat = makeSurfaceMat('circuit_shore_m', {
      hex: '#D6B88C',
      metallic: 0.02,
      roughness: 0.92,
    });
    const dockMat = makeSurfaceMat('circuit_dock_m', {
      hex: '#78350F',
      metallic: 0.05,
      roughness: 0.88,
    });

    // Main central infield alpine lake (centered cleanly in open center-right meadow)
    const lakeCx = 290;
    const lakeCz = 120;
    const shoreDisc = MeshBuilder.CreateDisc('lake_shore', { radius: 102, tessellation: isLow ? 20 : 32 }, scene);
    shoreDisc.rotation.x = Math.PI / 2;
    shoreDisc.scaling.set(1.2, 0.95, 1);
    shoreDisc.position.set(lakeCx, -1.73, lakeCz);
    shoreDisc.material = shoreMat;
    shoreDisc.freezeWorldMatrix();
    this.meshes.push(shoreDisc);

    const lakeWater = MeshBuilder.CreateDisc('lake_water', { radius: 92, tessellation: isLow ? 20 : 32 }, scene);
    lakeWater.rotation.x = Math.PI / 2;
    lakeWater.scaling.set(1.18, 0.92, 1);
    lakeWater.position.set(lakeCx, -1.62, lakeCz);
    lakeWater.material = waterMat;
    lakeWater.freezeWorldMatrix();
    this.meshes.push(lakeWater);

    // Alpine river flowing underneath the elevated northern viaduct (around x=415, z=-585) into the lake
    const riverStrip = MeshBuilder.CreateBox('alpine_river', { width: 30, height: 0.14, depth: 650 }, scene);
    riverStrip.position.set(318, -1.68, -283);
    riverStrip.rotation.y = -0.062;
    riverStrip.material = waterMat;
    riverStrip.freezeWorldMatrix();
    this.meshes.push(riverStrip);

    if (isClearOfTrack(188, 128, 18)) {
      const dock = MeshBuilder.CreateBox('lake_dock', { width: 4.8, height: 0.35, depth: 20 }, scene);
      dock.position.set(176, -1.35, 128);
      dock.rotation.y = Math.PI * 0.5;
      dock.material = dockMat;
      dock.addLODLevel(propLodDist, null);
      dock.freezeWorldMatrix();
      this.meshes.push(dock);
    }

    // Two colorful sailboats on the alpine lake
    if (quality !== 'low') {
      const sailWhiteMat = makeSurfaceMat('boat_sail_m', { hex: '#F8FAFC', metallic: 0.05, roughness: 0.65 });
      const boatHullMat = makeSurfaceMat('boat_hull_m', { hex: '#EF4444', metallic: 0.18, roughness: 0.5 });
      [
        [268, 92, 0.4],
        [335, 150, -0.7],
      ].forEach(([bx, bz, brot], bi) => {
        const boat = new TransformNode(`lake_boat_${bi}`, scene);
        boat.position.set(bx, -1.5, bz);
        boat.rotation.y = brot;
        this.nodes.push(boat);
        const hull = MeshBuilder.CreateBox(`boat_h_${bi}`, { width: 2.2, height: 0.7, depth: 5.5 }, scene);
        hull.material = boatHullMat;
        hull.parent = boat;
        const mast = MeshBuilder.CreateCylinder(`boat_m_${bi}`, { height: 5.2, diameter: 0.18, tessellation: 6 }, scene);
        mast.position.y = 2.6;
        mast.material = dockMat;
        mast.parent = boat;
        const sail = MeshBuilder.CreateBox(`boat_s_${bi}`, { width: 0.12, height: 4.2, depth: 2.8 }, scene);
        sail.position.set(0, 2.8, -0.5);
        sail.material = sailWhiteMat;
        sail.parent = boat;
        mergeChunk(`boat_chunk_${bi}`, [hull, mast, sail], propLodDist);
      });
    }

    // 7. Vibrant Neon Boost Pads & Solid Sloped Orange Launch Ramps
    const padMat = new StandardMaterial('circuit_boost_m', scene);
    padMat.diffuseTexture = boostTex;
    padMat.emissiveTexture = boostTex;
    padMat.emissiveColor = Color3.White();
    padMat.disableLighting = true;
    padMat.fogEnabled = false;
    padMat.backFaceCulling = false;
    padMat.zOffset = -4;

    const padRimMat = new StandardMaterial('circuit_boost_rim_m', scene);
    padRimMat.diffuseColor = Color3.FromHexString('#38BDF8');
    padRimMat.emissiveColor = Color3.FromHexString('#06B6D4');
    padRimMat.disableLighting = true;
    padRimMat.fogEnabled = false;
    this.mats.push(padMat, padRimMat);

    for (const bp of CIRCUIT_BOOST_PADS) {
      const bpNode = new TransformNode(`boost_node_${bp.id}`, scene);
      bpNode.position.set(bp.pos.x, bp.pos.y + 0.08, bp.pos.z);
      bpNode.rotationQuaternion = Quaternion.RotationYawPitchRoll(bp.yaw, -Math.atan(bp.slopeY), 0);
      this.nodes.push(bpNode);

      for (const sx of [-1, 1]) {
        const sideBar = MeshBuilder.CreateBox(
          `boost_bar_${bp.id}_${sx}`,
          { width: 0.24, height: 0.09, depth: 5.2 },
          scene,
        );
        sideBar.position.set(sx * 2.52, 0.02, 0);
        sideBar.material = padRimMat;
        sideBar.parent = bpNode;
        sideBar.alwaysSelectAsActiveMesh = true;
        this.meshes.push(sideBar);
      }

      const pad = createGroundForwardQuad(`boost_${bp.id}`, 4.8, 5.1, scene);
      pad.position.set(0, 0.04, 0);
      pad.material = padMat;
      pad.parent = bpNode;
      pad.alwaysSelectAsActiveMesh = true;
      this.meshes.push(pad);
      this.boostPadMeshes.push(pad);
    }

    const rampMat = new StandardMaterial('circuit_ramp_m', scene);
    rampMat.diffuseTexture = rampTex;
    rampMat.emissiveTexture = rampTex;
    rampMat.emissiveColor = new Color3(0.42, 0.42, 0.42);
    rampMat.specularColor = new Color3(0.18, 0.18, 0.18);
    rampMat.backFaceCulling = false;
    rampMat.fogEnabled = false;

    const rampSideRailMat = new StandardMaterial('circuit_ramp_rail_m', scene);
    rampSideRailMat.diffuseColor = Color3.FromHexString('#FACC15');
    rampSideRailMat.emissiveColor = Color3.FromHexString('#F59E0B');
    rampSideRailMat.disableLighting = true;
    rampSideRailMat.fogEnabled = false;
    this.mats.push(rampMat, rampSideRailMat);

    for (const rp of CIRCUIT_RAMPS) {
      const rampNode = new TransformNode(`ramp_node_${rp.id}`, scene);
      rampNode.position.set(rp.pos.x, rp.pos.y + 0.015, rp.pos.z);
      rampNode.rotationQuaternion = Quaternion.RotationYawPitchRoll(rp.yaw, -Math.atan(rp.slopeY), 0);
      this.nodes.push(rampNode);

      const wedge = createRampWedgeMesh(`ramp_${rp.id}`, rp.width, rp.length, 1.48, scene);
      wedge.material = rampMat;
      wedge.parent = rampNode;
      wedge.alwaysSelectAsActiveMesh = true;
      this.meshes.push(wedge);

      const slopeLen = Math.hypot(rp.length, 1.48);
      const rampAngle = Math.atan2(1.48, rp.length);
      for (const sx of [-1, 1]) {
        const rail = MeshBuilder.CreateBox(
          `ramp_rail_${rp.id}_${sx}`,
          { width: 0.28, height: 0.16, depth: slopeLen },
          scene,
        );
        rail.position.set(sx * (rp.width * 0.5 + 0.1), 0.76, 0);
        rail.rotation.x = -rampAngle;
        rail.material = rampSideRailMat;
        rail.parent = rampNode;
        rail.alwaysSelectAsActiveMesh = true;
        this.meshes.push(rail);
      }
    }

    // 8. Enriched External & Infield Scenery (Hills, Canyon Cliffs & Arch, Detailed Village Houses, Dense Thin-Instance Forests, Wind Turbines, Tire Walls, Flags, Alpine Mountains)
    {
      const trunkMat = makeSurfaceMat('c_trunk_m', { hex: '#6B3E26', metallic: 0.02, roughness: 0.92 });
      const pineMat = makeSurfaceMat('c_pine_m', { hex: '#14532D', metallic: 0.02, roughness: 0.88 });
      const oakMat = makeSurfaceMat('c_oak_m', { hex: '#22C55E', metallic: 0.02, roughness: 0.86 });
      const autumnMat = makeSurfaceMat('c_aut_m', { hex: '#EA580C', metallic: 0.02, roughness: 0.86 });

      // Detailed Outside Village Cottages & Farmsteads (always visible, lighter count on low quality)
      const stonePlinthMat = makeSurfaceMat('house_stone_m', { hex: '#64748B', metallic: 0.04, roughness: 0.9 });
      const creamWallMat = makeSurfaceMat('house_cream_m', { hex: '#FEF3C7', metallic: 0.03, roughness: 0.85 });
      const terraWallMat = makeSurfaceMat('house_terra_m', { hex: '#FECACA', metallic: 0.03, roughness: 0.85 });
      const sageWallMat = makeSurfaceMat('house_sage_m', { hex: '#D1FAE5', metallic: 0.03, roughness: 0.85 });
      const timberMat = makeSurfaceMat('house_timber_m', { hex: '#78350F', metallic: 0.05, roughness: 0.86 });
      const roofTileMat = makeSurfaceMat('house_roof_red_m', { hex: '#991B1B', metallic: 0.08, roughness: 0.74 });
      const roofSlateMat = makeSurfaceMat('house_roof_slate_m', { hex: '#334155', metallic: 0.12, roughness: 0.68 });
      const chimneyMat = makeSurfaceMat('house_chimney_m', { hex: '#7C2D12', metallic: 0.04, roughness: 0.88 });

      const windowGlowMat = new StandardMaterial('house_win_glow_m', scene);
      windowGlowMat.diffuseColor = Color3.FromHexString(isDimLights ? '#FEF08A' : '#BAE6FD');
      windowGlowMat.emissiveColor = Color3.FromHexString(isDimLights ? '#F59E0B' : '#38BDF8');
      if (isDimLights) windowGlowMat.disableLighting = true;
      staticFreezeMats.push(windowGlowMat);
      this.mats.push(windowGlowMat);

      const houseSpecs: [number, number, number, number, number][] = [
        // [x, z, rotY, scale, variant(0..2)]
        // Villaggio alpino NO (fuori dal rettilineo di partenza)
        [-130, -150, 0.35, 1.15, 0],
        [-168, -190, -0.25, 1.0, 1],
        [-118, -235, 0.9, 1.1, 2],
        [-195, -120, 0.1, 1.25, 0],
        // Borgo del viadotto nord
        [250, -650, -0.45, 1.18, 1],
        [305, -668, 0.3, 1.05, 0],
        [160, -610, -0.8, 1.22, 2],
        // Cascine della cresta nord-est
        [660, -430, -0.45, 1.18, 1],
        [705, -360, 0.3, 1.05, 0],
        // Borgo costiero est
        [1045, 55, -1.5, 1.12, 0],
        [1060, 130, -1.3, 1.22, 1],
        [1035, 205, -1.7, 1.04, 2],
        [1075, 285, -1.4, 1.16, 0],
        // Villaggio sud
        [705, 690, 3.0, 1.18, 1],
        [640, 715, 2.7, 1.08, 2],
        [430, 665, 0.15, 1.2, 0],
        [250, 800, 0.15, 1.05, 1],
        [170, 815, -0.35, 1.12, 2],
        // Lodge della foresta ovest e fattoria della valle
        [-625, 245, 1.4, 1.18, 2],
        [-648, 170, 1.6, 1.1, 0],
        [-610, 85, 1.2, 1.02, 1],
        [-540, -120, 0.7, 1.22, 0],
        [-130, 730, 2.4, 1.1, 1],
        // Rimessa barche sul lago
        [150, 40, 1.2, 1.05, 2],
      ];

      const activeHouseSpecs = isLow ? houseSpecs.filter((_, idx) => idx % 2 === 0) : houseSpecs;
      const validHouses: [number, number, number, number, number][] = [];
      const hPlinths: Mesh[] = [];
      const hWallsByVar: Mesh[][] = [[], [], []];
      const hTimbers: Mesh[] = [];
      const hRoofsRed: Mesh[] = [];
      const hRoofsSlate: Mesh[] = [];
      const hChimneys: Mesh[] = [];
      const hWindows: Mesh[] = [];

      activeHouseSpecs.forEach(([hx, hz, hrot, sc, variant], idx) => {
        if (!isClearOfTrack(hx, hz, 24)) return;
        validHouses.push([hx, hz, hrot, sc, variant]);
        const hNode = new TransformNode(`village_house_${idx}`, scene);
        hNode.position.set(hx, -1.8, hz);
        hNode.rotation.y = hrot;
        hNode.scaling.setAll(sc);
        this.nodes.push(hNode);

        // 1. Stone foundation plinth + front steps
        const plinth = MeshBuilder.CreateBox(`h_pl_${idx}`, { width: 10.6, height: 0.75, depth: 13.6 }, scene);
        plinth.position.y = 0.375;
        plinth.material = stonePlinthMat;
        plinth.parent = hNode;
        hPlinths.push(plinth);

        const step = MeshBuilder.CreateBox(`h_st_${idx}`, { width: 3.6, height: 0.45, depth: 1.8 }, scene);
        step.position.set(0, 0.225, 7.5);
        step.material = stonePlinthMat;
        step.parent = hNode;
        hPlinths.push(step);

        // 2. Main house body + upper gable facade
        const wallMat = variant === 0 ? creamWallMat : variant === 1 ? terraWallMat : sageWallMat;
        const body = MeshBuilder.CreateBox(`h_bd_${idx}`, { width: 9.6, height: 5.4, depth: 12.6 }, scene);
        body.position.y = 3.45;
        body.material = wallMat;
        body.parent = hNode;
        hWallsByVar[variant].push(body);

        // 3. Exposed timber beams (4 corner pillars + mid-band + wooden front door + porch columns + shutters)
        const midBand = MeshBuilder.CreateBox(`h_mb_${idx}`, { width: 9.9, height: 0.35, depth: 12.9 }, scene);
        midBand.position.y = 3.65;
        midBand.material = timberMat;
        midBand.parent = hNode;
        hTimbers.push(midBand);

        for (const cx of [-4.72, 4.72]) {
          for (const cz of [-6.22, 6.22]) {
            const col = MeshBuilder.CreateBox(`h_c_${idx}_${cx}_${cz}`, { width: 0.42, height: 5.5, depth: 0.42 }, scene);
            col.position.set(cx, 3.45, cz);
            col.material = timberMat;
            col.parent = hNode;
            hTimbers.push(col);
          }
        }

        const door = MeshBuilder.CreateBox(`h_dr_${idx}`, { width: 1.75, height: 3.1, depth: 0.28 }, scene);
        door.position.set(0, 2.25, 6.32);
        door.material = timberMat;
        door.parent = hNode;
        hTimbers.push(door);

        for (const px of [-1.85, 1.85]) {
          const pCol = MeshBuilder.CreateBox(`h_pc_${idx}_${px}`, { width: 0.3, height: 3.6, depth: 0.3 }, scene);
          pCol.position.set(px, 2.25, 7.75);
          pCol.material = timberMat;
          pCol.parent = hNode;
          hTimbers.push(pCol);
        }

        // 4. Pitched overhanging gable roof + front porch awning
        const useRedRoof = variant !== 2;
        const roofMat = useRedRoof ? roofTileMat : roofSlateMat;
        const roofTarget = useRedRoof ? hRoofsRed : hRoofsSlate;

        const mainRoof = MeshBuilder.CreateCylinder(
          `h_rf_${idx}`,
          { height: 14.2, diameter: 11.8, tessellation: 3 },
          scene,
        );
        mainRoof.rotation.x = Math.PI / 2;
        mainRoof.rotation.z = Math.PI;
        mainRoof.position.y = 8.15;
        mainRoof.scaling.set(1.06, 1.0, 0.72);
        mainRoof.material = roofMat;
        mainRoof.parent = hNode;
        roofTarget.push(mainRoof);

        const porchAwning = MeshBuilder.CreateBox(`h_aw_${idx}`, { width: 4.5, height: 0.32, depth: 2.3 }, scene);
        porchAwning.position.set(0, 4.15, 7.15);
        porchAwning.rotation.x = 0.25;
        porchAwning.material = roofMat;
        porchAwning.parent = hNode;
        roofTarget.push(porchAwning);

        // 5. Brick/Stone Chimney with cap
        const chim = MeshBuilder.CreateBox(`h_ch_${idx}`, { width: 1.3, height: 4.4, depth: 1.3 }, scene);
        chim.position.set(2.55, 8.9, -2.4);
        chim.material = chimneyMat;
        chim.parent = hNode;
        hChimneys.push(chim);

        // 6. Glowing multi-pane windows (front left/right, rear, and left/right sides)
        for (const wx of [-2.95, 2.95]) {
          const fw = MeshBuilder.CreateBox(`h_wf_${idx}_${wx}`, { width: 1.55, height: 1.65, depth: 0.2 }, scene);
          fw.position.set(wx, 4.55, 6.31);
          fw.material = windowGlowMat;
          fw.parent = hNode;
          hWindows.push(fw);

          const rw = MeshBuilder.CreateBox(`h_wr_${idx}_${wx}`, { width: 1.55, height: 1.65, depth: 0.2 }, scene);
          rw.position.set(wx, 4.55, -6.31);
          rw.material = windowGlowMat;
          rw.parent = hNode;
          hWindows.push(rw);
        }
        for (const sx of [-4.81, 4.81]) {
          for (const sz of [-2.8, 2.8]) {
            const sw = MeshBuilder.CreateBox(`h_ws_${idx}_${sx}_${sz}`, { width: 0.2, height: 1.65, depth: 1.7 }, scene);
            sw.position.set(sx, 4.45, sz);
            sw.material = windowGlowMat;
            sw.parent = hNode;
            hWindows.push(sw);
          }
        }
      });

      mergeChunk('h_plinths_merged', hPlinths, structLodDist + 160);
      mergeChunk('h_walls_cream', hWallsByVar[0], structLodDist + 160);
      mergeChunk('h_walls_terra', hWallsByVar[1], structLodDist + 160);
      mergeChunk('h_walls_sage', hWallsByVar[2], structLodDist + 160);
      mergeChunk('h_timbers_merged', hTimbers, structLodDist + 140);
      mergeChunk('h_roofs_red', hRoofsRed, structLodDist + 180);
      mergeChunk('h_roofs_slate', hRoofsSlate, structLodDist + 180);
      mergeChunk('h_chimneys_merged', hChimneys, structLodDist + 140);
      mergeChunk('h_windows_merged', hWindows, structLodDist + 160);

      // Dense Forested Meadows across the entire 2850m landscape using GPU ThinInstances (zero stutter, 60 FPS)
      // Built as 4 spatial quadrants for clean frustum culling!
      const buildForestBatch = () => {
        const treeQuads: { x: number; z: number; scale: number; kind: number; yaw: number }[][] = [[], [], [], []];
        const totalCandidates = isLow ? 780 : quality === 'medium' ? 2100 : 2950;
        const centerX = 220;
        const centerZ = 45;

        for (let k = 0; k < totalCandidates; k++) {
          const ang = k * 2.3999632; // golden-angle spiral
          const u = (k + 0.5) / totalCandidates;
          const rad = 55 + Math.sqrt(u) * 980;
          const jitterX = Math.sin(k * 12.9898) * 18;
          const jitterZ = Math.cos(k * 78.233) * 18;
          const tx = centerX + Math.cos(ang) * rad * 1.12 + jitterX;
          const tz = centerZ + Math.sin(ang) * rad * 0.96 + jitterZ;

          // Skip outside playable terrain
          if (tx < -980 || tx > 1380 || tz < -1040 || tz > 1060) continue;
          // Clear of main & alternate road corridors
          if (!isClearOfTrack(tx, tz, 16.5)) continue;
          // Clear of paddock / start complex
          if (tx > -68 && tx < 52 && tz > -95 && tz < 65) continue;
          // Clear of alpine lake & river
          if (Math.hypot((tx - lakeCx) / 1.24, tz - lakeCz) < 114) continue;
          if (tx > 270 && tx < 370 && tz < 60 && tz > -640) continue;
          // Clear of village houses
          let nearHouse = false;
          for (let hi = 0; hi < validHouses.length; hi++) {
            const hdx = tx - validHouses[hi][0];
            const hdz = tz - validHouses[hi][1];
            if (hdx * hdx + hdz * hdz < 22 * 22) {
              nearHouse = true;
              break;
            }
          }
          if (nearHouse) continue;

          const q = (tx >= centerX ? 1 : 0) + (tz >= centerZ ? 2 : 0);
          const scale = 0.92 + ((k * 17) % 9) * 0.14;
          const kind = k % 5 === 0 ? 2 : k % 2 === 0 ? 0 : 1; // 50% pine, 30% oak, 20% autumn
          const yaw = (k * 0.73) % (Math.PI * 2);
          treeQuads[q].push({ x: tx, z: tz, scale, kind, yaw });
        }

        // Reusable geometry templates merged once per quadrant batch
        const makeTrunkProto = (q: number) => {
          const m = MeshBuilder.CreateCylinder(
            `f_trunk_master_q${q}`,
            { height: 3.6, diameterTop: 0.62, diameterBottom: 0.92, tessellation: 6 },
            scene,
          );
          m.material = trunkMat;
          m.isPickable = false;
          this.meshes.push(m);
          return m;
        };
        const makePineProto = (q: number) => {
          const c0 = MeshBuilder.CreateCylinder(`f_pc0_${q}`, { height: 3.4, diameterTop: 0.35, diameterBottom: 4.3, tessellation: 7 }, scene);
          c0.position.y = 3.5;
          const c1 = MeshBuilder.CreateCylinder(`f_pc1_${q}`, { height: 2.9, diameterTop: 0.25, diameterBottom: 3.4, tessellation: 7 }, scene);
          c1.position.y = 5.2;
          const c2 = MeshBuilder.CreateCylinder(`f_pc2_${q}`, { height: 2.4, diameterTop: 0.08, diameterBottom: 2.4, tessellation: 7 }, scene);
          c2.position.y = 6.7;
          const merged = Mesh.MergeMeshes([c0, c1, c2], true, true);
          if (!merged) return null;
          merged.name = `f_pine_master_q${q}`;
          merged.material = pineMat;
          merged.isPickable = false;
          this.meshes.push(merged);
          return merged;
        };
        const makeCrownProto = (name: string, mat: StandardMaterial | PBRMaterial) => {
          const m = MeshBuilder.CreateSphere(name, { diameter: 4.8, segments: 6 }, scene);
          m.material = mat;
          m.isPickable = false;
          this.meshes.push(m);
          return m;
        };

        const tmpMat = Matrix.Identity();
        const tmpQuat = new Quaternion();
        const tmpScale = new Vector3();
        const tmpPos = new Vector3();

        for (let q = 0; q < 4; q++) {
          const items = treeQuads[q];
          if (items.length === 0) continue;

          const pines = items.filter((t) => t.kind === 0);
          const oaks = items.filter((t) => t.kind === 1);
          const auts = items.filter((t) => t.kind === 2);

          // All trunks
          const trunkMaster = makeTrunkProto(q);
          const trunkBuf = new Float32Array(items.length * 16);
          for (let i = 0; i < items.length; i++) {
            const t = items[i];
            Quaternion.FromEulerAnglesToRef(0, t.yaw, 0, tmpQuat);
            tmpScale.set(t.scale, t.scale, t.scale);
            tmpPos.set(t.x, -1.8 + 1.8 * t.scale, t.z);
            Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
            tmpMat.copyToArray(trunkBuf, i * 16);
          }
          trunkMaster.thinInstanceSetBuffer('matrix', trunkBuf, 16, true);
          trunkMaster.thinInstanceRefreshBoundingInfo(true);

          if (pines.length > 0) {
            const pineMaster = makePineProto(q);
            if (pineMaster) {
              const buf = new Float32Array(pines.length * 16);
              for (let i = 0; i < pines.length; i++) {
                const t = pines[i];
                Quaternion.FromEulerAnglesToRef(0, t.yaw, 0, tmpQuat);
                tmpScale.set(t.scale, t.scale, t.scale);
                tmpPos.set(t.x, -1.8, t.z);
                Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
                tmpMat.copyToArray(buf, i * 16);
              }
              pineMaster.thinInstanceSetBuffer('matrix', buf, 16, true);
              pineMaster.thinInstanceRefreshBoundingInfo(true);
            }
          }

          if (oaks.length > 0) {
            const oakMaster = makeCrownProto(`f_oak_master_q${q}`, oakMat);
            const buf = new Float32Array(oaks.length * 16);
            for (let i = 0; i < oaks.length; i++) {
              const t = oaks[i];
              Quaternion.FromEulerAnglesToRef(0, t.yaw, 0, tmpQuat);
              tmpScale.set(t.scale, t.scale * 0.85, t.scale);
              tmpPos.set(t.x, -1.8 + 4.4 * t.scale, t.z);
              Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
              tmpMat.copyToArray(buf, i * 16);
            }
            oakMaster.thinInstanceSetBuffer('matrix', buf, 16, true);
            oakMaster.thinInstanceRefreshBoundingInfo(true);
          }

          if (auts.length > 0) {
            const autMaster = makeCrownProto(`f_aut_master_q${q}`, autumnMat);
            const buf = new Float32Array(auts.length * 16);
            for (let i = 0; i < auts.length; i++) {
              const t = auts[i];
              Quaternion.FromEulerAnglesToRef(0, t.yaw, 0, tmpQuat);
              tmpScale.set(t.scale, t.scale * 0.85, t.scale);
              tmpPos.set(t.x, -1.8 + 4.4 * t.scale, t.z);
              Matrix.ComposeToRef(tmpScale, tmpQuat, tmpPos, tmpMat);
              tmpMat.copyToArray(buf, i * 16);
            }
            autMaster.thinInstanceSetBuffer('matrix', buf, 16, true);
            autMaster.thinInstanceRefreshBoundingInfo(true);
          }
        }
      };
      buildForestBatch();
    }

    if (quality !== 'low') {
      const hillMat = makeSurfaceMat('c_hill_m', { hex: '#15803D', metallic: 0.02, roughness: 0.94 });
      const canyonRockMat = makeSurfaceMat('c_canyon_m', { hex: '#B45309', metallic: 0.04, roughness: 0.9 });
      const rockMat = makeSurfaceMat('c_rock_m', { hex: '#64748B', metallic: 0.05, roughness: 0.9 });
      const peakMat = makeSurfaceMat('c_peak_m', { hex: '#475569', metallic: 0.04, roughness: 0.88 });
      const snowMat = makeSurfaceMat('c_snow_m', { hex: '#F8FAFC', metallic: 0.04, roughness: 0.72 });
      const tireBlackMat = makeSurfaceMat('c_tire_m', { hex: '#1E293B', metallic: 0.08, roughness: 0.82 });
      const flagRedMat = makeSurfaceMat('c_flag_r_m', { hex: '#EF4444', metallic: 0.1, roughness: 0.6 });
      const flagBlueMat = makeSurfaceMat('c_flag_b_m', { hex: '#38BDF8', metallic: 0.1, roughness: 0.6 });

      // Rolling Green Foothills around perimeter & meadows
      const hillSpecs: [number, number, number, number][] = [
        [-210, -300, 95, 24],
        [250, -740, 115, 28],
        [790, -640, 110, 26],
        [1090, -130, 105, 25],
        [1130, 430, 110, 28],
        [700, 800, 112, 26],
        [-100, 870, 98, 24],
        [-690, 430, 108, 26],
        [-650, -60, 96, 22],
        [130, -210, 64, 15],
        [230, 430, 56, 14],
      ];
      const hills: Mesh[] = [];
      hillSpecs.forEach(([hx, hz, rad, hh], idx) => {
        if (!isClearOfTrack(hx, hz, rad * 0.62)) return;
        const hill = MeshBuilder.CreateSphere(`c_hill_${idx}`, { diameter: rad * 2, segments: 10 }, scene);
        hill.position.set(hx, -2.5, hz);
        hill.scaling.set(1.15, hh / rad, 0.95);
        hill.material = hillMat;
        hills.push(hill);
      });
      mergeChunk('c_hills_merged', hills, structLodDist + 240);

      // Rocky Canyon Cliffs & Stone Arch framing the Alternate Canyon/Mud Route (kept safely outside road bounds)
      const canyonRocks: Mesh[] = [];
      const canyonSpots: [number, number, number][] = [];
      for (let ci = 0; ci < 18; ci++) {
        const cs = CIRCUIT_ALT_SAMPLES[Math.floor(((ci >> 1) + 0.6) * 0.1 * CIRCUIT_ALT_SAMPLES.length)];
        if (!cs) continue;
        const cside = ci % 2 === 0 ? 1 : -1;
        const coff = cs.halfWidth + 24 + (ci % 3) * 4;
        canyonSpots.push([
          cs.pos.x + cs.right.x * cside * coff,
          cs.pos.z + cs.right.z * cside * coff,
          10 + (ci % 4) * 1.2,
        ]);
      }
      canyonSpots.forEach(([rx, rz, rsz], idx) => {
        if (!isClearOfTrack(rx, rz, rsz * 1.35 + 4)) return;
        const cliff = MeshBuilder.CreatePolyhedron(`canyon_cliff_${idx}`, { type: 1, size: rsz }, scene);
        cliff.position.set(rx, rsz * 0.42 - 1.8, rz);
        cliff.scaling.set(1.15, 1.45 + (idx % 3) * 0.25, 0.95);
        cliff.rotation.y = idx * 0.9;
        cliff.material = canyonRockMat;
        canyonRocks.push(cliff);
      });
      // Natural Canyon Arch over middle of alternate road (frac ~0.48), pillars safely clear of road & grounded
      const archSample = CIRCUIT_ALT_SAMPLES[Math.floor(CIRCUIT_ALT_SAMPLES.length * 0.48)];
      if (archSample) {
        const archYaw = Math.atan2(archSample.dir.x, archSample.dir.z);
        const archNode = new TransformNode('canyon_stone_arch', scene);
        archNode.position.set(archSample.pos.x, archSample.pos.y, archSample.pos.z);
        archNode.rotation.y = archYaw;
        this.nodes.push(archNode);
        for (const sx of [-1, 1]) {
          const pillar = MeshBuilder.CreatePolyhedron(`c_arch_p_${sx}`, { type: 1, size: 3.6 }, scene);
          pillar.position.set(sx * (archSample.halfWidth + 7.2), 3.8, 0);
          pillar.scaling.set(0.65, 2.35, 0.85);
          pillar.material = canyonRockMat;
          pillar.parent = archNode;
          canyonRocks.push(pillar);
        }
        const span = MeshBuilder.CreateBox(
          'c_arch_span',
          { width: archSample.halfWidth * 2 + 16.5, height: 3.2, depth: 6.2 },
          scene,
        );
        span.position.set(0, 11.2, 0);
        span.material = canyonRockMat;
        span.parent = archNode;
        canyonRocks.push(span);
      }
      mergeChunk('c_canyon_merged', canyonRocks, structLodDist);

      // Tire Barrier Stacks & Trackside Flags along major corners (all grounded cleanly to terrain or deck shoulder)
      const flagPoles: Mesh[] = [];
      const redFlags: Mesh[] = [];
      const blueFlags: Mesh[] = [];
      const tireMeshes: Mesh[] = [];
      for (let i = 12; i < CIRCUIT_SAMPLES.length; i += 24) {
        const s = CIRCUIT_SAMPLES[i];
        const side: -1 | 1 = (i / 24) % 2 === 0 ? 1 : -1;
        if (!isForkJunctionOpen(false, i, side)) {
          const fx = s.pos.x + s.right.x * side * (s.halfWidth + 2.6);
          const fz = s.pos.z + s.right.z * side * (s.halfWidth + 2.6);
          const poleBot = -2.0;
          const poleTop = s.pos.y + 6.2;
          const poleH = poleTop - poleBot;
          const pole = MeshBuilder.CreateCylinder(`tflag_p_${i}`, { height: poleH, diameter: 0.22, tessellation: 6 }, scene);
          pole.position.set(fx, (poleBot + poleTop) * 0.5, fz);
          pole.material = postMat;
          flagPoles.push(pole);

          const banner = MeshBuilder.CreateBox(`tflag_b_${i}`, { width: 0.08, height: 1.5, depth: 2.5 }, scene);
          banner.position.set(fx, s.pos.y + 5.3, fz);
          banner.rotation.y = Math.atan2(s.dir.x, s.dir.z);
          banner.material = (i / 24) % 2 === 0 ? flagRedMat : flagBlueMat;
          ((i / 24) % 2 === 0 ? redFlags : blueFlags).push(banner);
        }

        const tireSide: -1 | 1 = -side as -1 | 1;
        if (i % 48 === 0 && !isForkJunctionOpen(false, i, tireSide)) {
          const tireLat = s.pos.y <= 0.35 ? s.halfWidth + 1.25 : s.halfWidth + 0.52;
          for (let ti = 0; ti < 3; ti++) {
            const tire = MeshBuilder.CreateTorus(
              `tstack_${i}_${ti}`,
              { diameter: 1.15, thickness: 0.42, tessellation: 10 },
              scene,
            );
            tire.position.set(
              s.pos.x + s.right.x * tireSide * tireLat,
              s.pos.y + 0.28 + ti * 0.42,
              s.pos.z + s.right.z * tireSide * tireLat,
            );
            tire.material = tireBlackMat;
            tireMeshes.push(tire);
          }
        }
      }
      mergeChunk('c_flag_poles', flagPoles, propLodDist);
      mergeChunk('c_flags_red', redFlags, propLodDist);
      mergeChunk('c_flags_blue', blueFlags, propLodDist);
      mergeChunk('c_tires_merged', tireMeshes, propLodDist);

      // Animated Wind Turbines on outer ridges
      const turbineTowers: Mesh[] = [];
      const turbinePositions: [number, number][] = [
        [-610, -260],
        [-625, 525],
        [1035, -60],
        [700, -690],
        [610, 765],
        [-80, -380],
      ];
      turbinePositions.forEach(([wx, wz], idx) => {
        if (!isClearOfTrack(wx, wz, 22)) return;
        const pole = MeshBuilder.CreateCylinder(
          `wt_tower_${idx}`,
          { height: 48, diameterTop: 1.5, diameterBottom: 3.0, tessellation: 8 },
          scene,
        );
        pole.position.set(wx, 22, wz);
        pole.material = snowMat;
        turbineTowers.push(pole);

        const rotor = new TransformNode(`wt_rotor_${idx}`, scene);
        rotor.position.set(wx, 46, wz);
        rotor.rotation.y = idx * 0.8;
        this.nodes.push(rotor);
        for (let bi = 0; bi < 3; bi++) {
          const bladePivot = new TransformNode(`wt_bp_${idx}_${bi}`, scene);
          bladePivot.rotation.z = (bi * Math.PI * 2) / 3;
          bladePivot.parent = rotor;
          const blade = MeshBuilder.CreateBox(`wt_b_${idx}_${bi}`, { width: 1.3, height: 15, depth: 0.35 }, scene);
          blade.position.y = 7.5;
          blade.material = snowMat;
          blade.parent = bladePivot;
          this.meshes.push(blade);
        }
        this.turbineRotors.push(rotor);
      });
      mergeChunk('c_wt_towers', turbineTowers, structLodDist + 240);

      // Scenic Boulders
      const rocks: [number, number][] = [];
      for (let ri = 6; ri < CIRCUIT_SAMPLES.length; ri += isLow ? 40 : 22) {
        const rs = CIRCUIT_SAMPLES[ri];
        const rside = (ri / 22) % 2 < 1 ? 1 : -1;
        const roff = rs.halfWidth + 19 + (ri % 5) * 2.5;
        rocks.push([rs.pos.x + rs.right.x * rside * roff, rs.pos.z + rs.right.z * rside * roff]);
      }
      const rockList: Mesh[] = [];
      rocks.forEach(([rx, rz], idx) => {
        if (!isClearOfTrack(rx, rz, 14)) return;
        const rock = MeshBuilder.CreatePolyhedron(`c_rock_${idx}`, { type: 1, size: 5.4 + (idx % 3) }, scene);
        rock.position.set(rx, -1.1, rz);
        rock.scaling.set(1.28, 0.92, 1.0);
        rock.material = rockMat;
        rockList.push(rock);
      });
      mergeChunk('c_rocks_merged', rockList, propLodDist);

      // Lampioni lungo il bordo pista (pali ancorati a terra + testa luminosa), uniti in 4 blocchi per culling
      {
        const nS = CIRCUIT_SAMPLES.length;
        const lampStep = isLow ? 16 : 10;
        const poleQ: Mesh[][] = [[], [], [], []];
        const headQ: Mesh[][] = [[], [], [], []];
        for (let li = 5; li < nS; li += lampStep) {
          const ls = CIRCUIT_SAMPLES[li];
          const lside: -1 | 1 = (li / lampStep) % 2 < 1 ? 1 : -1;
          if (isForkJunctionOpen(false, li, lside)) continue;
          const lo = ls.halfWidth + 2.6;
          const lx = ls.pos.x + ls.right.x * lside * lo;
          const lz = ls.pos.z + ls.right.z * lside * lo;
          const lq = Math.min(3, Math.floor((li / nS) * 4));
          const poleBot = -2.0;
          const poleTop = ls.pos.y + 7.4;
          const poleH = poleTop - poleBot;
          const pole = MeshBuilder.CreateCylinder(`lamp_pole_${li}`, { height: poleH, diameter: 0.22, tessellation: 5 }, scene);
          pole.position.set(lx, (poleBot + poleTop) * 0.5, lz);
          pole.material = postMat;
          poleQ[lq].push(pole);
          const head = MeshBuilder.CreateBox(`lamp_head_${li}`, { width: 1.5, height: 0.22, depth: 0.5 }, scene);
          head.position.set(lx - ls.right.x * lside * 0.7, ls.pos.y + 7.45, lz - ls.right.z * lside * 0.7);
          head.rotation.y = Math.atan2(ls.right.x, ls.right.z);
          head.material = tunnelGlowMat;
          headQ[lq].push(head);
        }
        for (let q = 0; q < 4; q++) {
          mergeChunk(`lamp_poles_q${q}`, poleQ[q], propLodDist);
          mergeChunk(`lamp_heads_q${q}`, headQ[q], propLodDist);
        }
      }

      // Cartelli di curva (chevron) sul lato esterno delle curve più strette, ancorati saldamente a terra
      {
        const nS = CIRCUIT_SAMPLES.length;
        const chevL = new StandardMaterial('chev_l_m', scene);
        const chevR = new StandardMaterial('chev_r_m', scene);
        const chevTexL = makeBannerSignTexture(scene, '<<<', '#F59E0B');
        const chevTexR = makeBannerSignTexture(scene, '>>>', '#F59E0B');
        this.textures.push(chevTexL, chevTexR);
        chevL.diffuseTexture = chevTexL;
        chevR.diffuseTexture = chevTexR;
        chevL.emissiveColor = new Color3(0.22, 0.22, 0.22);
        chevR.emissiveColor = new Color3(0.22, 0.22, 0.22);
        this.mats.push(chevL, chevR);
        let lastSign = -999;
        for (let ci = 8; ci < nS - 8; ci++) {
          if (ci - lastSign < 14) continue;
          const a0 = CIRCUIT_SAMPLES[ci - 6].dir;
          const a1 = CIRCUIT_SAMPLES[ci + 6].dir;
          const cross = a0.x * a1.z - a0.z * a1.x;
          const turn = Math.abs(Math.atan2(cross, a0.x * a1.x + a0.z * a1.z));
          if (turn < 0.62) continue; // solo curve > ~35°
          const cs = CIRCUIT_SAMPLES[ci];
          // lato esterno = opposto al verso di curvatura
          const outer: -1 | 1 = cross > 0 ? -1 : 1;
          if (isForkJunctionOpen(false, ci, outer)) continue;
          const co = cs.halfWidth + 4.6;
          const cx = cs.pos.x + cs.right.x * outer * co;
          const cz = cs.pos.z + cs.right.z * outer * co;
          if (!isClearOfTrack(cx, cz, 2.5)) continue;
          lastSign = ci;
          const cNode = new TransformNode(`chev_${ci}`, scene);
          cNode.position.set(cx, cs.pos.y, cz);
          cNode.rotation.y = Math.atan2(cs.dir.x, cs.dir.z);
          this.nodes.push(cNode);
          const legBot = -2.0 - cs.pos.y;
          const legTop = 2.6;
          const legH = legTop - legBot;
          for (const px of [-1.4, 1.4]) {
            const leg = MeshBuilder.CreateCylinder(`chev_leg_${ci}_${px}`, { height: legH, diameter: 0.18, tessellation: 6 }, scene);
            leg.position.set(px, (legBot + legTop) * 0.5, 0);
            leg.material = postMat;
            leg.parent = cNode;
            this.meshes.push(leg);
          }
          const chevBack = MeshBuilder.CreateBox(`chev_back_${ci}`, { width: 4.5, height: 1.18, depth: 0.1 }, scene);
          chevBack.position.set(0, 2.5, 0);
          chevBack.material = postMat;
          chevBack.parent = cNode;
          this.meshes.push(chevBack);
          for (const fd of [-1, 1] as const) {
            const q = createBannerSignQuad(`chev_q_${ci}_${fd}`, 4.4, 1.1, fd, scene);
            q.position.set(0, 2.5, fd * 0.06);
            q.material = cross > 0 ? chevL : chevR;
            q.parent = cNode;
            this.meshes.push(q);
          }
        }
      }

      // Distant Snow-Capped Alpine Mountain Ring framing the expanded 2850m horizon
      const mtnQuads: Mesh[][] = [[], [], [], []];
      const snowQuads: Mesh[][] = [[], [], [], []];
      const ringCount = 44;
      for (let m = 0; m < ringCount; m++) {
        const ang = (m / ringCount) * Math.PI * 2;
        const dist = 1080 + (m % 3) * 65;
        const mx = 220 + Math.cos(ang) * dist;
        const mz = 45 + Math.sin(ang) * dist;
        const q = Math.min(3, Math.floor((m / ringCount) * 4));
        const h = 95 + ((m * 19) % 58);
        const mtn = MeshBuilder.CreateCylinder(
          `mtn_${m}`,
          { height: h, diameterTop: 5.0, diameterBottom: 148 + (m % 3) * 28, tessellation: 6 },
          scene,
        );
        mtn.position.set(mx, h * 0.5 - 2.5, mz);
        mtn.rotation.y = ang;
        mtn.material = peakMat;
        mtnQuads[q].push(mtn);

        if (h > 106) {
          const cap = MeshBuilder.CreateCylinder(
            `mtn_snow_${m}`,
            { height: h * 0.34, diameterTop: 4.4, diameterBottom: 56, tessellation: 6 },
            scene,
          );
          cap.position.set(mx, h * 0.84 - 2.5, mz);
          cap.rotation.y = ang;
          cap.material = snowMat;
          snowQuads[q].push(cap);
        }
      }
      for (let q = 0; q < 4; q++) {
        mergeChunk(`mtn_q${q}`, mtnQuads[q]);
        mergeChunk(`mtn_snow_q${q}`, snowQuads[q]);
      }
    }

    // Thin-Instance GPU Weather Effects (multi-layer crossed rain streaks + far curtains + road splashes)
    if (weather === 'rain' || weather === 'storm') {
      const rainTex = makeRainStreakTexture(scene);
      this.textures.push(rainTex);

      // Layer 1: Close & Mid sharp crossed-card streaks
      const count = weather === 'storm' ? (isLow ? 150 : 340) : isLow ? 95 : 220;
      this.rainParticleCount = count;
      this.rainMatrices = new Float32Array(count * 16);
      this.rainSeeds = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        this.rainSeeds[i * 4 + 0] = (((i * 73) % 1000) / 1000 - 0.5) * 64;
        this.rainSeeds[i * 4 + 1] = ((i * 197) % 1000) / 1000 * 34;
        this.rainSeeds[i * 4 + 2] = (((i * 359) % 1000) / 1000 - 0.5) * 64;
        this.rainSeeds[i * 4 + 3] = 0.8 + ((i * 37) % 100) / 185;
      }
      const rm = buildCrossedRainCard('wx_rain_master', 0.14, 2.35, scene);
      const rmat = new StandardMaterial('wx_rain_mat', scene);
      rmat.diffuseTexture = rainTex;
      rmat.opacityTexture = rainTex;
      rmat.emissiveTexture = rainTex;
      rmat.useAlphaFromDiffuseTexture = true;
      rmat.diffuseColor = Color3.FromHexString('#E0F2FE');
      rmat.emissiveColor = Color3.FromHexString(weather === 'storm' ? '#BAE6FD' : '#E0F2FE');
      rmat.alpha = weather === 'storm' ? 0.72 : 0.56;
      rmat.disableLighting = true;
      rmat.backFaceCulling = false;
      rmat.disableDepthWrite = true;
      rm.material = rmat;
      rm.isPickable = false;
      rm.alwaysSelectAsActiveMesh = true;
      rm.thinInstanceSetBuffer('matrix', this.rainMatrices, 16, false);
      this.rainMaster = rm;
      this.rainMat = rmat;
      this.meshes.push(rm);
      this.mats.push(rmat);

      // Layer 2: Distant volumetric rain curtains for atmospheric depth
      if (!isLow) {
        const farCount = weather === 'storm' ? 140 : 84;
        this.rainFarCount = farCount;
        this.rainFarMatrices = new Float32Array(farCount * 16);
        this.rainFarSeeds = new Float32Array(farCount * 4);
        for (let i = 0; i < farCount; i++) {
          const ang = ((i * 137.5) % 360) * (Math.PI / 180);
          const rad = 32 + ((i * 29) % 64);
          this.rainFarSeeds[i * 4 + 0] = Math.cos(ang) * rad;
          this.rainFarSeeds[i * 4 + 1] = ((i * 211) % 1000) / 1000 * 38;
          this.rainFarSeeds[i * 4 + 2] = Math.sin(ang) * rad;
          this.rainFarSeeds[i * 4 + 3] = 0.72 + ((i * 41) % 100) / 220;
        }
        const rfm = buildCrossedRainCard('wx_rain_far_master', 0.78, 7.6, scene);
        const rfmat = new StandardMaterial('wx_rain_far_mat', scene);
        rfmat.diffuseTexture = rainTex;
        rfmat.opacityTexture = rainTex;
        rfmat.emissiveTexture = rainTex;
        rfmat.useAlphaFromDiffuseTexture = true;
        rfmat.diffuseColor = Color3.FromHexString('#CBD5E1');
        rfmat.emissiveColor = Color3.FromHexString(weather === 'storm' ? '#94A3B8' : '#BAE6FD');
        rfmat.alpha = weather === 'storm' ? 0.24 : 0.16;
        rfmat.disableLighting = true;
        rfmat.backFaceCulling = false;
        rfmat.disableDepthWrite = true;
        rfm.material = rfmat;
        rfm.isPickable = false;
        rfm.alwaysSelectAsActiveMesh = true;
        rfm.thinInstanceSetBuffer('matrix', this.rainFarMatrices, 16, false);
        this.rainFarMaster = rfm;
        this.rainFarMat = rfmat;
        this.meshes.push(rfm);
        this.mats.push(rfmat);

        // Layer 3: Wet road & terrain splash ripples
        const splashTex = makeSplashRippleTexture(scene);
        this.textures.push(splashTex);
        const splashCount = weather === 'storm' ? 92 : 56;
        this.splashCount = splashCount;
        this.splashMatrices = new Float32Array(splashCount * 16);
        this.splashData = new Float32Array(splashCount * 7);
        for (let i = 0; i < splashCount; i++) {
          this.splashData[i * 7 + 0] = 0;
          this.splashData[i * 7 + 1] = -999; // hidden until first cycle spawn
          this.splashData[i * 7 + 2] = 0;
          this.splashData[i * 7 + 3] = -1;
          this.splashData[i * 7 + 4] = (((i * 89) % 1000) / 1000 - 0.5) * 62;
          this.splashData[i * 7 + 5] = (((i * 313) % 1000) / 1000 - 0.5) * 62;
          this.splashData[i * 7 + 6] = 1.9 + ((i * 53) % 100) / 85;
        }
        const spm = MeshBuilder.CreatePlane('wx_splash_master', { size: 0.95 }, scene);
        spm.rotation.x = Math.PI * 0.5;
        spm.bakeCurrentTransformIntoVertices();
        const spmat = new StandardMaterial('wx_splash_mat', scene);
        spmat.diffuseTexture = splashTex;
        spmat.opacityTexture = splashTex;
        spmat.emissiveTexture = splashTex;
        spmat.useAlphaFromDiffuseTexture = true;
        spmat.diffuseColor = Color3.FromHexString('#E0F2FE');
        spmat.emissiveColor = Color3.FromHexString('#BAE6FD');
        spmat.alpha = weather === 'storm' ? 0.58 : 0.44;
        spmat.disableLighting = true;
        spmat.backFaceCulling = false;
        spmat.disableDepthWrite = true;
        spm.material = spmat;
        spm.isPickable = false;
        spm.alwaysSelectAsActiveMesh = true;
        spm.thinInstanceSetBuffer('matrix', this.splashMatrices, 16, false);
        this.splashMaster = spm;
        this.splashMat = spmat;
        this.meshes.push(spm);
        this.mats.push(spmat);
      }
    } else if (weather === 'windy') {
      const count = isLow ? 28 : 68;
      this.windParticleCount = count;
      this.windMatrices = new Float32Array(count * 16);
      this.windSeeds = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        this.windSeeds[i * 4 + 0] = (((i * 113) % 1000) / 1000 - 0.5) * 96;
        this.windSeeds[i * 4 + 1] = ((i * 223) % 1000) / 1000 * 24;
        this.windSeeds[i * 4 + 2] = (((i * 409) % 1000) / 1000 - 0.5) * 96;
        this.windSeeds[i * 4 + 3] = 0.85 + ((i * 43) % 100) / 200;
      }
      const wm = MeshBuilder.CreateBox('wx_wind_master', { width: 4.2, height: 0.07, depth: 0.07 }, scene);
      const wmat = new StandardMaterial('wx_wind_mat', scene);
      wmat.diffuseColor = Color3.FromHexString('#F8FAFC');
      wmat.emissiveColor = Color3.FromHexString('#E2E8F0');
      wmat.alpha = 0.28;
      wmat.disableLighting = true;
      wm.material = wmat;
      wm.isPickable = false;
      wm.alwaysSelectAsActiveMesh = true;
      wm.thinInstanceSetBuffer('matrix', this.windMatrices, 16, false);
      this.windMaster = wm;
      this.windMat = wmat;
      this.meshes.push(wm);
      this.mats.push(wmat);
    }

    for (const m of this.meshes) {
      m.isPickable = false;
    }
    for (const sm of staticFreezeMats) {
      sm.freeze();
    }

    // 9. Shared Materials for 3D Powerup Pickups, Homing Missiles, Bombs, Lightning & Shockwaves
    const makeGlowMat = (name: string, diffuseHex: string, emissiveHex: string, alpha = 1, disableLighting = false) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = Color3.FromHexString(diffuseHex);
      m.emissiveColor = Color3.FromHexString(emissiveHex);
      if (alpha < 1) m.alpha = alpha;
      if (disableLighting) m.disableLighting = true;
      this.mats.push(m);
      return m;
    };

    this.pickupRingMats = {
      homing_missile: makeGlowMat('pu_r_hm', '#EF4444', '#DC2626', 1, true),
      bomb: makeGlowMat('pu_r_bm', '#F97316', '#EA580C', 1, true),
      lightning: makeGlowMat('pu_r_lt', '#FACC15', '#EAB308', 1, true),
      turbo: makeGlowMat('pu_r_tb', '#38BDF8', '#0284C7', 1, true),
      shockwave: makeGlowMat('pu_r_sw', '#A855F7', '#7E22CE', 1, true),
      wrench: makeGlowMat('pu_r_wr', '#4ADE80', '#16A34A', 1, true),
      shield: makeGlowMat('pu_r_sh', '#22D3EE', '#0891B2', 1, true),
    };

    this.pickupBodyMats = {
      red: makeGlowMat('pu_b_red', '#EF4444', '#991B1B'),
      white: makeGlowMat('pu_b_white', '#F8FAFC', '#64748B'),
      dark: makeGlowMat('pu_b_dark', '#1E293B', '#0F172A'),
      orange: makeGlowMat('pu_b_orange', '#F97316', '#EA580C', 1, true),
      yellow: makeGlowMat('pu_b_yellow', '#FEF08A', '#EAB308', 1, true),
      cyan: makeGlowMat('pu_b_cyan', '#38BDF8', '#0284C7'),
      purple: makeGlowMat('pu_b_purple', '#A855F7', '#6B21A8'),
      green: makeGlowMat('pu_b_green', '#22C55E', '#15803D'),
      teal: makeGlowMat('pu_b_teal', '#06B6D4', '#0E7490', 0.92),
    };

    this.homingMat = makeGlowMat('pool_homing_m', '#EF4444', '#B91C1C');
    this.rocketFinMat = makeGlowMat('pool_rfin_m', '#F8FAFC', '#94A3B8');
    this.rocketFlameMat = makeGlowMat('pool_rflm_m', '#38BDF8', '#FACC15', 1, true);

    this.bombBodyMat = makeGlowMat('pool_bomb_m', '#1E293B', '#0F172A');
    this.bombFuseMat = makeGlowMat('pool_bfuse_m', '#FACC15', '#D97706');
    this.bombBeaconMat = makeGlowMat('pool_bbeacon_m', '#EF4444', '#FF2222', 1, true);

    this.warnMat = makeGlowMat('pool_warn_m', '#FACC15', '#EF4444', 0.42, true);
    this.warnRingMat = makeGlowMat('pool_warn_ring_m', '#FEF08A', '#EF4444', 1, true);
    this.boltMat = makeGlowMat('pool_bolt_m', '#FEF08A', '#38BDF8', 1, true);
    this.shockMat = makeGlowMat('pool_shock_m', '#8B5CF6', '#38BDF8', 0.84, true);
    this.shockDiscMat = makeGlowMat('pool_shock_disc_m', '#38BDF8', '#6366F1', 0.3, true);

    const confettiHexes = ['#FACC15', '#38BDF8', '#EF4444', '#22C55E', '#EC4899', '#A855F7'];
    this.confettiMats = confettiHexes.map((hex, ci) =>
      makeGlowMat(`fin_conf_m_${ci}`, hex, hex, 1, true),
    );
    const smokeHexes = ['#22C55E', '#38BDF8', '#FACC15', '#F97316', '#EC4899', '#A855F7'];
    this.smokePlumeMats = smokeHexes.map((hex, si) =>
      makeGlowMat(`fin_smoke_m_${si}`, hex, hex, 0.56, true),
    );
    } finally {
      scene.blockMaterialDirtyMechanism = prevBlockDirty;
    }
  }

  public triggerFinishCelebration(rank = 1): void {
    const scene = this.sceneRef;
    if (!scene || scene.isDisposed) return;

    this.finishFlashTimer = Math.max(this.finishFlashTimer, 2.8);
    const fin = CIRCUIT_SAMPLES[CIRCUIT_FINISH_SAMPLE_IDX];
    const confettiCount = this.lowQualityMode ? 18 : 38;
    const smokeCount = this.lowQualityMode ? 8 : 16;

    for (let i = 0; i < confettiCount; i++) {
      const mat = this.confettiMats[(i + rank) % Math.max(1, this.confettiMats.length)];
      if (!mat) continue;
      const side = i % 2 === 0 ? 1 : -1;
      const spread = (Math.random() - 0.5) * fin.halfWidth * 1.65;
      const fwdSpread = (Math.random() - 0.3) * 8;
      const mesh = MeshBuilder.CreateBox(
        `fin_conf_${Math.random().toString(36).slice(2, 7)}`,
        { width: 0.34, height: 0.05, depth: 0.52 },
        scene,
      );
      mesh.position.set(
        fin.pos.x + fin.right.x * spread + fin.dir.x * fwdSpread,
        fin.pos.y + 5.8 + Math.random() * 2.5,
        fin.pos.z + fin.right.z * spread + fin.dir.z * fwdSpread,
      );
      mesh.material = mat;
      mesh.isPickable = false;
      this.finishConfetti.push({
        mesh,
        vx: fin.right.x * side * (1.5 + Math.random() * 5.2) + (Math.random() - 0.5) * 4,
        vy: 5.5 + Math.random() * 7.5,
        vz: fin.right.z * side * (1.5 + Math.random() * 5.2) + fin.dir.z * (Math.random() * 4),
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        life: 0,
        maxLife: 2.3 + Math.random() * 1.1,
      });
    }

    for (let i = 0; i < smokeCount; i++) {
      const mat = this.smokePlumeMats[(i + rank) % Math.max(1, this.smokePlumeMats.length)];
      if (!mat) continue;
      const side = i % 2 === 0 ? -1 : 1;
      const baseLat = side * (fin.halfWidth + 0.65);
      const fwd = ((i % 4) - 1.5) * 2.1;
      const mesh = MeshBuilder.CreateSphere(
        `fin_smk_${Math.random().toString(36).slice(2, 7)}`,
        { diameter: 1.1, segments: 6 },
        scene,
      );
      mesh.position.set(
        fin.pos.x + fin.right.x * baseLat + fin.dir.x * fwd,
        fin.pos.y + 0.6 + (i % 3) * 0.4,
        fin.pos.z + fin.right.z * baseLat + fin.dir.z * fwd,
      );
      mesh.material = mat;
      mesh.isPickable = false;
      this.finishSmokes.push({
        mesh,
        vy: 3.4 + Math.random() * 2.8,
        driftX: -side * fin.right.x * (0.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 1.2,
        driftZ: -side * fin.right.z * (0.8 + Math.random() * 1.4) + fin.dir.z * (0.6 + Math.random() * 1.2),
        life: 0,
        maxLife: 1.8 + Math.random() * 0.9,
      });
    }
  }

  private createPowerupModels(id: string, parent: TransformNode, scene: Scene): Record<CarPowerupKind, TransformNode> {
    const bm = this.pickupBodyMats;
    const makeGroup = (kind: CarPowerupKind) => {
      const g = new TransformNode(`pu_${id}_${kind}`, scene);
      g.parent = parent;
      g.setEnabled(false);
      return g;
    };

    // 1. Homing Missile
    const hm = makeGroup('homing_missile');
    const hmTilt = new TransformNode(`pu_${id}_hm_t`, scene);
    hmTilt.parent = hm;
    hmTilt.rotation.x = -0.35;
    const hmBody = MeshBuilder.CreateCylinder(`pu_${id}_hmb`, { height: 1.05, diameter: 0.36, tessellation: 10 }, scene);
    hmBody.rotation.x = Math.PI / 2;
    hmBody.material = bm.red;
    hmBody.parent = hmTilt;
    const hmNose = MeshBuilder.CreateCylinder(`pu_${id}_hmn`, { height: 0.48, diameterTop: 0.02, diameterBottom: 0.38, tessellation: 10 }, scene);
    hmNose.rotation.x = Math.PI / 2;
    hmNose.position.z = 0.74;
    hmNose.material = bm.white;
    hmNose.parent = hmTilt;
    for (let fi = 0; fi < 4; fi++) {
      const fin = MeshBuilder.CreateBox(`pu_${id}_hmf_${fi}`, { width: 0.06, height: 0.36, depth: 0.32 }, scene);
      const ang = (fi * Math.PI) / 2;
      fin.position.set(Math.sin(ang) * 0.2, Math.cos(ang) * 0.2, -0.36);
      fin.rotation.z = -ang;
      fin.material = bm.white;
      fin.parent = hmTilt;
    }

    // 2. Bomb
    const bmGrp = makeGroup('bomb');
    const bmSphere = MeshBuilder.CreateSphere(`pu_${id}_bms`, { diameter: 0.96, segments: 12 }, scene);
    bmSphere.material = bm.dark;
    bmSphere.parent = bmGrp;
    const bmCap = MeshBuilder.CreateCylinder(`pu_${id}_bmc`, { height: 0.2, diameter: 0.34, tessellation: 10 }, scene);
    bmCap.position.y = 0.46;
    bmCap.material = bm.yellow;
    bmCap.parent = bmGrp;
    const bmFuse = MeshBuilder.CreateCylinder(`pu_${id}_bmf`, { height: 0.34, diameter: 0.09, tessellation: 6 }, scene);
    bmFuse.position.set(0.08, 0.64, 0);
    bmFuse.rotation.z = -0.35;
    bmFuse.material = bm.white;
    bmFuse.parent = bmGrp;
    const bmSpark = MeshBuilder.CreateSphere(`pu_${id}_bmsp`, { diameter: 0.26, segments: 8 }, scene);
    bmSpark.position.set(0.16, 0.8, 0);
    bmSpark.material = bm.orange;
    bmSpark.parent = bmGrp;

    // 3. Lightning
    const ltGrp = makeGroup('lightning');
    const ltSegs = [
      { y: 0.44, x: 0.14, rz: 0.45, h: 0.62 },
      { y: 0.0, x: 0.0, rz: -0.58, h: 0.62 },
      { y: -0.44, x: -0.14, rz: 0.45, h: 0.62 },
    ];
    ltSegs.forEach((sg, si) => {
      const bar = MeshBuilder.CreateBox(`pu_${id}_lt_${si}`, { width: 0.24, height: sg.h, depth: 0.22 }, scene);
      bar.position.set(sg.x, sg.y, 0);
      bar.rotation.z = sg.rz;
      bar.material = bm.yellow;
      bar.parent = ltGrp;
    });

    // 4. Turbo
    const tbGrp = makeGroup('turbo');
    const tbTilt = new TransformNode(`pu_${id}_tb_t`, scene);
    tbTilt.parent = tbGrp;
    tbTilt.rotation.z = 0.25;
    for (const sx of [-0.22, 0.22]) {
      const tank = MeshBuilder.CreateCylinder(`pu_${id}_tbt_${sx}`, { height: 0.92, diameter: 0.34, tessellation: 10 }, scene);
      tank.position.x = sx;
      tank.material = bm.cyan;
      tank.parent = tbTilt;
      const cap = MeshBuilder.CreateCylinder(`pu_${id}_tbc_${sx}`, { height: 0.22, diameterTop: 0.12, diameterBottom: 0.32, tessellation: 10 }, scene);
      cap.position.set(sx, 0.56, 0);
      cap.material = bm.white;
      cap.parent = tbTilt;
    }

    // 5. Shockwave
    const swGrp = makeGroup('shockwave');
    const swCore = MeshBuilder.CreateSphere(`pu_${id}_swc`, { diameter: 0.55, segments: 10 }, scene);
    swCore.material = bm.cyan;
    swCore.parent = swGrp;
    const swRing1 = MeshBuilder.CreateTorus(`pu_${id}_swr1`, { diameter: 1.05, thickness: 0.12, tessellation: 16 }, scene);
    swRing1.rotation.x = Math.PI / 3;
    swRing1.material = bm.purple;
    swRing1.parent = swGrp;
    const swRing2 = MeshBuilder.CreateTorus(`pu_${id}_swr2`, { diameter: 1.05, thickness: 0.12, tessellation: 16 }, scene);
    swRing2.rotation.y = Math.PI / 3;
    swRing2.rotation.z = Math.PI / 4;
    swRing2.material = bm.cyan;
    swRing2.parent = swGrp;

    // 6. Wrench
    const wrGrp = makeGroup('wrench');
    const wrTilt = new TransformNode(`pu_${id}_wr_t`, scene);
    wrTilt.parent = wrGrp;
    wrTilt.rotation.z = -0.5;
    const wrHandle = MeshBuilder.CreateBox(`pu_${id}_wrh`, { width: 0.24, height: 1.05, depth: 0.16 }, scene);
    wrHandle.position.y = -0.1;
    wrHandle.material = bm.green;
    wrHandle.parent = wrTilt;
    const wrHead = MeshBuilder.CreateTorus(`pu_${id}_wro`, { diameter: 0.58, thickness: 0.16, tessellation: 12 }, scene);
    wrHead.position.y = 0.52;
    wrHead.material = bm.white;
    wrHead.parent = wrTilt;

    // 7. Shield
    const shGrp = makeGroup('shield');
    const shMain = MeshBuilder.CreateCylinder(`pu_${id}_shm`, { height: 0.22, diameterTop: 1.05, diameterBottom: 0.35, tessellation: 6 }, scene);
    shMain.rotation.x = Math.PI / 2;
    shMain.scaling.set(0.95, 1.0, 1.15);
    shMain.material = bm.teal;
    shMain.parent = shGrp;
    const shCore = MeshBuilder.CreateSphere(`pu_${id}_shc`, { diameter: 0.48, segments: 8 }, scene);
    shCore.scaling.set(1, 1, 0.55);
    shCore.material = bm.white;
    shCore.parent = shGrp;

    return {
      homing_missile: hm,
      bomb: bmGrp,
      lightning: ltGrp,
      turbo: tbGrp,
      shockwave: swGrp,
      wrench: wrGrp,
      shield: shGrp,
    };
  }

  public prebuildPowerupPool(itemBoxes: CarChaosMatchState['itemBoxes']): void {
    const scene = this.sceneRef;
    if (!scene || scene.isDisposed || !itemBoxes || itemBoxes.length === 0) return;
    for (const box of itemBoxes) {
      if (this.itemBoxPool.has(box.id)) continue;
      const root = new TransformNode(`ibox_root_${box.id}`, scene);
      const spinner = new TransformNode(`ibox_spin_${box.id}`, scene);
      spinner.parent = root;
      const ring = MeshBuilder.CreateTorus(
        `ibox_ring_${box.id}`,
        { diameter: 2.1, thickness: 0.1, tessellation: this.lowQualityMode ? 12 : 18 },
        scene,
      );
      ring.parent = root;
      const models = this.createPowerupModels(box.id, spinner, scene);
      this.itemBoxPool.set(box.id, { root, spinner, ring, models });
    }
  }

  public updateDynamicCircuitState(
    carChaos: CarChaosMatchState | undefined,
    elapsed: number,
    countdownSec = 0,
    cameraPos?: Vector3,
  ): void {
    const scene = this.sceneRef;
    if (!scene || scene.isDisposed) return;

    const dt =
      this.lastDynamicElapsed > 0
        ? Math.min(0.06, Math.max(0.004, elapsed - this.lastDynamicElapsed))
        : 0.016;
    this.lastDynamicElapsed = elapsed;

    if (this.boostTexRef) {
      this.boostTexRef.vOffset = -((elapsed * 1.85) % 1);
    }

    const turbineSpeed = this.activeWeather === 'windy' || this.activeWeather === 'storm' ? 2.65 : 0.9;
    for (const rotor of this.turbineRotors) {
      rotor.rotation.z = elapsed * turbineSpeed;
    }

    // Storm thunder lightning flash bursts (realistic double-flicker + rain glint)
    if (this.activeWeather === 'storm') {
      if (elapsed >= this.nextStormFlashAt) {
        this.stormFlashStrength = 1.0;
        this.nextStormFlashAt = elapsed + 5.2 + Math.random() * 5.8;
      }
      if (this.stormFlashStrength > 0.005) {
        this.stormFlashStrength *= Math.exp(-7.2 * dt);
        const flicker =
          this.stormFlashStrength > 0.35 && this.stormFlashStrength < 0.62
            ? this.stormFlashStrength * 0.42
            : this.stormFlashStrength;
        scene.clearColor.set(
          Math.min(1, this.baseClearColor.r + flicker * 0.58),
          Math.min(1, this.baseClearColor.g + flicker * 0.65),
          Math.min(1, this.baseClearColor.b + flicker * 0.78),
          1,
        );
        const kl = scene.getLightByName('sun_key') as DirectionalLight | null;
        if (kl) kl.intensity = this.baseKeyIntensity + flicker * 3.1;
        const hl = scene.getLightByName('sky_hemi') as HemisphericLight | null;
        if (hl) hl.intensity = this.baseHemiIntensity + flicker * 1.35;
        if (this.rainMat) {
          this.rainMat.emissiveColor.set(0.73 + flicker * 0.27, 0.90 + flicker * 0.1, 0.99);
        }
      } else if (this.stormFlashStrength > 0) {
        this.stormFlashStrength = 0;
        scene.clearColor.copyFrom(this.baseClearColor);
        const kl = scene.getLightByName('sun_key') as DirectionalLight | null;
        if (kl) kl.intensity = this.baseKeyIntensity;
        const hl = scene.getLightByName('sky_hemi') as HemisphericLight | null;
        if (hl) hl.intensity = this.baseHemiIntensity;
        if (this.rainMat) {
          this.rainMat.emissiveColor = Color3.FromHexString('#BAE6FD');
        }
      }
    }

    // Update thin-instance GPU multi-layer weather drops, curtains & ground splashes around camera
    if (this.rainMaster && this.rainMatrices && this.rainSeeds && cameraPos) {
      const boxW = 64;
      const boxH = 34;
      const fallSpeed = this.activeWeather === 'storm' ? 52 : 39;
      const windGust = this.activeWeather === 'storm' ? 14 + Math.sin(elapsed * 0.7) * 4.5 : 4.2 + Math.sin(elapsed * 0.5) * 1.5;
      const tilt = this.activeWeather === 'storm' ? -0.25 : -0.095;
      const c2 = Math.cos(tilt);
      const s2z = Math.sin(tilt);
      for (let i = 0; i < this.rainParticleCount; i++) {
        const s0 = this.rainSeeds[i * 4 + 0];
        const s1 = this.rainSeeds[i * 4 + 1];
        const s2 = this.rainSeeds[i * 4 + 2];
        const spd = this.rainSeeds[i * 4 + 3];
        const rx = cameraPos.x + ((((s0 + elapsed * windGust * spd) % boxW) + boxW) % boxW) - boxW * 0.5;
        const ry = cameraPos.y - 5 + ((((s1 - elapsed * fallSpeed * spd) % boxH) + boxH) % boxH);
        const rz = cameraPos.z + ((((s2 + elapsed * windGust * 0.25 * spd) % boxW) + boxW) % boxW) - boxW * 0.5;
        const lenScale = 0.8 + (i % 5) * 0.14;
        const wScale = 0.82 + (i % 3) * 0.18;
        const off = i * 16;
        this.rainMatrices[off + 0] = c2 * wScale;
        this.rainMatrices[off + 1] = s2z * wScale;
        this.rainMatrices[off + 2] = 0;
        this.rainMatrices[off + 3] = 0;
        this.rainMatrices[off + 4] = -s2z * lenScale;
        this.rainMatrices[off + 5] = c2 * lenScale;
        this.rainMatrices[off + 6] = 0;
        this.rainMatrices[off + 7] = 0;
        this.rainMatrices[off + 8] = 0;
        this.rainMatrices[off + 9] = 0;
        this.rainMatrices[off + 10] = wScale;
        this.rainMatrices[off + 11] = 0;
        this.rainMatrices[off + 12] = rx;
        this.rainMatrices[off + 13] = ry;
        this.rainMatrices[off + 14] = rz;
        this.rainMatrices[off + 15] = 1;
      }
      this.rainMaster.thinInstanceBufferUpdated('matrix');

      if (this.rainFarMaster && this.rainFarMatrices && this.rainFarSeeds) {
        const farFall = this.activeWeather === 'storm' ? 32 : 23;
        for (let i = 0; i < this.rainFarCount; i++) {
          const s0 = this.rainFarSeeds[i * 4 + 0];
          const s1 = this.rainFarSeeds[i * 4 + 1];
          const s2 = this.rainFarSeeds[i * 4 + 2];
          const spd = this.rainFarSeeds[i * 4 + 3];
          const rx = cameraPos.x + s0 + Math.sin(elapsed * 0.9 + i) * 2.2;
          const ry = cameraPos.y - 4 + ((((s1 - elapsed * farFall * spd) % 38) + 38) % 38);
          const rz = cameraPos.z + s2;
          const off = i * 16;
          this.rainFarMatrices[off + 0] = c2;
          this.rainFarMatrices[off + 1] = s2z;
          this.rainFarMatrices[off + 2] = 0;
          this.rainFarMatrices[off + 3] = 0;
          this.rainFarMatrices[off + 4] = -s2z;
          this.rainFarMatrices[off + 5] = c2;
          this.rainFarMatrices[off + 6] = 0;
          this.rainFarMatrices[off + 7] = 0;
          this.rainFarMatrices[off + 8] = 0;
          this.rainFarMatrices[off + 9] = 0;
          this.rainFarMatrices[off + 10] = 1;
          this.rainFarMatrices[off + 11] = 0;
          this.rainFarMatrices[off + 12] = rx;
          this.rainFarMatrices[off + 13] = ry;
          this.rainFarMatrices[off + 14] = rz;
          this.rainFarMatrices[off + 15] = 1;
        }
        this.rainFarMaster.thinInstanceBufferUpdated('matrix');
      }

      if (this.splashMaster && this.splashMatrices && this.splashData) {
        let splashSpawns = 0;
        for (let i = 0; i < this.splashCount; i++) {
          const b = i * 7;
          const spd = this.splashData[b + 6];
          const phaseRaw = elapsed * spd + i * 0.37;
          const cycle = Math.floor(phaseRaw);
          const frac = phaseRaw - cycle;
          if (cycle !== this.splashData[b + 3] && splashSpawns < 4) {
            this.splashData[b + 3] = cycle;
            splashSpawns++;
            const jx = ((Math.sin(cycle * 12.9898 + i * 78.233) * 43758.5453) % 1 + 1) % 1;
            const jz = ((Math.sin(cycle * 93.9898 + i * 19.133) * 24634.6345) % 1 + 1) % 1;
            const sx = cameraPos.x + (jx - 0.5) * 58;
            const sz = cameraPos.z + (jz - 0.5) * 58;
            const proj = projectToCircuit(sx, sz, false, this.lastSplashHint);
            this.lastSplashHint = proj.sample.idx;
            const onRoad = proj.absLateral <= proj.halfWidth + 2.5;
            this.splashData[b + 0] = sx;
            this.splashData[b + 1] = onRoad ? proj.groundY + 0.08 : -1.72;
            this.splashData[b + 2] = sz;
          }
          const hasSpawned = this.splashData[b + 3] >= 0;
          const scale = !hasSpawned
            ? 0.0001
            : (0.22 + frac * 0.92) * (frac < 0.78 ? 1 : Math.max(0.01, (1 - frac) / 0.22));
          const off = i * 16;
          this.splashMatrices[off + 0] = scale;
          this.splashMatrices[off + 1] = 0;
          this.splashMatrices[off + 2] = 0;
          this.splashMatrices[off + 3] = 0;
          this.splashMatrices[off + 4] = 0;
          this.splashMatrices[off + 5] = 1;
          this.splashMatrices[off + 6] = 0;
          this.splashMatrices[off + 7] = 0;
          this.splashMatrices[off + 8] = 0;
          this.splashMatrices[off + 9] = 0;
          this.splashMatrices[off + 10] = scale;
          this.splashMatrices[off + 11] = 0;
          this.splashMatrices[off + 12] = this.splashData[b + 0];
          this.splashMatrices[off + 13] = this.splashData[b + 1];
          this.splashMatrices[off + 14] = this.splashData[b + 2];
          this.splashMatrices[off + 15] = 1;
        }
        this.splashMaster.thinInstanceBufferUpdated('matrix');
      }
    }

    if (this.windMaster && this.windMatrices && this.windSeeds && cameraPos) {
      const boxW = 96;
      const windSpeed = 48;
      for (let i = 0; i < this.windParticleCount; i++) {
        const s0 = this.windSeeds[i * 4 + 0];
        const s1 = this.windSeeds[i * 4 + 1];
        const s2 = this.windSeeds[i * 4 + 2];
        const spd = this.windSeeds[i * 4 + 3];
        const wx = cameraPos.x + ((((s0 + elapsed * windSpeed * spd) % boxW) + boxW) % boxW) - boxW * 0.5;
        const wy = cameraPos.y - 2 + s1 * 0.75 + Math.sin(elapsed * 4 + i) * 0.6;
        const wz = cameraPos.z + s2;
        const off = i * 16;
        this.windMatrices[off + 0] = spd;
        this.windMatrices[off + 1] = 0;
        this.windMatrices[off + 2] = 0;
        this.windMatrices[off + 3] = 0;
        this.windMatrices[off + 4] = 0;
        this.windMatrices[off + 5] = 1;
        this.windMatrices[off + 6] = 0;
        this.windMatrices[off + 7] = 0;
        this.windMatrices[off + 8] = 0;
        this.windMatrices[off + 9] = 0;
        this.windMatrices[off + 10] = 1;
        this.windMatrices[off + 11] = 0;
        this.windMatrices[off + 12] = wx;
        this.windMatrices[off + 13] = wy;
        this.windMatrices[off + 14] = wz;
        this.windMatrices[off + 15] = 1;
      }
      this.windMaster.thinInstanceBufferUpdated('matrix');
    }

    if (this.finishFlashTimer > 0) {
      this.finishFlashTimer = Math.max(0, this.finishFlashTimer - dt);
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 22);
      if (this.finishFlashMat) {
        this.finishFlashMat.alpha = 0.12 + pulse * 0.24;
      }
      for (let bi = 0; bi < this.finishFlashBeams.length; bi++) {
        const beam = this.finishFlashBeams[bi];
        if (!beam.isEnabled()) beam.setEnabled(true);
        beam.rotation.z = (bi === 0 ? -1 : 1) * (0.34 + Math.sin(elapsed * 5 + bi * 2) * 0.22);
      }
    } else {
      for (const beam of this.finishFlashBeams) {
        if (beam.isEnabled()) beam.setEnabled(false);
      }
    }

    if (this.gantryLightMeshes.length > 0 && this.gantryRedMat && this.gantryGreenMat) {
      for (let li = 0; li < this.gantryLightMeshes.length; li++) {
        const bulb = this.gantryLightMeshes[li];
        const strobe = this.finishFlashTimer > 0 && ((Math.floor(elapsed * 12) + li) % 2 === 0);
        const targetMat = countdownSec > 0 ? this.gantryRedMat : strobe ? this.gantryRedMat : this.gantryGreenMat;
        if (bulb.material !== targetMat) bulb.material = targetMat;
      }
    }

    for (let i = this.finishConfetti.length - 1; i >= 0; i--) {
      const c = this.finishConfetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        if (!c.mesh.isDisposed()) c.mesh.dispose();
        this.finishConfetti.splice(i, 1);
        continue;
      }
      c.vy -= 10.5 * dt;
      c.vx *= 1 - 0.9 * dt;
      c.vz *= 1 - 0.9 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += c.rx * dt;
      c.mesh.rotation.y += c.ry * dt;
      const fade = c.life > c.maxLife * 0.72 ? Math.max(0.05, 1 - (c.life - c.maxLife * 0.72) / (c.maxLife * 0.28)) : 1;
      c.mesh.scaling.setAll(fade);
    }

    for (let i = this.finishSmokes.length - 1; i >= 0; i--) {
      const s = this.finishSmokes[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        if (!s.mesh.isDisposed()) s.mesh.dispose();
        this.finishSmokes.splice(i, 1);
        continue;
      }
      const p = s.life / s.maxLife;
      s.mesh.position.x += s.driftX * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.driftZ * dt;
      const sc = p < 0.7 ? 0.7 + p * 3.8 : Math.max(0.05, 3.36 * (1 - (p - 0.7) / 0.3));
      s.mesh.scaling.setAll(sc);
    }

    if (!carChaos) return;

    // 1. Visible 3D Powerup Pickups (exact powerup model spinning over glowing halo ring)
    if (carChaos.itemBoxes.length > 0) {
      for (const box of carChaos.itemBoxes) {
        let entry = this.itemBoxPool.get(box.id);
        if (!entry) {
          const root = new TransformNode(`ibox_root_${box.id}`, scene);
          const spinner = new TransformNode(`ibox_spin_${box.id}`, scene);
          spinner.parent = root;
          const ring = MeshBuilder.CreateTorus(
            `ibox_ring_${box.id}`,
            { diameter: 2.1, thickness: 0.1, tessellation: this.lowQualityMode ? 12 : 18 },
            scene,
          );
          ring.parent = root;
          const models = this.createPowerupModels(box.id, spinner, scene);
          entry = { root, spinner, ring, models };
          this.itemBoxPool.set(box.id, entry);
        }
        entry.root.setEnabled(box.active);
        if (!box.active) continue;

        for (let ki = 0; ki < POWERUP_KINDS.length; ki++) {
          const k = POWERUP_KINDS[ki];
          const shouldShow = k === box.kind;
          if (entry.models[k].isEnabled() !== shouldShow) {
            entry.models[k].setEnabled(shouldShow);
          }
        }
        const rMat = this.pickupRingMats[box.kind];
        if (rMat && entry.ring.material !== rMat) {
          entry.ring.material = rMat;
        }

        entry.root.position.set(
          box.pos.x,
          box.pos.y + Math.sin(elapsed * 3.4 + box.pos.x * 0.4) * 0.22,
          box.pos.z,
        );
        entry.spinner.rotation.y = elapsed * 2.4;
        entry.spinner.rotation.z = Math.sin(elapsed * 1.9 + box.pos.z) * 0.14;
        entry.ring.rotation.y = -elapsed * 2.8;
        entry.ring.rotation.z = elapsed * 1.5;
      }
    }

    // 2. Pooled Multi-Part Homing Missiles
    if (carChaos.projectiles.length > 0 || this.projectilePool.size > 0) {
      const activeProjIds = new Set(carChaos.projectiles.map((p) => p.id));
      for (const [id, pv] of this.projectilePool.entries()) {
        if (!activeProjIds.has(id)) {
          pv.root.setEnabled(false);
          this.projectilePool.delete(id);
          this.freeHomingProjectiles.push(pv);
        }
      }
    }
    for (const p of carChaos.projectiles) {
      let pv = this.projectilePool.get(p.id);
      if (!pv) {
        pv = this.freeHomingProjectiles.pop();
        if (!pv) {
          const uid = `pool_hm_${Math.random().toString(36).slice(2, 7)}`;
          const root = new TransformNode(`proj_root_${uid}`, scene);

          const body = MeshBuilder.CreateCylinder(
            `proj_body_${uid}`,
            { height: 1.2, diameter: 0.36, tessellation: 10 },
            scene,
          );
          body.rotation.x = Math.PI / 2;
          body.material = this.homingMat;
          body.parent = root;

          const nose = MeshBuilder.CreateCylinder(
            `proj_nose_${uid}`,
            { height: 0.58, diameterTop: 0.02, diameterBottom: 0.38, tessellation: 10 },
            scene,
          );
          nose.rotation.x = Math.PI / 2;
          nose.position.z = 0.86;
          nose.material = this.rocketFinMat;
          nose.parent = root;

          for (let fi = 0; fi < 4; fi++) {
            const fin = MeshBuilder.CreateBox(
              `proj_fin_${uid}_${fi}`,
              { width: 0.05, height: 0.36, depth: 0.4 },
              scene,
            );
            const ang = (fi * Math.PI) / 2;
            fin.position.set(Math.sin(ang) * 0.22, Math.cos(ang) * 0.22, -0.42);
            fin.rotation.z = -ang;
            fin.material = this.rocketFinMat;
            fin.parent = root;
          }

          const flame = MeshBuilder.CreateCylinder(
            `proj_flm_${uid}`,
            { height: 0.78, diameterTop: 0.02, diameterBottom: 0.3, tessellation: 8 },
            scene,
          );
          flame.rotation.x = -Math.PI / 2;
          flame.position.z = -0.92;
          flame.material = this.rocketFlameMat;
          flame.parent = root;

          const ring = MeshBuilder.CreateTorus(
            `proj_ring_${uid}`,
            { diameter: 0.72, thickness: 0.07, tessellation: 14 },
            scene,
          );
          ring.material = this.pickupRingMats.homing_missile || this.warnRingMat;
          ring.parent = root;

          pv = { root, flame, ring };
        } else {
          pv.root.setEnabled(true);
        }
        this.projectilePool.set(p.id, pv);
      }
      pv.root.position.set(p.pos.x, p.pos.y, p.pos.z);
      pv.root.rotation.y = p.yaw;
      pv.flame.scaling.y = 0.8 + Math.sin(elapsed * 42) * 0.35;
      pv.ring.rotation.z = elapsed * 6;
    }

    // 3. Pooled Track Bombs (persist until triggered by a racer)
    const activeBombs = carChaos.bombs || [];
    if (activeBombs.length > 0 || this.bombPool.size > 0) {
      const activeBombIds = new Set(activeBombs.map((b) => b.id));
      for (const [id, bv] of this.bombPool.entries()) {
        if (!activeBombIds.has(id)) {
          bv.root.setEnabled(false);
          this.bombPool.delete(id);
          this.freeBombs.push(bv);
        }
      }
    }
    for (const b of activeBombs) {
      let bv = this.bombPool.get(b.id);
      if (!bv) {
        bv = this.freeBombs.pop();
        if (!bv) {
          const uid = `bmp_${Math.random().toString(36).slice(2, 7)}`;
          const root = new TransformNode(`bomb_root_${uid}`, scene);
          const sphere = MeshBuilder.CreateSphere(`bomb_s_${uid}`, { diameter: 1.08, segments: 12 }, scene);
          sphere.material = this.bombBodyMat;
          sphere.parent = root;

          const collar = MeshBuilder.CreateCylinder(
            `bomb_c_${uid}`,
            { height: 0.18, diameter: 0.42, tessellation: 10 },
            scene,
          );
          collar.position.y = 0.5;
          collar.material = this.bombFuseMat;
          collar.parent = root;

          const beacon = MeshBuilder.CreateSphere(`bomb_b_${uid}`, { diameter: 0.36, segments: 8 }, scene);
          beacon.position.y = 0.68;
          beacon.material = this.bombBeaconMat;
          beacon.parent = root;

          const ring = MeshBuilder.CreateTorus(
            `bomb_r_${uid}`,
            { diameter: 2.4, thickness: 0.12, tessellation: 18 },
            scene,
          );
          ring.position.y = -0.45;
          ring.material = this.bombBeaconMat;
          ring.parent = root;

          bv = { root, beacon, ring };
        } else {
          bv.root.setEnabled(true);
        }
        this.bombPool.set(b.id, bv);
      }
      bv.root.position.set(b.pos.x, b.pos.y, b.pos.z);
      const pulse = 0.85 + Math.sin(elapsed * 14) * 0.28;
      bv.beacon.scaling.setAll(pulse);
      bv.ring.scaling.set(0.9 + Math.sin(elapsed * 10) * 0.12, 1, 0.9 + Math.sin(elapsed * 10) * 0.12);
    }

    // 4. Pooled Lightning Reticles & Jagged Bolts
    if (carChaos.lightningStrikes.length > 0 || this.lightningPool.size > 0) {
      const activeLightIds = new Set(carChaos.lightningStrikes.map((l) => l.id));
      for (const [id, entry] of this.lightningPool.entries()) {
        if (!activeLightIds.has(id)) {
          entry.disc.setEnabled(false);
          entry.ring.setEnabled(false);
          entry.boltGroup.setEnabled(false);
          this.lightningPool.delete(id);
          this.freeLightnings.push(entry);
        }
      }
    }
    for (const lt of carChaos.lightningStrikes) {
      let entry = this.lightningPool.get(lt.id);
      if (!entry) {
        entry = this.freeLightnings.pop();
        if (!entry) {
          const uid = `ltp_${Math.random().toString(36).slice(2, 7)}`;
          const disc = MeshBuilder.CreateDisc(`lt_disc_${uid}`, { radius: 3.6, tessellation: 20 }, scene);
          disc.rotation.x = Math.PI / 2;
          disc.material = this.warnMat;

          const ring = MeshBuilder.CreateTorus(
            `lt_ring_${uid}`,
            { diameter: 7.2, thickness: 0.2, tessellation: 20 },
            scene,
          );
          ring.material = this.warnRingMat;

          const boltGroup = new TransformNode(`lt_bolt_${uid}`, scene);
          const offsets = [
            { y: 15, x: 0.6, rx: 0.28 },
            { y: 11, x: -0.5, rx: -0.32 },
            { y: 7, x: 0.45, rx: 0.26 },
            { y: 2.5, x: 0, rx: -0.2 },
          ];
          offsets.forEach((seg, si) => {
            const arm = MeshBuilder.CreateCylinder(
              `lt_seg_${uid}_${si}`,
              { height: 5.2, diameter: 0.45 - si * 0.04, tessellation: 6 },
              scene,
            );
            arm.position.set(seg.x, seg.y, 0);
            arm.rotation.z = seg.rx;
            arm.material = this.boltMat;
            arm.parent = boltGroup;
          });

          entry = { disc, ring, boltGroup };
        } else {
          entry.disc.setEnabled(true);
          entry.ring.setEnabled(true);
        }
        this.lightningPool.set(lt.id, entry);
      }
      entry.disc.position.set(lt.pos.x, lt.pos.y + 0.08, lt.pos.z);
      entry.ring.position.set(lt.pos.x, lt.pos.y + 0.14, lt.pos.z);
      const scaleRad = lt.radius / 3.6;
      const pulse = (0.85 + Math.sin(elapsed * 22) * 0.15) * scaleRad;
      entry.disc.scaling.set(pulse, pulse, 1);
      entry.ring.scaling.set(pulse, 1, pulse);
      entry.boltGroup.setEnabled(lt.triggered);
      entry.boltGroup.position.set(lt.pos.x, lt.pos.y, lt.pos.z);
      entry.boltGroup.rotation.y = elapsed * 14;
    }

    // 5. Pooled Dual-Layer Electric Shockwaves
    if (carChaos.shockwaves.length > 0 || this.shockwavePool.size > 0) {
      const activeSwIds = new Set(carChaos.shockwaves.map((s) => s.id));
      for (const [id, entry] of this.shockwavePool.entries()) {
        if (!activeSwIds.has(id)) {
          entry.torus.setEnabled(false);
          entry.disc.setEnabled(false);
          this.shockwavePool.delete(id);
          this.freeShockwaves.push(entry);
        }
      }
    }
    for (const sw of carChaos.shockwaves) {
      let entry = this.shockwavePool.get(sw.id);
      if (!entry) {
        entry = this.freeShockwaves.pop();
        if (!entry) {
          const uid = `swp_${Math.random().toString(36).slice(2, 7)}`;
          const torus = MeshBuilder.CreateTorus(
            `sw_${uid}`,
            { diameter: 2.0, thickness: 0.24, tessellation: 24 },
            scene,
          );
          torus.material = this.shockMat;

          const disc = MeshBuilder.CreateDisc(`sw_d_${uid}`, { radius: 1.0, tessellation: 24 }, scene);
          disc.rotation.x = Math.PI / 2;
          disc.material = this.shockDiscMat;

          entry = { torus, disc };
        } else {
          entry.torus.setEnabled(true);
          entry.disc.setEnabled(true);
        }
        this.shockwavePool.set(sw.id, entry);
      }
      entry.torus.position.set(sw.pos.x, sw.pos.y + 0.22, sw.pos.z);
      entry.torus.scaling.set(sw.radius, 1.2, sw.radius);
      entry.disc.position.set(sw.pos.x, sw.pos.y + 0.12, sw.pos.z);
      entry.disc.scaling.set(sw.radius, sw.radius, 1);
    }
  }

  public dispose(scene?: Scene): void {
    for (const entry of this.itemBoxPool.values()) {
      if (!entry.root.isDisposed()) entry.root.dispose(false, true);
    }
    this.itemBoxPool.clear();
    for (const pv of this.projectilePool.values()) {
      if (!pv.root.isDisposed()) pv.root.dispose(false, true);
    }
    this.projectilePool.clear();
    for (const pv of this.freeHomingProjectiles) {
      if (!pv.root.isDisposed()) pv.root.dispose(false, true);
    }
    this.freeHomingProjectiles = [];
    for (const bv of this.bombPool.values()) {
      if (!bv.root.isDisposed()) bv.root.dispose(false, true);
    }
    this.bombPool.clear();
    for (const bv of this.freeBombs) {
      if (!bv.root.isDisposed()) bv.root.dispose(false, true);
    }
    this.freeBombs = [];

    for (const entry of this.lightningPool.values()) {
      if (!entry.disc.isDisposed()) entry.disc.dispose();
      if (!entry.ring.isDisposed()) entry.ring.dispose();
      if (!entry.boltGroup.isDisposed()) entry.boltGroup.dispose(false, true);
    }
    this.lightningPool.clear();
    for (const entry of this.freeLightnings) {
      if (!entry.disc.isDisposed()) entry.disc.dispose();
      if (!entry.ring.isDisposed()) entry.ring.dispose();
      if (!entry.boltGroup.isDisposed()) entry.boltGroup.dispose(false, true);
    }
    this.freeLightnings = [];

    for (const entry of this.shockwavePool.values()) {
      if (!entry.torus.isDisposed()) entry.torus.dispose();
      if (!entry.disc.isDisposed()) entry.disc.dispose();
    }
    this.shockwavePool.clear();
    for (const entry of this.freeShockwaves) {
      if (!entry.torus.isDisposed()) entry.torus.dispose();
      if (!entry.disc.isDisposed()) entry.disc.dispose();
    }
    this.freeShockwaves = [];

    for (const c of this.finishConfetti) if (!c.mesh.isDisposed()) c.mesh.dispose();
    this.finishConfetti = [];
    for (const s of this.finishSmokes) if (!s.mesh.isDisposed()) s.mesh.dispose();
    this.finishSmokes = [];
    this.confettiMats = [];
    this.smokePlumeMats = [];
    this.finishFlashBeams = [];
    this.finishFlashMat = null;
    this.finishFlashTimer = 0;
    this.lastDynamicElapsed = 0;
    this.stormFlashStrength = 0;
    this.rainMaster = null;
    this.rainMat = null;
    this.rainMatrices = null;
    this.rainParticleCount = 0;
    this.rainSeeds = null;
    this.rainFarMaster = null;
    this.rainFarMat = null;
    this.rainFarMatrices = null;
    this.rainFarCount = 0;
    this.rainFarSeeds = null;
    this.splashMaster = null;
    this.splashMat = null;
    this.splashMatrices = null;
    this.splashCount = 0;
    this.splashData = null;
    this.lastSplashHint = 0;
    this.windMaster = null;
    this.windMat = null;
    this.windMatrices = null;
    this.windParticleCount = 0;
    this.windSeeds = null;

    this.boostPadMeshes = [];
    this.boostTexRef = null;
    this.gantryLightMeshes = [];
    this.gantryRedMat = null;
    this.gantryGreenMat = null;
    this.turbineRotors = [];
    this.pickupRingMats = {};
    this.pickupBodyMats = {};

    for (const n of this.nodes) if (!n.isDisposed()) n.dispose(false, false);
    this.nodes = [];
    for (const m of this.meshes) if (!m.isDisposed()) m.dispose();
    this.meshes = [];
    for (const mt of this.mats) mt.dispose();
    this.mats = [];
    for (const t of this.textures) t.dispose();
    this.textures = [];

    if (scene && !scene.isDisposed) {
      scene.fogMode = Scene.FOGMODE_NONE;
    }
    this.sceneRef = null;
  }
}
