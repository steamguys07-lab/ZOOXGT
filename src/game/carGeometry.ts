/**
 * Procedural 3D geometry toolkit used to build the Hot-Wheels style cars.
 *
 * Everything here produces plain `VertexData` (no scene objects) so that a whole
 * car can be assembled out of hundreds of small parts and then merged into just
 * a handful of meshes (one per material). That keeps draw calls low on Android.
 */
import {
  Material,
  Matrix,
  Mesh,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';

/* -------------------------------------------------------------------------- */
/* Small math helpers                                                         */
/* -------------------------------------------------------------------------- */

export type V3 = [number, number, number];

/** Compose a transform from position / euler rotation (x=pitch, y=yaw, z=roll) / scale. */
export function xf(pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scl: number | V3 = 1): Matrix {
  const s: V3 = typeof scl === 'number' ? [scl, scl, scl] : scl;
  return Matrix.Compose(
    new Vector3(s[0], s[1], s[2]),
    Quaternion.RotationYawPitchRoll(rot[1], rot[0], rot[2]),
    new Vector3(pos[0], pos[1], pos[2]),
  );
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/* -------------------------------------------------------------------------- */
/* Orientation / normals                                                      */
/* -------------------------------------------------------------------------- */

function finalize(
  positions: number[],
  indices: number[],
  uvs: number[],
  closedOutward = true,
): VertexData {
  const normals = new Array(positions.length).fill(0);
  VertexData.ComputeNormals(positions, indices, normals);

  if (closedOutward) {
    // Signed volume check works reliably for ALL closed meshes (including curved U-tubes,
    // thin fins, off-center fenders, and concave bodies). In Babylon's convention
    // (matching CreateBox where ComputeNormals = -(e1 x e2)), outward-facing solids have vol < 0.
    let cx = 0;
    let cy = 0;
    let cz = 0;
    const vc = positions.length / 3;
    for (let i = 0; i < vc; i++) {
      cx += positions[i * 3];
      cy += positions[i * 3 + 1];
      cz += positions[i * 3 + 2];
    }
    cx /= vc || 1;
    cy /= vc || 1;
    cz /= vc || 1;
    let vol = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i] * 3;
      const ib = indices[i + 1] * 3;
      const ic = indices[i + 2] * 3;
      const ax = positions[ia] - cx;
      const ay = positions[ia + 1] - cy;
      const az = positions[ia + 2] - cz;
      const bx = positions[ib] - cx;
      const by = positions[ib + 1] - cy;
      const bz = positions[ib + 2] - cz;
      const ex = positions[ic] - cx;
      const ey = positions[ic + 1] - cy;
      const ez = positions[ic + 2] - cz;
      vol +=
        ax * (by * ez - bz * ey) +
        ay * (bz * ex - bx * ez) +
        az * (bx * ey - by * ex);
    }
    if (vol > 0) {
      for (let i = 0; i < indices.length; i += 3) {
        const t = indices[i + 1];
        indices[i + 1] = indices[i + 2];
        indices[i + 2] = t;
      }
      for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
    }
  }

  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  return vd;
}

/* -------------------------------------------------------------------------- */
/* Loft: smooth car body from a handful of cross-sections                     */
/* -------------------------------------------------------------------------- */

export interface Station {
  /** Position along the car (front = +z). */
  z: number;
  /** Bottom / top of the section. */
  yb: number;
  yt: number;
  /** Half width. */
  w: number;
  /** Super-ellipse exponent: 2 = ellipse, 4 = rounded box. */
  n?: number;
  /** Upper-body width factor (<1 = tumblehome / narrower shoulders). */
  tt?: number;
  /** Lateral centre offset. */
  cx?: number;
}

