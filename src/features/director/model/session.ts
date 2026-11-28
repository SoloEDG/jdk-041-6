import sessionData from '../data/session.json';
import type { Session } from './types';
import { cameraFromKey, cameraKey } from '../lib/coverage';

export const session = sessionData as unknown as Session;

/** Default programme requested by the brief: six cuts, eight seconds minimum per shot. */
export const DEFAULT_MAX_CUTS = 5;
export const DEFAULT_MIN_DWELL = 6;

const STORAGE_PREFIX = 'gravel-director:rundown:1:';

export interface StoredRundown {
  shots: { start: number; end: number; camera: string; locked: boolean; note?: string }[];
  maxCuts: number;
  minDwell: number;
  required?: string[];
}

export function loadRundown(id: string): StoredRundown | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + id);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRundown;
    if (!parsed || !Array.isArray(parsed.shots) || parsed.shots.length < 1 || parsed.shots.length > 64) return null;
    if (!Number.isFinite(parsed.maxCuts) || !Number.isFinite(parsed.minDwell)) return null;
    const shots = [];
    let previous = -1;
    for (const shot of parsed.shots) {
      if (!shot || !Number.isFinite(shot.start) || !Number.isFinite(shot.end)) return null;
      if (shot.start < 0 || shot.end > session.duration || shot.end <= shot.start) return null;
      if (shot.start < previous - 1e-6) return null;
      const camera = cameraFromKey(String(shot.camera));
      if (!camera.length) return null;
      shots.push({ start: shot.start, end: shot.end, camera: cameraKey(camera), locked: !!shot.locked, note: String(shot.note ?? '') });
      previous = shot.end;
    }
    const known = new Set(session.events.map(e => e.id));
    const required = Array.isArray(parsed.required) ? parsed.required.filter(id => typeof id === 'string' && known.has(id)) : undefined;
    return { shots, maxCuts: Math.max(0, Math.min(10, Math.round(parsed.maxCuts))), minDwell: Math.max(1, Math.min(20, parsed.minDwell)), required };
  } catch {
    return null;
  }
}

export function saveRundown(id: string, rundown: StoredRundown) {
  try {
    localStorage.setItem(STORAGE_PREFIX + id, JSON.stringify(rundown));
    return true;
  } catch {
    return false;
  }
}

export function clearRundown(id: string) {
  try {
    localStorage.removeItem(STORAGE_PREFIX + id);
  } catch {
    /* storage is optional */
  }
}
