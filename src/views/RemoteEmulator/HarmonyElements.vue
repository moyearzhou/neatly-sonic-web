<script setup>
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
const props = defineProps({ ready: Boolean, request: Function });
const emit = defineEmits(['locate']);
let revision = 0;
const { t } = useI18n();
const nodes = ref([]),
  selected = ref(null),
  busy = ref(false),
  error = ref('');
function convert(node, key = '0') {
  const attrs = node.attributes || {};
  return {
    key,
    label: `${attrs.type || 'Window'} ${attrs.text || attrs.id || ''}`,
    attributes: attrs,
    children: (node.children || []).map((n, i) => convert(n, `${key}.${i}`)),
  };
}
async function refresh() {
  const current = ++revision;
  busy.value = true;
  error.value = '';
  try {
    const tree = await props.request('layout');
    if (current === revision && props.ready) {
      nodes.value = (Array.isArray(tree) ? tree : [tree]).map((n, i) =>
        convert(n, String(i))
      );
      selected.value = null;
    }
  } catch (e) {
    if (current === revision) error.value = e.message;
  } finally {
    if (current === revision) busy.value = false;
  }
}
watch(
  () => props.ready,
  (ready) => {
    if (!ready) {
      revision++;
      busy.value = false;
      nodes.value = [];
      selected.value = null;
    }
  }
);
function select(node) {
  selected.value = node.attributes;
  const m = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(
    node.attributes.bounds || ''
  );
  if (m) emit('locate', m.slice(1).map(Number));
}
function save() {
  const u = URL.createObjectURL(
    new Blob([JSON.stringify(nodes.value, null, 2)], {
      type: 'application/json',
    })
  );
  const a = document.createElement('a');
  a.href = u;
  a.download = 'Harmony-layout.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
</script>
<template>
  <div>
    <el-button
      size="mini"
      type="primary"
      :loading="busy"
      :disabled="!ready"
      @click="refresh"
      >{{ t('harmonyToolsExtra.getElements') }}</el-button
    ><el-button size="mini" :disabled="!nodes.length" @click="save">{{
      t('harmonyToolsExtra.export')
    }}</el-button
    ><el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
    /><el-row :gutter="15" style="margin-top: 15px"
      ><el-col :span="12"
        ><el-card
          ><el-tree
            :data="nodes"
            node-key="key"
            :expand-on-click-node="false"
            @node-click="select" /></el-card></el-col
      ><el-col :span="12"
        ><el-card
          ><el-descriptions v-if="selected" :column="1" border
            ><el-descriptions-item
              v-for="(value, key) in selected"
              :key="key"
              :label="key"
              >{{ value }}</el-descriptions-item
            ></el-descriptions
          ><el-empty
            v-else
            :description="
              t('harmonyToolsExtra.selectNode')
            " /></el-card></el-col
    ></el-row>
  </div>
</template>
