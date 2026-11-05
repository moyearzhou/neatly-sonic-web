<script setup>
import { computed, ref, watch } from 'vue';
import { screenPreview } from './DeviceScreen.mjs';
const props = defineProps({ device: Object, exterior: String });
const dimensions = ref(null);
const failed = ref(false);
watch(() => props.device.screenImg, () => { dimensions.value = null; failed.value = false; });
const preview = computed(() => screenPreview(props.device, dimensions.value));
const loaded = (event) => { dimensions.value = [event.target.naturalWidth, event.target.naturalHeight]; };
</script>

<template>
  <div class="device-preview" :class="{ 'device-preview-offline': preview.offline }">
    <div v-if="device.screenImg && !failed" class="device-screen-frame"
      :class="{ 'device-screen-tablet': device.deviceType === 'TABLET' }" :style="{ width: preview.width + 'px', height: preview.height + 'px' }">
      <img class="device-screen-image" :src="device.screenImg" alt="" @load="loaded" @error="failed = true" />
    </div>
    <el-image v-else style="height: 160px; max-width: 120px" fit="contain" :src="exterior"
      :preview-src-list="[exterior]" hide-on-click-modal />
  </div>
</template>

<style scoped>
.device-preview { height: 160px; display: flex; align-items: center; justify-content: center; }
.device-preview-offline { filter: grayscale(1); opacity: .65; }
.device-screen-frame { box-sizing: border-box; padding: 5px; background: #171717; border: 2px solid #555; border-radius: 12px; overflow: hidden; }
.device-screen-tablet { border-radius: 9px; }
.device-screen-image { display: block; width: 100%; height: 100%; object-fit: contain; border-radius: 5px; background: #000; }
</style>
