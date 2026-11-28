import type { DirectorEvent, Session, Shot, Signal } from '../model/types';
import {
  cameraCovers,
  cameraKey,
  cameraName,
  cameraSeesEvent,
  eventCoverage,
  eventNeedsSplit,
  eventNeedsSplitTogether,
  mustWindow,
  phaseCoverage,
  isSplit,
} from './coverage';

export interface ShotDraft {
  start: number;
  end: number;
  cameraKey: string;
  locked?: boolean;
  note?: string;
}

export function draftFromShots(shots: Shot[]): ShotDraft[] {
  return shots.map(s => ({ start: s.start, end: s.end, cameraKey: cameraKey(s.camera), locked: s.locked, note: s.note }));
}

export function shotAt(shots: Shot[], time: number): Shot | null {
  return shots.find(s => time >= s.start - 1e-9 && time < s.end - 1e-9) ?? shots[shots.length - 1] ?? null;
}

export function shotIndexAt(shots: Shot[], time: number): number {
  const index = shots.findIndex(s => time >= s.start - 1e-9 && time < s.end - 1e-9);
  return index >= 0 ? index : Math.max(0, shots.length - 1);
}

export function upcoming(shots: Shot[], time: number): Shot | null {
  return shots.find(s => s.start > time + 1e-9) ?? null;
}

export interface EventReport {
  event: DirectorEvent;
  full: boolean;
  coverage: number;
  mustFull: boolean;
  mustCoverage: number;
  shotId: string | null;
  phases: { id: string; label: string; start: number; end: number; coverage: number; done: boolean }[];
  needsSplit: boolean;
}

export function reportFor(session: Session, shots: Shot[], event: DirectorEvent, time?: number): EventReport {
  const [a, b] = mustWindow(event);
  // Report at the current playhead if it is inside the event, otherwise at the pass itself.
  const at = time !== undefined && time >= event.entry - 0.001 && time <= event.exit + 0.001 ? time : event.time;
  const shot = shotAt(shots, at);
  const camera = shot?.camera ?? [];
  return {
    event,
    full: camera.length ? cameraCovers(session, camera, event) : false,
    coverage: camera.length ? eventCoverage(session, camera, event) : 0,
    mustFull: camera.length ? cameraSeesEvent(session, camera, event, event.time) && windowFull(session, camera, event, [a, b]) : false,
    mustCoverage: camera.length ? windowFullRatio(session, camera, event, [a, b]) : 0,
    shotId: shot?.id ?? null,
    phases: event.phases.map(p => ({
      id: p.id,
      label: p.label,
      start: p.start,
      end: p.end,
      coverage: camera.length ? phaseCoverage(session, camera, event, p) : 0,
      done: camera.length > 0 && phaseCoverage(session, camera, event, p) > 0.999,
    })),
    needsSplit: eventNeedsSplit(session, event) || eventNeedsSplitTogether(session, event) !== null,
  };
}

function windowFull(session: Session, camera: Shot['camera'], event: DirectorEvent, window: [number, number]): boolean {
  for (let t = window[0]; t <= window[1] + 1e-9; t += 0.1) {
    if (!cameraSeesEvent(session, camera, event, Math.round(t * 100) / 100)) return false;
  }
  return true;
}

function windowFullRatio(session: Session, camera: Shot['camera'], event: DirectorEvent, window: [number, number]): number {
  let total = 0, hit = 0;
  for (let t = window[0]; t <= window[1] + 1e-9; t += 0.1) {
    total++;
    if (cameraSeesEvent(session, camera, event, Math.round(t * 100) / 100)) hit++;
  }
  return total ? hit / total : 1;
}

export function reportsFor(session: Session, shots: Shot[], time?: number): EventReport[] {
  return session.events.map(e => reportFor(session, shots, e, time));
}

/** Events that no single feed covers, plus events that overlap such an event and can't be split. */
export function splitOnlyEvents(session: Session, shots: Shot[]): DirectorEvent[] {
  return session.events.filter(e => eventNeedsSplit(session, e));
}

export function shotSignals(session: Session, shots: Shot[], time: number): Signal[] {
  const shot = shotAt(shots, time);
  const out: Signal[] = [];
  if (!shot) return out;
  for (const event of session.events) {
    if (time >= event.entry - 0.3 && time <= event.exit + 0.3 && !cameraCovers(session, shot.camera, event)) {
      out.push({
        id: 'miss:' + event.id,
        kind: 'miss',
        eventId: event.id,
        time: event.time,
        text: '镜头漏拍：' + event.label,
      });
    } else if (time >= event.entry && time <= event.exit) {
      out.push({ id: 'ev:' + event.id, kind: 'event', eventId: event.id, time: event.time, text: event.label });
    }
  }
  if (isSplit(shot.camera)) {
    out.push({ id: 'split', kind: 'medium', time, text: '分屏：' + cameraName(session, shot.camera) });
  }
  return out;
}

export function manualIssues(session: Session, shots: Shot[], minDwell: number, required?: string[]): string[] {
  const issues: string[] = [];
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    if (shot.end - shot.start < minDwell - 1e-6) {
      issues.push(shotLabel(shots, i) + ' 停留 ' + (shot.end - shot.start).toFixed(1) + 's，短于最短停留 ' + minDwell + 's');
    }
    if (i > 0 && Math.abs(shot.start - shots[i - 1].end) > 1e-6) issues.push('第 ' + (i + 1) + ' 镜与前一镜之间有缺口或重叠');
  }
  for (const event of session.events.filter(e => !required || required.includes(e.id))) {
    const [a, b] = mustWindow(event);
    const shot = shots.find(s => a >= s.start - 1e-6 && b <= s.end + 1e-6);
    if (!shot) {
      issues.push(event.label + ' 被切镜切开或被排除在节目单之外');
    } else if (!cameraCovers(session, shot.camera, event)) {
      issues.push(event.label + '：当前镜头无法全程看见关键动作');
    }
  }
  return issues;
}

export function shotsCoverage(session: Session, shots: Shot[], required?: string[]): { covered: number; total: number; missing: DirectorEvent[] } {
  const missing: DirectorEvent[] = [];
  const pool = session.events.filter(e => !required || required.includes(e.id));
  for (const event of pool) {
    const [a, b] = mustWindow(event);
    const shot = shots.find(s => a >= s.start - 1e-6 && b <= s.end + 1e-6);
    if (!shot || !cameraCovers(session, shot.camera, event)) missing.push(event);
  }
  return { covered: pool.length - missing.length, total: pool.length, missing };
}

export function shotLabel(shots: Shot[], index: number): string {
  const shot = shots[index];
  return '第 ' + (index + 1) + ' 镜 ' + shot.start.toFixed(1) + '–' + shot.end.toFixed(1) + 's';
}
