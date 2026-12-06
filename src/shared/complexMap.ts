import type {
  HideSeekDoorState,
  HidingSpotKind,
  HidingSpotState,
  Vec3,
} from './types.ts';

export type ComplexRoomId =
  | 'mensa'
  | 'reattore'
  | 'motori_n'
  | 'motori_s'
  | 'sicurezza'
  | 'infermeria'
  | 'elettricita'
  | 'magazzino'
  | 'amministrazione'
  | 'ossigeno'
  | 'armeria'
  | 'comunicazioni'
  | 'scudi'
  | 'controllo'
  | 'corridoi';

export interface ComplexRoomDef {
  id: ComplexRoomId;
  name: string;
  shortLabel: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorColor: string;
  accentColor: string;
  floorPattern?: 'checkered' | 'grid' | 'ribbed' | 'wires' | 'clean' | 'purple';
  isDarkZone?: boolean;
}

export interface ComplexCorridorRect {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  isDarkZone?: boolean;
}

export type ComplexPropKind =
  | 'wall'
  | 'hull_void'
  | 'round_table'
  | 'lab_table'
  | 'bio_tank'
  | 'reactor_core'
  | 'bed'
  | 'scanner'
  | 'generator'
  | 'control_console'
  | 'crate_decor'
  | 'shelf_decor'
  | 'pillar'
  | 'counter';

export interface ComplexBlockDef {
  id: string;
  kind: ComplexPropKind;
  pos: Vec3;
  size: Vec3;
  color?: string;
  accentColor?: string;
}

export interface HidingSpotDef {
  id: string;
  kind: HidingSpotKind;
  label: string;
  room: ComplexRoomId;
  roomName: string;
  pos: Vec3;
  size: Vec3;
  rotY: number;
  isSecret?: boolean;
}

export interface ComplexDoorDef {
  id: string;
  kind: 'auto' | 'lockdown';
  pos: Vec3;
  size: Vec3;
  axis: 'x' | 'z';
}

// Compact Skeld-proportioned station (58m x 36m total cutaway hull)
export const COMPLEX_BOUNDS = {
  minX: -29,
  maxX: 29,
  minZ: -18,
  maxZ: 18,
};

