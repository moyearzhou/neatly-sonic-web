<script setup>
import { createAuditSession } from './AuditSession.mjs';
import RemoteLatencyBadge from '@/components/RemoteLatencyBadge.vue';
import RemoteLatencyToggle from '@/components/RemoteLatencyToggle.vue';
import { useRemoteLatency } from './useRemoteLatency.mjs';

import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import axios from '@/http/axios';
import { ElMessage } from 'element-plus';
import HarmonyApps from './HarmonyApps.vue';
import HarmonyPerformance from './HarmonyPerformance.vue';
import HarmonyTerminal from './HarmonyTerminal.vue';
import HarmonyElements from './HarmonyElements.vue';
import HarmonyAutomation from './HarmonyAutomation.vue';
import HarmonyProxy from './HarmonyProxy.vue';
import HarmonyWeb from './HarmonyWeb.vue';
import HarmonyFiles from './HarmonyFiles.vue';
import H264Decoder from './H264Decoder';
import JMuxer from 'jmuxer';
import { createHarmonyInput } from './HarmonyInput.mjs';
import { HarmonyMse } from './HarmonyMse.mjs';
import { createRemoteTrace, resolveAgentEndpoint, sendIfOpen } from './AgentEndpoint.mjs';
import RenderDeviceName from '@/components/RenderDeviceName.vue';
import { Cellphone, InfoFilled, Refresh, Camera, CopyDocument, House, Back, SwitchButton, Close, FullScreen, Plus, Minus, Setting } from '@element-plus/icons';
const { t } = useI18n();
const route = useRoute(),
  router = useRouter();
const auditSession = createAuditSession({ api: axios, parentId: route.query.auditSession, source: () => mseVideo.value?.videoWidth ? mseVideo.value : canvas.value, frameAt: () => lastFrameAt, ready: () => ready.value });
onBeforeUnmount(() => { auditSession.close(); });
const activeTab = ref('main'),
  screenshots = ref([]),
  ticker = ref(0),
  idleCount = ref(0);
const leftWidth = ref(Math.max(22, Math.min(33, (420 / window.innerWidth) * 100))),
  horizontal = ref(false),
  screenRatio = ref(1084 / 2412);
const splitStyle = computed(() => ({
  '--device-width': `${leftWidth.value}%`,
  '--screen-ratio': screenRatio.value,
}));
const elapsed = computed(
  () => `${String(Math.floor(ticker.value / 3600)).padStart(2, '0')}:${String(Math.floor(ticker.value / 60) % 60).padStart(2, '0')}:${String(ticker.value % 60).padStart(2, '0')}`
);
const panels = computed(() => [
  { name: 'main', label: t('androidRemoteTS.code.remoteControlPanel') },
  { name: 'apps', label: t('androidRemoteTS.code.app') },
  { name: 'proxy', label: t('androidRemoteTS.code.packet') },
  { name: 'screenshots', label: t('androidRemoteTS.code.screenshotQuick') },
  { name: 'terminal', label: 'Terminal' },
  { name: 'automation', label: t('harmonyRemote.automation') },
  { name: 'elements', label: t('routes.controlElement') },
  { name: 'web', label: t('harmonyRemote.webDebug') },
  { name: 'performance', label: t('IOSRemote.perfmon') },
]);
function leave() {
  disconnect();
  router.push('/Index/Devices');
}
function screenshot() {
  if (!ready.value || !canvas.value || screenshots.value.length >= 20) return;
  if (!hasFrame.value) return;
  const image = canvas.value.toDataURL('image/png');
  screenshots.value.unshift({ image, name: `Harmony-${Date.now()}.png` });
  activeTab.value = 'screenshots';
}
function fullscreen() {
  screenContainer.value?.requestFullscreen?.();
}
let splitPointer;
function startSplit(event) {
  splitPointer = event.pointerId;
  event.currentTarget.setPointerCapture(event.pointerId);
}
function moveSplit(event) {
  if (event.pointerId === splitPointer) leftWidth.value = Math.min(65, Math.max(22, (event.clientX / window.innerWidth) * 100));
}
function endSplit() {
  splitPointer = null;
}

const mseVideo = ref(null), screenContainer = ref(null), keyboardInput = ref(null);
const keyboard = createHarmonyInput({ input: () => keyboardInput.value, send: action => pointer != null
  ? Promise.reject(new Error('请先结束当前拖动，再输入文字或按键')) : rpc(action), error: message => ElMessage.error(message) });