export function densify(stations: Station[], sub: number): Station[] {
  if (sub <= 1 || stations.length < 3) return stations;
  const out: Station[] = [];
  const g = (s: Station, k: 'n' | 'tt' | 'cx') => (k === 'n' ? s.n ?? 3 : k === 'tt' ? s.tt ?? 1 : s.cx ?? 0);
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[Math.max(0, i - 1)];
    const b = stations[i];
    const c = stations[i + 1];
    const d = stations[Math.min(stations.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const yb = catmull(a.yb, b.yb, c.yb, d.yb, t);
      const yt = Math.max(yb + 0.004, catmull(a.yt, b.yt, c.yt, d.yt, t));
      out.push({
        z: lerp(b.z, c.z, t),
        yb,
        yt,
        w: Math.max(0.004, catmull(a.w, b.w, c.w, d.w, t)),
        n: Math.min(8, Math.max(2, catmull(g(a, 'n'), g(b, 'n'), g(c, 'n'), g(d, 'n'), t))),
        tt: catmull(g(a, 'tt'), g(b, 'tt'), g(c, 'tt'), g(d, 'tt'), t),
        cx: catmull(g(a, 'cx'), g(b, 'cx'), g(c, 'cx'), g(d, 'cx'), t),
      });
    }
  }
  out.push(stations[stations.length - 1]);
  return out;
}

/** Sample a single (densified) station's section point for an angle. */
export function sectionPoint(s: Station, angle: number): { x: number; y: number } {
  const n = Math.min(8, Math.max(2, s.n ?? 3));
  const e = 2 / n;
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  const px = Math.sign(c) * Math.pow(Math.abs(c), e);
  const py = Math.sign(sn) * Math.pow(Math.abs(sn), e);
  const tt = s.tt ?? 1;
  const taper = 1 - (1 - tt) * Math.max(0, py);
  return {
    x: (s.cx ?? 0) + s.w * px * taper,
    y: (s.yt + s.yb) / 2 + ((s.yt - s.yb) / 2) * py,
  };
}

export function loftVD(stations: Station[], ring = 20, sub = 3): VertexData {
  const st = densify(stations, sub);
  const N = st.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < N; i++) {
    for (let k = 0; k < ring; k++) {
      const p = sectionPoint(st[i], (k / ring) * Math.PI * 2);
      positions.push(p.x, p.y, st[i].z);
      uvs.push(st[i].z * 0.35 + 0.5, p.y * 0.7 + Math.abs(p.x) * 0.55);
    }
  }
  for (let i = 0; i < N - 1; i++) {
    for (let k = 0; k < ring; k++) {
      const k2 = (k + 1) % ring;
      const a = i * ring + k;
      const b = i * ring + k2;
      const c = (i + 1) * ring + k;
      const d = (i + 1) * ring + k2;
      indices.push(a, c, b, b, c, d);
    }
  }
  // End caps (matched to side-wall winding so caps face outward too)
  for (const [idx, flip] of [
    [0, true],
    [N - 1, false],
  ] as [number, boolean][]) {
    const s = st[idx];
    const centre = positions.length / 3;
    positions.push(s.cx ?? 0, (s.yt + s.yb) / 2, s.z);
    uvs.push(s.z * 0.35 + 0.5, ((s.yt + s.yb) / 2) * 0.7);
    for (let k = 0; k < ring; k++) {
      const a = idx * ring + k;
      const b = idx * ring + ((k + 1) % ring);
      if (flip) indices.push(centre, a, b);
      else indices.push(centre, b, a);
    }
  }
  return finalize(positions, indices, uvs);
}

