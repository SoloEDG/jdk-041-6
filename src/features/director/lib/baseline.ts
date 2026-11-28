import type { Camera, Session, Shot } from '../model/types';
import { cameraCovers, cameraKey, eventCoverage } from './coverage';
import { shotAt } from './rundown';
import { carPosition, distance } from '../model/race';

/**
 * The "always cut to whoever is nearest" baseline the brief warns about.
 * Every `dwell` seconds it switches to the car closest to the current subject.
 * Used only for comparison — it never touches the recorded results.
 */
export function naiveShots(session: Session, dwell: number): Shot[] {
  const shots: Shot[] = [];
  let subject = session.cars[0].id;
  for (let t = 0; t < session.duration - 1e-6; t += dwell) {
    const end = Math.min(session.duration, Math.round((t + dwell) * 100) / 100);
    const camera: Camera = [{ id: 'follow:' + subject, kind: 'follow', car: subject }];
    shots.push({ id: 'naive-' + shots.length, start: Math.round(t * 100) / 100, end, camera, locked: false });
    const here = carPosition(session, subject, end);
    let nearest = subject;
    let best = Infinity;
    for (const car of session.cars) {
      if (car.id === subject) continue;
      const d = distance(here, carPosition(session, car.id, end));
      if (d < best) {
        best = d;
        nearest = car.id;
      }
    }
    subject = nearest;
  }
  return shots;
}

export interface BaselineReport {
  shots: Shot[];
  missed: { eventId: string; label: string; coverage: number }[];
  coveredCount: number;
  total: number;
}

export function baselineReport(session: Session, dwell: number, required?: string[]): BaselineReport {
  const shots = naiveShots(session, dwell);
  const missed: BaselineReport['missed'] = [];
  let covered = 0;
  for (const event of session.events.filter(e => !required || required.includes(e.id))) {
    const shot = shotAt(shots, event.time);
    const ok = shot ? cameraCovers(session, shot.camera, event) : false;
    if (ok) covered++;
    else missed.push({ eventId: event.id, label: event.label, coverage: shot ? eventCoverage(session, shot.camera, event) : 0 });
  }
  const total = required ? required.length : session.events.length;
  return { shots, missed, coveredCount: covered, total };
}

export function planMisses(session: Session, shots: Shot[]) {
  return session.events.filter(event => {
    const shot = shotAt(shots, event.time);
    return !shot || !cameraCovers(session, shot.camera, event);
  });
}

/** Split-screen seconds in a programme. */
export function splitSeconds(shots: Shot[]): number {
  return Math.round(shots.reduce((sum, s) => sum + (s.camera.length > 1 ? s.end - s.start : 0), 0) * 100) / 100;
}

export function cameraKeys(shots: Shot[]): string[] {
  return shots.map(s => cameraKey(s.camera));
}
