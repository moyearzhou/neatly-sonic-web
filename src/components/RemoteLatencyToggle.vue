<script setup>
import { Timer } from '@element-plus/icons';
defineProps({ modelValue: Boolean, unavailable: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);
</script>
<template>
  <el-tooltip :content="unavailable || '显示实时延迟'" placement="right" :enterable="false">
    <el-button :disabled="!!unavailable" circle size="small" type="info" aria-label="显示实时延迟" :aria-pressed="!unavailable && modelValue" style="margin-top: 4px" @click="emit('update:modelValue', !modelValue)">
      <el-icon :size="12" :style="{ opacity: modelValue ? 1 : .4 }"><Timer /></el-icon>
    </el-button>
  </el-tooltip>
</template>