/** Evaluate the lofted surface for decals / mounting. */
export function sampleLoft(
  stations: Station[],
  z: number,
  angle: number,
  sub = 3,
): { x: number; y: number; z: number; nx: number; ny: number; nz: number } {
  const st = densify(stations, sub);
  const sorted = st.slice().sort((a, b) => a.z - b.z);
  const zz = Math.min(sorted[sorted.length - 1].z, Math.max(sorted[0].z, z));
  let i = 0;
  while (i < sorted.length - 2 && sorted[i + 1].z < zz) i++;
  const a = sorted[i];
  const b = sorted[i + 1];
  const t = b.z === a.z ? 0 : (zz - a.z) / (b.z - a.z);
  const mix: Station = {
    z: zz,
    yb: lerp(a.yb, b.yb, t),
    yt: lerp(a.yt, b.yt, t),
    w: lerp(a.w, b.w, t),
    n: lerp(a.n ?? 3, b.n ?? 3, t),
    tt: lerp(a.tt ?? 1, b.tt ?? 1, t),
    cx: lerp(a.cx ?? 0, b.cx ?? 0, t),
  };
  const eps = 0.01;
  const p = sectionPoint(mix, angle);
  const p2 = sectionPoint(mix, angle + eps);
  // Tangent in section plane -> outward normal in section plane
  let tx = p2.x - p.x;
  let ty = p2.y - p.y;
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl;
  ty /= tl;
  // z slope
  const dz = 0.04;
  const zb = Math.min(sorted[sorted.length - 1].z, zz + dz);
  const za = Math.max(sorted[0].z, zz - dz);
  const sampleAt = (zq: number) => {
    let j = 0;
    while (j < sorted.length - 2 && sorted[j + 1].z < zq) j++;
    const aa = sorted[j];
    const bb = sorted[j + 1];
    const tq = bb.z === aa.z ? 0 : (zq - aa.z) / (bb.z - aa.z);
    return sectionPoint(
      {
        z: zq,
        yb: lerp(aa.yb, bb.yb, tq),
        yt: lerp(aa.yt, bb.yt, tq),
        w: lerp(aa.w, bb.w, tq),
        n: lerp(aa.n ?? 3, bb.n ?? 3, tq),
        tt: lerp(aa.tt ?? 1, bb.tt ?? 1, tq),
        cx: lerp(aa.cx ?? 0, bb.cx ?? 0, tq),
      },
      angle,
    );
  };
  const pa = sampleAt(za);
  const pb = sampleAt(zb);
  const dzSpan = Math.max(0.001, zb - za);
  const slopeX = (pb.x - pa.x) / dzSpan;
  const slopeY = (pb.y - pa.y) / dzSpan;
  // normal = tangentSection x tangentZ  (with section tangent (tx,ty,0) and z tangent (slopeX,slopeY,1))
  let nx = ty * 1 - 0 * slopeY;
  let ny = 0 * slopeX - tx * 1;
  let nz = tx * slopeY - ty * slopeX;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  // ensure outward
  const cxm = mix.cx ?? 0;
  const cym = (mix.yt + mix.yb) / 2;
  if (nx * (p.x - cxm) + ny * (p.y - cym) < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  return { x: p.x, y: p.y, z: zz, nx, ny, nz };
}

/** A decal patch that hugs the loft surface. Angles are measured as in the loft ring. */
export function surfacePatchVD(
  stations: Station[],
  z0: number,
  z1: number,
  a0: number,
  a1: number,
  offset = 0.006,
  segU = 6,
  segV = 10,
  sub = 3,
): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= segV; j++) {
    const z = lerp(z0, z1, j / segV);
    for (let i = 0; i <= segU; i++) {
      const a = lerp(a0, a1, i / segU);
      const s = sampleLoft(stations, z, a, sub);
      positions.push(s.x + s.nx * offset, s.y + s.ny * offset, s.z + s.nz * offset);
      uvs.push(i / segU, 1 - j / segV);
    }
  }
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * (segU + 1) + i;
      const b = a + 1;
      const c = a + (segU + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const normals = new Array(positions.length).fill(0);
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  return vd;
}

/* -------------------------------------------------------------------------- */
/* Lathe (tires, rims, discs, pipes)                                          */
/* -------------------------------------------------------------------------- */

/**
 * Revolve a profile around the X axis. Profile points are [axial x, radius].
 * The first / last points are connected to the axis when their radius > 0.
 */
export function latheVD(profile: [number, number][], seg = 24, caps = false): VertexData {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const P = profile.length;
  for (let j = 0; j < P; j++) {
    const [ax, r] = profile[j];
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      positions.push(ax, Math.cos(a) * r, Math.sin(a) * r);
      uvs.push(k / seg, j / (P - 1));
    }
  }
  for (let j = 0; j < P - 1; j++) {
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      const a = j * seg + k;
      const b = j * seg + k2;
      const c = (j + 1) * seg + k;
      const d = (j + 1) * seg + k2;
      indices.push(a, c, b, b, c, d);
    }
  }
  for (const [pj, flip] of [
    [0, true],
    [P - 1, false],
  ] as [number, boolean][]) {
    if (!caps || profile[pj][1] <= 0.0005) continue;
    const centre = positions.length / 3;
    positions.push(profile[pj][0], 0, 0);
    uvs.push(0.5, 0.5);
    for (let k = 0; k < seg; k++) {
      const a = pj * seg + k;
      const b = pj * seg + ((k + 1) % seg);
      if (flip) indices.push(centre, a, b);
      else indices.push(centre, b, a);
    }
  }
  return finalize(positions, indices, uvs);
}

