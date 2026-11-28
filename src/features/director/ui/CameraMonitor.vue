<script setup lang="ts">
import { computed } from 'vue';
import type { Camera, Feed, Session } from '../model/types';
import { carPosition, gateMark } from '../model/race';
import { cameraKey, feedSees, FOLLOW_RADIUS, GATE_RADIUS } from '../lib/coverage';

const props = defineProps<{
  session: Session;
  camera: Camera;
  time: number;
  label?: string;
  compact?: boolean;
  highlight?: { x: number; y: number; r?: number } | null;
}>();

const VIEW_W = 410;
const VIEW_H = 216;

function radius(feed: Feed) {
  return feed.kind === 'follow' ? FOLLOW_RADIUS : GATE_RADIUS;
}

function center(feed: Feed) {
  return feed.kind === 'follow'
    ? carPosition(props.session, feed.car!, props.time)
    : gateMark(props.session, feed.gate!);
}

interface PanelCar {
  id: string;
  name: string;
  no: number;
  color: string;
  x: number;
  y: number;
}

interface Panel {
  key: string;
  feed: Feed;
  x: number;
  w: number;
  transform: string;
  cars: PanelCar[];
  ring: { x: number; y: number; r: number } | null;
  caption: string;
}

const panels = computed<Panel[]>(() => {
  const list = props.camera;
  if (!list.length) return [];
  const width = list.length === 1 ? VIEW_W : VIEW_W / 2;
  return list.map((feed, i) => {
    const point = center(feed);
    const scale = (Math.min(width, VIEW_H) / (2 * radius(feed))) * 0.97;
    const x = list.length === 1 ? 0 : i * width;
    const transform = `translate(${x + width / 2 - point.x * scale} ${VIEW_H / 2 - point.y * scale}) scale(${scale})`;
    const cars = props.session.cars
      .filter(car => feedSees(props.session, feed, car.id, props.time))
      .map(car => {
        const p = carPosition(props.session, car.id, props.time);
        return { id: car.id, name: car.name, no: car.no, color: car.color, x: p.x, y: p.y };
      });
    const ring = props.highlight && Math.hypot(props.highlight.x - point.x, props.highlight.y - point.y) <= radius(feed)
      ? { x: props.highlight.x, y: props.highlight.y, r: props.highlight.r ?? 26 }
      : null;
    const caption = feed.kind === 'follow'
      ? props.session.cars.find(c => c.id === feed.car)?.name ?? ''
      : props.session.track.gateNames[feed.gate ?? 0];
    return { key: cameraKey([feed]), feed, x, w: width, transform, cars, ring, caption };
  });
});

const occluders = computed(() =>
  props.session.occlusions
    .filter(o => panels.value.some(panel => panel.feed.kind === 'gate' && panel.feed.gate === o.gate))
    .map(o => ({
      ...o,
      active: props.time >= o.start && props.time <= o.end,
      x: o.kind === 'tree' ? 600 : 700,
      y: o.kind === 'tree' ? 84 : 236,
    }))
);

const labelText = computed(() => props.label ?? '');
</script>

