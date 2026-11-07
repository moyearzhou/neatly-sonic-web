<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import axios from '../http/axios';
const policy = ref(null), administrator = ref(false), encoder = ref(false), saving = ref(false), error = ref('');
const load = async () => { try { const r = await axios.get('/controller/audit/sessions/policy'); if (r.code !== 2000) throw new Error(); policy.value = r.data.policy; administrator.value = r.data.administrator; encoder.value = r.data.encoderAvailable; } catch { error.value = '审计设置加载失败'; } };
const save = async () => { saving.value = true; error.value = ''; try { const r = await axios.post('/controller/audit/sessions/policy', policy.value); if (r.code !== 2000) throw new Error(); policy.value = r.data; ElMessage.success('已保存，运行中的采样将在下次策略同步后生效'); } catch { error.value = '保存失败，请检查参数与权限'; } finally { saving.value = false; } };
onMounted(load);
</script>
<template><el-card><template #header><strong>审计设置</strong></template>
  <el-alert v-if="error" :title="error" type="error" :closable="false" />
  <el-alert :title="encoder ? '归档编码器可用，已结束会话将按策略自动压缩。' : '归档编码器未就绪，原图会保留至总保留期限；请在服务端配置 ffmpeg 和 ffprobe。'" :type="encoder ? 'success' : 'warning'" :closable="false" />
  <el-alert v-if="!administrator" title="仅平台管理员可以修改审计采样与存储策略。" type="info" :closable="false" />
  <el-form v-if="policy" label-width="180px" class="policy" :disabled="!administrator">
    <el-form-item label="画面采样"><el-switch v-model="policy.captureEnabled" active-text="开启" inactive-text="关闭" /></el-form-item>
    <el-form-item label="采样间隔"><el-input-number v-model="policy.sampleSeconds" :min="1" :max="300" /> 秒</el-form-item>
    <el-form-item label="结束后压缩等待"><el-input-number v-model="policy.compressAfterDays" :min="0" :max="365" /> 天</el-form-item>
    <el-form-item label="画面总保留期限"><el-input-number v-model="policy.retentionDays" :min="1" :max="3650" /> 天</el-form-item>
    <el-form-item label="JPEG 画质"><el-input-number v-model="policy.jpegQuality" :min="40" :max="95" /></el-form-item>
    <el-form-item label="截图长边上限"><el-input-number v-model="policy.maxDimension" :min="480" :max="1920" :step="160" /> 像素</el-form-item>
    <el-form-item><el-button type="primary" :loading="saving" @click="save">保存设置</el-button></el-form-item>
  </el-form>
  <p>策略在约 15 秒内同步到正在使用的远控页面；归档任务每分钟检查一次。压缩等待和保留期限均从设备子会话结束计算。</p>
  <p>缩短保留期限后，已到期画面会在下一次清理中删除；操作日志和截图时间索引继续保留。保留期限必须大于压缩等待天数。</p>
  <p>压缩使用 H.264 帧间编码，校验帧数和可解码性后删除原图。归档保留原始采样时间、序号与原图哈希；有损归档无法还原原图字节。</p>
  <p>截图来自远控页面现有画面；浏览器后台限频、断流或上传失败可能导致采样缺口。</p>
</el-card></template>
<style scoped>.policy { margin-top:24px; max-width:720px; } p { color:#606266; line-height:1.7; }</style>
