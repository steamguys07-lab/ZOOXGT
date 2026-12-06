import type { LabDoorState, LabObjectiveState, Vec3 } from './types.ts';

export type LabRoomId =
  | 'ingresso'
  | 'esperimenti'
  | 'uscita'
  | 'laboratorio'
  | 'magazzino'
  | 'infermeria'
  | 'generatori'
  | 'sicurezza'
  | 'corridoi';

export interface LabRoomDef {
  id: LabRoomId;
  name: string;
  shortLabel: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorColor: string;
  accentColor: string;
  isDarkZone?: boolean;
}

export type LabPropKind =
  | 'wall'
  | 'crate'
  | 'shelf'
  | 'bio_tank'
  | 'lab_table'
  | 'generator'
  | 'bed'
  | 'locker'
  | 'security_desk'
  | 'pillar';

export interface LabBlockDef {
  id: string;
  kind: LabPropKind;
  room: LabRoomId;
  pos: Vec3;
  size: Vec3;
  color?: string;
}

export interface LabDoorDef {
  id: string;
  kind: 'auto' | 'lockable' | 'exit';
  pos: Vec3;
  size: Vec3;
  axis: 'x' | 'z';
}

export interface LabDeviceDef {
  id: string;
  kind: 'objective' | 'generator' | 'radar' | 'door_lock' | 'exit';
  label: string;
  room: LabRoomId;
  roomName: string;
  pos: Vec3;
  color: string;
}

export const LAB_BOUNDS = {
  minX: -42,
  maxX: 42,
  minZ: -42,
  maxZ: 42,
};

export const LAB_ROOMS: LabRoomDef[] = [
  {
    id: 'ingresso',
    name: 'Ingresso Centrale',
    shortLabel: 'INGRESSO',
    minX: -14,
    maxX: 14,
    minZ: -14,
    maxZ: 14,
    floorColor: '#334155',
    accentColor: '#F59E0B',
  },
  {
    id: 'esperimenti',
    name: 'Reparto Esperimenti',
    shortLabel: 'ESPERIM.',
    minX: -42,
    maxX: -14,
    minZ: -42,
    maxZ: -14,
    floorColor: '#1E293B',
    accentColor: '#22C55E',
    isDarkZone: true,
  },
  {
    id: 'uscita',
    name: 'Uscita di Emergenza',
    shortLabel: 'USCITA',
    minX: -14,
    maxX: 14,
    minZ: -42,
    maxZ: -14,
    floorColor: '#1F2937',
    accentColor: '#10B981',
  },
  {
    id: 'laboratorio',
    name: 'Laboratorio',
    shortLabel: 'LAB',
    minX: 14,
    maxX: 42,
    minZ: -42,
    maxZ: -14,
    floorColor: '#1E3A5F',
    accentColor: '#38BDF8',
  },
  {
    id: 'magazzino',
    name: 'Magazzino',
    shortLabel: 'MAGAZ.',
    minX: -42,
    maxX: -14,
    minZ: -14,
    maxZ: 14,
    floorColor: '#3F2E21',
    accentColor: '#F97316',
    isDarkZone: true,
  },
  {
    id: 'infermeria',
    name: 'Infermeria',
    shortLabel: 'INFERM.',
    minX: 14,
    maxX: 42,
    minZ: -14,
    maxZ: 14,
    floorColor: '#244A4D',
    accentColor: '#2DD4BF',
  },
  {
    id: 'generatori',
    name: 'Sala Generatori',
    shortLabel: 'GENER.',
    minX: -42,
    maxX: -14,
    minZ: 14,
    maxZ: 42,
    floorColor: '#27272A',
    accentColor: '#EAB308',
    isDarkZone: true,
  },
  {
    id: 'sicurezza',
    name: 'Sala di Sicurezza',
    shortLabel: 'SICUREZ.',
    minX: -14,
    maxX: 14,
    minZ: 14,
    maxZ: 42,
    floorColor: '#1E293B',
    accentColor: '#6366F1',
  },
  {
    id: 'corridoi',
    name: 'Corridoi Secondari',
    shortLabel: 'CORRID.',
    minX: 14,
    maxX: 42,
    minZ: 14,
    maxZ: 42,
    floorColor: '#292524',
    accentColor: '#FB7185',
    isDarkZone: true,
  },
];

