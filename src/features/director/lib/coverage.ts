import type { Camera, DirectorEvent, Feed, Session } from '../model/types';
import { carPosition, distance, gateMark, occlusionAt } from '../model/race';

export const FOLLOW_RADIUS = 62;
export const GATE_RADIUS = 140;
export const SAMPLE_STEP = 0.1;

export const FOLLOW = (car: string): Feed => ({ id: 'follow:' + car, kind: 'follow', car });
export const GATE = (gate: number): Feed => ({ id: 'gate:' + gate, kind: 'gate', gate });

export function parseFeed(id: string): Feed {
  const split = id.indexOf(':');
  const kind = id.slice(0, split);
  const key = id.slice(split + 1);
  return kind === 'gate' ? GATE(Number(key)) : FOLLOW(key);
}

export function feedName(session: Session, feed: Feed): string {
  if (feed.kind === 'gate') return '固定 ' + session.track.gateNames[feed.gate ?? 0];
  return '跟拍 ' + (session.cars.find(c => c.id === feed.car)?.name ?? feed.car);
}

export function cameraName(session: Session, camera: Camera): string {
  return camera.map(f => feedName(session, f)).join(' + ');
}

export function cameraKey(camera: Camera): string {
  return camera.map(f => f.id).join('+');
}

export function cameraFromKey(key: string): Camera {
  return key.split('+').filter(Boolean).map(parseFeed);
}

export function isSplit(camera: Camera): boolean {
  return camera.length > 1;
}

export function feedSees(session: Session, feed: Feed, car: string, time: number): boolean {
  if (feed.kind === 'follow') {
    return distance(carPosition(session, feed.car!, time), carPosition(session, car, time)) <= FOLLOW_RADIUS;
  }
  if (occlusionAt(session, feed.gate!, time)) return false;
  return distance(carPosition(session, car, time), gateMark(session, feed.gate!)) <= GATE_RADIUS;
}

export function cameraSees(session: Session, camera: Camera, cars: string[], time: number): boolean {
  return cars.every(car => camera.some(feed => feedSees(session, feed, car, time)));
}

/** Sees every subject car, using only feeds editorially allowed for this event. */
export function cameraSeesEvent(session: Session, camera: Camera, event: DirectorEvent, time: number): boolean {
  return event.cars.every(car =>
    camera.some(feed => feedEligible(event, feed) && feedSees(session, feed, car, time))
  );
}

export function feedEligible(event: DirectorEvent, feed: Feed): boolean {
  if (event.kind === 'gate') {
    if (feed.kind === 'follow') return event.cars.includes(feed.car!);
    return feed.gate === event.gate;
  }
  return feed.kind === 'follow' && event.cars.includes(feed.car!);
}

export function mustWindow(event: DirectorEvent): [number, number] {
  const done = event.phases.find(p => p.id === 'done' || p.id === 'cross');
  return [event.entry, done ? done.end : event.time];
}

export function coverageWindow(event: DirectorEvent): [number, number] {
  return [event.entry, event.exit];
}

export function range(step: number, start: number, end: number): number[] {
  const out: number[] = [];
  for (let t = start; t <= end + 1e-9; t += step) out.push(Math.round(t * 100) / 100);
  return out;
}

export function cameraCovers(
  session: Session,
  camera: Camera,
  event: DirectorEvent,
  window: [number, number] = mustWindow(event)
): boolean {
  return range(SAMPLE_STEP, window[0], window[1]).every(t => cameraSeesEvent(session, camera, event, t));
}

export function windowCoverage(
  session: Session,
  camera: Camera,
  event: DirectorEvent,
  window: [number, number]
): number {
  const times = range(SAMPLE_STEP, window[0], window[1]);
  if (!times.length) return 1;
  return times.filter(t => cameraSeesEvent(session, camera, event, t)).length / times.length;
}

export function eventCoverage(session: Session, camera: Camera, event: DirectorEvent): number {
  return windowCoverage(session, camera, event, coverageWindow(event));
}

export function phaseCoverage(
  session: Session,
  camera: Camera,
  event: DirectorEvent,
  phase: { start: number; end: number }
): number {
  return windowCoverage(session, camera, event, [phase.start, phase.end]);
}

export function allFeeds(session: Session): Feed[] {
  const feeds: Feed[] = session.cars.map(c => FOLLOW(c.id));
  session.track.marks.forEach((_, gate) => feeds.push(GATE(gate)));
  return feeds;
}

export function allCameras(session: Session): Camera[] {
  const feeds = allFeeds(session);
  const cams: Camera[] = feeds.map(f => [f]);
  for (let i = 0; i < feeds.length; i++) {
    for (let j = i + 1; j < feeds.length; j++) cams.push([feeds[i], feeds[j]]);
  }
  return cams;
}