/* -------------------------------------------------------------------------- */
/* Tube along a path                                                          */
/* -------------------------------------------------------------------------- */

export function tubeVD(path: V3[], radius: number | ((t: number) => number), seg = 8): VertexData {
  const pts = path.map((p) => new Vector3(p[0], p[1], p[2]));
  const n = pts.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let normal = new Vector3(0, 1, 0);
  const t0 = pts[1].subtract(pts[0]).normalize();
  if (Math.abs(Vector3.Dot(t0, normal)) > 0.95) normal = new Vector3(1, 0, 0);
  normal = normal.subtract(t0.scale(Vector3.Dot(normal, t0))).normalize();

  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const tangent = next.subtract(prev).normalize();
    normal = normal.subtract(tangent.scale(Vector3.Dot(normal, tangent)));
    if (normal.lengthSquared() < 1e-8) normal = new Vector3(0, 1, 0);
    normal.normalize();
    const binormal = Vector3.Cross(tangent, normal).normalize();
    const r = typeof radius === 'number' ? radius : radius(i / Math.max(1, n - 1));
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const off = normal.scale(Math.cos(a) * r).add(binormal.scale(Math.sin(a) * r));
      positions.push(pts[i].x + off.x, pts[i].y + off.y, pts[i].z + off.z);
      uvs.push(k / seg, i / (n - 1));
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < seg; k++) {
      const k2 = (k + 1) % seg;
      const a = i * seg + k;
      const b = i * seg + k2;
      const c = (i + 1) * seg + k;
      const d = (i + 1) * seg + k2;
      indices.push(a, c, b, b, c, d);
    }
  }
  for (const [idx, flip] of [
    [0, true],
    [n - 1, false],
  ] as [number, boolean][]) {
    const centre = positions.length / 3;
    positions.push(pts[idx].x, pts[idx].y, pts[idx].z);
    uvs.push(0.5, 0.5);
    for (let k = 0; k < seg; k++) {
      const a = idx * seg + k;
      const b = idx * seg + ((k + 1) % seg);
      if (flip) indices.push(centre, a, b);
      else indices.push(centre, b, a);
    }
  }
  return finalize(positions, indices, uvs);
}

/* -------------------------------------------------------------------------- */
/* Primitive wrappers                                                         */
/* -------------------------------------------------------------------------- */

export function boxVD(w: number, h: number, d: number): VertexData {
  return VertexData.CreateBox({ width: w, height: h, depth: d });
}

export function cylVD(
  h: number,
  dTop: number,
  dBottom = dTop,
  tess = 14,
): VertexData {
  return VertexData.CreateCylinder({ height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess });
}

export function sphereVD(dx: number, dy = dx, dz = dx, seg = 10): VertexData {
  return VertexData.CreateSphere({ diameterX: dx, diameterY: dy, diameterZ: dz, segments: seg });
}

export function torusVD(diameter: number, thickness: number, tess = 20): VertexData {
  return VertexData.CreateTorus({ diameter, thickness, tessellation: tess });
}

/** Box with a width that tapers from base (y=-h/2) to tip (y=+h/2). */
export function taperBoxVD(thick: number, len: number, wBase: number, wTip: number): VertexData {
  const vd = VertexData.CreateBox({ width: thick, height: len, depth: 1 });
  const pos = vd.positions as number[];
  for (let i = 0; i < pos.length; i += 3) {
    const t = (pos[i + 1] + len / 2) / len;
    pos[i + 2] *= lerp(wBase, wTip, t);
  }
  const normals = new Array(pos.length).fill(0);
  VertexData.ComputeNormals(pos, vd.indices as number[], normals);
  vd.normals = normals;
  return vd;
}

