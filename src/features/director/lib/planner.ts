import type { Camera, DirectorEvent, Session, Shot } from '../model/types';
import {
  allCameras,
  cameraFromKey,
  cameraKey,
  cameraSeesEvent,
  feedEligible,
  mustWindow,
  splitNeeds,
} from './coverage';

export interface PlanSettings {
  maxCuts: number;
  minDwell: number;
}

export interface PlanResult {
  shots: Shot[];
  cuts: number;
  splitSeconds: number;
  covered: string[];
  uncovered: string[];
  infeasible: boolean;
  reason: string;
  splitOnly: string[];
  simultaneousNeedsSplit: [string, string][];
}

const EPS = 1e-6;
const SPLIT_WEIGHT = 120;
const TAIL_WEIGHT = 30;
const SHOT_WEIGHT = 4;
const LOCK_PENALTY = 100000;

const round = (v: number) => Math.round(v * 100) / 100;

/** The programme runs the whole recording; pre/post-roll is filled by the same shot where possible. */
export function mustBounds(session: Session): [number, number] {
  return [0, round(session.duration)];
}

interface CoverTable {
  cams: Camera[];
  sets: Map<string, number[]>;
  tailMiss: Map<string, number>;
}

function buildCoverTable(session: Session): CoverTable {
  const cams = allCameras(session);
  const sets = new Map<string, number[]>();
  const tailMiss = new Map<string, number>();
  for (const event of session.events) {
    const [a, b] = mustWindow(event);
    const ok: number[] = [];
    for (let ci = 0; ci < cams.length; ci++) {
      const cam = cams[ci];
      if (!cam.some(feed => feedEligible(event, feed))) continue;
      let good = true;
      for (let t = a; t <= b + 1e-9; t += 0.1) {
        if (!cameraSeesEvent(session, cam, event, round(t))) {
          good = false;
          break;
        }
      }
      if (!good) continue;
      ok.push(ci);
      let misses = 0;
      for (let t = b; t <= event.exit; t += 0.1) {
        if (!cameraSeesEvent(session, cam, event, round(t))) misses++;
      }
      tailMiss.set(event.id + '|' + ci, misses);
    }
    sets.set(event.id, ok);
  }
  return { cams, sets, tailMiss };
}

