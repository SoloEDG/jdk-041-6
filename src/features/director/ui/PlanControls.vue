<script setup lang="ts">
import { computed } from 'vue';
import { CircleAlert, Columns2, Lock, LockOpen, Pause, Play, RotateCcw, Scissors, ShieldCheck, TriangleAlert, Video } from 'lucide-vue-next';
import type { PlanResult } from '../lib/planner';
import type { Session, Shot } from '../model/types';
import { cameraCovers, cameraName, mustWindow } from '../lib/coverage';
import { formatTime } from '../../timing/model/clock';

const props = defineProps<{
  session: Session;
  plan: PlanResult;
  shots: Shot[];
  manual: boolean;
  maxCuts: number;
  minDwell: number;
  time: number;
  duration: number;
  playing: boolean;
  issues: string[];
  selected: number;
  note: string;
  saved: boolean;
}>();

const emit = defineEmits<{
  'update:maxCuts': [number];
  'update:minDwell': [number];
  togglePlay: [];
  seek: [number];
  rebuild: [];
  reset: [];
  lock: [number];
  cycle: [number];
  select: [number];
  save: [];
}>();

const seconds = computed(() => props.manual ? props.shots.reduce((sum, s) => sum + (s.camera.length > 1 ? s.end - s.start : 0), 0) : props.plan.splitSeconds);
const splitEvents = computed(() =>
  props.plan.splitOnly
    .map(id => props.session.events.find(e => e.id === id))
    .filter((e): e is NonNullable<typeof e> => !!e)
);
const uncovered = computed(() => props.session.events.filter(e => {
  const [a, b] = mustWindow(e);
  const shot = props.shots.find(s => a >= s.start - 1e-6 && b <= s.end + 1e-6);
  if (!shot) return true;
  return !cameraCovers(props.session, shot.camera, e);
}));
const tooManyCuts = computed(() => props.shots.length - 1 > props.maxCuts);
const coverageOk = computed(() => uncovered.value.length === 0 && props.issues.length === 0);

function onCuts(event: Event) {
  emit('update:maxCuts', Number((event.target as HTMLInputElement).value));
}
function onDwell(event: Event) {
  emit('update:minDwell', Number((event.target as HTMLInputElement).value));
}
</script>

<template>
  <section class="panel" aria-label="节目单控制">
    <div class="toolbar">
      <button type="button" class="primary" @click="emit('togglePlay')" :aria-label="playing ? '暂停' : '播放'">
        <Pause v-if="playing" :size="15" /><Play v-else :size="15" />{{ playing ? '暂停' : '播放' }}
      </button>
      <button type="button" @click="emit('seek', 0)">回到开头</button>
      <span class="clock" data-testid="clock">{{ formatTime(time * 1000) }} / {{ formatTime(duration * 1000) }}</span>
      <span class="spacer" />
      <button type="button" @click="emit('rebuild')"><Scissors :size="14" />按当前参数重排</button>
      <button type="button" @click="emit('reset')"><RotateCcw :size="14" />恢复自动方案</button>
      <button type="button" @click="emit('save')"><ShieldCheck :size="14" />{{ saved ? '已存本地' : '保存节目单' }}</button>
    </div>

    <div class="sliders">
      <label>
        <span>切镜次数 <b>{{ maxCuts }}</b></span>
        <input type="range" min="0" max="10" :value="maxCuts" @input="onCuts" />
      </label>
      <label>
        <span>最短停留 <b>{{ minDwell }}s</b></span>
        <input type="range" min="2" max="14" :value="minDwell" @input="onDwell" />
      </label>
      <div class="summary">
        <span :class="{ warn: tooManyCuts }">{{ shots.length }} 镜 / {{ shots.length - 1 }} 次切镜（上限 {{ maxCuts }}）</span>
        <span :class="{ warn: seconds > 20 }">分屏 {{ seconds.toFixed(1) }}s</span>
        <span :class="{ warn: !coverageOk }">{{ session.events.length - uncovered.length }}/{{ session.events.length }} 关键动作可播</span>
      </div>
    </div>

    <p v-if="(plan.infeasible && !manual) || issues.length" class="alert" role="status">
      <CircleAlert :size="14" />
      <span>{{ plan.infeasible ? plan.reason : issues.join('；') }}</span>
    </p>
    <p v-else class="ok" role="status">
      <ShieldCheck :size="14" />
      <span>{{ manual ? '手动节目单可播出' : '方案可播出' }}：{{ shots.length }} 镜、{{ shots.length - 1 }} 次切镜，关键动作完整可见且各镜不短于 {{ minDwell }}s。</span>
    </p>
    <p v-if="note && !(plan.infeasible && !manual) && !issues.length" class="note">{{ note }}</p>

    <div class="shots" data-testid="shot-list">
      <article
        v-for="(shot, index) in shots"
        :key="shot.id"
        :class="['shot-card', { active: index === selected, current: time >= shot.start && time < shot.end, locked: shot.locked }]"
        @click="emit('select', index); emit('seek', shot.start + 0.2)"
      >
        <div class="row1">
          <b>S{{ index + 1 }}</b>
          <span class="cam"><Video :size="12" />{{ cameraName(session, shot.camera) }}</span>
          <span v-if="shot.camera.length > 1" class="split-tag"><Columns2 :size="11" />分屏</span>
          <span v-if="shot.end - shot.start < minDwell - 1e-6" class="short"><TriangleAlert :size="11" />{{ (shot.end - shot.start).toFixed(1) }}s</span>
        </div>
        <div class="row2">
          <span>{{ shot.start.toFixed(1) }}–{{ shot.end.toFixed(1) }}s</span>
          <span>停留 {{ (shot.end - shot.start).toFixed(1) }}s</span>
          <span v-if="shot.note">{{ shot.note }}</span>
        </div>
        <div class="row3">
          <button type="button" :class="{ on: shot.locked }" @click.stop="emit('lock', index)">
            <Lock v-if="shot.locked" :size="12" /><LockOpen v-else :size="12" />{{ shot.locked ? '已锁定' : '锁定' }}
          </button>
          <button type="button" @click.stop="emit('cycle', index)" :disabled="shot.locked">换机位</button>
        </div>
      </article>
    </div>

    <div v-if="splitEvents.length" class="split-only" data-testid="split-only">
      <Columns2 :size="13" />
      <span>只有分屏才能同时覆盖：</span>
      <b v-for="e in splitEvents" :key="e.id">{{ e.id }} {{ e.label }}</b>
    </div>
  </section>
