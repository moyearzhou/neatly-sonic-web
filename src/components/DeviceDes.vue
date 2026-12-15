<script setup>
import { computed, ref, onMounted, onUnmounted, watch } from 'vue';
import { iosDeviceStatus } from './IOSDeviceStatus.mjs';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import ColorImg from '@/components/ColorImg.vue';
import { useRouter } from 'vue-router';
import RenderStatus from './RenderStatus.vue';
import RenderDeviceName from './RenderDeviceName.vue';
import DeviceScreen from './DeviceScreen.vue';
import axios from '../http/axios';

const router = useRouter();
const { t: $t } = useI18n();
const img = import.meta.globEager('./../assets/img/*');
const props = defineProps({
  device: Object,
  agentList: Array,
  detail: {
    type: Boolean,
    default: false,
  },
});
const emit = defineEmits(['flush']);
const iosRuntime = ref({});
const capturingCover = ref(false);
const captureCover = async () => {
  if (capturingCover.value) return;
  capturingCover.value = true;
  try {
    const response = await axios.post('/controller/devices/captureCover', null,
      { params: { id: props.device.id }, timeout: 210000 });
    if (response.code === 2000) {
      Object.assign(props.device, response.data);
      ElMessage.success($t('devices.cover.saved'));
      emit('flush');
    }
  } catch { /* The shared interceptor reports transport failures; keep the previous cover. */ }
  finally { capturingCover.value = false; }
};
const now = ref(Date.now());
let runtimeTimer;
let runtimeRevision = 0;
let runtimeStopped = false;
const loadIosRuntime = async () => {
  if (props.device.platform !== 2 || runtimeStopped) return;
  const revision = ++runtimeRevision;
  try {
    const response = await axios.get('/controller/devices/iosRuntime', { params: { 'ids[]': props.device.id }, timeout: 10000 });
    if (!runtimeStopped && revision === runtimeRevision) iosRuntime.value = response.code === 2000 ? response.data?.[props.device.id] || {} : {};
  } catch { if (revision === runtimeRevision) iosRuntime.value = {}; }
  now.value = Date.now();
};
const iosStatus = computed(() => iosDeviceStatus(iosRuntime.value, props.device.status, now.value));
const batteryLevel = computed(() => props.device.platform === 2 ? iosRuntime.value.level ?? props.device.level : props.device.level);
const batteryTemperature = computed(() => props.device.platform === 2 ? iosRuntime.value.temperature ?? props.device.temperature : props.device.temperature);
watch(() => props.device.id, () => { iosRuntime.value = {}; loadIosRuntime(); });
onMounted(() => { loadIosRuntime(); runtimeTimer = setInterval(loadIosRuntime, 15000); });
onUnmounted(() => { runtimeStopped = true; runtimeRevision++; clearInterval(runtimeTimer); });
const upload = (content) => {
  const formData = new FormData();
  formData.append('file', content.file);
  formData.append('type', 'keepFiles');
  axios
    .post('/folder/upload', formData, {
      headers: { 'Content-type': 'multipart/form-data' },
    })
    .then((resp) => {
      if (resp.code === 2000) {
        updateImg(content.data.id, resp.data);
      }
    });
};
const beforeAvatarUpload = (file) => {
  if (file.name.endsWith('.jpg') || file.name.endsWith('.png')) {
    return true;
  }
  ElMessage.error({
    message: $t('dialog.suffixError'),
  });
  return false;
};
const updateImg = (id, imgUrl) => {
  axios.put('/controller/devices/updateImg', { id, imgUrl }).then((resp) => {
    if (resp.code === 2000) {
      ElMessage.success({
        message: resp.message,
      });
      emit('flush');
    }
  });
};
const saveDetail = (device) => {
  axios
    .put('/controller/devices/saveDetail', {
      id: device.id,
      password: device.password,
      nickName: device.nickName,
    })
    .then((resp) => {
      if (resp.code === 2000) {
        ElMessage.success({
          message: resp.message,
        });
      }
    });
};
const deleteDevice = (id) => {
  axios.delete('/controller/devices', { params: { id } }).then((resp) => {
    if (resp.code === 2000) {
      ElMessage.success({
        message: resp.message,
      });
      emit('flush');
    }
  });
};
const jump = (id, platform) => {
  let routeData;
  if (platform === 1) {
    routeData = router.resolve({
      path: `/AndroidRemote/${id}`,
      query: props.device.status === 'ONLINE' ? { startSession: '1' } : undefined,
    });
  } else if (platform === 6) {
    routeData = router.resolve({ path: `/HarmonyRemote/${id}` });
  } else {
    routeData = router.resolve({
      path: `/IOSRemote/${id}`,
    });
  }
  window.open(routeData.href, '_blank');
};
const reboot = (id) => {
  axios.get('/transport/exchange/reboot', { params: { id } }).then((resp) => {
    if (resp.code === 2000) {
      ElMessage.success({
        message: resp.message,
      });
    }
  });
};
const getPhoneImg = (name, url) => {
  let result;
  if (url === null || !url || (url && url.length === 0)) {
    result = img[props.device.deviceType === 'TABLET' ? './../assets/img/tablet.svg' : './../assets/img/default.png'].default;
  } else {
    result = url;
  }
  return result;
};
const getImg = (name) => {
  let result;
  if (name === 'meizu') {
    name = 'Meizu';
  }
  if (name === 'LENOVO') {
    name = 'Lenovo';
  }
  try {
    result = img[`./../assets/img/${name}.jpg`].default;
  } catch {
    result = img['./../assets/img/unName.jpg'].default;
  }
  return result;
};
const findAgentById = (id) => {
  let result = $t('form.unknown');
  for (const i in props.agentList) {
    if (props.agentList[i].id === id) {
      result = props.agentList[i].name;
      break;
    }
  }
  return result;
};
</script>

