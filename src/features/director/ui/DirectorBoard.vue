<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Camera, Clapperboard, Flag, ListVideo, Radio, Trophy } from 'lucide-vue-next';
import { useDirector } from '../app/useDirector';
import { cameraName, cameraSeesEvent, mustWindow } from '../lib/coverage';
import { formatTime } from '../../timing/model/clock';
import CameraMonitor from '../ui/CameraMonitor.vue';
import Timeline from '../ui/Timeline.vue';
import RundownList from '../ui/RundownList.vue';
import EventInspector from '../ui/EventInspector.vue';
import PlanControls from '../ui/PlanControls.vue';
import WhyPanel from '../ui/WhyPanel.vue';
import { planMisses } from '../lib/baseline';

const director = useDirector();
const {
  data,
  maxCuts,
  minDwell,
  plan,
  programme,
  manual,
  note,
  time,
  playing,
  currentShot,
  issues,
  setSetting,
  toggleRequired,
  selectShot,
  lockShot,
  cycleCamera,
  resetToPlan,
  rebuild,
  seek,
  play,
  save,
} = director;

const selected = ref(0);
const focusEvent = ref<string | null>(null);
const saved = ref(false);

watch(time, t => {
  const inside = data.events.find(e => t >= e.entry - 0.15 && t <= e.exit + 0.15);
  if (inside) focusEvent.value = inside.id;
});

watch(currentShot, shot => {
  if (!shot) return;
  const index = programme.value.findIndex(s => s.id === shot.id);
  if (index >= 0 && !manual.value) selected.value = index;
});

const featured = computed(() => data.events.find(e => time.value >= e.entry && time.value <= e.exit) ?? null);

function focus(id: string) {
  focusEvent.value = id;
  const event = data.events.find(e => e.id === id);
  if (event) {
    seek(Math.max(0, event.time - 1.2));
    const [a, b] = mustWindow(event);
    const index = programme.value.findIndex(shot => a >= shot.start - 1e-6 && b <= shot.end + 1e-6);
    if (index >= 0) selected.value = index;
  }
}

function select(index: number) {
  selected.value = index;
  selectShot(index);
  const shot = programme.value[index];
  if (!shot) return;
  const inside = data.events.find(e => e.time >= shot.start && e.time <= shot.end);
  if (inside) focusEvent.value = inside.id;
}

function nextCut() {
  const index = Math.min(programme.value.length - 1, selected.value + 1);
  select(index);
  seek(programme.value[index].start + 0.05);
}

function togglePlay() {
  play();
}

function updateSaved() {
  saved.value = save();
  window.setTimeout(() => (saved.value = false), 1600);
}

function toggleFocus(id: string) {
  const event = data.events.find(e => e.id === id);
  if (!event) return;
  focusEvent.value = focusEvent.value === id ? null : id;
}

const cameraSummary = computed(() => (currentShot.value ? cameraName(data, currentShot.value.camera) : '—'));
const programmeMisses = computed(() => planMisses(data, programme.value).filter(e => required.value.includes(e.id)).map(e => e.id));
const required = director.required;
const debateEvents = computed(() => data.events.filter(e => e.dispute || e.occlusion || e.simultaneousWith));
const currentMissed = computed(() =>
  data.events
    .filter(e => time.value >= e.entry && time.value <= e.exit)
    .filter(e => !currentShot.value || !cameraSeesEvent(data, currentShot.value.camera, e, time.value))
    .map(e => e.id)
);
</script>

