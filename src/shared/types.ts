export type WorldId = 'island' | 'lab' | 'complex' | 'circuit';

export type BiomeId =
  | 'port'
  | 'jungle'
  | 'factory'
  | 'caves'
  | 'volcano'
  | 'bridges'
  | 'arena';

export type RoomMode =
  | 'race2'
  | 'race3'
  | 'race4'
  | 'infection4'
  | 'infection6'
  | 'infection8'
  | 'hideseek4'
  | 'hideseek6'
  | 'hideseek8'
  | 'carchaos4'
  | 'carchaos6'
  | 'carchaos8';

export type GameMode =
  | 'solo_race'
  | 'solo_no_bots'
  | RoomMode
  | 'private'
  | 'public'
  | 'training'
  | 'timetrial'
  | 'infection'
  | 'hideseek'
  | 'carchaos';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type DriveControlStyle = 'joystick' | 'arrows';

export type CarCameraMode = 'chase' | 'hood';

export type InfectionRole = 'survivor' | 'infected' | 'unknown';

export interface InfectionSettings {
  durationMinutes: 3 | 5 | 7;
  initialInfectedCount: 1 | 2;
  infectCooldownSec: number;
  survivorSpeed: number;
  infectedSpeed: number;
  toolCooldownSec: number;
  objectiveCount: number;
}

export const DEFAULT_INFECTION_SETTINGS: InfectionSettings = {
  durationMinutes: 5,
  initialInfectedCount: 1,
  infectCooldownSec: 8,
  survivorSpeed: 1.0,
  infectedSpeed: 1.05,
  toolCooldownSec: 20,
  objectiveCount: 4,
};

export type HideSeekRole = 'seeker' | 'hider';
export type HideSeekPhase = 'hiding' | 'hunting' | 'finished';

export type HidingSpotKind =
  | 'wardrobe'
  | 'locker'
  | 'crate'
  | 'container'
  | 'chest'
  | 'closet'
  | 'alcove';

export interface HideSeekSettings {
  durationMinutes: 3 | 5 | 7;
  hideTimeSec: 10 | 15 | 20;
  seekerSpeed: number;
  hiderSpeed: number;
  seekerFlashlightRadius: number;
  hiderFlashlightRadius: number;
  lightIntensity: number;
  darknessIntensity: number;
  lightSoftness: number;
  captureCooldownSec: number;
  initialSeekerCount: 1 | 2;
}

export const DEFAULT_HIDESEEK_SETTINGS: HideSeekSettings = {
  durationMinutes: 5,
  hideTimeSec: 15,
  seekerSpeed: 1.06,
  hiderSpeed: 1.0,
  seekerFlashlightRadius: 8.5,
  hiderFlashlightRadius: 8.5,
  lightIntensity: 1.35,
  darknessIntensity: 0.96,
  lightSoftness: 0.55,
  captureCooldownSec: 3,
  initialSeekerCount: 1,
};

export interface HidingSpotState {
  id: string;
  kind: HidingSpotKind;
  label: string;
  roomName: string;
  pos: Vec3;
  occupied: boolean;
  occupiedByMe?: boolean;
  animTimer: number;
  cooldownTimer: number;
}

export interface HideSeekDoorState {
  id: string;
  kind: 'auto' | 'lockdown';
  pos: Vec3;
  size: Vec3;
  open: boolean;
}

export interface HideSeekMatchState {
  phase: HideSeekPhase;
  hideCountdownSec: number;
  timeRemainingMs: number;
  totalDurationMs: number;
  aliveHiders: number;
  capturedCount: number;
  totalHiders: number;
  seekerCount: number;
  winnerFaction: 'seeker' | 'hiders' | null;
  winReason: string;
  currentRoomName: string;
  flashlightRadius: number;
  lightIntensity: number;
  darknessIntensity: number;
  lightSoftness: number;
  doors: HideSeekDoorState[];
  hidingSpots: HidingSpotState[];
  canCaptureTarget: boolean;
  nearbyHidingSpot: {
    id: string;
    kind: HidingSpotKind;
    label: string;
    occupied: boolean;
    cooldown: number;
  } | null;
  personalNotice?: string;
  revealedRoles?: Record<string, HideSeekRole>;
}

// ============================================================================
// ZOOX RACING – ARCADE MULTIPLAYER RACING TYPES
// ============================================================================

export type CarModelId =
  | 'race'
  | 'race_future'
  | 'vortex_gt'
  | 'hyperion_x'
  | 'hover_delorean'
  | 'sedan_sports'
  | 'hatchback_sports'
  | 'suv'
  | 'truck'
  | 'kart'
  | 'police';

export type CarRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export interface CarStats {
  speed: number;        // 1..5 Velocità
  grip: number;         // 1..5 Tenuta di strada
  difficulty: number;   // 1..5 Difficoltà di guida
  acceleration: number; // 1..5 Accelerazione
}

export const CAR_RARITY_META: Record<
  CarRarity,
  { label: string; bg: string; border: string; text: string; glow: string }
> = {
  common: {
    label: 'Comune',
    bg: '#475569',
    border: '#CBD5E1',
    text: '#F8FAFC',
    glow: 'rgba(203, 213, 225, 0.35)',
  },
  uncommon: {
    label: 'Non Comune',
    bg: '#15803D',
    border: '#4ADE80',
    text: '#ECFDF5',
    glow: 'rgba(74, 222, 128, 0.4)',
  },
  rare: {
    label: 'Rara',
    bg: '#1D4ED8',
    border: '#38BDF8',
    text: '#EFF6FF',
    glow: 'rgba(56, 189, 248, 0.45)',
  },
  epic: {
    label: 'Epica',
    bg: '#7E22CE',
    border: '#C084FC',
    text: '#FAF5FF',
    glow: 'rgba(192, 132, 252, 0.5)',
  },
  legendary: {
    label: 'Leggendaria',
    bg: '#C2410C',
    border: '#FACC15',
    text: '#FEF9C3',
    glow: 'rgba(250, 204, 21, 0.55)',
  },
};

export type CarWheelId =
  | 'default'
  | 'racing'
  | 'truck'
  | 'future'
  | 'dark'
  | 'aero_disc'
  | 'sawblade'
  | 'holo_ring'
  | 'offroad_spike';
export type CarSpoilerId =
  | 'none'
  | 'street'
  | 'gt_wing'
  | 'ducktail'
  | 'turbo_blade'
  | 'f1_triplane'
  | 'monster_rack'
  | 'cyber_wing'
  | 'halo_wing'
  | 'jet_thrusters'
  | 'vortex_blades'
  | 'bat_fins'
  | 'plasma_arch';
export type CarDecalId =
  | 'none'
  | 'stripes'
  | 'bolt'
  | 'checkers'
  | 'flames'
  | 'star'
  | 'tribal'
  | 'number'
  | 'speed'
  | 'hex'
  | 'tiger_claw'
  | 'shark_teeth'
  | 'drift_kanji'
  | 'cyber_grid'
  | 'gold_crest'
  | 'phoenix'
  | 'circuit_pulse'
  | 'zodiac_apex'
  | 'carbon_stripe';
export type CarTrailId =
  | 'smoke'
  | 'nitro_blue'
  | 'fire'
  | 'electric'
  | 'sparks'
  | 'toxic'
  | 'ice'
  | 'frost_ice'
  | 'emerald_matrix'
  | 'plasma_violet'
  | 'crimson_vortex'
  | 'gold_sparks'
  | 'rainbow'
  | 'hyper_warp'
  | 'void_lightning'
  | 'sakura_neon'
  | 'sonic_boom';
export type CarPaintFinish =
  | 'gloss'
  | 'spectraflame'
  | 'metallic'
  | 'chrome'
  | 'matte'
  | 'pearlescent'
  | 'holo'
  | 'fire_fade'
  | 'neon_carbon'
  | 'galaxy'
  | 'camo'
  | 'plasma_wave'
  | 'magma_core'
  | 'prism_holo'
  | 'toxic_circuit'
  | 'gold_marble';

export interface CarConfig {
  modelId: CarModelId;
  bodyColor: string;
  paintFinish: CarPaintFinish;
  wheelId: CarWheelId;
  rimColor: string;
  spoilerId: CarSpoilerId;
  decalId: CarDecalId;
  trailId: CarTrailId;
}

export const DEFAULT_CAR_CONFIG: CarConfig = {
  modelId: 'hyperion_x',
  bodyColor: '#1E293B',
  paintFinish: 'spectraflame',
  wheelId: 'racing',
  rimColor: '#FACC15',
  spoilerId: 'gt_wing',
  decalId: 'none',
  trailId: 'nitro_blue',
};

export interface CarModelDef {
  id: CarModelId;
  name: string;
  modelUrl: string;
  tagline: string;
  accentColor: string;
  rarity: CarRarity;
  price: number;
  isHover?: boolean;
  stats: CarStats;
}

