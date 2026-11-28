<script setup lang="ts">
import { computed } from 'vue';
import { AlertTriangle, Check, Columns2, MapPin, Video } from 'lucide-vue-next';
import type { Session, Shot } from '../model/types';
import { cameraName, mustWindow } from '../lib/coverage';
import { reportFor, shotIndexAt } from '../lib/rundown';
import type { EventReport } from '../lib/rundown';

const props = defineProps<{
  session: Session;
  shots: Shot[];
  time: number;
  selected: number;
  focused: string | null;
  required: string[];
}>();
const emit = defineEmits<{ seek: [number]; select: [number]; focus: [string]; toggleRequired: [string] }>();

const rows = computed(() =>
  props.session.events.map(event => {
    const [a, b] = mustWindow(event);
    const containing = props.shots.findIndex(shot => a >= shot.start - 1e-6 && b <= shot.end + 1e-6);
    const index = containing >= 0 ? containing : shotIndexAt(props.shots, event.time);
    const shot = props.shots[index];
    const report: EventReport = shot ? reportFor(props.session, [shot], event) : reportFor(props.session, [], event);
    return { event, index, report, shot };
  })
);

const currentIndex = computed(() => shotIndexAt(props.shots, props.time));

function statusOf(report: EventReport) {
  if (report.needsSplit) return 'split';
  if (report.full) return 'ok';
  if (report.mustFull) return 'partial';
  return 'miss';
}

function jump(row: { event: { entry: number; time: number }; index: number }) {
  emit('select', row.index);
  emit('seek', Math.max(0, row.event.time - 1.2));
}
</script>

<template>
  <ol class="rundown" data-testid="rundown">
    <li
      v-for="row in rows"
      :key="row.event.id"
      :class="['row', statusOf(row.report), { now: row.index === currentIndex && time >= row.event.entry - 0.4 && time <= row.event.exit + 0.4, selected: row.index === selected, focused: row.event.id === focused, optional: !required.includes(row.event.id) }]"
      @click="jump(row); emit('focus', row.event.id)" tabindex="0" @keyup.enter="jump(row); emit('focus', row.event.id)"
    >
      <div class="head">
        <span class="idx" :title="'第 ' + (row.index + 1) + ' 镜'">S{{ row.index + 1 }}</span>
        <div class="title">
          <b>{{ row.event.id }}</b>
          <span>{{ row.event.label }}</span>
          <button
            type="button"
            class="must"
            :class="{ on: required.includes(row.event.id) }"
            :title="required.includes(row.event.id) ? '必看：从进门前到完成必须一直看见；点按取消必看' : '设为必看：排节目单时必须从进门前到完成一直看见'"
            @click.stop="emit('toggleRequired', row.event.id)"
            :aria-pressed="required.includes(row.event.id)"
          >{{ required.includes(row.event.id) ? '必看' : '设为必看' }}</button>
        </div>
        <span class="badge" :title="statusOf(row.report) === 'split' ? '只有分屏能同时覆盖' : statusOf(row.report) === 'ok' ? '当前镜头全程可见' : statusOf(row.report) === 'partial' ? '关键动作可见，出画面证据不全' : '当前镜头漏拍'">
          <template v-if="statusOf(row.report) === 'split'"><Columns2 :size="13" />分屏</template>
          <template v-else-if="statusOf(row.report) === 'ok'"><Check :size="13" />齐</template>
          <template v-else-if="statusOf(row.report) === 'partial'"><AlertTriangle :size="13" />缺尾</template>
          <template v-else><AlertTriangle :size="13" />漏</template>
        </span>
      </div>
      <div class="meta">
        <span><MapPin :size="11" />{{ row.event.kind === 'gate' ? session.track.gateNames[row.event.gate!] + ' · 第 ' + row.event.lap + ' 圈' : '超车' }}</span>
        <span>{{ row.event.time.toFixed(1) }}s</span>
        <span><Video :size="11" />{{ row.shot ? cameraName(session, row.shot.camera) : '无镜头' }}</span>
        <span class="cov" :title="'完整证据窗口覆盖 ' + Math.round(row.report.coverage * 100) + '%'">{{ Math.round(row.report.coverage * 100) }}%</span>
      </div>
      <div class="phases">
        <span
          v-for="phase in row.report.phases"
          :key="phase.id"
          :class="['phase', { hit: phase.done }]"
          :title="phase.label + ' · ' + phase.start.toFixed(1) + '–' + phase.end.toFixed(1) + 's · 覆盖 ' + Math.round(phase.coverage * 100) + '%'"
        >{{ phase.label }}</span>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.rundown { list-style: none; margin: 0; padding: 0; display: grid; gap: 5px; }
.row { border: 1px solid #3b5a52; border-radius: 5px; padding: 5px 7px; display: grid; gap: 3px; cursor: pointer; background: #1c302d; }
.row.selected { border-color: #6f8f7c; }
.row.focused { outline: 1px solid #ffd098; outline-offset: -1px; }
.row.optional { opacity: .72; }
.row.now { box-shadow: inset 3px 0 0 #ffd098; }
.row.ok { border-left: 3px solid #7ccf9e; }
.row.partial { border-left: 3px solid #e5c06a; }
.row.miss { border-left: 3px solid #e0765f; }
.row.split { border-left: 3px solid #79b7e6; }
.head { display: flex; align-items: center; gap: 6px; }
.idx { font-size: 10px; color: #9fc2b2; min-width: 24px; }
.title { display: flex; gap: 5px; align-items: baseline; flex: 1; min-width: 0; }
.title b { font-size: 11px; color: #ffd098; }
.title span { font-size: 12px; color: #ecf5ea; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.must { font-size: 9px; color: #9fb9aa; border: 1px solid #3f5a50; border-radius: 3px; padding: 0 4px; flex: none; min-height: 18px; background: transparent; }
.must.on { color: #ffcf8a; border-color: #8a6a3c; background: #3a3022; }
.badge { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; padding: 1px 5px; border-radius: 999px; background: #2c443e; color: #dcebdd; }
.row.split .badge { background: #2b4152; color: #cfe6fa; }
.row.miss .badge { background: #4a2c26; color: #ffc7b8; }
.row.partial .badge { background: #4a4127; color: #ffe1a8; }
.meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 10.5px; color: #a9c8b9; }
.meta span { display: inline-flex; align-items: center; gap: 3px; }
.cov { margin-left: auto; color: #ffd098; font-variant-numeric: tabular-nums; }
.phases { display: flex; gap: 3px; flex-wrap: wrap; }
.phase { font-size: 9.5px; padding: 0 4px; border-radius: 3px; background: #243b36; color: #7f9d8f; border: 1px solid #33514a; }
.phase.hit { background: #31503f; color: #c9f0d6; border-color: #4b7a5f; }
</style>