export function planRundown(session: Session, settings: PlanSettings, lockedShots: Shot[] = [], required?: string[]): PlanResult {
  const events = required ? session.events.filter(e => required.includes(e.id)) : session.events;
  const table = buildCoverTable(session);
  const cams = table.cams;
  const [start, end] = mustBounds(session);
  const splitOnly = splitNeeds(session, required).map(n => n.eventId);

  const insideEvents = (a: number, b: number) =>
    events.filter(e => {
      const [s, t] = mustWindow(e);
      return s >= a - EPS && t <= b + EPS && t > a + EPS && s < b - EPS;
    });

  const straddles = (a: number, b: number) =>
    events.some(e => {
      const [s, t] = mustWindow(e);
      return (s < a - EPS && t > a + EPS) || (s < b - EPS && t > b + EPS);
    });

  const boundaries = buildBoundaries(session, start, end, lockedShots);
  const n = boundaries.length;
  const index = new Map<number, number>();
  boundaries.forEach((b, i) => index.set(b, i));

  const forced = new Map<string, { camera: Camera; key: string }>();
  const lockIntervals: { i: number; j: number; key: string }[] = [];
  const activeLocked = lockedShots.filter(s => s.locked);
  for (const shot of activeLocked) {
    const i = index.get(round(shot.start));
    const j = index.get(round(shot.end));
    if (i === undefined || j === undefined || j <= i) continue;
    forced.set(i + ':' + j, { camera: shot.camera, key: cameraKey(shot.camera) });
    lockIntervals.push({ i, j, key: i + ':' + j });
  }

  function intersectsLocked(a: number, b: number): boolean {
    return activeLocked.some(shot => {
      if (!(a < shot.end - EPS && b > shot.start + EPS)) return false;
      return !(Math.abs(a - shot.start) < EPS && Math.abs(b - shot.end) < EPS);
    });
  }

  interface EdgeInfo {
    camera: Camera;
    key: string;
    events: string[];
    split: boolean;
    score: number;
  }

  const edgeCache = new Map<string, EdgeInfo | null>();
  function edge(i: number, j: number): EdgeInfo | null {
    const key = i + ':' + j;
    if (edgeCache.has(key)) return edgeCache.get(key)!;
    const a = boundaries[i], b = boundaries[j];
    let result: EdgeInfo | null = null;
    const forcedShot = forced.get(key);
    if (straddles(a, b) || intersectsLocked(a, b)) {
      result = null;
    } else if (forcedShot) {
      const evs = insideEvents(a, b);
      const bad = evs.filter(e => !cameraSeesEvent(session, forcedShot.camera, e, e.time)).length;
      if (bad === 0) {
        result = { camera: forcedShot.camera, key: forcedShot.key, events: evs.map(e => e.id), split: forcedShot.camera.length > 1, score: 0 };
      } else {
        // The locked timing wins, but the camera must still be able to carry the key action.
        let candidates: number[] | null = null;
        for (const e of evs) {
          const set = table.sets.get(e.id) ?? [];
          candidates = candidates === null ? [...set] : candidates.filter(ci => set.includes(ci));
        }
        const ci = candidates && candidates.length ? candidates[0] : -1;
        const camera = ci >= 0 ? cams[ci] : forcedShot.camera;
        result = { camera, key: cameraKey(camera), events: evs.map(e => e.id), split: camera.length > 1, score: ci >= 0 ? 0 : LOCK_PENALTY };
      }
    } else {
      const evs = insideEvents(a, b);
      if (!evs.length) {
        const filler = fillerCamera(session, a, b);
        result = { camera: filler, key: cameraKey(filler), events: [], split: false, score: 0 };
      } else {
        let candidates: number[] | null = null;
        for (const e of evs) {
          const set = table.sets.get(e.id) ?? [];
          candidates = candidates === null ? [...set] : candidates.filter(ci => set.includes(ci));
          if (!candidates.length) break;
        }
        if (candidates && candidates.length) {
          let best: EdgeInfo | null = null;
          for (const ci of candidates) {
            const cam = cams[ci];
            let tail = 0;
            for (const e of evs) tail += table.tailMiss.get(e.id + '|' + ci) ?? 0;
            const isSplit = cam.length > 1;
            const duration = b - a;
            const subject = cam.length === 1 ? cam[0].kind === 'follow' && evs.some(e => e.cars.includes(cam[0].car!)) : cam.some(f => f.kind === 'follow' && evs.some(e => e.cars.includes(f.car!)));
            const score = (isSplit ? SPLIT_WEIGHT * duration : 0) + tail * TAIL_WEIGHT + (subject ? 0 : 8);
            if (!best || score < best.score) best = { camera: cam, key: cameraKey(cam), events: evs.map(e => e.id), split: isSplit, score };
          }
          result = best;
        }
      }
    }
    edgeCache.set(key, result);
    return result;
  }

  const maxCuts = Math.max(0, Math.min(settings.maxCuts, 10));
  const dp: { cost: number; prev: number }[][] = Array.from({ length: n }, () =>
    Array.from({ length: maxCuts + 1 }, () => ({ cost: Infinity, prev: -1 }))
  );
  dp[0][0] = { cost: 0, prev: -1 };

  for (let j = 1; j < n; j++) {
    for (let i = 0; i < j; i++) {
      const duration = boundaries[j] - boundaries[i];
      if (duration + EPS < settings.minDwell) continue;
      // A locked shot must be taken whole: never cut inside one, never merge one into a bigger shot.
      const blocked = lockIntervals.some(l => i < l.j && j > l.i && !(i === l.i && j === l.j));
      if (blocked) continue;
      const info = edge(i, j);
      if (!info) continue;
      for (let k = 0; k <= maxCuts; k++) {
        const prev = dp[i][k];
        if (prev.cost === Infinity) continue;
        const cuts = k + (i === 0 ? 0 : 1);
        if (cuts > maxCuts) continue;
        const cost = prev.cost + SHOT_WEIGHT + info.score;
        if (cost < dp[j][cuts].cost - 1e-9) dp[j][cuts] = { cost, prev: i };
      }
    }
  }

  let bestK = -1;
  for (let k = 0; k <= maxCuts; k++) {
    if (dp[n - 1][k].cost === Infinity) continue;
    if (bestK < 0 || dp[n - 1][k].cost < dp[n - 1][bestK].cost - 1e-9) bestK = k;
  }

  if (bestK < 0) return fallbackPlan(session, splitOnly, settings, required);

  const raw: { i: number; j: number; info: EdgeInfo }[] = [];
  let j = n - 1;
  let k = bestK;
  while (j > 0) {
    const prev = dp[j][k].prev;
    if (prev < 0) break;
    raw.push({ i: prev, j, info: edge(prev, j)! });
    k -= prev === 0 ? 0 : 1;
    j = prev;
  }
  raw.reverse();

  const merged: { start: number; end: number; camera: Camera; key: string; events: string[] }[] = [];
  for (const piece of raw) {
    const last = merged[merged.length - 1];
    if (last && last.key === piece.info.key) {
      last.end = boundaries[piece.j];
      last.events = [...new Set([...last.events, ...piece.info.events])];
    } else {
      merged.push({ start: boundaries[piece.i], end: boundaries[piece.j], camera: piece.info.camera, key: piece.info.key, events: [...piece.info.events] });
    }
  }

  const lockedKeys = new Set(lockedShots.filter(s => s.locked).map(s => round(s.start) + '|' + round(s.end) + '|' + cameraKey(s.camera)));
  const shots: Shot[] = merged.map((piece, i) => ({
    id: 'shot-' + (i + 1),
    start: round(piece.start),
    end: round(piece.end),
    camera: piece.camera,
    locked: lockedKeys.has(round(piece.start) + '|' + round(piece.end) + '|' + piece.key),
    note: i === 0 ? '开场' : '',
  }));

  return finalize(session, shots, splitOnly, false, '', required);
}