export const LAB_BLOCKS: LabBlockDef[] = [
  // Outer Perimeter Walls
  { id: 'w_north', kind: 'wall', room: 'uscita', pos: { x: 0, y: 2.2, z: -42.8 }, size: { x: 87.2, y: 4.4, z: 1.6 } },
  { id: 'w_south', kind: 'wall', room: 'sicurezza', pos: { x: 0, y: 2.2, z: 42.8 }, size: { x: 87.2, y: 4.4, z: 1.6 } },
  { id: 'w_west', kind: 'wall', room: 'magazzino', pos: { x: -42.8, y: 2.2, z: 0 }, size: { x: 1.6, y: 4.4, z: 87.2 } },
  { id: 'w_east', kind: 'wall', room: 'infermeria', pos: { x: 42.8, y: 2.2, z: 0 }, size: { x: 1.6, y: 4.4, z: 87.2 } },

  // Vertical Divider West (x = -14) with 4 strategic passages
  { id: 'vw_1', kind: 'wall', room: 'esperimenti', pos: { x: -14, y: 2.1, z: -33 }, size: { x: 1.4, y: 4.2, z: 18 } },
  { id: 'vw_2', kind: 'wall', room: 'ingresso', pos: { x: -14, y: 2.1, z: -10.5 }, size: { x: 1.4, y: 4.2, z: 15 } },
  { id: 'vw_3', kind: 'wall', room: 'ingresso', pos: { x: -14, y: 2.1, z: 10.5 }, size: { x: 1.4, y: 4.2, z: 15 } },
  { id: 'vw_4', kind: 'wall', room: 'generatori', pos: { x: -14, y: 2.1, z: 27 }, size: { x: 1.4, y: 4.2, z: 6 } },
  { id: 'vw_5', kind: 'wall', room: 'sicurezza', pos: { x: -14, y: 2.1, z: 39 }, size: { x: 1.4, y: 4.2, z: 6 } },

  // Vertical Divider East (x = +14) with 4 strategic passages
  { id: 've_1', kind: 'wall', room: 'laboratorio', pos: { x: 14, y: 2.1, z: -33 }, size: { x: 1.4, y: 4.2, z: 18 } },
  { id: 've_2', kind: 'wall', room: 'ingresso', pos: { x: 14, y: 2.1, z: -10.5 }, size: { x: 1.4, y: 4.2, z: 15 } },
  { id: 've_3', kind: 'wall', room: 'ingresso', pos: { x: 14, y: 2.1, z: 10.5 }, size: { x: 1.4, y: 4.2, z: 15 } },
  { id: 've_4', kind: 'wall', room: 'corridoi', pos: { x: 14, y: 2.1, z: 27 }, size: { x: 1.4, y: 4.2, z: 6 } },
  { id: 've_5', kind: 'wall', room: 'sicurezza', pos: { x: 14, y: 2.1, z: 39 }, size: { x: 1.4, y: 4.2, z: 6 } },

  // Horizontal Divider North (z = -14)
  { id: 'hn_1', kind: 'wall', room: 'esperimenti', pos: { x: -36.5, y: 2.1, z: -14 }, size: { x: 11, y: 4.2, z: 1.4 } },
  { id: 'hn_2', kind: 'wall', room: 'ingresso', pos: { x: -14, y: 2.1, z: -14 }, size: { x: 22, y: 4.2, z: 1.4 } },
  { id: 'hn_3', kind: 'wall', room: 'ingresso', pos: { x: 14, y: 2.1, z: -14 }, size: { x: 22, y: 4.2, z: 1.4 } },
  { id: 'hn_4', kind: 'wall', room: 'laboratorio', pos: { x: 36.5, y: 2.1, z: -14 }, size: { x: 11, y: 4.2, z: 1.4 } },

  // Emergency Exit Airlock Divider (z = -28, x = -14..+14, door gap -3..+3)
  { id: 'exit_w_l', kind: 'wall', room: 'uscita', pos: { x: -8.5, y: 2.2, z: -28 }, size: { x: 11, y: 4.4, z: 1.6 } },
  { id: 'exit_w_r', kind: 'wall', room: 'uscita', pos: { x: 8.5, y: 2.2, z: -28 }, size: { x: 11, y: 4.4, z: 1.6 } },

  // Horizontal Divider South (z = +14)
  { id: 'hs_1', kind: 'wall', room: 'magazzino', pos: { x: -36.5, y: 2.1, z: 14 }, size: { x: 11, y: 4.2, z: 1.4 } },
  { id: 'hs_2', kind: 'wall', room: 'ingresso', pos: { x: -14, y: 2.1, z: 14 }, size: { x: 22, y: 4.2, z: 1.4 } },
  { id: 'hs_3', kind: 'wall', room: 'ingresso', pos: { x: 14, y: 2.1, z: 14 }, size: { x: 22, y: 4.2, z: 1.4 } },
  { id: 'hs_4', kind: 'wall', room: 'infermeria', pos: { x: 36.5, y: 2.1, z: 14 }, size: { x: 11, y: 4.2, z: 1.4 } },

  // INGRESSO CENTRALE props (center table / emblem hub)
  { id: 'ing_desk', kind: 'security_desk', room: 'ingresso', pos: { x: 0, y: 0.75, z: 0 }, size: { x: 3.4, y: 1.5, z: 3.4 }, color: '#F59E0B' },

  // REPARTO ESPERIMENTI (NW: x -42..-14, z -42..-14)
  { id: 'exp_tank_1', kind: 'bio_tank', room: 'esperimenti', pos: { x: -24, y: 1.8, z: -26 }, size: { x: 3.2, y: 3.6, z: 3.2 }, color: '#22C55E' },
  { id: 'exp_tank_2', kind: 'bio_tank', room: 'esperimenti', pos: { x: -33, y: 1.8, z: -33 }, size: { x: 3.2, y: 3.6, z: 3.2 }, color: '#06B6D4' },
  { id: 'exp_part_1', kind: 'wall', room: 'esperimenti', pos: { x: -29, y: 1.8, z: -22 }, size: { x: 1.2, y: 3.6, z: 8.5 } },
  { id: 'exp_crate_1', kind: 'crate', room: 'esperimenti', pos: { x: -38.5, y: 1.0, z: -38.5 }, size: { x: 3.0, y: 2.0, z: 3.0 } },

  // LABORATORIO (NE: x 14..42, z -42..-14)
  { id: 'lab_tbl_1', kind: 'lab_table', room: 'laboratorio', pos: { x: 24, y: 0.75, z: -24 }, size: { x: 6.2, y: 1.5, z: 2.4 }, color: '#38BDF8' },
  { id: 'lab_tbl_2', kind: 'lab_table', room: 'laboratorio', pos: { x: 33, y: 0.75, z: -33 }, size: { x: 2.4, y: 1.5, z: 6.8 }, color: '#38BDF8' },
  { id: 'lab_part_1', kind: 'wall', room: 'laboratorio', pos: { x: 24, y: 1.8, z: -34 }, size: { x: 7.5, y: 3.6, z: 1.2 } },
  { id: 'lab_rack', kind: 'locker', room: 'laboratorio', pos: { x: 39.2, y: 1.4, z: -22 }, size: { x: 2.0, y: 2.8, z: 4.8 } },

  // MAGAZZINO (W: x -42..-14, z -14..14) - Scaffali, casse e nascondigli
  { id: 'mag_sh_1', kind: 'shelf', room: 'magazzino', pos: { x: -24, y: 1.5, z: -5.5 }, size: { x: 6.8, y: 3.0, z: 1.8 } },
  { id: 'mag_sh_2', kind: 'shelf', room: 'magazzino', pos: { x: -24, y: 1.5, z: 5.5 }, size: { x: 6.8, y: 3.0, z: 1.8 } },
  { id: 'mag_sh_3', kind: 'shelf', room: 'magazzino', pos: { x: -35.5, y: 1.5, z: 0 }, size: { x: 1.8, y: 3.0, z: 8.5 } },
  { id: 'mag_cr_1', kind: 'crate', room: 'magazzino', pos: { x: -39, y: 1.0, z: -10.5 }, size: { x: 2.6, y: 2.0, z: 2.6 } },
  { id: 'mag_cr_2', kind: 'crate', room: 'magazzino', pos: { x: -39, y: 1.0, z: 10.5 }, size: { x: 2.6, y: 2.0, z: 2.6 } },

  // INFERMERIA (E: x 14..42, z -14..14) - Letti, armadietti e corridoi stretti
  { id: 'inf_bed_1', kind: 'bed', room: 'infermeria', pos: { x: 23, y: 0.65, z: -7.5 }, size: { x: 3.4, y: 1.3, z: 2.0 } },
  { id: 'inf_bed_2', kind: 'bed', room: 'infermeria', pos: { x: 23, y: 0.65, z: 7.5 }, size: { x: 3.4, y: 1.3, z: 2.0 } },
  { id: 'inf_part', kind: 'wall', room: 'infermeria', pos: { x: 32.5, y: 1.8, z: 0 }, size: { x: 1.2, y: 3.6, z: 12.0 } },
  { id: 'inf_lock', kind: 'locker', room: 'infermeria', pos: { x: 39.5, y: 1.4, z: -6.5 }, size: { x: 1.8, y: 2.8, z: 5.0 } },

  // SALA GENERATORI (SW: x -42..-14, z 14..42)
  { id: 'gen_t1', kind: 'generator', room: 'generatori', pos: { x: -24, y: 1.6, z: 24 }, size: { x: 4.2, y: 3.2, z: 4.2 }, color: '#EAB308' },
  { id: 'gen_t2', kind: 'generator', room: 'generatori', pos: { x: -34, y: 1.6, z: 33 }, size: { x: 4.2, y: 3.2, z: 4.2 }, color: '#EAB308' },
  { id: 'gen_pil', kind: 'pillar', room: 'generatori', pos: { x: -33, y: 2.1, z: 21 }, size: { x: 2.4, y: 4.2, z: 2.4 } },

  // SALA DI SICUREZZA (S: x -14..14, z 14..42)
  { id: 'sec_desk', kind: 'security_desk', room: 'sicurezza', pos: { x: 0, y: 0.85, z: 34.5 }, size: { x: 7.0, y: 1.7, z: 2.4 }, color: '#6366F1' },
  { id: 'sec_pil_l', kind: 'pillar', room: 'sicurezza', pos: { x: -7, y: 2.1, z: 22 }, size: { x: 2.0, y: 4.2, z: 2.0 } },
  { id: 'sec_pil_r', kind: 'pillar', room: 'sicurezza', pos: { x: 7, y: 2.1, z: 22 }, size: { x: 2.0, y: 4.2, z: 2.0 } },

  // CORRIDOI SECONDARI (SE: x 14..42, z 14..42) - Passaggi stretti & aggiramento
  { id: 'cor_w1', kind: 'wall', room: 'corridoi', pos: { x: 23, y: 1.9, z: 23 }, size: { x: 1.2, y: 3.8, z: 10 } },
  { id: 'cor_w2', kind: 'wall', room: 'corridoi', pos: { x: 32, y: 1.9, z: 33 }, size: { x: 10, y: 3.8, z: 1.2 } },
  { id: 'cor_cr1', kind: 'crate', room: 'corridoi', pos: { x: 37.5, y: 1.0, z: 21.5 }, size: { x: 3.0, y: 2.0, z: 3.0 } },
  { id: 'cor_lk1', kind: 'locker', room: 'corridoi', pos: { x: 18, y: 1.4, z: 38.5 }, size: { x: 4.5, y: 2.8, z: 1.8 } },
];

