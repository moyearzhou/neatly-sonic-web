<script setup>
import { ref, onMounted } from 'vue';
import axios from '../http/axios';
import { remoteTileUrl } from '../views/MultiRemote.mjs';
const emit = defineEmits(['join', 'cancel']);
const rows = ref([]), selected = ref([]), loading = ref(false), error = ref('');
const search = ref(''), deviceType = ref(''), page = ref(1), total = ref(0);
let revision = 0;
const selectable = (device) => device.status === 'ONLINE' && !!remoteTileUrl(device);
const checked = (device) => selected.value.some((item) => item.id === device.id);
const select = (device, enabled) => {
  selected.value = selected.value.filter((item) => item.id !== device.id);
  if (enabled && selectable(device)) selected.value.push(device);
};
const name = (device) => device.nickName || device.model || device.udId;
const load = async (number = 1) => {
  const current = ++revision; page.value = number; loading.value = true; error.value = '';
  try {
    const r = await axios.get('/controller/devices/list', { params: {
      page: number, pageSize: 12, deviceInfo: search.value || undefined, deviceType: deviceType.value || undefined,
    } });
    if (current !== revision) return;
    if (r.code !== 2000) throw new Error();
    rows.value = r.data.content; total.value = r.data.totalElements;
    // Refresh selection status without dropping choices on other pages.
    selected.value = selected.value.map((item) => rows.value.find((row) => row.id === item.id) || item).filter(selectable);
  } catch { if (current === revision) { rows.value = []; error.value = '设备加载失败，请重试'; } }
  finally { if (current === revision) loading.value = false; }
};
onMounted(() => load());
</script>
<template>
  <el-dialog :model-value="true" title="选择同屏远控设备" width="850px" :close-on-click-modal="false" @close="emit('cancel')">
    <el-form inline size="small" @submit.prevent="load()">
      <el-form-item label="搜索设备"><el-input v-model="search" clearable placeholder="设备名称、型号或序列号" @keyup.enter="load()" /></el-form-item>
      <el-form-item label="设备类型"><el-select v-model="deviceType" @change="load()"><el-option label="全部" value="" /><el-option label="手机" value="PHONE" /><el-option label="平板" value="TABLET" /><el-option label="未识别" value="UNKNOWN" /></el-select></el-form-item>
      <el-form-item><el-button type="primary" @click="load()">查询</el-button></el-form-item>
    </el-form>
    <p class="picker-hint">请选择空闲设备，点击“加入”后开始连接。</p>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-table v-loading="loading" :data="rows" max-height="400" stripe>
      <el-table-column label="选择" width="60"><template #default="{ row }"><el-checkbox :model-value="checked(row)" :disabled="!selectable(row)" :aria-label="'选择 ' + name(row)" @change="(enabled) => select(row, enabled)" /></template></el-table-column>
      <el-table-column label="设备" min-width="160" show-overflow-tooltip><template #default="{ row }">{{ name(row) }}</template></el-table-column>
      <el-table-column label="系统" width="110"><template #default="{ row }">{{ { 1: 'Android', 2: 'iOS', 6: 'HarmonyOS' }[row.platform] || '其他' }}</template></el-table-column>
      <el-table-column label="类型" width="85"><template #default="{ row }">{{ { PHONE: '手机', TABLET: '平板' }[row.deviceType] || '未识别' }}</template></el-table-column>
      <el-table-column prop="udId" label="序列号" min-width="160" show-overflow-tooltip />
      <el-table-column label="状态" width="100"><template #default="{ row }"><el-tag size="small" :type="selectable(row) ? 'success' : 'info'">{{ !remoteTileUrl(row) ? '暂不支持' : row.status === 'ONLINE' ? '空闲中' : { DEBUGGING: '占用中', TESTING: '测试中', OFFLINE: '离线', DISCONNECTED: '已断开', UNAUTHORIZED: '未授权', ERROR: '异常' }[row.status] || row.status }}</el-tag></template></el-table-column>
    </el-table>
    <el-pagination :current-page="page" :total="total" :page-size="12" layout="prev, pager, next, total" @current-change="load" />
    <div class="picker-selected"><span>已选 {{ selected.length }} 台</span><el-tag v-for="item in selected" :key="item.id" closable size="small" @close="select(item, false)">{{ name(item) }}</el-tag></div>
    <template #footer><el-button size="small" @click="emit('cancel')">取消</el-button><el-button size="small" type="primary" :disabled="!selected.length || loading" @click="emit('join', selected.map((item) => item.id))">加入（{{ selected.length }}）</el-button></template>
  </el-dialog>
</template>
<style scoped>
.picker-hint { color: #909399; font-size: 13px; }
.picker-selected { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 16px; }
.el-pagination { margin-top: 12px; }
</style>
