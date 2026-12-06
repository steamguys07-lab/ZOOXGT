import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PointLight,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import {
  COMPLEX_BLOCKS,
  COMPLEX_CORRIDORS,
  COMPLEX_DOORS,
  COMPLEX_HIDING_SPOTS,
  COMPLEX_HULL_SLABS,
  COMPLEX_ROOMS,
  ComplexBlockDef,
  HidingSpotDef,
} from '../shared/complexMap.ts';
import type { GraphicsQuality, HideSeekMatchState, PlayerSimState } from '../shared/types.ts';

interface ComplexDoorVisual {
  id: string;
  kind: 'auto' | 'lockdown';
  panel: Mesh;
  mat: StandardMaterial;
  closedY: number;
  openY: number;
}

interface HidingSpotVisual {
  id: string;
  root: TransformNode;
  doorPivot: TransformNode;
  hiderHintRing: Mesh;
}

function inkOutline(mesh: Mesh, width = 0.03, hex = '#05080F'): void {
  if (mesh.getTotalVertices() <= 0) return;
  mesh.renderOutline = true;
  mesh.outlineWidth = width;
  mesh.outlineColor = Color3.FromHexString(hex);
}

function makeRoomFloorTexture(
  scene: Scene,
  id: string,
  baseHex: string,
  pattern: 'checkered' | 'grid' | 'ribbed' | 'wires' | 'clean' | 'purple' = 'grid',
): DynamicTexture {
  const tex = new DynamicTexture(`cx_floor_${id}`, { width: 256, height: 256 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  if (pattern === 'checkered') {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    const sz = 64;
    for (let y = 0; y < 256; y += sz) {
      for (let x = 0; x < 256; x += sz) {
        if (((x / sz) + (y / sz)) % 2 === 0) {
          ctx.fillRect(x, y, sz, sz);
        }
      }
    }
  } else if (pattern === 'ribbed') {
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let i = 0; i < 256; i += 32) {
      ctx.fillRect(0, i, 256, 4);
      ctx.fillRect(i, 0, 4, 256);
    }
  } else if (pattern === 'wires') {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 256; i += 64) {
      ctx.strokeRect(i, 0, 64, 256);
    }
    const wireCols = ['#EF4444', '#FACC15', '#38BDF8', '#22C55E'];
    wireCols.forEach((c, idx) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, 36 + idx * 52);
      ctx.bezierCurveTo(85, 16 + idx * 45, 160, 75 + idx * 40, 256, 40 + idx * 50);
      ctx.stroke();
    });
  } else {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  }

  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.uScale = 2.5;
  tex.vScale = 2.5;
  tex.update();
  return tex;
}

function makeLitMat(scene: Scene, name: string, hex: string, spec = 0.08): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(hex);
  mat.specularColor = new Color3(spec, spec, spec);
  mat.ambientColor = new Color3(1, 1, 1);
  mat.emissiveColor = Color3.Black();
  return mat;
}

export class BabylonComplexWorldBuilder {
  private root: TransformNode | null = null;
  private doorVisuals: Map<string, ComplexDoorVisual> = new Map();
  private hidingSpotVisuals: Map<string, HidingSpotVisual> = new Map();
  private spinners: TransformNode[] = [];
  private flashlightLight: PointLight | null = null;
  private flashShadowGen: ShadowGenerator | null = null;
  private flashPosSmooth = new Vector3(0, 1.6, 0);
  private textures: DynamicTexture[] = [];
  private materials: StandardMaterial[] = [];
  private meshes: Mesh[] = [];