</template>

<style scoped>
.panel { display: grid; gap: 8px; border: 1px solid #436359; border-radius: 6px; padding: 9px; background: #172a27; }
.toolbar { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.primary { border-color: #93caba; color: #c9f3e3; }
.clock { font-size: 12px; color: #ffd098; font-variant-numeric: tabular-nums; margin-left: 2px; }
.spacer { flex: 1; }
.sliders { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; align-items: center; }
.sliders label { display: grid; gap: 2px; font-size: 11px; color: #b8d3c4; }
.sliders b { color: #ffd098; }
.sliders input { width: 100%; accent-color: #8ecbae; }
.summary { display: flex; gap: 8px; flex-wrap: wrap; font-size: 11px; color: #a9c8b9; }
.summary .warn { color: #ffb49f; font-weight: 700; }
.alert, .ok, .note { margin: 0; display: flex; gap: 5px; align-items: flex-start; font-size: 11px; border-radius: 4px; padding: 5px 7px; line-height: 1.4; }
.alert { background: #422b25; color: #ffc8b5; }
.ok { background: #1f3b2c; color: #b9efcd; }
.note { background: #253d4b; color: #c9e2f3; }
.shots { display: grid; gap: 4px; max-height: 280px; overflow: auto; padding-right: 2px; }
.shot-card { border: 1px solid #3c5a51; border-left: 3px solid #4d7466; border-radius: 4px; padding: 4px 6px; display: grid; gap: 2px; cursor: pointer; background: #1b302c; }
.shot-card.active { border-color: #ffd098; }
.shot-card.current { background: #25403a; }
.shot-card.locked { border-left-color: #d7a45e; }
.row1 { display: flex; align-items: center; gap: 5px; font-size: 11.5px; }
.row1 b { color: #ffd098; }
.cam { display: inline-flex; align-items: center; gap: 3px; }
.split-tag { display: inline-flex; align-items: center; gap: 2px; font-size: 9.5px; background: #2b4152; color: #cfe6fa; border-radius: 999px; padding: 0 5px; }
.short { display: inline-flex; align-items: center; gap: 2px; font-size: 9.5px; color: #ffb49f; margin-left: auto; }
.row2 { display: flex; gap: 7px; flex-wrap: wrap; font-size: 10px; color: #9fbcae; }
.row3 { display: flex; gap: 4px; margin-top: 1px; }
.row3 button { min-height: 22px; font-size: 9.5px; padding: 0 5px; }
.row3 button.on { border-color: #d7a45e; color: #ffd7a0; }
.split-only { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 10.5px; background: #22384a; color: #c7e2f8; border-radius: 4px; padding: 5px 7px; }
.split-only b { font-weight: 600; color: #e5f2ff; }
</style>
