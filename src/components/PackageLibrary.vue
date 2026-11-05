<script setup>
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { UploadFilled, Download, Delete, Cellphone } from '@element-plus/icons';
import axios from '@/http/axios';
import { refreshJenkinsPackages } from './JenkinsPackageRefresh.mjs';
import defaultLogo from '@/assets/logo.png';
import {
  platforms,
  fileSize,
  packageFile,
  jobLabels,
  downloadProgressText,
} from './PackageLibrary.mjs';
const props = defineProps({
  projectId: Number,
  platform: { type: String, default: '' },
  deviceId: Number,
  currentDevice: Boolean,
  disabled: Boolean,
  installing: Boolean,
  revision: Number,
  jenkinsOnly: Boolean,
});
const emit = defineEmits(['install']);
const selectedPlatform = ref(props.platform || 'Android');
const rows = ref([]),
  query = ref(''),
  page = ref(1),
  total = ref(0),
  loading = ref(false),
  syncing = ref(false),
  uploading = ref(false),
  progress = ref(0),
  error = ref(''),
  preparing = ref(null);
const input = ref(null),
  selected = ref(null),
  deviceDialog = ref(false),
  devices = ref([]),
  deviceIds = ref([]),
  submitting = ref(false),
  jobs = ref([]),
  jobsDialog = ref(false);
const accept = computed(() => platforms[selectedPlatform.value].accept);
let syncRevision = 0;
let requestRevision = 0,
  polling,
  searchTimer,
  downloadTimer,
  disposed = false;
