<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Session, Shot } from '../model/types';
import { cameraName } from '../lib/coverage';
import { shotIndexAt } from '../lib/rundown';

const props = defineProps<{
  session: Session;
  shots: Shot[];
  time: number;
  duration: number;
  selected: number;
}>();
const emit = defineEmits<{
  seek: [number];
  select: [number];
}>();

const current = computed(() => shotIndexAt(props.shots, props.time));
const scrubbing = ref(false);

function ratio(t: number) {
  return Math.max(0, Math.min(100, (t / props.duration) * 100));
}

function seekTo(clientX: number, element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const share = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  emit('seek', share * props.duration);
  emit('select', shotIndexAt(props.shots, share * props.duration));
}

function startScrub(event: PointerEvent) {
  const element = event.currentTarget as HTMLElement;
  scrubbing.value = true;
  element.setPointerCapture(event.pointerId);
  seekTo(event.clientX, element);
}

function moveScrub(event: PointerEvent) {
  if (!scrubbing.value) return;
  seekTo(event.clientX, event.currentTarget as HTMLElement);
}

function endScrub(event: PointerEvent) {
  scrubbing.value = false;
  const element = event.currentTarget as HTMLElement;
  if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId);
}

function choose(event: MouseEvent) {
  seekTo(event.clientX, event.currentTarget as HTMLElement);
}
</script>

<template>
  <div class="timeline" data-testid="timeline">
    <div class="scale">
      <span v-for="tick in [0, 20, 40, 60, 80, 100]" :key="tick" :style="{ left: ratio(tick) + '%' }">{{ tick }}s</span>
    </div>
    <div
      class="track"
      @pointerdown="startScrub"
      @pointermove="moveScrub"
      @pointerup="endScrub"
      @pointercancel="endScrub"
      @click="choose($event)"
    >
      <div
        v-for="(shot, index) in shots"
        :key="shot.id"
        class="shot"
        :class="{ active: index === current, selected: index === selected, split: shot.camera.length > 1, locked: shot.locked }"
        :style="{ left: ratio(shot.start) + '%', width: ratio(shot.end - shot.start) + '%' }"
        :title="cameraName(session, shot.camera)"
        :data-testid="'shot-' + index"
        @pointerdown.stop="emit('select', index); emit('seek', shot.start + 0.1)"
      >
        <span class="num">{{ index + 1 }}</span>
        <span class="cam">{{ cameraName(session, shot.camera) }}</span>
        <i v-if="shot.locked" class="pin" aria-label="已锁定">锁</i>
      </div>
      <div class="playhead" :style="{ left: ratio(time) + '%' }" data-testid="playhead" />
    </div>
    <p class="hint">拖动或点击时间轴可停在任一争议时刻</p>
  </div>
</template>

<style scoped>
.timeline { display: grid; gap: 6px; }
.scale { position: relative; height: 12px; font-size: 10px; color: #8fb3a4; }
.scale span { position: absolute; transform: translateX(-50%); }
.track { position: relative; height: 46px; background: #1b302d; border: 1px solid #3f5f56; border-radius: 5px; overflow: hidden; touch-action: none; cursor: crosshair; }
.shot { position: absolute; top: 0; bottom: 0; background: #2b4a44; border-right: 1px solid #0d1a18; display: flex; flex-direction: column; justify-content: center; gap: 1px; padding: 0 5px; overflow: hidden; cursor: pointer; }
.shot.split { background: #3c5340; }
.shot.selected { outline: 1px solid #ffd098; outline-offset: -2px; }
.shot.active { background: #4f6b4a; }
.shot.locked { background: #514436; }
.shot .num { font-size: 10px; color: #ffd098; font-weight: 700; }
.shot .cam { font-size: 10px; color: #e0eee0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.shot .pin { position: absolute; right: 3px; top: 2px; font-size: 9px; font-style: normal; color: #ffcf8a; }
.playhead { position: absolute; top: 0; bottom: 0; width: 2px; background: #ff8a5c; pointer-events: none; }
.hint { margin: 0; font-size: 10px; color: #8fb3a4; }
</style>

