import type { CircuitTrackId } from '../shared/types.ts';

const KEY = 'zoox_circuit_track';

export function getPreferredCircuitTrack(): CircuitTrackId {
  try {
    return localStorage.getItem(KEY) === 'ring' ? 'ring' : 'classic';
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
