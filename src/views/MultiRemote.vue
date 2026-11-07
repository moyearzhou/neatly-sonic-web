<script setup>
import { ref, computed, watch, onBeforeUnmount, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import axios from '../http/axios';
import { parseDeviceIds, remoteTileUrl } from './MultiRemote.mjs';
const route = useRoute(), router = useRouter();
const columns = ref(2), tiles = ref([]), loading = ref(true), stage = ref(null), cinema = ref(false);
const displayOptions = ref({ controls: true, navigation: true, shell: true });
const autoHideHeaders = ref(true);
const showDeviceNames = ref(true);
try {
  autoHideHeaders.value = localStorage.getItem('multiRemote.autoHideHeaders') !== 'false';
  showDeviceNames.value = localStorage.getItem('multiRemote.showDeviceNames') !== 'false';
} catch { /* Storage may be disabled. */ }
watch([autoHideHeaders, showDeviceNames], ([autoHide, names]) => {
  try {
    localStorage.setItem('multiRemote.autoHideHeaders', String(autoHide));
    localStorage.setItem('multiRemote.showDeviceNames', String(names));
  } catch { /* Keep the current window preference. */ }
});
const gridStyle = computed(() => ({ gridTemplateColumns: cinema.value
  ? `repeat(${Math.max(1, tiles.value.length)}, minmax(0, 1fr))`
  : `repeat(${columns.value}, minmax(320px, 1fr))` }));
let disposed = false;
const frames = new Map();
const syncTile = (tile) => {
  const target = frames.get(tile.id)?.contentWindow;
  target?.postMessage({ type: 'remote-tile-cinema', open: cinema.value, options: { ...displayOptions.value } }, window.location.origin);
  target?.postMessage({ type: 'remote-tile-tools', open: tile.tools }, window.location.origin);
};
const fullscreenChanged = () => { cinema.value = document.fullscreenElement === stage.value; };
const leaveToolbar = (event) => {
  const active = document.activeElement;
  // Mouse-click focus must not pin the bar open after the pointer leaves;
  // keyboard focus stays visible so the controls remain accessible.
  if (event.currentTarget.contains(active) && !active.matches(':focus-visible')) active.blur();
};
const toggleFullscreen = async () => {
  if (cinema.value) {
    cinema.value = false;
    if (document.fullscreenElement === stage.value) await document.exitFullscreen();
  } else {
    try {
      await stage.value.requestFullscreen();
      cinema.value = document.fullscreenElement === stage.value;
    } catch { ElMessage.warning('浏览器未允许全屏，已切换为最大画面模式'); cinema.value = true; }
  }
};
watch([cinema, displayOptions], () => tiles.value.forEach(syncTile), { deep: true });
const tools = (tile) => {
  tile.tools = !tile.tools;
  syncTile(tile);
};
const remove = (id) => {
  // Removing the browsing context closes its device sockets; other tiles keep their connections.
  tiles.value = tiles.value.filter((tile) => tile.id !== id);
  frames.delete(id);
  router.replace({ query: { devices: tiles.value.map((tile) => tile.id).join(',') } });
};
onMounted(async () => {
  document.addEventListener('fullscreenchange', fullscreenChanged);
  const ids = parseDeviceIds(route.query.devices);
  const loaded = await Promise.all(ids.map(async (id) => {
    try {
      const r = await axios.get('/controller/devices', { params: { id } });
      if (r.code !== 2000 || !r.data) throw new Error('设备不可用或无访问权限');
      const url = remoteTileUrl(r.data);
      return { id, name: r.data.nickName || r.data.model || r.data.udId, url,
        error: !url ? '暂不支持此设备平台' : r.data.status !== 'ONLINE' ? '设备当前不空闲，请释放或上线后重试' : '', tools: false };
    } catch { return { id, name: `设备 #${id}`, error: '无法读取设备，请刷新或检查权限' }; }
  }));
  if (!disposed) { tiles.value = loaded; loading.value = false; }
});
onBeforeUnmount(() => { disposed = true; document.removeEventListener('fullscreenchange', fullscreenChanged); frames.clear(); });
</script>
<template>
  <main ref="stage" class="multi-remote" :class="{ cinema, 'auto-hide-headers': cinema && autoHideHeaders }">
    <header class="multi-toolbar" tabindex="0" aria-label="同屏远控工具栏，移到顶部或聚焦展开" @pointerleave="leaveToolbar">
      <el-button size="small" @click="router.push('/Index/Devices')">返回设备中心</el-button>
      <strong>同屏远控 · {{ tiles.length }} 台设备</strong>
      <span>每台设备独立操作</span>
      <el-button size="small" type="primary" @click="toggleFullscreen">{{ cinema ? '退出全屏画面' : '全屏画面' }}</el-button>
      <template v-if="cinema">
        <el-checkbox v-model="displayOptions.controls">操作按钮</el-checkbox>
        <el-checkbox v-model="displayOptions.navigation">底部导航</el-checkbox>
        <el-checkbox v-model="displayOptions.shell">手机外框</el-checkbox>
      </template>
      <el-checkbox v-model="showDeviceNames">设备名称栏</el-checkbox>
      <el-checkbox v-model="autoHideHeaders">全屏顶部自动隐藏</el-checkbox>
      <el-radio-group v-if="!cinema" v-model="columns" size="small"><el-radio-button v-for="n in [1, 2, 3, 4]" :key="n" :label="n">{{ n }} 列</el-radio-button></el-radio-group>
    </header>
    <el-empty v-if="!loading && !tiles.length" description="请在设备中心选择设备，点击“同屏远控”" />
    <div v-loading="loading" class="multi-grid" :style="gridStyle">
      <section v-for="tile in tiles" :key="tile.id" class="multi-tile">
        <header v-show="showDeviceNames" class="tile-toolbar">
          <strong :title="tile.name">{{ tile.name }}</strong>
          <el-button v-if="!tile.error" size="small" @click="tools(tile)">{{ tile.tools ? '收起工具' : '展开工具' }}</el-button>
          <el-button size="small" @click="remove(tile.id)">移除</el-button>
        </header>
        <el-alert v-if="tile.error" :title="tile.error" type="warning" :closable="false" />
        <!-- Isolated documents preserve legacy canvas IDs, keyboard focus and per-device cleanup. -->
        <iframe v-else @load="syncTile(tile)" :ref="(node) => node ? frames.set(tile.id, node) : frames.delete(tile.id)" :src="tile.url" :title="tile.name + '远程控制'" allow="fullscreen; clipboard-read; clipboard-write" allowfullscreen />
      </section>
    </div>
  </main>
</template>
<style scoped>
.multi-remote { height: 100vh; display: flex; flex-direction: column; background: var(--el-background-color-base, #f5f7fa); }
.multi-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; padding: 12px 16px; flex-shrink: 0; }
.multi-toolbar span { color: #909399; font-size: 13px; }
.multi-grid { display: grid; grid-auto-rows: max(580px, calc(100vh - 80px)); gap: 12px; padding: 0 12px 12px; overflow: auto; flex: 1; }
.multi-tile { display: flex; flex-direction: column; min-width: 0; overflow: hidden; border: 1px solid #dcdfe6; border-radius: 8px; background: #fff; }
.tile-toolbar { display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid #ebeef5; }
.tile-toolbar strong { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 14px; }
iframe { border: 0; display: block; width: 100%; flex: 1; min-height: 0; }
.cinema { background: #202124; }
.cinema .multi-toolbar { padding: 5px 10px; gap: 12px; background: #f5f7fa; min-height: 36px; box-sizing: border-box; }
.cinema .multi-toolbar > span { display: none; }
.cinema .multi-grid { grid-auto-rows: 100%; padding: 0; gap: 2px; min-height: 0; overflow: hidden; flex: 1; }
.cinema .multi-tile { border: 0; border-radius: 0; background: #202124; }
.cinema .tile-toolbar { padding: 3px 8px; min-height: 34px; box-sizing: border-box; }
/* Overlay only the headers while revealing them; resizing or remounting an
   iframe on hover would move the touch surface during a gesture. */
.auto-hide-headers { position: relative; overflow: hidden; }
.auto-hide-headers .multi-toolbar { position: absolute; inset: 0 0 auto; z-index: 30; transform: translateY(calc(-100% + 8px)); border-bottom: 2px solid #409eff; transition: transform .15s ease; }
.auto-hide-headers .multi-toolbar:hover,
.auto-hide-headers .multi-toolbar:focus-within { transform: translateY(0); }
@media (prefers-reduced-motion: reduce) {
  .auto-hide-headers .multi-toolbar { transition: none; }
}
</style>