export const COMPLEX_ROOMS: ComplexRoomDef[] = [
  {
    id: 'mensa',
    name: 'Mensa Centrale',
    shortLabel: 'MENSA',
    minX: -3,
    maxX: 8,
    minZ: -15,
    maxZ: -4,
    floorColor: '#9AA3AE',
    accentColor: '#3B82F6',
    floorPattern: 'checkered',
  },
  {
    id: 'reattore',
    name: 'Reattore',
    shortLabel: 'REATT.',
    minX: -26,
    maxX: -20,
    minZ: -5,
    maxZ: 5,
    floorColor: '#4E476E',
    accentColor: '#60A5FA',
    floorPattern: 'purple',
  },
  {
    id: 'motori_n',
    name: 'Motore Nord',
    shortLabel: 'MOT. N',
    minX: -20,
    maxX: -14,
    minZ: -13,
    maxZ: -7,
    floorColor: '#58606B',
    accentColor: '#F97316',
    floorPattern: 'grid',
  },
  {
    id: 'motori_s',
    name: 'Motore Sud',
    shortLabel: 'MOT. S',
    minX: -20,
    maxX: -14,
    minZ: 7,
    maxZ: 13,
    floorColor: '#58606B',
    accentColor: '#F97316',
    floorPattern: 'grid',
  },
  {
    id: 'sicurezza',
    name: 'Sicurezza',
    shortLabel: 'SICUR.',
    minX: -15,
    maxX: -12,
    minZ: -4,
    maxZ: 3,
    floorColor: '#4A6E62',
    accentColor: '#34D399',
    floorPattern: 'clean',
  },
  {
    id: 'infermeria',
    name: 'Infermeria',
    shortLabel: 'INFERM.',
    minX: -10,
    maxX: -5,
    minZ: -7,
    maxZ: 0,
    floorColor: '#7B95A8',
    accentColor: '#2DD4BF',
    floorPattern: 'clean',
  },
  {
    id: 'elettricita',
    name: 'Elettricità',
    shortLabel: 'ELETTR.',
    minX: -10,
    maxX: -5,
    minZ: 2,
    maxZ: 8,
    floorColor: '#544B43',
    accentColor: '#FACC15',
    floorPattern: 'wires',
  },
  {
    id: 'magazzino',
    name: 'Magazzino',
    shortLabel: 'MAGAZ.',
    minX: -2,
    maxX: 5,
    minZ: 2,
    maxZ: 14,
    floorColor: '#666F7B',
    accentColor: '#22C55E',
    floorPattern: 'grid',
  },
  {
    id: 'amministrazione',
    name: 'Amministrazione',
    shortLabel: 'ADMIN',
    minX: 7,
    maxX: 13,
    minZ: -1,
    maxZ: 5,
    floorColor: '#7C5361',
    accentColor: '#FB7185',
    floorPattern: 'clean',
  },
  {
    id: 'ossigeno',
    name: 'Filtro O2',
    shortLabel: 'O2',
    minX: 10,
    maxX: 14,
    minZ: -7,
    maxZ: -3,
    floorColor: '#4A7274',
    accentColor: '#2DD4BF',
    floorPattern: 'clean',
  },
  {
    id: 'armeria',
    name: 'Armeria',
    shortLabel: 'ARMER.',
    minX: 15,
    maxX: 22,
    minZ: -13,
    maxZ: -7,
    floorColor: '#6E454E',
    accentColor: '#EF4444',
    floorPattern: 'grid',
  },
  {
    id: 'comunicazioni',
    name: 'Comunicazioni',
    shortLabel: 'COMUN.',
    minX: 8,
    maxX: 14,
    minZ: 12,
    maxZ: 16,
    floorColor: '#4B5B6E',
    accentColor: '#38BDF8',
    floorPattern: 'grid',
  },
  {
    id: 'scudi',
    name: 'Scudi',
    shortLabel: 'SCUDI',
    minX: 15,
    maxX: 22,
    minZ: 7,
    maxZ: 13,
    floorColor: '#8B7B65',
    accentColor: '#FACC15',
    floorPattern: 'clean',
  },
  {
    id: 'controllo',
    name: 'Ponte di Comando',
    shortLabel: 'COMANDO',
    minX: 22,
    maxX: 28,
    minZ: -4,
    maxZ: 4,
    floorColor: '#485A6E',
    accentColor: '#38BDF8',
    floorPattern: 'grid',
  },
];

