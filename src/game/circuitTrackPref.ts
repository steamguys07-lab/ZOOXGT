import type { CircuitTrackId } from '../shared/types.ts';

const KEY = 'veltrix_circuit_track';
const LEGACY_KEY = 'zoox_circuit_track';

export function getPreferredCircuitTrack(): CircuitTrackId {
  try {
    const val = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (val === 'ring') return 'ring';
    if (val === 'candy') return 'candy';
    if (val === 'rally') return 'rally';
    return 'classic';
  } catch {
    return 'classic';
  }
}

export function setPreferredCircuitTrack(id: CircuitTrackId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* storage non disponibile */
  }
}
