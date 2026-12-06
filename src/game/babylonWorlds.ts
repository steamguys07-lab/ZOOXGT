import {
  Color3,
  Color4,
  Curve3,
  DynamicTexture,
  GlowLayer,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  ParticleSystem,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { resolveWorldDef } from '../shared/levels.ts';
import {
  DynamicObstacleState,
  GraphicsQuality,
  ObstacleDef,
  TeamSimState,
  WorldDef,
  WorldId,
} from '../shared/types.ts';
import {
  getBasaltTexture,
  getCaveRockTexture,
  getCityDeckTexture,
  getConveyorTexture,
  getFinishTexture,
  getGraniteTexture,
  getHazardStripeTexture,
  getIceTexture,
  getJungleTexture,
  getMudTexture,
  getPortContainerTexture,
  getTetherTexture,
  getWoodTexture,
} from './babylonTextures.ts';

interface DynamicEntry {
  node: TransformNode;
  def: ObstacleDef;
  mesh?: Mesh;
  mat?: PBRMaterial;
  pivot?: TransformNode;
}

interface RopeEntry {
  tube: Mesh;
  mat: PBRMaterial;
  startCap: Mesh;
  endCap: Mesh;
}

export interface PanoramaHandle {
  root: TransformNode;
  update: (elapsed: number, dt: number) => void;
  dispose: () => void;
}

function inkOutline(mesh: Mesh, width = 0.045, hex = '#0F172A'): void {
  if (mesh.getTotalVertices() <= 0) return;
  mesh.renderOutline = true;
  mesh.outlineWidth = width;
  mesh.outlineColor = Color3.FromHexString(hex);
}

export function buildCalmSkyCloudsScene(
  scene: Scene,
  _quality: GraphicsQuality = 'medium',
  withPartyProps = false,
): PanoramaHandle {
  const root = new TransformNode('calm_sky_root', scene);
  const disposables: { dispose: () => void }[] = [];
  const floaters: { node: TransformNode; baseX: number; baseY: number; speed: number; spin: number }[] = [];

  const skyTex = new DynamicTexture('studio_sky_tex', { width: 64, height: 512 }, scene, false);
  const ctx = skyTex.getContext() as CanvasRenderingContext2D;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#7C2D12');
  grad.addColorStop(0.24, '#C2410C');
  grad.addColorStop(0.50, '#EA580C');
  grad.addColorStop(0.72, '#FB923C');
  grad.addColorStop(0.88, '#FDBA74');
  grad.addColorStop(1, '#FEF08A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  const sunGlow = ctx.createRadialGradient(32, 340, 2, 32, 340, 56);
  sunGlow.addColorStop(0, 'rgba(254, 249, 195, 0.85)');
  sunGlow.addColorStop(0.5, 'rgba(253, 186, 116, 0.35)');
  sunGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 270, 64, 150);
  skyTex.update();

  const skyMat = new StandardMaterial('studio_sky_mat', scene);
  skyMat.disableLighting = true;
  skyMat.emissiveTexture = skyTex;
  skyMat.backFaceCulling = false;

  const skyDome = MeshBuilder.CreateSphere(
    'studio_sky_dome',
    { diameter: 220, segments: 20, sideOrientation: Mesh.BACKSIDE },
    scene,
  );
  skyDome.material = skyMat;
  skyDome.isPickable = false;
  skyDome.parent = root;
  disposables.push(skyTex, skyMat, skyDome);

  scene.clearColor = Color4.FromHexString('#EA580CFF');
  scene.fogMode = Scene.FOGMODE_NONE;

  const sunMat = new StandardMaterial('sunset_orb_mat', scene);
  sunMat.disableLighting = true;
  sunMat.emissiveColor = Color3.FromHexString('#FEF08A');
  const sunOrb = MeshBuilder.CreateDisc('sunset_orb', { radius: 8.5, tessellation: 32 }, scene);
  sunOrb.position.set(0, 8.8, -58);
  sunOrb.material = sunMat;
  sunOrb.isPickable = false;
  sunOrb.parent = root;
  disposables.push(sunMat, sunOrb);

  const stageTex = new DynamicTexture('studio_stage_tex', { width: 256, height: 256 }, scene, false);
  const sCtx = stageTex.getContext() as CanvasRenderingContext2D;
  const sGrad = sCtx.createRadialGradient(128, 128, 8, 128, 128, 124);
  sGrad.addColorStop(0, 'rgba(254, 240, 138, 0.96)');
  sGrad.addColorStop(0.45, 'rgba(251, 146, 60, 0.84)');
  sGrad.addColorStop(0.78, 'rgba(234, 88, 12, 0.45)');
  sGrad.addColorStop(1, 'rgba(194, 65, 12, 0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 256, 256);
  stageTex.hasAlpha = true;
  stageTex.update();

  const stageMat = new StandardMaterial('studio_stage_mat', scene);
  stageMat.diffuseTexture = stageTex;
  stageMat.opacityTexture = stageTex;
  stageMat.emissiveTexture = stageTex;
  stageMat.emissiveColor = new Color3(1.0, 0.85, 0.65);
  stageMat.disableLighting = true;
  stageMat.useAlphaFromDiffuseTexture = true;

  const stageFloor = MeshBuilder.CreateDisc(
    'studio_stage_floor',
    { radius: 9.5, tessellation: 36 },
    scene,
  );
  stageFloor.rotation.x = Math.PI / 2;
  stageFloor.position.set(0, -0.06, 0);
  stageFloor.material = stageMat;
  stageFloor.receiveShadows = true;
  stageFloor.parent = root;
  disposables.push(stageTex, stageMat, stageFloor);

  const shadowTex = new DynamicTexture('studio_char_shadow_tex', { width: 128, height: 128 }, scene, false);
  const shCtx = shadowTex.getContext() as CanvasRenderingContext2D;
  const shGrad = shCtx.createRadialGradient(64, 64, 10, 64, 64, 58);
  shGrad.addColorStop(0, 'rgba(28, 13, 6, 0.44)');
  shGrad.addColorStop(0.65, 'rgba(28, 13, 6, 0.18)');
  shGrad.addColorStop(1, 'rgba(28, 13, 6, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  shadowTex.hasAlpha = true;
  shadowTex.update();

  const shadowMat = new StandardMaterial('studio_char_shadow_mat', scene);
  shadowMat.diffuseTexture = shadowTex;
  shadowMat.opacityTexture = shadowTex;
  shadowMat.disableLighting = true;
  shadowMat.useAlphaFromDiffuseTexture = true;

  const charShadow = MeshBuilder.CreateDisc(
    'studio_char_shadow',
    { radius: 0.85, tessellation: 24 },
    scene,
  );
  charShadow.rotation.x = Math.PI / 2;
  charShadow.position.set(0, 0.015, withPartyProps ? 0.25 : 0);
  charShadow.material = shadowMat;
  charShadow.parent = root;
  disposables.push(shadowTex, shadowMat, charShadow);

  if (withPartyProps) {
    const padMat = new StandardMaterial('home_pad_mat', scene);
    padMat.diffuseColor = Color3.FromHexString('#9A3412');
    padMat.emissiveColor = Color3.FromHexString('#EA580C').scale(0.32);
    padMat.specularColor = new Color3(0.2, 0.16, 0.12);

    const goldRingMat = new StandardMaterial('home_gold_ring_mat', scene);
    goldRingMat.diffuseColor = Color3.FromHexString('#FBBF24');
    goldRingMat.emissiveColor = Color3.FromHexString('#F59E0B').scale(0.45);

    const coralMat = new StandardMaterial('home_coral_mat', scene);
    coralMat.diffuseColor = Color3.FromHexString('#FB7185');
    coralMat.emissiveColor = Color3.FromHexString('#F97316').scale(0.42);

    const cloudMat = new StandardMaterial('home_cloud_mat', scene);
    cloudMat.diffuseColor = Color3.FromHexString('#FFEDD5');
    cloudMat.emissiveColor = Color3.FromHexString('#FED7AA').scale(0.68);
    cloudMat.specularColor = Color3.Black();

    const mintMat = new StandardMaterial('home_mint_mat', scene);
    mintMat.diffuseColor = Color3.FromHexString('#F59E0B');
    const rockMat = new StandardMaterial('home_rock_mat', scene);
    rockMat.diffuseColor = Color3.FromHexString('#7C2D12');

    disposables.push(padMat, goldRingMat, coralMat, cloudMat, mintMat, rockMat);

    const mainPad = MeshBuilder.CreateCylinder(
      'home_main_pad',
      { height: 0.22, diameter: 4.5, tessellation: 32 },
      scene,
    );
    mainPad.position.set(0, -0.14, -0.35);
    mainPad.material = padMat;
    mainPad.receiveShadows = true;
    mainPad.parent = root;
    inkOutline(mainPad, 0.028, '#1C0D06');

    const goldTrim = MeshBuilder.CreateTorus(
      'home_gold_trim',
      { diameter: 4.55, thickness: 0.13, tessellation: 32 },
      scene,
    );
    goldTrim.position.set(0, -0.04, -0.35);
    goldTrim.material = goldRingMat;
    goldTrim.parent = root;
    inkOutline(goldTrim, 0.022, '#1C0D06');
    disposables.push(mainPad, goldTrim);

    const propCoords: [number, number, number, number, 'cloud' | 'island' | 'star'][] = [
      [-6.8, 3.8, -12, 1.15, 'cloud'],
      [7.4, 4.3, -14, 1.3, 'cloud'],
      [-2.6, 5.5, -16, 1.45, 'cloud'],
      [4.0, 2.9, -11, 0.95, 'cloud'],
      [-5.8, 0.7, -9.5, 0.95, 'island'],
      [6.0, 1.0, -10.2, 1.05, 'island'],
      [-4.1, 2.7, -8.0, 0.85, 'star'],
      [4.2, 3.0, -8.5, 0.9, 'star'],
    ];

    propCoords.forEach(([px, py, pz, sc, kind], idx) => {
      const n = new TransformNode(`home_prop_${idx}`, scene);
      n.position.set(px, py, pz);
      n.scaling.setAll(sc);
      n.parent = root;

      if (kind === 'cloud') {
        for (const [ox, oy, d] of [[0, 0.2, 1.8], [-0.9, -0.05, 1.3], [0.95, -0.05, 1.35]] as [number, number, number][]) {
          const puff = MeshBuilder.CreateSphere(`hc_${idx}_${ox}`, { diameter: d, segments: 10 }, scene);
          puff.position.set(ox, oy, 0);
          puff.scaling.y = 0.72;
          puff.material = cloudMat;
          puff.parent = n;
          disposables.push(puff);
        }
        floaters.push({ node: n, baseX: px, baseY: py, speed: 0.4 + idx * 0.08, spin: 0 });
      } else if (kind === 'island') {
        const top = MeshBuilder.CreateCylinder(`hi_t_${idx}`, { height: 0.35, diameter: 2.1, tessellation: 14 }, scene);
        top.material = mintMat;
        top.parent = n;
        inkOutline(top, 0.03, '#1C0D06');
        const bot = MeshBuilder.CreateCylinder(`hi_b_${idx}`, { height: 0.85, diameterTop: 1.9, diameterBottom: 0.7, tessellation: 10 }, scene);
        bot.position.y = -0.55;
        bot.material = rockMat;
        bot.parent = n;
        inkOutline(bot, 0.03, '#1C0D06');
        disposables.push(top, bot);
        floaters.push({ node: n, baseX: px, baseY: py, speed: 0.9, spin: 0.25 });
      } else {
        const ring = MeshBuilder.CreateTorus(`hs_r_${idx}`, { diameter: 0.9, thickness: 0.16, tessellation: 16 }, scene);
        ring.material = idx % 2 === 0 ? goldRingMat : coralMat;
        ring.parent = n;
        inkOutline(ring, 0.024, '#1C0D06');
        const core = MeshBuilder.CreateSphere(`hs_c_${idx}`, { diameter: 0.42, segments: 10 }, scene);
        core.material = goldRingMat;
        core.parent = n;
        disposables.push(ring, core);
        floaters.push({ node: n, baseX: px, baseY: py, speed: 1.3, spin: 1.1 });
      }
    });
  }

  return {
    root,
    update: (elapsed: number, dt: number) => {
      const pulse = 1 + Math.sin(elapsed * 1.4) * 0.02;
      charShadow.scaling.set(pulse, pulse, 1);
      for (const f of floaters) {
        f.node.position.y = f.baseY + Math.sin(elapsed * f.speed + f.baseX) * 0.22;
        if (f.spin !== 0) {
          f.node.rotation.y += dt * f.spin;
        }
      }
    },
    dispose: () => {
      root.dispose(false, false);
      for (const d of disposables) d.dispose();
    },
  };
}

function makeIslandSkyTexture(scene: Scene, topHex: string, botHex: string): DynamicTexture {
  const tex = new DynamicTexture('sky_island_tex', { width: 64, height: 512 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.55, botHex);
  grad.addColorStop(0.84, '#FEF08A');
  grad.addColorStop(1, '#BAE6FD');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);

  const sunGrad = ctx.createRadialGradient(32, 290, 2, 32, 290, 48);
  sunGrad.addColorStop(0, 'rgba(254, 249, 195, 0.85)');
  sunGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 230, 64, 130);
  tex.update();
  return tex;
}

function makeSoftParticleTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('soft_particle', { width: 64, height: 64 }, scene, false);
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  tex.update();
  return tex;
}

export function buildPanoramaSceneryOnly(
  scene: Scene,
  worldId: WorldId,
  quality: GraphicsQuality,
  _shadowGen?: ShadowGenerator | null,
): PanoramaHandle {
  const def = resolveWorldDef(worldId);
  const root = new TransformNode('panorama_island', scene);
  const disposables: { dispose: () => void }[] = [];
  const animatedSpinners: { node: TransformNode; speed: number; basePhase: number }[] = [];
  const floatClouds: { node: TransformNode; baseY: number; speed: number; phase: number }[] = [];
  let lavaMat: PBRMaterial | null = null;
  let waterfallMat: PBRMaterial | null = null;
  let emberSys: ParticleSystem | null = null;

  // Tropical sunlit sky dome enclosing entire 440m island
  const skyTex = makeIslandSkyTexture(scene, def.skyTop, def.skyBottom);
  const skyMat = new StandardMaterial('sky_mat_island', scene);
  skyMat.disableLighting = true;
  skyMat.emissiveTexture = skyTex;
  skyMat.backFaceCulling = false;
  const skyDome = MeshBuilder.CreateSphere(
    'sky_dome_island',
    { diameter: 960, segments: 18, sideOrientation: Mesh.BACKSIDE },
    scene,
  );
  skyDome.position.set(0, 10, -210);
  skyDome.material = skyMat;
  skyDome.isPickable = false;
  skyDome.parent = root;
  disposables.push(skyTex, skyMat, skyDome);

  scene.clearColor = Color4.FromHexString(`${def.fogColor}FF`);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = Color3.FromHexString(def.fogColor);
  scene.fogDensity = 0.0022;

  // Shared scenery PBR materials
  const seaMat = new PBRMaterial('isl_sea_mat', scene);
  seaMat.albedoColor = Color3.FromHexString('#0284C7');
  seaMat.roughness = 0.16;
  seaMat.metallic = 0.35;

  const woodMat = new PBRMaterial('isl_wood_mat', scene);
  woodMat.albedoColor = Color3.FromHexString('#78350F');
  woodMat.roughness = 0.85;

  const containerRed = new PBRMaterial('isl_cont_red', scene);
  containerRed.albedoColor = Color3.FromHexString('#DC2626');
  containerRed.roughness = 0.52;

  const containerBlue = new PBRMaterial('isl_cont_blue', scene);
  containerBlue.albedoColor = Color3.FromHexString('#0284C7');
  containerBlue.roughness = 0.52;

  const craneMat = new PBRMaterial('isl_crane', scene);
  craneMat.albedoColor = Color3.FromHexString('#D97706');
  craneMat.metallic = 0.55;
  craneMat.roughness = 0.35;

  const rockMat = new PBRMaterial('isl_rock', scene);
  rockMat.albedoColor = Color3.FromHexString('#44403C');
  rockMat.roughness = 0.9;

  const leafMat = new PBRMaterial('isl_leaf', scene);
  leafMat.albedoColor = Color3.FromHexString('#15803D');
  leafMat.roughness = 0.72;

  waterfallMat = new PBRMaterial('isl_waterf', scene);
  waterfallMat.albedoColor = Color3.FromHexString('#38BDF8');
  waterfallMat.emissiveColor = Color3.FromHexString('#0EA5E9').scale(0.85);
  waterfallMat.roughness = 0.18;

  const steelMat = new PBRMaterial('isl_steel', scene);
  steelMat.albedoColor = Color3.FromHexString('#334155');
  steelMat.metallic = 0.7;
  steelMat.roughness = 0.36;

  const caveMat = new PBRMaterial('isl_cave', scene);
  caveMat.albedoColor = Color3.FromHexString('#1E1B4B');
  caveMat.roughness = 0.88;

  const crystalMat = new PBRMaterial('isl_crystal', scene);
  crystalMat.albedoColor = Color3.FromHexString('#38BDF8');
  crystalMat.emissiveColor = Color3.FromHexString('#06B6D4').scale(1.1);
  crystalMat.roughness = 0.15;

  const obsidianMat = new PBRMaterial('isl_obs', scene);
  obsidianMat.albedoColor = Color3.FromHexString('#1C1917');
  obsidianMat.roughness = 0.78;

  lavaMat = new PBRMaterial('isl_lava', scene);
  lavaMat.albedoColor = Color3.FromHexString('#EA580C');
  lavaMat.emissiveColor = Color3.FromHexString('#F97316').scale(1.35);
  lavaMat.roughness = 0.25;

  const cloudMat = new PBRMaterial('isl_cloud', scene);
  cloudMat.albedoColor = Color3.FromHexString('#F8FAFC');
  cloudMat.emissiveColor = Color3.FromHexString('#E2E8F0').scale(0.3);
  cloudMat.roughness = 0.95;

  const goldMat = new PBRMaterial('isl_gold', scene);
  goldMat.albedoColor = Color3.FromHexString('#F59E0B');
  goldMat.metallic = 0.8;
  goldMat.roughness = 0.25;

  disposables.push(
    seaMat,
    woodMat,
    containerRed,
    containerBlue,
    craneMat,
    rockMat,
    leafMat,
    waterfallMat,
    steelMat,
    caveMat,
    crystalMat,
    obsidianMat,
    lavaMat,
    cloudMat,
    goldMat,
  );

  const placeStatic = (m: Mesh, px: number, py: number, pz: number, mat: PBRMaterial) => {
    m.position.set(px, py, pz);
    m.material = mat;
    m.parent = root;
    m.freezeWorldMatrix();
    disposables.push(m);
    return m;
  };

  // Continuous ocean surrounding the island
  const sea = MeshBuilder.CreateGround('isl_ocean', { width: 920, height: 920 }, scene);
  placeStatic(sea, 0, -9.5, -210, seaMat);

  // 1. PORTO ABBANDONATO (z: +15 to -52): shipping containers & harbor cranes
  const portItems: [number, number, number, boolean][] = [
    [-26, -4.5, 4, true],
    [26, -4.5, -6, false],
    [-25, -4.5, -22, false],
    [25, -4.5, -34, true],
  ];
  portItems.forEach(([x, y, z, isRed], idx) => {
    const c1 = MeshBuilder.CreateBox(`sc_cont1_${idx}`, { width: 5.5, height: 4.5, depth: 10 }, scene);
    placeStatic(c1, x, y, z, isRed ? containerRed : containerBlue);
    const c2 = MeshBuilder.CreateBox(`sc_cont2_${idx}`, { width: 5.2, height: 4.2, depth: 9.5 }, scene);
    placeStatic(c2, x, y + 4.4, z, isRed ? containerBlue : craneMat);
  });

  for (const [cx, cz, dir] of [[-28, -14, 0.3], [28, -28, -0.35]] as [number, number, number][]) {
    const mast = MeshBuilder.CreateBox(`p_cr_m_${cx}`, { width: 2.0, height: 32, depth: 2.0 }, scene);
    placeStatic(mast, cx, 7, cz, craneMat);
    const piv = new TransformNode(`p_cr_p_${cx}`, scene);
    piv.position.set(cx, 23, cz);
    piv.parent = root;
    const jib = MeshBuilder.CreateBox(`p_cr_j_${cx}`, { width: 20, height: 1.4, depth: 1.5 }, scene);
    jib.position.x = cx < 0 ? 5 : -5;
    jib.material = craneMat;
    jib.parent = piv;
    disposables.push(jib);
    animatedSpinners.push({ node: piv, speed: dir, basePhase: cx });
  }

  // 2. GIUNGLA (z: -52 to -116): cliffs, waterfalls, palm clusters
  for (const [cx, cz] of [[-26, -72], [26, -88], [-25, -104]] as [number, number][]) {
    const cliff = MeshBuilder.CreateCylinder(
      `j_cliff_${cz}`,
      { height: 28, diameterTop: 9, diameterBottom: 15, tessellation: 7 },
      scene,
    );
    placeStatic(cliff, cx, 4, cz, rockMat);
    const wf = MeshBuilder.CreateBox(`j_wf_${cz}`, { width: 3.4, height: 22, depth: 0.8 }, scene);
    placeStatic(wf, cx > 0 ? cx - 4.4 : cx + 4.4, 2, cz, waterfallMat);
  }

  const palmCount = quality === 'low' ? 8 : 14;
  for (let i = 0; i < palmCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const px = side * (20 + (i % 3) * 5);
    const pz = -56 - i * 4.2;
    const trunk = MeshBuilder.CreateCylinder(`palm_t_${i}`, { height: 10, diameterTop: 0.7, diameterBottom: 1.1, tessellation: 6 }, scene);
    placeStatic(trunk, px, 2, pz, woodMat);
    const crown = MeshBuilder.CreateCylinder(`palm_c_${i}`, { height: 2.8, diameterTop: 0.4, diameterBottom: 5.5, tessellation: 6 }, scene);
    placeStatic(crown, px, 7.2, pz, leafMat);
  }

  // 3. FABBRICA (z: -116 to -182): overhead steel gantries & smokestacks
  for (const gz of [-130, -152, -172]) {
    for (const side of [-1, 1]) {
      const leg = MeshBuilder.CreateBox(`f_leg_${gz}_${side}`, { width: 2.2, height: 26, depth: 2.2 }, scene);
      placeStatic(leg, side * 19, 10, gz, steelMat);
    }
    const cross = MeshBuilder.CreateBox(`f_top_${gz}`, { width: 40, height: 2.0, depth: 2.2 }, scene);
    placeStatic(cross, 0, 23, gz, craneMat);
  }
  for (const [sx, sz] of [[-25, -140], [26, -162]] as [number, number][]) {
    const stack = MeshBuilder.CreateCylinder(`f_stk_${sz}`, { height: 34, diameterTop: 3.2, diameterBottom: 4.8, tessellation: 10 }, scene);
    placeStatic(stack, sx, 8, sz, steelMat);
    const ring = MeshBuilder.CreateCylinder(`f_str_${sz}`, { height: 2.0, diameter: 3.6, tessellation: 10 }, scene);
    placeStatic(ring, sx, 22, sz, craneMat);
  }

  // 4. GROTTE SOTTERRANEE (z: -182 to -246): wide rock arches overhead + glowing crystals
  for (let i = 0; i < 6; i++) {
    const cz = -190 - i * 10;
    for (const side of [-1, 1]) {
      const wall = MeshBuilder.CreateCylinder(
        `c_wall_${i}_${side}`,
        { height: 28, diameterTop: 7, diameterBottom: 11, tessellation: 6 },
        scene,
      );
      placeStatic(wall, side * 21, 9, cz, caveMat);

      const shard = MeshBuilder.CreateCylinder(
        `c_shard_${i}_${side}`,
        { height: 5.5 + (i % 3) * 1.5, diameterTop: 0.2, diameterBottom: 2.0, tessellation: 5 },
        scene,
      );
      shard.rotation.z = side * 0.45;
      placeStatic(shard, side * 16.5, 6 + (i % 2) * 3, cz - 2, crystalMat);
    }
    const arch = MeshBuilder.CreateBox(`c_roof_${i}`, { width: 44, height: 3.5, depth: 5.5 }, scene);
    placeStatic(arch, 0, 23.5, cz, caveMat);
  }

  // 5. ZONA VULCANICA (z: -246 to -308): glowing lava lake + volcano cone + obsidian monoliths
  const lavaPool = MeshBuilder.CreateGround('vol_caldera', { width: 88, height: 74 }, scene);
  placeStatic(lavaPool, 0, -5.2, -278, lavaMat);

  const volCone = MeshBuilder.CreateCylinder(
    'isl_volcano_cone',
    { height: 74, diameterTop: 18, diameterBottom: 74, tessellation: 12 },
    scene,
  );
  placeStatic(volCone, 44, 24, -282, obsidianMat);
  const crater = MeshBuilder.CreateDisc('isl_vol_crater', { radius: 8.5, tessellation: 14 }, scene);
  crater.rotation.x = Math.PI / 2;
  placeStatic(crater, 44, 61.2, -282, lavaMat);

  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const mono = MeshBuilder.CreateCylinder(
      `v_mono_${i}`,
      { height: 22 + (i % 3) * 6, diameterTop: 2.6, diameterBottom: 5.2, tessellation: 6 },
      scene,
    );
    placeStatic(mono, side * (22 + (i % 3) * 4), 4, -254 - i * 6.5, obsidianMat);
  }

  if (quality !== 'low') {
    const pTex = makeSoftParticleTexture(scene);
    disposables.push(pTex);
    emberSys = new ParticleSystem('isl_vol_embers', 60, scene);
    emberSys.particleTexture = pTex;
    emberSys.emitter = new Vector3(0, -3, -278);
    emberSys.minEmitBox = new Vector3(-24, 0, -28);
    emberSys.maxEmitBox = new Vector3(24, 0, 28);
    emberSys.color1 = new Color4(1, 0.55, 0.1, 0.85);
    emberSys.color2 = new Color4(1, 0.25, 0.05, 0.75);
    emberSys.minSize = 0.22;
    emberSys.maxSize = 0.55;
    emberSys.minLifeTime = 2.0;
    emberSys.maxLifeTime = 4.0;
    emberSys.emitRate = 18;
    emberSys.direction1 = new Vector3(-0.8, 3.8, -0.8);
    emberSys.direction2 = new Vector3(0.8, 6.5, 0.8);
    emberSys.start();
  }

  // 6. PONTI SOSPESI (z: -308 to -366): sky pylons & floating clouds
  for (const [px, pz] of [[-16, -326], [16, -326], [-16, -352], [16, -352]] as [number, number][]) {
    const pylon = MeshBuilder.CreateBox(`b_pyl_${px}_${pz}`, { width: 2.0, height: 34, depth: 2.0 }, scene);
    placeStatic(pylon, px, 10, pz, woodMat);
  }

  for (let i = 0; i < 8; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const cl = new TransformNode(`sky_cl_${i}`, scene);
    const cy = 6 + (i % 3) * 4.5;
    cl.position.set(side * (19 + (i % 3) * 5), cy, -314 - i * 7);
    cl.parent = root;
    for (const [ox, d] of [[-1.6, 2.8], [0, 3.6], [1.6, 2.6]] as [number, number][]) {
      const puff = MeshBuilder.CreateSphere(`cl_p_${i}_${ox}`, { diameter: d, segments: 8 }, scene);
      puff.position.x = ox;
      puff.scaling.y = 0.6;
      puff.material = cloudMat;
      puff.parent = cl;
      disposables.push(puff);
    }
    floatClouds.push({ node: cl, baseY: cy, speed: 0.65 + i * 0.1, phase: i * 1.1 });
  }

  // 7. AREA FINALE (z: -366 to -432): colosseum columns & rotating golden gears
  for (let i = 0; i < 6; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const col = MeshBuilder.CreateCylinder(
      `a_col_${i}`,
      { height: 22, diameter: 2.6, tessellation: 10 },
      scene,
    );
    placeStatic(col, side * 20, 21, -378 - Math.floor(i / 2) * 18, steelMat);
    const cap = MeshBuilder.CreateSphere(`a_cap_${i}`, { diameter: 3.0, segments: 8 }, scene);
    placeStatic(cap, side * 20, 32.5, -378 - Math.floor(i / 2) * 18, goldMat);
  }
  for (const [gx, gz, spd] of [[-24, -400, 0.5], [24, -400, -0.5]] as [number, number, number][]) {
    const gp = new TransformNode(`a_gear_${gx}`, scene);
    gp.position.set(gx, 25, gz);
    gp.parent = root;
    const rim = MeshBuilder.CreateTorus(`a_gr_${gx}`, { diameter: 9, thickness: 1.4, tessellation: 16 }, scene);
    rim.rotation.y = Math.PI / 2;
    rim.material = goldMat;
    rim.parent = gp;
    const spoke = MeshBuilder.CreateBox(`a_gs_${gx}`, { width: 1.2, height: 8.5, depth: 1.4 }, scene);
    spoke.material = steelMat;
    spoke.parent = gp;
    disposables.push(rim, spoke);
    animatedSpinners.push({ node: gp, speed: spd, basePhase: 0 });
  }

  return {
    root,
    update: (elapsed: number, _dt: number) => {
      for (const s of animatedSpinners) {
        if (s.node.name.startsWith('a_gear_')) {
          s.node.rotation.x = s.basePhase + elapsed * s.speed;
        } else {
          s.node.rotation.y = s.basePhase + elapsed * s.speed;
        }
      }
      if (lavaMat) {
        const pulse = 1.15 + Math.sin(elapsed * 2.4) * 0.35;
        lavaMat.emissiveColor = Color3.FromHexString('#F97316').scale(pulse);
      }
      if (waterfallMat) {
        const shimmer = 0.75 + Math.sin(elapsed * 4.5) * 0.25;
        waterfallMat.emissiveColor = Color3.FromHexString('#0EA5E9').scale(shimmer);
      }
      for (const c of floatClouds) {
        c.node.position.y = c.baseY + Math.sin(elapsed * c.speed + c.phase) * 0.7;
      }
    },
    dispose: () => {
      if (emberSys) {
        emberSys.stop();
        emberSys.dispose();
      }
      root.dispose(false, false);
      for (const d of disposables) d.dispose();
    },
  };
}