  public buildComplexWorld(
    scene: Scene,
    quality: GraphicsQuality,
    isSoftwareGl: boolean,
  ): void {
    this.dispose(scene);

    this.root = new TransformNode('world_complex_root', scene);
    scene.clearColor = Color4.FromHexString('#020408FF');
    scene.fogMode = Scene.FOGMODE_NONE;

    // Pure lit StandardMaterials (no self-emissive light leaks, exact linear range attenuation & mobile speed)
    const hullMat = makeLitMat(scene, 'cx_hull_mat', '#28313B', 0.05);
    const wallMat = makeLitMat(scene, 'cx_wall_mat', '#475569', 0.08);
    const wallTopMat = makeLitMat(scene, 'cx_wall_top_mat', '#1E293B', 0.06);
    const trimMat = makeLitMat(scene, 'cx_trim_mat', '#64748B', 0.1);
    const tableBlueMat = makeLitMat(scene, 'cx_tbl_blue', '#3B82F6', 0.14);
    const crateMat = makeLitMat(scene, 'cx_crate_mat', '#4D9B7A', 0.08);
    const wardrobeMat = makeLitMat(scene, 'cx_ward_mat', '#8B5A3C', 0.08);
    const lockerMat = makeLitMat(scene, 'cx_lock_mat', '#64748B', 0.18);
    const containerMat = makeLitMat(scene, 'cx_cont_mat', '#0EA5E9', 0.14);
    const chestMat = makeLitMat(scene, 'cx_chest_mat', '#D97706', 0.12);
    const bedMat = makeLitMat(scene, 'cx_bed_mat', '#E2E8F0', 0.1);
    const blanketMat = makeLitMat(scene, 'cx_blank_mat', '#2563EB', 0.08);
    const deskMat = makeLitMat(scene, 'cx_desk_mat', '#334155', 0.14);

    // Lit-only hiding hint ring (ONLY visible when illuminated by the player's own flashlight!)
    const hintMat = makeLitMat(scene, 'cx_hint_mat', '#FACC15', 0.04);
    hintMat.alpha = 0.72;

    this.materials.push(
      hullMat,
      wallMat,
      wallTopMat,
      trimMat,
      tableBlueMat,
      crateMat,
      wardrobeMat,
      lockerMat,
      containerMat,
      chestMat,
      bedMat,
      blanketMat,
      deskMat,
      hintMat,
    );

    // Real 3D Engine Personal Flashlight (PointLight with Cubemap ShadowGenerator)
    this.flashlightLight = new PointLight('cx_flash_pt', new Vector3(0, 1.65, 0), scene);
    this.flashlightLight.diffuse = Color3.FromHexString('#FFF7D6');
    this.flashlightLight.specular = Color3.FromHexString('#FDE68A');
    this.flashlightLight.intensity = 1.35;
    this.flashlightLight.range = 8.5;
    this.flashlightLight.shadowMinZ = 0.18;
    this.flashlightLight.shadowMaxZ = 14;

    const shadowMapSize = isSoftwareGl ? 256 : quality === 'high' ? 512 : 384;
    this.flashShadowGen = new ShadowGenerator(shadowMapSize, this.flashlightLight);
    this.flashShadowGen.usePoissonSampling = true;
    this.flashShadowGen.bias = 0.006;
    this.flashShadowGen.normalBias = 0.025;
    this.flashShadowGen.darkness = 0.0;

    const registerStatic = (m: Mesh, outline = true, shadowCast = false) => {
      this.meshes.push(m);
      m.receiveShadows = true;
      if (shadowCast && this.flashShadowGen) {
        this.flashShadowGen.addShadowCaster(m, false);
      }
      if (outline) inkOutline(m, 0.026, '#05080F');
      m.freezeWorldMatrix();
      return m;
    };

    // 1. Dark-Slate Cutaway Outer Hull Slabs (Signature Skeld silhouette)
    for (const slab of COMPLEX_HULL_SLABS) {
      const m = MeshBuilder.CreateBox(
        `cx_hull_${slab.id}`,
        { width: slab.size.x, height: slab.size.y, depth: slab.size.z },
        scene,
      );
      m.position.set(slab.pos.x, slab.pos.y, slab.pos.z);
      m.material = hullMat;
      m.parent = this.root;
      registerStatic(m, true, true);
    }

    // Left Engine Pods & Right Cockpit Barrels (strictly lit-only, zero self-glow!)
    const thrusterBodyMat = makeLitMat(scene, 'cx_thrust_body', '#6B7280', 0.1);
    const plumeMat = makeLitMat(scene, 'cx_plume', '#38BDF8', 0.1);
    this.materials.push(thrusterBodyMat, plumeMat);

    for (const zPos of [-10, -3.5, 3.5, 10]) {
      const pod = MeshBuilder.CreateBox(`cx_pod_${zPos}`, { width: 2.6, height: 2.0, depth: 3.2 }, scene);
      pod.position.set(-27.2, 1.0, zPos);
      pod.material = thrusterBodyMat;
      pod.parent = this.root;
      registerStatic(pod, true, false);

      const jet = MeshBuilder.CreateCylinder(`cx_jet_${zPos}`, { height: 1.4, diameter: 2.0, tessellation: 12 }, scene);
      jet.rotation.z = Math.PI / 2;
      jet.position.set(-29.0, 0.95, zPos);
      jet.material = plumeMat;
      jet.parent = this.root;
      registerStatic(jet, false, false);
    }

    for (const zOff of [-0.9, 0.9]) {
      const barrel = MeshBuilder.CreateBox(`cx_nose_${zOff}`, { width: 2.2, height: 0.5, depth: 0.45 }, scene);
      barrel.position.set(28.8, 1.2, zOff);
      barrel.material = tableBlueMat;
      barrel.parent = this.root;
      registerStatic(barrel, true, false);
    }

    // 2. Room Floors
    for (const room of COMPLEX_ROOMS) {
      const w = room.maxX - room.minX;
      const d = room.maxZ - room.minZ;
      const cx = (room.minX + room.maxX) * 0.5;
      const cz = (room.minZ + room.maxZ) * 0.5;

      const fTex = makeRoomFloorTexture(scene, room.id, room.floorColor, room.floorPattern);
      this.textures.push(fTex);

      const fMat = new StandardMaterial(`cx_fmat_${room.id}`, scene);
      fMat.diffuseTexture = fTex;
      fMat.specularColor = new Color3(0.06, 0.06, 0.06);
      fMat.ambientColor = new Color3(1, 1, 1);
      fMat.emissiveColor = Color3.Black();
      this.materials.push(fMat);

      const floor = MeshBuilder.CreateBox(`cx_floor_${room.id}`, { width: w, height: 0.4, depth: d }, scene);
      floor.position.set(cx, -0.2, cz);
      floor.material = fMat;
      floor.parent = this.root;
      registerStatic(floor, false, false);
    }

    // 3. Corridor Floors
    const corTex = makeRoomFloorTexture(scene, 'corridors', '#6E8296', 'ribbed');
    this.textures.push(corTex);

    const corMat = new StandardMaterial('cx_cor_mat', scene);
    corMat.diffuseTexture = corTex;
    corMat.specularColor = new Color3(0.06, 0.06, 0.06);
    corMat.ambientColor = new Color3(1, 1, 1);
    corMat.emissiveColor = Color3.Black();
    this.materials.push(corMat);

    for (const cor of COMPLEX_CORRIDORS) {
      const w = cor.maxX - cor.minX;
      const d = cor.maxZ - cor.minZ;
      const cx = (cor.minX + cor.maxX) * 0.5;
      const cz = (cor.minZ + cor.maxZ) * 0.5;
      const floor = MeshBuilder.CreateBox(`cx_cfloor_${cor.id}`, { width: w, height: 0.4, depth: d }, scene);
      floor.position.set(cx, -0.2, cz);
      floor.material = corMat;
      floor.parent = this.root;
      registerStatic(floor, false, false);
    }

    // 4. Walls & Solid Furniture Props (Walls & tall objects cast real blocking shadows!)
    for (const blk of COMPLEX_BLOCKS) {
      this.buildBlock(
        scene,
        blk,
        wallMat,
        wallTopMat,
        trimMat,
        tableBlueMat,
        crateMat,
        wardrobeMat,
        bedMat,
        blanketMat,
        deskMat,
        registerStatic,
      );
    }

    // 5. Interactive Hiding Spots (cast shadows + animated door)
    for (const hs of COMPLEX_HIDING_SPOTS) {
      this.buildHidingSpot(
        scene,
        hs,
        wardrobeMat,
        lockerMat,
        crateMat,
        containerMat,
        chestMat,
        wallTopMat,
        hintMat,
      );
    }

    // 6. Doors (cast shadows when closed; slide above PointLight when open!)
    for (const door of COMPLEX_DOORS) {
      const node = new TransformNode(`cx_door_${door.id}`, scene);
      node.position.set(door.pos.x, door.pos.y, door.pos.z);
      node.parent = this.root;

      const baseHex = door.kind === 'lockdown' ? '#EF4444' : '#38BDF8';
      const dMat = makeLitMat(scene, `cx_dmat_${door.id}`, baseHex, 0.2);
      dMat.alpha = door.kind === 'lockdown' ? 0.88 : 0.94;
      this.materials.push(dMat);

      const panel = MeshBuilder.CreateBox(
        `cx_dp_${door.id}`,
        { width: door.size.x, height: door.size.y, depth: door.size.z },
        scene,
      );
      panel.material = dMat;
      panel.parent = node;
      panel.receiveShadows = true;
      inkOutline(panel, 0.025, '#05080F');
      this.flashShadowGen?.addShadowCaster(panel, false);
      this.meshes.push(panel);

      this.doorVisuals.set(door.id, {
        id: door.id,
        kind: door.kind,
        panel,
        mat: dMat,
        closedY: 0,
        openY: door.size.y * 0.96,
      });
    }
  }

