<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import axios from '@/http/axios';
import JenkinsJobPicker from './JenkinsJobPicker.vue';
import {
  newPipeline,
  defaultPatterns,
  syncLabels,
} from './JenkinsIntegration.mjs';
const props = defineProps({ projectId: Number });
const emit = defineEmits(['synced']);
const rows = ref([]),
  connections = ref([]),
  loading = ref(false),
  busy = ref(false),
  error = ref(''),
  dialog = ref(false),
  buildDialog = ref(false),
  pickerDialog = ref(false),
  builds = ref([]),
  selected = ref(null),
  form = ref(newPipeline(props.projectId));
let revision = 0,
  timer,
  disposed = false;
async function load(quiet = false) {
  const current = ++revision;
  if (!props.projectId) {
    rows.value = [];
    return;
  }
  if (!quiet) loading.value = true;
  try {
    const r = await axios.get('/controller/jenkinsPipelines/list', {
      params: { projectId: props.projectId },
    });
    if (current !== revision || disposed) return;
    if (r.code !== 2000) throw new Error(r.message);
    const previous = rows.value;
    rows.value = r.data;
    if (
      previous.some(
        (p) =>
          p.syncState === 'RUNNING' &&
          r.data.some((n) => n.id === p.id && n.syncState === 'SUCCESS')
      )
    )
      emit('synced');
  } catch (e) {
    if (current === revision) error.value = e.message;
  } finally {
    if (current === revision) loading.value = false;
  }
}
async function edit(row) {
  error.value = '';
  try {
    const r = await axios.get('/controller/jenkinsConnections/choices');
    if (r.code !== 2000) throw new Error(r.message);
    connections.value = r.data;
    form.value = row ? { ...row } : newPipeline(props.projectId);
    pickerDialog.value = false;
    dialog.value = true;
  } catch (e) {
    error.value = e.message;
  }
}
function jobPicked(item) {
  form.value.jobPath = item.jobPath;
  form.value.branch = item.branch;
  if (!form.value.name) form.value.name = item.name;
  pickerDialog.value = false;
}
function platformChanged() {
  form.value.artifactPattern = defaultPatterns[form.value.platform];
}
async function save() {
  busy.value = true;
  error.value = '';
  try {
    const r = await axios.post('/controller/jenkinsPipelines/save', form.value);
    if (r.code !== 2000) throw new Error(r.message);
    dialog.value = false;
    ElMessage.success('流水线配置已保存');
    await load();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function sync(row, number) {
  busy.value = true;
  error.value = '';
  try {
    const r = await axios.post('/controller/jenkinsPipelines/sync', null, {
      params: { id: row.id, ...(number ? { buildNumber: number } : {}) },
    });
    if (r.code !== 2000) throw new Error(r.message);
    buildDialog.value = false;
    ElMessage.success('已提交同步任务，构建信息会展示到本项目包库，使用时下载');
    await load();
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function history(row) {
  error.value = '';
  busy.value = true;
  try {
    const r = await axios.get('/controller/jenkinsPipelines/builds', {
      params: { id: row.id },
    });
    if (r.code !== 2000) throw new Error(r.message);
    builds.value = r.data;
    selected.value = row;
    buildDialog.value = true;
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function remove(row) {
  try {
    await ElMessageBox.confirm(
      `删除流水线「${row.name}」的同步配置？已入库安装包保留。`,
      '删除流水线',
      { type: 'warning' }
    );
  } catch {
    return;
  }
  try {
    const r = await axios.delete('/controller/jenkinsPipelines/delete', {
      params: { id: row.id },
    });
    if (r.code !== 2000) throw new Error(r.message);
    await load();
  } catch (e) {
    error.value = e.message;
  }
}
watch(
  () => props.projectId,
  () => {
    rows.value = [];
    dialog.value = false;
    buildDialog.value = false;
    error.value = '';
    load();
  },
  { immediate: true }
);
timer = setInterval(() => {
  if (rows.value.some((p) => p.syncState === 'RUNNING' || p.enabled))
    load(true);
}, 3000);
onBeforeUnmount(() => {
  disposed = true;
  revision++;
  clearInterval(timer);
});
</script>
<template>
  <div class="pipeline-panel">
    <el-alert
      title="同步 Jenkins 成功构建的安装包信息；安装或下载时才拉取文件并缓存。"
      type="info"
      :closable="false"
    />
    <div class="pipeline-toolbar">
      <el-button size="small" type="primary" @click="edit()"
        >绑定流水线</el-button
      ><el-button size="small" @click="load()">刷新</el-button
      ><router-link to="/Setting/Jenkins">管理 Jenkins 连接</router-link>
    </div>
    <el-alert
      v-if="error && !dialog && !buildDialog"
      :title="error"
      type="error"
      :closable="false"
    />
    <el-table v-loading="loading" :data="rows" border>
      <el-table-column label="流水线" min-width="190"
        ><template #default="{ row }"
          ><strong>{{ row.name }}</strong>
          <div class="hint">
            {{ row.connectionName }} · {{ row.jobPath
            }}<span v-if="row.branch"> / {{ row.branch }}</span>
          </div></template
        ></el-table-column
      >
      <el-table-column label="平台 / 产物规则" min-width="170"
        ><template #default="{ row }"
          >{{ row.platform === 'Harmony' ? '鸿蒙' : row.platform }}
          <div class="hint">{{ row.artifactPattern }}</div></template
        ></el-table-column
      >
      <el-table-column label="定时同步" width="125"
        ><template #default="{ row }">{{
          row.enabled ? `每 ${row.pollMinutes} 分钟` : '已关闭'
        }}</template></el-table-column
      >
      <el-table-column label="同步状态" min-width="235"
        ><template #default="{ row }"
          ><el-tag
            :type="
              row.syncState === 'FAILED'
                ? 'danger'
                : row.syncState === 'SUCCESS'
                ? 'success'
                : 'info'
            "
            >{{ syncLabels[row.syncState] || row.syncState }}</el-tag
          ><span v-if="row.lastBuild"> #{{ row.lastBuild }}</span>
          <div class="hint">{{ row.syncDetail }}</div>
          <small>{{ row.lastSyncAt }}</small></template
        ></el-table-column
      >
      <el-table-column label="操作" width="265"
        ><template #default="{ row }"
          ><el-button
            size="mini"
            type="primary"
            :disabled="busy || row.syncState === 'RUNNING'"
            @click="sync(row)"
            >同步最新构建信息</el-button
          ><el-button
            type="text"
            :disabled="busy || row.syncState === 'RUNNING'"
            @click="history(row)"
            >历史构建</el-button
          ><el-button
            type="text"
            :disabled="row.syncState === 'RUNNING'"
            @click="edit(row)"
            >编辑</el-button
          ><el-button
            type="text"
            :disabled="row.syncState === 'RUNNING'"
            @click="remove(row)"
            >删除</el-button
          ></template
        ></el-table-column
      >
    </el-table>
    <el-dialog
      v-model="dialog"
      title="项目流水线配置"
      width="690px"
      :close-on-click-modal="false"
    >
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-form :model="form" label-width="125px" style="margin-top: 16px">
        <el-form-item label="配置名称" required
          ><el-input
            v-model="form.name"
            placeholder="例如：Android Debug"
            maxlength="128"
        /></el-form-item>
        <el-form-item label="Jenkins 连接" required
          ><el-select
            v-model="form.connectionId"
            placeholder="先在后台配置 Jenkins"
            style="width: 100%"
            @change="
              form.jobPath = '';
              form.branch = '';
              pickerDialog = false;
            "
            ><el-option
              v-for="item in connections"
              :key="item.id"
              :label="item.name"
              :value="item.id" /></el-select
        ></el-form-item>
        <el-form-item label="流水线路径" required
          ><el-input
            v-model="form.jobPath"
            placeholder="例如：ZotPaper-Android 或 folder/jobName，不填 URL"
          />
          <el-button
            type="text"
            :disabled="!form.connectionId"
            @click="pickerDialog = true"
            >从 Jenkins 选择</el-button
          >
        </el-form-item>
        <el-form-item label="多分支流水线"
          ><el-input
            v-model="form.branch"
            placeholder="普通流水线留空；多分支填写分支名，如 main 或 feature/login"
        /></el-form-item>
        <el-form-item label="平台" required
          ><el-select v-model="form.platform" @change="platformChanged"
            ><el-option label="Android" value="Android" /><el-option
              label="iOS"
              value="iOS" /><el-option
              label="鸿蒙"
              value="Harmony" /></el-select
        ></el-form-item>
        <el-form-item label="归档产物规则" required
          ><el-input
            v-model="form.artifactPattern"
            placeholder="例如：app/build/outputs/apk/debug/*.apk"
        /></el-form-item>
        <el-form-item label="定时同步"
          ><el-switch v-model="form.enabled" /><span style="margin-left: 12px"
            >每</span
          ><el-input-number
            v-model="form.pollMinutes"
            :min="1"
            :max="1440"
            size="small"
            style="margin: 0 8px"
          /><span>分钟检查最新成功构建</span></el-form-item
        >
      </el-form>
      <p class="hint">
        Jenkins 须通过 archiveArtifacts 归档 APK / IPA /
        HAP。每次最多登记10个包，单包下载上限512MiB。同步只登记信息，不下载文件；首次安装或下载时缓存。可在历史构建中选择旧版本。
      </p>
      <template #footer
        ><el-button :disabled="busy" @click="dialog = false">取消</el-button
        ><el-button type="primary" :loading="busy" @click="save"
          >保存</el-button
        ></template
      >
    </el-dialog>
    <JenkinsJobPicker
      v-if="pickerDialog && dialog"
      :connection-id="form.connectionId"
      @close="pickerDialog = false"
      @select="jobPicked"
    />
    <el-dialog v-model="buildDialog" title="选择历史成功构建" width="620px">
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-table :data="builds"
        ><el-table-column prop="number" label="构建号" /><el-table-column
          prop="result"
          label="结果"
        /><el-table-column label="操作"
          ><template #default="{ row }"
            ><el-button
              type="text"
              :disabled="busy || row.building || row.result !== 'SUCCESS'"
              @click="sync(selected, row.number)"
              >同步此构建</el-button
            ></template
          ></el-table-column
        ></el-table
      >
      <p class="hint">展示最近20次构建，仅允许同步已完成的成功构建。</p>
    </el-dialog>
  </div>
</template>
<style scoped>
.pipeline-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 16px 0;
}
.pipeline-toolbar a {
  margin-left: auto;
  color: #409eff;
}
.hint {
  color: #909399;
  font-size: 12px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  margin-top: 6px;
}
.pipeline-panel :deep(.el-button + .el-button) {
  margin-left: 6px;
}
</style>
