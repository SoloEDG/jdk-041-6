<script setup lang="ts">
import { computed } from 'vue';
import { CircleAlert, CircleCheck, Crosshair, EyeOff, Flag, Gauge, Layers, MapPin, ShieldQuestion } from 'lucide-vue-next';
import type { Session, Shot } from '../model/types';
import { carDistance, carPosition } from '../model/race';
import { cameraName, cameraSeesEvent, isSplit } from '../lib/coverage';
import { reportFor, shotAt } from '../lib/rundown';
import CameraMonitor from './CameraMonitor.vue';

const props = defineProps<{
  session: Session;
  shots: Shot[];
  time: number;
  eventId: string | null;
}>();
const emit = defineEmits<{ seek: [number]; close: [] }>();

const event = computed(() => props.session.events.find(e => e.id === props.eventId) ?? null);
const shot = computed(() => shotAt(props.shots, props.time));
const report = computed(() => (event.value ? reportFor(props.session, props.shots, event.value, props.time) : null));

const cars = computed(() =>
  (event.value?.cars ?? []).map(id => {
    const car = props.session.cars.find(c => c.id === id)!;
    const p = carPosition(props.session, id, props.time);
    const d = carDistance(props.session, id, props.time);
    return { car, x: p.x, y: p.y, d, lap: Math.floor(d / props.session.length) + 1 };
  })
);

const track = computed(() => props.session.track);
const occlusion = computed(() => {
  if (!event.value) return null;
  return props.session.occlusions.find(o => o.id === event.value!.occlusion) ?? null;
});

const gateRecord = computed(() => {
  if (!event.value?.recordId) return null;
  return props.session.records.find(r => r.id === event.value!.recordId) ?? null;
});

const phaseNow = computed(() => {
  if (!report.value) return null;
  return report.value.phases.find(p => props.time >= p.start - 0.05 && props.time <= p.end + 0.05) ?? null;
});

const covered = computed(() => {
  if (!event.value || !shot.value) return false;
  return cameraSeesEvent(props.session, shot.value.camera, event.value, props.time);
});

const phaseStatus = computed(() =>
  (report.value?.phases ?? []).map(p => ({
    ...p,
    coverage: Math.round(p.coverage * 100),
    state: props.time > p.end + 0.05 ? 'past' : props.time < p.start - 0.05 ? 'future' : 'now',
  }))
);

const mustNote = computed(() => {
  if (!event.value) return '';
  return event.value.kind === 'overtake'
    ? '必看窗口：从进门前到完成超越并巩固位置'
    : '必看窗口：从进门前到过门';
});

function jump(t: number) {
  emit('seek', t);
}

function carDistMeters(car: { d: number }) {
  return Math.round(car.d);
}
</script>