<template>
  <figure class="monitor" :class="{ compact }">
    <svg :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`" role="img" :aria-label="labelText || '转播画面'" data-testid="monitor">
      <defs>
        <clipPath v-for="(panel, i) in panels" :key="'clip' + i" :id="`panel-${i}-${cameraKey(camera).replace(/[^a-z0-9]/gi, '')}`">
          <rect :x="panel.x" y="0" :width="panel.w" :height="VIEW_H" />
        </clipPath>
        <pattern id="dirt" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="4" r="1" fill="#5a8676" />
          <circle cx="11" cy="12" r="0.8" fill="#3f6b5c" />
        </pattern>
      </defs>
      <rect :width="VIEW_W" :height="VIEW_H" fill="#14211f" />
      <g
        v-for="(panel, pi) in panels"
        :key="'panel' + pi"
        :clip-path="`url(#panel-${pi}-${cameraKey(camera).replace(/[^a-z0-9]/gi, '')})`"
      >
        <g :transform="panel.transform">
          <rect x="-500" y="-400" width="1800" height="1300" fill="#1f3a33" />
          <rect x="-500" y="-400" width="1800" height="1300" fill="url(#dirt)" opacity=".45" />
          <line
            v-for="(mark, i) in session.track.marks"
            :key="'side' + i"
            :x1="mark.x"
            :y1="mark.y"
            :x2="session.track.marks[(i + 1) % session.track.marks.length].x"
            :y2="session.track.marks[(i + 1) % session.track.marks.length].y"
            stroke="#091614"
            :stroke-width="session.track.width * 2 + 9"
            stroke-linecap="round"
          />
          <line
            v-for="(mark, i) in session.track.marks"
            :key="'road' + i"
            :x1="mark.x"
            :y1="mark.y"
            :x2="session.track.marks[(i + 1) % session.track.marks.length].x"
            :y2="session.track.marks[(i + 1) % session.track.marks.length].y"
            :stroke="session.track.gravel.includes(i) ? '#8b7565' : '#4b5c5b'"
            :stroke-width="session.track.width * 2"
            stroke-linecap="round"
          />
          <line
            v-for="(mark, i) in session.track.marks"
            :key="'centre' + i"
            :x1="mark.x"
            :y1="mark.y"
            :x2="session.track.marks[(i + 1) % session.track.marks.length].x"
            :y2="session.track.marks[(i + 1) % session.track.marks.length].y"
            stroke="#9fb5a7"
            stroke-width="1.6"
            stroke-dasharray="7 9"
            opacity=".5"
          />
          <g v-for="(mark, gate) in session.track.marks" :key="'gate' + gate">
            <line
              :x1="mark.x - 26"
              :y1="mark.y"
              :x2="mark.x + 26"
              :y2="mark.y"
              stroke="#ffd79a"
              stroke-width="3.4"
              opacity=".8"
              stroke-dasharray="4 4"
            />
            <text :x="mark.x + 28" :y="mark.y - 9" fill="#e2edda" font-size="12">{{ session.track.gateNames[gate] }}</text>
          </g>
          <g v-for="o in occluders" :key="o.id" v-show="panel.feed.kind === 'gate' && panel.feed.gate === o.gate">
            <circle :cx="o.x" :cy="o.y" :r="o.kind === 'tree' ? 62 : 50"
              :fill="o.kind === 'tree' ? '#19301f' : '#c7b299'" :opacity="o.active ? 0.96 : 0.4" />
            <text :x="o.x - 20" :y="o.y + 3" fill="#f2f5ec" font-size="12" opacity=".9">{{ o.label }}</text>
          </g>
          <g v-for="car in panel.cars" :key="car.id">
            <circle :cx="car.x" :cy="car.y" :r="13" :fill="car.color" stroke="#0d1b19" stroke-width="2.4" />
            <text :x="car.x" :y="car.y + 4.4" text-anchor="middle" font-size="10.5" font-weight="700" fill="#14201d">{{ car.no }}</text>
            <text :x="car.x" :y="car.y - 19" text-anchor="middle" font-size="11" fill="#f4f7ee">{{ car.name }}</text>
          </g>
          <g v-if="panel.ring" :transform="`translate(${panel.ring.x} ${panel.ring.y})`">
            <circle :r="panel.ring.r + 9" fill="none" stroke="#ffd098" stroke-width="2.4" stroke-dasharray="5 5" />
            <circle :r="7" fill="#ffd098" />
          </g>
        </g>
      </g>
      <line v-if="panels.length > 1" :x1="VIEW_W / 2" y1="0" :x2="VIEW_W / 2" :y2="VIEW_H" stroke="#0b1412" stroke-width="4" />
      <g v-if="panels.length > 1" font-size="10" fill="#e8f1e4">
        <text v-for="(panel, i) in panels" :key="'cap' + i" :x="panel.x + 7" y="14">{{ panel.caption }}</text>
      </g>
      <g font-size="10" fill="#cddccc">
        <text :x="VIEW_W - 7" :y="VIEW_H - 8" text-anchor="end">{{ time.toFixed(1) }}s</text>
      </g>
    </svg>
    <figcaption v-if="labelText">{{ labelText }}</figcaption>
  </figure>
</template>

<style scoped>
.monitor { margin: 0; display: grid; gap: 4px; }
svg { display: block; width: 100%; aspect-ratio: 410 / 216; border: 1px solid #4d6b62; border-radius: 6px; background: #0f1c1a; }
figcaption { font-size: 11px; color: #9fc2b2; }
</style>