export const COMPLEX_WALKABLE_RECTS: {
  id: string;
  room: ComplexRoomId;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  isCorridor?: boolean;
}[] = [
  // Rooms matching Skeld cutaway reference layout
  { id: 'r_mensa', room: 'mensa', minX: -3, maxX: 8, minZ: -15, maxZ: -4 },
  { id: 'r_reatt', room: 'reattore', minX: -26, maxX: -20, minZ: -5, maxZ: 5 },
  { id: 'r_mot_n', room: 'motori_n', minX: -20, maxX: -14, minZ: -13, maxZ: -7 },
  { id: 'r_mot_s', room: 'motori_s', minX: -20, maxX: -14, minZ: 7, maxZ: 13 },
  { id: 'r_sic', room: 'sicurezza', minX: -15, maxX: -12, minZ: -4, maxZ: 3 },
  { id: 'r_inf', room: 'infermeria', minX: -10, maxX: -5, minZ: -7, maxZ: 0 },
  { id: 'r_ele', room: 'elettricita', minX: -10, maxX: -5, minZ: 2, maxZ: 8 },
  { id: 'r_mag', room: 'magazzino', minX: -2, maxX: 5, minZ: 2, maxZ: 14 },
  { id: 'r_adm', room: 'amministrazione', minX: 7, maxX: 13, minZ: -1, maxZ: 5 },
  { id: 'r_o2', room: 'ossigeno', minX: 10, maxX: 14, minZ: -7, maxZ: -3 },
  { id: 'r_arm', room: 'armeria', minX: 15, maxX: 22, minZ: -13, maxZ: -7 },
  { id: 'r_com', room: 'comunicazioni', minX: 8, maxX: 14, minZ: 12, maxZ: 16 },
  { id: 'r_scu', room: 'scudi', minX: 15, maxX: 22, minZ: 7, maxZ: 13 },
  { id: 'r_ctl', room: 'controllo', minX: 22, maxX: 28, minZ: -4, maxZ: 4 },

  // Compact ribbed connecting corridors
  { id: 'c_w_spine', room: 'corridoi', minX: -20, maxX: -17, minZ: -7, maxZ: 7, isCorridor: true },
  { id: 'c_sic_door', room: 'corridoi', minX: -17, maxX: -15, minZ: -2, maxZ: 1, isCorridor: true },
  { id: 'c_nw', room: 'corridoi', minX: -14, maxX: -3, minZ: -12, maxZ: -9, isCorridor: true },
  { id: 'c_inf_door', room: 'corridoi', minX: -9, maxX: -6, minZ: -9, maxZ: -7, isCorridor: true },
  { id: 'c_sw', room: 'corridoi', minX: -14, maxX: -2, minZ: 10, maxZ: 13, isCorridor: true },
  { id: 'c_ele_door', room: 'corridoi', minX: -9, maxX: -6, minZ: 8, maxZ: 10, isCorridor: true },
  { id: 'c_cent_ns', room: 'corridoi', minX: 1, maxX: 4, minZ: -4, maxZ: 2, isCorridor: true },
  { id: 'c_adm_door', room: 'corridoi', minX: 4, maxX: 7, minZ: 0, maxZ: 3, isCorridor: true },
  { id: 'c_ne', room: 'corridoi', minX: 8, maxX: 15, minZ: -12, maxZ: -9, isCorridor: true },
  { id: 'c_e_spine', room: 'corridoi', minX: 16, maxX: 19, minZ: -7, maxZ: 7, isCorridor: true },
  { id: 'c_o2_door', room: 'corridoi', minX: 14, maxX: 16, minZ: -6, maxZ: -3, isCorridor: true },
  { id: 'c_se', room: 'corridoi', minX: 5, maxX: 15, minZ: 7, maxZ: 10, isCorridor: true },
  { id: 'c_com_door', room: 'corridoi', minX: 10, maxX: 13, minZ: 10, maxZ: 12, isCorridor: true },
  { id: 'c_nav_bridge', room: 'corridoi', minX: 19, maxX: 22, minZ: -2, maxZ: 2, isCorridor: true },
];

export const COMPLEX_CORRIDORS: ComplexCorridorRect[] = COMPLEX_WALKABLE_RECTS.filter((r) => r.isCorridor).map(
  (r) => ({
    id: r.id,
    minX: r.minX,
    maxX: r.maxX,
    minZ: r.minZ,
    maxZ: r.maxZ,
  }),
);

// 1m grid cells across [-29..+29] x [-18..+18] -> 58 cols x 36 rows for crisp Among Us walls
const CELL = 1;
const GRID_COLS = Math.round((COMPLEX_BOUNDS.maxX - COMPLEX_BOUNDS.minX) / CELL);
const GRID_ROWS = Math.round((COMPLEX_BOUNDS.maxZ - COMPLEX_BOUNDS.minZ) / CELL);

function isPointInsideWalkable(x: number, z: number): boolean {
  for (const r of COMPLEX_WALKABLE_RECTS) {
    if (x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ) {
      return true;
    }
  }
  return false;
}

function isInsideStationHull(x: number, z: number): boolean {
  const nx = x / 28.5;
  const nz = z / 17.5;
  if (nx * nx + nz * nz <= 1.03) return true;
  if (x >= -26.5 && x <= -14 && Math.abs(z) <= 13.8) return true;
  if (x >= 18 && x <= 28.2 && Math.abs(z) <= 5.5) return true;
  return false;
}

const WALK_GRID: boolean[][] = [];
for (let r = 0; r < GRID_ROWS; r++) {
  const row: boolean[] = [];
  const cz = COMPLEX_BOUNDS.minZ + (r + 0.5) * CELL;
  for (let c = 0; c < GRID_COLS; c++) {
    const cx = COMPLEX_BOUNDS.minX + (c + 0.5) * CELL;
    row.push(isPointInsideWalkable(cx, cz));
  }
  WALK_GRID.push(row);
}