const canvas = ref(null),
  device = ref({}),
  ready = ref(false),
  message = ref(''),
  text = ref('');
const toolsBusy = ref(false),
  textBusy = ref(false),
  videoBusy = ref(false),
  videoScale = ref(0.5),
  frameRate = ref(60);
let appliedFrameRate = 60;
const pending = new Map();
const { enabled: showLatency, milliseconds: latencyMs, receive: receiveLatency, presented: presentLatency, reset: resetLatency } = useRemoteLatency(() => socket, () => ready.value, { maxClockWidth: 200, upperBound: true });
const fps = ref(0),
  latency = ref(0),
  agentInfo = ref({}),
  hasFrame = ref(false),
  screenState = ref('UNKNOWN'),
  highlight = ref(null),
  recording = ref(false);
const toolListeners = new Set();
function subscribeTools(listener) {
  toolListeners.add(listener);
  return () => toolListeners.delete(listener);
}
let lastFrameAt = 0,
  monitorAt = 0,
  monitorBusy = false,
  recorder,
  recordingStream,
  recordingTimer;
let socket,
  decoder,
  display,
  pointer,
  sequence = 0,
  disposed = false,
  frames = 0;
let lastMove = 0,
  pendingMove,
  lastPoint,
  moveTimer,
  statsTimer,
  connectTimer;
let endpointAbort;
let connecting = false,
  connectionRevision = 0;
