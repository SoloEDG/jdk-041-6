import type { Session, Car, Sample, Point, TrackMark, Occlusion } from './types';

export function carOf(session: Session, id: string): Car {
  const car = session.cars.find(c => c.id === id);
  if (!car) throw new Error('unknown car ' + id);
  return car;
}

function sampleAt(car: Car, time: number): { x: number; y: number; d: number } {
  const samples = car.samples;
  if (time <= samples[0][0]) return { x: samples[0][1], y: samples[0][2], d: samples[0][3] };
  const last = samples[samples.length - 1];
  if (time >= last[0]) return { x: last[1], y: last[2], d: last[3] };
  let lo = 0, hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] < time) lo = mid + 1; else hi = mid;
  }
  const b = samples[lo], a = samples[lo - 1];
  const k = (time - a[0]) / Math.max(1e-9, b[0] - a[0]);
  return { x: a[1] + (b[1] - a[1]) * k, y: a[2] + (b[2] - a[2]) * k, d: a[3] + (b[3] - a[3]) * k };
}

export function carPosition(session: Session, car: string, time: number): Point {
  const p = sampleAt(carOf(session, car), time);
  return { x: p.x, y: p.y };
}

export function carDistance(session: Session, car: string, time: number): number {
  return sampleAt(carOf(session, car), time).d;
}

export function positionOfSample(session: Session, sample: Sample): Point {
  return { x: sample[1], y: sample[2] };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function gateMark(session: Session, gate: number): TrackMark {
  const mark = session.track.marks[gate];
  if (!mark) throw new Error('unknown gate ' + gate);
  return mark;
}

export function occlusionAt(session: Session, gate: number, time: number): Occlusion | null {
  return session.occlusions.find(o => o.gate === gate && time >= o.start && time <= o.end) ?? null;
}

export function totalRaceDistance(session: Session): number {
  return session.length * 2;
}

export function recordsFor(session: Session, car: string) {
  return session.records.filter(r => r.car === car);
}

export function recordById(session: Session, id: string) {
  return session.records.find(r => r.id === id) ?? null;
}

export function resultsInOrder(session: Session) {
  return [...session.results].sort((a, b) => {
    if (a.position === null && b.position === null) return 0;
    if (a.position === null) return 1;
    if (b.position === null) return -1;
    return a.position - b.position;
  });
}