async function load() {
  const revision = ++requestRevision;
  if (!props.projectId) {
    rows.value = [];
    total.value = 0;
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const response = await axios.get('/controller/packageLibrary/list', {
      params: {
        projectId: props.projectId,
        platform: selectedPlatform.value,
        query: query.value,
        jenkinsOnly: props.jenkinsOnly,
        page: page.value,
        pageSize: 8,
      },
    });
    if (revision !== requestRevision || disposed) return;
    if (response.code !== 2000)
      throw new Error(response.message || '读取安装包失败');
    rows.value = response.data.content;
    total.value = response.data.total;
  } catch (e) {
    if (revision === requestRevision) error.value = e.message;
  } finally {
    if (revision === requestRevision) loading.value = false;
  }
}
async function refresh() {
  if (!props.jenkinsOnly) return load();
  if (syncing.value || !props.projectId) return;
  const revision = ++syncRevision;
  const current = () => !disposed && revision === syncRevision;
  syncing.value = true;
  error.value = '';
  try {
    const errors = await refreshJenkinsPackages(axios, props.projectId, selectedPlatform.value, { isCurrent: current });
    if (!current()) return;
    page.value = 1;
    await load();
    if (!current()) return;
    if (errors?.length) error.value = errors.join('；');
    else ElMessage.success('已同步 Jenkins 最新成功构建，安装包使用时下载');
  } catch (e) {
    if (current()) error.value = e.message;
  } finally {
    if (current()) syncing.value = false;
  }
}
async function upload(event) {
  const file = event.dataTransfer?.files?.[0] || event.target.files?.[0];
  if (event.target.files) event.target.value = '';
  if (!file || !props.projectId || uploading.value) return;
  const expected = accept.value;
  if (
    !file.name.toLowerCase().endsWith(expected) ||
    file.size > 512 * 1024 * 1024
  ) {
    error.value = `请选择 ${expected} 包，最大512MiB`;
    return;
  }
  uploading.value = true;
  progress.value = 0;
  error.value = '';
  try {
    const form = new FormData();
    form.append('file', file);
    form.append('projectId', props.projectId);
    const response = await axios.post(
      '/controller/packageLibrary/upload',
      form,
      {
        onUploadProgress: (e) => {
          if (e.total) progress.value = Math.round((e.loaded * 100) / e.total);
        },
      }
    );
    if (response.code !== 2000) throw new Error(response.message || '上传失败');
    ElMessage.success('已保存到安装包库');
    page.value = 1;
    await load();
  } catch (e) {
    error.value = e.message;
  } finally {
    uploading.value = false;
  }
}
async function remove(row) {
  try {
    await ElMessageBox.confirm(
      `从项目包库删除「${
        row.appName || row.filename
      }」此版本？已安装的应用不受影响。`,
      '删除安装包',
      { type: 'warning' }
    );
  } catch {
    return;
  }
  try {
    const response = await axios.delete(
      `/controller/packageLibrary/delete?id=${row.id}`
    );
    if (response.code !== 2000) throw new Error(response.message || '删除失败');
    if (rows.value.length === 1 && page.value > 1) page.value--;
    await load();
  } catch (e) {
    error.value = e.message;
  }
}
async function download(row) {
  try {
    await prepare(row);
    const file = await packageFile(row);
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = row.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    error.value = e.message;
  }
}
async function prepare(row) {
  if (row.cached !== false) return row;
  if (preparing.value) throw new Error('已有安装包正在准备，请稍后');
  preparing.value = row.id;
  error.value = '';
  try {
    const r = await axios.post('/controller/packageLibrary/prepare', null, {
      params: { id: row.id },
    });
    if (r.code !== 2000) throw new Error(r.message);
    let prepared = r.data;
    Object.assign(row, prepared);
    const deadline = Date.now() + 12 * 60 * 1000;
    while (!prepared.cached) {
      if (prepared.cacheState === 'FAILED')
        throw new Error(prepared.cacheError || '安装包下载失败，请重试');
      if (Date.now() > deadline || disposed)
        throw new Error('等待下载超时，请刷新后重试');
      await new Promise((resolve) => setTimeout(resolve, 1500));
      const status = await axios.get('/controller/packageLibrary/status', {
        params: { id: row.id },
      });
      if (status.code !== 2000) throw new Error(status.message);
      prepared = status.data;
      Object.assign(row, prepared);
    }
    if (disposed) throw new Error('页面已切换，请在当前页面继续操作');
    Object.assign(row, prepared);
    return row;
  } finally {
    preparing.value = null;
  }
}
async function installHere(row) {
  if (props.disabled || props.installing) return;
  try {
    emit('install', await prepare(row));
  } catch (e) {
    error.value = e.message;
  }
}
async function chooseDevices(row) {
  selected.value = row;
  deviceIds.value = [];
  error.value = '';
  try {
    const response = await axios.get('/controller/devices/listAll', {
      params: { platform: platforms[row.platform].type },
    });
    if (response.code !== 2000)
      throw new Error(response.message || '无法读取设备');
    devices.value = response.data;
    deviceDialog.value = true;
  } catch (e) {
    error.value = e.message;
  }
}
async function installDevices() {
  submitting.value = true;
  try {
    await prepare(selected.value);
    const response = await axios.post(
      `/controller/packageLibrary/install?id=${selected.value.id}`,
      deviceIds.value
    );
    if (response.code !== 2000)
      throw new Error(response.message || '创建任务失败');
    deviceDialog.value = false;
    await showJobs(selected.value);
  } catch (e) {
    error.value = e.message;
  } finally {
    submitting.value = false;
  }
}
async function retryJob(job) {
  submitting.value = true;
  try {
    await prepare(selected.value);
    const response = await axios.post(
      `/controller/packageLibrary/install?id=${selected.value.id}`,
      [job.deviceId]
    );
    if (response.code !== 2000) throw new Error(response.message || '重试失败');
    await refreshJobs();
  } catch (e) {
    error.value = e.message;
  } finally {
    submitting.value = false;
  }
}
async function refreshJobs() {
  if (!selected.value || !jobsDialog.value) return;
  const packageId = selected.value.id;
  try {
    const response = await axios.get('/controller/packageLibrary/jobs', {
      params: { packageId },
    });
    if (
      !disposed &&
      jobsDialog.value &&
      selected.value?.id === packageId &&
      response.code === 2000
    )
      jobs.value = response.data;
  } catch (e) {
    error.value = e.message;
  }
}
async function showJobs(row) {
  selected.value = row;
  jobs.value = [];
  jobsDialog.value = true;
  await refreshJobs();
}
watch(jobsDialog, (value) => {
  clearInterval(polling);
  if (value) polling = setInterval(refreshJobs, 2500);
});
watch(query, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    page.value = 1;
    load();
  }, 250);
});
watch(
  () => [props.projectId, props.platform, props.revision, props.jenkinsOnly],
  () => {
    syncRevision++;
    syncing.value = false;
    selectedPlatform.value = props.platform || selectedPlatform.value;
    page.value = 1;
    load();
  },
  { immediate: true }
);
function switchPlatform() {
  syncRevision++;
  syncing.value = false;
  page.value = 1;
  load();
}
// Reopening a tab during a server-side download must resume observing it without restarting it.
downloadTimer = setInterval(async () => {
  for (const row of rows.value.filter(
    (item) => item.cacheState === 'DOWNLOADING'
  )) {
    try {
      const status = await axios.get('/controller/packageLibrary/status', {
        params: { id: row.id },
      });
      if (!disposed && status.code === 2000) Object.assign(row, status.data);
    } catch {
      /* The next poll or explicit refresh retries observation only. */
    }
  }
}, 1500);
onBeforeUnmount(() => {
  disposed = true;
  syncRevision++;
  requestRevision++;
  clearInterval(polling);
  clearTimeout(searchTimer);
  clearInterval(downloadTimer);
});
defineExpose({ refresh: load });
</script>
<template>
  <div class="package-library">
    <el-alert
      v-if="!projectId"
      title="请先选择所属项目，再上传或查看历史安装包"
      type="info"
      :closable="false"
    />
    <template v-else>
      <div class="library-toolbar">
        <el-radio-group
          v-if="!platform"
          v-model="selectedPlatform"
          size="small"
          @change="switchPlatform"
        >
          <el-radio-button label="Android" /><el-radio-button
            label="iOS"
          /><el-radio-button label="Harmony">鸿蒙</el-radio-button>
        </el-radio-group>
        <strong v-else
          >{{ platform === 'Harmony' ? '鸿蒙' : platform }}
          {{ jenkinsOnly ? 'Jenkins 构建产物' : '安装包库' }}</strong
        >
        <el-input
          v-model="query"
          clearable
          size="small"
          placeholder="搜索应用名、包名、版本或文件名"
          class="library-search"
        />
        <el-button size="small" :loading="loading || syncing" @click="refresh"
          >{{ syncing ? '同步中…' : jenkinsOnly ? '同步并刷新' : '刷新' }}</el-button
        >
      </div>
      <el-alert
        v-if="syncing"
        title="正在同步 Jenkins 最新成功构建信息，安装包在使用时下载。"
        type="info"
        :closable="false"
        style="margin-bottom: 12px"
      />
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
        style="margin-bottom: 12px"
      />
      <el-alert
        v-if="preparing"
        title="首次使用：正在从 Jenkins 下载并解析安装包，完成后继续操作，后续复用缓存。"
        type="info"
        :closable="false"
        style="margin-bottom: 12px"
      />
      <el-alert
        v-if="installing"
        title="正在安装到当前设备，请等待设备返回安装结果。安装完成后按钮会自动恢复。"
        type="info"
        :closable="false"
        show-icon
        style="margin-bottom: 12px"
      />
      <input ref="input" type="file" :accept="accept" hidden @change="upload" />
      <div v-loading="loading" class="package-grid">
        <button
          v-if="!jenkinsOnly"
          class="upload-card"
          :disabled="uploading"
          @click="input.click()"
          @dragover.prevent
          @drop.prevent="upload"
        >
          <el-icon :size="44"><UploadFilled /></el-icon
          ><span>{{ uploading ? '正在上传并解析…' : '本地上传安装包' }}</span>
          <small
            >{{ accept.toUpperCase() }} · 不超过512MiB ·
            上传后保留历史版本</small
          >
          <el-progress
            v-if="uploading"
            :percentage="progress"
            style="width: 80%"
          />
        </button>
        <article v-for="row in rows" :key="row.id" class="package-card">
          <div class="package-card-header">
            <strong :title="row.appName || row.filename">{{
              row.appName || row.filename
            }}</strong>
            <div class="card-actions">
              <el-button
                type="text"
                title="下载安装包"
                :disabled="!!preparing"
                @click="download(row)"
                ><el-icon><Download /></el-icon
              ></el-button>
              <el-button
                type="text"
                title="删除此版本"
                :disabled="row.cacheState === 'DOWNLOADING'"
                @click="remove(row)"
                ><el-icon><Delete /></el-icon
              ></el-button>
            </div>
          </div>
          <el-tag v-if="row.cached === false" size="small" type="info">{{
            preparing === row.id || row.cacheState === 'DOWNLOADING'
              ? '正在下载并解析…'
              : row.cacheState === 'FAILED'
              ? '下载失败，可重试'
              : '按需下载 · 尚未缓存'
          }}</el-tag>
          <div v-if="row.cacheState === 'FAILED'" class="hint">
            {{ row.cacheError }}
          </div>
          <div v-if="jenkinsOnly" class="hint">
            <div v-for="source in row.jenkinsSources" :key="source.id">
              {{ source.pipelineName }} · #{{ source.buildNumber
              }}{{ source.branch ? ` · ${source.branch}` : '' }}
            </div>
            <span v-if="row.cached">已保存到安装包库</span>
          </div>
          <div
            v-if="
              row.downloadProgress && !row.cached && row.cacheState !== 'FAILED'
            "
            class="download-progress"
            role="status"
          >
            <el-progress
              :percentage="row.downloadProgress.percent || 0"
              :show-text="row.downloadProgress.percent != null"
            />
            <small>{{ downloadProgressText(row.downloadProgress) }}</small>
          </div>
          <div class="package-summary">
            <div
              class="package-icon"
              :style="
                row.iconBackground
                  ? { backgroundImage: `url(${row.iconBackground})` }
                  : {}
              "
            >
              <img
                :src="row.icon || defaultLogo"
                alt="应用图标"
                @error="(event) => (event.target.src = defaultLogo)"
              />
            </div>
            <div class="package-fields">
              <div :title="row.bundleId || ''">
                <span>包名</span>
                {{
                  row.bundleId || (row.cached === false ? '下载后解析' : '未知')
                }}
              </div>
              <div>
                <span>版本</span>
                {{
                  row.versionName ||
                  (row.cached === false ? '下载后解析' : '未知')
                }}
                <small v-if="row.versionCode">({{ row.versionCode }})</small>
              </div>
              <div><span>应用类型</span> {{ row.packageType }}</div>
              <div :title="row.deviceTypes || ''">
                <span>设备类型</span> {{ row.deviceTypes || '未知' }}
              </div>
              <el-popover placement="bottom-start" :width="330" trigger="click">
                <div class="package-details">
                  <p><span>文件大小</span>{{ fileSize(row.size) }}</p>
                  <p><span>时间</span>{{ row.uploadedAt }}</p>
                  <p>
                    <span>{{
                      row.platform === 'iOS' ? '最低系统' : 'API Level'
                    }}</span
                    >{{ row.minSystem || '未知' }}
                  </p>
                  <p><span>构建号</span>{{ row.versionCode || '未知' }}</p>
                  <p class="detail-filename">{{ row.filename }}</p>
                  <div
                    v-for="source in row.jenkinsSources"
                    :key="source.id"
                    class="jenkins-source"
                  >
                    <p>
                      Jenkins · {{ source.pipelineName }} #{{
                        source.buildNumber
                      }}
                    </p>
                    <p v-if="source.branch">分支：{{ source.branch }}</p>
                    <p>
                      <a
                        :href="source.buildUrl"
                        target="_blank"
                        rel="noopener noreferrer"
                        >查看构建</a
                      >
                    </p>
                  </div>
                  <p v-if="row.parseWarning">{{ row.parseWarning }}</p>
                </div>
                <template #reference
                  ><el-button type="text">更多</el-button></template
                >
              </el-popover>
            </div>
          </div>
          <div class="package-footer">
            <el-button
              v-if="deviceId || currentDevice"
              size="mini"
              type="primary"
              :disabled="disabled || installing || !!preparing"
              :loading="installing"
              @click="installHere(row)"
              >{{ installing ? '安装中…' : '安装到当前设备' }}</el-button
            >
            <el-button
              size="mini"
              :disabled="!!preparing"
              @click="chooseDevices(row)"
              ><el-icon><Cellphone /></el-icon> 选择设备安装</el-button
            >
            <el-button type="text" size="mini" @click="showJobs(row)"
              >安装记录</el-button
            >
          </div>
        </article>
      </div>
      <div v-if="!loading && !rows.length" class="library-empty">
        {{
          jenkinsOnly
            ? '暂无 Jenkins 构建产物，请在项目安装包页面配置流水线并同步构建信息'
            : '暂无已保存安装包，可本地上传或在持续集成管理安装中下载保存'
        }}
      </div>
      <el-pagination
        v-if="total > 8"
        background
        layout="total, prev, pager, next"
        :total="total"
        :page-size="8"
        :current-page="page"
        @current-change="
          (value) => {
            page = value;
            load();
          }
        "
      />
    </template>
    <el-dialog
      v-model="deviceDialog"
      title="选择设备安装"
      width="640px"
      append-to-body
    >
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <p>
        安装包：{{ selected?.appName || selected?.filename }} ·
        {{ selected?.versionName || '未知版本' }}。仅可选择在线空闲设备。
      </p>
      <el-checkbox-group v-model="deviceIds"
        ><div v-for="device in devices" :key="device.id" class="device-choice">
          <el-checkbox :label="device.id" :disabled="device.status !== 'ONLINE'"
            >{{ device.nickName || device.name || device.model }} ·
            {{ device.udId }} · {{ device.status }}</el-checkbox
          >
        </div></el-checkbox-group
      >
      <p v-if="!devices.length">暂无此平台设备</p>
      <template #footer
        ><el-button @click="deviceDialog = false">取消</el-button
        ><el-button
          type="primary"
          :disabled="!deviceIds.length"
          :loading="submitting"
          @click="installDevices"
          >安装到 {{ deviceIds.length }} 台设备</el-button
        ></template
      >
    </el-dialog>
    <el-dialog
      v-model="jobsDialog"
      title="安装记录"
      width="760px"
      append-to-body
    >
      <el-alert
        v-if="error"
        :title="error"
        type="error"
        :closable="false"
      /><el-table :data="jobs"
        ><el-table-column
          prop="deviceId"
          label="设备 ID"
          width="85"
        /><el-table-column label="状态" width="110"
          ><template #default="{ row }"
            ><el-tag
              :type="
                row.status === 'SUCCESS'
                  ? 'success'
                  : row.status === 'FAILED'
                  ? 'danger'
                  : 'info'
              "
              >{{ jobLabels[row.status] || row.status }}</el-tag
            ></template
          ></el-table-column
        ><el-table-column prop="detail" label="详情" /><el-table-column
          prop="createdAt"
          label="时间"
          width="170"
        /><el-table-column width="75"
          ><template #default="{ row }"
            ><el-button
              v-if="row.status === 'FAILED'"
              type="text"
              :disabled="submitting"
              @click="retryJob(row)"
              >重试</el-button
            ></template
          ></el-table-column
        ></el-table
      >
      <el-button size="small" style="margin-top: 12px" @click="refreshJobs"
        >刷新结果</el-button
      >
    </el-dialog>
  </div>