<template>
  <section v-if="event" class="inspector" data-testid="inspector">
    <header>
      <div class="heading">
        <b>{{ event.id }}</b>
        <span>{{ event.label }}</span>
      </div>
      <button type="button" class="ghost" @click="emit('close')">收起</button>
    </header>
    <p class="note" v-if="event.note">{{ event.note }}</p>
    <p class="must-note">{{ mustNote }}</p>
    <p class="source">
      数据来源：{{ event.source === 'record' ? '检查点原始记录 ' + (event.sourceId ?? '') : '超车原始位移记录 ' + (event.sourceId ?? '') }} ·
      片库只读，改动镜头不改变成绩
    </p>
    <div class="split-panes">
      <div class="pane">
        <CameraMonitor
          :session="session"
          :camera="shot ? shot.camera : []"
          :time="time"
          :label="'当前镜头 · ' + (shot ? cameraName(session, shot.camera) : '—')"
          :highlight="{ x: cars[0]?.x ?? 0, y: cars[0]?.y ?? 0 }"
        />
        <p class="verdict" :class="{ good: covered, bad: !covered }">
          <CircleCheck v-if="covered" :size="13" />{{ covered ? '此刻画面已覆盖到事件主体' : '此刻画面没有覆盖到事件主体' }}
        </p>
      </div>
      <div class="pane">
        <svg viewBox="0 0 410 216" role="img" aria-label="原车位与检查点" data-testid="inspector-map">
          <rect width="410" height="216" fill="#162624" />
          <g :transform="`scale(0.5) translate(0 0)`">
            <line
              v-for="(mark, i) in track.marks"
              :key="'s' + i"
              :x1="mark.x"
              :y1="mark.y"
              :x2="track.marks[(i + 1) % track.marks.length].x"
              :y2="track.marks[(i + 1) % track.marks.length].y"
              stroke="#334f48"
              :stroke-width="track.width * 2 + 8"
              stroke-linecap="round"
            />
            <line
              v-for="(mark, i) in track.marks"
              :key="'r' + i"
              :x1="mark.x"
              :y1="mark.y"
              :x2="track.marks[(i + 1) % track.marks.length].x"
              :y2="track.marks[(i + 1) % track.marks.length].y"
              :stroke="track.gravel.includes(i) ? '#6b5d50' : '#41514f'"
              :stroke-width="track.width * 2"
              stroke-linecap="round"
            />
            <g v-for="(mark, gate) in track.marks" :key="'g' + gate">
              <circle :cx="mark.x" :cy="mark.y" :r="gate === event.gate ? 11 : 5" :fill="gate === event.gate ? '#fdce7e' : '#6d8a7d'" />
              <text :x="mark.x + 15" :y="mark.y + 6" font-size="20" :fill="gate === event.gate ? '#ffd79a' : '#9db8a8'">{{ track.gateNames[gate] }}</text>
            </g>
            <g v-for="car in cars" :key="car.car.id">
              <circle :cx="car.x" :cy="car.y" r="10" :fill="car.car.color" stroke="#0d1b19" stroke-width="2.4" />
              <text :x="car.x + 13" :y="car.y - 10" font-size="20" fill="#eef7ea">{{ car.car.name }} · P{{ car.lap }}</text>
            </g>
          </g>
        </svg>
        <p class="verdict neutral"><MapPin :size="13" />原车位与检查点：来自真实遥测，与镜头无关</p>
      </div>
    </div>
    <div class="facts">
      <div v-for="car in cars" :key="'fact' + car.car.id" class="fact">
        <Gauge :size="12" /><span>{{ car.car.name }} 第 {{ car.lap }} 圈 · 里程 {{ carDistMeters(car) }} m</span>
      </div>
      <div v-if="gateRecord" class="fact" :class="gateRecord.counted ? 'valid' : 'invalid'">
        <Flag :size="12" />
        <span data-testid="gate-record">
          {{ session.track.gateNames[gateRecord.gate] }} 第 {{ gateRecord.lap }} 圈 ·
          {{ gateRecord.counted ? '检查点有效，计入成绩' : gateRecord.state === 'wide' ? '宽线过门，检查点无效' : '顺序失效，检查点无效' }}
          · 原始横向 {{ gateRecord.offset.toFixed(1) }}px（门宽限制 {{ track.width }}px）
        </span>
      </div>
      <div v-if="occlusion" class="fact" :class="{ invalid: time >= occlusion.start && time <= occlusion.end }">
        <EyeOff :size="12" />
        <span>{{ occlusion.label }}：{{ occlusion.start.toFixed(1) }}–{{ occlusion.end.toFixed(1) }}s {{ time >= occlusion.start && time <= occlusion.end ? '（此刻固定机位不可用）' : '' }}</span>
      </div>
      <div class="fact" :class="report?.needsSplit ? 'invalid' : 'valid'">
        <Layers :size="12" />
        <span data-testid="split-need">{{ report?.needsSplit ? (event.simultaneousWith ? '与 ' + event.simultaneousWith + ' 同时发生，单机位无法兼顾，必须分屏' : '只有分屏才能全程覆盖该事件') : '单机位可以全程覆盖该事件' }}</span>
      </div>
      <div v-if="phaseNow" class="fact" :class="phaseNow.done ? 'valid' : ''">
        <Crosshair :size="12" />
        <span>当前阶段：{{ phaseNow.label }} · 已覆盖 {{ Math.round(phaseNow.coverage * 100) }}%</span>
      </div>
    </div>
    <div class="phases">
      <button
        v-for="phase in event.phases"
        :key="phase.id"
        type="button"
        :class="['phase', { on: phaseNow?.id === phase.id, past: phaseStatus.find(p => p.id === phase.id)?.state === 'past' }]"
        @click="jump(phase.start + (phase.end - phase.start) * 0.5)"
      >
        <b>{{ phase.label }}</b>
        <span>{{ phase.start.toFixed(1) }}–{{ phase.end.toFixed(1) }}s</span>
        <em :class="{ done: phaseStatus.find(p => p.id === phase.id)?.coverage === 100 }">
          覆盖 {{ phaseStatus.find(p => p.id === phase.id)?.coverage ?? 0 }}%
        </em>
      </button>
    </div>
    <div v-if="event.simultaneousWith" class="simul">
      <ShieldQuestion :size="13" />
      <span>与 {{ event.simultaneousWith }} 同一时刻发生在赛道另一端；单机位无法兼顾，必须分屏。</span>
    </div>
    <div v-if="!covered && shot" class="warning">
      <CircleAlert :size="13" />
      <span>镜头在 {{ shot.start.toFixed(1) }}–{{ shot.end.toFixed(1) }}s 是 {{ cameraName(session, shot.camera) }}{{ isSplit(shot.camera) ? '（分屏）' : '' }}，此刻看不到事件主体。拖到事件内或调整这一镜。</span>
    </div>
  </section>
