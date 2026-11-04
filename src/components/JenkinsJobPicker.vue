<script setup>
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import axios from '@/http/axios';
const props = defineProps({ connectionId: Number });
const emit = defineEmits(['select', 'close']);
const items = ref([]),
  stack = ref([]),
  query = ref(''),
  error = ref(''),
  loading = ref(false);
const current = computed(() => stack.value[stack.value.length - 1]);
const filtered = computed(() =>
  items.value.filter((item) =>
    `${item.name} ${item.jobPath} ${item.branch}`
      .toLowerCase()
      .includes(query.value.toLowerCase())
  )
);
let revision = 0;
async function load() {
  const request = ++revision;
  loading.value = true;
  error.value = '';
  items.value = [];
  query.value = '';
  try {
    const r = await axios.get('/controller/jenkinsConnections/jobs', {
      params: {
        connectionId: props.connectionId,
        path: current.value?.kind === 'folder' ? current.value.jobPath : '',
        branchParent:
          current.value?.kind === 'multibranch' ? current.value.jobPath : '',
      },
    });
    if (request !== revision) return;
    if (r.code !== 2000) throw new Error(r.message);
    items.value = r.data;
  } catch (e) {
    if (request === revision) error.value = e.message;
  } finally {
    if (request === revision) loading.value = false;
  }
}
function choose(item) {
  if (item.kind === 'job') emit('select', item);
  else {
    stack.value.push(item);
    load();
  }
}
function up() {
  stack.value.pop();
  load();
}
watch(
  () => props.connectionId,
  () => {
    stack.value = [];
    load();
  },
  { immediate: true }
);
onBeforeUnmount(() => revision++);
</script>
<template>
  <el-dialog
    :model-value="true"
    title="从 Jenkins 选择流水线"
    width="680px"
    append-to-body
    @close="emit('close')"
  >
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <div class="job-toolbar">
      <el-button :disabled="!stack.length || loading" @click="up"
        >上一级</el-button
      >
      <span
        >{{ current?.jobPath || 'Jenkins 根目录'
        }}{{ current?.kind === 'multibranch' ? ' / 选择分支' : '' }}</span
      >
      <el-button :loading="loading" @click="load">刷新</el-button>
    </div>
    <el-input
      v-model="query"
      placeholder="搜索当前目录的流水线或分支"
      clearable
    />
    <el-table
      v-loading="loading"
      :data="filtered"
      height="330"
      @row-dblclick="choose"
    >
      <el-table-column prop="name" label="名称" min-width="230" />
      <el-table-column label="类型" width="100"
        ><template #default="{ row }">{{
          row.kind === 'folder'
            ? '文件夹'
            : row.kind === 'multibranch'
            ? '多分支'
            : row.branch
            ? '分支'
            : '流水线'
        }}</template></el-table-column
      >
      <el-table-column label="操作" width="100"
        ><template #default="{ row }"
          ><el-button type="text" @click="choose(row)">{{
            row.kind === 'job'
              ? '选择'
              : row.kind === 'folder'
              ? '进入'
              : '选择分支'
          }}</el-button></template
        ></el-table-column
      >
    </el-table>
    <p class="hint">
      仅显示当前 Jenkins 账号可读取的任务。也可关闭此窗口手动填写路径。
    </p>
    <template #footer
      ><el-button @click="emit('close')">关闭</el-button></template
    >
  </el-dialog>
</template>
<style scoped>
.job-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
}
.job-toolbar span {
  flex: 1;
  overflow-wrap: anywhere;
}
.hint {
  color: #909399;
  font-size: 12px;
}
</style>
