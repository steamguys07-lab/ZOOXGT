import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  GlowLayer,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import {
  LAB_BLOCKS,
  LAB_DEVICES,
  LAB_DOORS,
  LAB_ROOMS,
  LabBlockDef,
} from '../shared/labMap.ts';
import type { GraphicsQuality, InfectionMatchState } from '../shared/types.ts';

interface LabDoorVisual {
  id: string;
  kind: 'auto' | 'lockable' | 'exit';
  panel: Mesh;
  mat: PBRMaterial;
  closedY: number;
  openY: number;
}

interface LabDeviceVisual {
  id: string;
  kind: 'objective' | 'generator' | 'radar' | 'door_lock' | 'exit';
  root: TransformNode;
  beacon: Mesh;
  mat: PBRMaterial;
  ring: Mesh;
  baseHex: string;
}

function inkOutline(mesh: Mesh, width = 0.04, hex = '#0F172A'): void {
  if (mesh.getTotalVertices() <= 0) return;
  mesh.renderOutline = true;
  mesh.outlineWidth = width;
  mesh.outlineColor = Color3.FromHexString(hex);
}

function makeLabFloorTileTex(
  scene: Scene,
  id: string,
  baseHex: string,
  accentHex: string,
  isDarkZone?: boolean,
): DynamicTexture {
  const tex = new DynamicTexture(`lab_floor_${id}`, { width: 256, height: 256 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle cartoon grid tiles
  ctx.strokeStyle = isDarkZone ? 'rgba(15, 23, 42, 0.55)' : 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 4;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }

  // Subtle diagonal industrial corner accent
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = isDarkZone ? 0.14 : 0.22;
  ctx.fillRect(8, 8, 28, 6);
  ctx.fillRect(8, 8, 6, 28);
  ctx.globalAlpha = 1.0;

  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.uScale = 5;
  tex.vScale = 5;
  tex.update();
  return tex;
}

function makeHazardBarTex(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('lab_hazard_tex', { width: 128, height: 128 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#18181B';
  for (let i = -128; i < 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i - 48, 128);
    ctx.lineTo(i - 64, 128);
    ctx.closePath();
    ctx.fill();
  }
  tex.wrapU = 1;
  tex.wrapV = 1;
  tex.update();
  return tex;
}

export class BabylonLabWorldBuilder {
  private root: TransformNode | null = null;
  private glowLayer: GlowLayer | null = null;
  private doorVisuals: Map<string, LabDoorVisual> = new Map();
  private deviceVisuals: Map<string, LabDeviceVisual> = new Map();
  private spinners: TransformNode[] = [];
  private lampMats: { mat: PBRMaterial; baseColor: Color3; isDark: boolean }[] = [];
  private textures: DynamicTexture[] = [];
  private materials: (PBRMaterial | StandardMaterial)[] = [];
  private meshes: Mesh[] = [];
  private blackoutFactor = 0;

  public buildLabWorld(
    scene: Scene,
    quality: GraphicsQuality,
    isSoftwareGl: boolean,
    shadowGen?: ShadowGenerator | null,
  ): void {
    this.dispose(scene);

    this.root = new TransformNode('world_lab_root', scene);
    scene.clearColor = Color4.FromHexString('#0F172AFF');
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogColor = Color3.FromHexString('#1E293B');
    scene.fogDensity = 0.0045;

    if (!isSoftwareGl && quality !== 'low') {
      this.glowLayer = new GlowLayer('lab_glow', scene, {
        mainTextureSamples: quality === 'high' ? 4 : 2,
        blurKernelSize: quality === 'high' ? 36 : 24,
      });
      this.glowLayer.intensity = 0.55;
    }

    const wallMat = new PBRMaterial('lab_wall_mat', scene);
    wallMat.albedoColor = Color3.FromHexString('#475569');
    wallMat.roughness = 0.65;
    wallMat.metallic = 0.18;

    const wallTrimMat = new PBRMaterial('lab_wall_trim', scene);
    wallTrimMat.albedoColor = Color3.FromHexString('#0F172A');
    wallTrimMat.roughness = 0.5;
    wallTrimMat.metallic = 0.3;

    const crateMat = new PBRMaterial('lab_crate_mat', scene);
    crateMat.albedoColor = Color3.FromHexString('#D97706');
    crateMat.roughness = 0.72;
    crateMat.metallic = 0.08;

    const shelfMat = new PBRMaterial('lab_shelf_mat', scene);
    shelfMat.albedoColor = Color3.FromHexString('#78350F');
    shelfMat.roughness = 0.78;

    const lockerMat = new PBRMaterial('lab_locker_mat', scene);
    lockerMat.albedoColor = Color3.FromHexString('#64748B');
    lockerMat.roughness = 0.45;
    lockerMat.metallic = 0.45;

    const bedMat = new PBRMaterial('lab_bed_mat', scene);
    bedMat.albedoColor = Color3.FromHexString('#F1F5F9');
    bedMat.roughness = 0.55;

    const bedBlanketMat = new PBRMaterial('lab_blanket_mat', scene);
    bedBlanketMat.albedoColor = Color3.FromHexString('#2DD4BF');
    bedBlanketMat.roughness = 0.75;

    const deskMat = new PBRMaterial('lab_desk_mat', scene);
    deskMat.albedoColor = Color3.FromHexString('#334155');
    deskMat.roughness = 0.42;
    deskMat.metallic = 0.28;

    const hazardTex = makeHazardBarTex(scene);
    const hazardMat = new PBRMaterial('lab_hazard_mat', scene);
    hazardMat.albedoTexture = hazardTex;
    hazardMat.roughness = 0.48;
    hazardMat.metallic = 0.25;

    this.textures.push(hazardTex);
    this.materials.push(
      wallMat,
      wallTrimMat,
      crateMat,
      shelfMat,
      lockerMat,
      bedMat,
      bedBlanketMat,
      deskMat,
      hazardMat,
    );

    const registerStatic = (m: Mesh, outline = true, shadowCast = false) => {
      this.meshes.push(m);
      m.receiveShadows = true;
      if (shadowCast && shadowGen) shadowGen.addShadowCaster(m, false);
      if (outline) inkOutline(m, 0.036, '#0F172A');
      m.freezeWorldMatrix();
      return m;
    };

    // 1. Build 9 distinct Room Floors + Room Ceiling Corner Lamp Strips
    for (const room of LAB_ROOMS) {
      const w = room.maxX - room.minX;
      const d = room.maxZ - room.minZ;
      const cx = (room.minX + room.maxX) * 0.5;
      const cz = (room.minZ + room.maxZ) * 0.5;

      const fTex = makeLabFloorTileTex(scene, room.id, room.floorColor, room.accentColor, room.isDarkZone);
      this.textures.push(fTex);

      const fMat = new PBRMaterial(`lab_fmat_${room.id}`, scene);
      fMat.albedoTexture = fTex;
      fMat.roughness = 0.74;
      fMat.metallic = 0.08;
      if (room.isDarkZone) {
        fMat.albedoColor = new Color3(0.76, 0.78, 0.84);
      }
      this.materials.push(fMat);

      const floor = MeshBuilder.CreateBox(
        `lab_floor_${room.id}`,
        { width: w, height: 0.4, depth: d },
        scene,
      );
      floor.position.set(cx, -0.2, cz);
      floor.material = fMat;
      floor.parent = this.root;
      registerStatic(floor, false, false);

      // Subtle glowing room indicator emblem strip on floor center
      const lampColor = Color3.FromHexString(room.accentColor);
      const lampMat = new PBRMaterial(`lab_lamp_${room.id}`, scene);
      lampMat.albedoColor = lampColor;
      lampMat.emissiveColor = lampColor.scale(room.isDarkZone ? 0.35 : 0.75);
      lampMat.roughness = 0.25;
      this.materials.push(lampMat);
      this.lampMats.push({ mat: lampMat, baseColor: lampColor, isDark: Boolean(room.isDarkZone) });

      const emblem = MeshBuilder.CreateDisc(
        `lab_emblem_${room.id}`,
        { radius: 2.2, tessellation: 18 },
        scene,
      );
      emblem.rotation.x = Math.PI / 2;
      emblem.position.set(cx, 0.015, cz);
      emblem.material = lampMat;
      emblem.parent = this.root;
      registerStatic(emblem, false, false);
    }

    // 2. Build all Walls & Props from LAB_BLOCKS
    for (const block of LAB_BLOCKS) {
      this.buildBlock(
        scene,
        block,
        wallMat,
        wallTrimMat,
        crateMat,
        shelfMat,
        lockerMat,
        bedMat,
        bedBlanketMat,
        deskMat,
        hazardMat,
        registerStatic,
      );
    }

    // 3. Build Doors from LAB_DOORS
    for (const door of LAB_DOORS) {
      const node = new TransformNode(`lab_door_node_${door.id}`, scene);
      node.position.set(door.pos.x, door.pos.y, door.pos.z);
      node.parent = this.root;

      // Doorway frame posts
      for (const side of [-1, 1]) {
        const post = MeshBuilder.CreateBox(
          `ld_post_${door.id}_${side}`,
          {
            width: door.axis === 'x' ? 0.65 : door.size.x + 0.3,
            height: door.size.y + 0.4,
            depth: door.axis === 'z' ? 0.65 : door.size.z + 0.3,
          },
          scene,
        );
        if (door.axis === 'x') {
          post.position.x = side * (door.size.x * 0.5 + 0.25);
        } else {
          post.position.z = side * (door.size.z * 0.5 + 0.25);
        }
        post.material = wallTrimMat;
        post.parent = node;
        registerStatic(post, true, false);
      }

      const dMat = new PBRMaterial(`ld_mat_${door.id}`, scene);
      const baseHex =
        door.kind === 'exit' ? '#EF4444' : door.kind === 'lockable' ? '#F97316' : '#38BDF8';
      dMat.albedoColor = Color3.FromHexString(baseHex);
      dMat.emissiveColor = Color3.FromHexString(baseHex).scale(0.45);
      dMat.alpha = 0.88;
      dMat.roughness = 0.24;
      dMat.metallic = 0.35;
      this.materials.push(dMat);

      const panel = MeshBuilder.CreateBox(
        `ld_panel_${door.id}`,
        { width: door.size.x, height: door.size.y, depth: door.size.z },
        scene,
      );
      panel.material = dMat;
      panel.parent = node;
      inkOutline(panel, 0.032, '#0F172A');
      this.meshes.push(panel);

      this.doorVisuals.set(door.id, {
        id: door.id,
        kind: door.kind,
        panel,
        mat: dMat,
        closedY: 0,
        openY: door.size.y * 0.92,
      });
    }

    // 4. Build Interactive Devices & Objectives from LAB_DEVICES
    for (const dev of LAB_DEVICES) {
      const node = new TransformNode(`lab_dev_${dev.id}`, scene);
      node.position.set(dev.pos.x, 0, dev.pos.z);
      node.parent = this.root;

      const ped = MeshBuilder.CreateCylinder(
        `ldev_ped_${dev.id}`,
        { height: 1.05, diameterTop: 1.15, diameterBottom: 1.45, tessellation: 12 },
        scene,
      );
      ped.position.y = 0.52;
      ped.material = deskMat;
      ped.parent = node;
      registerStatic(ped, true, false);

      const dMat = new PBRMaterial(`ldev_mat_${dev.id}`, scene);
      dMat.albedoColor = Color3.FromHexString(dev.color);
      dMat.emissiveColor = Color3.FromHexString(dev.color).scale(1.1);
      dMat.roughness = 0.2;
      this.materials.push(dMat);

      const beacon = MeshBuilder.CreatePolyhedron(
        `ldev_bcn_${dev.id}`,
        { type: 1, size: dev.kind === 'exit' ? 0.58 : 0.42 },
        scene,
      );
      beacon.position.y = 1.65;
      beacon.material = dMat;
      beacon.parent = node;
      inkOutline(beacon, 0.025, '#0F172A');
      this.meshes.push(beacon);

      const ring = MeshBuilder.CreateTorus(
        `ldev_ring_${dev.id}`,
        { diameter: dev.kind === 'exit' ? 4.4 : 2.8, thickness: 0.1, tessellation: 24 },
        scene,
      );
      ring.position.y = 0.04;
      ring.material = dMat;
      ring.parent = node;
      this.meshes.push(ring);

      this.deviceVisuals.set(dev.id, {
        id: dev.id,
        kind: dev.kind,
        root: node,
        beacon,
        mat: dMat,
        ring,
        baseHex: dev.color,
      });
    }
  }

  private buildBlock(
    scene: Scene,
    b: LabBlockDef,
    wallMat: PBRMaterial,
    wallTrimMat: PBRMaterial,
    crateMat: PBRMaterial,
    shelfMat: PBRMaterial,
    lockerMat: PBRMaterial,
    bedMat: PBRMaterial,
    bedBlanketMat: PBRMaterial,
    deskMat: PBRMaterial,
    hazardMat: PBRMaterial,
    registerStatic: (m: Mesh, outline?: boolean, shadowCast?: boolean) => Mesh,
  ): void {
    const node = new TransformNode(`blk_${b.id}`, scene);
    node.position.set(b.pos.x, b.pos.y, b.pos.z);
    node.parent = this.root;

    if (b.kind === 'wall') {
      const w = MeshBuilder.CreateBox(
        `w_${b.id}`,
        { width: b.size.x, height: b.size.y, depth: b.size.z },
        scene,
      );
      w.material = wallMat;
      w.parent = node;
      registerStatic(w, true, false);

      const cap = MeshBuilder.CreateBox(
        `wc_${b.id}`,
        { width: b.size.x + 0.12, height: 0.26, depth: b.size.z + 0.12 },
        scene,
      );
      cap.position.y = b.size.y * 0.5 - 0.12;
      cap.material = wallTrimMat;
      cap.parent = node;
      registerStatic(cap, false, false);
    } else if (b.kind === 'crate') {
      const box = MeshBuilder.CreateBox(
        `cr_${b.id}`,
        { width: b.size.x, height: b.size.y, depth: b.size.z },
        scene,
      );
      box.material = crateMat;
      box.parent = node;
      registerStatic(box, true, true);
    } else if (b.kind === 'shelf') {
      const frame = MeshBuilder.CreateBox(
        `sh_${b.id}`,
        { width: b.size.x, height: b.size.y, depth: b.size.z },
        scene,
      );
      frame.material = shelfMat;
      frame.parent = node;
      registerStatic(frame, true, true);
    } else if (b.kind === 'locker') {
      const lk = MeshBuilder.CreateBox(
        `lk_${b.id}`,
        { width: b.size.x, height: b.size.y, depth: b.size.z },
        scene,
      );
      lk.material = lockerMat;
      lk.parent = node;
      registerStatic(lk, true, true);
    } else if (b.kind === 'bed') {
      const base = MeshBuilder.CreateBox(
        `bd_${b.id}`,
        { width: b.size.x, height: b.size.y * 0.65, depth: b.size.z },
        scene,
      );
      base.position.y = -0.15;
      base.material = bedMat;
      base.parent = node;
      registerStatic(base, true, true);

      const blank = MeshBuilder.CreateBox(
        `bl_${b.id}`,
        { width: b.size.x * 0.72, height: b.size.y * 0.45, depth: b.size.z * 0.94 },
        scene,
      );
      blank.position.set(0.3, 0.25, 0);
      blank.material = bedBlanketMat;
      blank.parent = node;
      registerStatic(blank, true, false);
    } else if (b.kind === 'bio_tank') {
      const capB = MeshBuilder.CreateCylinder(
        `bt_b_${b.id}`,
        { height: 0.45, diameter: b.size.x, tessellation: 14 },
        scene,
      );
      capB.position.y = -b.size.y * 0.5 + 0.22;
      capB.material = wallTrimMat;
      capB.parent = node;
      registerStatic(capB, true, false);

      const capT = MeshBuilder.CreateCylinder(
        `bt_t_${b.id}`,
        { height: 0.45, diameter: b.size.x, tessellation: 14 },
        scene,
      );
      capT.position.y = b.size.y * 0.5 - 0.22;
      capT.material = wallTrimMat;
      capT.parent = node;
      registerStatic(capT, true, false);

      const bioMat = new PBRMaterial(`bt_m_${b.id}`, scene);
      const col = Color3.FromHexString(b.color || '#22C55E');
      bioMat.albedoColor = col;
      bioMat.emissiveColor = col.scale(0.85);
      bioMat.alpha = 0.58;
      bioMat.roughness = 0.12;
      this.materials.push(bioMat);

      const glass = MeshBuilder.CreateCylinder(
        `bt_g_${b.id}`,
        { height: b.size.y - 0.8, diameter: b.size.x * 0.84, tessellation: 14 },
        scene,
      );
      glass.material = bioMat;
      glass.parent = node;
      registerStatic(glass, false, false);
    } else if (b.kind === 'generator') {
      const body = MeshBuilder.CreateCylinder(
        `gn_b_${b.id}`,
        { height: b.size.y * 0.8, diameter: b.size.x * 0.9, tessellation: 12 },
        scene,
      );
      body.material = hazardMat;
      body.parent = node;
      registerStatic(body, true, true);

      const rotor = new TransformNode(`gn_rot_${b.id}`, scene);
      rotor.position.y = b.size.y * 0.48;
      rotor.parent = node;
      const blade = MeshBuilder.CreateBox(
        `gn_bl_${b.id}`,
        { width: b.size.x * 0.88, height: 0.28, depth: 0.5 },
        scene,
      );
      blade.material = wallTrimMat;
      blade.parent = rotor;
      this.meshes.push(blade);
      this.spinners.push(rotor);
    } else if (b.kind === 'lab_table' || b.kind === 'security_desk') {
      const desk = MeshBuilder.CreateBox(
        `dk_${b.id}`,
        { width: b.size.x, height: b.size.y, depth: b.size.z },
        scene,
      );
      desk.material = deskMat;
      desk.parent = node;
      registerStatic(desk, true, true);

      const scrMat = new PBRMaterial(`dk_scr_m_${b.id}`, scene);
      const c = Color3.FromHexString(b.color || '#38BDF8');
      scrMat.albedoColor = c;
      scrMat.emissiveColor = c.scale(0.8);
      this.materials.push(scrMat);

      const strip = MeshBuilder.CreateBox(
        `dk_s_${b.id}`,
        { width: b.size.x * 0.72, height: 0.24, depth: b.size.z * 0.48 },
        scene,
      );
      strip.position.y = b.size.y * 0.5 + 0.12;
      strip.material = scrMat;
      strip.parent = node;
      registerStatic(strip, false, false);
    } else if (b.kind === 'pillar') {
      const pil = MeshBuilder.CreateCylinder(
        `pl_${b.id}`,
        { height: b.size.y, diameter: b.size.x, tessellation: 12 },
        scene,
      );
      pil.material = wallMat;
      pil.parent = node;
      registerStatic(pil, true, true);
    }
  }

  public updateLabDynamicState(
    infection: InfectionMatchState | undefined,
    elapsed: number,
    dt: number,
    hemiLight: HemisphericLight,
    keyLight: DirectionalLight,
    scene: Scene,
  ): void {
    // Rotate generator turbines
    for (const s of this.spinners) {
      const speed = infection?.blackoutActive ? 0.35 : 3.2;
      s.rotation.y += dt * speed;
    }

    // Blackout atmospheric lighting transition
    const targetBlackout = infection?.blackoutActive ? 1 : 0;
    this.blackoutFactor += (targetBlackout - this.blackoutFactor) * Math.min(1, dt * 4.5);

    hemiLight.intensity = 1.05 - this.blackoutFactor * 0.78;
    keyLight.intensity = 1.85 - this.blackoutFactor * 1.42;
    scene.fogDensity = 0.0042 + this.blackoutFactor * 0.016;
    const normFog = Color3.FromHexString('#1E293B');
    const darkFog = Color3.FromHexString('#05070D');
    scene.fogColor = Color3.Lerp(normFog, darkFog, this.blackoutFactor);

    for (const lm of this.lampMats) {
      const scale = (lm.isDark ? 0.3 : 0.72) * (1 - this.blackoutFactor * 0.88);
      lm.mat.emissiveColor = lm.baseColor.scale(scale);
    }

    if (!infection) return;

    // Animate doors (slide open/closed + lock crimson tint + exit green unlock)
    for (const d of infection.doors) {
      const vis = this.doorVisuals.get(d.id);
      if (!vis) continue;
      const targetY = d.open ? vis.openY : vis.closedY;
      vis.panel.position.y += (targetY - vis.panel.position.y) * Math.min(1, dt * 10);

      if (d.lockedTimer > 0) {
        const pulse = 0.8 + Math.sin(elapsed * 12) * 0.4;
        vis.mat.albedoColor = Color3.FromHexString('#EF4444');
        vis.mat.emissiveColor = Color3.FromHexString('#EF4444').scale(pulse);
      } else if (d.kind === 'exit') {
        const col = infection.exitUnlocked ? '#10B981' : '#EF4444';
        vis.mat.albedoColor = Color3.FromHexString(col);
        vis.mat.emissiveColor = Color3.FromHexString(col).scale(0.65);
      } else if (d.kind === 'lockable') {
        vis.mat.albedoColor = Color3.FromHexString('#F97316');
        vis.mat.emissiveColor = Color3.FromHexString('#F97316').scale(0.35);
      } else {
        vis.mat.albedoColor = Color3.FromHexString('#38BDF8');
        vis.mat.emissiveColor = Color3.FromHexString('#38BDF8').scale(0.42);
      }
    }

    // Animate objective terminals & utility consoles
    const objMap = new Map(infection.objectives.map((o) => [o.id, o]));
    for (const vis of this.deviceVisuals.values()) {
      vis.beacon.rotation.y += dt * 1.9;
      vis.beacon.position.y = 1.62 + Math.sin(elapsed * 3.0 + vis.root.position.x) * 0.14;

      if (vis.kind === 'objective') {
        const obj = objMap.get(vis.id);
        const visible = Boolean(obj && obj.active);
        vis.beacon.isVisible = visible;
        vis.ring.isVisible = visible;
        if (obj) {
          const hex = obj.completed ? '#10B981' : vis.baseHex;
          vis.mat.albedoColor = Color3.FromHexString(hex);
          vis.mat.emissiveColor = Color3.FromHexString(hex).scale(obj.completed ? 0.55 : 1.25);
        }
      } else if (vis.kind === 'generator') {
        const alarm = infection.blackoutActive && Math.sin(elapsed * 10) > 0;
        const hex = alarm ? '#EF4444' : vis.baseHex;
        vis.mat.albedoColor = Color3.FromHexString(hex);
        vis.mat.emissiveColor = Color3.FromHexString(hex).scale(infection.blackoutActive ? 1.5 : 0.9);
      } else if (vis.kind === 'radar') {
        const spinBoost = infection.radarActiveTimer > 0 ? 5.5 : 0.8;
        vis.beacon.rotation.y += dt * spinBoost;
      } else if (vis.kind === 'exit') {
        const hex = infection.exitUnlocked ? '#10B981' : '#EF4444';
        vis.mat.albedoColor = Color3.FromHexString(hex);
        vis.mat.emissiveColor = Color3.FromHexString(hex).scale(
          infection.exitUnlocked ? 1.3 + Math.sin(elapsed * 5) * 0.4 : 0.45,
        );
      }
    }
  }

  public dispose(scene?: Scene): void {
    this.doorVisuals.clear();
    this.deviceVisuals.clear();
    this.spinners = [];
    this.lampMats = [];
    this.blackoutFactor = 0;

    if (this.glowLayer) {
      this.glowLayer.dispose();
      this.glowLayer = null;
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
      scene.fogDensity = 0.0022;
    }
  }
}