export const CAR_MODELS: CarModelDef[] = [
  {
    id: 'race',
    name: 'Turbo Formula',
    modelUrl: '/models/cars/race.glb',
    tagline: 'Aerodinamica da pista',
    accentColor: '#EF4444',
    rarity: 'uncommon',
    price: 0,
    stats: { speed: 4, grip: 4, difficulty: 3, acceleration: 3 },
  },
  {
    id: 'hatchback_sports',
    name: 'Rally Sprint',
    modelUrl: '/models/cars/hatchback-sports.glb',
    tagline: 'Scattante nelle curve',
    accentColor: '#22C55E',
    rarity: 'common',
    price: 0,
    stats: { speed: 3, grip: 4, difficulty: 2, acceleration: 4 },
  },
  {
    id: 'kart',
    name: 'Mega Kart',
    modelUrl: '/models/cars/kart-ooli.glb',
    tagline: 'Leggero e agilissimo',
    accentColor: '#EC4899',
    rarity: 'common',
    price: 100,
    stats: { speed: 2, grip: 5, difficulty: 1, acceleration: 5 },
  },
  {
    id: 'sedan_sports',
    name: 'Coupé GT',
    modelUrl: '/models/cars/sedan-sports.glb',
    tagline: 'Equilibrio e derapata',
    accentColor: '#F59E0B',
    rarity: 'uncommon',
    price: 150,
    stats: { speed: 4, grip: 3, difficulty: 2, acceleration: 4 },
  },
  {
    id: 'suv',
    name: 'Baja 4x4',
    modelUrl: '/models/cars/suv.glb',
    tagline: 'Robusto sugli urti',
    accentColor: '#3B82F6',
    rarity: 'rare',
    price: 190,
    stats: { speed: 3, grip: 5, difficulty: 2, acceleration: 2 },
  },
  {
    id: 'police',
    name: 'Interceptor',
    modelUrl: '/models/cars/police.glb',
    tagline: 'Pattuglia ad alta velocità',
    accentColor: '#6366F1',
    rarity: 'rare',
    price: 240,
    stats: { speed: 5, grip: 3, difficulty: 4, acceleration: 4 },
  },
  {
    id: 'truck',
    name: 'Monster Pick-Up',
    modelUrl: '/models/cars/truck.glb',
    tagline: 'Peso massimo arcade',
    accentColor: '#F97316',
    rarity: 'epic',
    price: 280,
    stats: { speed: 4, grip: 2, difficulty: 4, acceleration: 2 },
  },
  {
    id: 'race_future',
    name: 'Cyber Dart',
    modelUrl: '/models/cars/race-future.glb',
    tagline: 'Prototipo futuristico',
    accentColor: '#06B6D4',
    rarity: 'epic',
    price: 340,
    stats: { speed: 5, grip: 4, difficulty: 4, acceleration: 5 },
  },
  {
    id: 'vortex_gt',
    name: 'Vortex Neon',
    modelUrl: '',
    tagline: 'Hypercar lama a doppio diffusore',
    accentColor: '#EC4899',
    rarity: 'epic',
    price: 380,
    stats: { speed: 5, grip: 4, difficulty: 3, acceleration: 5 },
  },
  {
    id: 'hyperion_x',
    name: 'Hyperion X',
    modelUrl: '',
    tagline: 'Bolide supersonico aero attivo',
    accentColor: '#38BDF8',
    rarity: 'legendary',
    price: 440,
    stats: { speed: 5, grip: 5, difficulty: 4, acceleration: 5 },
  },
  {
    id: 'hover_delorean',
    name: 'DeLorean Flux',
    modelUrl: '',
    tagline: 'Auto volante antigravità senza ruote',
    accentColor: '#22D3EE',
    rarity: 'legendary',
    price: 520,
    isHover: true,
    stats: { speed: 5, grip: 5, difficulty: 3, acceleration: 5 },
  },
];

/** Candy / Spectraflame style swatch for the colour picker. */
function candySwatch(hex: string): string {
  return `linear-gradient(135deg, color-mix(in srgb, ${hex} 55%, white) 0%, ${hex} 42%, color-mix(in srgb, ${hex} 62%, black) 100%)`;
}

export const CAR_BODY_COLORS: {
  id: string;
  hex: string;
  name: string;
  special?: boolean;
  swatch?: string;
  price: number;
  rimPrice?: number;
  rarity: CarRarity;
}[] = [
  { id: 'red', hex: '#EF4444', name: 'Rosso Corsa', swatch: candySwatch('#EF4444'), price: 0, rimPrice: 0, rarity: 'common' },
  { id: 'blue', hex: '#2563EB', name: 'Blu Turbo', swatch: candySwatch('#2563EB'), price: 0, rimPrice: 90, rarity: 'common' },
  { id: 'amber', hex: '#F59E0B', name: 'Giallo Oro', swatch: candySwatch('#F59E0B'), price: 0, rimPrice: 0, rarity: 'common' },
  { id: 'emerald', hex: '#10B981', name: 'Verde Neon', swatch: candySwatch('#10B981'), price: 0, rimPrice: 90, rarity: 'common' },
  { id: 'white', hex: '#F8FAFC', name: 'Bianco Ghiaccio', swatch: candySwatch('#F8FAFC'), price: 0, rimPrice: 0, rarity: 'common' },
  { id: 'obsidian', hex: '#1E293B', name: 'Nero Carbonio', swatch: candySwatch('#1E293B'), price: 0, rimPrice: 0, rarity: 'common' },
  { id: 'pink', hex: '#EC4899', name: 'Magenta', swatch: candySwatch('#EC4899'), price: 90, rimPrice: 80, rarity: 'uncommon' },
  { id: 'purple', hex: '#8B5CF6', name: 'Viola', swatch: candySwatch('#8B5CF6'), price: 90, rimPrice: 80, rarity: 'uncommon' },
  { id: 'cyan', hex: '#06B6D4', name: 'Ciano', swatch: candySwatch('#06B6D4'), price: 110, rimPrice: 100, rarity: 'uncommon' },
  { id: 'orange', hex: '#F97316', name: 'Arancio', swatch: candySwatch('#F97316'), price: 90, rimPrice: 80, rarity: 'uncommon' },
  { id: 'mint_cyber', hex: '#00F5A0', name: 'Menta Cyber', swatch: candySwatch('#00F5A0'), price: 160, rimPrice: 140, rarity: 'rare' },
  { id: 'crimson_neon', hex: '#FF1E56', name: 'Scarlatto Neon', swatch: candySwatch('#FF1E56'), price: 190, rimPrice: 160, rarity: 'rare' },
  { id: 'lava_magma', hex: '#FF4D00', name: 'Magma Solare', swatch: candySwatch('#FF4D00'), price: 220, rimPrice: 180, rarity: 'epic' },
  {
    id: 'gold_rush',
    hex: '#FBBF24',
    name: 'Oro Solare',
    special: true,
    swatch: 'linear-gradient(135deg, #FEF08A 0%, #F59E0B 50%, #92400E 100%)',
    price: 280,
    rimPrice: 240,
    rarity: 'epic',
  },
  {
    id: 'cosmic_indigo',
    hex: '#4F46E5',
    name: 'Indaco Nebula',
    special: true,
    swatch: 'linear-gradient(135deg, #38BDF8 0%, #6366F1 50%, #EC4899 100%)',
    price: 340,
    rimPrice: 280,
    rarity: 'legendary',
  },
  {
    id: 'emerald_prism',
    hex: '#10B981',
    name: 'Smeraldo Prisma',
    special: true,
    swatch: 'linear-gradient(135deg, #6EE7B7 0%, #10B981 50%, #06B6D4 100%)',
    price: 310,
    rimPrice: 260,
    rarity: 'epic',
  },
  {
    id: 'violet_hyper',
    hex: '#A855F7',
    name: 'Viola Ipernova',
    special: true,
    swatch: 'linear-gradient(135deg, #F472B6 0%, #A855F7 50%, #3B82F6 100%)',
    price: 360,
    rimPrice: 300,
    rarity: 'legendary',
  },
];

