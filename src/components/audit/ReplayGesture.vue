<script setup>
import { computed } from 'vue';
import { gestureAt, gestureOverlay, replayCoordinateSpace, actionNames } from '../../views/AuditReplayEvents.mjs';
const props = defineProps({ events: { type: Array, default: () => [] }, device: Object, time: Number, image: Object, surface: Object });
const gesture = computed(() => gestureAt(props.events, props.device.id, props.time));
const diagram = computed(() => gesture.value && gestureOverlay(gesture.value, props.time, replayCoordinateSpace(props.device, props.image.width, props.image.height), props.image, props.surface));
</script>
<template><svg v-if="diagram" class="gesture-overlay" :viewBox="`0 0 ${surface.width} ${surface.height}`" role="img" :aria-label="actionNames[gesture.event.action] + '操作轨迹'">
  <template v-if="gesture.event.action === 'TOUCH_SWIPE'">
    <line :x1="diagram.a[0]" :y1="diagram.a[1]" :x2="diagram.b[0]" :y2="diagram.b[1]" stroke="#ffb340" stroke-opacity="0.85" stroke-width="3" stroke-linecap="round" />
    <circle :cx="diagram.a[0]" :cy="diagram.a[1]" r="5" fill="#fff" stroke="#ff9d16" stroke-width="2" />
  </template>
  <circle :cx="diagram.cursor[0]" :cy="diagram.cursor[1]" r="13" fill="#ffb340" fill-opacity="0.25" stroke="#fff" stroke-width="2" />
  <circle :cx="diagram.cursor[0]" :cy="diagram.cursor[1]" r="6" fill="#ff9d16" stroke="#fff" stroke-width="1.5" />
</svg></template>
<style scoped>.gesture-overlay { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:hidden; }</style>
