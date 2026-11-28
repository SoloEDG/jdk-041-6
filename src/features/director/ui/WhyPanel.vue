<script setup lang="ts">
import { computed } from 'vue';
import { Columns2, Info } from 'lucide-vue-next';
import type { Session } from '../model/types';
import { cameraName, splitNeeds } from '../lib/coverage';
import { baselineReport } from '../lib/baseline';
import type { PlanResult } from '../lib/planner';

const props = defineProps<{
  session: Session;
  plan: PlanResult;
  minDwell: number;
  planMisses: string[];
  required: string[];
}>();

const baseline = computed(() => baselineReport(props.session, props.minDwell, props.required));
const needs = computed(() => splitNeeds(props.session, props.required));
const needsLabel = computed(() =>
  needs.value.map(need => {
    const event = props.session.events.find(e => e.id === need.eventId);
    const partner = need.partner ? props.session.events.find(e => e.id === need.partner) : null;
    return {
      id: need.eventId,
      label: event?.label ?? need.eventId,
      partner: need.partner ?? null,
      partnerLabel: partner?.label ?? null,
      reason: need.reason,
    };
  })
);
</script>

<template>
  <section class="why" aria-label="方案依据">
    <div class="block">
      <h4><Info :size="13" />为什么不能只盯最近的车</h4>
      <p>
        每 {{ minDwell }}s 切向最近车辆的自动排法，本场只能完整覆盖
        <b class="bad">{{ baseline.coveredCount }}/{{ baseline.total }}</b> 个关键动作。
      </p>
      <ul v-if="baseline.missed.length">
        <li v-for="miss in baseline.missed" :key="miss.eventId">
          <b>{{ miss.eventId }}</b> {{ miss.label }}
          <span class="pct">{{ Math.round(miss.coverage * 100) }}% 画面可用</span>
        </li>
      </ul>
    </div>
    <div class="block">
      <h4><Columns2 :size="13" />只有分屏才能同时覆盖</h4>
      <p v-if="!needsLabel.length" class="muted">本场没有必须分屏的时刻。</p>
      <ul v-else>
        <li v-for="need in needsLabel" :key="need.id">
          <b>{{ need.id }}</b> {{ need.label }}
          <span v-if="need.partner" class="pct">与 {{ need.partner }} 同时发生 · 赛道两端</span>
        </li>
      </ul>
      <p class="cost">
        自动方案分屏 {{ plan.splitSeconds.toFixed(1) }}s。
        若一台机位就能看完，优先单机位；分屏只用在必须同时看到两处的位置。
      </p>
    </div>
    <div class="block">
      <h4>本方案的取舍</h4>
      <p v-if="plan.uncovered.length" class="bad">
        有 {{ plan.uncovered.length }} 个必看动作未被现有切镜次数覆盖：{{ plan.uncovered.join('、') }}。
      </p>
      <p v-else class="good">{{ required.length }} 个必看动作都在进门前到动作完成之间被镜头完整看到。</p>
      <p class="muted">
        切镜点都放在动作窗之外；任何一镜都不短于 {{ minDwell }}s，切镜次数不超过设定上限。
        换机位只改变“看哪里”，原成绩、检查点有效性和名次都来自真实比赛记录。
      </p>
    </div>
  </section>
</template>

<style scoped>
.why { display: grid; gap: 7px; }
.block { border: 1px solid #3d5c53; border-radius: 6px; padding: 7px 8px; display: grid; gap: 4px; background: #172a27; }
h4 { margin: 0; display: flex; align-items: center; gap: 4px; font-size: 12px; color: #d9ecdf; }
h4 svg { color: #9ccfae; }
p { margin: 0; font-size: 11px; color: #b4d0c1; line-height: 1.45; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 3px; }
li { font-size: 10.5px; color: #c6dbcd; display: flex; flex-wrap: wrap; gap: 4px; align-items: baseline; }
li b { color: #ffd098; }
.pct { font-size: 9.5px; color: #e0ad8e; }
.bad { color: #ffb49f; }
.good { color: #a8e3bd; }
.muted { color: #93b3a4; }
.cost { margin-top: 2px; font-size: 10px; color: #9fbcae; }
</style>