export const CAR_PAINT_FINISHES: {
  id: CarPaintFinish;
  name: string;
  effectTag: string;
  special: boolean;
  previewCss: string;
  price: number;
  rarity: CarRarity;
}[] = [
  {
    id: 'gloss',
    name: 'Lucida',
    effectTag: 'Specchio laccato lucido',
    special: false,
    previewCss: 'linear-gradient(135deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.18) 38%, rgba(255,255,255,0.02) 70%)',
    price: 0,
    rarity: 'common',
  },
  {
    id: 'metallic',
    name: 'Metallizzata',
    effectTag: 'Scaglie metalliche brillanti',
    special: false,
    previewCss: 'linear-gradient(135deg, #F8FAFC 0%, #64748B 45%, #E2E8F0 78%, #334155 100%)',
    price: 0,
    rarity: 'common',
  },
  {
    id: 'matte',
    name: 'Opaca',
    effectTag: 'Zero riflessi, satinata pura',
    special: false,
    previewCss: 'linear-gradient(135deg, rgba(15,23,42,0.52) 0%, rgba(15,23,42,0.68) 100%)',
    price: 0,
    rarity: 'common',
  },
  {
    id: 'camo',
    name: 'Racing Camo',
    effectTag: 'Livrea geometrica su misura',
    special: true,
    previewCss: 'linear-gradient(125deg, #334155 0 33%, #FACC15 33% 66%, #0F172A 66% 100%)',
    price: 140,
    rarity: 'uncommon',
  },
  {
    id: 'pearlescent',
    name: 'Perlescente',
    effectTag: 'Aura iridescente bicolore',
    special: true,
    previewCss: 'linear-gradient(135deg, #38BDF8 0%, #F472B6 50%, #FACC15 100%)',
    price: 210,
    rarity: 'rare',
  },
  {
    id: 'spectraflame',
    name: 'Spectraflame',
    effectTag: 'Candy trasparente + glitter',
    special: true,
    previewCss:
      'radial-gradient(circle at 25% 25%, rgba(255,255,255,0.85) 0 8%, transparent 9%), linear-gradient(135deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 45%, rgba(0,0,0,0.35) 100%)',
    price: 230,
    rarity: 'rare',
  },
  {
    id: 'chrome',
    name: 'Cromata',
    effectTag: 'Specchio liquido totale',
    special: true,
    previewCss: 'linear-gradient(135deg, #FFFFFF 0%, #94A3B8 45%, #F8FAFC 75%, #475569 100%)',
    price: 250,
    rarity: 'rare',
  },
  {
    id: 'fire_fade',
    name: 'Fuoco Sfumato',
    effectTag: 'Fiamme sulle fiancate',
    special: true,
    previewCss: 'linear-gradient(0deg, #FFF27A 0%, #FF9F0A 30%, #FF4A12 55%, rgba(255,70,20,0) 100%)',
    price: 280,
    rarity: 'epic',
  },
  {
    id: 'neon_carbon',
    name: 'Carbonio Neon',
    effectTag: 'Trama carbonio + glow',
    special: true,
    previewCss: 'repeating-linear-gradient(45deg, #0F172A 0 6px, #1E293B 6px 12px)',
    price: 300,
    rarity: 'epic',
  },
  {
    id: 'plasma_wave',
    name: 'Onda Plasma',
    effectTag: 'Fasci energetici dinamici',
    special: true,
    previewCss: 'linear-gradient(135deg, #06B6D4 0%, #3B82F6 45%, #EC4899 100%)',
    price: 320,
    rarity: 'epic',
  },
  {
    id: 'toxic_circuit',
    name: 'Circuito Cyber',
    effectTag: 'Linee tech su scocca',
    special: true,
    previewCss: 'linear-gradient(135deg, #064E3B 0%, #10B981 55%, #0F172A 100%)',
    price: 340,
    rarity: 'epic',
  },
  {
    id: 'magma_core',
    name: 'Nucleo Magma',
    effectTag: 'Vene vulcaniche incandescenti',
    special: true,
    previewCss: 'linear-gradient(135deg, #1E1B18 0%, #EA580C 52%, #FACC15 100%)',
    price: 360,
    rarity: 'legendary',
  },
  {
    id: 'gold_marble',
    name: 'Marmo d’Oro',
    effectTag: 'Vene dorate lucide su scocca',
    special: true,
    previewCss: 'linear-gradient(135deg, #0F172A 0%, #FACC15 48%, #78350F 100%)',
    price: 390,
    rarity: 'legendary',
  },
  {
    id: 'holo',
    name: 'Ologramma',
    effectTag: 'Arcobaleno olografico',
    special: true,
    previewCss: 'linear-gradient(120deg, #FF6AD5 0%, #94D0FF 30%, #8DF5C7 55%, #FFF68A 78%, #FF6AD5 100%)',
    price: 400,
    rarity: 'legendary',
  },
  {
    id: 'prism_holo',
    name: 'Prisma Olo',
    effectTag: 'Spettro arcobaleno olografico',
    special: true,
    previewCss: 'linear-gradient(135deg, #38BDF8 0%, #A855F7 35%, #EC4899 70%, #FACC15 100%)',
    price: 410,
    rarity: 'legendary',
  },
  {
    id: 'galaxy',
    name: 'Galassia',
    effectTag: 'Nebulosa profonda + stelle',
    special: true,
    previewCss: 'radial-gradient(circle at 30% 30%, #38BDF8, #4C1D95 55%, #090D16 100%)',
    price: 420,
    rarity: 'legendary',
  },
];

export const CAR_WHEELS: {
  id: CarWheelId;
  name: string;
  desc: string;
  modelFile: string;
  price: number;
  rarity: CarRarity;
}[] = [
  { id: 'racing', name: 'Da Corsa', desc: 'Slick con pinze rosse', modelFile: 'wheel-racing.glb', price: 0, rarity: 'common' },
  { id: 'default', name: 'Sportive', desc: 'Raggi sportivi lucidi', modelFile: 'wheel-default.glb', price: 0, rarity: 'common' },
  { id: 'truck', name: 'Fuoristrada', desc: 'Battistrada artigliato XL', modelFile: 'wheel-truck.glb', price: 140, rarity: 'uncommon' },
  { id: 'dark', name: 'Stealth Pro', desc: 'Cerchi scuri multi-raggio', modelFile: 'wheel-dark.glb', price: 200, rarity: 'rare' },
  { id: 'aero_disc', name: 'Turbo Aero Disc', desc: 'Copricerchio lenticolare LED', modelFile: 'wheel-racing.glb', price: 240, rarity: 'rare' },
  { id: 'offroad_spike', name: 'Artigli Titan', desc: 'Ruote corazzate con punte', modelFile: 'wheel-truck.glb', price: 270, rarity: 'epic' },
  { id: 'future', name: 'Futuristiche', desc: 'Turbina aero luminosa', modelFile: 'wheel-racing.glb', price: 290, rarity: 'epic' },
  { id: 'sawblade', name: 'Lame Rotanti', desc: 'Raggi affilati bicolore', modelFile: 'wheel-dark.glb', price: 330, rarity: 'epic' },
  { id: 'holo_ring', name: 'Anelli Olografici', desc: 'Cerchi sospesi senza mozzo', modelFile: 'wheel-racing.glb', price: 390, rarity: 'legendary' },
];

export const CAR_SPOILERS: {
  id: CarSpoilerId;
  name: string;
  desc: string;
  price: number;
  rarity: CarRarity;
}[] = [
  { id: 'none', name: 'Nessuno', desc: 'Profilo pulito di serie', price: 0, rarity: 'common' },
  { id: 'street', name: 'Ala Street', desc: 'Lip sportivo compatto', price: 0, rarity: 'common' },
  { id: 'gt_wing', name: 'Ala GT', desc: 'Alettone da pista classico', price: 0, rarity: 'common' },
  { id: 'ducktail', name: 'Coda d’Anatra', desc: 'Profilo rialzato retrò', price: 120, rarity: 'uncommon' },
  { id: 'turbo_blade', name: 'Doppia Ala', desc: 'Biplano ad alto carico', price: 170, rarity: 'rare' },
  { id: 'f1_triplane', name: 'Triplano F1', desc: 'Tre lame + pinna DRS', price: 240, rarity: 'rare' },
  { id: 'monster_rack', name: 'Roll-Bar Pro', desc: 'Gabbia off-road con faretti', price: 260, rarity: 'epic' },
  { id: 'vortex_blades', name: 'Lame Vortice', desc: 'Doppie derive sdoppiate aero', price: 290, rarity: 'epic' },
  { id: 'cyber_wing', name: 'Ala Cyber Neon', desc: 'Lame LED luminose', price: 310, rarity: 'epic' },
  { id: 'bat_fins', name: 'Ali Pipistrello', desc: 'Pinne estese ad arco neon', price: 340, rarity: 'epic' },
  { id: 'jet_thrusters', name: 'Doppi Reattori', desc: 'Propulsori posteriori accesi', price: 370, rarity: 'legendary' },
  { id: 'halo_wing', name: 'Reattore Halo', desc: 'Doppio anello plasma aero', price: 390, rarity: 'legendary' },
  { id: 'plasma_arch', name: 'Arco Plasma', desc: 'Ponte energetico fluttuante', price: 420, rarity: 'legendary' },
];

export const CAR_DECALS: {
  id: CarDecalId;
  name: string;
  price: number;
  rarity: CarRarity;
}[] = [
  { id: 'none', name: 'Pulita', price: 0, rarity: 'common' },
  { id: 'stripes', name: 'Strisce Racing', price: 0, rarity: 'common' },
  { id: 'bolt', name: 'Saetta', price: 0, rarity: 'common' },
  { id: 'checkers', name: 'Scacchi', price: 110, rarity: 'uncommon' },
  { id: 'number', name: 'Numero 07', price: 120, rarity: 'uncommon' },
  { id: 'flames', name: 'Fiamme', price: 140, rarity: 'uncommon' },
  { id: 'tribal', name: 'Tribale', price: 150, rarity: 'rare' },
  { id: 'speed', name: 'Linee Velocità', price: 160, rarity: 'rare' },
  { id: 'star', name: 'Stella', price: 170, rarity: 'rare' },
  { id: 'hex', name: 'Esagoni', price: 200, rarity: 'rare' },
  { id: 'tiger_claw', name: 'Artigli', price: 210, rarity: 'rare' },
  { id: 'carbon_stripe', name: 'Doppia Banda Pro', price: 230, rarity: 'rare' },
  { id: 'shark_teeth', name: 'Denti Squalo', price: 250, rarity: 'epic' },
  { id: 'drift_kanji', name: 'Drift Turbo', price: 280, rarity: 'epic' },
  { id: 'circuit_pulse', name: 'Impulso Circuito', price: 300, rarity: 'epic' },
  { id: 'cyber_grid', name: 'Rete Cyber', price: 320, rarity: 'epic' },
  { id: 'zodiac_apex', name: 'Apex ZOOX', price: 350, rarity: 'legendary' },
  { id: 'phoenix', name: 'Ali Fenice', price: 370, rarity: 'legendary' },
  { id: 'gold_crest', name: 'Corona Oro', price: 390, rarity: 'legendary' },
];