  private buildBlock(
    scene: Scene,
    b: ComplexBlockDef,
    wallMat: StandardMaterial,
    wallTopMat: StandardMaterial,
    trimMat: StandardMaterial,
    tableBlueMat: StandardMaterial,
    crateMat: StandardMaterial,
    wardrobeMat: StandardMaterial,
    bedMat: StandardMaterial,
    blanketMat: StandardMaterial,
    deskMat: StandardMaterial,
    registerStatic: (m: Mesh, outline?: boolean, shadowCast?: boolean) => Mesh,
  ): void {
    const node = new TransformNode(`cx_blk_${b.id}`, scene);
    node.position.set(b.pos.x, b.pos.y, b.pos.z);
    node.parent = this.root;

    if (b.kind === 'wall') {
      const w = MeshBuilder.CreateBox(`cxw_${b.id}`, { width: b.size.x, height: b.size.y, depth: b.size.z }, scene);
      w.material = wallMat;
      w.parent = node;
      registerStatic(w, true, true);

      // Subtle low baseboard curb so walls are crisp & recognizable under top-down 90° light
      const curb = MeshBuilder.CreateBox(
        `cxwb_${b.id}`,
        { width: b.size.x + 0.14, height: 0.18, depth: b.size.z + 0.14 },
        scene,
      );
      curb.position.y = -b.size.y * 0.5 + 0.09;
      curb.material = trimMat;
      curb.parent = node;
      registerStatic(curb, false, false);

      const cap = MeshBuilder.CreateBox(
        `cxwc_${b.id}`,
        { width: b.size.x + 0.04, height: 0.18, depth: b.size.z + 0.04 },
        scene,
      );
      cap.position.y = b.size.y * 0.5 - 0.09;
      cap.material = wallTopMat;
      cap.parent = node;
      registerStatic(cap, false, false);
    } else if (b.kind === 'round_table') {
      const top = MeshBuilder.CreateCylinder(
        `cxtbl_${b.id}`,
        { height: 0.28, diameter: b.size.x, tessellation: 18 },
        scene,
      );
      top.position.y = 0.22;
      top.material = tableBlueMat;
      top.parent = node;
      registerStatic(top, true, true);

      const leg = MeshBuilder.CreateCylinder(
        `cxtleg_${b.id}`,
        { height: 0.72, diameter: b.size.x * 0.34, tessellation: 12 },
        scene,
      );
      leg.position.y = -0.2;
      leg.material = deskMat;
      leg.parent = node;
      registerStatic(leg, true, false);
    } else if (b.kind === 'reactor_core') {
      const colMat = makeLitMat(scene, `cxrc_${b.id}`, '#38BDF8', 0.25);
      this.materials.push(colMat);

      const core = MeshBuilder.CreateCylinder(
        `cxcore_${b.id}`,
        { height: b.size.y, diameter: b.size.x * 0.72, tessellation: 16 },
        scene,
      );
      core.material = colMat;
      core.parent = node;
      registerStatic(core, true, true);

      const base = MeshBuilder.CreateCylinder(
        `cxcoreb_${b.id}`,
        { height: 0.4, diameter: b.size.x * 1.05, tessellation: 16 },
        scene,
      );
      base.position.y = -b.size.y * 0.5 + 0.2;
      base.material = deskMat;
      base.parent = node;
      registerStatic(base, true, false);
    } else if (b.kind === 'bio_tank') {
      const bioMat = makeLitMat(scene, `cxbt_${b.id}`, b.color || '#2DD4BF', 0.2);
      bioMat.alpha = 0.85;
      this.materials.push(bioMat);

      const glass = MeshBuilder.CreateCylinder(
        `cxbtg_${b.id}`,
        { height: b.size.y * 0.78, diameter: b.size.x * 0.85, tessellation: 14 },
        scene,
      );
      glass.material = bioMat;
      glass.parent = node;
      registerStatic(glass, true, true);

      const cap = MeshBuilder.CreateCylinder(
        `cxbtc_${b.id}`,
        { height: 0.35, diameter: b.size.x, tessellation: 14 },
        scene,
      );
      cap.position.y = -b.size.y * 0.5 + 0.18;
      cap.material = wallTopMat;
      cap.parent = node;
      registerStatic(cap, true, false);
    } else if (b.kind === 'bed') {
      const frame = MeshBuilder.CreateBox(`cxbf_${b.id}`, { width: b.size.x, height: 0.55, depth: b.size.z }, scene);
      frame.position.y = -0.1;
      frame.material = bedMat;
      frame.parent = node;
      registerStatic(frame, true, true);

      const blank = MeshBuilder.CreateBox(
        `cxbb_${b.id}`,
        { width: b.size.x * 0.68, height: 0.35, depth: b.size.z * 0.92 },
        scene,
      );
      blank.position.set(0.2, 0.22, 0);
      blank.material = blanketMat;
      blank.parent = node;
      registerStatic(blank, true, false);
    } else if (b.kind === 'scanner') {
      const padMat = makeLitMat(scene, `cxsc_${b.id}`, b.color || '#2DD4BF', 0.18);
      this.materials.push(padMat);

      const disc = MeshBuilder.CreateCylinder(
        `cxsc_${b.id}`,
        { height: 0.2, diameter: b.size.x, tessellation: 18 },
        scene,
      );
      disc.material = padMat;
      disc.parent = node;
      registerStatic(disc, true, false);
    } else if (b.kind === 'generator') {
      const body = MeshBuilder.CreateBox(`cxgn_${b.id}`, { width: b.size.x, height: b.size.y * 0.8, depth: b.size.z }, scene);
      body.material = deskMat;
      body.parent = node;
      registerStatic(body, true, true);

      const rot = new TransformNode(`cxgn_r_${b.id}`, scene);
      rot.position.y = b.size.y * 0.45;
      rot.parent = node;
      const bladeMat = makeLitMat(scene, `cxgn_bm_${b.id}`, b.color || '#F97316', 0.12);
      this.materials.push(bladeMat);
      const blade = MeshBuilder.CreateBox(`cxgn_bl_${b.id}`, { width: b.size.x * 0.85, height: 0.18, depth: 0.35 }, scene);
      blade.material = bladeMat;
      blade.parent = rot;
      blade.receiveShadows = true;
      this.meshes.push(blade);
      this.spinners.push(rot);
    } else if (b.kind === 'crate_decor') {
      const m = MeshBuilder.CreateBox(`cxcd_${b.id}`, { width: b.size.x, height: b.size.y, depth: b.size.z }, scene);
      m.material = crateMat;
      m.parent = node;
      registerStatic(m, true, true);
    } else if (b.kind === 'shelf_decor') {
      const m = MeshBuilder.CreateBox(`cxsd_${b.id}`, { width: b.size.x, height: b.size.y, depth: b.size.z }, scene);
      m.material = wardrobeMat;
      m.parent = node;
      registerStatic(m, true, true);
    } else if (b.kind === 'lab_table' || b.kind === 'control_console' || b.kind === 'counter') {
      const desk = MeshBuilder.CreateBox(`cxdk_${b.id}`, { width: b.size.x, height: b.size.y, depth: b.size.z }, scene);
      desk.material = deskMat;
      desk.parent = node;
      registerStatic(desk, true, true);

      const scrMat = makeLitMat(scene, `cxscr_${b.id}`, b.color || '#38BDF8', 0.18);
      this.materials.push(scrMat);

      const strip = MeshBuilder.CreateBox(
        `cxscr_s_${b.id}`,
        { width: b.size.x * 0.72, height: 0.16, depth: b.size.z * 0.45 },
        scene,
      );
      strip.position.y = b.size.y * 0.5 + 0.08;
      strip.material = scrMat;
      strip.parent = node;
      registerStatic(strip, false, false);
    } else if (b.kind === 'pillar') {
      const pil = MeshBuilder.CreateCylinder(
        `cxpl_${b.id}`,
        { height: b.size.y, diameter: b.size.x, tessellation: 12 },
        scene,
      );
      pil.material = wallMat;
      pil.parent = node;
      registerStatic(pil, true, true);
    }
  }