export class BabylonWorldBuilder {
  private root: TransformNode | null = null;
  private panorama: PanoramaHandle | null = null;
  private glowLayer: GlowLayer | null = null;
  private dynamicEntries: Map<string, DynamicEntry> = new Map();
  private ropes: Map<number, RopeEntry> = new Map();
  private textures: Texture[] = [];
  private materials: (PBRMaterial | StandardMaterial)[] = [];
  private materialCache: Map<string, PBRMaterial> = new Map();
  private animatedConveyors: { tex: DynamicTexture; dirSign: number }[] = [];
  private meshes: Mesh[] = [];
  private rotorNodes: TransformNode[] = [];

  public buildWorld(
    scene: Scene,
    worldDef: WorldDef,
    quality: GraphicsQuality,
    isSoftwareGl: boolean,
    shadowGen?: ShadowGenerator | null,
  ): void {
    this.dispose(scene);

    if (!isSoftwareGl && quality !== 'low') {
      this.glowLayer = new GlowLayer('world_glow', scene, {
        mainTextureSamples: quality === 'high' ? 4 : 2,
        blurKernelSize: quality === 'high' ? 44 : 28,
      });
      this.glowLayer.intensity = 0.5;
    }

    this.panorama = buildPanoramaSceneryOnly(scene, worldDef.id, quality, shadowGen);
    this.root = new TransformNode(`world_${worldDef.id}`, scene);

    const portTex = getPortContainerTexture(scene);
    const jungleTex = getJungleTexture(scene);
    const cityTex = getCityDeckTexture(scene);
    const caveTex = getCaveRockTexture(scene);
    const basaltTex = getBasaltTexture(scene);
    const graniteTex = getGraniteTexture(scene);
    const woodTex = getWoodTexture(scene);
    const mudTex = getMudTexture(scene);
    const finishTex = getFinishTexture(scene);
    const hazardTex = getHazardStripeTexture(scene);
    const iceTex = getIceTexture(scene);
    const convFwdTex = getConveyorTexture(scene);
    const convBackTex = getConveyorTexture(scene);
    this.textures.push(
      portTex,
      jungleTex,
      cityTex,
      caveTex,
      basaltTex,
      graniteTex,
      woodTex,
      mudTex,
      finishTex,
      hazardTex,
      iceTex,
      convFwdTex,
      convBackTex,
    );
    this.animatedConveyors.push(
      { tex: convFwdTex, dirSign: 1 },
      { tex: convBackTex, dirSign: -1 },
    );

    const titaniumMat = new PBRMaterial('obs_titanium', scene);
    titaniumMat.albedoColor = Color3.FromHexString('#CBD5E1');
    titaniumMat.metallic = 0.82;
    titaniumMat.roughness = 0.28;

    const darkFrameMat = new PBRMaterial('obs_dark_frame', scene);
    darkFrameMat.albedoColor = Color3.FromHexString('#0F172A');
    darkFrameMat.metallic = 0.65;
    darkFrameMat.roughness = 0.4;

    const hazardMat = new PBRMaterial('obs_hazard', scene);
    hazardMat.albedoTexture = hazardTex;
    hazardMat.roughness = 0.45;
    hazardMat.metallic = 0.3;

    const finishDeckMat = new PBRMaterial('obs_finish_deck', scene);
    finishDeckMat.albedoTexture = finishTex;
    finishDeckMat.roughness = 0.35;
    finishDeckMat.metallic = 0.1;

    const mudMat = new PBRMaterial('obs_mud_mat', scene);
    mudMat.albedoTexture = mudTex;
    mudMat.roughness = 0.24;
    mudMat.metallic = 0.05;

    const convFwdMat = new PBRMaterial('obs_conv_fwd', scene);
    convFwdMat.albedoTexture = convFwdTex;
    convFwdMat.roughness = 0.48;
    convFwdMat.metallic = 0.25;

    const convBackMat = new PBRMaterial('obs_conv_back', scene);
    convBackMat.albedoTexture = convBackTex;
    convBackMat.roughness = 0.48;
    convBackMat.metallic = 0.25;

    this.materials.push(titaniumMat, darkFrameMat, hazardMat, finishDeckMat, mudMat, convFwdMat, convBackMat);

    const getBiomeTex = (def: ObstacleDef): DynamicTexture => {
      if (def.style === 'wood_bridge') return woodTex;
      if (def.biome === 'port') return portTex;
      if (def.biome === 'jungle') return jungleTex;
      if (def.biome === 'factory') return cityTex;
      if (def.biome === 'caves') return caveTex;
      if (def.biome === 'volcano') return basaltTex;
      if (def.biome === 'bridges') return woodTex;
      return graniteTex;
    };

    const getCachedSurfaceMat = (def: ObstacleDef): PBRMaterial => {
      const key = `${def.biome || 'none'}_${def.style || 'none'}_${def.color || 'def'}_${def.kind}`;
      const existing = this.materialCache.get(key);
      if (existing) return existing;

      const mat = new PBRMaterial(`mat_cache_${key}`, scene);
      if (def.kind === 'ice_zone') {
        mat.albedoTexture = iceTex;
        mat.roughness = 0.22;
        mat.metallic = 0.02;
      } else if (def.style === 'wood_bridge') {
        mat.albedoTexture = woodTex;
        mat.roughness = 0.78;
        mat.metallic = 0.0;
      } else if (def.style === 'finish_plaza') {
        mat.albedoColor = Color3.FromHexString('#334155');
        mat.roughness = 0.52;
        mat.metallic = 0.14;
      } else {
        mat.albedoTexture = getBiomeTex(def);
        mat.albedoColor = Color3.FromHexString(def.color || '#64748B');
        mat.roughness = 0.72;
        mat.metallic = 0.06;
      }
      this.materials.push(mat);
      this.materialCache.set(key, mat);
      return mat;
    };

    const registerMesh = (m: Mesh, receiveShadow = true, castShadow = true, outline = true) => {
      this.meshes.push(m);
      if (receiveShadow) m.receiveShadows = true;
      if (castShadow && shadowGen) shadowGen.addShadowCaster(m, false);
      if (outline) inkOutline(m, 0.042, '#0F172A');
      return m;
    };

    for (const def of worldDef.obstacles) {
      const node = new TransformNode(`obs_${def.id}`, scene);
      node.position.set(def.pos.x, def.pos.y, def.pos.z);
      if (def.tiltZ) node.rotation.z = def.tiltZ;
      if (def.tiltX) node.rotation.x = -def.tiltX;
      node.parent = this.root;

      if (
        def.kind === 'platform' ||
        def.kind === 'moving_platform' ||
        def.kind === 'ice_zone' ||
        def.kind === 'mud_zone' ||
        def.kind === 'conveyor' ||
        def.kind === 'sway_bridge' ||
        def.kind === 'crumbling_tile' ||
        def.kind === 'disappearing_platform' ||
        def.kind === 'slide_ramp'
      ) {
        const isDynamicMat =
          def.kind === 'disappearing_platform' || def.kind === 'crumbling_tile';
        let mat: PBRMaterial;
        if (def.kind === 'mud_zone') {
          mat = mudMat;
        } else if (def.kind === 'conveyor') {
          mat = (def.forceDir?.z ?? -5) <= 0 ? convFwdMat : convBackMat;
        } else if (isDynamicMat) {
          mat = new PBRMaterial(`mat_${def.id}`, scene);
          mat.albedoTexture = getBiomeTex(def);
          mat.albedoColor = Color3.FromHexString(def.color || '#84CC16');
          mat.roughness = 0.65;
          if (def.kind === 'disappearing_platform') {
            mat.emissiveColor = Color3.FromHexString(def.color || '#F97316').scale(0.38);
          }
          this.materials.push(mat);
        } else {
          mat = getCachedSurfaceMat(def);
        }

        const deck = registerMesh(
          MeshBuilder.CreateBox(
            `box_${def.id}`,
            { width: def.size.x, height: def.size.y, depth: def.size.z },
            scene,
          ),
        );
        deck.material = mat;
        deck.parent = node;

        if (def.style === 'finish_plaza') {
          const strip = registerMesh(
            MeshBuilder.CreateBox(
              `fin_strip_${def.id}`,
              { width: def.size.x * 0.85, height: 0.08, depth: 3.2 },
              scene,
            ),
            true,
            false,
          );
          strip.position.set(0, def.size.y * 0.5 + 0.04, -2);
          strip.material = finishDeckMat;
          strip.parent = node;
        }

        if (def.kind === 'slide_ramp') {
          deck.rotation.x = -0.14;
        }

        if (def.kind === 'sway_bridge') {
          for (const sx of [-1, 1]) {
            const rail = registerMesh(
              MeshBuilder.CreateBox(
                `sway_rail_${def.id}_${sx}`,
                { width: 0.25, height: 0.35, depth: def.size.z },
                scene,
              ),
              false,
              false,
            );
            rail.position.set(sx * (def.size.x * 0.48), def.size.y * 0.5 + 0.16, 0);
            rail.material = darkFrameMat;
            rail.parent = node;
          }
        }

        if (def.kind === 'conveyor') {
          for (const sx of [-1, 1]) {
            const rail = registerMesh(
              MeshBuilder.CreateBox(
                `conv_rail_${def.id}_${sx}`,
                { width: 0.28, height: def.size.y + 0.22, depth: def.size.z },
                scene,
              ),
              true,
              false,
            );
            rail.position.set(sx * (def.size.x * 0.49), 0.08, 0);
            rail.material = hazardMat;
            rail.parent = node;
          }
        }

        if (def.kind === 'platform' && def.style !== 'wood_bridge') {
          const rim = registerMesh(
            MeshBuilder.CreateBox(
              `rim_${def.id}`,
              { width: def.size.x + 0.22, height: 0.24, depth: def.size.z + 0.22 },
              scene,
            ),
            true,
            false,
          );
          rim.position.y = -def.size.y * 0.42;
          rim.material = darkFrameMat;
          rim.parent = node;
        }

        if (
          def.kind === 'moving_platform' ||
          def.kind === 'crumbling_tile' ||
          def.kind === 'disappearing_platform' ||
          def.kind === 'sway_bridge'
        ) {
          this.dynamicEntries.set(def.id, { node, def, mesh: deck, mat });
        } else if (def.kind === 'platform' && !def.tiltX && !def.tiltZ) {
          node.freezeWorldMatrix();
          deck.freezeWorldMatrix();
        }
      } else if (def.kind === 'pillar') {
        const pMat = getCachedSurfaceMat(def);
        const col = registerMesh(
          MeshBuilder.CreateCylinder(
            `pil_${def.id}`,
            { height: def.size.y, diameter: def.size.x, tessellation: 12 },
            scene,
          ),
        );
        col.material = pMat;
        col.parent = node;

        const cap = registerMesh(
          MeshBuilder.CreateCylinder(
            `pil_cap_${def.id}`,
            { height: 0.28, diameter: def.size.x * 1.16, tessellation: 12 },
            scene,
          ),
          false,
          false,
        );
        cap.position.y = def.size.y * 0.48;
        cap.material = hazardMat;
        cap.parent = node;
      } else if (def.kind === 'geyser') {
        const crater = registerMesh(
          MeshBuilder.CreateCylinder(
            `gey_base_${def.id}`,
            { height: def.size.y, diameter: def.size.x, tessellation: 14 },
            scene,
          ),
        );
        crater.material = darkFrameMat;
        crater.parent = node;

        const jetMat = new PBRMaterial(`gey_m_${def.id}`, scene);
        jetMat.albedoColor = Color3.FromHexString('#FB923C');
        jetMat.emissiveColor = Color3.FromHexString('#F97316').scale(1.5);
        jetMat.alpha = 0.72;
        this.materials.push(jetMat);

        const jet = registerMesh(
          MeshBuilder.CreateCylinder(
            `gey_jet_${def.id}`,
            { height: 5.5, diameterTop: def.size.x * 0.55, diameterBottom: def.size.x * 0.3, tessellation: 12 },
            scene,
          ),
          false,
          false,
          false,
        );
        jet.position.y = 2.8;
        jet.material = jetMat;
        jet.parent = node;

        this.dynamicEntries.set(def.id, { node, def, mesh: jet, mat: jetMat });
      } else if (def.kind === 'coop_pad') {
        const padMat = new PBRMaterial(`cpad_m_${def.id}`, scene);
        padMat.albedoColor = Color3.FromHexString(def.color || '#06B6D4');
        padMat.emissiveColor = Color3.FromHexString(def.color || '#06B6D4').scale(0.8);
        padMat.roughness = 0.25;
        this.materials.push(padMat);

        const base = registerMesh(
          MeshBuilder.CreateBox(
            `cpad_b_${def.id}`,
            { width: def.size.x + 0.3, height: def.size.y * 0.7, depth: def.size.z + 0.3 },
            scene,
          ),
          true,
          false,
        );
        base.material = darkFrameMat;
        base.parent = node;

        const plate = registerMesh(
          MeshBuilder.CreateBox(
            `cpad_p_${def.id}`,
            { width: def.size.x, height: def.size.y, depth: def.size.z },
            scene,
          ),
          true,
          false,
        );
        plate.position.y = 0.1;
        plate.material = padMat;
        plate.parent = node;

        this.dynamicEntries.set(def.id, { node, def, mesh: plate, mat: padMat });
      } else if (def.kind === 'coop_door') {
        for (const side of [-1, 1]) {
          const post = registerMesh(
            MeshBuilder.CreateBox(
              `cdoor_p_${def.id}_${side}`,
              { width: 0.85, height: def.size.y + 0.8, depth: def.size.z + 0.3 },
              scene,
            ),
          );
          post.position.x = side * (def.size.x * 0.5 + 0.35);
          post.material = darkFrameMat;
          post.parent = node;
        }
        const lintel = registerMesh(
          MeshBuilder.CreateBox(
            `cdoor_top_${def.id}`,
            { width: def.size.x + 1.4, height: 0.75, depth: def.size.z + 0.4 },
            scene,
          ),
        );
        lintel.position.y = def.size.y * 0.5 + 0.4;
        lintel.material = hazardMat;
        lintel.parent = node;

        const gateMat = new PBRMaterial(`cdoor_g_${def.id}`, scene);
        gateMat.albedoColor = Color3.FromHexString(def.color || '#06B6D4');
        gateMat.emissiveColor = Color3.FromHexString(def.color || '#06B6D4').scale(0.65);
        gateMat.alpha = 0.82;
        gateMat.roughness = 0.2;
        this.materials.push(gateMat);

        const gate = registerMesh(
          MeshBuilder.CreateBox(
            `cdoor_gate_${def.id}`,
            { width: def.size.x, height: def.size.y, depth: def.size.z },
            scene,
          ),
        );
        gate.material = gateMat;
        gate.parent = node;

        this.dynamicEntries.set(def.id, { node, def, mesh: gate, mat: gateMat });
      } else if (def.kind === 'trampoline') {
        const base = registerMesh(
          MeshBuilder.CreateCylinder(
            `tramp_b_${def.id}`,
            { height: 0.35, diameter: Math.min(def.size.x, def.size.z), tessellation: 18 },
            scene,
          ),
        );
        base.material = darkFrameMat;
        base.parent = node;

        const padMat = getCachedSurfaceMat(def);
        const pad = registerMesh(
          MeshBuilder.CreateCylinder(
            `tramp_p_${def.id}`,
            { height: 0.22, diameter: Math.min(def.size.x, def.size.z) * 0.84, tessellation: 18 },
            scene,
          ),
        );
        pad.position.y = 0.18;
        pad.material = padMat;
        pad.parent = node;
      } else if (def.kind === 'pendulum') {
        const pivot = new TransformNode(`pend_piv_${def.id}`, scene);
        pivot.parent = node;

        const beam = registerMesh(
          MeshBuilder.CreateBox(`pend_top_${def.id}`, { width: 3.2, height: 0.45, depth: 0.7 }, scene),
        );
        beam.material = darkFrameMat;
        beam.parent = node;

        const armLen = def.armLength ?? 4.5;
        const rod = registerMesh(
          MeshBuilder.CreateCylinder(`pend_rod_${def.id}`, { height: armLen, diameter: 0.16, tessellation: 8 }, scene),
        );
        rod.position.y = -armLen * 0.5;
        rod.material = titaniumMat;
        rod.parent = pivot;

        const bobMat = getCachedSurfaceMat(def);
        const bob = registerMesh(
          MeshBuilder.CreateSphere(`pend_bob_${def.id}`, { diameter: def.size.x, segments: 14 }, scene),
        );
        bob.position.y = -armLen;
        bob.material = bobMat;
        bob.parent = pivot;

        const ring = registerMesh(
          MeshBuilder.CreateTorus(
            `pend_ring_${def.id}`,
            { diameter: def.size.x * 1.04, thickness: 0.16, tessellation: 16 },
            scene,
          ),
        );
        ring.position.y = -armLen;
        ring.material = hazardMat;
        ring.parent = pivot;

        this.dynamicEntries.set(def.id, { node, def, pivot });
      } else if (def.kind === 'spinner') {
        const hub = registerMesh(
          MeshBuilder.CreateCylinder(`spin_hub_${def.id}`, { height: 1.5, diameter: 1.35, tessellation: 14 }, scene),
        );
        hub.material = darkFrameMat;
        hub.parent = node;

        const pivot = new TransformNode(`spin_piv_${def.id}`, scene);
        pivot.parent = node;

        const barMat = getCachedSurfaceMat(def);
        const arm = registerMesh(
          MeshBuilder.CreateCylinder(
            `spin_arm_${def.id}`,
            { height: def.size.x, diameter: def.size.z, tessellation: 12 },
            scene,
          ),
        );
        arm.rotation.z = Math.PI / 2;
        arm.material = barMat;
        arm.parent = pivot;

        this.dynamicEntries.set(def.id, { node, def, pivot });
      } else if (def.kind === 'roller') {
        const pivot = new TransformNode(`roll_piv_${def.id}`, scene);
        pivot.parent = node;

        const drum = registerMesh(
          MeshBuilder.CreateCylinder(
            `roll_drum_${def.id}`,
            { height: def.size.x, diameter: def.size.y, tessellation: 16 },
            scene,
          ),
        );
        drum.rotation.z = Math.PI / 2;
        drum.material = hazardMat;
        drum.parent = pivot;

        this.dynamicEntries.set(def.id, { node, def, pivot });
      } else if (def.kind === 'moving_wall' || def.kind === 'cannon_ball') {
        const m = getCachedSurfaceMat(def);
        const mesh = registerMesh(
          def.kind === 'cannon_ball'
            ? MeshBuilder.CreateSphere(`ball_${def.id}`, { diameter: def.size.x, segments: 14 }, scene)
            : MeshBuilder.CreateBox(
                `wall_${def.id}`,
                { width: def.size.x, height: def.size.y, depth: def.size.z },
                scene,
              ),
        );
        mesh.material = m;
        mesh.parent = node;

        this.dynamicEntries.set(def.id, { node, def, mesh, mat: m });
      } else if (def.kind === 'fan') {
        const frame = registerMesh(
          MeshBuilder.CreateTorus(`fan_frame_${def.id}`, { diameter: 3.2, thickness: 0.35, tessellation: 18 }, scene),
        );
        const dirSign = (def.forceDir?.x ?? 1) >= 0 ? -1 : 1;
        frame.position.x = dirSign * (def.size.x * 0.45);
        frame.rotation.z = Math.PI / 2;
        frame.material = darkFrameMat;
        frame.parent = node;

        const rotor = new TransformNode(`fan_rot_${def.id}`, scene);
        rotor.position.x = frame.position.x;
        rotor.parent = node;
        for (let b = 0; b < 3; b++) {
          const blade = registerMesh(
            MeshBuilder.CreateBox(`blade_${def.id}_${b}`, { width: 0.12, height: 2.5, depth: 0.42 }, scene),
            false,
            false,
          );
          blade.rotation.x = (b * Math.PI) / 3;
          blade.material = titaniumMat;
          blade.parent = rotor;
        }
        this.rotorNodes.push(rotor);
      } else if (def.kind === 'laser') {
        for (const side of [-1, 1]) {
          const post = registerMesh(
            MeshBuilder.CreateCylinder(
              `las_p_${def.id}_${side}`,
              { height: 2.2, diameter: 0.55, tessellation: 10 },
              scene,
            ),
          );
          post.position.x = side * (def.size.x * 0.5 + 0.3);
          post.material = darkFrameMat;
          post.parent = node;
        }

        const beamMat = new PBRMaterial(`las_bm_${def.id}`, scene);
        beamMat.albedoColor = Color3.FromHexString(def.color || '#F43F5E');
        beamMat.emissiveColor = Color3.FromHexString(def.color || '#F43F5E').scale(2.0);
        beamMat.roughness = 0.15;
        this.materials.push(beamMat);

        const beam = registerMesh(
          MeshBuilder.CreateCylinder(
            `las_beam_${def.id}`,
            { height: def.size.x, diameter: 0.38, tessellation: 10 },
            scene,
          ),
          false,
          false,
        );
        beam.rotation.z = Math.PI / 2;
        beam.material = beamMat;
        beam.parent = node;

        this.dynamicEntries.set(def.id, { node, def, mesh: beam, mat: beamMat });
      } else if (def.kind === 'auto_door') {
        for (const side of [-1, 1]) {
          const post = registerMesh(
            MeshBuilder.CreateBox(
              `door_p_${def.id}_${side}`,
              { width: 0.7, height: def.size.y + 0.6, depth: def.size.z + 0.3 },
              scene,
            ),
          );
          post.position.x = side * (def.size.x * 0.5 + 0.35);
          post.material = darkFrameMat;
          post.parent = node;
        }

        const gateMat = new PBRMaterial(`door_g_${def.id}`, scene);
        gateMat.albedoColor = Color3.FromHexString(def.color || '#06B6D4');
        gateMat.emissiveColor = Color3.FromHexString(def.color || '#06B6D4').scale(0.55);
        gateMat.alpha = 0.78;
        gateMat.roughness = 0.2;
        this.materials.push(gateMat);

        const gate = registerMesh(
          MeshBuilder.CreateBox(
            `door_gate_${def.id}`,
            { width: def.size.x, height: def.size.y, depth: def.size.z },
            scene,
          ),
        );
        gate.material = gateMat;
        gate.parent = node;

        this.dynamicEntries.set(def.id, { node, def, mesh: gate, mat: gateMat });
      } else if (def.kind === 'revive_pad') {
        const padMat = new PBRMaterial(`rev_m_${def.id}`, scene);
        padMat.albedoColor = Color3.FromHexString('#10B981');
        padMat.emissiveColor = Color3.FromHexString('#10B981').scale(0.95);
        padMat.roughness = 0.25;
        this.materials.push(padMat);

        const pad = registerMesh(
          MeshBuilder.CreateBox(
            `rev_pad_${def.id}`,
            { width: def.size.x, height: def.size.y, depth: def.size.z },
            scene,
          ),
          true,
          false,
        );
        pad.material = padMat;
        pad.parent = node;
      } else if (def.kind === 'checkpoint') {
        const cpMat = new PBRMaterial(`cp_m_${def.id}`, scene);
        cpMat.albedoColor = Color3.FromHexString('#10B981');
        cpMat.emissiveColor = Color3.FromHexString('#10B981').scale(1.1);
        this.materials.push(cpMat);

        for (const side of [-1, 1]) {
          const pylon = registerMesh(
            MeshBuilder.CreateCylinder(`cp_pyl_${def.id}_${side}`, { height: 4.5, diameter: 0.65, tessellation: 10 }, scene),
          );
          pylon.position.set(side * (def.size.x * 0.45), 1.4, 0);
          pylon.material = darkFrameMat;
          pylon.parent = node;

          const crystal = registerMesh(
            MeshBuilder.CreateSphere(`cp_cry_${def.id}_${side}`, { diameter: 0.75, segments: 10 }, scene),
            false,
            false,
          );
          crystal.position.set(side * (def.size.x * 0.45), 3.9, 0);
          crystal.material = cpMat;
          crystal.parent = node;
        }
      } else if (def.kind === 'finish') {
        const finGoldMat = new PBRMaterial(`fin_gold_${def.id}`, scene);
        finGoldMat.albedoColor = Color3.FromHexString('#F59E0B');
        finGoldMat.emissiveColor = Color3.FromHexString('#F59E0B').scale(0.7);
        finGoldMat.metallic = 0.85;
        finGoldMat.roughness = 0.22;
        this.materials.push(finGoldMat);

        for (const side of [-1, 1]) {
          const tower = registerMesh(
            MeshBuilder.CreateBox(`fin_twr_${def.id}_${side}`, { width: 1.4, height: 7.2, depth: 1.4 }, scene),
          );
          tower.position.set(side * (def.size.x * 0.5), 2.5, 0);
          tower.material = darkFrameMat;
          tower.parent = node;

          const cap = registerMesh(
            MeshBuilder.CreateSphere(`fin_cap_${def.id}_${side}`, { diameter: 1.1, segments: 10 }, scene),
            false,
            false,
          );
          cap.position.set(side * (def.size.x * 0.5), 6.4, 0);
          cap.material = finGoldMat;
          cap.parent = node;
        }

        const banner = registerMesh(
          MeshBuilder.CreateBox(`fin_ban_${def.id}`, { width: def.size.x + 1.4, height: 1.6, depth: 1.0 }, scene),
        );
        banner.position.set(0, 5.4, 0);
        banner.material = finishDeckMat;
        banner.parent = node;
      }
    }
  }