function buildBoundaries(session: Session, start: number, end: number, locked: Shot[]): number[] {
  const set = new Set<number>([round(start), round(end)]);
  for (const event of session.events) {
    const [a, b] = mustWindow(event);
    set.add(round(a));
    set.add(round(b));
    for (const base of [a, b, event.time, event.exit]) {
      for (const step of [1, 2, 3, 4, 5, 6, 8, 10, 12]) {
        for (const v of [base - step, base + step]) {
          const t = round(v);
          if (t > start + EPS && t < end - EPS) set.add(t);
        }
      }
    }
  }
  for (const shot of locked.filter(s => s.locked)) {
    if (shot.start > start + EPS && shot.start < end - EPS) set.add(round(shot.start));
    if (shot.end > start + EPS && shot.end < end - EPS) set.add(round(shot.end));
  }
  return [...set].sort((a, b) => a - b);
}

function sampleDistance(session: Session, car: string, time: number): number {
  const samples = session.cars.find(c => c.id === car)!.samples;
  if (time <= samples[0][0]) return samples[0][3];
  const last = samples[samples.length - 1];
  if (time >= last[0]) return last[3];
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] < time) lo = mid + 1; else hi = mid;
  }
  const b = samples[lo], a = samples[lo - 1];
  const k = (time - a[0]) / Math.max(1e-9, b[0] - a[0]);
  return a[3] + (b[3] - a[3]) * k;
}