function buildHullAndWallBlocks(): { walls: ComplexBlockDef[]; hullSlabs: ComplexBlockDef[] } {
  const wallMask: boolean[][] = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(false));
  const hullMask: boolean[][] = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(false));

  for (let r = 0; r < GRID_ROWS; r++) {
    const cz = COMPLEX_BOUNDS.minZ + (r + 0.5) * CELL;
    for (let c = 0; c < GRID_COLS; c++) {
      if (WALK_GRID[r][c]) continue;
      const cx = COMPLEX_BOUNDS.minX + (c + 0.5) * CELL;
      let touchesWalkable = false;
      for (let dr = -1; dr <= 1 && !touchesWalkable; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= 0 && rr < GRID_ROWS && cc >= 0 && cc < GRID_COLS && WALK_GRID[rr][cc]) {
            touchesWalkable = true;
            break;
          }
        }
      }
      if (touchesWalkable) {
        wallMask[r][c] = true;
      } else if (isInsideStationHull(cx, cz)) {
        hullMask[r][c] = true;
      }
    }
  }

  const mergeRects = (mask: boolean[][], prefix: string, kind: 'wall' | 'hull_void', height: number): ComplexBlockDef[] => {
    const visited: boolean[][] = Array.from({ length: GRID_ROWS }, () => new Array(GRID_COLS).fill(false));
    const out: ComplexBlockDef[] = [];
    let idx = 0;

    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        if (!mask[r][c] || visited[r][c]) continue;
        let w = 1;
        while (c + w < GRID_COLS && mask[r][c + w] && !visited[r][c + w]) w++;
        let h = 1;
        outer: while (r + h < GRID_ROWS) {
          for (let k = 0; k < w; k++) {
            if (!mask[r + h][c + k] || visited[r + h][c + k]) break outer;
          }
          h++;
        }
        for (let rr = r; rr < r + h; rr++) {
          for (let cc = c; cc < c + w; cc++) {
            visited[rr][cc] = true;
          }
        }
        const sx = w * CELL;
        const sz = h * CELL;
        const cx = COMPLEX_BOUNDS.minX + c * CELL + sx * 0.5;
        const cz = COMPLEX_BOUNDS.minZ + r * CELL + sz * 0.5;
        out.push({
          id: `${prefix}_${idx++}`,
          kind,
          pos: { x: cx, y: height * 0.5, z: cz },
          size: { x: sx, y: height, z: sz },
        });
      }
    }
    return out;
  };

  // Wall height = 2.65m (above PointLight height ~1.7m so walls strictly block light & cast real shadows)
  return {
    walls: mergeRects(wallMask, 'cw', 'wall', 2.65),
    hullSlabs: mergeRects(hullMask, 'ch', 'hull_void', 2.2),
  };
}

const GENERATED = buildHullAndWallBlocks();

