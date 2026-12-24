<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import JMuxer from 'jmuxer';
import H264Decoder from './H264Decoder';
import { CanvasVideo, hasPicture } from './Scrcpy/CanvasVideo.mjs';
import { LiveVideo } from './Scrcpy/LiveVideo.mjs';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import useClipboard from 'vue-clipboard3';
import { createRemoteTrace } from './AgentEndpoint.mjs';
import { adbCommand, activeSessions, joinSocket, sessionChange } from './ManagedRemoteApi.mjs';

const props = defineProps({ deviceId: { type: Number, required: true }, session: { type: Object, required: true } });
const current = ref(props.session);
const video = ref(null);
const controller = ref(false);
const useCanvas = typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function';
const screen = ref('disconnected');
const screenError = ref('');
const statusLabel = computed(() => {
  if (controller.value) return '正在操作';
  if (screen.value === 'connecting') return '正在连接';
  if (screen.value === 'disconnected') return '未连接';
  return screen.value === 'playing' ? '只读监看' : '只读';
});
const canRetry = computed(() => current.value.canView && ['unavailable', 'disconnected'].includes(screen.value));
const error = ref('');
const busy = ref(false);
const command = ref('');
const ended = ref(false);
const { toClipboard } = useClipboard();
const router = useRouter();
const geometry = ref(null);
const takeOver = computed(() => current.value.canManage && current.value.id && !controller.value);
let controlId;
let socket;
let connection;
let decoder;
let playback;
let firstFrameTimer;
let origin;
let refreshTimer;
let mounted = false;
const pageRequests = new AbortController();

function resetScreen(state, message = '') {
  playback?.abort();
  clearTimeout(firstFrameTimer);
  decoder?.destroy();
  decoder = null;
  geometry.value = null;
  origin = null;
  screen.value = state;
  screenError.value = message;
}

function msePlayer(node, signal, presented, failed) {
  // JMuxer discards data before MediaSource opens. A short flush interval also
  // commits a lone IDR queued behind the initialization segment on a static screen.
  let pending = [];
  let bytes = 0;
  const muxer = new JMuxer({
    node, mode: 'video', flushingTime: 16, fps: 60, onError: failed,
    onReady() {
      if (signal.aborted || !pending) return;
      const packets = pending;
      pending = null;
      try {
        for (const packet of packets) if (!signal.aborted) live.feed(packet);
      } catch { failed(); }
    },
  });
  const live = new LiveVideo(muxer, presented);
  node.addEventListener('loadeddata', presented, { once: true, signal });
  node.addEventListener('error', failed, { signal });
  return {
    feed(packet) {
      const unit = hasPicture(packet.bytes) ? packet : { bytes: packet.bytes };
      if (!pending) return live.feed(unit);
      bytes += unit.bytes.length;
      if (bytes > 8 * 1024 * 1024 || pending.length >= 60) return failed();
      pending.push(unit);
    },
    destroy() { pending = null; muxer.destroy(); },
  };
}

function waitForScreen(trace) {
  resetScreen('waiting');
  playback = new AbortController();
  const { signal } = playback;
  let received = false;
  const failed = () => {
    if (!signal.aborted) resetScreen('unavailable', '视频解码失败，请重新连接');
  };
  const presented = () => {
    if (signal.aborted || !received || screen.value === 'playing') return;
    clearTimeout(firstFrameTimer);
    trace.log('first_video_loaded');
    screen.value = 'playing';
    screenError.value = '';
  };
  // Time out only the first picture. An idle phone can legitimately stop sending deltas.
  firstFrameTimer = setTimeout(() => {
    if (signal.aborted) return;
    screen.value = 'unavailable';
    screenError.value = received ? '已收到视频数据，但首帧未能显示' : '已加入会话，但未收到视频数据';
  }, 12000);
  try {
    const node = video.value;
    decoder = useCanvas
      ? new CanvasVideo({ canvas: node, Decoder: H264Decoder, presented, error: failed })
      : msePlayer(node, signal, presented, failed);
  } catch { failed(); }
  return data => {
    if (signal.aborted) return;
    received = true;
    // Managed messages contain one complete Annex B access unit, without a device timestamp.
    try { decoder.feed({ bytes: new Uint8Array(data), captureTime: performance.now() }); } catch { failed(); }
  };
}

function close() {
  connection?.abort();
  if (socket) socket.onclose = null;
  socket?.close();
  socket = null;
  controller.value = false;
  resetScreen('disconnected');
}

function showEnded() {
  close();
  clearInterval(refreshTimer);
  controlId = undefined;
  command.value = '';
  ended.value = true;
}

function reopen() {
  // Load current availability and let the normal remote entry choose the view.
  window.location.reload();
}

async function refresh() {
  if (ended.value) return;
  try {
    const records = await activeSessions(props.deviceId, pageRequests.signal);
    if (!mounted || ended.value) return;
    const next = records.find(item => item.id === props.session.id);
    if (next) current.value = next;
    else showEnded();
  } catch (err) {
    if (mounted && !ended.value && !error.value) error.value = err.message;
  }
}

