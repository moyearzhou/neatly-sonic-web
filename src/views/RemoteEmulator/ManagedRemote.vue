<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import JMuxer from 'jmuxer';
import { adbCommand, activeSessions, joinSocket, sessionChange } from './ManagedRemoteApi.mjs';

const props = defineProps({ deviceId: { type: Number, required: true }, session: { type: Object, required: true } });
const current = ref(props.session);
const video = ref(null);
const controller = ref(false);
const online = ref(false);
const error = ref('');
const busy = ref(false);
const command = ref('');
const publicKey = ref('');
const geometry = ref(null);
const takeOver = computed(() => current.value.canManage && current.value.id && !controller.value);
let controlId;
let socket;
let connection;
let decoder;
let origin;
let refreshTimer;

function close() {
  connection?.abort();
  if (socket) socket.onclose = null;
  socket?.close();
  socket = null;
  controller.value = false;
  online.value = false;
  decoder?.destroy();
  decoder = null;
}

async function refresh() {
  try {
    const records = await activeSessions(props.deviceId);
    const next = records.find(item => item.id === props.session.id);
    if (next) current.value = next;
    else { close(); error.value = '会话已结束'; }
  } catch (err) { error.value = err.message; }
}

async function join() {
  close();
  error.value = '';
  connection = new AbortController();
  const { signal } = connection;
  decoder = new JMuxer({ node: video.value, mode: 'video', flushingTime: 0, fps: 60 });
  try {
    const joined = await joinSocket(current.value.id, controlId, {
      frame: data => { if (!signal.aborted) decoder?.feed({ video: new Uint8Array(data) }); },
      message: message => {
        if (signal.aborted) return;
        if (message.msg === 'joined' || message.msg === 'roleChanged') {
          controller.value = message.controller;
          if (!message.controller) { command.value = ''; controlId = undefined; }
        }
        if (message.msg === 'size') geometry.value = [Number(message.width), Number(message.height)];
        if (message.msg === 'screenUnavailable') error.value = '设备画面暂不可用';
        if (message.msg === 'actionResult' && !message.ok) error.value = '设备未执行此操作';
      },
      closed: () => {
        if (!signal.aborted) { online.value = false; controller.value = false; command.value = ''; }
      },
    }, signal);
    if (!signal.aborted) { socket = joined; online.value = true; }
  } catch (err) { if (!signal.aborted) error.value = err.message; }
}

async function run(action) {
  busy.value = true;
  error.value = '';
  try { await action(); } catch (err) { error.value = err.message; } finally { busy.value = false; }
}

async function claim() {
  await run(async () => {
    const result = await sessionChange('takeover', { sessionId: current.value.id, revision: current.value.revision });
    current.value = { ...current.value, ...result };
    if (!result.controlId) return;
    controlId = result.controlId;
    await join();
  });
}

async function grant() {
  await run(async () => {
    command.value = '';
    const grantId = controlId;
    const endpoint = await sessionChange('adb', { sessionId: current.value.id, controlId, publicKey: publicKey.value.trim() });
    if (controller.value && controlId === grantId) command.value = adbCommand(endpoint);
  });
}

function send(action) {
  if (controller.value && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(action));
}

function point(event) {
  if (!geometry.value || !video.value.videoWidth) return null;
  const rect = video.value.getBoundingClientRect();
  const [w, h] = geometry.value;
  const scale = Math.min(rect.width / w, rect.height / h);
  const x = Math.floor((event.clientX - rect.left - (rect.width - w * scale) / 2) / scale);
  const y = Math.floor((event.clientY - rect.top - (rect.height - h * scale) / 2) / scale);
  return x >= 0 && y >= 0 && x < w && y < h ? { x, y } : null;
}

function pointerDown(event) { origin = point(event); }
function pointerUp(event) {
  const end = point(event);
  if (!end || !origin) return;
  const distance = Math.hypot(end.x - origin.x, end.y - origin.y);
  if (distance < 16) send({ type: 'tap', ...end });
  else send({ type: 'swipe', ...origin, endX: end.x, endY: end.y, durationMs: 250 });
  origin = null;
}

onMounted(() => { if (current.value.canView) join(); refreshTimer = setInterval(refresh, 5000); });
onBeforeUnmount(() => { clearInterval(refreshTimer); close(); });
</script>

<template>
  <section class="managed-view">
    <div class="managed-status">
      <strong>Android 远程会话</strong>
      <el-tag :type="controller ? 'success' : 'info'">{{ controller ? '正在操作' : online ? '只读监看' : '未连接' }}</el-tag>
      <span v-if="current.operator">操作者 {{ current.operator }}</span>
      <span v-if="current.expiresAt">到期 {{ new Date(current.expiresAt).toLocaleString() }}</span>
      <el-button v-if="takeOver" :loading="busy" type="primary" size="small" @click="claim">接管操作</el-button>
      <el-button v-if="!online && current.canView" size="small" @click="join">重新连接</el-button>
    </div>
    <el-alert v-if="current.waitingForTask" title="等待执行器确认任务已停止。确认后可再次接管。" type="warning" :closable="false" />
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <video v-if="current.canView" ref="video" class="managed-display" autoplay muted playsinline
      @pointerdown="pointerDown" @pointerup="pointerUp" @pointercancel="origin = null" />
    <p v-else>设备已占用</p>
    <div v-if="controller" class="managed-controls">
      <el-button size="small" @click="send({ type: 'key', keyCode: 4 })">返回</el-button>
      <el-button size="small" @click="send({ type: 'key', keyCode: 3 })">主页</el-button>
      <el-button size="small" @click="send({ type: 'key', keyCode: 187 })">最近任务</el-button>
      <el-input v-model="publicKey" size="small" placeholder="粘贴本机 adbkey.pub 的内容" />
      <el-button :disabled="!publicKey.trim()" :loading="busy" size="small" @click="grant">获取 ADB 命令</el-button>
      <el-input v-if="command" :model-value="command" readonly size="small" />
    </div>
  </section>
</template>

<style scoped>
.managed-view { padding: 20px; display: grid; gap: 14px; }
.managed-status, .managed-controls { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.managed-display { width: min(100%, 920px); height: min(67vh, 760px); margin: auto; background: #161b22; object-fit: contain; touch-action: none; }
.managed-controls .el-input { max-width: 360px; }
</style>