  private buildHidingSpot(
    scene: Scene,
    hs: HidingSpotDef,
    wardrobeMat: StandardMaterial,
    lockerMat: StandardMaterial,
    crateMat: StandardMaterial,
    containerMat: StandardMaterial,
    chestMat: StandardMaterial,
    trimMat: StandardMaterial,
    hintMat: StandardMaterial,
  ): void {
    const node = new TransformNode(`cx_hs_${hs.id}`, scene);
    node.position.set(hs.pos.x, 0, hs.pos.z);
    node.rotation.y = hs.rotY;
    node.parent = this.root;

    const mainMat =
      hs.kind === 'wardrobe' || hs.kind === 'closet'
        ? wardrobeMat
        : hs.kind === 'locker' || hs.kind === 'alcove'
          ? lockerMat
          : hs.kind === 'container'
            ? containerMat
            : hs.kind === 'chest'
              ? chestMat
              : crateMat;

    const body = MeshBuilder.CreateBox(
      `cx_hs_b_${hs.id}`,
      { width: hs.size.x, height: hs.size.y, depth: hs.size.z },
      scene,
    );
    body.position.y = hs.size.y * 0.5;
    body.material = mainMat;
    body.parent = node;
    body.receiveShadows = true;
    inkOutline(body, 0.025, '#05080F');
    this.flashShadowGen?.addShadowCaster(body, false);
    this.meshes.push(body);

    const doorPivot = new TransformNode(`cx_hs_dp_${hs.id}`, scene);
    doorPivot.position.set(-hs.size.x * 0.45, hs.size.y * 0.5, hs.size.z * 0.5 + 0.03);
    doorPivot.parent = node;

    const doorLeaf = MeshBuilder.CreateBox(
      `cx_hs_dl_${hs.id}`,
      { width: hs.size.x * 0.86, height: hs.size.y * 0.84, depth: 0.08 },
      scene,
    );
    doorLeaf.position.x = hs.size.x * 0.45;
    doorLeaf.material = trimMat;
    doorLeaf.parent = doorPivot;
    doorLeaf.receiveShadows = true;
    inkOutline(doorLeaf, 0.02, '#05080F');
    this.meshes.push(doorLeaf);

    const hiderHintRing = MeshBuilder.CreateTorus(
      `cx_hs_ring_${hs.id}`,
      { diameter: Math.max(hs.size.x, hs.size.z) + 0.65, thickness: 0.05, tessellation: 20 },
      scene,
    );
    hiderHintRing.position.y = 0.04;
    hiderHintRing.material = hintMat;
    hiderHintRing.parent = node;
    hiderHintRing.receiveShadows = true;
    hiderHintRing.isVisible = false;
    this.meshes.push(hiderHintRing);

    this.hidingSpotVisuals.set(hs.id, {
      id: hs.id,
      root: node,
      doorPivot,
      hiderHintRing,
    });
  }