export const CAR_TRAILS: {
  id: CarTrailId;
  name: string;
  color: string;
  desc: string;
  special?: boolean;
  swatch?: string;
  price: number;
  rarity: CarRarity;
}[] = [
  { id: 'smoke', name: 'Fumo Bianco', color: '#E2E8F0', desc: 'Nuvole classiche', price: 0, rarity: 'common' },
  { id: 'nitro_blue', name: 'Nitro Blu', color: '#38BDF8', desc: 'Getto azzurro turbo', price: 0, rarity: 'common' },
  { id: 'fire', name: 'Fiamme Rosso', color: '#F97316', desc: 'Scia infuocata', price: 0, rarity: 'common' },
  { id: 'electric', name: 'Scia Elettrica', color: '#FACC15', desc: 'Saette ad alta tensione', special: true, price: 160, rarity: 'uncommon' },
  { id: 'sparks', name: 'Scintille', color: '#FBBF24', desc: 'Scintille metalliche calde', special: true, price: 180, rarity: 'rare' },
  { id: 'ice', name: 'Cristalli', color: '#A5F3FC', desc: 'Cristalli freddi luminosi', special: true, price: 190, rarity: 'rare' },
  { id: 'toxic', name: 'Tossico', color: '#84CC16', desc: 'Bolle acide radioattive', special: true, price: 210, rarity: 'rare' },
  {
    id: 'frost_ice',
    name: 'Ghiaccio Polare',
    color: '#67E8F9',
    desc: 'Cristalli di ghiaccio rotanti',
    special: true,
    swatch: 'linear-gradient(135deg, #E0F2FE 0%, #22D3EE 60%, #0284C7 100%)',
    price: 200,
    rarity: 'rare',
  },
  {
    id: 'emerald_matrix',
    name: 'Matrix Verde',
    color: '#34D399',
    desc: 'Cubi digitali luminosi',
    special: true,
    swatch: 'linear-gradient(135deg, #A7F3D0 0%, #10B981 60%, #064E3B 100%)',
    price: 240,
    rarity: 'rare',
  },
  {
    id: 'sakura_neon',
    name: 'Petali Neon',
    color: '#F472B6',
    desc: 'Scia floreale fucsia luminosa',
    special: true,
    swatch: 'linear-gradient(135deg, #FBCFE8 0%, #EC4899 60%, #831843 100%)',
    price: 270,
    rarity: 'epic',
  },
  {
    id: 'plasma_violet',
    name: 'Anelli Plasma',
    color: '#C084FC',
    desc: 'Anelli energetici espansivi',
    special: true,
    swatch: 'linear-gradient(135deg, #F0ABFC 0%, #9333EA 60%, #3B0764 100%)',
    price: 290,
    rarity: 'epic',
  },
  {
    id: 'crimson_vortex',
    name: 'Vortice Cremisi',
    color: '#FB7185',
    desc: 'Spire rotanti scarlatte',
    special: true,
    swatch: 'linear-gradient(135deg, #FDA4AF 0%, #E11D48 60%, #4C0519 100%)',
    price: 330,
    rarity: 'epic',
  },
  {
    id: 'void_lightning',
    name: 'Fulmini Viola',
    color: '#A855F7',
    desc: 'Scariche elettriche viola e bianche',
    special: true,
    swatch: 'linear-gradient(135deg, #F3E8FF 0%, #9333EA 60%, #1E1B4B 100%)',
    price: 350,
    rarity: 'legendary',
  },
  {
    id: 'gold_sparks',
    name: 'Pioggia d’Oro',
    color: '#FBBF24',
    desc: 'Stelle dorate scintillanti',
    special: true,
    swatch: 'linear-gradient(135deg, #FEF08A 0%, #F59E0B 60%, #78350F 100%)',
    price: 370,
    rarity: 'legendary',
  },
  {
    id: 'sonic_boom',
    name: 'Onda Sonica',
    color: '#7DD3FC',
    desc: 'Coni d’urto supersonici',
    special: true,
    swatch: 'linear-gradient(135deg, #FFFFFF 0%, #38BDF8 55%, #1D4ED8 100%)',
    price: 400,
    rarity: 'legendary',
  },
  {
    id: 'hyper_warp',
    name: 'Iperspazio Flux',
    color: '#22D3EE',
    desc: 'Anelli temporali ciano & magenta',
    special: true,
    swatch: 'linear-gradient(135deg, #22D3EE 0%, #6366F1 50%, #EC4899 100%)',
    price: 440,
    rarity: 'legendary',
  },
  {
    id: 'rainbow',
    name: 'Arcobaleno',
    color: '#EC4899',
    desc: 'Onda prismatica totale',
    special: true,
    swatch: 'linear-gradient(135deg, #EF4444, #FACC15, #22C55E, #38BDF8, #C084FC)',
    price: 420,
    rarity: 'legendary',
  },
];

export function getCarModelDef(modelId?: string): CarModelDef {
  return (
    CAR_MODELS.find((m) => m.id === modelId) ||
    CAR_MODELS.find((m) => m.id === DEFAULT_CAR_CONFIG.modelId) ||
    CAR_MODELS[0]
  );
}

export function isHoverCarModel(modelId?: string): boolean {
  return Boolean(getCarModelDef(modelId).isHover);
}

export interface CarPhysicsSpec {
  massKg: number;
  engineForce: number;        // Longitudinal drive acceleration (m/s^2 at launch)
  topSpeedMs: number;         // Realistic top speed on flat asphalt (m/s)
  brakeForce: number;         // Progressive hydraulic braking deceleration (m/s^2)
  reverseTopSpeedMs: number;  // Max reverse gear speed (m/s)
  tireGrip: number;           // Lateral tire friction multiplier (0.85..1.20)
  cornerStiffness: number;    // Lateral tire response stiffness
  oversteerBias: number;      // Tail slip tendency on hard cornering / drift (0.15..0.55)
  steerAuthority: number;     // Peak steering yaw rate scale
  yawDamping: number;         // Rotational self-aligning stability
  suspStiffness: number;      // Vertical suspension spring constant
  suspDamping: number;        // Vertical suspension damper
  maxRollRad: number;         // Lateral weight transfer body roll cap
  maxPitchRad: number;        // Longitudinal weight transfer squat/dive cap
  collisionMassFactor: number;// Ramming / impact momentum multiplier
}

export const CAR_PHYSICS_SPECS: Record<CarModelId, CarPhysicsSpec> = {
  race: {
    massKg: 780,
    engineForce: 36.5,
    topSpeedMs: 43.0,
    brakeForce: 46.0,
    reverseTopSpeedMs: 14.5,
    tireGrip: 1.16,
    cornerStiffness: 11.8,
    oversteerBias: 0.24,
    steerAuthority: 2.38,
    yawDamping: 8.9,
    suspStiffness: 160,
    suspDamping: 18.5,
    maxRollRad: 0.068,
    maxPitchRad: 0.052,
    collisionMassFactor: 0.88,
  },
  hatchback_sports: {
    massKg: 1080,
    engineForce: 40.8,
    topSpeedMs: 40.5,
    brakeForce: 45.0,
    reverseTopSpeedMs: 14.0,
    tireGrip: 1.15,
    cornerStiffness: 11.4,
    oversteerBias: 0.2,
    steerAuthority: 2.44,
    yawDamping: 9.2,
    suspStiffness: 142,
    suspDamping: 17.0,
    maxRollRad: 0.092,
    maxPitchRad: 0.064,
    collisionMassFactor: 0.96,
  },
  kart: {
    massKg: 460,
    engineForce: 45.5,
    topSpeedMs: 38.5,
    brakeForce: 50.0,
    reverseTopSpeedMs: 13.5,
    tireGrip: 1.28,
    cornerStiffness: 13.5,
    oversteerBias: 0.14,
    steerAuthority: 2.66,
    yawDamping: 10.6,
    suspStiffness: 180,
    suspDamping: 20.5,
    maxRollRad: 0.052,
    maxPitchRad: 0.042,
    collisionMassFactor: 0.68,
  },
  sedan_sports: {
    massKg: 1320,
    engineForce: 40.2,
    topSpeedMs: 42.6,
    brakeForce: 44.0,
    reverseTopSpeedMs: 14.2,
    tireGrip: 1.05,
    cornerStiffness: 10.4,
    oversteerBias: 0.29,
    steerAuthority: 2.36,
    yawDamping: 8.5,
    suspStiffness: 136,
    suspDamping: 16.5,
    maxRollRad: 0.098,
    maxPitchRad: 0.066,
    collisionMassFactor: 1.06,
  },
  suv: {
    massKg: 1880,
    engineForce: 33.5,
    topSpeedMs: 40.0,
    brakeForce: 42.0,
    reverseTopSpeedMs: 13.8,
    tireGrip: 1.24,
    cornerStiffness: 12.2,
    oversteerBias: 0.17,
    steerAuthority: 2.24,
    yawDamping: 9.6,
    suspStiffness: 120,
    suspDamping: 15.0,
    maxRollRad: 0.125,
    maxPitchRad: 0.075,
    collisionMassFactor: 1.32,
  },
  police: {
    massKg: 1460,
    engineForce: 42.0,
    topSpeedMs: 45.5,
    brakeForce: 46.5,
    reverseTopSpeedMs: 15.0,
    tireGrip: 1.03,
    cornerStiffness: 10.3,
    oversteerBias: 0.36,
    steerAuthority: 2.38,
    yawDamping: 7.9,
    suspStiffness: 144,
    suspDamping: 17.5,
    maxRollRad: 0.096,
    maxPitchRad: 0.066,
    collisionMassFactor: 1.18,
  },
  truck: {
    massKg: 2350,
    engineForce: 32.5,
    topSpeedMs: 41.8,
    brakeForce: 40.0,
    reverseTopSpeedMs: 13.5,
    tireGrip: 0.94,
    cornerStiffness: 9.0,
    oversteerBias: 0.34,
    steerAuthority: 2.08,
    yawDamping: 7.5,
    suspStiffness: 108,
    suspDamping: 14.0,
    maxRollRad: 0.14,
    maxPitchRad: 0.082,
    collisionMassFactor: 1.54,
  },
  race_future: {
    massKg: 920,
    engineForce: 46.5,
    topSpeedMs: 47.0,
    brakeForce: 49.0,
    reverseTopSpeedMs: 15.5,
    tireGrip: 1.16,
    cornerStiffness: 12.0,
    oversteerBias: 0.31,
    steerAuthority: 2.52,
    yawDamping: 8.4,
    suspStiffness: 168,
    suspDamping: 19.5,
    maxRollRad: 0.07,
    maxPitchRad: 0.054,
    collisionMassFactor: 0.98,
  },
  vortex_gt: {
    massKg: 890,
    engineForce: 48.0,
    topSpeedMs: 48.2,
    brakeForce: 50.0,
    reverseTopSpeedMs: 16.0,
    tireGrip: 1.19,
    cornerStiffness: 12.3,
    oversteerBias: 0.25,
    steerAuthority: 2.5,
    yawDamping: 9.0,
    suspStiffness: 172,
    suspDamping: 20.0,
    maxRollRad: 0.064,
    maxPitchRad: 0.05,
    collisionMassFactor: 0.95,
  },
  hyperion_x: {
    massKg: 840,
    engineForce: 49.5,
    topSpeedMs: 49.4,
    brakeForce: 51.5,
    reverseTopSpeedMs: 16.5,
    tireGrip: 1.25,
    cornerStiffness: 13.0,
    oversteerBias: 0.29,
    steerAuthority: 2.6,
    yawDamping: 8.4,
    suspStiffness: 176,
    suspDamping: 20.5,
    maxRollRad: 0.058,
    maxPitchRad: 0.048,
    collisionMassFactor: 0.96,
  },
  hover_delorean: {
    massKg: 820,
    engineForce: 51.0,
    topSpeedMs: 50.5,
    brakeForce: 52.0,
    reverseTopSpeedMs: 17.0,
    tireGrip: 1.28,
    cornerStiffness: 13.2,
    oversteerBias: 0.2,
    steerAuthority: 2.56,
    yawDamping: 9.5,
    suspStiffness: 150,
    suspDamping: 18.0,
    maxRollRad: 0.105,
    maxPitchRad: 0.068,
    collisionMassFactor: 1.02,
  },
};

