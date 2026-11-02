<script setup>
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
const props = defineProps({ ready: Boolean, request: Function, agent: Object });
const { t } = useI18n();
const targets = ref([]),
  busy = ref(false),
  error = ref(''),
  selected = ref(null),
  expression = ref('document.title'),
  result = ref('');
async function refresh() {
  selected.value = null;
  busy.value = true;
  error.value = '';
  try {
    targets.value = await props.request('webviews');
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
function inspect(target) {
  selected.value = target;
  result.value = '';
}
async function debug(method) {
  error.value = '';
  try {
    result.value = JSON.stringify(
      await props.request('cdp', {
        target: selected.value.id,
        method,
        expression: expression.value,
      }),
      null,
      2
    );
  } catch (e) {
    error.value = e.message;
  }
}

watch(
  () => props.ready,
  (ready) => {
    if (!ready) {
      targets.value = [];
      selected.value = null;
      result.value = '';
    }
  }
);
</script>
<template>
  <div>
    <el-button
      size="mini"
      type="primary"
      :loading="busy"
      :disabled="!ready"
      @click="refresh"
      >{{ t('harmonyTools.refresh') }}</el-button
    ><el-alert
      :title="t('harmonyToolsExtra.webHint')"
      type="info"
      :closable="false"
      style="margin-top: 15px"
    /><el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
    /><el-table :data="targets" border style="margin-top: 15px"
      ><el-table-column prop="title" label="Title" /><el-table-column
        prop="url"
        label="URL"
        show-overflow-tooltip
      /><el-table-column prop="error" label="Status" /><el-table-column
        width="100"
        ><template #default="{ row }"
          ><el-button
            size="mini"
            type="primary"
            :disabled="!row.port || !!row.error"
            @click="inspect(row)"
            >{{ t('harmonyToolsExtra.inspect') }}</el-button
          ></template
        ></el-table-column
      ></el-table
    ><el-card v-if="selected" style="margin-top: 15px"
      ><template #header>{{ selected.title }}</template>
      <div style="display: flex; gap: 8px">
        <el-input v-model="expression" size="mini" /><el-button
          size="mini"
          @click="debug('Runtime.evaluate')"
          >Evaluate</el-button
        ><el-button size="mini" @click="debug('DOM.getDocument')">DOM</el-button
        ><el-button size="mini" @click="debug('Page.reload')">Reload</el-button>
      </div>
      <pre style="white-space: pre-wrap; overflow: auto; max-height: 500px">{{
        result
      }}</pre>
    </el-card>
  </div>
</template>
