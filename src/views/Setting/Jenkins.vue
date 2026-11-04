<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import axios from '@/http/axios';
import { connectionPayload } from '@/components/JenkinsIntegration.mjs';
const rows = ref([]),
  loading = ref(false),
  busy = ref(false),
  dialog = ref(false),
  error = ref('');
const form = ref({});
async function load() {
  loading.value = true;
  try {
    const r = await axios.get('/controller/jenkinsConnections/list');
    if (r.code !== 2000) throw new Error(r.message);
    rows.value = r.data;
  } catch (e) {
    error.value = e.message;
  } finally {
    loading.value = false;
  }
}
function edit(row) {
  error.value = '';
  form.value = row
    ? { ...row, apiToken: '', clearToken: false }
    : {
        name: '',
        baseUrl: 'https://jenkins.zotpaper.cn/',
        username: '',
        apiToken: '',
        clearToken: false,
      };
  dialog.value = true;
}
async function submit(test = false) {
  busy.value = true;
  error.value = '';
  try {
    const r = await axios.post(
      `/controller/jenkinsConnections/${test ? 'test' : 'save'}`,
      connectionPayload(form.value)
    );
    if (r.code !== 2000) throw new Error(r.message);
    ElMessage.success(test ? '连接成功，API 可读取' : 'Jenkins 连接已保存');
    if (!test) {
      form.value.apiToken = '';
      dialog.value = false;
      await load();
    }
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function remove(row) {
  try {
    await ElMessageBox.confirm(
      `删除 Jenkins 连接「${row.name}」？`,
      '删除连接',
      { type: 'warning' }
    );
  } catch {
    return;
  }
  try {
    const r = await axios.delete('/controller/jenkinsConnections/delete', {
      params: { id: row.id },
    });
    if (r.code !== 2000) throw new Error(r.message);
    await load();
  } catch (e) {
    error.value = e.message;
  }
}
onMounted(load);
</script>
<template>
  <div class="jenkins-settings">
    <h3>Jenkins 集成配置</h3>
    <p class="hint">
      在此配置连接和读取凭据，再到项目的「安装包 →
      流水线配置」绑定流水线。仅需读取构建与归档产物的权限。
    </p>
    <el-alert
      v-if="error && !dialog"
      :title="error"
      type="error"
      :closable="false"
    />
    <el-button type="primary" size="small" @click="edit()"
      >新增 Jenkins</el-button
    ><el-button size="small" @click="load">刷新</el-button>
    <el-table v-loading="loading" :data="rows" style="margin-top: 16px" border>
      <el-table-column
        prop="name"
        label="名称"
        min-width="140"
      /><el-table-column
        prop="baseUrl"
        label="Jenkins 地址"
        min-width="260"
        show-overflow-tooltip
      />
      <el-table-column
        prop="username"
        label="用户名"
        min-width="140"
      /><el-table-column label="API Token" width="120"
        ><template #default="{ row }">{{
          row.hasToken ? '已配置' : '未配置'
        }}</template></el-table-column
      >
      <el-table-column
        prop="updatedAt"
        label="更新时间"
        width="175"
      /><el-table-column label="操作" width="150"
        ><template #default="{ row }"
          ><el-button type="text" @click="edit(row)">编辑 / 测试</el-button
          ><el-button type="text" @click="remove(row)"
            >删除</el-button
          ></template
        ></el-table-column
      >
    </el-table>
    <el-dialog
      v-model="dialog"
      title="Jenkins 连接"
      width="630px"
      :close-on-click-modal="false"
      @closed="form.apiToken = ''"
    >
      <el-alert v-if="error" :title="error" type="error" :closable="false" />
      <el-form :model="form" label-width="110px" style="margin-top: 16px">
        <el-form-item label="名称" required
          ><el-input
            v-model="form.name"
            maxlength="128"
            placeholder="例如：ZotPaper Jenkins"
        /></el-form-item>
        <el-form-item label="Jenkins 地址" required
          ><el-input
            v-model="form.baseUrl"
            placeholder="https://jenkins.example.com/ 或含上下文路径"
        /></el-form-item>
        <el-form-item label="用户名"
          ><el-input v-model="form.username" autocomplete="off"
        /></el-form-item>
        <el-form-item label="API Token"
          ><el-input
            v-model="form.apiToken"
            type="password"
            show-password
            autocomplete="new-password"
            :placeholder="
              form.hasToken
                ? '留空保留已保存 Token'
                : 'Jenkins 用户的 API Token'
            "
        /></el-form-item>
        <el-form-item v-if="form.hasToken" label="清除凭据"
          ><el-checkbox v-model="form.clearToken"
            >移除已保存 Token，改为匿名读取</el-checkbox
          ></el-form-item
        >
      </el-form>
      <p class="hint">
        Token
        加密保存在服务端，列表不返回密文或原文。修改地址或用户名后须重新填写
        Token。
      </p>
      <template #footer
        ><el-button :disabled="busy" @click="dialog = false">取消</el-button
        ><el-button :loading="busy" @click="submit(true)">测试连接</el-button
        ><el-button type="primary" :loading="busy" @click="submit(false)"
          >保存</el-button
        ></template
      >
    </el-dialog>
  </div>
</template>
<style scoped>
.jenkins-settings {
  padding: 20px;
}
.hint {
  color: #909399;
  line-height: 1.7;
  margin: 12px 0 18px;
}
</style>