export function getCarPhysicsSpec(modelId?: string): CarPhysicsSpec {
  if (modelId && modelId in CAR_PHYSICS_SPECS) {
    return CAR_PHYSICS_SPECS[modelId as CarModelId];
  }
  return CAR_PHYSICS_SPECS[DEFAULT_CAR_CONFIG.modelId];
}

export function normalizeCarConfig(raw?: Partial<CarConfig> | null): CarConfig {
  const validModels = new Set(CAR_MODELS.map((m) => m.id));
  const validWheels = new Set(CAR_WHEELS.map((w) => w.id));
  const validSpoilers = new Set(CAR_SPOILERS.map((s) => s.id));
  const validDecals = new Set(CAR_DECALS.map((d) => d.id));
  const validTrails = new Set(CAR_TRAILS.map((t) => t.id));
  const validFinishes = new Set(CAR_PAINT_FINISHES.map((f) => f.id));
  const hexOk = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

  return {
    modelId: raw?.modelId && validModels.has(raw.modelId) ? raw.modelId : DEFAULT_CAR_CONFIG.modelId,
    bodyColor: hexOk(raw?.bodyColor) ? raw!.bodyColor! : DEFAULT_CAR_CONFIG.bodyColor,
    paintFinish:
      raw?.paintFinish && validFinishes.has(raw.paintFinish)
        ? raw.paintFinish
        : DEFAULT_CAR_CONFIG.paintFinish,
    wheelId: raw?.wheelId && validWheels.has(raw.wheelId) ? raw.wheelId : DEFAULT_CAR_CONFIG.wheelId,
    rimColor: hexOk(raw?.rimColor) ? raw!.rimColor! : DEFAULT_CAR_CONFIG.rimColor,
    spoilerId: raw?.spoilerId && validSpoilers.has(raw.spoilerId) ? raw.spoilerId : DEFAULT_CAR_CONFIG.spoilerId,
    decalId: raw?.decalId && validDecals.has(raw.decalId) ? raw.decalId : DEFAULT_CAR_CONFIG.decalId,
    trailId: raw?.trailId && validTrails.has(raw.trailId) ? raw.trailId : DEFAULT_CAR_CONFIG.trailId,
  };
}

export type CarPowerupKind =
  | 'homing_missile'
  | 'triple_missile'
  | 'leader_missile'
  | 'bomb'
  | 'oil_slick'
  | 'mud_trap'
  | 'lightning'
  | 'turbo'
  | 'shockwave'
  | 'wrench'
  | 'shield';

export const CAR_POWERUP_META: Record<
  CarPowerupKind,
  { name: string; short: string; color: string; desc: string }
> = {
  homing_missile: {
    name: 'Missile',
    short: 'Missile',
    color: '#EF4444',
    desc: 'Insegue il pilota davanti e provoca danni pesanti',
  },
  triple_missile: {
    name: 'Triplo Missile',
    short: '3x Razzi',
    color: '#FB923C',
    desc: 'Spara 3 razzi veloci dritti in linea retta',
  },
  leader_missile: {
    name: 'Colpo del Leader',
    short: 'Leader',
    color: '#DC2626',
    desc: 'Mega-razzo che vola alto e esplode sul 1° in classifica',
  },
  bomb: {
    name: 'Bomba',
    short: 'Bomba',
    color: '#F97316',
    desc: 'Piazza dietro di te una mina esplosiva sulla strada',
  },
  oil_slick: {
    name: "Macchia d'Olio",
    short: 'Olio',
    color: '#334155',
    desc: 'Fa sbandare e perdere aderenza per 1,5s chi ci passa sopra',
  },
  mud_trap: {
    name: 'Trappola Fango',
    short: 'Fango',
    color: '#92400E',
    desc: 'Resta a lungo in pista, attira le auto vicine e le frena',
  },
  lightning: {
    name: 'Fulmine',
    short: 'Fulmine',
    color: '#FACC15',
    desc: 'Colpisce la pista molto avanti al 1° in classifica',
  },
  turbo: {
    name: 'Turbo',
    short: 'Turbo',
    color: '#38BDF8',
    desc: 'Scatto ad alta velocità per alcuni secondi',
  },
  shockwave: {
    name: 'Onda Elettrica',
    short: 'Onda',
    color: '#8B5CF6',
    desc: 'Sbalza e rallenta le auto vicine',
  },
  wrench: {
    name: 'Chiave Inglese',
    short: 'Ripara',
    color: '#22C55E',
    desc: 'Ripara subito parte dell’energia',
  },
  shield: {
    name: 'Scudo',
    short: 'Scudo',
    color: '#06B6D4',
    desc: 'Assorbe gli attacchi nemici per alcuni secondi',
  },
};

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type CircuitWeather = 'sunny' | 'rain' | 'storm' | 'windy' | 'foggy';
export type CircuitTimeOfDay = 'day' | 'sunset' | 'night';
export type CircuitTrackId = 'classic' | 'ring' | 'candy' | 'rally';
export type CarChaosRaceFormat = 'standard' | 'knockout';
export type CarChaosKnockoutIntervalSec = 15 | 20 | 25 | 30;

export interface CarChaosSettings {
  laps: 2 | 3 | 5;
  durationMinutes: 3 | 5 | 7;
  botCount?: number;
  botDifficulty?: BotDifficulty;
  disabledPowerups?: CarPowerupKind[];
  weather?: CircuitWeather;
  timeOfDay?: CircuitTimeOfDay;
  trackId?: CircuitTrackId;
  raceFormat?: CarChaosRaceFormat;
  knockoutIntervalSec?: CarChaosKnockoutIntervalSec;
}

export const DEFAULT_CARCHAOS_SETTINGS: CarChaosSettings = {
  laps: 3,
  durationMinutes: 5,
  botCount: 0,
  botDifficulty: 'medium',
  disabledPowerups: [],
  weather: 'sunny',
  timeOfDay: 'day',
  trackId: 'classic',
  raceFormat: 'standard',
  knockoutIntervalSec: 20,
};

export interface CarItemBoxState {
  id: string;
  kind: CarPowerupKind;
  pos: Vec3;
  active: boolean;
  respawnTimer: number;
}

export type CarProjectileKind = 'homing_missile' | 'straight_rocket' | 'leader_missile';

export interface CarProjectileState {
  id: string;
  kind: CarProjectileKind;
  ownerId: string;
  targetId?: string | null;
  pos: Vec3;
  yaw: number;
  speed: number;
  life: number;
}

export type CarBombKind = 'bomb' | 'oil_slick' | 'mud_trap';

export interface CarBombState {
  id: string;
  kind?: CarBombKind;
  ownerId: string;
  pos: Vec3;
  armTimer: number;
}