/** Aero blade / wing: span along X, chord along Z, thin in Y. */
export function airfoilVD(span: number, chord: number, thick: number, ring = 14): VertexData {
  const h = span / 2;
  const st: Station[] = [
    { z: -h, yb: -thick * 0.25, yt: thick * 0.25, w: chord * 0.2, n: 2.4 },
    { z: -h + span * 0.02, yb: -thick * 0.5, yt: thick * 0.5, w: chord * 0.45, n: 2.6 },
    { z: -h + span * 0.08, yb: -thick * 0.5, yt: thick * 0.5, w: chord * 0.5, n: 2.4 },
    { z: h - span * 0.08, yb: -thick * 0.5, yt: thick * 0.5, w: chord * 0.5, n: 2.4 },
    { z: h - span * 0.02, yb: -thick * 0.5, yt: thick * 0.5, w: chord * 0.45, n: 2.6 },
    { z: h, yb: -thick * 0.25, yt: thick * 0.25, w: chord * 0.2, n: 2.4 },
  ];
  const vd = loftVD(st, ring, 1);
  // rotate so span (z) -> x and chord (x) -> z
  vd.transform(Matrix.RotationY(Math.PI / 2));
  return vd;
}

/* -------------------------------------------------------------------------- */
/* Mirroring / batching                                                       */
/* -------------------------------------------------------------------------- */

export function mirrorX(vd: VertexData): VertexData {
  const c = vd.clone();
  const pos = c.positions as number[];
  const nor = c.normals as number[] | undefined;
  for (let i = 0; i < pos.length; i += 3) pos[i] = -pos[i];
  if (nor) for (let i = 0; i < nor.length; i += 3) nor[i] = -nor[i];
  const idx = c.indices as number[];
  for (let i = 0; i < idx.length; i += 3) {
    const t = idx[i + 1];
    idx[i + 1] = idx[i + 2];
    idx[i + 2] = t;
  }
  return c;
}

function withUV(vd: VertexData): VertexData {
  if (!vd.uvs) {
    const n = (vd.positions as number[]).length / 3;
    vd.uvs = new Array(n * 2).fill(0);
  }
  if (!vd.normals) {
    const n = new Array((vd.positions as number[]).length).fill(0);
    VertexData.ComputeNormals(vd.positions as number[], vd.indices as number[], n);
    vd.normals = n;
  }
  // Drop attributes that would break merging.
  (vd as any).colors = null;
  (vd as any).uvs2 = null;
  return vd;
}

export class GeoBatch {
  private groups = new Map<string, VertexData[]>();

  /** Add a part. `detail` parts are kept in separate meshes so they can be LOD-culled. */
  add(key: string, vd: VertexData, m?: Matrix, detail = false): void {
    const part = withUV(vd.clone());
    if (m) part.transform(m);
    const k = detail ? `${key}:d` : key;
    const arr = this.groups.get(k);
    if (arr) arr.push(part);
    else this.groups.set(k, [part]);
  }

  /** Add the same part on both sides (x mirrored). The part is authored for +x. */
  addSym(key: string, vd: VertexData, m?: Matrix, detail = false): void {
    const base = withUV(vd.clone());
    if (m) base.transform(m);
    this.push(key, base, detail);
    this.push(key, mirrorX(base), detail);
  }

  private push(key: string, vd: VertexData, detail: boolean): void {
    const k = detail ? `${key}:d` : key;
    const arr = this.groups.get(k);
    if (arr) arr.push(vd);
    else this.groups.set(k, [vd]);
  }

  /** Create one mesh per material key. */
  build(
    scene: Scene,
    prefix: string,
    parent: TransformNode,
    resolve: (key: string) => Material | undefined,
  ): { meshes: Mesh[]; detailMeshes: Mesh[] } {
    const meshes: Mesh[] = [];
    const detailMeshes: Mesh[] = [];
    for (const [k, arr] of this.groups) {
      const isDetail = k.endsWith(':d');
      const key = isDetail ? k.slice(0, -2) : k;
      const mat = resolve(key);
      if (!mat) continue;
      const merged = arr[0];
      if (arr.length > 1) merged.merge(arr.slice(1), true, false, false, true);
      const mesh = new Mesh(`${prefix}_${k.replace(':', '_')}`, scene);
      merged.applyToMesh(mesh);
      mesh.material = mat;
      mesh.parent = parent;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      meshes.push(mesh);
      if (isDetail) detailMeshes.push(mesh);
    }
    this.groups.clear();
    return { meshes, detailMeshes };
  }
}
