<script setup>
import { computed } from 'vue';
import { latencyTone } from '@/views/RemoteEmulator/RemoteLatency.mjs';
const props = defineProps({ milliseconds: Number, enabled: Boolean, placeholder: Boolean });
const tone = computed(() => latencyTone(props.milliseconds));
</script>
<template>
  <span v-if="enabled && (milliseconds != null || placeholder)" class="remote-latency-badge" :class="milliseconds == null ? 'pending' : tone">{{ milliseconds == null ? '—' : milliseconds }} ms</span>
</template>
<style>
.remote-screen-stage { position: relative; }
.remote-latency-badge { position: absolute; right: 8px; bottom: 8px; z-index: 12; pointer-events: none; user-select: none; padding: 3px 7px; border-radius: 5px; background: #000b; font: 600 12px/1.4 system-ui, sans-serif; white-space: nowrap; }
.remote-latency-badge.good { color: #4ade80; }
.remote-latency-badge.fair { color: #facc15; }
.remote-latency-badge.poor { color: #f87171; }
.remote-latency-badge.pending { color: #d1d5db; }
</style>
