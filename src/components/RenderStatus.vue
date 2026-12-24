<script setup>
import axios from '@/http/axios';
import { computed, onBeforeUnmount, ref } from 'vue';
import { useStore } from 'vuex';
import { ElMessage, ElMessageBox } from 'element-plus';
import { releaseConfirmation, releaseExpectation, waitForDeviceRelease } from './DeviceOccupationRelease.mjs';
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
  deviceId: Number,
});
const store = useStore();
const emit = defineEmits(['released']);
const preparing = ref(false);
const releasing = ref(false);
const isAdmin = computed(() => store.state.userInfo?.roleName === 'SUPER_ADMIN');
const canRelease = computed(() => props.deviceId && props.status === 'DEBUGGING' && (
  isAdmin.value || (!!store.state.userInfo?.userName && store.state.userInfo.userName === props.user)
));
const selObj = computed(() => statusList[props.status] || { type: 'danger' });
const endpoint = '/controller/devices/occupation-release';
let mounted = true;
onBeforeUnmount(() => { mounted = false; });

function unwrap(response) {
  if (response.code !== 2000 || !response.data?.state) {
    throw new Error(response.code === 1003 ? '无权释放此设备占用' : response.message || '无法确认设备占用状态');
  }
  return response.data;
}

async function release() {
  if (preparing.value || releasing.value || !canRelease.value) return;
  const deviceId = props.deviceId;
  const isActive = () => mounted && props.deviceId === deviceId;
  const config = { params: { deviceId }, timeout: 8000, deviceGroupRequest: true };
  const inspect = async () => unwrap(await axios.get(endpoint, config));
  preparing.value = true;
  try {
    const occupation = await inspect();
    if (!isActive()) return;
    if (occupation.state === 'AVAILABLE') {
      ElMessage.info('设备已空闲');
      emit('released');
      return;
    }
    if (occupation.state === 'UNAVAILABLE') {
      ElMessage.warning('设备当前不可用，请刷新后查看');
      emit('released');
      return;
    }
    if (occupation.state !== 'ENDING') {
      await ElMessageBox.confirm(releaseConfirmation(occupation), '释放设备占用', {
        confirmButtonText: '释放', cancelButtonText: '取消', type: 'warning',
      });
      if (!isActive()) return;
    }
    releasing.value = true;
    if (occupation.state !== 'ENDING') {
      const accepted = unwrap(await axios.post(endpoint, releaseExpectation(occupation), config));
      if (accepted.state !== 'ENDING' && accepted.state !== 'ENDED') throw new Error('服务端未确认释放请求');
    }
    const outcome = await waitForDeviceRelease(inspect, occupation, { isActive });
    if (!isActive()) return;
    if (outcome === 'AVAILABLE') ElMessage.success('设备已释放，可以重新使用');
    else if (outcome === 'CHANGED') ElMessage.warning('已有新的设备占用，请刷新查看');
    else if (outcome === 'UNAVAILABLE') ElMessage.warning('设备当前不可用，请检查设备连接');
    else if (outcome === 'UNCONFIRMED') ElMessage.warning('暂未确认设备释放，请刷新查看；若仍占用，可重试');
    emit('released');
  } catch (error) {
    if (isActive() && error !== 'cancel' && error !== 'close') {
      ElMessage.error(error.response || error.request ? '无法确认释放结果，请刷新后检查设备状态' : error.message || '释放失败，请重试');
      emit('released');
    }
  } finally {
    preparing.value = false;
    releasing.value = false;
  }
}
</script>

<template>
  <div style="display: flex; align-items: center; gap: 8px">
    <el-tag :type="selObj.type" size="mini">
      <i v-if="status === 'TESTING'" class="el-icon-loading"></i>
      {{ status === 'DEBUGGING' ? (user || '') + ' ' : '' }}{{ $t('devices.status.' + status) }}
    </el-tag>
    <el-tag v-if="releasing" type="warning" size="mini">释放中</el-tag>
    <el-button v-else-if="canRelease" type="text" size="mini" :loading="preparing" @click="release">
      {{ store.state.userInfo?.userName === user ? '释放我的占用' : '强制释放' }}
    </el-button>
  </div>
</template>