export interface CarLightningStrikeState {
  id: string;
  ownerId: string;
  pos: Vec3;
  radius: number;
  warnTimer: number;
  activeTimer: number;
  triggered: boolean;
}

export interface CarShockwaveState {
  id: string;
  ownerId: string;
  pos: Vec3;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
}

export interface CarStandingEntry {
  playerId: string;
  username: string;
  rank: number;
  lap: number;
  finished: boolean;
  eliminated?: boolean;
  finishTimeMs: number | null;
  carHp: number;
  destroyed: boolean;
  carModelId: CarModelId;
  bodyColor: string;
  carConfig?: CarConfig;
  skin?: CharacterSkin;
}

export interface CarChaosMatchState {
  totalLaps: number;
  timeRemainingMs: number;
  finishCountdownMs: number | null;
  winnerPlayerId: string | null;
  raceFormat?: CarChaosRaceFormat;
  knockoutIntervalSec?: number;
  knockoutTimerMs?: number;
  knockoutRound?: number;
  lastEliminatedName?: string | null;
  introElapsedMs?: number;
  introDurationMs?: number;
  introSkipVotes?: string[];
  introSkipRequired?: number;
  itemBoxes: CarItemBoxState[];
  projectiles: CarProjectileState[];
  bombs: CarBombState[];
  lightningStrikes: CarLightningStrikeState[];
  shockwaves: CarShockwaveState[];
  standings: CarStandingEntry[];
  weather?: CircuitWeather;
  timeOfDay?: CircuitTimeOfDay;
  trackId?: CircuitTrackId;
  personalNotice?: string;
  lastProcessedSeq?: Record<string, number>;
  simStep?: number;
  inputQueueDepth?: Record<string, number>;
}

export type AnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'jump'
  | 'fall'
  | 'roll'
  | 'slide'
  | 'drive'
  | 'drag'
  | 'ko'
  | 'attack'
  | 'victory'
  | 'defeat';

export interface AnimalCharacterDef {
  id: string;
  name: string;
  modelUrl: string;
  price: number;
  accentColor: string;
  tagline: string;
  rarity: CarRarity;
  procedural?: boolean;
}

export const ANIMAL_CHARACTERS: AnimalCharacterDef[] = [
  {
    id: 'fox',
    name: 'Volpe Guizzo',
    modelUrl: '/models/fox.glb',
    price: 0,
    accentColor: '#F97316',
    tagline: 'Agile e scattante',
    rarity: 'common',
  },
  {
    id: 'panda',
    name: 'Panda Paffuto',
    modelUrl: '/models/panda.glb',
    price: 0,
    accentColor: '#38BDF8',
    tagline: 'Equilibrio perfetto',
    rarity: 'common',
  },
  {
    id: 'bunny',
    name: 'Coniglio Hop',
    modelUrl: '/models/bunny.glb',
    price: 0,
    accentColor: '#EC4899',
    tagline: 'Salti altissimi',
    rarity: 'common',
  },
  {
    id: 'cat',
    name: 'Gatto Scatto',
    modelUrl: '/models/cat.glb',
    price: 0,
    accentColor: '#F59E0B',
    tagline: 'Riflessi felini',
    rarity: 'common',
  },
  {
    id: 'penguin',
    name: 'Pinguino Flip',
    modelUrl: '/models/penguin.glb',
    price: 0,
    accentColor: '#06B6D4',
    tagline: 'Asso del ghiaccio',
    rarity: 'common',
  },
  {
    id: 'mouse',
    name: 'Topo Speedy',
    modelUrl: '',
    price: 110,
    accentColor: '#94A3B8',
    tagline: 'Piccolo ma fulmineo',
    rarity: 'uncommon',
    procedural: true,
  },
  {
    id: 'koala',
    name: 'Koala Chill',
    modelUrl: '/models/koala.glb',
    price: 120,
    accentColor: '#8B5CF6',
    tagline: 'Presa d’acciaio',
    rarity: 'uncommon',
  },
  {
    id: 'dog',
    name: 'Cane Rex',
    modelUrl: '',
    price: 130,
    accentColor: '#D97706',
    tagline: 'Fedele pilota d’oro',
    rarity: 'uncommon',
    procedural: true,
  },
  {
    id: 'cow',
    name: 'Mucca Lola',
    modelUrl: '',
    price: 140,
    accentColor: '#64748B',
    tagline: 'Potenza da fattoria',
    rarity: 'uncommon',
    procedural: true,
  },
  {
    id: 'frog',
    name: 'Rana Hop',
    modelUrl: '',
    price: 150,
    accentColor: '#22C55E',
    tagline: 'Salti elastici in curva',
    rarity: 'rare',
    procedural: true,
  },
  {
    id: 'dolphin',
    name: 'Delfino Splash',
    modelUrl: '',
    price: 160,
    accentColor: '#0EA5E9',
    tagline: 'Onda supersonica',
    rarity: 'rare',
    procedural: true,
  },
  {
    id: 'lion',
    name: 'Leone Ruggi',
    modelUrl: '/models/lion.glb',
    price: 180,
    accentColor: '#EAB308',
    tagline: 'Cuore coraggioso',
    rarity: 'rare',
  },
  {
    id: 'horse',
    name: 'Cavallo Fulmine',
    modelUrl: '',
    price: 190,
    accentColor: '#B45309',
    tagline: 'Puro galoppo turbo',
    rarity: 'rare',
    procedural: true,
  },
  {
    id: 'wolf',
    name: 'Lupo Ombra',
    modelUrl: '',
    price: 220,
    accentColor: '#475569',
    tagline: 'Predatore notturno',
    rarity: 'epic',
    procedural: true,
  },
  {
    id: 'tiger',
    name: 'Tigre Blitz',
    modelUrl: '/models/tiger.glb',
    price: 240,
    accentColor: '#EF4444',
    tagline: 'Velocità pura',
    rarity: 'epic',
  },
  {
    id: 'shark',
    name: 'Squalo Turbo',
    modelUrl: '',
    price: 280,
    accentColor: '#0284C7',
    tagline: 'Morso d’acciaio',
    rarity: 'legendary',
    procedural: true,
  },
];

export interface CharacterSkin {
  characterId: string;
  bodyColor: string;
}

export const DEFAULT_SKIN: CharacterSkin = {
  characterId: 'fox',
  bodyColor: '#F97316',
};

export function getAnimalDef(characterId?: string): AnimalCharacterDef {
  return (
    ANIMAL_CHARACTERS.find((a) => a.id === characterId) || ANIMAL_CHARACTERS[0]
  );
}

export type CosmeticCategory =
  | 'car'
  | 'animal'
  | 'color'
  | 'finish'
  | 'wheel'
  | 'rim'
  | 'spoiler'
  | 'decal'
  | 'trail';

export interface CosmeticCatalogEntry {
  id: string;
  category: CosmeticCategory;
  name: string;
  price: number;
  rarity: CarRarity;
  value: string;
  accentColor?: string;
}

export function getAllCosmeticEntries(): CosmeticCatalogEntry[] {
  const entries: CosmeticCatalogEntry[] = [];
  for (const c of CAR_MODELS) {
    entries.push({
      id: c.id,
      category: 'car',
      name: c.name,
      price: c.price,
      rarity: c.rarity,
      value: c.id,
      accentColor: c.accentColor,
    });
  }
  for (const a of ANIMAL_CHARACTERS) {
    entries.push({
      id: a.id,
      category: 'animal',
      name: a.name,
      price: a.price,
      rarity: a.rarity,
      value: a.id,
      accentColor: a.accentColor,
    });
  }
  for (const col of CAR_BODY_COLORS) {
    entries.push({
      id: `color:${col.id}`,
      category: 'color',
      name: `Vernice ${col.name}`,
      price: col.price,
      rarity: col.rarity,
      value: col.hex,
      accentColor: col.hex,
    });
    entries.push({
      id: `rim:${col.id}`,
      category: 'rim',
      name: `Cerchi ${col.name}`,
      price: col.rimPrice ?? col.price,
      rarity: col.rarity,
      value: col.hex,
      accentColor: col.hex,
    });
  }
  for (const fin of CAR_PAINT_FINISHES) {
    entries.push({
      id: `finish:${fin.id}`,
      category: 'finish',
      name: `Finitura ${fin.name}`,
      price: fin.price,
      rarity: fin.rarity,
      value: fin.id,
    });
  }
  for (const wh of CAR_WHEELS) {
    entries.push({
      id: `wheel:${wh.id}`,
      category: 'wheel',
      name: `Ruote ${wh.name}`,
      price: wh.price,
      rarity: wh.rarity,
      value: wh.id,
    });
  }
  for (const sp of CAR_SPOILERS) {
    entries.push({
      id: `spoiler:${sp.id}`,
      category: 'spoiler',
      name: `Alettone ${sp.name}`,
      price: sp.price,
      rarity: sp.rarity,
      value: sp.id,
    });
  }
  for (const dec of CAR_DECALS) {
    entries.push({
      id: `decal:${dec.id}`,
      category: 'decal',
      name: `Adesivo ${dec.name}`,
      price: dec.price,
      rarity: dec.rarity,
      value: dec.id,
    });
  }
  for (const tr of CAR_TRAILS) {
    entries.push({
      id: `trail:${tr.id}`,
      category: 'trail',
      name: `Scia ${tr.name}`,
      price: tr.price,
      rarity: tr.rarity,
      value: tr.id,
      accentColor: tr.color,
    });
  }
  return entries;
}

