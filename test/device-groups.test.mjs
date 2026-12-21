import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDeviceGroups } from '../src/components/DeviceGroups.mjs';

const groups = [{ type: 'PHONE', page: 2 }, { type: 'TABLET', page: 1 }, { type: 'UNKNOWN', page: 1 }];
const response = (params, total = 30) => ({ code: 2000, data: {
  content: [{ deviceType: params.deviceType }], totalElements: total, number: params.page - 1,
} });

test('each group queries its own category with shared search and independent pages', async () => {
  const calls = [];
  const { loaded: result } = await loadDeviceGroups(groups, { deviceInfo: 'Samsung', status: ['ONLINE'] },
    { groupType: 'TABLET', page: 2, pageSize: 12 }, async (params) => {
      calls.push(params); return response(params);
    });
  assert.deepEqual(calls.map(({ deviceType, page }) => [deviceType, page]),
    [['PHONE', 2], ['TABLET', 2], ['UNKNOWN', 1]]);
  assert.ok(calls.every((params) => params.deviceInfo === 'Samsung' && params.status[0] === 'ONLINE'));
  assert.deepEqual(result.map((group) => group.total), [30, 30, 30]);
});

test('changing search resets every category to its first page', async () => {
  const { loaded: result } = await loadDeviceGroups(groups, {}, { resetPages: true, pageSize: 12 },
    async (params) => response(params));
  assert.deepEqual(result.map((group) => group.page), [1, 1, 1]);
});

test('refresh recovers when a removed device leaves an empty last page', async () => {
  const calls = [];
  const { loaded: result } = await loadDeviceGroups([groups[0]], {}, { pageSize: 12 }, async (params) => {
    calls.push(params.page); return response(params, 1);
  });
  assert.deepEqual(calls, [2, 1]);
  assert.equal(result[0].page, 1);
});

test('HTTP and business errors in two groups do not discard a successful group', async () => {
  const { loaded, failedTypes } = await loadDeviceGroups(groups, {}, { pageSize: 12 }, async (params) => {
    if (params.deviceType === 'PHONE') throw new Error('request failed');
    if (params.deviceType === 'TABLET') return { code: 5000, message: 'unavailable' };
    return response(params);
  });
  assert.deepEqual(loaded.map(({ type }) => type), ['UNKNOWN']);
  assert.deepEqual(failedTypes, ['PHONE', 'TABLET']);
});

test('successful empty results and all groups failing are distinguishable', async () => {
  const options = { resetPages: true, pageSize: 12 };
  const empty = await loadDeviceGroups(groups, {}, options, async (params) => response(params, 0));
  assert.deepEqual(empty.failedTypes, []);
  assert.deepEqual(empty.loaded.map((group) => group.total), [0, 0, 0]);

  const unavailable = await loadDeviceGroups(groups, {}, options, async () => {
    throw new Error('request timed out');
  });
  assert.deepEqual(unavailable.loaded, []);
  assert.deepEqual(unavailable.failedTypes, groups.map((group) => group.type));
});
