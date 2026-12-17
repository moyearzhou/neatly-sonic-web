<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import useClipboard from 'vue-clipboard3';
import RemoteReservationPanel from './RemoteReservationPanel.vue';
import { activeSessions, adbCommand, listAdbRegistrations, sessionChange, sessionDevices } from '../RemoteEmulator/ManagedRemoteApi.mjs';

const router = useRouter();
const route = useRoute();
const { toClipboard } = useClipboard();
const devices = ref([]);
const records = ref([]);
const deviceId = ref(null);
const durationMinutes = ref(480);
const busy = ref(false);
const error = ref('');
const adbOpen = ref(false);
const adbBusy = ref(false);
const adbError = ref('');
const adbAddress = ref('');
const pairOpen = ref(false);
const pairBusy = ref(false);
const pairError = ref('');
const pairCode = ref(null);
const registrations = ref([]);
const pairScript = new URL(`${import.meta.env.BASE_URL}mst-adb-pair.py`, location.origin).href;
const shellQuote = value => `'${value.replaceAll("'", "'\\''")}'`;
const pairCommand = `curl -fsS ${shellQuote(pairScript)} -o mst-adb-pair.py && python3 mst-adb-pair.py --server ${shellQuote(location.origin)}`;
const selectable = computed(() => devices.value.filter(device => {
  const record = records.value.find(item => item.deviceId === device.id);
  return record ? record.canCopyAdb : device.status === 'ONLINE';
}));
const deviceName = id => devices.value.find(device => device.id === id)?.name || `设备 ${id}`;
const showTime = time => time ? new Date(time).toLocaleString() : '—';
const states = { ACTIVE: '使用中', STARTING: '分配中', TAKING_OVER: '接管处理中', ENDING: '断开中', OCCUPIED: '已占用' };
let timer;
const pageRequests = new AbortController();
const { signal } = pageRequests;
const showRefreshError = err => { if (!signal.aborted) error.value = err.message; };

async function refresh() {
  if (signal.aborted) return;
  const result = await activeSessions(undefined, signal);
  if (!signal.aborted) records.value = result;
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
    const record = records.value.find(item => item.deviceId === deviceId.value && item.canCopyAdb)
      || await sessionChange('', { deviceId: deviceId.value, durationMinutes: durationMinutes.value });
    deviceId.value = null;
    await router.push({
      path: `/AndroidRemote/${record.deviceId}`,
      state: { newMstSession: { id: record.id, revision: record.revision } },
    });
  });
}

async function openAdb(record) {
  if (adbBusy.value) return;
  adbBusy.value = true;
  adbError.value = '';
  adbAddress.value = '';
  try {
    registrations.value = await listAdbRegistrations();
    if (!registrations.value.some(item => !item.revoking)) {
      await openPair(true);
      return;
    }
    record ||= records.value.find(item => item.deviceId === deviceId.value && item.canCopyAdb);
    record ||= await sessionChange('', { deviceId: deviceId.value, durationMinutes: durationMinutes.value });
    const endpoint = await sessionChange('adb-operator', { sessionId: record.id, revision: record.revision });
    adbAddress.value = adbCommand(endpoint);
    if (!adbAddress.value) throw new Error('未获取到 ADB 连接地址');
    try { await toClipboard(adbAddress.value); ElMessage.success('已复制 ADB 命令'); }
    catch { adbOpen.value = true; }
  } catch (err) {
    adbError.value = err.message;
    adbOpen.value = true;
  } finally {
    adbBusy.value = false;
    refresh().catch(showRefreshError);
  }
}

async function openPair(generate = false) {
  pairOpen.value = true;
  pairCode.value = null;
  pairError.value = '';
  try { registrations.value = await listAdbRegistrations(); }
  catch (err) { pairError.value = err.message; return; }
  if (generate) await generatePairCode();
}

async function generatePairCode() {
  if (pairBusy.value) return;
  pairBusy.value = true;
  pairError.value = '';
  try { pairCode.value = await sessionChange('adb-registration-code', {}); }
  catch (err) { pairError.value = err.message; }
  finally { pairBusy.value = false; }
}

async function revokeRegistration(registration) {
  if (pairBusy.value || !window.confirm(`删除「${registration.name}」的 ADB 登记？`)) return;
  pairBusy.value = true;
  pairError.value = '';
  try {
    const result = await sessionChange('adb-registration-revoke', { id: registration.id });
    registrations.value = await listAdbRegistrations();
    if (!result.complete) pairError.value = '已禁止新授权，等待 Agent 确认关闭已有连接。请稍后重试。';
  } catch (err) { pairError.value = err.message; }
  finally { pairBusy.value = false; }
}

