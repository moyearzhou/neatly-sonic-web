<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
const props = defineProps({
  ready: Boolean,
  active: Boolean,
  request: Function,
  host: String,
});
const { t } = useI18n();
const proxy = ref(null),
  busy = ref(false),
  error = ref('');
async function certificate(){try{const data=await props.request('proxyCertificate');const url=URL.createObjectURL(new Blob([data.certificate],{type:'application/x-pem-file'}));const link=document.createElement('a');link.href=url;link.download='nealty-harmony-ca-cert.pem';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){error.value=e.message;}}
async function start() {
  busy.value = true;
  error.value = '';
  try {
    proxy.value = await props.request('proxyStart');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
async function stop() {
  try {
    await props.request('proxyStop');
    proxy.value = null;
  } catch (e) {
    error.value = e.message;
  }
}
watch(
  () => props.ready,
  (ready) => {
    if (!ready) proxy.value = null;
  }
);
onBeforeUnmount(() => {
  if (proxy.value) stop();
});
</script>
<template>
  <div>
    <el-button
      size="small"
      type="success"
      :disabled="!ready || busy || !!proxy"
      @click="start"
      >{{ t('androidRemoteTS.code.startPacket') }}</el-button
    ><el-button size="small" :disabled="!proxy" @click="stop">{{
      t('harmonyToolsExtra.stopProxy')
    }}</el-button
    ><el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
    /><template v-if="proxy"
      ><el-alert
        style="margin: 15px 0"
        :title="`${host}:${proxy.port}`"
        :description="t('harmonyToolsExtra.proxyHint')"
        type="info"
        :closable="false" /><el-button size="small" @click="certificate">CA certificate</el-button><a
        :href="`http://${host}:${proxy.webPort}/`"
        target="_blank"
        rel="noopener"
        >{{ t('harmonyToolsExtra.openCapture') }}</a
      ><iframe
        :src="`http://${host}:${proxy.webPort}/`"
        class="proxy-frame"
        :title="t('harmonyToolsExtra.openCapture')"
    /></template>
  </div>
</template>
<style scoped>
.proxy-frame {
  width: 100%;
  height: 70vh;
  border: 1px solid #ebeef5;
  margin-top: 15px;
}
</style>