  public updateDynamicObstacles(
    dynamicObstacles: DynamicObstacleState[],
    elapsed: number,
    dt: number,
    localTeamId = 0,
  ): void {
    this.panorama?.update(elapsed, dt);

    for (const r of this.rotorNodes) {
      r.rotation.x += dt * 11;
    }

    for (const c of this.animatedConveyors) {
      c.tex.vOffset = (c.tex.vOffset + c.dirSign * dt * 1.4) % 1;
    }

    for (const dyn of dynamicObstacles) {
      const entry = this.dynamicEntries.get(dyn.id);
      if (!entry) continue;

      const { node, def, mesh, pivot, mat } = entry;

      if (def.kind === 'pendulum' && pivot) {
        pivot.rotation.z = dyn.angle ?? 0;
      } else if (def.kind === 'spinner' && pivot) {
        pivot.rotation.y = dyn.angle ?? 0;
      } else if (def.kind === 'roller' && pivot) {
        pivot.rotation.x = dyn.angle ?? 0;
      } else if (def.kind === 'sway_bridge') {
        node.rotation.z = dyn.angle ?? 0;
      } else if (dyn.posOffset) {
        node.position.x = def.pos.x + dyn.posOffset.x;
        node.position.y = def.pos.y + dyn.posOffset.y;
        node.position.z = def.pos.z + dyn.posOffset.z;
      }

      if (def.kind === 'crumbling_tile' && mesh) {
        const state = dyn.teamCrumble?.[localTeamId] ?? dyn.crumbleState ?? 'intact';
        if (state === 'fallen') {
          mesh.isVisible = false;
        } else if (state === 'shaking') {
          mesh.isVisible = true;
          mesh.position.x = Math.sin(elapsed * 45) * 0.12;
          mesh.position.z = Math.cos(elapsed * 42) * 0.12;
        } else {
          mesh.isVisible = true;
          mesh.position.set(0, 0, 0);
        }
      }

      if (def.kind === 'geyser' && mesh && mat) {
        const active = dyn.active !== false;
        mesh.isVisible = true;
        mesh.scaling.y = active ? 1.0 + Math.sin(elapsed * 22) * 0.12 : 0.12;
        mesh.position.y = active ? 2.75 : 0.35;
        mat.alpha = active ? 0.78 : 0.35;
        mat.emissiveColor = active
          ? Color3.FromHexString('#FB923C').scale(1.6)
          : Color3.FromHexString('#EA580C').scale(0.5);
      }

      if (def.kind === 'coop_pad' && mat) {
        const isLit = Boolean(dyn.padActiveTeams?.includes(localTeamId));
        const col = isLit ? '#10B981' : def.color || '#06B6D4';
        mat.albedoColor = Color3.FromHexString(col);
        mat.emissiveColor = Color3.FromHexString(col).scale(isLit ? 1.6 : 0.65);
      }

      if (def.kind === 'coop_door' && mesh && mat) {
        const unlocked = Boolean(dyn.unlockedTeams?.includes(localTeamId));
        if (unlocked) {
          mesh.position.y = Math.min(4.2, mesh.position.y + dt * 7);
          mat.albedoColor = Color3.FromHexString('#10B981');
          mat.emissiveColor = Color3.FromHexString('#10B981').scale(1.0);
          mat.alpha = 0.22;
        } else {
          mesh.position.y = 0;
          const baseCol = def.color || '#06B6D4';
          mat.albedoColor = Color3.FromHexString(baseCol);
          mat.emissiveColor = Color3.FromHexString(baseCol).scale(0.65);
          mat.alpha = 0.82;
        }
      }

      if (
        (def.kind === 'disappearing_platform' || def.kind === 'laser' || def.kind === 'auto_door') &&
        mesh
      ) {
        const isActive = dyn.active !== false;
        mesh.isVisible = isActive;
        if (def.kind === 'disappearing_platform' && mat) {
          mat.alpha = isActive ? 1 : 0.2;
        }
      }
    }
  }

