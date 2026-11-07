<script setup>
import './assets/light.css';
import './assets/dark.css';
import { ref, watch, computed, onMounted, onBeforeUnmount } from 'vue';
import { useStore } from 'vuex';
import { getElementPlusLocale } from './locales/setupI18n';

import { useRoute } from 'vue-router';
import './views/RemoteEmulator/RemoteTile.css';
import { fitTileScreen } from './views/MultiRemote.mjs';
const route = useRoute();
const tileTools = ref(false), tileCinema = ref(false);
const displayOptions = ref({ controls: true, navigation: true, shell: true });
let tileMutation, tileAnimation, reportedRatio;
const updateTileSize = () => {
  if (!tile.value) return;
  const surface = [...document.querySelectorAll('.remote-screen, .phone-display canvas')].find((node) => getComputedStyle(node).display !== 'none');
  if (!surface) return;
  const width = surface.videoWidth || surface.width, height = surface.videoHeight || surface.height;
  const ratio = width / height;
  if (Number.isFinite(ratio) && ratio > 0 && ratio !== reportedRatio) {
    reportedRatio = ratio;
    window.parent.postMessage({ type: 'remote-tile-ratio', ratio }, window.location.origin);
  }
  if (!tileCinema.value) return;
  const size = fitTileScreen(window.innerWidth, window.innerHeight, width, height, displayOptions.value);
  const style = document.documentElement.style;
  style.setProperty('--tile-screen-width', `${size.width}px`);
  style.setProperty('--tile-screen-height', `${size.height}px`);
};
const scheduleTileSize = () => {
  cancelAnimationFrame(tileAnimation);
  tileAnimation = requestAnimationFrame(updateTileSize);
};
const tile = computed(() => route.query.embedded === '1' && /^\/(Android|IOS|Harmony)Remote\/\d+$/.test(route.path) && window.parent !== window);
const setTileTools = (event) => {
  // Only the embedding same-origin page may change presentation, never control a device via messages.
  if (tile.value && event.origin === window.location.origin && event.source === window.parent && ['remote-tile-tools', 'remote-tile-cinema'].includes(event.data?.type)) {
    if (event.data.type === 'remote-tile-tools') tileTools.value = event.data.open === true;
    else {
      tileCinema.value = event.data.open === true;
      for (const key of ['controls', 'navigation', 'shell']) displayOptions.value[key] = event.data.options?.[key] !== false;
    }
  }
};
watch([tile, tileTools, tileCinema, displayOptions], () => {
  document.documentElement.classList.toggle('remote-tile', tile.value);
  document.documentElement.classList.toggle('remote-tile-tools', tile.value && tileTools.value);
  document.documentElement.classList.toggle('remote-tile-cinema', tile.value && tileCinema.value);
  for (const key of ['controls', 'navigation', 'shell']) document.documentElement.classList.toggle(`tile-hide-${key}`, tile.value && tileCinema.value && !displayOptions.value[key]);
  scheduleTileSize();
}, { immediate: true, deep: true });
onMounted(() => {
  window.addEventListener('message', setTileTools);
  window.addEventListener('resize', scheduleTileSize);
  document.addEventListener('loadedmetadata', scheduleTileSize, true);
  // Decoders can change canvas dimensions after rotation; observe attributes and
  // late-mounted surfaces without inspecting pixels or adding work per video frame.
  tileMutation = new MutationObserver((records) => {
    if (tile.value && records.some((record) => record.type === 'childList'
      || record.oldValue !== record.target.getAttribute(record.attributeName))) scheduleTileSize();
  });
  tileMutation.observe(document.getElementById('app'), { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['width', 'height'] });
});
onBeforeUnmount(() => {
  window.removeEventListener('message', setTileTools);
  window.removeEventListener('resize', scheduleTileSize);
  document.removeEventListener('loadedmetadata', scheduleTileSize, true);
  tileMutation?.disconnect(); cancelAnimationFrame(tileAnimation);
});
const store = useStore();
const locale = ref(getElementPlusLocale());
const storelocale = computed(() => {
  return store.getters.getLocale;
});
// 监听语言切换
watch(storelocale, () => {
  locale.value = getElementPlusLocale();
});
</script>

<template>
  <el-config-provider :locale="locale">
    <router-view />
  </el-config-provider>
</template>

<style>
@import './assets/common.css';
</style>
