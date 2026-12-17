<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import http from '@/http/axios';

const props = defineProps({ durationMinutes: Number });
const router = useRouter();
const service = '/controller/remote-sessions';
const ready = ref(false);
const expanded = ref(false);
const pools = ref([]);
const devices = ref([]);
const pool = ref('');
const version = ref('');
const manufacturer = ref('');
const plan = ref(null);
const error = ref('');
const saving = ref(false);
const page = http.CancelToken.source();
let disposed = false;
let pendingReference = null;
let timer;
let searchVersion = 0;

async function request(action, data, params) {
  try {
    const response = await http.request({
      method: data ? 'POST' : 'GET', url: `${service}/${action}`, data, params,
      cancelToken: page.token, managedSessionRead: true,
    });
    if (response.data.code !== 2000) throw new Error(response.data.reason || response.data.message || '请求未完成');
    return response.data.data;
  } catch (err) {
    if (err.response?.data?.reason) throw new Error(err.response.data.reason);
    throw err;
  }
}

async function search() {
  const current = ++searchVersion;
  try {
    const rows = await request('pool-devices', null, {
      pool: pool.value || undefined, version: version.value || undefined, manufacturer: manufacturer.value || undefined,
    });
    if (current === searchVersion) devices.value = rows;
  } catch (err) { if (!disposed && current === searchVersion) error.value = err.message; }
}

async function toggle() {
  expanded.value = !expanded.value;
  if (expanded.value) await search();
}

async function run(operation) {
  if (saving.value) return;
  saving.value = true;
  error.value = '';
  try { await operation(); }
  catch (err) { if (!disposed) error.value = err.message; }
  finally { saving.value = false; }
}

function reserve(deviceId) {
  return run(async () => {
    if (!pendingReference || pendingReference.deviceId !== deviceId) pendingReference = { deviceId, id: crypto.randomUUID() };
    plan.value = await request('reservations', { deviceId, reserveRef: pendingReference.id });
    pendingReference = null;
  });
}

function cancel() {
  return run(async () => {
    await request('reservations/cancel', { reserveRef: plan.value.reservation.reserveRef });
    plan.value = null;
    await search();
  });
}

function confirm() {
  return run(async () => {
    const lease = await request('reservations/start', { reserveRef: plan.value.reservation.reserveRef, durationMinutes: props.durationMinutes });
    if (lease.state !== 'ACTIVE') throw new Error('设备尚未确认占用，请刷新后重试');
    await router.push({ path: `/AndroidRemote/${lease.deviceId}`, state: { newMstSession: { id: lease.id, revision: lease.revision } } });
  });
}

onMounted(async () => {
  try {
    pools.value = await request('device-pools');
    if (disposed) return;
    ready.value = true;
    timer = setInterval(async () => {
      const reserveRef = plan.value?.reservation.reserveRef;
      if (!reserveRef || saving.value || disposed) return;
      try {
        const latest = await request('reservations', null, { reserveRef });
        if (plan.value?.reservation.reserveRef === reserveRef && !saving.value) plan.value = latest;
      } catch (err) { if (!disposed) error.value = err.message; }
    }, 4000);
  } catch { /* A Hub without scheduling still serves the existing session list. */ }
});
onBeforeUnmount(() => { disposed = true; page.cancel(); clearInterval(timer); });

const time = value => value ? new Date(value).toLocaleTimeString() : '—';
const states = { QUEUED: '排队中', HELD: '轮到你了', ACTIVE: '已占用', EXPIRED: '已过期', CANCELLED: '已取消', RELEASED: '已释放' };
</script>

<template>
  <section v-if="ready" class="reservation-panel">
    <el-button @click="toggle">{{ expanded ? '收起设备池' : '设备池与预留' }}</el-button>
    <template v-if="expanded">
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <div v-if="plan" class="reservation-status" aria-live="polite">
        <strong>{{ states[plan.reservation.state] || plan.reservation.state }}</strong>
        <span v-if="plan.position">排位 {{ plan.position }}，预计可用 {{ time(plan.estimatedAvailableAt) }}</span>
        <span v-if="plan.reservation.holdUntil">保留至 {{ time(plan.reservation.holdUntil) }}</span>
        <el-button v-if="['HELD', 'ACTIVE'].includes(plan.reservation.state)" type="primary" :loading="saving" @click="confirm">进入远控</el-button>
        <el-button v-if="['QUEUED', 'HELD'].includes(plan.reservation.state)" :disabled="saving" @click="cancel">取消预留</el-button>
        <el-button v-if="['EXPIRED', 'CANCELLED', 'RELEASED'].includes(plan.reservation.state)" @click="plan = null">关闭</el-button>
      </div>
      <div class="reservation-filters">
        <el-select v-model="pool" clearable placeholder="全部设备池">
          <el-option v-for="entry in pools" :key="entry.name" :label="entry.name" :value="entry.name" />
        </el-select>
        <el-input v-model="version" clearable placeholder="Android 版本" @keyup.enter="search" />
        <el-input v-model="manufacturer" clearable placeholder="厂商" @keyup.enter="search" />
        <el-button @click="search">筛选</el-button>
      </div>
      <el-table :data="devices" size="small">
        <el-table-column prop="device.name" label="设备" />
        <el-table-column prop="device.version" label="系统版本" />
        <el-table-column prop="device.site" label="地点" />
        <el-table-column prop="occupancy.operator" label="占用人" />
        <el-table-column label="占用到期"><template #default="{ row }">{{ time(row.occupancy.expiresAt) }}</template></el-table-column>
        <el-table-column prop="occupancy.queued" label="排队人数" />
        <el-table-column label="操作">
          <template #default="{ row }"><el-button :disabled="Boolean(plan) || saving" @click="reserve(row.device.id)">预留</el-button></template>
        </el-table-column>
      </el-table>
    </template>
  </section>
</template>

<style scoped>
.reservation-panel { margin: 12px 0; }
.reservation-status, .reservation-filters { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin: 12px 0; }
.reservation-filters .el-input, .reservation-filters .el-select { width: 150px; }
</style>