export function editorialRank(event: DirectorEvent, camera: Camera): number {
  if (camera.length === 1) {
    const feed = camera[0];
    if (feed.kind === 'follow' && event.cars.includes(feed.car!)) return 0;
    if (feed.kind === 'gate' && feed.gate === event.gate) return 1;
    return 2;
  }
  return 10 + camera.filter(f => f.kind === 'gate' || !event.cars.includes(f.car!)).length * 2;
}

/** Single feeds that can carry this event's mandatory window. */
export function singleFeedsFor(session: Session, event: DirectorEvent): Feed[] {
  return allFeeds(session)
    .filter(feed => feedEligible(event, feed) && cameraCovers(session, [feed], event))
    .sort((a, b) => editorialRank(event, [a]) - editorialRank(event, [b]));
}

/** Split cameras that can carry this event. Each feed must serve at least one subject car. */
export function splitsFor(session: Session, event: DirectorEvent): Camera[] {
  const out: Camera[] = [];
  for (const cam of allCameras(session)) {
    if (cam.length !== 2) continue;
    if (!cam.some(f => feedEligible(event, f))) continue;
    if (cameraCovers(session, cam, event)) out.push(cam);
  }
  return out.sort((a, b) => editorialRank(event, a) - editorialRank(event, b));
}

/** Best cameras that can carry an event: singles first, splits only as fallback. */
export function camerasForEvent(session: Session, event: DirectorEvent): Camera[] {
  const singles = singleFeedsFor(session, event);
  if (singles.length) return singles.map(f => [f]);
  return splitsFor(session, event);
}

export function eventNeedsSplit(session: Session, event: DirectorEvent): boolean {
  return singleFeedsFor(session, event).length === 0;
}

/** True when this event and another key action overlap but cannot share one single feed. */
export function eventNeedsSplitTogether(session: Session, event: DirectorEvent): DirectorEvent | null {
  for (const other of session.events) {
    if (other.id === event.id) continue;
    const [as, ae] = mustWindow(event);
    const [bs, be] = mustWindow(other);
    if (!(as < be - 1e-6 && bs < ae - 1e-6)) continue;
    if (sharedSingleFeed(session, event, other)) continue;
    if (sharedSplitCamera(session, event, other)) return other;
  }
  return null;
}

/** Can one single feed cover both events including their evidence tails? */
export function sharedSingleFeed(session: Session, a: DirectorEvent, b: DirectorEvent): Feed | null {
  for (const feed of allFeeds(session)) {
    if (!feedEligible(a, feed) || !feedEligible(b, feed)) continue;
    if (cameraCovers(session, [feed], a, coverageWindow(a)) && cameraCovers(session, [feed], b, coverageWindow(b))) {
      return feed;
    }
  }
  return null;
}

export function sharedSplitCamera(session: Session, a: DirectorEvent, b: DirectorEvent): Camera | null {
  for (const cam of allCameras(session)) {
    if (cam.length !== 2) continue;
    if (!cam.some(f => feedEligible(a, f) || feedEligible(b, f))) continue;
    if (cameraCovers(session, cam, a, coverageWindow(a)) && cameraCovers(session, cam, b, coverageWindow(b))) {
      return cam;
    }
  }
  return null;
}

export interface SplitNeed {
  eventId: string;
  reason: 'coverage' | 'simultaneous';
  partner?: string;
}

/**
 * Events a single camera cannot carry on its own, or cannot carry at the same time as
 * another key action happening elsewhere on the track.
 */
export function splitNeeds(session: Session, required?: string[]): SplitNeed[] {
  const needs: SplitNeed[] = [];
  const simultaneous = new Set<string>();
  const pool = required ? session.events.filter(e => required.includes(e.id)) : session.events;
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const a = pool[i], b = pool[j];
      const [as, ae] = mustWindow(a);
      const [bs, be] = mustWindow(b);
      if (!(as < be - 1e-6 && bs < ae - 1e-6)) continue;
      if (sharedSingleFeed(session, a, b)) continue;
      if (!sharedSplitCamera(session, a, b)) continue;
      simultaneous.add(a.id);
      simultaneous.add(b.id);
      needs.push({ eventId: a.id, reason: 'simultaneous', partner: b.id });
      needs.push({ eventId: b.id, reason: 'simultaneous', partner: a.id });
    }
  }
  for (const event of pool) {
    if (simultaneous.has(event.id)) continue;
    if (eventNeedsSplit(session, event)) needs.push({ eventId: event.id, reason: 'coverage' });
  }
  return needs;
}
