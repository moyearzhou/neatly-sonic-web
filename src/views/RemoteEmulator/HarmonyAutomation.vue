<script setup>
import { ref, watch, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStore } from 'vuex';
import axios from '@/http/axios';
import { ElMessageBox } from 'element-plus';
import {
  validateSteps,
  decodePlatformSteps,
  encodePlatformStep,
} from './HarmonySteps.mjs';
const props = defineProps({
  ready: Boolean,
  active: Boolean,
  request: Function,
  input: Function,
});
const store = useStore(),
  project = ref(null),
  cases = ref([]),
  caseId = ref(null),
  platformBusy = ref(false);
const { t } = useI18n();
const steps = ref([]),
  logs = ref([]),
  kind = ref('tap'),
  value = ref(''),
  running = ref(false),
  error = ref('');
let generation = 0;
function add() {
  try {
    steps.value.push(
      validateSteps([{ type: kind.value, value: value.value }])[0]
    );
    value.value = '';
  } catch (e) {
    error.value = e.message;
  }
}
// Cancellation waits for finally to release an active touch before another run can start.
function stop() {
  generation++;
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function execute(step, current) {
  if (step.type === 'wait') {
    const ms = Number(step.value);
    if (!Number.isFinite(ms) || ms < 0 || ms > 30000)
      throw new Error(t('harmonyToolsExtra.invalidStep'));
    for (
      let elapsed = 0;
      elapsed < ms && current === generation;
      elapsed += 100
    )
      await sleep(Math.min(100, ms - elapsed));
    return;
  }
  if (step.type === 'text') {
    await props.input({ type: 'text', text: step.value });
    return;
  }
  if (step.type === 'key') {
    if (
      ![
        'Home',
        'Back',
        'Recents',
        'Wake',
        'Power',
        'VolumeUp',
        'VolumeDown',
      ].includes(step.value)
    )
      throw new Error(t('harmonyToolsExtra.invalidStep'));
    await props.input({ type: 'key', key: step.value });
    return;
  }
  const coordinates = step.value.split(',').map(Number);
  if (!coordinates.every(Number.isInteger))
    throw new Error(t('harmonyToolsExtra.invalidStep'));
  if (step.type === 'tap' && coordinates.length === 2) {
    const [x, y] = coordinates;
    await props.input({ type: 'touchDown', x, y });
    try {
      await sleep(60);
    } finally {
      await props.input({ type: 'touchUp', x, y });
    }
    return;
  }
  if (step.type === 'swipe' && coordinates.length === 4) {
    const [x, y, toX, toY] = coordinates;
    await props.input({ type: 'touchDown', x, y });
    try {
      for (let i = 1; i <= 20 && current === generation; i++) {
        await props.input({
          type: 'touchMove',
          x: Math.round(x + ((toX - x) * i) / 20),
          y: Math.round(y + ((toY - y) * i) / 20),
        });
        await sleep(16);
      }
    } finally {
      await props.input({ type: 'touchUp', x: toX, y: toY });
    }
    return;
  }
  throw new Error(t('harmonyToolsExtra.invalidStep'));
}
async function run() {
  if (running.value || !props.ready) return;
  try {
    validateSteps(steps.value);
  } catch (e) {
    error.value = e.message;
    return;
  }
  running.value = true;
  logs.value = [];
  error.value = '';
  const current = ++generation;
  try {
    for (let i = 0; i < steps.value.length && current === generation; i++) {
      await execute(steps.value[i], current);
      if (current !== generation) break;
      logs.value.push({
        step: i + 1,
        result: 'PASS',
        time: new Date().toLocaleTimeString(),
      });
    }
  } catch (e) {
    error.value = e.message;
    logs.value.push({ result: 'FAIL', message: e.message });
  } finally {
    running.value = false;
  }
}
function save() {
  const u = URL.createObjectURL(
    new Blob(
      [JSON.stringify({ platform: 'Harmony', steps: steps.value }, null, 2)],
      { type: 'application/json' }
    )
  );
  const a = document.createElement('a');
  a.href = u;
  a.download = 'Harmony-steps.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
async function load(event) {
  try {
    const f = event.target.files?.[0];
    if (!f) return;
    if (f.size > 65536) throw new Error('File too large');
    const data = JSON.parse(await f.text());
    steps.value = validateSteps(data.steps);
  } catch (e) {
    error.value = e.message;
  } finally {
    event.target.value = '';
  }
}
async function createCase() {
  try {
    const { value: name } = await ElMessageBox.prompt(
      t('harmonyToolsExtra.caseName'),
      t('harmonyToolsExtra.createCase'),
      { inputPattern: /\S/, inputErrorMessage: t('harmonyToolsExtra.caseName') }
    );
    platformBusy.value = true;
    const response = await axios.put('/controller/testCases', {
      name,
      projectId: project.value.id,
      platform: 6,
      des: '',
      version: '',
    });
    if (response.code !== 2000) throw new Error(response.message);
    await loadCases();
  } catch (e) {
    if (e?.message) error.value = e.message;
  } finally {
    platformBusy.value = false;
  }
}
async function loadCases() {
  caseId.value = null;
  cases.value = [];
  if (!project.value) return;
  try {
    const response = await axios.get('/controller/testCases/listAll', {
      params: { projectId: project.value.id, platform: 6 },
    });
    if (response.code !== 2000) throw new Error(response.message);
    cases.value = response.data;
  } catch (e) {
    error.value = e.message;
  }
}
async function loadCase() {
  platformBusy.value = true;
  error.value = '';
  try {
    const response = await axios.get('/controller/steps/listAll', {
      params: { caseId: caseId.value },
    });
    if (response.code !== 2000) throw new Error(response.message);
    steps.value = decodePlatformSteps(response.data);
  } catch (e) {
    error.value = e.message;
  } finally {
    platformBusy.value = false;
  }
}
async function saveCase() {
  try {
    await ElMessageBox.confirm(
      t('harmonyToolsExtra.saveStepsConfirm'),
      t('harmonyToolsExtra.saveSteps'),
      { type: 'warning' }
    );
  } catch {
    return;
  }
  // Append only; never overwrite a platform case or silently duplicate after a partial failure.
  platformBusy.value = true;
  error.value = '';
  let saved = 0;
  try {
    const valid = validateSteps(steps.value);
    for (const step of valid) {
      const response = await axios.put(
        '/controller/steps',
        encodePlatformStep(step, project.value.id, caseId.value)
      );
      if (response.code !== 2000) throw new Error(response.message);
      saved++;
    }
  } catch (e) {
    error.value = `${e.message} (${saved}/${steps.value.length})`;
  } finally {
    platformBusy.value = false;
  }
}
watch(
  () => [props.ready, props.active],
  ([ready, active]) => {
    if (!ready || !active) stop();
  }
);
onBeforeUnmount(stop);
</script>
<template>
  <div>
    <el-alert
      :title="t('harmonyToolsExtra.automationHint')"
      type="info"
      :closable="false"
    />
    <div class="actions">
      <el-select
        v-model="project"
        value-key="id"
        size="mini"
        :disabled="running || platformBusy"
        :placeholder="t('androidRemoteTS.code.chooseProject')"
        @change="loadCases"
        ><el-option
          v-for="p in store.state.projectList"
          :key="p.id"
          :label="p.projectName"
          :value="p" /></el-select
      ><el-select
        v-model="caseId"
        size="mini"
        :disabled="running || platformBusy"
        :placeholder="t('harmonyToolsExtra.selectCase')"
        ><el-option
          v-for="c in cases"
          :key="c.id"
          :label="c.name"
          :value="c.id" /></el-select
      ><el-button
        size="mini"
        :disabled="!project || running || platformBusy"
        @click="createCase"
        >{{ t('harmonyToolsExtra.createCase') }}</el-button
      ><el-button
        size="mini"
        :disabled="!caseId || running || platformBusy"
        @click="loadCase"
        >{{ t('harmonyToolsExtra.loadSteps') }}</el-button
      ><el-button
        size="mini"
        :disabled="!caseId || !steps.length || running || platformBusy"
        @click="saveCase"
        >{{ t('harmonyToolsExtra.saveSteps') }}</el-button
      >
    </div>
    <div class="actions">
      <el-select
        v-model="kind"
        size="mini"
        :disabled="running || platformBusy"
        style="width: 130px"
        ><el-option
          v-for="k in ['tap', 'swipe', 'text', 'key', 'wait']"
          :key="k"
          :label="k"
          :value="k" /></el-select
      ><el-input
        v-model="value"
        size="mini"
        :disabled="running || platformBusy"
        :placeholder="t('harmonyToolsExtra.stepHint')"
      /><el-button
        size="mini"
        :disabled="running || platformBusy || steps.length >= 200"
        @click="add"
        >{{ t('harmonyToolsExtra.addStep') }}</el-button
      ><el-button
        size="mini"
        type="primary"
        :disabled="!ready || running || platformBusy || !steps.length"
        @click="run"
        >{{ t('harmonyToolsExtra.run') }}</el-button
      ><el-button
        size="mini"
        type="danger"
        :disabled="!running"
        @click="stop"
        >{{ t('perf.stop') }}</el-button
      >
    </div>
    <el-tabs type="border-card" stretch
      ><el-tab-pane :label="t('publicStepTS.list')"
        ><el-table :data="steps" border
          ><el-table-column type="index" width="60" /><el-table-column
            prop="type"
            label="Type"
            width="140"
          /><el-table-column prop="value" label="Value" /><el-table-column
            width="100"
            ><template #default="scope"
              ><el-button
                size="mini"
                type="danger"
                :disabled="running || platformBusy"
                @click="steps.splice(scope.$index, 1)"
                >{{ t('harmonyToolsExtra.remove') }}</el-button
              ></template
            ></el-table-column
          ></el-table
        >
        <div class="actions">
          <el-button
            size="mini"
            :disabled="running || platformBusy"
            @click="save"
            >{{ t('harmonyToolsExtra.export') }}</el-button
          ><label
            >{{ t('harmonyToolsExtra.import')
            }}<input
              type="file"
              accept=".json"
              :disabled="running || platformBusy"
              @change="load"
          /></label></div></el-tab-pane
      ><el-tab-pane :label="t('resultDetailTS.page.runLog')"
        ><el-table :data="logs" border
          ><el-table-column prop="step" label="Step" /><el-table-column
            prop="result"
            label="Result" /><el-table-column
            prop="time"
            label="Time" /><el-table-column
            prop="message"
            label="Message" /></el-table></el-tab-pane></el-tabs
    ><el-alert v-if="error" :title="error" type="error" :closable="false" />
  </div>
</template>
<style scoped>
.actions {
  display: flex;
  gap: 8px;
  margin: 12px 0;
  align-items: center;
}
.actions .el-input {
  flex: 1;
}
.actions .el-button {
  margin: 0;
}
label {
  font-size: 12px;
  color: #606266;
}
</style>