<template>
  <el-card
    shadow="hover"
    :body-style="{ padding: '15px 20px 15px 10px' }"
    class="device-card"
  >
    <template #header>
      <div style="display: flex; justify-content: space-between">
        <RenderDeviceName :device="device"></RenderDeviceName>
        <RenderStatus
          :status="device.status"
          :user="device.user"
          :ud-id="device.udId"
          @released="emit('flush')"
        ></RenderStatus>
      </div>
    </template>
    <el-row>
      <el-col :span="10">
        <div style="text-align: center; position: relative; padding-bottom: 25px">
          <DeviceScreen :device="device" :exterior="getPhoneImg(device.model, device.imgUrl)" />
          <div style="position: absolute; left: 0; right: 0; bottom: 5px">
            <el-tag size="mini" type="info">{{ $t('devices.types.' + (device.deviceType || 'UNKNOWN')) }}</el-tag>
          </div>
        </div>
      </el-col>
      <el-col :span="14">
        <el-form
          label-position="left"
          class="device-form"
          label-width="70px"
          style="margin: 0 0 15px 10px; white-space: nowrap"
        >
          <el-form-item v-if="!detail" :label="$t('devices.form.model')">
            <div>{{ device.model }}</div>
          </el-form-item>
          <el-form-item :label="$t('devices.form.manufacturer')">
            <img
              v-if="
                device.manufacturer === 'HUAWEI' ||
                device.manufacturer === 'samsung' ||
                device.manufacturer === 'OnePlus' ||
                device.manufacturer === 'GIONEE' ||
                device.manufacturer === 'motorola' ||
                device.manufacturer === 'HONOR'
              "
              style="width: 80px"
              :src="getImg(device.manufacturer)"
            />
            <img
              v-else-if="
                device.manufacturer === 'Xiaomi' ||
                device.manufacturer === 'LGE' ||
                device.manufacturer === 'HTC' ||
                device.manufacturer === 'deltainno'
              "
              style="width: 30px"
              :src="getImg(device.manufacturer)"
            />
            <img
              v-else-if="
                device.manufacturer === 'blackshark' ||
                device.manufacturer === 'APPLE'
              "
              style="width: 22px"
              :src="getImg(device.manufacturer)"
            />
            <img
              v-else-if="
                getImg(device.manufacturer) ==
                img['./../assets/img/unName.jpg'].default
              "
              style="width: 30px"
              :src="getImg(device.manufacturer)"
            />
            <img
              v-else
              style="width: 70px"
              :src="getImg(device.manufacturer)"
            />
          </el-form-item>
          <el-form-item :label="$t('devices.form.system')">
            <span v-if="device.platform === 1">
              <img
                v-if="device['isHm'] === 0"
                style="width: 30px"
                :src="getImg('ANDROID')"
              />
              <img
                v-if="device['isHm'] === 1"
                style="width: 22px"
                :src="getImg('HarmonyOs')"
              />
            </span>
            <img
              v-if="device.platform === 2"
              style="width: 22px"
              :src="getImg('IOS')"
            />
            <img
              v-if="device.platform === 6"
              style="width: 30px"
              :src="img['./../assets/img/huawei-symbol.png'].default"
              alt="HarmonyOS NEXT"
              title="HarmonyOS NEXT"
            />
            <span style="margin-left: 6px">{{ device.version }}</span>
          </el-form-item>
          <el-form-item :label="$t('devices.form.battery.level')">
            <div
              :style="{
                position: 'relative',
                display: 'flex',
                'align-items': 'center',
                color:
                  (device.platform === 2 && iosStatus.stale) ? '#909399' : batteryLevel === 0 ||
                  (device.status !== 'ONLINE' &&
                    device.status !== 'DEBUGGING' &&
                    device.status !== 'TESTING')
                    ? '#606266'
                    : batteryLevel <= 30
                    ? '#F56C6C'
                    : batteryLevel <= 70
                    ? '#E6A23C'
                    : '#67C23A',
              }"
            >
              <ColorImg
                v-if="
                  batteryLevel !== 0 &&
                  (device.status === 'ONLINE' ||
                    device.status === 'DEBUGGING' ||
                    device.status === 'TESTING')
                "
                style="margin-right: 5px"
                :src="
                  batteryLevel <= 25
                    ? img['./../assets/img/powerLow.png'].default
                    : batteryLevel <= 50
                    ? img['./../assets/img/powerMid.png'].default
                    : batteryLevel <= 75
                    ? img['./../assets/img/powerHigh.png'].default
                    : img['./../assets/img/powerFull.png'].default
                "
                :width="20"
                :height="20"
                :color="
                  (device.platform === 2 && iosStatus.stale) ? '#909399' : batteryLevel === 0
                    ? '#606266'
                    : batteryLevel <= 30
                    ? '#F56C6C'
                    : batteryLevel <= 70
                    ? '#E6A23C'
                    : '#67C23A'
                "
              />
              {{
                batteryLevel === 0 ||
                (device.status !== 'ONLINE' &&
                  device.status !== 'DEBUGGING' &&
                  device.status !== 'TESTING')
                  ? $t('form.unknown')
                  : batteryLevel
              }}
            </div>
          </el-form-item>
          <el-form-item :label="$t('devices.form.battery.temperature')">
            <div
              :style="{
                position: 'relative',
                display: 'flex',
                'align-items': 'center',
                color:
                  (device.platform === 2 && iosStatus.stale) ? '#909399' : device.status !== 'ONLINE' &&
                  device.status !== 'DEBUGGING' &&
                  device.status !== 'TESTING'
                    ? '#606266'
                    : batteryTemperature < 300
                    ? '#67C23A'
                    : batteryTemperature < 350
                    ? '#E6A23C'
                    : '#F56C6C',
              }"
            >
              <ColorImg
                v-if="
                  batteryTemperature !== 0 &&
                  (device.status === 'ONLINE' ||
                    device.status === 'DEBUGGING' ||
                    device.status === 'TESTING')
                "
                style="margin-left: -4px; margin-right: 3px"
                :src="img['./../assets/img/tem.png'].default"
                :width="20"
                :height="20"
                :color="
                  (device.platform === 2 && iosStatus.stale) ? '#909399' : batteryTemperature === 0
                    ? '#606266'
                    : batteryTemperature < 300
                    ? '#67C23A'
                    : batteryTemperature < 350
                    ? '#E6A23C'
                    : '#F56C6C'
                "
              />
              {{
                batteryTemperature === 0 ||
                (device.status !== 'ONLINE' &&
                  device.status !== 'DEBUGGING' &&
                  device.status !== 'TESTING')
                  ? $t('form.unknown')
                  : (batteryTemperature / 10).toFixed(1) + ' ℃'
              }}
            </div>
          </el-form-item>
          <el-form-item :label="$t('devices.form.agent')">
            <div>{{ findAgentById(device.agentId) }}</div>
          </el-form-item>
        </el-form>
      </el-col>
    </el-row>
    <div style="text-align: center">
      <el-button
        type="primary"
        size="mini"
        :disabled="device.status !== 'ONLINE' && !(device.platform === 1 && ['DEBUGGING', 'TESTING'].includes(device.status))"
        @click="jump(device.id, device.platform)"
        >{{ device.status === 'ONLINE' ? $t('devices.useRightNow') : '监看' }}
      </el-button>
      <el-popover placement="top" width="340px" trigger="hover">
        <el-form
          v-if="device.id"
          label-position="left"
          class="demo-table-expand"
          label-width="90px"
          style="margin-left: 10px; word-break: break-all"
        >
          <template v-if="device.platform === 2">
            <el-form-item label="连接方式"><span>{{ iosStatus.connection }}</span></el-form-item>
            <el-form-item label="远控服务"><span>{{ iosStatus.remote }}</span></el-form-item>
          </template>
          <el-form-item v-if="device.platform === 2" label="电量更新">
            <span :style="{ color: iosStatus.stale ? '#E6A23C' : '#909399', fontSize: '12px' }">
              {{ iosStatus.batteryTime }}{{ iosStatus.stale ? '（数据已过期）' : '' }}
            </span>
          </el-form-item>
          <el-form-item v-if="device.platform === 2" label="状态说明">
            <span style="color: #909399; font-size: 12px">空闲仅表示未被占用，点击“马上使用”后启动远控服务</span>
          </el-form-item>
          <el-form-item :label="$t('devices.cover.title')">
            <el-button type="primary" size="mini" :loading="capturingCover"
              :disabled="!['ONLINE', 'DEBUGGING', 'TESTING'].includes(device.status)" @click="captureCover">
              {{ $t('devices.cover.capture') }}
            </el-button>
            <div style="font-size: 12px; color: #909399; line-height: 18px">{{ $t('devices.cover.hint') }}</div>
            <div v-if="device.screenCapturedAt" style="font-size: 12px; color: #909399; line-height: 18px">
              {{ $t('devices.cover.updated') }} {{ new Date(device.screenCapturedAt).toLocaleString() }}
            </div>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.image')">
            <el-upload
              style="width: 30px"
              :data="{ id: device.id }"
              action=""
              :with-credentials="true"
              :before-upload="beforeAvatarUpload"
              :http-request="upload"
              :show-file-list="false"
            >
              <el-button type="primary" size="mini"
                >{{ $t('devices.detail.uploadImg') }}
              </el-button>
            </el-upload>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.nickName')">
            <el-input
              v-model="device['nickName']"
              show-word-limit
              type="text"
              size="mini"
              :placeholder="$t('devices.detail.nickPlaceholder')"
              maxlength="30"
              style="position: absolute; top: 7px; bottom: 7px"
            >
              <template #append>
                <el-button size="mini" @click="saveDetail(device)"
                  >{{ $t('form.save') }}
                </el-button>
              </template>
            </el-input>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.name')">
            <span>{{ device.name }}</span>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.model')">
            <span>{{ device.model }}</span>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.udId')">
            <span>{{ device.udId }}</span>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.size')">
            <span>{{ device.size }}</span>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.cpu')">
            <span>{{ device.cpu }}</span>
          </el-form-item>
          <el-form-item :label="$t('devices.form.battery.voltage')">
            <div
              :style="{
                position: 'relative',
                display: 'flex',
                'align-items': 'center',
                color:
                  (device.platform === 2 && iosStatus.stale) ? '#909399' : device['voltage'] === 0 ||
                  (device.status !== 'ONLINE' &&
                    device.status !== 'DEBUGGING' &&
                    device.status !== 'TESTING')
                    ? '#606266'
                    : '#67C23A',
              }"
            >
              <ColorImg
                v-if="
                  device['voltage'] !== 0 &&
                  (device.status === 'ONLINE' ||
                    device.status === 'DEBUGGING' ||
                    device.status === 'TESTING')
                "
                style="margin-right: 5px"
                :src="img['./../assets/img/voltage.png'].default"
                :width="15"
                :height="20"
                :color="device['voltage'] === 0 ? '#606266' : '#67C23A'"
              />
              {{
                device['voltage'] === 0 ||
                (device.status !== 'ONLINE' &&
                  device.status !== 'DEBUGGING' &&
                  device.status !== 'TESTING')
                  ? $t('form.unknown')
                  : (device['voltage'] / 1000).toFixed(2) + ' V'
              }}
            </div>
          </el-form-item>
          <el-form-item
            v-if="device.platform === 1"
            :label="$t('devices.detail.pwd')"
          >
            <el-input
              v-model="device.password"
              show-word-limit
              type="text"
              size="mini"
              :placeholder="$t('devices.detail.pwdPlaceholder')"
              maxlength="30"
              style="position: absolute; top: 7px; bottom: 7px"
            >
              <template #append>
                <el-button size="mini" @click="saveDetail(device)"
                  >{{ $t('form.save') }}
                </el-button>
              </template>
            </el-input>
          </el-form-item>
          <el-form-item :label="$t('devices.detail.operation')">
            <el-popconfirm
              placement="top"
              :confirm-button-text="$t('form.confirm')"
              :cancel-button-text="$t('form.cancel')"
              icon="el-icon-warning"
              icon-color="red"
              v-if="device.platform !== 6"
              :title="$t('devices.detail.rebootTips')"
              @confirm="reboot(device.id)"
            >
              <template #reference>
                <el-button
                  type="danger"
                  size="mini"
                  :disabled="
                    device.status !== 'ONLINE' &&
                    device.status !== 'DEBUGGING' &&
                    device.status !== 'TESTING' &&
                    device.status !== 'ERROR'
                  "
                  >{{ $t('devices.detail.reboot') }}
                </el-button>
              </template>
            </el-popconfirm>
            <el-popconfirm
              placement="top"
              :confirm-button-text="$t('form.confirm')"
              :cancel-button-text="$t('form.cancel')"
              icon="el-icon-warning"
              icon-color="red"
              :title="$t('devices.detail.deleteTips')"
              @confirm="deleteDevice(device.id)"
            >
              <template #reference>
                <el-button
                  type="danger"
                  size="mini"
                  :disabled="
                    device.status === 'ONLINE' ||
                    device.status === 'DEBUGGING' ||
                    device.status === 'TESTING'
                  "
                  >{{ $t('common.delete') }}
                </el-button>
              </template>
            </el-popconfirm>
          </el-form-item>
        </el-form>
        <template #reference>
          <el-button size="mini">{{ $t('devices.moreDetail') }}</el-button>
        </template>
      </el-popover>
    </div>
  </el-card>
</template>