export const LAB_DOORS: LabDoorDef[] = [
  // Automatic doors around Ingresso Centrale
  { id: 'door_w_center', kind: 'auto', pos: { x: -14, y: 1.9, z: 0 }, size: { x: 1.0, y: 3.8, z: 6.0 }, axis: 'z' },
  { id: 'door_e_center', kind: 'auto', pos: { x: 14, y: 1.9, z: 0 }, size: { x: 1.0, y: 3.8, z: 6.0 }, axis: 'z' },
  { id: 'door_n_center', kind: 'auto', pos: { x: 0, y: 1.9, z: -14 }, size: { x: 6.0, y: 3.8, z: 1.0 }, axis: 'x' },
  { id: 'door_s_center', kind: 'auto', pos: { x: 0, y: 1.9, z: 14 }, size: { x: 6.0, y: 3.8, z: 1.0 }, axis: 'x' },

  // Lockable security doors between wing rooms
  { id: 'door_nw_lock', kind: 'lockable', pos: { x: -28, y: 1.9, z: -14 }, size: { x: 6.0, y: 3.8, z: 1.0 }, axis: 'x' },
  { id: 'door_ne_lock', kind: 'lockable', pos: { x: 28, y: 1.9, z: -14 }, size: { x: 6.0, y: 3.8, z: 1.0 }, axis: 'x' },
  { id: 'door_sw_lock', kind: 'lockable', pos: { x: -28, y: 1.9, z: 14 }, size: { x: 6.0, y: 3.8, z: 1.0 }, axis: 'x' },
  { id: 'door_se_lock', kind: 'lockable', pos: { x: 28, y: 1.9, z: 14 }, size: { x: 6.0, y: 3.8, z: 1.0 }, axis: 'x' },

  // Emergency Exit blast door
  { id: 'door_exit', kind: 'exit', pos: { x: 0, y: 2.1, z: -28 }, size: { x: 6.0, y: 4.2, z: 1.3 }, axis: 'x' },
];

