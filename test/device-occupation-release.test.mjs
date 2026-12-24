import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseConfirmation, releaseExpectation, waitForDeviceRelease } from '../src/components/DeviceOccupationRelease.mjs';

const task = { kind: 'TASK', state: 'TAKING_OVER', sessionId: 'task-lease', revision: 1 };
const manual = { kind: 'MANUAL', state: 'ACTIVE' };
const delay = async () => {};
const inspectInOrder = (...items) => async () => items.shift();

test('task takeover warns about interrupting the task and submits only the reviewed lease revision', () => {
  assert.match(releaseConfirmation(task), /中断.*任务/);
  assert.doesNotMatch(releaseConfirmation(manual), /任务/);
  assert.deepEqual(releaseExpectation(task), { sessionId: 'task-lease', revision: 1 });
  assert.deepEqual(releaseExpectation(manual), { sessionId: null, revision: null });
});

test('dispatch and lease cleanup are not considered available until the device is idle', async () => {
  const inspect = inspectInOrder({ ...task, state: 'ENDING' }, manual, { state: 'AVAILABLE' });
  assert.equal(await waitForDeviceRelease(inspect, task, { delay }), 'AVAILABLE');
});

test('legacy release also waits for device status, with a bounded timeout', async () => {
  let reads = 0;
  const inspect = async () => { reads++; return manual; };
  assert.equal(await waitForDeviceRelease(inspect, manual, { attempts: 3, delay }), 'UNCONFIRMED');
  assert.equal(reads, 3);
});

test('a replacement managed session or disconnected device is not a successful release', async () => {
  assert.equal(await waitForDeviceRelease(inspectInOrder(task), manual, { delay }), 'CHANGED');
  assert.equal(await waitForDeviceRelease(inspectInOrder({ ...task, sessionId: 'new' }), task, { delay }), 'CHANGED');
  assert.equal(await waitForDeviceRelease(inspectInOrder({ state: 'UNAVAILABLE' }), task, { delay }), 'UNAVAILABLE');
});

test('polling stops after the card is removed and does not ignore read failures', async () => {
  let active = true;
  assert.equal(await waitForDeviceRelease(async () => {
    active = false;
    return { state: 'AVAILABLE' };
  }, task, { delay, isActive: () => active }), 'CANCELLED');
  await assert.rejects(waitForDeviceRelease(async () => { throw new Error('权限已变更'); }, task, { delay }), /权限已变更/);
});