  public updateRopes(scene: Scene, teams: TeamSimState[]): void {
    for (const team of teams) {
      if (team.ropeNodes.length < 2) continue;

      const pts = team.ropeNodes.map((n) => new Vector3(n.x, n.y, n.z));
      const curvePts = Curve3.CreateCatmullRomSpline(pts, 4, false).getPoints();

      let entry = this.ropes.get(team.teamId);
      if (!entry) {
        const tetherTex = getTetherTexture(scene);
        this.textures.push(tetherTex);

        const mat = new PBRMaterial(`rope_mat_${team.teamId}`, scene);
        mat.albedoTexture = tetherTex;
        mat.metallic = 0.45;
        mat.roughness = 0.35;
        this.materials.push(mat);

        const tube = MeshBuilder.CreateTube(
          `rope_tube_${team.teamId}`,
          { path: curvePts, radius: 0.085, tessellation: 8, updatable: true },
          scene,
        );
        tube.material = mat;

        const capMat = new PBRMaterial(`rope_cap_${team.teamId}`, scene);
        capMat.albedoColor = Color3.FromHexString(team.color);
        capMat.metallic = 0.75;
        capMat.roughness = 0.25;
        this.materials.push(capMat);

        const startCap = MeshBuilder.CreateSphere(`rcap_s_${team.teamId}`, { diameter: 0.22, segments: 8 }, scene);
        startCap.material = capMat;
        const endCap = MeshBuilder.CreateSphere(`rcap_e_${team.teamId}`, { diameter: 0.22, segments: 8 }, scene);
        endCap.material = capMat;

        this.meshes.push(tube, startCap, endCap);
        entry = { tube, mat, startCap, endCap };
        this.ropes.set(team.teamId, entry);
      } else {
        MeshBuilder.CreateTube(
          `rope_tube_${team.teamId}`,
          { path: curvePts, radius: 0.085, instance: entry.tube },
          scene,
        );
      }

      const first = pts[0];
      const last = pts[pts.length - 1];
      entry.startCap.position.copyFrom(first);
      entry.endCap.position.copyFrom(last);

      if (team.ropeTension > 0.92) {
        entry.mat.emissiveColor = Color3.FromHexString('#EF4444').scale(1.1);
      } else if (team.ropeTension > 0.7) {
        entry.mat.emissiveColor = Color3.FromHexString('#F59E0B').scale(0.65);
      } else {
        entry.mat.emissiveColor = Color3.FromHexString(team.color).scale(0.22);
      }
    }
  }

  public dispose(_scene: Scene): void {
    this.panorama?.dispose();
    this.panorama = null;
    if (this.glowLayer) {
      this.glowLayer.dispose();
      this.glowLayer = null;
    }
    this.dynamicEntries.clear();
    this.ropes.clear();
    this.materialCache.clear();
    this.animatedConveyors = [];
    this.rotorNodes = [];
    this.root?.dispose(false, false);
    this.root = null;
    for (const m of this.meshes) m.dispose();
    for (const mt of this.materials) mt.dispose();
    for (const t of this.textures) t.dispose();
    this.meshes = [];
    this.materials = [];
    this.textures = [];
  }
}
