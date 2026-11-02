<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import AndroidPerfChart from '@/components/AndroidPerfChart.vue';
// Reuse Android's chart layout; sampling is single-flight and stops when the tab is hidden.
const props = defineProps({
  ready: Boolean,
  active: Boolean,
  request: Function,
});
const { t } = useI18n();
const chart = ref(null),
  chartKey = ref(0),
  running = ref(false),
  processes = ref([]),
  pid = ref(''),
  error = ref('');
const sysCpu = ref([]),
  sysMem = ref([]),
  sysNetwork = ref([]),
  procCpu = ref([]),
  procMem = ref([]),
  procThread = ref([]);
let timer,
  generation = 0,
  samples = 0;
function stop() {
  running.value = false;
  generation++;
  clearTimeout(timer);
}
function clear() {
  chartKey.value++;
  samples = 0;
  for (const value of [
    sysCpu,
    sysMem,
    sysNetwork,
    procCpu,
    procMem,
    procThread,
  ])
    value.value = [];
}
async function loadProcesses() {
  try {
    processes.value = await props.request('processes');
  } catch (e) {
    error.value = e.message;
  }
}
async function start() {
  if (running.value || !props.ready) return;
  running.value = true;
  error.value = '';
  const current = ++generation;
  try {
    await props.request('resetPerformance');
  } catch (e) {
    error.value = e.message;
    stop();
    return;
  }
  async function sample() {
    try {
      const data = await props.request(
        'performance',
        pid.value ? { pid: pid.value } : {}
      );
      if (current !== generation) return;
      if (++samples > 300) {
        clear();
        await nextTick();
      }
      const c = chart.value;
      const push = (value, marker, add, print) => {
        if (value && c) {
          marker.value = [1];
          c[add](value);
          for (const name of print) c[name]();
        }
      };
      push(data.system.cpuInfo, sysCpu, 'pushSysCpuData', [
        'printCpu',
        'printSingleCpu',
      ]);
      push(data.system.memInfo, sysMem, 'pushSysMemData', ['printMem']);
      push(data.system.networkInfo, sysNetwork, 'pushSysNetworkData', [
        'printNetwork',
      ]);
      push(data.process?.cpuInfo, procCpu, 'pushProcCpuData', ['printPerfCpu']);
      push(data.process?.memInfo, procMem, 'pushProcMemData', ['printPerfMem']);
      push(data.process?.threadInfo, procThread, 'pushProcThreadData', [
        'printProcThread',
      ]);
      if (data.processError) error.value = data.processError;
    } catch (e) {
      error.value = e.message;
      stop();
    }
    if (current === generation) timer = setTimeout(sample, 1500);
  }
  await sample();
}
watch(
  () => [props.active, props.ready],
  ([active, ready]) => {
    if (!active || !ready) stop();
    else loadProcesses();
  }
);
onBeforeUnmount(stop);
</script>
<template>
  <div>
    <el-select
      v-model="pid"
      size="mini"
      filterable
      clearable
      :disabled="running"
      :placeholder="t('perf.select')"
      style="width: 280px; margin-right: 10px"
      @visible-change="(value) => value && loadProcesses()"
      ><el-option
        v-for="p in processes"
        :key="p.pid"
        :label="`${p.name} (${p.pid})`"
        :value="p.pid"
    /></el-select>
    <el-button
      type="primary"
      size="mini"
      :disabled="!ready || running"
      @click="start"
      >{{ t('perf.start') }}</el-button
    >
    <el-button type="warning" size="mini" :disabled="!running" @click="stop">{{
      t('perf.stop')
    }}</el-button>
    <el-button type="danger" size="mini" @click="clear">{{
      t('perf.clear')
    }}</el-button>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <p class="perf-note">{{ t('harmonyToolsExtra.perfNote') }}</p>
    <AndroidPerfChart
      :key="chartKey"
      ref="chart"
      rid="harmony"
      :cid="chartKey"
      :did="0"
      :sys-cpu="sysCpu"
      :sys-mem="sysMem"
      :sys-network="sysNetwork"
      :proc-cpu="procCpu"
      :proc-mem="procMem"
      :proc-thread="procThread"
      :proc-fps="[]"
      :fps-unavailable="true"
      :network-rate="true"
    />
  </div>
</template>
<style scoped>
.perf-note {
  font-size: 12px;
  color: #909399;
  margin: 10px 0;
}
</style>