  public updateComplexDynamicState(
    hs: HideSeekMatchState | undefined,
    localPlayer: PlayerSimState | undefined,
    focusPlayer: PlayerSimState | undefined,
    focusPos: Vector3 | undefined,
    dt: number,
    hemiLight: HemisphericLight,
    keyLight: DirectionalLight,
    rimLight: DirectionalLight,
    scene: Scene,
  ): void {
    for (const s of this.spinners) {
      s.rotation.y += dt * 3.0;
    }

    // Enforce total darkness outside personal flashlight (0 directional, 0 rim, minimal ambient)
    keyLight.intensity = 0;
    rimLight.intensity = 0;
    scene.fogMode = Scene.FOGMODE_NONE;

    const darkness = hs?.darknessIntensity ?? 0.96;
    const invDark = Math.max(0, 1.0 - darkness);
    const targetHemi = Math.max(0.006, Math.pow(invDark, 1.35) * 0.5 + invDark * 0.12);
    hemiLight.diffuse = Color3.FromHexString('#94A3B8');
    hemiLight.groundColor = Color3.FromHexString('#020408');
    hemiLight.intensity += (targetHemi - hemiLight.intensity) * Math.min(1, dt * 8);

    const activeUser = focusPlayer || localPlayer;
    const isHidden = Boolean(activeUser?.hiddenSpotId);

    if (this.flashlightLight && activeUser && activeUser.alive !== false && !isHidden) {
      const r = Math.max(
        4.5,
        Math.min(14, activeUser.flashlightRadius ?? hs?.flashlightRadius ?? 8.5),
      );
      const lightIntensity = hs?.lightIntensity ?? 1.35;
      const softness = hs?.lightSoftness ?? 0.55;

      const targetX = focusPos ? focusPos.x : activeUser.pos.x;
      const targetZ = focusPos ? focusPos.z : activeUser.pos.z;
      const targetY = 1.35 + softness * 0.55; // Strictly below 2.65m walls so walls block 100% of light!

      const smoothAlpha = Math.min(1, dt * 22);
      this.flashPosSmooth.x += (targetX - this.flashPosSmooth.x) * smoothAlpha;
      this.flashPosSmooth.y += (targetY - this.flashPosSmooth.y) * smoothAlpha;
      this.flashPosSmooth.z += (targetZ - this.flashPosSmooth.z) * smoothAlpha;

      this.flashlightLight.position.copyFrom(this.flashPosSmooth);
      this.flashlightLight.range = r * (0.94 + softness * 0.3);
      this.flashlightLight.intensity = lightIntensity * (1.28 - softness * 0.22);
      this.flashlightLight.shadowMinZ = 0.18;
      this.flashlightLight.shadowMaxZ = this.flashlightLight.range + 1.5;

      if (this.flashShadowGen) {
        this.flashShadowGen.filteringQuality =
          softness > 0.55
            ? ShadowGenerator.QUALITY_HIGH
            : ShadowGenerator.QUALITY_MEDIUM;
      }
    } else if (this.flashlightLight) {
      // Turn OFF flashlight completely when hiding or eliminated without active target!
      this.flashlightLight.intensity = 0;
    }

    if (!hs) return;

    // Animate doors (sliding above 1.9m lets PointLight stream smoothly through open doorways!)
    for (const d of hs.doors) {
      const vis = this.doorVisuals.get(d.id);
      if (!vis) continue;
      const targetY = d.open ? vis.openY : vis.closedY;
      vis.panel.position.y += (targetY - vis.panel.position.y) * Math.min(1, dt * 11);
    }

    // Animate Hiding Spot doors + show floor ring ONLY to unhidden Hiders (lit by flashlight!)
    const viewerIsSeeker = localPlayer?.hsRole === 'seeker';
    const spotMap = new Map(hs.hidingSpots.map((s) => [s.id, s]));
    for (const vis of this.hidingSpotVisuals.values()) {
      const state = spotMap.get(vis.id);
      if (!state) continue;

      const targetAngle = state.animTimer > 0 ? -0.95 : 0;
      vis.doorPivot.rotation.y += (targetAngle - vis.doorPivot.rotation.y) * Math.min(1, dt * 14);

      const showHint =
        !viewerIsSeeker &&
        localPlayer?.alive !== false &&
        !localPlayer?.hiddenSpotId &&
        !state.occupied &&
        state.cooldownTimer <= 0;
      vis.hiderHintRing.isVisible = showHint;
    }
  }

  public dispose(scene?: Scene): void {
    this.doorVisuals.clear();
    this.hidingSpotVisuals.clear();
    this.spinners = [];
    if (this.flashShadowGen) {
      this.flashShadowGen.dispose();
      this.flashShadowGen = null;
    }
    if (this.flashlightLight) {
      this.flashlightLight.dispose();
      this.flashlightLight = null;
    }
    if (this.root) {
      this.root.dispose(false, false);
      this.root = null;
    }
    for (const m of this.meshes) {
      if (!m.isDisposed()) m.dispose();
    }
    this.meshes = [];
    for (const mat of this.materials) mat.dispose();
    this.materials = [];
    for (const tex of this.textures) tex.dispose();
    this.textures = [];

    if (scene && !scene.isDisposed) {
      scene.fogMode = Scene.FOGMODE_EXP2;
      scene.fogDensity = 0.0022;
    }
  }
}