function status(key) {
  message.value = t(`harmonyRemote.${key}`);
}
function send(action) {
  if (!ready.value || socket?.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 65536) {
    ready.value = false;
    status('slow');
    disconnect();
    return;
  }
  idleCount.value = 0;
  const id = ++sequence;
  socket.send(JSON.stringify({ ...action, id }));
  return id;
}
function rpc(action) {
  if (!ready.value) return Promise.reject(new Error(t('harmonyRemote.disconnectedShort')));
  return new Promise((resolve, reject) => {
    const id = send(action);
    if (!id) {
      reject(new Error(t('harmonyRemote.disconnectedShort')));
      return;
    }
    const timer = setTimeout(
      () => {
        pending.delete(id);
        reject(new Error(t('harmonyTools.unknown')));
        disconnect();
      },
      action.operation === 'installLibrary' ? 500000 : action.type === 'operation' && !['listApps', 'appInfo'].includes(action.operation) ? 150000 : 25000
    );
    pending.set(id, { resolve, reject, timer });
  });
}
let managementQueue = Promise.resolve();
function request(operation, args = {}) {
  const owner = socket;
  // Visible-row metadata can overlap a foreground click. Serialize management requests,
  // while touch/video remain independent; never carry queued work into a new session.
  const result = managementQueue.then(() => {
    if (!owner || owner !== socket || !ready.value) throw new Error(t('harmonyTools.unknown'));
    return rpc({ type: 'operation', operation, ...args });
  });
  managementQueue = result.catch(() => {});
  return result;
}
async function upload(file, progress) {
  if (!file.size || file.size > 128 * 1024 * 1024) throw new Error(t('harmonyTools.fileLimit'));
  const info = await request('uploadBegin', {
    name: file.name,
    size: file.size,
  });
  try {
    for (let offset = 0; offset < file.size; offset += info.chunkSize) {
      const bytes = new Uint8Array(await file.slice(offset, offset + info.chunkSize).arrayBuffer());
      const data = btoa(String.fromCharCode(...bytes));
      await request('uploadChunk', { transfer: info.transfer, offset, data });
      progress(Math.round((Math.min(offset + bytes.length, file.size) / file.size) * 100));
    }
    await request('uploadFinish', { transfer: info.transfer });
    return info.transfer;
  } catch (error) {
    await request('cancelTransfer').catch(() => {});
    throw error;
  }
}
async function sendText() {
  textBusy.value = true;
  const sent = text.value;
  try {
    await rpc({ type: 'text', text: sent });
    if (text.value === sent) text.value = '';
    ElMessage.success(t('harmonyTools.success'));
  } catch (error) {
    ElMessage.error(error.message);
  } finally {
    textBusy.value = false;
  }
}
async function pasteLocal() {
  try {
    text.value = await navigator.clipboard.readText();
  } catch {
    ElMessage.info(t('harmonyTools.pasteHint'));
  }
}
async function changeFrameRate(value) {
  frameRate.value = value;
  await applyVideo();
}
async function applyVideo() {
  videoBusy.value = true;
  try {
    await request('videoSettings', {
      scale: videoScale.value,
      frameRate: frameRate.value,
    });
    appliedFrameRate = frameRate.value;
  } catch (e) {
    frameRate.value = appliedFrameRate;
    ElMessage.error(e.message);
  } finally {
    videoBusy.value = false;
  }
}
function point(event) {
  if (!display || !canvas.value) return null;
  const rect = canvas.value.getBoundingClientRect();
  const border = canvas.value.clientLeft;
  let width = rect.width - 2 * border,
    height = rect.height - 2 * border;
  let left = rect.left + border,
    top = rect.top + border;
  // Fullscreen can letterbox the canvas; touch only the actual visible frame.
  if (document.fullscreenElement === screenContainer.value || document.fullscreenElement === canvas.value || document.documentElement.classList.contains('remote-tile-cinema')) {
    const ratio = canvas.value.width / canvas.value.height;
    if (width / height > ratio) {
      const visible = height * ratio;
      left += (width - visible) / 2;
      width = visible;
    } else {
      const visible = width / ratio;
      top += (height - visible) / 2;
      height = visible;
    }
    if (event.clientX < left || event.clientX > left + width || event.clientY < top || event.clientY > top + height) return null;
  }
  // The canvas has the decoded frame's aspect ratio, without object-fit letterboxing.
  return {
    x: Math.max(0, Math.min(display.width - 1, Math.floor(((event.clientX - left) / width) * display.width))),
    y: Math.max(0, Math.min(display.height - 1, Math.floor(((event.clientY - top) / height) * display.height))),
  };
}
function down(event) {
  if (!ready.value || videoBusy.value || pointer != null || event.button !== 0) return;
  const p = point(event);
  if (!p) return;
  event.preventDefault();
  keyboard.cancelWheel?.();
  pointer = event.pointerId;
  lastPoint = p;
  canvas.value.setPointerCapture(pointer);
  send({ type: 'touchDown', ...p });
}
function flushMove() {
  clearTimeout(moveTimer);
  moveTimer = null;
  if (pendingMove) {
    send({ type: 'touchMove', ...pendingMove });
    pendingMove = null;
    lastMove = performance.now();
  }
}
function move(event) {
  if (event.pointerId !== pointer) return;
  const p = point(event);
  // A captured pointer can leave the visible frame. Keep the last valid point
  // so up/cancel still releases the device's held finger instead of losing it.
  if (!p) return;
  pendingMove = p;
  lastPoint = pendingMove;
  // Coalesce only moves. Down/up remain ordered and immediate.
  if (performance.now() - lastMove >= 16) flushMove();
  else if (!moveTimer) moveTimer = setTimeout(flushMove, 16);
}
function up(event) {
  if (event.pointerId !== pointer) return;
  flushMove();
  const p = point(event) || lastPoint;
  if (p) send({ type: 'touchUp', ...p });
  pointer = null;
  keyboard.focus();
}
function cancelPointer() {
  if (pointer == null) return;
  flushMove();
  send({ type: 'touchUp', ...lastPoint });
  pointer = null;
}
function disconnect() {
  resetLatency();
  keyboard.reset();
  connectionRevision++;
  endpointAbort?.abort();
  endpointAbort = null;
  stopRecording();
  cancelPointer();
  ready.value = false;
  hasFrame.value = false;
  screenState.value = 'UNKNOWN';
  clearTimeout(connectTimer);
  for (const item of pending.values()) {
    clearTimeout(item.timer);
    item.reject(new Error(t('harmonyTools.unknown')));
  }
  pending.clear();
  managementQueue = Promise.resolve();
  if (socket) {
    socket.onclose = socket.onmessage = socket.onerror = null;
    socket.close();
    socket = null;
  }
  decoder?.destroy();
  decoder = null;
}
async function connect() {
  if (connecting) return;
  connecting = true;
  disconnect();
  const revision = connectionRevision;
  const trace = createRemoteTrace('harmony');
  status('connecting');
  if (typeof VideoDecoder === 'undefined' && typeof MediaSource === 'undefined') {
    status('unsupported');
    connecting = false;
    return;
  }
  try {
    const response = await axios.get('/controller/devices', {
      params: { id: route.params.deviceId },
    });
    if (disposed || revision !== connectionRevision) return;
    if (response.code !== 2000 || response.data.platform !== 6 || response.data.status !== 'ONLINE') {
      status('busy');
      return;
    }
    device.value = response.data;
    const result = await axios.get('/controller/agents', {
      params: { id: device.value.agentId },
    });
    if (disposed || revision !== connectionRevision) return;
    if (result.code !== 2000) {
      status('failed');
      return;
    }
    const agent = result.data;
    agentInfo.value = agent;
    endpointAbort = new AbortController();
    const endpoint = await resolveAgentEndpoint(agent, { trace, signal: endpointAbort.signal });
    if (disposed || revision !== connectionRevision) return;
    const failed = () => { trace.log('decode_failed'); status('decodeFailed'); disconnect(); };
    decoder = typeof VideoDecoder === 'undefined'
      ? new HarmonyMse(mseVideo.value, canvas.value, JMuxer, (width, height) => {
        if (!hasFrame.value) trace.log('first_render');
        screenRatio.value = width / height; frames++; hasFrame.value = true; lastFrameAt = Date.now();
      }, failed, presentLatency)
      : new H264Decoder(
      (frame) => {
        try {
          const c = canvas.value;
          if (!c || disposed) return;
          if (c.width !== frame.displayWidth || c.height !== frame.displayHeight) {
            c.width = frame.displayWidth;
            c.height = frame.displayHeight;
            screenRatio.value = frame.displayWidth / frame.displayHeight;
          }
          c.getContext('2d', { alpha: false }).drawImage(frame, 0, 0);
          presentLatency(frame.timestamp / 1000);
          frames++;
          if (!hasFrame.value) trace.log('first_render');
          hasFrame.value = true;
          lastFrameAt = Date.now();
          // Rotation changes the input coordinate space. Reconnect to query it before accepting more input.
          if (display && Math.abs(frame.displayWidth / frame.displayHeight - display.width / display.height) > 0.05) {
            status('rotated');
            disconnect();
          }
        } finally {
          frame.close();
        }
      },
      failed,
    );
    trace.log('audit_start');
    const auditTicket = await auditSession.connect(device.value.id);
    if (disposed || revision !== connectionRevision) return;
    trace.log('socket_start');
    socket = new WebSocket(`${endpoint}/websockets/harmony/${encodeURIComponent(device.value.udId)}?auditTicket=${encodeURIComponent(auditTicket)}&${trace.query}`);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      const sent = sendIfOpen(socket,
        JSON.stringify({
          type: 'auth',
          key: agent.secretKey,
          token: localStorage.getItem('SonicToken'),
        })
      );
      trace.log(`socket_open authSent=${sent}`);
    };
    let firstFrame = true;
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') {
        const value = JSON.parse(event.data);
        if (receiveLatency(value)) return;
        if (value.type === 'toolOutput' || value.type === 'toolExit') toolListeners.forEach((listener) => listener(value));
        if (value.type === 'display') display = value;
        if (value.type === 'ready') {
          trace.log('ready_received');
          clearTimeout(connectTimer);
          ready.value = true;
          frameRate.value = appliedFrameRate = 60;
          videoScale.value = 0.5;
          status('connected');
        }
        if (value.type === 'error') {
          trace.log('agent_error');
          status('failed');
          disconnect();
        }
        if (value.type === 'ack') latency.value = value.ms;
        if (value.type === 'result' || value.type === 'ack') {
          const item = pending.get(value.id);
          if (item) {
            clearTimeout(item.timer);
            pending.delete(value.id);
            if (value.ok === false) item.reject(new Error(value.message));
            else item.resolve(value.data);
          }
        }
        return;
      }
      if (event.data.byteLength < 10) return;
      const bytes = new Uint8Array(event.data),
        view = new DataView(event.data);
      if (firstFrame && !bytes[0]) {
        firstFrame = false;
        trace.log('first_video_received');
      }
      decoder?.push(bytes.subarray(10), {
        config: !!bytes[0],
        keyFrame: !!bytes[1],
        timestamp: view.getFloat64(2) * (decoder instanceof H264Decoder ? 1000 : 1),
      });
    };
    socket.onerror = () => {
      trace.log('socket_error');
      status('failed');
      disconnect();
    };
    socket.onclose = event => {
      trace.log(`closed code=${event.code}`);
      status('disconnected');
      disconnect();
    };
    connectTimer = setTimeout(() => {
      trace.log('ready_timeout');
      status('failed');
      disconnect();
    }, 40000);
  } catch (error) {
    if (revision === connectionRevision) {
      trace.log('connect_failed');
      message.value = error.message || t('harmonyRemote.failed');
      disconnect();
    }
  } finally {
    connecting = false;
  }
}
async function wake() {
  try {
    const value = await request('wake');
    screenState.value = value.state;
  } catch (error) {
    ElMessage.error(error.message);
  }
}
async function recover() {
  if (connecting) return;
  // Reconnect must replace the capture even when a stalled stream emits sparse frames.
  // Waking is a separate action and cannot establish that the video transport recovered.
  disconnect();
  status('disconnected');
  await new Promise((resolve) => setTimeout(resolve, 3000));
  if (!disposed) await connect();
}
function locate(bounds) {
  if (!display) return;
  const [x, y, right, bottom] = bounds;
  highlight.value = {
    left: `${(x / display.width) * 100}%`,
    top: `${(y / display.height) * 100}%`,
    width: `${((right - x) / display.width) * 100}%`,
    height: `${((bottom - y) / display.height) * 100}%`,
  };
  setTimeout(() => {
    highlight.value = null;
  }, 4000);
}
function stopRecording() {
  if (recorder?.state === 'recording') recorder.stop();
  clearTimeout(recordingTimer);
  recordingStream?.getTracks().forEach((track) => track.stop());
  recording.value = false;
}
function toggleRecording() {
  if (recording.value) {
    stopRecording();
    return;
  }
  if (!canvas.value?.captureStream || typeof MediaRecorder === 'undefined') {
    ElMessage.error(t('harmonyToolsExtra.recordUnavailable'));
    return;
  }
  const chunks = [];
  let bytes = 0;
  recordingStream = canvas.value.captureStream(30);
  recorder = new MediaRecorder(recordingStream);
  recorder.ondataavailable = (event) => {
    if (event.data.size) {
      chunks.push(event.data);
      bytes += event.data.size;
      if (bytes > 128 * 1024 * 1024) stopRecording();
    }
  };
  const currentRecorder = recorder;
  recorder.onstop = () => {
    const url = URL.createObjectURL(new Blob(chunks, { type: currentRecorder.mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `Harmony-${Date.now()}.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  recorder.start(1000);
  recording.value = true;
  recordingTimer = setTimeout(stopRecording, 10 * 60000);
}
onMounted(() => {
  connect();
  window.addEventListener('blur', cancelPointer);
  statsTimer = setInterval(() => {
    fps.value = frames;
    frames = 0;
    if (ready.value) {
      ticker.value++;
      idleCount.value++;
      if (Date.now() - monitorAt > 10000 && !monitorBusy) {
        monitorAt = Date.now();
        monitorBusy = true;
        request('powerState')
          .then((v) => {
            screenState.value = v.state;
          })
          .catch(() => {})
          .finally(() => {
            monitorBusy = false;
          });
      }
    }
  }, 1000);
});
onBeforeUnmount(() => {
  disposed = true;
  disconnect();
  clearInterval(statsTimer);
  window.removeEventListener('blur', cancelPointer);
});
</script>

<template>
  <main class="harmony-workbench" :class="{ horizontal }" :style="splitStyle">
    <header class="workbench-header">
      <el-page-header @back="leave">
        <template #content>
          <div class="header-content">
            {{ t('routes.remoteControl') }} -
            <div class="session-time">
              <span>{{ t('common.inuse') }} {{ elapsed }}</span
              ><span>{{ t('common.inidle') }} {{ idleCount }} {{ t('common.sec') }}</span>
            </div>
            <el-tag size="small" effect="plain">HarmonyOS NEXT</el-tag>
          </div>
        </template>
      </el-page-header>
      <el-button size="small" :title="t('harmonyRemote.switchLayout')" @click="horizontal = !horizontal"
        ><el-icon><FullScreen /></el-icon
      ></el-button>
    </header>
    <div class="workbench-body">
      <section class="device-column">
        <el-card
          class="device-card"
          :body-style="{
            padding: '10px',
            background: '#ccc',
            position: 'relative',
          }"
        >
          <template #header>
            <div class="device-heading">
              <el-icon><Cellphone /></el-icon><RenderDeviceName :device="device" />
              <el-popover placement="bottom" width="300" trigger="hover"
                ><div>HarmonyOS NEXT {{ device.version }}</div>
                <p>{{ device.udId }}</p>
                <div>{{ device.size }}</div>
                <template #reference
                  ><el-icon class="device-info"><InfoFilled /></el-icon
                ></template>
              </el-popover>
            </div>
          </template>
          <div class="device-stage">
            <div class="phone-display">
              <div ref="screenContainer" class="screen-container">
                <textarea ref="keyboardInput" class="harmony-keyboard-input" rows="1"
                  aria-label="鸿蒙远控键盘输入" autocomplete="off" autocapitalize="off" :spellcheck="false"
                  @input="keyboard.input" @paste="keyboard.paste" @copy="keyboard.copy" @cut="keyboard.cut"
                  @compositionstart="keyboard.compositionStart" @compositionend="keyboard.compositionEnd"
                  @keydown="keyboard.keydown" @blur="keyboard.blur" />
                <video ref="mseVideo" class="mse-source" muted autoplay playsinline />
                <canvas
                  ref="canvas"
                  width="542"
                  height="1206"
                  :aria-label="t('harmonyRemote.screen')"
                  @pointerdown="down"
                  @pointermove="move"
                  @pointerup="up"
                  @pointercancel="up"
                  @lostpointercapture="up"
                  @contextmenu="keyboard.rightClick($event, ready && pointer == null ? point($event) : null)"
                  @wheel="ready && pointer == null && keyboard.wheel($event, point($event))"
                />
                <RemoteLatencyBadge :enabled="showLatency && ready" :milliseconds="latencyMs" placeholder />
                <div v-if="highlight" class="element-highlight" :style="highlight" />
              </div>
              <div class="phone-navigation">
                <el-button :disabled="!ready" :title="t('harmonyRemote.recents')" :aria-label="t('harmonyRemote.recents')" @click="send({ type: 'key', key: 'Recents' })"
                  ><el-icon><CopyDocument /></el-icon
                ></el-button>
                <el-button :disabled="!ready" :title="t('harmonyRemote.home')" @click="send({ type: 'key', key: 'Home' })"
                  ><el-icon><House /></el-icon
                ></el-button>
                <el-button :disabled="!ready" :title="t('harmonyRemote.back')" @click="send({ type: 'key', key: 'Back' })"
                  ><el-icon><Back /></el-icon
                ></el-button>
              </div>
            </div>
            <nav class="device-toolbar" :aria-label="t('harmonyRemote.tools')">
              <RemoteLatencyToggle v-model="showLatency" description="编码输出至画面呈现的延迟上界，含校时不确定性；不含采集和编码耗时" />
              <el-popover placement="right" width="290" trigger="click">
                <div style="margin-bottom: 10px">帧率</div>
                <el-radio-group :model-value="frameRate" size="small" :disabled="!ready || videoBusy || toolsBusy" @change="changeFrameRate">
                  <el-radio-button :label="30">30 帧</el-radio-button>
                  <el-radio-button :label="60">60 帧</el-radio-button>
                  <el-radio-button :label="90">90 帧 · 超高</el-radio-button>
                </el-radio-group>
                <template #reference><el-button circle size="small" type="primary" :disabled="!ready || videoBusy || toolsBusy" title="帧率" aria-label="帧率"><el-icon><Setting /></el-icon></el-button></template>
              </el-popover>
              <el-tooltip :content="t('harmonyRemote.reconnect')" placement="right"
                ><el-button circle size="small" type="info" @click="recover"
                  ><el-icon><Refresh /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip :content="t('harmonyRemote.fullscreen')" placement="right"
                ><el-button circle size="small" type="info" @click="fullscreen"
                  ><el-icon><FullScreen /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip :content="t('androidRemoteTS.code.screenshot')" placement="right"
                ><el-button circle size="small" type="primary" :disabled="!ready || screenshots.length >= 20" @click="screenshot"
                  ><el-icon><Camera /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip :content="t('harmonyToolsExtra.wake')" placement="right"
                ><el-button circle size="small" type="primary" :disabled="!ready" @click="wake"
                  ><el-icon><House /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip :content="t('harmonyToolsExtra.record')" placement="right"
                ><el-button circle size="small" :type="recording ? 'danger' : 'info'" :disabled="!ready || !hasFrame" @click="toggleRecording"
                  ><el-icon><CopyDocument /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip :content="t('harmonyRemote.power')" placement="right"
                ><el-button circle size="small" type="primary" :disabled="!ready" @click="send({ type: 'key', key: 'Power' })"
                  ><el-icon><SwitchButton /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip content="Volume +" placement="right"
                ><el-button circle size="small" type="info" :disabled="!ready" @click="send({ type: 'key', key: 'VolumeUp' })"
                  ><el-icon><Plus /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip content="Volume −" placement="right"
                ><el-button circle size="small" type="info" :disabled="!ready" @click="send({ type: 'key', key: 'VolumeDown' })"
                  ><el-icon><Minus /></el-icon></el-button
              ></el-tooltip>
              <el-tooltip :content="t('harmonyRemote.release')" placement="right"
                ><el-button
                  circle
                  size="small"
                  type="info"
                  :disabled="!ready"
                  @click="
                    disconnect();
                    status('disconnected');
                  "
                  ><el-icon><Close /></el-icon></el-button
              ></el-tooltip>
            </nav>
          </div>
          <el-alert v-if="ready && (!hasFrame || screenState === 'SLEEP')" :title="t('harmonyToolsExtra.sleepHint')" type="warning" :closable="false" />
          <div class="stream-status">
            <span :class="{ online: ready }">● {{ ready ? (hasFrame ? 'H.264' : t('harmonyToolsExtra.waitFrame')) : t('harmonyRemote.disconnectedShort') }}</span
            ><span>{{ fps }} FPS · {{ latency }} ms</span>
          </div>
        </el-card>
      </section>
      <div
        class="splitter"
        role="separator"
        :aria-label="t('harmonyRemote.resize')"
        aria-orientation="vertical"
        @pointerdown="startSplit"
        @pointermove="moveSplit"
        @pointerup="endSplit"
        @pointercancel="endSplit"
      >
        <span>⋮</span>
      </div>
      <section class="operation-column">
        <el-tabs v-model="activeTab" class="remote-tab harmony-tabs" :tab-position="horizontal ? 'top' : 'left'">
          <el-tab-pane v-for="panel in panels" :key="panel.name" :name="panel.name" :label="panel.label">
            <template v-if="panel.name === 'main'">
              <el-alert v-if="ready && (!hasFrame || screenState === 'SLEEP')" :title="t('harmonyToolsExtra.sleepHint')" type="warning" :closable="false" /><el-alert
                :title="message"
                :type="ready ? 'success' : 'info'"
                :closable="false"
                show-icon
              />
              <div class="control-grid">
                <el-card
                  ><template #header
                    ><strong>{{ t('androidRemoteTS.code.inputText') }}</strong></template
                  >
                  <el-input v-model="text" :disabled="!ready" type="textarea" :rows="6" maxlength="10000" :placeholder="t('harmonyRemote.textHint')" />
                  <p>{{ t('harmonyTools.textHint') }}</p>
                  <el-button size="small" @click="pasteLocal">{{ t('harmonyTools.pasteLocal') }}</el-button>
                  <div class="card-actions">
                    <el-button size="small" @click="text = ''">{{ t('androidRemoteTS.code.clear') }}</el-button
                    ><el-button size="small" type="primary" :loading="textBusy" :disabled="!ready || !text || textBusy" @click="sendText">{{ t('androidRemoteTS.code.send') }}</el-button>
                  </div>
                </el-card>
                <el-card
                  ><template #header
                    ><strong>{{ t('harmonyRemote.connection') }}</strong></template
                  >
                  <p>HarmonyOS NEXT · {{ device.version }}</p>
                  <p>{{ device.udId }}</p>
                  <el-button size="small" :disabled="!ready" @click="wake">{{ t('harmonyToolsExtra.wake') }}</el-button>
                  <p>{{ t('harmonyRemote.inputAck') }} {{ latency }} ms</p>
                  <div class="card-actions">
                    <el-button size="small" @click="recover">{{ t('harmonyRemote.reconnect') }}</el-button
                    ><el-button
                      size="small"
                      :disabled="!ready"
                      @click="
                        disconnect();
                        status('disconnected');
                      "
                      >{{ t('harmonyRemote.release') }}</el-button
                    >
                  </div>
                </el-card>
                <HarmonyFiles :ready="ready" :blocked="toolsBusy" :request="request" :upload="upload" @busy="toolsBusy = $event" />
                <el-card
                  ><template #header
                    ><strong>{{ t('harmonyToolsExtra.quality') }}</strong></template
                  >
                  <div class="card-actions">
                    <el-select v-model="videoScale" size="mini" :disabled="!ready || videoBusy"
                      ><el-option :value="0.25" label="25%" /><el-option :value="0.5" label="50%" /><el-option :value="1" label="100%" /></el-select
                    ><el-select v-model="frameRate" size="mini" :disabled="!ready || videoBusy"><el-option v-for="rate in [30, 60, 90]" :key="rate" :value="rate" :label="rate === 90 ? '90 帧 · 超高' : `${rate} 帧`" /></el-select
                    ><el-button size="mini" type="primary" :loading="videoBusy" :disabled="!ready || toolsBusy" @click="applyVideo">{{ t('androidRemoteTS.code.send') }}</el-button>
                  </div></el-card
                ><el-card
                  ><template #header
                    ><strong>{{ t('harmonyToolsExtra.keyboard') }}</strong></template
                  >
                  <div class="card-actions">
                    <el-button
                      v-for="key in [
                        { label: 'Enter', code: 2054 },
                        { label: 'Tab', code: 2049 },
                        { label: '⌫', code: 2055 },
                        { label: '↑', code: 2012 },
                        { label: '↓', code: 2013 },
                        { label: '←', code: 2014 },
                        { label: '→', code: 2015 },
                        { label: 'Esc', code: 2070 },
                      ]"
                      :key="key.label"
                      size="mini"
                      :disabled="!ready || key.code < 2000"
                      @click="request('keyboard', { keys: [key.code] }).catch((e) => ElMessage.error(e.message))"
                      >{{ key.label }}</el-button
                    >
                  </div>
                  <p>点击设备输入框后可直接打字、使用输入法或粘贴。Ctrl/Cmd+A/C/X/Z 操作设备；Ctrl/Cmd+V 粘贴电脑文本，增加 Shift 则粘贴设备剪贴板。复制结果保留在设备。</p></el-card
                >
              </div>
              <el-card class="instructions"
                ><template #header>{{ t('harmonyRemote.instructions') }}</template>
                <p>{{ t('harmonyRemote.hint') }}</p></el-card
              >
            </template>
            <HarmonyApps v-else-if="panel.name === 'apps'" :ready="ready" :active="activeTab === 'apps'" :blocked="toolsBusy" :request="request" :upload="upload" @busy="toolsBusy = $event" />
            <HarmonyPerformance v-else-if="panel.name === 'performance'" :ready="ready" :active="activeTab === 'performance'" :request="request" />
            <HarmonyTerminal v-else-if="panel.name === 'terminal'" :ready="ready" :active="activeTab === 'terminal'" :request="request" :subscribe="subscribeTools" />
            <HarmonyElements v-else-if="panel.name === 'elements'" :ready="ready" :request="request" @locate="locate" />
            <HarmonyAutomation v-else-if="panel.name === 'automation'" :ready="ready" :active="activeTab === 'automation'" :request="request" :input="rpc" />
            <HarmonyProxy v-else-if="panel.name === 'proxy'" :ready="ready" :active="activeTab === 'proxy'" :request="request" :host="agentInfo.host" />
            <HarmonyWeb v-else-if="panel.name === 'web'" :ready="ready" :request="request" :agent="agentInfo" />
            <template v-else-if="panel.name === 'screenshots'">
              <div class="card-actions">
                <el-button type="primary" size="small" :disabled="!ready || screenshots.length >= 20" @click="screenshot">{{ t('androidRemoteTS.code.screenshot') }}</el-button
                ><el-button size="small" @click="screenshots = []">{{ t('androidRemoteTS.code.clean') }}</el-button>
              </div>
              <el-empty v-if="!screenshots.length" :description="t('androidRemoteTS.code.noScreenshots')" />
              <div v-else class="screenshot-grid">
                <el-card v-for="image in screenshots" :key="image.name"
                  ><img :src="image.image" :alt="image.name" /><a :href="image.image" :download="image.name">{{ t('androidRemoteTS.code.savePicture') }}</a></el-card
                >
              </div>
            </template>
            <el-empty v-else :description="t('harmonyRemote.notConnected')"
              ><el-tag type="info">{{ t('harmonyRemote.scope') }}</el-tag></el-empty
            >
          </el-tab-pane>
        </el-tabs>
      </section>
    </div>
  </main>
</template>
<style scoped src="./HarmonyRemote.css"></style>
