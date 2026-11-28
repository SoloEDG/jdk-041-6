export type Sample = [time: number, x: number, y: number, distance: number, offset: number];

export interface TrackMark { x: number; y: number }

export interface Point { x: number; y: number }

export interface Car {
  id: string;
  name: string;
  no: number;
  color: string;
  startGrid: number;
  finish: number;
  samples: Sample[];
}

export type RecordState = 'start' | 'counted' | 'wide' | 'broken' | 'lap' | 'finish';

export interface GateRecord {
  id: string;
  car: string;
  name: string;
  gate: number;
  lap: number;
  kind: 'start' | 'gate';
  time: number;
  x: number;
  y: number;
  offset: number;
  valid: boolean;
  counted: boolean;
  state: RecordState;
  note: string;
}

export type PhaseId = 'approach' | 'cross' | 'exit' | 'side' | 'done' | 'hold';

export interface Phase {
  id: PhaseId;
  label: string;
  start: number;
  end: number;
}

export interface EventPhase extends Phase {}

export interface Overtake {
  id: string;
  passer: string;
  passed: string;
  time: number;
  sideStart: number;
  sideEnd: number;
  entry: number;
  done: number;
  exit: number;
}

export interface DirectorEvent {
  id: string;
  source: 'record' | 'overtake';
  sourceId?: string;
  kind: 'gate' | 'overtake';
  label: string;
  cars: string[];
  time: number;
  entry: number;
  exit: number;
  phases: EventPhase[];
  tag: string;
  must: boolean;
  gate?: number;
  lap?: number;
  recordId?: string;
  overtakeId?: string;
  occlusion?: string;
  dispute?: boolean;
  simultaneousWith?: string;
  note?: string;
}

export interface Occlusion {
  id: string;
  gate: number;
  start: number;
  end: number;
  kind: 'tree' | 'dust' | 'crowd';
  label: string;
  detail: string;
}

export interface ResultRow {
  car: string;
  name: string;
  no: number;
  raw: number | null;
  official: number | null;
  status: 'classified' | 'NC';
  note: string;
  position: number | null;
}

export interface Session {
  version: number;
  id: string;
  event: string;
  name: string;
  trackId: string;
  duration: number;
  sampleInterval: number;
  length: number;
  track: {
    id: string;
    name: string;
    width: number;
    gravel: number[];
    marks: TrackMark[];
    gateNames: string[];
    gateDistances: number[];
  };
  cars: Car[];
  records: GateRecord[];
  occlusions: Occlusion[];
  overtakes: Overtake[];
  results: ResultRow[];
  events: DirectorEvent[];
}

export type FeedKind = 'follow' | 'gate';

export interface Feed {
  id: string;
  kind: FeedKind;
  car?: string;
  gate?: number;
}

/** A camera is a list of one or two feeds (two = split screen). */
export type Camera = Feed[];

export interface Shot {
  id: string;
  start: number;
  end: number;
  camera: Camera;
  locked: boolean;
  note?: string;
}

export interface Signal {
  id: string;
  kind: 'event' | 'miss' | 'medium';
  eventId?: string;
  time: number;
  text: string;
}
