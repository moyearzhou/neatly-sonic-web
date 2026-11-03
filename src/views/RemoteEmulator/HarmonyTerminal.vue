<script setup>
import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
const props = defineProps({
  ready: Boolean,
  active: Boolean,
  request: Function,
  subscribe: Function,
});
const { t } = useI18n();
const command = ref(''),
  level = ref('I'),
  filter = ref(''),
  error = ref('');
const output = ref({ shell: '', hilog: '' }),
  running = ref({ shell: false, hilog: false });
const streamIds = {};
const logs = computed(() =>
  output.value.hilog
    .split('\n')
    .filter((line) => !filter.value || line.includes(filter.value))
    .join('\n')
);
const unsubscribe = props.subscribe((value) => {
  if (
    !value ||
    !['shell', 'hilog'].includes(value.channel) ||
    streamIds[value.channel] !== value.stream
  )
    return;
  if (value.type === 'toolOutput')
    output.value[value.channel] = (
      output.value[value.channel] + value.text
    ).slice(-500000);
  if (value.type === 'toolExit') running.value[value.channel] = false;
});
async function start(channel) {
  error.value = '';
  running.value[channel] = true;
  streamIds[channel] = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    await props.request('streamStart', {
      channel,
      stream: streamIds[channel],
      command: command.value,
      level: level.value,
    });
  } catch (e) {
    error.value = e.message;
    running.value[channel] = false;
  }
}
async function stop(channel) {
  running.value[channel] = false;
  await props.request('streamStop', { channel }).catch(() => {});
}
function save() {
  const url = URL.createObjectURL(
    new Blob([logs.value], { type: 'text/plain' })
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `Harmony-HiLog-${Date.now()}.log`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
watch(
  () => props.active,
  (active) => {
    if (!active)
      for (const c of ['shell', 'hilog']) if (running.value[c]) stop(c);
  }
);
watch(
  () => props.ready,
  (ready) => {
    if (!ready) running.value = { shell: false, hilog: false };
  }
);
onBeforeUnmount(() => {
  unsubscribe();
  for (const c of ['shell', 'hilog']) if (running.value[c]) stop(c);
});
</script>
<template>
  <div>
    <el-alert
      :title="t('androidRemoteTS.code.precautions')"
      :description="t('harmonyToolsExtra.shellHint')"
      type="warning"
      :closable="false"
      show-icon
    />
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <el-tabs stretch type="border-card" style="margin-top: 10px">
      <el-tab-pane label="Shell"
        ><el-card :body-style="{ backgroundColor: '#303133', color: '#fff' }">
          <pre class="console">{{ output.shell }}</pre>
          <div class="terminal-actions">
            <el-input
              v-model="command"
              size="mini"
              :disabled="running.shell"
              @keyup.enter="!running.shell && command && start('shell')"
              ><template #prepend>hdc:/ $</template></el-input
            ><el-button
              size="mini"
              type="primary"
              :disabled="!ready || running.shell || !command"
              @click="start('shell')"
              >Send</el-button
            ><el-button
              size="mini"
              type="danger"
              :disabled="!running.shell"
              @click="stop('shell')"
              >Stop</el-button
            ><el-button size="mini" type="warning" @click="output.shell = ''"
              >Clear</el-button
            >
          </div></el-card
        ></el-tab-pane
      >
      <el-tab-pane label="HiLog"
        ><el-card :body-style="{ backgroundColor: '#303133', color: '#fff' }"
          ><div class="terminal-actions">
            <el-select v-model="level" size="mini" style="width: 110px"
              ><el-option
                v-for="l in ['D', 'I', 'W', 'E', 'F']"
                :key="l"
                :label="l"
                :value="l" /></el-select
            ><el-input
              v-model="filter"
              size="mini"
              :placeholder="t('androidRemoteTS.code.enterInput')"
            /><el-button
              size="mini"
              type="primary"
              :disabled="!ready || running.hilog"
              @click="start('hilog')"
              >Start</el-button
            ><el-button
              size="mini"
              type="warning"
              :disabled="!running.hilog"
              @click="stop('hilog')"
              >Stop</el-button
            ><el-button size="mini" type="success" @click="save">Save</el-button
            ><el-button size="mini" type="danger" @click="output.hilog = ''"
              >Clear</el-button
            >
          </div>
          <pre class="console">{{ logs }}</pre>
        </el-card></el-tab-pane
      >
    </el-tabs>
  </div>
</template>
<style scoped>
.console {
  white-space: pre-wrap;
  overflow: auto;
  height: 450px;
  overflow-wrap: anywhere;
  font: 12px/1.5 monospace;
  margin: 8px 0;
}
.terminal-actions {
  display: flex;
  gap: 5px;
  align-items: center;
}
.terminal-actions .el-button {
  margin: 0;
}
</style>
