<script setup>
import { ElMessage } from 'element-plus';
import { FullScreen } from '@element-plus/icons';
const props = defineProps({ targetId: String, disabled: Boolean });
async function fullscreen() {
  const target = document.getElementById(props.targetId);
  if (!target || props.disabled) return;
  if (!target.requestFullscreen) {
    ElMessage.warning('当前浏览器不支持全屏画面');
    return;
  }
  try {
    await target.requestFullscreen();
  } catch {
    ElMessage.warning('无法进入全屏，请检查浏览器是否允许全屏');
  }
}
</script>
<template>
  <el-tooltip
    content="全屏画面（Esc 退出）"
    placement="right"
    :enterable="false"
  >
    <el-button
      circle
      size="small"
      type="info"
      :disabled="disabled"
      aria-label="全屏画面"
      style="margin-top: 4px"
      @click="fullscreen"
    >
      <el-icon :size="12"><FullScreen /></el-icon>
    </el-button>
  </el-tooltip>
</template>
<style>
/* Fullscreen must override inline dimensions supplied by the split-pane layout. */
.remote-screen:fullscreen,
.remote-screen-stage:fullscreen {
  width: 100vw !important;
  height: 100vh !important;
  min-height: 0 !important;
  max-width: none !important;
  max-height: none !important;
  object-fit: contain;
  background: #000;
  border: 0;
  border-radius: 0;
}
/* Fullscreen the stage, never <video>: native media fullscreen consumes remote input. */
.remote-screen-stage:fullscreen {
  display: flex;
  align-items: center;
  justify-content: center;
}
.remote-screen-stage:fullscreen > .remote-screen {
  width: 100% !important;
  height: 100% !important;
  min-height: 0 !important;
  object-fit: contain;
  background: #000;
}
</style>
