import test from 'node:test';
import assert from 'node:assert/strict';
import { iosDeviceStatus } from '../src/components/IOSDeviceStatus.mjs';
const now = 1000000;
test('unpaired device reports trust requirement even while USB is connected', () => {
  assert.equal(iosDeviceStatus({ connectionType: 'USB', remoteState: 'pairing', observedAt: now }, 'ONLINE', now).remote, '等待信任此电脑');
});
test('wireless idle device can read battery without a running remote service', () => {
  const state = iosDeviceStatus({ connectionType: 'NETWORK', remoteState: 'not_started', observedAt: now, batteryUpdatedAt: now }, 'ONLINE', now);
  assert.equal(state.connection, '无线连接'); assert.equal(state.remote, '尚未启动'); assert.equal(state.stale, false);
});
test('USB and wireless coexist; old observations never claim remote ready', () => {
  const sample = { connectionType: 'USB+NETWORK', remoteState: 'ready', observedAt: now, batteryUpdatedAt: now };
  assert.equal(iosDeviceStatus(sample, 'DEBUGGING', now).connection, 'USB + 无线');
  assert.equal(iosDeviceStatus(sample, 'DEBUGGING', now + 76000).remote, '待确认');
  assert.equal(iosDeviceStatus(sample, 'DEBUGGING', now + 76000).stale, true);
  assert.equal(iosDeviceStatus(sample, 'DISCONNECTED', now).remote, '设备已断开');
});
test('missing or old battery is stale even with a fresh connection observation', () => {
  assert.equal(iosDeviceStatus({ observedAt: now, connectionType: 'NETWORK' }, 'ONLINE', now).stale, true);
  assert.equal(iosDeviceStatus({ observedAt: now, batteryUpdatedAt: now - 91000 }, 'ONLINE', now).stale, true);
});