// Furniture & solid interior objects matching the Skeld reference photo
export const COMPLEX_PROPS: ComplexBlockDef[] = [
  // Mensa Centrale: 4 blue round tables + center Seeker containment glass booth (door gap south)
  { id: 'men_tbl_nw', kind: 'round_table', pos: { x: -0.6, y: 0.55, z: -12.6 }, size: { x: 1.9, y: 1.1, z: 1.9 }, color: '#3B82F6' },
  { id: 'men_tbl_ne', kind: 'round_table', pos: { x: 5.6, y: 0.55, z: -12.6 }, size: { x: 1.9, y: 1.1, z: 1.9 }, color: '#3B82F6' },
  { id: 'men_tbl_sw', kind: 'round_table', pos: { x: -0.6, y: 0.55, z: -6.4 }, size: { x: 1.9, y: 1.1, z: 1.9 }, color: '#3B82F6' },
  { id: 'men_tbl_se', kind: 'round_table', pos: { x: 5.6, y: 0.55, z: -6.4 }, size: { x: 1.9, y: 1.1, z: 1.9 }, color: '#3B82F6' },

  // Seeker Initial Containment Chamber in Mensa Center (x: 1.0..4.0, z: -11.0..-8.0, south door gap at x: 1.8..3.2)
  { id: 'lock_w_n', kind: 'wall', pos: { x: 2.5, y: 1.32, z: -11.1 }, size: { x: 3.4, y: 2.65, z: 0.45 }, color: '#334155' },
  { id: 'lock_w_w', kind: 'wall', pos: { x: 0.9, y: 1.32, z: -9.5 }, size: { x: 0.45, y: 2.65, z: 3.4 }, color: '#334155' },
  { id: 'lock_w_e', kind: 'wall', pos: { x: 4.1, y: 1.32, z: -9.5 }, size: { x: 0.45, y: 2.65, z: 3.4 }, color: '#334155' },
  { id: 'lock_w_sl', kind: 'wall', pos: { x: 1.35, y: 1.32, z: -7.9 }, size: { x: 0.9, y: 2.65, z: 0.45 }, color: '#334155' },
  { id: 'lock_w_sr', kind: 'wall', pos: { x: 3.65, y: 1.32, z: -7.9 }, size: { x: 0.9, y: 2.65, z: 0.45 }, color: '#334155' },

  // Reattore: glowing vertical core pillar
  { id: 'rea_core', kind: 'reactor_core', pos: { x: -24.2, y: 1.3, z: 0 }, size: { x: 1.9, y: 2.6, z: 1.9 }, color: '#38BDF8' },

  // Motore Nord & Sud: orange-red turbine generators
  { id: 'mot_n_gen', kind: 'generator', pos: { x: -17.5, y: 1.15, z: -10.0 }, size: { x: 2.2, y: 2.3, z: 2.0 }, color: '#F97316' },
  { id: 'mot_s_gen', kind: 'generator', pos: { x: -17.5, y: 1.15, z: 10.0 }, size: { x: 2.2, y: 2.3, z: 2.0 }, color: '#F97316' },

  // Sicurezza: desk & monitor bank
  { id: 'sic_desk', kind: 'control_console', pos: { x: -13.5, y: 0.7, z: -2.8 }, size: { x: 2.0, y: 1.4, z: 1.2 }, color: '#34D399' },

  // Infermeria: 3 crisp blue medical beds + MedScan circular pad
  { id: 'inf_bed_1', kind: 'bed', pos: { x: -8.9, y: 0.5, z: -5.4 }, size: { x: 1.8, y: 1.0, z: 1.1 } },
  { id: 'inf_bed_2', kind: 'bed', pos: { x: -8.9, y: 0.5, z: -3.2 }, size: { x: 1.8, y: 1.0, z: 1.1 } },
  { id: 'inf_scan', kind: 'scanner', pos: { x: -6.3, y: 0.15, z: -1.1 }, size: { x: 1.6, y: 0.3, z: 1.6 }, color: '#2DD4BF' },

  // Elettricità: tall breaker wall divider (creates shadow play!) + console
  { id: 'ele_div', kind: 'shelf_decor', pos: { x: -7.5, y: 1.2, z: 5.0 }, size: { x: 2.2, y: 2.4, z: 0.9 } },
  { id: 'ele_ctrl', kind: 'control_console', pos: { x: -9.0, y: 0.75, z: 7.0 }, size: { x: 1.6, y: 1.5, z: 1.1 }, color: '#FACC15' },

  // Magazzino: central green cargo crates cluster (mixed with interactive hiding crates!)
  { id: 'mag_cr_c', kind: 'crate_decor', pos: { x: 1.6, y: 0.95, z: 8.2 }, size: { x: 2.3, y: 1.9, z: 2.3 }, color: '#3F8F6B' },
  { id: 'mag_cr_s', kind: 'crate_decor', pos: { x: 3.8, y: 0.75, z: 12.2 }, size: { x: 1.6, y: 1.5, z: 1.6 }, color: '#475569' },

  // Amministrazione: central green map table + consoles
  { id: 'adm_tbl', kind: 'lab_table', pos: { x: 10.0, y: 0.65, z: 2.2 }, size: { x: 2.4, y: 1.3, z: 1.5 }, color: '#22C55E' },

  // Filtro O2: canisters unit
  { id: 'o2_tank', kind: 'bio_tank', pos: { x: 11.4, y: 1.2, z: -5.2 }, size: { x: 1.5, y: 2.4, z: 1.5 }, color: '#2DD4BF' },

  // Armeria: targeting table
  { id: 'arm_desk', kind: 'control_console', pos: { x: 18.5, y: 0.75, z: -10.0 }, size: { x: 2.0, y: 1.5, z: 2.0 }, color: '#EF4444' },

  // Comunicazioni: radio desk
  { id: 'com_desk', kind: 'control_console', pos: { x: 12.6, y: 0.7, z: 14.5 }, size: { x: 1.8, y: 1.4, z: 1.4 }, color: '#38BDF8' },

  // Scudi: hexagonal emitter
  { id: 'scu_pad', kind: 'scanner', pos: { x: 18.5, y: 0.25, z: 10.0 }, size: { x: 2.0, y: 0.5, z: 2.0 }, color: '#FACC15' },

  // Ponte di Comando: cockpit forward consoles
  { id: 'ctl_nav', kind: 'control_console', pos: { x: 26.8, y: 0.85, z: 0 }, size: { x: 1.6, y: 1.7, z: 4.4 }, color: '#38BDF8' },
];

