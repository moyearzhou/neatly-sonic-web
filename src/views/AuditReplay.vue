<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from '../http/axios';
import ReplayTile from '../components/audit/ReplayTile.vue';
import { auditTime, loadReplayIndex, adjacentTime } from './AuditReplay.mjs';
import { loadReplayEvents, actionNames, resultNames, eventSummary } from './AuditReplayEvents.mjs';
const route = useRoute(), router = useRouter();
const detail = ref(null), tracks = ref({}), selected = ref([]), loading = ref(false), error = ref('');
const showGestures = ref(true);
const events = ref([]), logError = ref('');
const logs = computed(() => events.value.filter(event => Math.abs(auditTime(event.createdAt) - time.value) <= 5000 && activeDevices.value.some(device => device.id === event.deviceSessionId)).sort((a, b) => Math.abs(auditTime(a.createdAt) - time.value) - Math.abs(auditTime(b.createdAt) - time.value)).slice(0, 50));
const time = ref(0), playing = ref(false), speed = ref(1), logsLoading = ref(false);
let revision = 0, timer, lastTick = 0, logRevision = 0;
const devices = computed(() => detail.value?.devices || []);
const activeDevices = computed(() => devices.value.filter(d => selected.value.includes(d.id)));
const bounds = computed(() => {
  const rows = Object.values(tracks.value).flatMap(t => t.rows);
  const start = auditTime(detail.value?.session.started_at);
  const end = auditTime(detail.value?.session.ended_at);
  const first = rows.length ? rows.reduce((n, r) => Math.min(n, r.time), Infinity) : start;
  const last = rows.length ? rows.reduce((n, r) => Math.max(n, r.time), -Infinity) : start;
  return { start: Math.min(start || first, first), end: Math.max(Number.isFinite(end) ? end : last, last, first + 1) };
});
const elapsed = computed(() => Math.max(0, time.value - bounds.value.start));
const duration = computed(() => Math.max(1, bounds.value.end - bounds.value.start));
const format = value => Number.isFinite(value) ? new Date(value).toISOString().replace('T', ' ').replace('Z', ' UTC') : '—';
const seek = offset => { playing.value = false; time.value = bounds.value.start + Number(offset); };
const step = direction => { playing.value = false; time.value = adjacentTime(activeDevices.value.map(d => tracks.value[d.id]), time.value, direction); };
const toggle = () => { if (time.value >= bounds.value.end) time.value = bounds.value.start; lastTick = performance.now(); playing.value = !playing.value; };
watch(speed, () => { lastTick = performance.now(); });
const load = async () => {
  const current = ++revision; logRevision++; logsLoading.value = false; logError.value = ''; playing.value = false; loading.value = true; error.value = ''; tracks.value = {}; detail.value = null; events.value = [];
  try {
    const r = await axios.get('/controller/audit/sessions/detail', { params: { id: route.query.id } });
    if (current !== revision) return;
    if (r.code !== 2000) throw new Error('无法读取会话或没有权限');
    detail.value = r.data;
    // Current dimensions are only a fallback for legacy sessions without a geometry snapshot.
    for (const d of r.data.devices) {
      const metadata = await axios.get('/controller/devices', { params: { id: d.device_id } }).catch(() => null);
      if (current !== revision) return;
      if (metadata?.code === 2000) d.replayDevice = { platform: metadata.data.platform, size: metadata.data.size };
    }
    const result = {};
    // Load indexes sequentially to avoid flooding the API for a group with many devices.
    for (const d of r.data.devices) {
      const track = await loadReplayIndex(params => axios.get('/controller/audit/sessions/replay/index', { params }), d.id, () => current === revision);
      if (current !== revision) return; result[d.id] = track;
    }
    tracks.value = result;
    selected.value = r.data.devices.map(d => d.id);
    time.value = bounds.value.start;
    loadLogs();
  } catch (e) { if (current === revision) error.value = e.message || '重放加载失败'; }
  finally { if (current === revision) loading.value = false; }
};
const loadLogs = async () => {
  const current = ++logRevision; logsLoading.value = true; logError.value = '';
  try {
    const result = await loadReplayEvents(params => axios.get('/controller/audit/list', { params }), route.query.id, () => current === logRevision);
    if (current === logRevision) events.value = result;
  } catch (e) { if (current === logRevision) logError.value = e.message || '操作日志加载失败'; }
  finally { if (current === logRevision) logsLoading.value = false; }
};
watch(() => route.query.id, load);
onMounted(() => { load(); timer = setInterval(() => {
  const now = performance.now();
  if (playing.value) { time.value = Math.min(bounds.value.end, time.value + (now - lastTick) * speed.value); if (time.value >= bounds.value.end) playing.value = false; }
  lastTick = now;
}, 100); });
onBeforeUnmount(() => { revision++; logRevision++; clearInterval(timer); });
</script>
<template><el-card v-loading="loading">
  <template #header><div class="heading"><strong>会话重放</strong><div><el-button @click="router.push({ path: '/Setting/AuditSessions', query: { id: route.query.id } })">返回会话</el-button><el-button @click="load">刷新快照</el-button></div></div></template>
  <el-alert v-if="error" :title="error" type="error" :closable="false" />
  <el-alert title="按原始采样时间重放；这不是连续录像。空白表示尚无采样、较长缺口或画面过期；归档为有损画面。进行中会话通过“刷新快照”获取新增样本。" type="info" :closable="false" />
  <template v-if="detail && !loading">
    <p>{{ detail.session.actor }} · {{ detail.session.mode === 'MULTI' ? '同屏会话' : '单设备会话' }} · {{ format(bounds.start) }} ～ {{ format(bounds.end) }}</p>
    <el-checkbox-group v-model="selected"><el-checkbox v-for="d in devices" :key="d.id" :label="d.id">{{ d.target }}（{{ tracks[d.id]?.rows.length || 0 }} 帧）</el-checkbox></el-checkbox-group>
    <div class="controls"><el-button :disabled="!selected.length" @click="toggle">{{ playing ? '暂停' : '播放' }}</el-button><el-button :disabled="!selected.length" @click="step(-1)">上一帧</el-button><el-button :disabled="!selected.length" @click="step(1)">下一帧</el-button>
      <label>倍速 <el-select v-model="speed" style="width:95px"><el-option v-for="s in [0.5, 1, 2, 4, 8]" :key="s" :label="`${s}×`" :value="s" /></el-select></label><el-switch v-model="showGestures" active-text="显示操作轨迹" aria-label="显示操作轨迹" /><strong>{{ format(time) }}</strong></div>
    <el-slider :model-value="elapsed" :max="duration" :step="100" :show-tooltip="false" @input="seek" @change="seek" />
    <div class="grid"><ReplayTile v-for="d in activeDevices" :key="d.id" :device="d" :track="tracks[d.id]" :time="time" :events="events" :show-gestures="showGestures" /></div>
    <el-empty v-if="!activeDevices.length" description="没有可播放的设备采样，请选择设备或刷新快照" />
    <div class="heading log-heading"><strong>操作日志 · 随回放时间同步（前后 5 秒，最多 50 条）</strong><el-button :loading="logsLoading" @click="loadLogs">刷新日志</el-button></div>
    <el-alert v-if="logError" :title="logError" type="error" :closable="false" />
    <el-table :data="logs" :empty-text="logsLoading ? '正在读取操作日志' : '当前时刻附近无操作日志'"><el-table-column prop="createdAt" label="时间 (UTC)" min-width="180" /><el-table-column prop="target" label="设备" min-width="180" /><el-table-column label="动作" min-width="110"><template #default="{ row }">{{ actionNames[row.action] || row.action }}</template></el-table-column><el-table-column label="操作内容" min-width="230"><template #default="{ row }">{{ eventSummary(row) }}</template></el-table-column><el-table-column label="结果" width="90"><template #default="{ row }">{{ resultNames[row.result] || row.result }}</template></el-table-column><el-table-column label="定位"><template #default="{ row }"><el-button type="text" @click="seek(Math.max(0, Math.min(duration, auditTime(row.createdAt) - bounds.start)))">定位到此时</el-button></template></el-table-column></el-table>
    <p class="note">共 {{ events.length }} 条会话操作日志，列表随回放时间自动更新。“已受理”不代表设备执行成功；操作时间为服务端记录时间。历史轨迹按设备尺寸估算，滑动连线表示起终点。</p>
  </template>
</el-card></template>
<style scoped>.heading { display:flex; align-items:center; justify-content:space-between; gap:16px; }.controls { display:flex; align-items:center; flex-wrap:wrap; gap:12px; margin-top:20px; }.grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; }.log-heading { margin-top:24px; }.note { color:#606266; font-size:13px; }</style>