</template>
<style scoped>
.download-progress {
  margin: 10px 0;
  color: #909399;
}
.hint {
  color: #909399;
  font-size: 12px;
  margin: 6px 0;
  overflow-wrap: anywhere;
}
.library-toolbar {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.library-search {
  max-width: 310px;
  margin-left: auto;
}
.package-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 350px), 1fr));
  gap: 18px;
}
.upload-card,
.package-card {
  box-sizing: border-box;
  min-height: 260px;
  border: 1px solid #e2e5eb;
  border-radius: 5px;
  background: #fff;
}
.package-card {
  padding: 20px;
  display: flex;
  flex-direction: column;
}
.package-card:hover {
  border-color: #409eff;
}
.upload-card {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 15px;
  color: #909399;
  background: #f7f8fa;
  cursor: pointer;
  font-size: 16px;
}
.upload-card small {
  font-size: 12px;
  padding: 0 10px;
}
.package-card-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 18px;
}
.package-card-header strong {
  font-size: 18px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}
.card-actions {
  display: flex;
}
.card-actions .el-button {
  padding: 0;
  font-size: 17px;
}
.package-summary {
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
}
.package-icon {
  width: 76px;
  height: 76px;
  flex-shrink: 0;
  border-radius: 10px;
  background-size: cover;
  overflow: hidden;
}
.package-icon img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.package-fields {
  min-width: 0;
  flex: 1;
}
.package-fields > div {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 27px;
  font-size: 14px;
}
.package-fields span,
.package-details span {
  color: #909399;
  margin-right: 6px;
}
.package-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: auto;
  padding-top: 12px;
}
.package-footer .el-button {
  margin-left: 0;
}
.package-details p {
  margin: 10px 0;
  line-height: 1.5;
}
.detail-filename {
  overflow-wrap: anywhere;
  color: #909399;
  font-size: 12px;
}
.library-empty {
  padding: 20px;
  color: #909399;
  text-align: center;
}
.el-pagination {
  margin-top: 20px;
  text-align: right;
}
.device-choice {
  margin: 12px 0;
}
</style>
