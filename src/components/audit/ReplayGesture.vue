<script setup>
import { computed } from 'vue';
import { gestureAt, gestureDiagram, actionNames, eventSummary } from '../../views/AuditReplayEvents.mjs';
const props = defineProps({ events: { type: Array, default: () => [] }, child: String, time: Number });
const gesture = computed(() => gestureAt(props.events, props.child, props.time));
const diagram = computed(() => gesture.value && gestureDiagram(gesture.value, props.time));
</script>
<template><div class="gesture-panel">
  <template v-if="gesture">
    <div class="gesture-copy"><strong>{{ actionNames[gesture.event.action] }} · {{ gesture.event.result === 'SUCCESS' ? '成功' : '已受理' }}</strong><span>{{ eventSummary(gesture.event) }}</span></div>
    <svg viewBox="0 0 200 130" role="img" :aria-label="actionNames[gesture.event.action] + '起终点示意'">
      <template v-if="gesture.event.action === 'TOUCH_SWIPE'">
        <line :x1="diagram.a[0]" :y1="diagram.a[1]" :x2="diagram.b[0]" :y2="diagram.b[1]" stroke="#409eff" stroke-width="3" />
        <circle :cx="diagram.b[0]" :cy="diagram.b[1]" r="5" fill="#409eff" /><text :x="diagram.b[0] + 9" :y="diagram.b[1] + 4">终</text>
      </template>
      <circle :cx="diagram.a[0]" :cy="diagram.a[1]" r="10" fill="none" stroke="#e6a23c" stroke-width="3" />
      <circle :cx="diagram.cursor[0]" :cy="diagram.cursor[1]" r="6" fill="#e6a23c" />
      <text :x="diagram.a[0] - 24" :y="diagram.a[1] + 4">起</text>
    </svg>
  </template>
  <span v-else class="idle">当前无点击或滑动操作</span>
  <small>手势示意 · 历史记录无坐标尺寸，仅展示起终点与方向</small>
</div></template>
<style scoped>
.gesture-panel { height:138px; box-sizing:border-box; border-top:1px solid #ebeef5; padding:10px 12px; display:flex; align-items:center; gap:8px; position:relative; padding-bottom:27px; }
.gesture-copy { display:flex; flex:1; min-width:0; flex-direction:column; gap:8px; font-size:13px; overflow-wrap:anywhere; }.gesture-copy span,.idle,small { color:#606266; }.idle { font-size:13px; } svg { width:125px; height:90px; flex-shrink:0; } text { font-size:13px; fill:#606266; } small { position:absolute; bottom:9px; left:12px; right:12px; font-size:11px; }
</style>