async function join() {
  if (ended.value) return;
  close();
  error.value = '';
  connection = new AbortController();
  const { signal } = connection;
  const trace = createRemoteTrace('managed_android');
  screen.value = 'connecting';
  let feed;
  try {
    const joined = await joinSocket(current.value.id, controlId, {
      frame: data => { if (!signal.aborted) feed?.(data); },
      message: message => {
        if (signal.aborted) return;
        if (message.msg === 'joined' || message.msg === 'screenRestarting') feed = waitForScreen(trace);
        if (message.msg === 'joined' || message.msg === 'roleChanged') {
          controller.value = message.controller;
          if (!message.controller) {
            command.value = '';
            controlId = undefined;
          }
        }
        if (message.msg === 'size') geometry.value = [Number(message.width), Number(message.height)];
        if (message.msg === 'screenUnavailable') {
          const reasons = { start_failed: 'Agent 未能启动画面采集', capture_closed: 'Agent 画面采集已中断' };
          resetScreen('unavailable', reasons[message.reason] || '设备画面暂不可用');
        }
        if (message.msg === 'actionResult' && !message.ok) error.value = '设备未执行此操作';
      },
      closed: () => {
        if (!signal.aborted) { close(); command.value = ''; }
      },
    }, signal, trace);
    if (!signal.aborted) socket = joined;
  } catch (err) {
    if (signal.aborted) return;
    trace.log('join_failed');
    close();
    error.value = err.message;
    // Joining can discover and release an old lease on the server.
    await refresh();
  }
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

async function copyAdbCommand() {
  await run(async () => {
    const revision = current.value.revision;
    const endpoint = await sessionChange('adb-operator', { sessionId: current.value.id, revision });
    if (!controller.value || current.value.revision !== revision) return;
    command.value = adbCommand(endpoint);
    if (!command.value) throw new Error('未获取到 ADB 连接地址');
    try {
      await toClipboard(command.value);
      ElMessage.success('已复制 ADB 命令');
    } catch { ElMessage.info('请手动复制 ADB 命令'); }
  });
}

async function endSession() {
  if (!window.confirm('结束会话并断开远控和 ADB？')) return;
  await run(async () => {
    const result = await sessionChange('end', { sessionId: current.value.id });
    if (result.state === 'ENDED') {
      showEnded();
    } else {
      current.value = result;
      close();
      command.value = '';
      error.value = '正在释放设备';
    }
  });
}

function send(action) {
  if (controller.value && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(action));
}

function point(event) {
  if (screen.value !== 'playing' || !geometry.value || !video.value) return null;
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

onMounted(() => {
  mounted = true;
  const state = window.history.state;
  const intent = state?.newMstSession;
  if (intent) {
    // Consume once so a reload never requests control again.
    window.history.replaceState({ ...state, newMstSession: null }, '');
  }
  if (intent?.id === current.value.id && intent.revision === current.value.revision
      && current.value.state === 'ACTIVE' && current.value.canManage) claim();
  else if (current.value.canView) join();
  refreshTimer = setInterval(refresh, 5000);
});
onBeforeUnmount(() => {
  mounted = false;
  pageRequests.abort();
  clearInterval(refreshTimer);
  close();
});
</script>

<template>
  <section class="managed-view">
    <div v-if="ended" class="managed-status">
      <strong>会话已结束</strong>
      <el-button type="primary" size="small" @click="reopen">重新打开远控</el-button>
    </div>
    <template v-else>
      <div class="managed-status">
        <strong>Android 远程会话</strong>
        <el-tag :type="controller ? 'success' : 'info'">{{ statusLabel }}</el-tag>
        <span v-if="screen === 'waiting'">等待设备首帧…</span>
        <span v-if="current.operator">操作者 {{ current.operator }}</span>
        <span v-if="current.expiresAt">到期 {{ new Date(current.expiresAt).toLocaleString() }}</span>
        <el-button v-if="takeOver" :loading="busy" type="primary" size="small" @click="claim">接管操作</el-button>
        <el-button v-if="canRetry" size="small" @click="join">重新连接</el-button>
      </div>
      <el-alert v-if="current.waitingForTask" title="等待执行器确认任务已停止。确认后可再次接管。" type="warning" :closable="false" />
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-alert v-if="screenError" :title="screenError" type="error" :closable="false" />
      <component :is="useCanvas ? 'canvas' : 'video'" v-if="current.canView" ref="video" class="managed-display"
        :style="{ visibility: screen === 'playing' ? 'visible' : 'hidden' }" autoplay muted playsinline
        @pointerdown="pointerDown" @pointerup="pointerUp" @pointercancel="origin = null" />
      <p v-else>设备已占用</p>
      <div v-if="controller" class="managed-controls">
        <el-button size="small" @click="send({ type: 'key', keyCode: 4 })">返回</el-button>
        <el-button size="small" @click="send({ type: 'key', keyCode: 3 })">主页</el-button>
        <el-button size="small" @click="send({ type: 'key', keyCode: 187 })">最近任务</el-button>
        <el-button size="small" :disabled="busy" @click="endSession">结束会话</el-button>
        <el-button :loading="busy" size="small" @click="copyAdbCommand">复制 ADB 命令</el-button>
        <el-button size="small" @click="router.push({ path: '/Setting/RemoteSessions', query: { registerAdb: '1' } })">登记 ADB 客户端</el-button>
        <el-input v-if="command" :model-value="command" readonly size="small" />
      </div>
    </template>
  </section>
</template>

<style scoped>
.managed-view { padding: 20px; display: grid; gap: 14px; }
.managed-status, .managed-controls { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.managed-display { width: min(100%, 920px); height: min(67vh, 760px); margin: auto; background: #161b22; object-fit: contain; touch-action: none; }
.managed-controls .el-input { max-width: 360px; }
</style>
