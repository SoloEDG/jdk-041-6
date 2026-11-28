import { computed, onUnmounted, ref, shallowRef, watch } from 'vue';
import type { DirectorEvent, Session, Shot } from '../model/types';
import { cameraKey, cameraFromKey, camerasForEvent, mustWindow, splitNeeds } from '../lib/coverage';
import { DEFAULT_MAX_CUTS, DEFAULT_MIN_DWELL, clearRundown, loadRundown, saveRundown, session } from '../model/session';
import { planRundown } from '../lib/planner';
import { manualIssues, reportsFor, shotAt, shotIndexAt, shotsCoverage } from '../lib/rundown';

export function useDirector(data: Session = session) {
  const stored = loadRundown(data.id);
  const maxCuts = ref(stored?.maxCuts ?? DEFAULT_MAX_CUTS);
  const minDwell = ref(stored?.minDwell ?? DEFAULT_MIN_DWELL);
  const required = ref<string[]>(stored?.required ?? data.events.filter(e => e.must).map(e => e.id));
  const shots = shallowRef<Shot[]>([]);
  const plan = shallowRef(planRundown(data, { maxCuts: maxCuts.value, minDwell: minDwell.value }, [], required.value));
  const manual = ref(false);
  const note = ref('');
  const time = ref(0);
  const playing = ref(false);
  const speed = ref(1);

  if (stored) {
    try {
      shots.value = stored.shots.map((s, i) => ({ id: 'stored-' + i, ...s, camera: cameraFromKey(s.camera) }));
      manual.value = true;
      note.value = '已恢复本地保存的节目单';
    } catch {
      shots.value = [];
    }
  }

  const programme = computed(() => (manual.value ? shots.value : plan.value.shots));
  const currentShotIndex = computed(() => shotIndexAt(programme.value, time.value));
  const currentShot = computed(() => programme.value[currentShotIndex.value] ?? null);
  const issues = computed(() => manualIssues(data, programme.value, minDwell.value, required.value));
  const coverage = computed(() => shotsCoverage(data, programme.value, required.value));
  const reports = computed(() => reportsFor(data, programme.value, time.value));
  const splitOnly = computed(() => splitNeeds(data, required.value).map(n => n.eventId));
  const settingsSignature = computed(() => maxCuts.value + '|' + minDwell.value + '|' + required.value.join(','));

  function rebuild() {
    const locked = programme.value.filter(s => s.locked);
    plan.value = planRundown(data, { maxCuts: maxCuts.value, minDwell: minDwell.value }, locked, required.value);
    if (!manual.value) shots.value = plan.value.shots;
    note.value = plan.value.infeasible ? plan.value.reason : '';
  }

  function setSetting(kind: 'cuts' | 'dwell', value: number) {
    if (kind === 'cuts') maxCuts.value = Math.max(0, Math.min(10, Math.round(value)));
    else minDwell.value = Math.max(2, Math.min(20, Math.round(value)));
    if (manual.value) {
      manual.value = false;
      clearRundown(data.id);
    }
    rebuild();
  }

  function toggleRequired(id: string) {
    required.value = required.value.includes(id) ? required.value.filter(x => x !== id) : [...required.value, id];
    if (manual.value) {
      manual.value = false;
      clearRundown(data.id);
    }
    rebuild();
  }

  function selectShot(index: number) {
    const shot = programme.value[index];
    if (!shot) return;
    time.value = Math.min(shot.end - 0.05, Math.max(shot.start, shot.start + 0.2));
  }

  function ensureManual() {
    if (manual.value) return;
    shots.value = programme.value.map(s => ({ ...s, camera: [...s.camera] }));
    manual.value = true;
  }

  function lockShot(index: number) {
    ensureManual();
    const shot = shots.value[index];
    if (!shot) return;
    shot.locked = !shot.locked;
    note.value = shot.locked ? '已锁定第 ' + (index + 1) + ' 镜，重排时保留这一镜' : '已解锁第 ' + (index + 1) + ' 镜';
  }

  function cycleCamera(index: number) {
    ensureManual();
    const shot = shots.value[index];
    if (!shot || shot.locked) return;
    const inside = data.events.filter(e => {
      const [a, b] = mustWindow(e);
      return a >= shot.start - 1e-6 && b <= shot.end + 1e-6;
    });
    const pool: string[] = [];
    for (const ev of inside) {
      for (const cam of camerasForEvent(data, ev)) {
        const key = cameraKey(cam);
        if (!pool.includes(key)) pool.push(key);
      }
    }
    // When the shot has no key action inside it, offer every single feed.
    if (!pool.length) {
      for (const car of data.cars) pool.push(cameraKey([{ id: 'follow:' + car.id, kind: 'follow', car: car.id }]));
      data.track.marks.forEach((_, gate) => pool.push(cameraKey([{ id: 'gate:' + gate, kind: 'gate', gate }])));
    }
    const current = cameraKey(shot.camera);
    const at = pool.indexOf(current);
    const next = pool[(at + 1) % pool.length];
    shot.camera = cameraFromKey(next);
    note.value = '第 ' + (index + 1) + ' 镜改为 ' + next;
  }

  function resetToPlan() {
    manual.value = false;
    clearRundown(data.id);
    rebuild();
    time.value = plan.value.shots[0]?.start ?? 0;
  }

  function seek(t: number) {
    time.value = Math.max(0, Math.min(data.duration, t));
  }

  function stepShot(direction: -1 | 1) {
    const index = Math.max(0, Math.min(programme.value.length - 1, currentShotIndex.value + direction));
    selectShot(index);
  }

  let raf = 0;
  let last = 0;
  function tick(now: number) {
    if (!playing.value) {
      last = 0;
      return;
    }
    if (!last) last = now;
    const delta = Math.min(80, now - last);
    last = now;
    time.value = Math.min(data.duration, time.value + (delta / 1000) * speed.value);
    if (time.value >= data.duration) playing.value = false;
    else raf = requestAnimationFrame(tick);
  }

  function play() {
    if (playing.value) {
      playing.value = false;
      cancelAnimationFrame(raf);
      return;
    }
    if (time.value >= data.duration - 0.05) time.value = 0;
    playing.value = true;
    last = 0;
    raf = requestAnimationFrame(tick);
  }

  onUnmounted(() => cancelAnimationFrame(raf));

  watch(settingsSignature, () => rebuild());

  return {
    data,
    maxCuts,
    minDwell,
    required,
    plan,
    programme,
    manual,
    note,
    time,
    playing,
    speed,
    currentShotIndex,
    currentShot,
    issues,
    coverage,
    reports,
    splitOnly,
    rebuild,
    setSetting,
    toggleRequired,
    selectShot,
    lockShot,
    cycleCamera,
    resetToPlan,
    seek,
    stepShot,
    play,
    save: () =>
      saveRundown(data.id, {
        shots: programme.value.map(s => ({ start: s.start, end: s.end, camera: cameraKey(s.camera), locked: s.locked, note: s.note })),
        maxCuts: maxCuts.value,
        minDwell: minDwell.value,
        required: required.value,
      }),
    shotAt: (t: number) => shotAt(programme.value, t),
    eventList: data.events as DirectorEvent[],
  };
}