<template>
  <div class="director">
    <header class="top">
      <h2><Clapperboard :size="20" />赛后导播台</h2>
      <div class="meta">
        <span><Flag :size="13" />{{ data.name }}</span>
        <span><Radio :size="13" />{{ data.cars.length }} 辆车 · {{ data.events.length }} 个关键动作</span>
      </div>
    </header>

    <div class="layout">
      <section class="viewer" aria-label="转播画面">
        <CameraMonitor :session="data" :camera="currentShot ? currentShot.camera : []" :time="time" />
        <div class="viewer-bar">
          <span class="live"><Camera :size="13" />{{ cameraSummary }}</span>
          <span v-if="currentShot && currentShot.camera.length > 1" class="split-flag">分屏</span>
          <span v-if="featured" class="now" @click="focus(featured.id)">正在发生：{{ featured.label }}</span>
          <span v-if="currentMissed.length" class="miss" :title="currentMissed.join('、')">漏拍 {{ currentMissed.length }} 个关键动作</span>
          <span class="spacer" />
          <button type="button" class="mini" @click="seek(Math.max(0, time - 5))" aria-label="后退 5 秒">−5s</button>
          <button type="button" class="mini" @click="seek(Math.min(data.duration, time + 5))" aria-label="前进 5 秒">+5s</button>
          <button type="button" class="mini" @click="nextCut" aria-label="跳到下一镜">下一镜</button>
          <span class="count">{{ Math.min(programme.length, selected + 1) }}/{{ programme.length }} 镜</span>
        </div>
        <Timeline :session="data" :shots="programme" :time="time" :duration="data.duration" :selected="selected" @seek="seek" @select="select" />
      </section>

      <section class="side">
        <PlanControls
          :session="data"
          :plan="plan"
          :shots="programme"
          :manual="manual"
          :max-cuts="maxCuts"
          :min-dwell="minDwell"
          :time="time"
          :duration="data.duration"
          :playing="playing"
          :issues="issues"
          :selected="selected"
          :note="note"
          :saved="saved"
          @update:max-cuts="value => setSetting('cuts', value)"
          @update:min-dwell="value => setSetting('dwell', value)"
          @toggle-play="togglePlay"
          @seek="seek"
          @rebuild="rebuild"
          @reset="resetToPlan"
          @lock="lockShot"
          @cycle="cycleCamera"
          @select="select"
          @save="updateSaved"
        />
      </section>
    </div>

    <div class="columns">
      <section class="col">
        <h3><ListVideo :size="15" />可编辑节目单</h3>
        <RundownList :session="data" :shots="programme" :time="time" :selected="selected" :focused="focusEvent" :required="required" @seek="seek" @select="select" @focus="toggleFocus" @toggle-required="toggleRequired" />
        <p class="hint">点任一动作可拖到那一秒；节目单只引用真实比赛记录，换机位不会改动成绩。</p>
      </section>
      <section class="col">
        <h3><Trophy :size="15" />争议核对</h3>
        <EventInspector
          v-if="focusEvent && data.events.some(e => e.id === focusEvent)"
          :session="data"
          :shots="programme"
          :time="time"
          :event-id="focusEvent"
          @seek="seek"
          @close="focusEvent = null"
        />
        <div v-else class="empty">
          <p>点节目单里的任一动作，或直接拖动时间轴，这里会显示：</p>
          <ul>
            <li>原车位（原始遥测，不受镜头影响）</li>
            <li>有效 / 无效的检查点记录</li>
            <li>当前镜头已经覆盖到哪个阶段</li>
          </ul>
          <div class="chips">
            <button type="button" v-for="event in debateEvents" :key="event.id" @click="focus(event.id)">
              {{ event.id }} {{ event.label }}
            </button>
          </div>
        </div>
        <WhyPanel :session="data" :plan="plan" :min-dwell="minDwell" :plan-misses="programmeMisses" :required="required" />
        <div class="results">
          <h4>官方成绩（锁定，不随节目单变化）</h4>
          <table>
            <thead><tr><th>名次</th><th>车</th><th>成绩</th><th>状态</th></tr></thead>
            <tbody>
              <tr v-for="row in data.results" :key="row.car" :class="{ nc: row.status !== 'classified' }">
                <td>{{ row.position ?? '—' }}</td>
                <td><i :style="{ background: data.cars.find(c => c.id === row.car)?.color }" />#{{ row.no }} {{ row.name }}</td>
                <td>{{ row.raw === null ? '—' : formatTime(row.raw * 1000) }}</td>
                <td>{{ row.status === 'classified' ? '完赛' : 'NC' }}<span v-if="row.note"> · {{ row.note }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.director { display: grid; gap: 10px; }
.top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 6px; border-bottom: 1px solid #3c5a51; padding-bottom: 6px; }
h2 { margin: 0; display: flex; align-items: center; gap: 6px; font-size: 18px; }
h2 svg { color: #ffac82; }
.meta { display: flex; gap: 10px; flex-wrap: wrap; font-size: 11px; color: #a8c9b9; }
.meta span { display: inline-flex; align-items: center; gap: 3px; }
.layout { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.9fr); gap: 10px; align-items: start; }
@media (max-width: 860px) { .layout { grid-template-columns: 1fr; } }
.viewer { display: grid; gap: 6px; }
.viewer-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; font-size: 11px; color: #bcd7c8; }
.live { display: inline-flex; align-items: center; gap: 4px; color: #ffd098; font-weight: 600; }
.split-flag { background: #2b4152; color: #cfe6fa; border-radius: 999px; padding: 0 6px; font-size: 10px; }
.now { cursor: pointer; background: #2b4438; border-radius: 999px; padding: 1px 7px; color: #d6f2df; }
.now:hover { background: #365646; }
.spacer { flex: 1; }
.count { color: #93b5a4; }
.mini { min-height: 24px; font-size: 10px; padding: 1px 6px; }
.miss { background: #4a2c26; color: #ffc7b8; border-radius: 999px; padding: 1px 7px; font-size: 10px; }
.side { display: grid; gap: 8px; }
.columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr); gap: 10px; align-items: start; }
@media (max-width: 860px) { .columns { grid-template-columns: 1fr; } }
.col { display: grid; gap: 7px; }
h3 { margin: 0; font-size: 14px; display: flex; align-items: center; gap: 5px; color: #e5f2e3; }
h3 svg { color: #9ccfae; }
.hint { margin: 0; font-size: 10.5px; color: #93b3a4; }
.empty { border: 1px dashed #43635a; border-radius: 6px; padding: 8px; font-size: 11.5px; color: #b6d3c4; display: grid; gap: 5px; }
.empty p { margin: 0; }
.empty ul { margin: 0; padding-left: 17px; display: grid; gap: 2px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chips button { font-size: 10px; min-height: 24px; }
.results { border: 1px solid #3f5e55; border-radius: 6px; padding: 7px; display: grid; gap: 4px; }
h4 { margin: 0; font-size: 11.5px; color: #cfe4d4; }
table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
th, td { text-align: left; padding: 2px 3px; border-bottom: 1px solid #2d4740; }
th { color: #94b5a5; font-weight: 600; }
td i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 3px; vertical-align: middle; }
tr.nc td { color: #d7a487; }
</style>
