<script setup>
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import axios from '../../http/axios';
import { frameAt, createFrameLoader } from '../../views/AuditReplay.mjs';
const props = defineProps({ device: Object, track: Object, time: Number });
const image = ref(''), displayed = ref(null), error = ref(''), pending = ref(false);
const current = computed(() => frameAt(props.track, props.time));
const loader = createFrameLoader({
  fetchFrame: id => axios.get(`/controller/audit/sessions/replay/frame/${id}`, { responseType: 'arraybuffer' }),
  show: (url, id) => { if (current.value.row?.id !== id) return; image.value = url; displayed.value = current.value.row; pending.value = false; },
  fail: err => { const status = err.response?.status; error.value = status === 410 ? '画面已过期或文件不可用' : status === 403 ? '无权查看画面' : status === 429 ? '归档解码繁忙，请重试' : '画面加载失败，请重试'; pending.value = false; image.value = ''; displayed.value = null; },
});
const load = () => {
  // Hold the previous decoded sample during a valid-frame load; gaps must still be blank.
  if (!current.value.row) { image.value = ''; displayed.value = null; }
  error.value = '';
  pending.value = !!current.value.row; loader.request(current.value.row?.id || null);
};
watch(() => current.value.row?.id, load, { immediate: true });
onBeforeUnmount(() => loader.dispose());
</script>
<template><section class="replay-tile">
  <header><strong>{{ device.target }}</strong><span>{{ displayed?.storage_state === 'ARCHIVED' ? '归档画面（有损）' : '采样截图' }}</span></header>
  <div class="surface" v-loading="pending && !image">
    <img v-if="image" :src="image" :alt="device.target + '审计采样画面'" />
    <div v-else class="empty">{{ error || current.reason || '正在加载画面' }}<el-button v-if="error" type="text" @click="load">重试</el-button></div>
    <span v-if="pending && image" class="updating">正在加载所选时刻，暂留上一张采样</span>
  </div>
  <footer v-if="displayed">采集：{{ new Date(displayed.time).toISOString() }} · 第 {{ displayed.frame_sequence }} 帧 · {{ time >= displayed.time ? '早于' : '晚于' }}当前 {{ (Math.abs(time - displayed.time) / 1000).toFixed(1) }} 秒</footer>
  <footer v-else>{{ current.reason }}</footer>
</section></template>
<style scoped>
.replay-tile { border:1px solid #dcdfe6; border-radius:8px; overflow:hidden; background:#fff; min-width:0; }
header { display:flex; justify-content:space-between; gap:12px; padding:12px; } header span, footer { font-size:12px; color:#606266; }
.surface { position:relative; background:#171b22; height: min(55vh, 580px); display:flex; align-items:center; justify-content:center; } img { max-width:100%; max-height:100%; object-fit:contain; } .empty { color:#dcdfe6; text-align:center; padding:20px; } .updating { position:absolute; bottom:8px; padding:4px 8px; background:#171b22d9; color:#fff; font-size:12px; } footer { padding:10px; overflow-wrap:anywhere; }
</style>
