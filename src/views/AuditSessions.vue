<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import axios from '../http/axios';
import Pageable from '../components/Pageable.vue';
const route = useRoute(), router = useRouter();
const rows = ref([]), total = ref(0), page = ref(1), loading = ref(false), error = ref('');
const filters = ref({ actor: '', deviceId: undefined, status: '' }), dates = ref([]);
const detail = ref(null), shown = ref(false), selected = ref(null), frameRows = ref([]), framePage = ref(1), preview = ref('');
const states = { ACTIVE: '进行中', CONNECTING: '连接中', DISCONNECTED: '已断开，等待重连', ENDED: '已结束', INTERRUPTED: '异常中断' };
const captures = { WAITING: '等待画面', CAPTURING: '正在采样', DISABLED: '采样关闭', NO_FRAME: '暂无新画面', BACKGROUND: '浏览器后台暂停采样', UPLOAD_FAILED: '上传失败', DISCONNECTED: '连接中断' };
const archives = { PENDING: '等待归档', PROCESSING: '压缩中', READY: '已压缩归档', FAILED: '归档失败，保留原图', WAITING_ENCODER: '等待编码器，保留原图', EXPIRED: '画面已过期清理' };
const timestamp = value => {
  if (typeof value === 'number') return value;
  const text = String(value).replace(' ', 'T');
  return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(text) ? text : `${text}Z`);
};
const date = value => value ? new Date(timestamp(value)).toISOString().replace('T', ' ').replace(/Z$/, '') : '—';
const size = n => `${(Number(n || 0) / 1024 / 1024).toFixed(1)} MB`;
const duration = row => {
  const start = timestamp(row.started_at), end = row.ended_at ? timestamp(row.ended_at) : Date.now();
  return Number.isFinite(start) && Number.isFinite(end) ? `${Math.max(0, Math.floor((end - start) / 60e3))} 分钟` : '—';
};
const load = async (p = 1) => {
  loading.value = true; error.value = ''; page.value = p;
  try {
    const r = await axios.get('/controller/audit/sessions', { params: { ...filters.value, page: p, start: dates.value?.[0], end: dates.value?.[1] } });
    if (r.code !== 2000) throw new Error(); rows.value = r.data.content; total.value = r.data.totalElements;
  } catch { error.value = '会话加载失败，请重试'; } finally { loading.value = false; }
};
const inspect = async id => {
  error.value = ''; selected.value = null; frameRows.value = []; if (preview.value) URL.revokeObjectURL(preview.value); preview.value = '';
  try { const r = await axios.get('/controller/audit/sessions/detail', { params: { id } }); if (r.code !== 2000) throw new Error(); detail.value = r.data; shown.value = true; }
  catch { error.value = '会话详情加载失败或无查看权限'; }
};
const frames = async (child, p = 1) => {
  selected.value = child; framePage.value = p; frameRows.value = [];
  try { const r = await axios.get('/controller/audit/sessions/frames', { params: { deviceSessionId: child.id, page: p } }); if (r.code !== 2000) throw new Error(); frameRows.value = r.data; }
  catch { error.value = '截图索引加载失败'; }
};
const viewFrame = async row => {
  try { const r = await axios.get(`/controller/audit/sessions/frame/${row.id}`, { responseType: 'arraybuffer' });
    if (preview.value) URL.revokeObjectURL(preview.value); preview.value = URL.createObjectURL(new Blob([r], { type: 'image/jpeg' }));
  } catch { error.value = '原图不可用或已归档'; }
};
const logs = child => router.push({ path: '/Setting/Audit/DEVICE', query: { sessionId: detail.value.session.id, ...(child ? { deviceSessionId: child.id } : {}) } });
onBeforeUnmount(() => { if (preview.value) URL.revokeObjectURL(preview.value); });
onMounted(async () => { await load(); if (route.query.id) inspect(route.query.id); });
</script>
<template>
  <el-card>
    <template #header><div class="heading"><strong>操作会话</strong><el-button size="small" @click="load(page)">刷新</el-button></div></template>
    <el-alert title="按操作人和会话追溯设备使用。同屏会话包含各设备子会话；短暂重连保留在原子会话中。" type="info" :closable="false" />
    <el-form inline size="small" class="filters">
      <el-form-item label="操作人"><el-input v-model="filters.actor" clearable /></el-form-item>
      <el-form-item label="设备 ID"><el-input-number v-model="filters.deviceId" :min="1" :controls="false" /></el-form-item>
      <el-form-item label="会话状态"><el-select v-model="filters.status" clearable><el-option v-for="(label, code) in { ACTIVE: '进行中', ENDED: '已结束', INTERRUPTED: '异常中断' }" :key="code" :label="label" :value="code" /></el-select></el-form-item>
      <el-form-item label="开始时间 (UTC)"><el-date-picker v-model="dates" type="datetimerange" value-format="YYYY-MM-DD HH:mm:ss" /></el-form-item>
      <el-button type="primary" @click="load()">查询</el-button>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-table v-loading="loading" :data="rows" stripe>
      <el-table-column prop="actor" label="操作人" min-width="140" />
      <el-table-column label="模式" width="110"><template #default="{ row }">{{ row.mode === 'MULTI' ? '同屏远控' : '单设备' }}</template></el-table-column>
      <el-table-column prop="device_count" label="设备数" width="90" />
      <el-table-column label="开始时间 (UTC)" min-width="190"><template #default="{ row }">{{ date(row.started_at) }}</template></el-table-column>
      <el-table-column label="结束时间 (UTC)" min-width="190"><template #default="{ row }">{{ date(row.ended_at) }}</template></el-table-column>
      <el-table-column label="时长" width="110"><template #default="{ row }">{{ duration(row) }}</template></el-table-column>
      <el-table-column label="状态" min-width="110"><template #default="{ row }">{{ states[row.status] || row.status }}</template></el-table-column>
      <el-table-column prop="source_ip" label="来源 IP" min-width="140" />
      <el-table-column label="操作" width="90" fixed="right"><template #default="{ row }"><el-button type="text" @click="inspect(row.id)">详情</el-button></template></el-table-column>
    </el-table>
    <pageable :is-page-set="false" :total="total" :current-page="page" :page-size="20" @change="load" />
    <el-dialog v-model="shown" title="操作会话详情" width="90%">
      <template v-if="detail">
        <el-descriptions :column="2" border><el-descriptions-item label="会话 ID">{{ detail.session.id }}</el-descriptions-item><el-descriptions-item label="操作人">{{ detail.session.actor }}</el-descriptions-item><el-descriptions-item label="状态">{{ states[detail.session.status] }}</el-descriptions-item><el-descriptions-item label="时间 (UTC)">{{ date(detail.session.started_at) }} ～ {{ date(detail.session.ended_at) }}</el-descriptions-item></el-descriptions>
        <el-button type="primary" @click="router.push({ path: '/Setting/AuditReplay', query: { id: detail.session.id } })">会话重放</el-button>
        <el-button type="text" @click="logs()">查看本会话全部操作日志</el-button>
        <el-table :data="detail.devices">
          <el-table-column prop="target" label="设备" min-width="210" />
          <el-table-column label="状态 / 连接次数" min-width="170"><template #default="{ row }">{{ states[row.status] }} / {{ row.connections }}</template></el-table-column>
          <el-table-column label="开始 / 结束 (UTC)" min-width="200"><template #default="{ row }">{{ date(row.started_at) }}<br />{{ date(row.ended_at) }}</template></el-table-column>
          <el-table-column label="日志 / 失败" width="110"><template #default="{ row }">{{ row.operation_count }} / {{ row.failure_count }}</template></el-table-column>
          <el-table-column label="采样" min-width="180"><template #default="{ row }">{{ captures[row.capture_state] || row.capture_state }}<br />失败上报 {{ row.capture_failures }} 次</template></el-table-column>
          <el-table-column label="画面 / 归档" min-width="180"><template #default="{ row }">{{ row.media.frame_count }} 张 / 原始 {{ size(row.media.original_bytes) }}<br />{{ archives[row.media.archive.state] }}<span v-if="row.media.archive.state === 'READY'"> / {{ size(row.media.archive.bytes) }}</span></template></el-table-column>
          <el-table-column label="查看" width="130"><template #default="{ row }"><el-button type="text" @click="logs(row)">日志</el-button><el-button type="text" @click="frames(row)">截图索引</el-button></template></el-table-column>
        </el-table>
        <el-alert title="支持按原始采样时间重放、原始截图查看和采样时间索引；后台、断流、上传失败时可能有采样缺口，截图来自操作端画面。" type="info" :closable="false" />
        <template v-if="selected"><h4>{{ selected.target }} · 截图索引</h4>
          <el-table :data="frameRows"><el-table-column prop="frame_sequence" label="序号" /><el-table-column label="采集时间 (UTC)"><template #default="{ row }">{{ new Date(Number(row.captured_at)).toISOString() }}</template></el-table-column><el-table-column prop="storage_state" label="存储状态" /><el-table-column prop="sha256" label="原图 SHA-256" show-overflow-tooltip /><el-table-column label="画面"><template #default="{ row }"><el-button v-if="row.storage_state === 'RAW'" type="text" @click="viewFrame(row)">查看原图</el-button><span v-else>{{ row.storage_state === 'ARCHIVED' ? '已归档' : '已过期' }}</span></template></el-table-column></el-table>
          <el-button :disabled="framePage <= 1" @click="frames(selected, framePage - 1)">上一页</el-button><el-button :disabled="frameRows.length < 50" @click="frames(selected, framePage + 1)">下一页</el-button>
          <img v-if="preview" :src="preview" alt="审计截图" class="preview" />
        </template>
      </template>
    </el-dialog>
  </el-card>
</template>
<style scoped>.heading { display:flex; justify-content:space-between; align-items:center; }.filters { margin-top:16px; }.preview { display:block; max-width:100%; max-height:600px; margin:16px auto; }</style>
