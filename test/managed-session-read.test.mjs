import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { readManagedSession } from '../src/views/RemoteEmulator/ManagedSessionRead.mjs';

const route = { url: '/controller/remote-sessions' };

test('leaving the route cancels only its pending managed request', async () => {
  const page = new AbortController();
  const api = {
    CancelToken: axios.CancelToken,
    request: ({ cancelToken, managedSessionRead }) => {
      assert.equal(managedSessionRead, true);
      return cancelToken.promise.then(reason => Promise.reject(reason));
    },
  };
  const pending = readManagedSession(api, route, page.signal);
  page.abort();
  await assert.rejects(pending, axios.isCancel);
});

test('active managed requests retain the server error code and trace', async () => {
  const api = { CancelToken: axios.CancelToken, request: async () => ({
    data: { code: 4006, message: '设备正在使用' }, headers: { 'x-trace-id': 'test-trace' },
  }) };
  await assert.rejects(readManagedSession(api, route), /设备正在使用.*code: 4006.*traceId: test-trace/);
  api.request = async () => ({ data: { code: 2000, data: [{ id: 'still-active' }] } });
  assert.deepEqual(await readManagedSession(api, route), [{ id: 'still-active' }]);
});
