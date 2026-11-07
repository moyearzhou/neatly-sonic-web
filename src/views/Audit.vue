<script setup>
import { ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import axios from '../http/axios';
import Pageable from '../components/Pageable.vue';
const route = useRoute(), router = useRouter();
const categories = { DEVICE: '设备操作日志', USER: '用户与权限日志', CONFIG: '配置变更日志', TASK: '任务执行日志' };
const actions = { REMOTE_START: '远控连接', REMOTE_END: '远控断开', APP_INSTALL: '应用安装', APP_INSTALL_COMPLETE: '应用安装完成', APP_UNINSTALL: '应用卸载', APP_LAUNCH: '应用启动', APP_STOP: '应用停止', FILE_PULL: '文件下载', FILE_PUSH: '文件上传', TERMINAL_COMMAND: '执行终端命令', DEVICE_KEY: '设备按键', SCREENSHOT: '设备截图', DEVICE_OPERATION: '设备操作', TEST_STEP: '调试测试步骤', CLIPBOARD_WRITE: '写入剪贴板', LOCATION_CHANGE: '修改定位', JENKINS_SYNC_COMPLETE: 'Jenkins 同步完成', TEST_EXECUTION_COMPLETE: '测试执行完成', SCHEDULED_TEST_DISPATCH: '定时测试派发' };
actions.TOUCH_TAP = '点击屏幕'; actions.TOUCH_LONG_PRESS = '长按屏幕'; actions.TOUCH_SWIPE = '滑动屏幕'; actions.TEXT_INPUT = '输入文本';
const results = { SUCCESS: '成功', FAILED: '失败', REQUESTED: '已受理' };
const modes = { LAN: '局域网', TAILSCALE: 'Tailscale', PUBLIC: '公网', SYSTEM: '系统任务', UNKNOWN: '待核验代理链' };
const rows = ref([]), total = ref(0), page = ref(1), loading = ref(false), error = ref('');
const filters = ref({ actor: '', deviceId: undefined, projectId: undefined, action: '', result: '', sourceIp: '' });
const dates = ref([]), detail = ref(null), showDetail = ref(false), settings = ref({ administrator: false });
const showSettings = ref(false), saving = ref(false), trustedProxies = ref('');
const reader = ref({ projectId: undefined, userName: '', enabled: true });
let revision = 0;
const load = async (p = 1) => {
  if (!Number.isInteger(p)) p = 1;
  const current = ++revision; loading.value = true; error.value = ''; page.value = p;
  try {
    const response = await axios.get('/controller/audit/list', { params: {
      ...filters.value, sessionId: route.query.sessionId, deviceSessionId: route.query.deviceSessionId, category: route.params.category || 'DEVICE', page: p, pageSize: 20,
      projectId: route.params.projectId || filters.value.projectId,
      start: dates.value?.[0] || undefined, end: dates.value?.[1] || undefined,
    } });
    if (current !== revision) return;
    if (response.code !== 2000) throw new Error('审计日志加载失败');
    rows.value = response.data.content; total.value = response.data.totalElements;
    if (!rows.value.length && total.value > 0 && p > 1) return load(Math.ceil(total.value / 20));
  } catch { if (current === revision) { rows.value = []; total.value = 0; error.value = '审计日志加载失败，请重试'; } }
  finally { if (current === revision) loading.value = false; }
};
const reset = () => { filters.value = { actor: '', deviceId: undefined, projectId: undefined, action: '', result: '', sourceIp: '' }; dates.value = []; load(); };
const inspect = async (row) => {
  detail.value = null;
  const response = await axios.get('/controller/audit/detail', { params: { id: row.id } });
  if (response.code === 2000) { detail.value = response.data; showDetail.value = true; }
};
const openExecution = () => {
  let context = {}; try { context = JSON.parse(detail.value?.detail || '{}'); } catch { return; }
  if (context.resultId && detail.value.projectId) router.push(`/Home/${detail.value.projectId}/ResultDetail/${context.resultId}`);
};
const hasExecution = () => { try { return !!JSON.parse(detail.value?.detail || '{}').resultId && !!detail.value.projectId; } catch { return false; } };
const operationOf = (value) => { try { const d = JSON.parse(value || '{}'); return d.operation || d.input || {}; } catch { return {}; } };
const summary = (value) => {
  const d = operationOf(value), parts = [];
  if (d.operation) parts.push(d.operation);
  if (d.keyName) parts.push(`按键 ${d.keyName}`);
  const app = d.bundle || d.pkg || d.bundleId;
  if (app) parts.push(`应用 ${app}`);
  const packageId = d.libraryPackageId || d.packageId;
  if (packageId) parts.push(`安装包 #${packageId}`);
  if (d.name || d.path) parts.push(d.name || d.path);
  if (d.startX != null) parts.push(`(${d.startX}, ${d.startY}) → (${d.endX}, ${d.endY})`);
  if (d.point || d.pointA) parts.push(`${d.point || d.pointA}${d.pointB ? ' → ' + d.pointB : ''}`);
  if (d.durationMs != null) parts.push(`${d.durationMs} ms`);
  if (d.characterCount != null) parts.push(`${d.characterCount} 字符（正文不保存）`);
  return parts.join(' · ') || '—';
};
const formatted = (value) => { try { return JSON.stringify(JSON.parse(value || '{}'), null, 2); } catch { return value; } };
const loadSettings = async () => {
  const response = await axios.get('/controller/audit/settings');
  if (response.code === 2000) { settings.value = response.data; trustedProxies.value = response.data.trustedProxies || ''; }
};
const saveReader = async () => {
  if (!reader.value.projectId || !reader.value.userName.trim()) { ElMessage.warning('请填写项目 ID 和账号'); return; }
  saving.value = true;
  try { const r = await axios.post('/controller/audit/reader', reader.value); if (r.code === 2000) { ElMessage.success('审计查看授权已更新'); await loadSettings(); } }
  finally { saving.value = false; }
};
const saveProxies = async () => {
  saving.value = true;
  try { const r = await axios.post('/controller/audit/proxies', { trustedProxies: trustedProxies.value }); if (r.code === 2000) { ElMessage.success('可信代理已更新'); await loadSettings(); } }
  finally { saving.value = false; }
};
watch(() => [route.params.category, route.params.projectId, route.query.sessionId, route.query.deviceSessionId], () => { reset(); loadSettings(); }, { immediate: true });
</script>
<template>
  <el-card>
    <template #header>
      <div class="audit-heading"><strong>{{ categories[route.params.category] || '审计管理' }}</strong>
        <div><el-button v-if="settings.administrator" size="small" @click="showSettings = true">审计设置</el-button><el-button size="small" @click="load(page)">刷新</el-button></div>
      </div>
    </template>
    <el-alert v-if="route.query.sessionId" :title="`当前按会话 ${route.query.sessionId} 筛选`" type="info" :closable="false" />
    <el-alert title="普通用户查看自己的记录；获授权的项目审计管理员可查看对应项目；平台管理员可查看全部。已受理不代表执行成功。" type="info" :closable="false" show-icon />
    <el-form inline size="small" class="audit-filters" @submit.prevent="load()">
      <el-form-item label="操作时间 (UTC)"><el-date-picker v-model="dates" type="datetimerange" value-format="YYYY-MM-DD HH:mm:ss" start-placeholder="开始时间" end-placeholder="结束时间" /></el-form-item>
      <el-form-item label="操作人"><el-input v-model="filters.actor" clearable placeholder="完整账号" @keyup.enter="load()" /></el-form-item>
      <el-form-item v-if="!route.params.projectId" label="项目 ID"><el-input-number v-model="filters.projectId" :min="1" :controls="false" /></el-form-item>
      <el-form-item label="设备 ID"><el-input-number v-model="filters.deviceId" :min="1" :controls="false" /></el-form-item>
      <el-form-item label="操作类型"><el-select v-model="filters.action" clearable filterable allow-create placeholder="选择或输入操作名称"><el-option v-for="(name, code) in actions" :key="code" :label="name" :value="code" /></el-select></el-form-item>
      <el-form-item label="来源 IP"><el-input v-model="filters.sourceIp" clearable placeholder="完整 IP 地址" @keyup.enter="load()" /></el-form-item>
      <el-form-item label="结果"><el-select v-model="filters.result" clearable placeholder="全部"><el-option v-for="(name, key) in results" :key="key" :label="name" :value="key" /></el-select></el-form-item>
      <el-form-item><el-button type="primary" @click="load()">查询</el-button><el-button @click="reset">重置</el-button></el-form-item>
    </el-form>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-table v-loading="loading" :data="rows" stripe>
      <el-table-column prop="createdAt" label="时间 (UTC)" width="185" />
      <el-table-column prop="actor" label="操作人" min-width="160" show-overflow-tooltip />
      <el-table-column label="操作类型" min-width="180" show-overflow-tooltip><template #default="{ row }">{{ actions[row.action] || row.action }}</template></el-table-column>
      <el-table-column label="操作内容" min-width="240" show-overflow-tooltip><template #default="{ row }">{{ summary(row.detail) }}</template></el-table-column>
      <el-table-column prop="projectId" label="项目 ID" width="85" />
      <el-table-column prop="target" label="目标设备 / 资源" min-width="200" show-overflow-tooltip />
      <el-table-column prop="sourceIp" label="来源 IP" min-width="160"><template #default="{ row }">{{ row.sourceIp || '—' }}</template></el-table-column>
      <el-table-column label="接入方式" width="105"><template #default="{ row }">{{ modes[row.accessMode] || '未知' }}</template></el-table-column>
      <el-table-column label="结果" width="95"><template #default="{ row }"><el-tag :type="row.result === 'SUCCESS' ? 'success' : row.result === 'FAILED' ? 'danger' : 'info'" size="small">{{ results[row.result] || row.result }}</el-tag></template></el-table-column>
      <el-table-column label="详情" width="80" fixed="right"><template #default="{ row }"><el-button type="text" @click="inspect(row)">查看</el-button></template></el-table-column>
    </el-table>
    <pageable :is-page-set="false" :total="total" :current-page="page" :page-size="20" @change="load" />
    <el-dialog v-model="showDetail" title="审计详情" width="760px">
      <el-descriptions v-if="detail" :column="2" border>
        <el-descriptions-item label="操作人">{{ detail.actor }}</el-descriptions-item><el-descriptions-item label="时间">{{ detail.createdAt }}</el-descriptions-item>
        <el-descriptions-item label="来源 IP">{{ detail.sourceIp || '—' }}</el-descriptions-item><el-descriptions-item label="代理对端 IP">{{ detail.peerIp || '—' }}</el-descriptions-item>
        <el-descriptions-item label="设备 ID">{{ detail.deviceId || '—' }}</el-descriptions-item><el-descriptions-item label="Agent ID">{{ detail.agentId || '—' }}</el-descriptions-item>
        <el-descriptions-item label="Agent 地址" :span="2">{{ detail.agent ? `${detail.agent.name} · ${detail.agent.host}:${detail.agent.port}` : '—' }}</el-descriptions-item>
        <el-descriptions-item label="关联标识" :span="2">{{ detail.requestId }}</el-descriptions-item>
      </el-descriptions>
      <el-button v-if="hasExecution()" type="text" @click="openExecution">查看测试执行详情</el-button>
      <el-button v-if="detail?.sessionId" type="text" @click="router.push({ path: '/Setting/AuditSessions', query: { id: detail.sessionId } })">查看所属操作会话</el-button>
      <p v-if="detail">操作内容：{{ summary(detail.detail) }}</p>
      <p>配置前后值及操作上下文（敏感字段不保存；代理链字段仅供核对，不等于已验证来源）</p><pre class="audit-detail">{{ formatted(detail?.detail) }}</pre>
    </el-dialog>
    <el-dialog v-model="showSettings" title="审计设置" width="760px">
      <el-alert v-if="settings.dropped" :title="`本次服务启动后有 ${settings.dropped} 条日志未写入，请检查存储与队列。`" type="error" :closable="false" />
      <h4>项目审计查看授权</h4><p>仅授予该项目日志查看权限，不修改其他业务权限。</p>
      <el-form inline size="small"><el-form-item label="项目 ID"><el-input-number v-model="reader.projectId" :min="1" :controls="false" /></el-form-item><el-form-item label="账号"><el-input v-model="reader.userName" /></el-form-item><el-form-item><el-switch v-model="reader.enabled" active-text="授权" inactive-text="撤销" /></el-form-item><el-form-item><el-button type="primary" :loading="saving" @click="saveReader">保存</el-button></el-form-item></el-form>
      <el-table :data="settings.readers || []" size="small"><el-table-column label="操作内容" min-width="240" show-overflow-tooltip><template #default="{ row }">{{ summary(row.detail) }}</template></el-table-column>
      <el-table-column prop="projectId" label="项目 ID" /><el-table-column prop="userName" label="审计管理员账号" /></el-table>
      <el-alert :title="settings.authenticatedProxyEnabled ? '公网入口 IP 校验已启用：只有携带正确入口密钥的专用 IP 转发头才会被采用。' : '公网入口 IP 校验未启用；Docker NAT 环境可能只能识别转发节点。'" :type="settings.authenticatedProxyEnabled ? 'success' : 'info'" :closable="false" />
      <h4>可信代理</h4><p>逗号分隔的 IP / CIDR。保留服务内部代理网段；按实际反向代理地址追加，避免将普通客户端网段设为可信。接入方式根据最终来源 IP 推断。</p>
      <el-input v-model="trustedProxies" type="textarea" :rows="3" /><el-button style="margin-top: 12px" type="primary" :loading="saving" @click="saveProxies">保存可信代理</el-button>
    </el-dialog>
  </el-card>
</template>
<style scoped>
.audit-heading { display: flex; justify-content: space-between; align-items: center; }
.audit-filters { margin-top: 16px; }
.audit-detail { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 420px; overflow: auto; padding: 12px; background: var(--el-fill-color-light, #f5f7fa); }
</style>