export function getCosmeticCatalogEntry(itemId: string): CosmeticCatalogEntry | undefined {
  return getAllCosmeticEntries().find((e) => e.id === itemId);
}

export const TEST_UNLOCK_ALL = true;

export function getStarterCosmeticIds(): string[] {
  if (TEST_UNLOCK_ALL) {
    return getAllCosmeticIds();
  }
  const defColorId = findColorIdByHex(DEFAULT_CAR_CONFIG.bodyColor);
  return getAllCosmeticEntries()
    .filter(
      (e) =>
        e.price === 0 ||
        e.id === DEFAULT_CAR_CONFIG.modelId ||
        e.id === `finish:${DEFAULT_CAR_CONFIG.paintFinish}` ||
        e.id === `decal:${DEFAULT_CAR_CONFIG.decalId}` ||
        (defColorId ? e.id === `color:${defColorId}` : false),
    )
    .map((e) => e.id);
}

export function getAllCosmeticIds(): string[] {
  return getAllCosmeticEntries().map((e) => e.id);
}

export function findColorIdByHex(hex?: string): string | undefined {
  if (!hex) return undefined;
  const match = CAR_BODY_COLORS.find((c) => c.hex.toLowerCase() === hex.toLowerCase());
  return match?.id;
}

export interface BattlePassTier {
  tier: number;
  pointsRequired: number;
  rewardType: 'coins' | 'cosmetic' | 'mystery_box';
  coinsAmount?: number;
  itemId?: string;
  minRarity?: CarRarity;
  rarity: CarRarity;
  label: string;
}

export const BATTLE_PASS_TIERS: BattlePassTier[] = [
  { tier: 1, pointsRequired: 0, rewardType: 'coins', coinsAmount: 60, rarity: 'common', label: '+60 Monete' },
  { tier: 2, pointsRequired: 15, rewardType: 'cosmetic', itemId: 'decal:checkers', coinsAmount: 110, rarity: 'uncommon', label: 'Adesivo Scacchi' },
  { tier: 3, pointsRequired: 35, rewardType: 'cosmetic', itemId: 'mouse', coinsAmount: 110, rarity: 'uncommon', label: 'Pilota Topo Speedy' },
  { tier: 4, pointsRequired: 60, rewardType: 'cosmetic', itemId: 'spoiler:ducktail', coinsAmount: 120, rarity: 'uncommon', label: "Alettone Coda d'Anatra" },
  { tier: 5, pointsRequired: 90, rewardType: 'mystery_box', minRarity: 'uncommon', coinsAmount: 150, rarity: 'rare', label: 'Cassa Sorpresa Rara' },
  { tier: 6, pointsRequired: 125, rewardType: 'cosmetic', itemId: 'color:mint_cyber', coinsAmount: 160, rarity: 'rare', label: 'Vernice Menta Cyber' },
  { tier: 7, pointsRequired: 165, rewardType: 'cosmetic', itemId: 'dolphin', coinsAmount: 160, rarity: 'rare', label: 'Pilota Delfino Splash' },
  { tier: 8, pointsRequired: 210, rewardType: 'cosmetic', itemId: 'trail:frost_ice', coinsAmount: 200, rarity: 'rare', label: 'Scia Ghiaccio Polare' },
  { tier: 9, pointsRequired: 260, rewardType: 'cosmetic', itemId: 'police', coinsAmount: 240, rarity: 'rare', label: 'Auto Interceptor' },
  { tier: 10, pointsRequired: 315, rewardType: 'mystery_box', minRarity: 'rare', coinsAmount: 250, rarity: 'epic', label: 'Cassa Epica' },
  { tier: 11, pointsRequired: 375, rewardType: 'cosmetic', itemId: 'wheel:future', coinsAmount: 280, rarity: 'epic', label: 'Ruote Futuristiche' },
  { tier: 12, pointsRequired: 440, rewardType: 'cosmetic', itemId: 'spoiler:cyber_wing', coinsAmount: 310, rarity: 'epic', label: 'Ala Cyber Neon' },
  { tier: 13, pointsRequired: 510, rewardType: 'cosmetic', itemId: 'trail:plasma_violet', coinsAmount: 320, rarity: 'epic', label: 'Scia Anelli Plasma' },
  { tier: 14, pointsRequired: 590, rewardType: 'cosmetic', itemId: 'shark', coinsAmount: 350, rarity: 'legendary', label: 'Pilota Squalo Turbo' },
  { tier: 15, pointsRequired: 680, rewardType: 'cosmetic', itemId: 'finish:galaxy', coinsAmount: 380, rarity: 'legendary', label: 'Vernice Galassia' },
  { tier: 16, pointsRequired: 780, rewardType: 'cosmetic', itemId: 'race_future', coinsAmount: 420, rarity: 'epic', label: 'Auto Cyber Dart' },
  { tier: 17, pointsRequired: 900, rewardType: 'cosmetic', itemId: 'hyperion_x', coinsAmount: 460, rarity: 'legendary', label: 'Auto Hyperion X' },
  { tier: 18, pointsRequired: 1040, rewardType: 'cosmetic', itemId: 'hover_delorean', coinsAmount: 550, rarity: 'legendary', label: 'Auto Volante DeLorean Flux' },
];

export function getBattlePassPoints(profile: Pick<PlayerProfile, 'wins' | 'level' | 'matchesPlayed'>): number {
  return profile.wins * 25 + Math.max(0, profile.level - 1) * 20 + profile.matchesPlayed * 5;
}

export interface ControlPos {
  x: number;
  y: number;
}

export interface ControlLayout {
  joystick: ControlPos;
  powerup: ControlPos;
  grab: ControlPos;
  jump: ControlPos;
}

export const DEFAULT_CONTROL_LAYOUT: ControlLayout = {
  joystick: { x: 0.16, y: 0.77 },
  powerup: { x: 0.16, y: 0.48 },
  grab: { x: 0.71, y: 0.80 },
  jump: { x: 0.87, y: 0.75 },
};

export interface PlayerProfile {
  id: string;
  username: string;
  avatarColor: string;
  level: number;
  xp: number;
  coins: number;
  wins: number;
  matchesPlayed: number;
  revives: number;
  bestTimes: Partial<Record<WorldId, number>>;
  unlockedCosmetics: string[];
  claimedPassTiers: number[];
  equippedSkin: CharacterSkin;
  equippedCar?: CarConfig;
  isGuest?: boolean;
}