function fillerCamera(session: Session, a: number, b: number): Camera {
  const mid = (a + b) / 2;
  let leader = session.cars[0].id;
  let best = -1;
  for (const car of session.cars) {
    const d = sampleDistance(session, car.id, mid);
    if (d > best) {
      best = d;
      leader = car.id;
    }
  }
  return [{ id: 'follow:' + leader, kind: 'follow', car: leader }];
}

function finalize(session: Session, shots: Shot[], splitOnly: string[], infeasible: boolean, reason: string, required?: string[]): PlanResult {
  const covered: string[] = [];
  const uncovered: string[] = [];
  for (const event of session.events.filter(e => !required || required.includes(e.id))) {
    const [a, b] = mustWindow(event);
    const shot = shots.find(s => a >= s.start - EPS && b <= s.end + EPS);
    let ok = false;
    if (shot) {
      ok = true;
      for (let t = a; t <= b + 1e-9; t += 0.1) {
        if (!cameraSeesEvent(session, shot.camera, event, round(t))) {
          ok = false;
          break;
        }
      }
    }
    (ok ? covered : uncovered).push(event.id);
  }
  return {
    shots,
    cuts: Math.max(0, shots.length - 1),
    splitSeconds: round(shots.reduce((s, shot) => s + (shot.camera.length > 1 ? shot.end - shot.start : 0), 0)),
    covered,
    uncovered,
    infeasible,
    reason,
    splitOnly,
    simultaneousNeedsSplit: simultaneousPairs(session),
  };
}

export function simultaneousPairs(session: Session): [string, string][] {
  const pairs: [string, string][] = [];
  for (let i = 0; i < session.events.length; i++) {
    for (let j = i + 1; j < session.events.length; j++) {
      const a = session.events[i], b = session.events[j];
      const [as, ae] = mustWindow(a);
      const [bs, be] = mustWindow(b);
      if (as < be - EPS && bs < ae - EPS) pairs.push([a.id, b.id]);
    }
  }
  return pairs;
}

export function bestCameraForEvent(session: Session, event: DirectorEvent): Camera {
  const [a, b] = mustWindow(event);
  let best: { cam: Camera; split: boolean; rank: number } | null = null;
  for (const cam of allCameras(session)) {
    if (!cam.some(feed => feedEligible(event, feed))) continue;
    let ok = true;
    for (let t = a; t <= b + 1e-9; t += 0.1) {
      if (!cameraSeesEvent(session, cam, event, round(t))) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const isSplit = cam.length > 1;
    const rank = cam.length === 1 && cam[0].kind === 'follow' && event.cars.includes(cam[0].car!) ? 0 : cam.length === 1 ? 1 : 5;
    const better = !best || (isSplit ? 1 : 0) < (best.split ? 1 : 0) || ((isSplit ? 1 : 0) === (best.split ? 1 : 0) && rank < best.rank);
    if (better) best = { cam, split: isSplit, rank };
  }
  return best?.cam ?? cameraFromKey('follow:' + event.cars[0]);
}

function fallbackPlan(session: Session, splitOnly: string[], _settings: PlanSettings, required?: string[]): PlanResult {
  const shots: Shot[] = [];
  let t = 0;
  const events = session.events.filter(e => !required || required.includes(e.id));
  for (const event of [...events].sort((a, b) => a.entry - b.entry)) {
    const cam = bestCameraForEvent(session, event);
    if (event.entry > t + 0.01) {
      shots.push({ id: 'gap-' + shots.length, start: round(t), end: round(event.entry), camera: fillerCamera(session, t, event.entry), locked: false, note: '补位' });
    }
    shots.push({ id: 'shot-' + shots.length, start: round(event.entry), end: round(event.exit), camera: cam, locked: false, note: '' });
    t = event.exit;
  }
  if (t < session.duration) shots.push({ id: 'tail', start: round(t), end: session.duration, camera: fillerCamera(session, t, session.duration), locked: false, note: '收尾' });
  return finalize(session, shots, splitOnly, true, '在给定的切镜次数与最短停留时长内没有完整方案，已退回逐事件保底排法（会违反部分限制）。', required);
}