</template>

<style scoped>
.inspector { border: 1px solid #46655c; border-radius: 6px; padding: 8px; display: grid; gap: 7px; background: #192c2a; }
header { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.heading { display: flex; gap: 6px; align-items: baseline; flex-wrap: wrap; }
.heading b { color: #ffd098; font-size: 12px; }
.heading span { font-size: 13px; }
.ghost { min-height: 24px; font-size: 10px; padding: 1px 6px; }
.note { margin: 0; font-size: 11px; color: #b4d8c9; }
.must-note { margin: 0; font-size: 10px; color: #ffcf8a; }
.source { margin: 0; font-size: 9.5px; color: #86a899; }
.split-panes { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
@media (max-width: 560px) { .split-panes { grid-template-columns: 1fr; } }
.pane { display: grid; gap: 3px; }
.pane svg { display: block; width: 100%; aspect-ratio: 410 / 216; border: 1px solid #3d584f; border-radius: 5px; background: #12201d; }
.verdict { margin: 0; font-size: 10.5px; display: flex; align-items: center; gap: 4px; color: #cfe3d4; }
.verdict.good { color: #8fe0b0; }
.verdict.bad { color: #ffb49f; }
.verdict.neutral { color: #9fbcae; }
.facts { display: grid; gap: 3px; }
.fact { display: flex; align-items: flex-start; gap: 4px; font-size: 10.5px; color: #b9d4c5; line-height: 1.35; }
.fact.valid { color: #a6e5bd; }
.fact.invalid { color: #ffbea9; }
.phases { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 4px; }
.phase { display: grid; gap: 0; min-height: 0; padding: 3px 5px; text-align: left; font-weight: 500; }
.phase.on { border-color: #ffd098; }
.phase.past { background: #20342f; }
.phase b { font-size: 10.5px; color: #eaf3e6; }
.phase span { font-size: 9.5px; color: #9fbcae; }
.phase em { font-size: 9.5px; font-style: normal; color: #d7a487; }
.phase em.done { color: #93d9ad; }
.simul, .warning { display: flex; gap: 5px; align-items: flex-start; font-size: 10.5px; padding: 4px 6px; border-radius: 4px; }
.simul { background: #22384a; color: #c7e2f8; }
.warning { background: #3d2b25; color: #ffccb9; }
</style>