async function copyText(value) {
  try { await toClipboard(value); ElMessage.success('已复制'); }
  catch { ElMessage.info('请选中文字手动复制'); }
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
  if (route.query.registerAdb === '1') await openPair(false);
  try {
    await refresh();
    if (signal.aborted) return;
    const result = await sessionDevices(signal);
    if (signal.aborted) return;
    devices.value = result;
    timer = setInterval(() => { if (!busy.value) refresh().catch(showRefreshError); }, 5000);
  } catch (err) {
    showRefreshError(err);
  }
});
onBeforeUnmount(() => {
  pageRequests.abort();
  clearInterval(timer);
});
</script>

<template>
  <main class="remote-sessions">
    <h2>远程会话</h2>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-form inline class="session-form" @submit.prevent="start">
      <el-form-item label="Android 真机">
        <el-select v-model="deviceId" placeholder="选择可用设备" filterable>
          <el-option v-for="device in selectable" :key="device.id" :value="device.id" :label="device.name || device.udId" />
        </el-select>
      </el-form-item>
      <el-form-item label="时长（分钟）">
        <el-input-number v-model="durationMinutes" :min="5" :max="1440" :precision="0" />
      </el-form-item>
      <el-button :disabled="!deviceId" :loading="busy" native-type="submit" type="primary">开始远控</el-button>
      <el-button :disabled="!deviceId || busy" :loading="adbBusy" type="primary" plain @click="openAdb()">复制 ADB 命令</el-button>
      <el-button @click="openPair(false)">登记 ADB 客户端</el-button>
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
      <el-table-column label="操作" min-width="335">
        <template #default="{row}">
          <el-button v-if="row.canCopyAdb" size="small" type="text" :disabled="busy" @click="openAdb(row)">复制 ADB 命令</el-button>
          <router-link v-if="row.canView" :to="`/AndroidRemote/${row.deviceId}`"><el-button size="small" type="text">打开会话</el-button></router-link>
          <el-button v-if="row.canManage && row.state === 'ACTIVE'" size="small" type="text" :disabled="busy" @click="renew(row)">续期</el-button>
          <el-button v-if="row.canManage && row.state !== 'ENDING'" size="small" type="text" :disabled="busy" @click="end(row)">中断</el-button>
          <router-link v-if="row.canManage" :to="{path: '/Setting/Audit/DEVICE', query: {sessionId: row.id}}"><el-button size="small" type="text">审计</el-button></router-link>
        </template>
      </el-table-column>
    </el-table>
    <RemoteReservationPanel :duration-minutes="durationMinutes" />
    <el-dialog v-model="adbOpen" title="远程 ADB">
      <el-alert v-if="adbError" :title="adbError" type="error" :closable="false" />
      <el-input v-if="adbAddress" :model-value="adbAddress" readonly />
      <template v-if="adbAddress" #footer>
        <el-button type="primary" @click="copyText(adbAddress)">复制 ADB 命令</el-button>
      </template>
    </el-dialog>
    <el-dialog v-model="pairOpen" title="登记 ADB 客户端">
      <el-alert v-if="pairError" :title="pairError" type="error" :closable="false" />
      <p>每台电脑或云端执行器只需登记一次。请在运行 ADB 的那台机器执行登记命令。</p>
      <el-button type="primary" :loading="pairBusy" @click="generatePairCode">生成一次性登记码</el-button>
      <template v-if="pairCode">
        <p>登记码有效至 {{ showTime(pairCode.expiresAt) }}。</p>
        <el-input :model-value="pairCode.code" readonly>
          <template #append><el-button @click="copyText(pairCode.code)">复制登记码</el-button></template>
        </el-input>
        <p>在终端执行，按提示输入登记码。也可以下载脚本后单独运行。</p>
        <el-input :model-value="pairCommand" readonly>
          <template #append><el-button @click="copyText(pairCommand)">复制登记命令</el-button></template>
        </el-input>
        <p><a :href="pairScript" download>下载登记脚本</a></p>
      </template>
      <el-table v-if="registrations.length" :data="registrations" size="small">
        <el-table-column prop="name" label="已登记客户端" />
        <el-table-column label="操作" width="110">
          <template #default="{ row }">
            <el-button size="small" type="text" :disabled="pairBusy" @click="revokeRegistration(row)">
              {{ row.revoking ? '重试撤销' : '删除登记' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-dialog>
  </main>
</template>

<style scoped>
.remote-sessions { margin: 24px; }
.session-form { margin-top: 18px; }
</style>
