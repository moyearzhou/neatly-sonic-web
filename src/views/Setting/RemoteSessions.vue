<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import http from '@/http/axios';
import { activeSessions, sessionChange } from '../RemoteEmulator/ManagedRemoteApi.mjs';

const router = useRouter();
const devices = ref([]);
const records = ref([]);
const deviceId = ref(null);
const durationMinutes = ref(480);
const busy = ref(false);
const error = ref('');
const available = computed(() => devices.value.filter(device => device.status === 'ONLINE'
  && !records.value.some(record => record.deviceId === device.id)));
const deviceName = id => devices.value.find(device => device.id === id)?.name || `设备 ${id}`;
const showTime = time => time ? new Date(time).toLocaleString() : '—';
const states = { ACTIVE: '使用中', STARTING: '分配中', TAKING_OVER: '接管处理中', ENDING: '断开中', OCCUPIED: '已占用' };
let timer;

async function refresh() {
  records.value = await activeSessions();
}

async function run(operation) {
  busy.value = true;
  error.value = '';
  try {
    await operation();
    await refresh();
  } catch (err) { error.value = err.message; }
  finally { busy.value = false; }
}

function start() {
  run(async () => {
    const record = await sessionChange('', { deviceId: deviceId.value, durationMinutes: durationMinutes.value });
    deviceId.value = null;
    await router.push({
      path: `/AndroidRemote/${record.deviceId}`,
      state: { newMstSession: { id: record.id, revision: record.revision } },
    });
  });
}

function renew(record) {
  run(() => sessionChange('renew', { sessionId: record.id, durationMinutes: durationMinutes.value }));
}

function end(record) {
  if (window.confirm(`中断 ${deviceName(record.deviceId)} 的远控和 ADB 连接？`)) {
    run(() => sessionChange('end', { sessionId: record.id }));
  }
}

onMounted(async () => {
  try {
    await refresh();
    const response = await http.get('/controller/devices/listAll', { params: { platform: 1 } });
    if (response.code === 2000) devices.value = response.data;
    timer = setInterval(() => { if (!busy.value) refresh().catch(err => { error.value = err.message; }); }, 5000);
  } catch (err) {
    error.value = err.message;
  }
});
onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <main class="remote-sessions">
    <h2>远程会话</h2>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-form inline class="session-form" @submit.prevent="start">
      <el-form-item label="Android 真机">
        <el-select v-model="deviceId" placeholder="选择可用设备" filterable>
          <el-option v-for="device in available" :key="device.id" :value="device.id" :label="device.name || device.udId" />
        </el-select>
      </el-form-item>
      <el-form-item label="时长（分钟）">
        <el-input-number v-model="durationMinutes" :min="5" :max="1440" :precision="0" />
      </el-form-item>
      <el-button :disabled="!deviceId" :loading="busy" native-type="submit" type="primary">开始远控</el-button>
    </el-form>
    <el-table :data="records" empty-text="没有活动的远程会话">
      <el-table-column label="设备" min-width="160">
        <template #default="{row}">{{ deviceName(row.deviceId) }}</template>
      </el-table-column>
      <el-table-column label="操作者" prop="operator" min-width="110" />
      <el-table-column label="状态" min-width="105">
        <template #default="{row}">{{ states[row.state] || row.state }}</template>
      </el-table-column>
      <el-table-column label="到期时间" min-width="160">
        <template #default="{row}">{{ showTime(row.expiresAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" min-width="250">
        <template #default="{row}">
          <router-link v-if="row.canView" :to="`/AndroidRemote/${row.deviceId}`"><el-button size="small" type="text">打开会话</el-button></router-link>
          <el-button v-if="row.canManage && row.state === 'ACTIVE'" size="small" type="text" :disabled="busy" @click="renew(row)">续期</el-button>
          <el-button v-if="row.canManage && row.state !== 'ENDING'" size="small" type="text" :disabled="busy" @click="end(row)">中断</el-button>
          <router-link v-if="row.canManage" :to="{path: '/Setting/Audit/DEVICE', query: {sessionId: row.id}}"><el-button size="small" type="text">审计</el-button></router-link>
        </template>
      </el-table-column>
    </el-table>
  </main>
</template>

<style scoped>
.remote-sessions { margin: 24px; }
.session-form { margin-top: 18px; }
</style>