export const COMPLEX_HULL_SLABS: ComplexBlockDef[] = GENERATED.hullSlabs;
export const COMPLEX_BLOCKS: ComplexBlockDef[] = [...GENERATED.walls, ...COMPLEX_PROPS];

// 19 Compact Interactive Hiding Spots across all rooms
export const COMPLEX_HIDING_SPOTS: HidingSpotDef[] = [
  { id: 'hs_men_w', kind: 'wardrobe', label: 'Armadio Mensa', room: 'mensa', roomName: 'Mensa Centrale', pos: { x: -2.1, y: 0.95, z: -14.1 }, size: { x: 1.3, y: 1.9, z: 1.2 }, rotY: 0 },
  { id: 'hs_men_e', kind: 'closet', label: 'Dispensa Cucina', room: 'mensa', roomName: 'Mensa Centrale', pos: { x: 7.1, y: 0.95, z: -5.0 }, size: { x: 1.3, y: 1.9, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_rea_n', kind: 'container', label: 'Contenitore Criogenico', room: 'reattore', roomName: 'Reattore', pos: { x: -25.1, y: 0.9, z: -4.1 }, size: { x: 1.3, y: 1.8, z: 1.2 }, rotY: 0 },
  { id: 'hs_rea_s', kind: 'locker', label: 'Armadietto Reattore', room: 'reattore', roomName: 'Reattore', pos: { x: -25.1, y: 0.95, z: 4.1 }, size: { x: 1.3, y: 1.9, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_mot_n', kind: 'crate', label: 'Cassa Motore Nord', room: 'motori_n', roomName: 'Motore Nord', pos: { x: -19.1, y: 0.85, z: -12.1 }, size: { x: 1.3, y: 1.7, z: 1.2 }, rotY: 0 },
  { id: 'hs_mot_s', kind: 'chest', label: 'Baule Motore Sud', room: 'motori_s', roomName: 'Motore Sud', pos: { x: -19.1, y: 0.65, z: 12.1 }, size: { x: 1.3, y: 1.3, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_sic_c', kind: 'closet', label: 'Ripostiglio Sicurezza', room: 'sicurezza', roomName: 'Sicurezza', pos: { x: -14.1, y: 0.95, z: 2.1 }, size: { x: 1.2, y: 1.9, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_inf_l', kind: 'locker', label: 'Armadietto Medico', room: 'infermeria', roomName: 'Infermeria', pos: { x: -5.9, y: 0.95, z: -6.1 }, size: { x: 1.2, y: 1.9, z: 1.2 }, rotY: -Math.PI / 2 },
  { id: 'hs_inf_w', kind: 'wardrobe', label: 'Armadio Camici', room: 'infermeria', roomName: 'Infermeria', pos: { x: -9.1, y: 0.95, z: -0.9 }, size: { x: 1.3, y: 1.9, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_ele_c', kind: 'container', label: 'Contenitore Cavi', room: 'elettricita', roomName: 'Elettricità', pos: { x: -9.1, y: 0.9, z: 2.9 }, size: { x: 1.3, y: 1.8, z: 1.2 }, rotY: 0 },
  { id: 'hs_ele_l', kind: 'locker', label: 'Armadietto Quadri', room: 'elettricita', roomName: 'Elettricità', pos: { x: -5.9, y: 0.95, z: 6.9 }, size: { x: 1.2, y: 1.9, z: 1.2 }, rotY: -Math.PI / 2 },
  { id: 'hs_mag_cr', kind: 'crate', label: 'Cassa Cargo', room: 'magazzino', roomName: 'Magazzino', pos: { x: -1.1, y: 0.85, z: 13.1 }, size: { x: 1.4, y: 1.7, z: 1.3 }, rotY: Math.PI },
  { id: 'hs_mag_ct', kind: 'container', label: 'Contenitore Sigillato', room: 'magazzino', roomName: 'Magazzino', pos: { x: 4.1, y: 0.9, z: 2.9 }, size: { x: 1.3, y: 1.8, z: 1.2 }, rotY: 0 },
  { id: 'hs_adm_w', kind: 'wardrobe', label: 'Armadio Archivi', room: 'amministrazione', roomName: 'Amministrazione', pos: { x: 12.1, y: 0.95, z: 4.1 }, size: { x: 1.3, y: 1.9, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_o2_a', kind: 'alcove', label: 'Nicchia Ossigeno', room: 'ossigeno', roomName: 'Filtro O2', pos: { x: 13.1, y: 0.95, z: -6.1 }, size: { x: 1.2, y: 1.9, z: 1.2 }, rotY: 0 },
  { id: 'hs_arm_cr', kind: 'crate', label: 'Cassa Munizioni', room: 'armeria', roomName: 'Armeria', pos: { x: 21.1, y: 0.85, z: -12.1 }, size: { x: 1.3, y: 1.7, z: 1.2 }, rotY: 0 },
  { id: 'hs_com_ch', kind: 'chest', label: 'Baule Radio', room: 'comunicazioni', roomName: 'Comunicazioni', pos: { x: 8.9, y: 0.65, z: 15.1 }, size: { x: 1.3, y: 1.3, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_scu_l', kind: 'locker', label: 'Armadietto Scudi', room: 'scudi', roomName: 'Scudi', pos: { x: 21.1, y: 0.95, z: 12.1 }, size: { x: 1.2, y: 1.9, z: 1.2 }, rotY: Math.PI },
  { id: 'hs_ctl_w', kind: 'wardrobe', label: 'Armadio Piloti', room: 'controllo', roomName: 'Ponte di Comando', pos: { x: 22.9, y: 0.95, z: -3.1 }, size: { x: 1.3, y: 1.9, z: 1.2 }, rotY: 0 },
];

export const COMPLEX_DOORS: ComplexDoorDef[] = [
  // Seeker Containment Gate inside Mensa Centrale (opens permanently after countdown!)
  { id: 'door_seeker_lockdown', kind: 'lockdown', pos: { x: 2.5, y: 1.32, z: -7.9 }, size: { x: 1.5, y: 2.65, z: 0.45 }, axis: 'x' },

  // Compact sliding doorway panels between major corridors & rooms
  { id: 'cd_men_w', kind: 'auto', pos: { x: -3.0, y: 1.35, z: -10.5 }, size: { x: 0.5, y: 2.7, z: 3.0 }, axis: 'z' },
  { id: 'cd_men_e', kind: 'auto', pos: { x: 8.0, y: 1.35, z: -10.5 }, size: { x: 0.5, y: 2.7, z: 3.0 }, axis: 'z' },
  { id: 'cd_men_s', kind: 'auto', pos: { x: 2.5, y: 1.35, z: -4.0 }, size: { x: 3.0, y: 2.7, z: 0.5 }, axis: 'x' },
  { id: 'cd_mag_n', kind: 'auto', pos: { x: 2.5, y: 1.35, z: 2.0 }, size: { x: 3.0, y: 2.7, z: 0.5 }, axis: 'x' },
  { id: 'cd_inf_n', kind: 'auto', pos: { x: -7.5, y: 1.35, z: -7.0 }, size: { x: 3.0, y: 2.7, z: 0.5 }, axis: 'x' },
  { id: 'cd_ele_s', kind: 'auto', pos: { x: -7.5, y: 1.35, z: 8.0 }, size: { x: 3.0, y: 2.7, z: 0.5 }, axis: 'x' },
  { id: 'cd_sic_w', kind: 'auto', pos: { x: -15.0, y: 1.35, z: -0.5 }, size: { x: 0.5, y: 2.7, z: 3.0 }, axis: 'z' },
  { id: 'cd_adm_w', kind: 'auto', pos: { x: 7.0, y: 1.35, z: 1.5 }, size: { x: 0.5, y: 2.7, z: 3.0 }, axis: 'z' },
  { id: 'cd_ctl_w', kind: 'auto', pos: { x: 22.0, y: 1.35, z: 0.0 }, size: { x: 0.5, y: 2.7, z: 4.0 }, axis: 'z' },
];

export const COMPLEX_SEEKER_SPAWNS: Vec3[] = [
  { x: 2.1, y: 0, z: -9.5 },
  { x: 2.9, y: 0, z: -9.5 },
];

export const COMPLEX_HIDER_SPAWNS: Vec3[] = [
  { x: -1.8, y: 0, z: -10.5 },
  { x: 6.5, y: 0, z: -10.5 },
  { x: -7.5, y: 0, z: -3.0 },
  { x: -7.5, y: 0, z: 4.5 },
  { x: 1.5, y: 0, z: 5.0 },
  { x: 10.0, y: 0, z: 0.5 },
  { x: 18.5, y: 0, z: -8.0 },
  { x: 18.5, y: 0, z: 8.5 },
];

export const COMPLEX_BOT_WAYPOINTS: Vec3[] = [
  { x: 2.5, y: 0, z: -5.5 },
  { x: -6.5, y: 0, z: -10.5 },
  { x: -7.5, y: 0, z: -3.5 },
  { x: -17.0, y: 0, z: -10.0 },
  { x: -18.5, y: 0, z: 0.0 },
  { x: -13.5, y: 0, z: -0.5 },
  { x: -17.0, y: 0, z: 10.0 },
  { x: -7.5, y: 0, z: 11.2 },
  { x: -7.5, y: 0, z: 4.5 },
  { x: 1.5, y: 0, z: 5.0 },
  { x: 10.0, y: 0, z: 1.5 },
  { x: 11.5, y: 0, z: -5.0 },
  { x: 17.5, y: 0, z: -10.0 },
  { x: 17.5, y: 0, z: 0.0 },
  { x: 24.5, y: 0, z: 0.0 },
  { x: 17.5, y: 0, z: 10.0 },
  { x: 11.0, y: 0, z: 13.5 },
];

export function getComplexRoomAt(x: number, z: number): ComplexRoomDef {
  for (const rect of COMPLEX_WALKABLE_RECTS) {
    if (x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ) {
      const found = COMPLEX_ROOMS.find((rm) => rm.id === rect.room);
      if (found) return found;
      if (rect.room === 'corridoi') {
        return {
          id: 'corridoi',
          name: 'Corridoi',
          shortLabel: 'CORR.',
          minX: rect.minX,
          maxX: rect.maxX,
          minZ: rect.minZ,
          maxZ: rect.maxZ,
          floorColor: '#6B7F93',
          accentColor: '#38BDF8',
        };
      }
    }
  }
  return COMPLEX_ROOMS[0];
}

export function createInitialComplexDoors(): HideSeekDoorState[] {
  return COMPLEX_DOORS.map((d) => ({
    id: d.id,
    kind: d.kind,
    pos: { ...d.pos },
    size: { ...d.size },
    open: false,
  }));
}

export function createInitialHidingSpots(): HidingSpotState[] {
  return COMPLEX_HIDING_SPOTS.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    roomName: s.roomName,
    pos: { ...s.pos },
    occupied: false,
    animTimer: 0,
    cooldownTimer: 0,
  }));
}

function segmentIntersectsAABB2D(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  cx: number,
  cz: number,
  sx: number,
  sz: number,
): boolean {
  const minX = cx - sx * 0.5;
  const maxX = cx + sx * 0.5;
  const minZ = cz - sz * 0.5;
  const maxZ = cz + sz * 0.5;

  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dz = z2 - z1;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-6) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, x1 - minX) &&
    clip(dx, maxX - x1) &&
    clip(-dz, z1 - minZ) &&
    clip(dz, maxZ - z1)
  ) {
    return t0 <= t1;
  }
  return false;
}

export function hasComplexLineOfSight(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  doors?: HideSeekDoorState[],
): boolean {
  for (const b of COMPLEX_BLOCKS) {
    if (b.size.y < 1.65) continue;
    if (segmentIntersectsAABB2D(x1, z1, x2, z2, b.pos.x, b.pos.z, b.size.x, b.size.z)) {
      return false;
    }
  }
  if (doors) {
    for (const d of doors) {
      if (!d.open && segmentIntersectsAABB2D(x1, z1, x2, z2, d.pos.x, d.pos.z, d.size.x, d.size.z)) {
        return false;
      }
    }
  }
  return true;
}