export interface LeaderboardEntry {
  id: string;
  worldId: WorldId;
  mode: string;
  teamName: string;
  playerNames: string[];
  timeMs: number;
  createdAt: string;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ObstacleKind =
  | 'platform'
  | 'wall'
  | 'pillar'
  | 'ice_zone'
  | 'mud_zone'
  | 'conveyor'
  | 'sway_bridge'
  | 'geyser'
  | 'moving_platform'
  | 'crumbling_tile'
  | 'disappearing_platform'
  | 'trampoline'
  | 'pendulum'
  | 'spinner'
  | 'roller'
  | 'fan'
  | 'moving_wall'
  | 'laser'
  | 'auto_door'
  | 'coop_door'
  | 'coop_pad'
  | 'cannon_ball'
  | 'slide_ramp'
  | 'revive_pad'
  | 'checkpoint'
  | 'finish';

export interface ObstacleDef {
  id: string;
  kind: ObstacleKind;
  biome?: BiomeId;
  pos: Vec3;
  size: Vec3;
  color?: string;
  accentColor?: string;
  moveAxis?: 'x' | 'y' | 'z';
  moveRange?: number;
  moveSpeed?: number;
  phase?: number;
  spinSpeed?: number;
  armLength?: number;
  swingAngle?: number;
  forceDir?: Vec3;
  bounceForce?: number;
  cyclePeriod?: number;
  activeRatio?: number;
  checkpointIndex?: number;
  tiltZ?: number;
  tiltX?: number;
  doorId?: string;
  padSide?: 'left' | 'right';
  style?: string;
}

export interface WorldDef {
  id: WorldId;
  name: string;
  subtitle: string;
  panoramaTag: string;
  themeColor: string;
  skyTop: string;
  skyBottom: string;
  fogColor: string;
  hazardY: number;
  hazardType: 'void' | 'lava' | 'water' | 'abyss_ice';
  ropeLength: number;
  finishZ: number;
  waypoints: Vec3[];
  obstacles: ObstacleDef[];
}

export interface PlayerInputStep {
  seq: number;
  moveX: number;
  moveZ: number;
  useItem?: boolean;
  useItem2?: boolean;
}

export interface PlayerInput {
  seq?: number;
  steps?: PlayerInputStep[];
  moveX: number;
  moveZ: number;
  cameraYaw: number;
  jump: boolean;
  roll: boolean;
  grab: boolean;
  infect?: boolean;
  knife?: boolean;
  interact?: boolean;
  capture?: boolean;
  hide?: boolean;
  exitHide?: boolean;
  flashlightRadius?: number;
  drift?: boolean;
  useItem?: boolean;
  useItem2?: boolean;
  netInterpMs?: number;
}

export interface PlayerSimState {
  playerId: string;
  username: string;
  teamId: number;
  slotIndex: number;
  skin: CharacterSkin;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  grounded: boolean;
  onIce: boolean;
  onMud?: boolean;
  isKO: boolean;
  koTimer: number;
  animState: AnimState;
  rollCooldown: number;
  grabbing: boolean;
  checkpointIndex: number;
  finished: boolean;
  finishTimeMs: number | null;
  connected: boolean;
  coyoteTimer: number;
  jumpBuffer: number;
  stumbleTimer: number;
  // Infection mode fields (sanitized per viewer on server)
  role?: InfectionRole;
  alive?: boolean;
  escaped?: boolean;
  infectCooldown?: number;
  knifeCooldown?: number;
  infectChannelProgress?: number;
  infectTargetId?: string | null;
  interactProgress?: number;
  attackTimer?: number;
  // Hide & Seek mode fields (sanitized per viewer on server)
  hsRole?: HideSeekRole;
  hiddenSpotId?: string | null;
  hideRemainingSec?: number;
  hideMaxSec?: number;
  captureCooldown?: number;
  flashlightRadius?: number;
  visibleToSeeker?: boolean;
  // Car Chaos racing fields
  carConfig?: CarConfig;
  carHp?: number;
  carMaxHp?: number;
  carSpeed?: number;
  carGear?: number;
  carSteer?: number;
  carDrifting?: boolean;
  carTurboTimer?: number;
  carShieldTimer?: number;
  carSlowTimer?: number;
  carOilSpinTimer?: number;
  carOilSpinDir?: number;
  carHitTimer?: number;
  carRepairTimer?: number;
  carDestroyedTimer?: number;
  carInvulnTimer?: number;
  carHeldItem?: CarPowerupKind | null;
  carHeldItem2?: CarPowerupKind | null;
  carLap?: number;
  carRank?: number;
  carProgress?: number;
  carFinished?: boolean;
  carEliminated?: boolean;
  carFinishTimeMs?: number | null;
  carFinishOrder?: number;
  isBot?: boolean;
  carPitch?: number;
  carRoll?: number;
  carSuspOffset?: number;
  carSlipRatio?: number;
  carYawVel?: number;
  carGearShiftTimer?: number;
  carSuspVel?: number;
  carOnShortcut?: boolean;
  carSampleHint?: number;
  lastInputSeq?: number;
}

export interface TeamSimState {
  teamId: number;
  name: string;
  color: string;
  ropeLength: number;
  ropeTension: number;
  ropeNodes: Vec3[];
  checkpointIndex: number;
  finished: boolean;
  finishTimeMs: number | null;
}

export interface DynamicObstacleState {
  id: string;
  crumbleState?: 'intact' | 'shaking' | 'fallen';
  crumbleTimer?: number;
  teamCrumble?: Record<number, 'intact' | 'shaking' | 'fallen'>;
  unlockedTeams?: number[];
  padActiveTeams?: number[];
  posOffset?: Vec3;
  angle?: number;
  active?: boolean;
}

export const ISLAND_BIOME_ZONES: { id: BiomeId; name: string; minZ: number; maxZ: number }[] = [
  { id: 'port', name: 'Porto Abbandonato', minZ: -52, maxZ: 40 },
  { id: 'jungle', name: 'Giungla', minZ: -116, maxZ: -52 },
  { id: 'factory', name: 'Fabbrica', minZ: -182, maxZ: -116 },
  { id: 'caves', name: 'Grotte Sotterranee', minZ: -246, maxZ: -182 },
  { id: 'volcano', name: 'Zona Vulcanica', minZ: -308, maxZ: -246 },
  { id: 'bridges', name: 'Ponti Sospesi', minZ: -366, maxZ: -308 },
  { id: 'arena', name: 'Area Finale', minZ: -500, maxZ: -366 },
];

export function getIslandBiomeAtZ(z: number): { id: BiomeId; name: string } {
  for (const zone of ISLAND_BIOME_ZONES) {
    if (z >= zone.minZ && z <= zone.maxZ) {
      return zone;
    }
  }
  return z > 0 ? ISLAND_BIOME_ZONES[0] : ISLAND_BIOME_ZONES[ISLAND_BIOME_ZONES.length - 1];
}

export interface GameEvent {
  type:
    | 'jump'
    | 'ko'
    | 'revive'
    | 'checkpoint'
    | 'bounce'
    | 'finish'
    | 'hit'
    | 'infect'
    | 'knife'
    | 'objective'
    | 'blackout'
    | 'power_restored'
    | 'radar'
    | 'door_lock'
    | 'escape'
    | 'capture'
    | 'hide_enter'
    | 'hide_exit'
    | 'hunt_start'
    | 'car_box'
    | 'car_missile'
    | 'car_bomb_drop'
    | 'car_bomb_explode'
    | 'car_oil_slip'
    | 'car_mud_hit'
    | 'car_knockout'
    | 'car_lightning_warn'
    | 'car_lightning_hit'
    | 'car_turbo'
    | 'car_shockwave'
    | 'car_repair'
    | 'car_shield'
    | 'car_shield_block'
    | 'car_hit'
    | 'car_wall_hit'
    | 'car_collision'
    | 'car_jump'
    | 'car_land'
    | 'car_explode'
    | 'car_respawn'
    | 'car_lap';
  playerId?: string;
  targetId?: string;
  teamId?: number;
  pos?: Vec3;
  label?: string;
}

export interface LabObjectiveState {
  id: string;
  label: string;
  roomName: string;
  pos: Vec3;
  completed: boolean;
  active: boolean;
}

export interface LabDoorState {
  id: string;
  kind: 'auto' | 'lockable' | 'exit';
  pos: Vec3;
  size: Vec3;
  open: boolean;
  lockedTimer: number;
  cooldownTimer: number;
}

export interface LabRadarBlip {
  x: number;
  z: number;
  isInfected?: boolean;
}

export interface InfectionMatchState {
  timeRemainingMs: number;
  totalDurationMs: number;
  aliveSurvivors: number;
  aliveInfected: number;
  eliminatedCount: number;
  objectivesCompleted: number;
  objectivesRequired: number;
  exitUnlocked: boolean;
  blackoutActive: boolean;
  blackoutTimer: number;
  radarActiveTimer: number;
  radarCooldown: number;
  winnerFaction: 'survivors' | 'infected' | null;
  winReason: string;
  currentRoomName: string;
  objectives: LabObjectiveState[];
  doors: LabDoorState[];
  radarBlips: LabRadarBlip[];
  canInfectTarget: boolean;
  canKnifeTarget: boolean;
  nearbyDevice: {
    id: string;
    kind: 'objective' | 'generator' | 'radar' | 'door_lock' | 'exit';
    label: string;
    cooldown: number;
  } | null;
  personalNotice?: string;
  revealedRoles?: Record<string, 'survivor' | 'infected'>;
}

export interface MatchSnapshot {
  tick: number;
  elapsedMs: number;
  serverTimeMs?: number;
  worldId: WorldId;
  mode: GameMode;
  status: 'intro' | 'countdown' | 'playing' | 'finished';
  countdownSec: number;
  players: PlayerSimState[];
  teams: TeamSimState[];
  dynamicObstacles: DynamicObstacleState[];
  events: GameEvent[];
  winnerTeamId: number | null;
  infection?: InfectionMatchState;
  hideSeek?: HideSeekMatchState;
  carChaos?: CarChaosMatchState;
  netOnly?: boolean;
  netFrame?: import('./netcode.ts').NetFrame;
}

export interface RoomMember {
  playerId: string;
  username: string;
  teamId: number;
  ready: boolean;
  connected: boolean;
  skin: CharacterSkin;
  carConfig?: CarConfig;
  level: number;
}

export interface RoomState {
  roomId: string;
  code: string;
  hostId: string;
  isPublic: boolean;
  mode: RoomMode;
  maxPlayers: number;
  worldId: WorldId;
  ropeLength: number;
  status: 'lobby' | 'countdown' | 'playing' | 'finished';
  countdownSec: number;
  members: RoomMember[];
  infectionSettings: InfectionSettings;
  hideSeekSettings: HideSeekSettings;
  carChaosSettings?: CarChaosSettings;
}

export interface RoomSummary {
  roomId: string;
  code: string;
  worldId: WorldId;
  mode: RoomMode;
  playerCount: number;
  maxPlayers: number;
  status: string;
}

export interface FriendEntry {
  playerId: string;
  username: string;
  equippedSkin: CharacterSkin;
  wins: number;
  level: number;
  online: boolean;
  inRoom?: boolean;
}

export interface FriendRequestEntry {
  id: string;
  playerId: string;
  username: string;
  equippedSkin: CharacterSkin;
  wins: number;
  level: number;
  online: boolean;
  createdAt: string;
}

export interface FriendSearchResult {
  playerId: string;
  username: string;
  equippedSkin: CharacterSkin;
  wins: number;
  level: number;
  online: boolean;
  isFriend: boolean;
  requestSent: boolean;
  requestReceived: boolean;
}

export interface FriendsStateSnapshot {
  friends: FriendEntry[];
  incomingRequests: FriendRequestEntry[];
  outgoingRequests: FriendRequestEntry[];
}

export interface LobbyInviteEntry {
  id: string;
  roomId: string;
  roomCode: string;
  worldId: WorldId;
  mode: RoomMode;
  fromPlayerId: string;
  fromUsername: string;
  fromSkin: CharacterSkin;
  fromWins: number;
  createdAt: number;
}

export const TEAM_META = [
  { id: 0, name: 'Squadra Corallo', color: '#FF4D6D' },
  { id: 1, name: 'Squadra Ciano', color: '#06B6D4' },
  { id: 2, name: 'Squadra Oro', color: '#F59E0B' },
  { id: 3, name: 'Squadra Verde', color: '#22C55E' },
];