export const LAB_DEVICES: LabDeviceDef[] = [
  // 6 Mission Objectives across distinct rooms
  {
    id: 'obj_lab',
    kind: 'objective',
    label: 'Ripara Analizzatore',
    room: 'laboratorio',
    roomName: 'Laboratorio',
    pos: { x: 35, y: 0.9, z: -24 },
    color: '#38BDF8',
  },
  {
    id: 'obj_exp',
    kind: 'objective',
    label: 'Stabilizza Vasca Bio',
    room: 'esperimenti',
    roomName: 'Reparto Esperimenti',
    pos: { x: -35, y: 0.9, z: -26 },
    color: '#22C55E',
  },
  {
    id: 'obj_mag',
    kind: 'objective',
    label: 'Recupera Codice',
    room: 'magazzino',
    roomName: 'Magazzino',
    pos: { x: -30, y: 0.9, z: 9 },
    color: '#F97316',
  },
  {
    id: 'obj_inf',
    kind: 'objective',
    label: 'Sintetizza Antidoto',
    room: 'infermeria',
    roomName: 'Infermeria',
    pos: { x: 36, y: 0.9, z: 6 },
    color: '#2DD4BF',
  },
  {
    id: 'obj_gen',
    kind: 'objective',
    label: 'Calibra Turbina',
    room: 'generatori',
    roomName: 'Sala Generatori',
    pos: { x: -25, y: 0.9, z: 36 },
    color: '#EAB308',
  },
  {
    id: 'obj_cor',
    kind: 'objective',
    label: 'Reset Ventilazione',
    room: 'corridoi',
    roomName: 'Corridoi Secondari',
    pos: { x: 34, y: 0.9, z: 27 },
    color: '#FB7185',
  },

  // Utility Interactive Devices
  {
    id: 'dev_power',
    kind: 'generator',
    label: 'Quadro Elettrico',
    room: 'generatori',
    roomName: 'Sala Generatori',
    pos: { x: -18, y: 0.9, z: 34 },
    color: '#FACC15',
  },
  {
    id: 'dev_radar',
    kind: 'radar',
    label: 'Sistema Radar',
    room: 'sicurezza',
    roomName: 'Sala di Sicurezza',
    pos: { x: 0, y: 0.9, z: 31 },
    color: '#6366F1',
  },
  {
    id: 'dev_door_lock',
    kind: 'door_lock',
    label: 'Blocco Porte',
    room: 'sicurezza',
    roomName: 'Sala di Sicurezza',
    pos: { x: -6, y: 0.9, z: 34 },
    color: '#EF4444',
  },
  {
    id: 'dev_exit',
    kind: 'exit',
    label: 'Uscita di Emergenza',
    room: 'uscita',
    roomName: 'Uscita di Emergenza',
    pos: { x: 0, y: 0.9, z: -36 },
    color: '#10B981',
  },
];

