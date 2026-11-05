<script setup>
import axios from '@/http/axios';
import { computed, ref } from 'vue';
import { useStore } from 'vuex';
import { ElMessage } from 'element-plus';
import { useI18n } from 'vue-i18n';

const { t: $t } = useI18n();
const statusList = {
  ONLINE: {
    type: 'success',
  },
  OFFLINE: {
    type: 'info',
  },
  DISCONNECTED: {
    type: 'info',
  },
  DEBUGGING: {},
  TESTING: {},
  UNAUTHORIZED: {
    type: 'danger',
  },
  ERROR: {
    type: 'warning',
  },
};
const props = defineProps({
  status: String,
  user: String,
  udId: {
    default: '',
    type: String,
    required: false,
  },
});
const store = useStore();
const emit = defineEmits(['released']);
const releasing = ref(false);
const canRelease = computed(() => props.udId && props.status === 'DEBUGGING' &&
  !!store.state.userInfo?.userName && store.state.userInfo.userName === props.user);
const selObj = computed(() => statusList[props.status] || { type: 'danger' });
const stopDebug = async () => {
  if (releasing.value || !canRelease.value) return;
  releasing.value = true;
  try {
    const response = await axios.get('/controller/devices/stopDebug', { params: { udId: props.udId } });
    if (response.code === 2000) {
      ElMessage.success('已请求释放，请等待设备恢复空闲');
      emit('released');
    }
  } finally { releasing.value = false; }
};
</script>

<template>
  <div style="display: flex; align-items: center; gap: 8px">
    <el-tag :type="selObj.type" size="mini">
      <i v-if="status === 'TESTING'" class="el-icon-loading"></i>
      {{ status === 'DEBUGGING' ? (user || '') + ' ' : '' }}{{ $t('devices.status.' + status) }}
    </el-tag>
    <el-popconfirm
      v-if="canRelease"
      title="释放后将断开该设备的远控连接，是否继续？"
      confirm-button-text="释放"
      cancel-button-text="取消"
      icon-color="#F56C6C"
      @confirm="stopDebug"
    >
      <template #reference>
        <el-button type="text" size="mini" :loading="releasing">释放我的占用</el-button>
      </template>
    </el-popconfirm>
  </div>
</template>
