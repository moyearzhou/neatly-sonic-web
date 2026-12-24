import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = (await readFile(new URL('../src/http/axios.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\s*$/gm, '')
  .replace('export default $http;', 'return $http;');

function interceptor() {
  let rejectResponse;
  const messages = [];
  const client = {
    defaults: { headers: { common: {} } },
    interceptors: {
      request: { use() {} },
      response: { use(success, failure) { rejectResponse = failure; } },
    },
  };
  new Function('axios', 'qs', 'ElMessage', '$tc', 'process', source)(
    { create: () => client, isCancel: error => !!error?.__CANCEL__ }, {},
    { info: value => messages.push(value.message), error: value => messages.push(value.message) },
    key => key, { env: { NODE_ENV: 'production' } }
  );
  return { rejectResponse, messages };
}

test('unavailable upstream errors show a service failure and preserve the original rejection', async () => {
  for (const status of [502, 503, 504]) {
    const { rejectResponse, messages } = interceptor();
    const error = { response: { status } };
    await assert.rejects(rejectResponse(error), value => value === error);
    assert.deepEqual(messages, ['dialog.ready']);
  }
});

test('network errors without a response do not cause a secondary TypeError', async () => {
  const { rejectResponse, messages } = interceptor();
  const error = new Error('Network Error');
  await assert.rejects(rejectResponse(error), value => value === error);
  assert.deepEqual(messages, ['dialog.error']);
});