export const LAB_BOT_WAYPOINTS: Vec3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 0, y: 0, z: -21 },
  { x: -21, y: 0, z: -21 },
  { x: -35, y: 0, z: -26 },
  { x: 21, y: 0, z: -21 },
  { x: 35, y: 0, z: -24 },
  { x: -28, y: 0, z: 0 },
  { x: -30, y: 0, z: 9 },
  { x: 28, y: 0, z: 0 },
  { x: 36, y: 0, z: 6 },
  { x: -28, y: 0, z: 21 },
  { x: -25, y: 0, z: 36 },
  { x: 0, y: 0, z: 27 },
  { x: 28, y: 0, z: 21 },
  { x: 34, y: 0, z: 27 },
];

export function getLabRoomAt(x: number, z: number): LabRoomDef {
  for (const r of LAB_ROOMS) {
    if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
      return r;
    }
  }
  return LAB_ROOMS[0];
}

export function createInitialLabDoors(): LabDoorState[] {
  return LAB_DOORS.map((d) => ({
    id: d.id,
    kind: d.kind,
    pos: { ...d.pos },
    size: { ...d.size },
    open: false,
    lockedTimer: 0,
    cooldownTimer: 0,
  }));
}

export function createInitialLabObjectives(count: number): LabObjectiveState[] {
  const objDefs = LAB_DEVICES.filter((d) => d.kind === 'objective');
  const clampedCount = Math.max(3, Math.min(objDefs.length, count));
  return objDefs.map((d, idx) => ({
    id: d.id,
    label: d.label,
    roomName: d.roomName,
    pos: { ...d.pos },
    completed: false,
    active: idx < clampedCount,
  }));
}
