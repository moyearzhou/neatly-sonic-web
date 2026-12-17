<script setup>
import { ref, watch } from 'vue';
import axios from '@/http/axios';
import { ElMessage } from 'element-plus';

const props = defineProps({ user: { type: Object, required: true } });
const resource = '/controller/device-assignments';
const grants = ref([]);
const deviceId = ref(null);
const monitor = ref(false);
const control = ref(false);
const busy = ref(false);
const failed = ref(false);

async function load() {
  const { id: userId } = props.user;
  const response = await axios.get(resource, { params: { userId } });
  if (props.user.id === userId) grants.value = response.code === 2000 ? response.data : [];
}

watch(() => props.user.id, async () => {
  try { await load(); } catch { failed.value = true; }
}, { immediate: true });

function edit(row) {
  deviceId.value = row.deviceId;
  monitor.value = row.monitor;
  control.value = row.control;
}

async function mutate(revoke, id) {
  if (busy.value || !Number.isInteger(id) || id <= 0) return;
  busy.value = true;
  const userId = props.user.id;
  try {
    const response = revoke
      ? await axios.delete(resource, { params: { userId, deviceId: id } })
      : await axios.put(resource, { userId, deviceId: id, monitor: monitor.value, control: control.value });
    if (response.code === 2000) {
      await load();
      ElMessage.success(revoke ? '设备分配已撤销' : '设备分配已保存');
    }
  } catch {
    ElMessage.error('设备分配保存失败');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <el-alert v-if="failed" title="无法读取设备分配" type="error" :closable="false" />
  <template v-else>
    <el-form inline>
      <el-form-item label="设备 ID">
        <el-input-number v-model="deviceId" :min="1" :precision="0" controls-position="right" />
      </el-form-item>
      <el-form-item>
        <el-checkbox v-model="monitor">监看</el-checkbox>
        <el-checkbox v-model="control">控制</el-checkbox>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :loading="busy" :disabled="!deviceId" @click="mutate(false, deviceId)">保存分配</el-button>
      </el-form-item>
    </el-form>
    <el-table :data="grants" empty-text="没有分配的设备">
      <el-table-column label="设备 ID" prop="deviceId" />
      <el-table-column label="监看"><template #default="{ row }">{{ row.monitor ? '允许' : '关闭' }}</template></el-table-column>
      <el-table-column label="控制"><template #default="{ row }">{{ row.control ? '允许' : '关闭' }}</template></el-table-column>
      <el-table-column label="操作" min-width="150">
        <template #default="{ row }">
          <el-button size="small" :disabled="busy" @click="edit(row)">编辑</el-button>
          <el-button size="small" :disabled="busy" @click="mutate(true, row.deviceId)">撤销</el-button>
        </template>
      </el-table-column>
    </el-table>
  </template>
</template>
