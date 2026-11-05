import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDeviceGroups } from '../src/components/DeviceGroups.mjs';

const groups = [{ type: 'PHONE', page: 2 }, { type: 'TABLET', page: 1 }, { type: 'UNKNOWN', page: 1 }];
const response = (params, total = 30) => ({ code: 2000, data: {
  content: [{ deviceType: params.deviceType }], totalElements: total, number: params.page - 1,
} });

test('each group queries its own category with shared search and independent pages', async () => {
  const calls = [];
  const result = await loadDeviceGroups(groups, { deviceInfo: 'Samsung', status: ['ONLINE'] },
    { groupType: 'TABLET', page: 2, pageSize: 12 }, async (params) => {
      calls.push(params); return response(params);
    });
  assert.deepEqual(calls.map(({ deviceType, page }) => [deviceType, page]),
    [['PHONE', 2], ['TABLET', 2], ['UNKNOWN', 1]]);
  assert.ok(calls.every((params) => params.deviceInfo === 'Samsung' && params.status[0] === 'ONLINE'));
  assert.deepEqual(result.map((group) => group.total), [30, 30, 30]);
});

test('changing search resets every category to its first page', async () => {
  const result = await loadDeviceGroups(groups, {}, { resetPages: true, pageSize: 12 },
    async (params) => response(params));
  assert.deepEqual(result.map((group) => group.page), [1, 1, 1]);
});

test('refresh recovers when a removed device leaves an empty last page', async () => {
  const calls = [];
  const result = await loadDeviceGroups([groups[0]], {}, { pageSize: 12 }, async (params) => {
    calls.push(params.page); return response(params, 1);
  });
  assert.deepEqual(calls, [2, 1]);
  assert.equal(result[0].page, 1);
});

test('failed category request is reported instead of showing misleading empty data', async () => {
  await assert.rejects(loadDeviceGroups(groups, {}, { pageSize: 12 },
    async () => ({ code: 5000, message: 'unavailable' })), /unavailable/);
});
