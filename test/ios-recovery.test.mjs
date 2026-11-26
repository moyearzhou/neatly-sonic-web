import test from 'node:test';
import assert from 'node:assert/strict';
import { createIosRecovery, probeIosDevice, blockUnavailableIosDeveloper, iosDeveloperUnavailableMessage } from '../src/views/RemoteEmulator/IOSRecovery.mjs';

function setup() {
  let now = 0;
  let id = 0;
  const tasks = new Map();
  const connects = [];
  const states = [];
  let stops = 0;
  const recovery = createIosRecovery({
    connect: token => connects.push(token), stop: () => stops++,
    status: (...args) => states.push(args), now: () => now,
    schedule: (fn, delay) => { tasks.set(++id, { fn, delay }); return id; },
    cancel: key => tasks.delete(key),
  });
  return { recovery, tasks, connects, states, stops: () => stops,
    advance: value => { now += value; },
    run: () => { const [key, task] = tasks.entries().next().value; tasks.delete(key); task.fn(); },
  };
}

test('locked/offline polling resumes automatically without consuming restart budget', () => {
  const s = setup(); s.recovery.start();
  for (let i = 0; i < 20; i++) { s.recovery.wait(['locked', 'disconnected', 'pairing'][i % 3]); s.run(); }
  assert.equal(s.connects.length, 21);
  s.recovery.failed('startup failed');
  assert.match(s.states.at(-1)[1], /1\/5/);
  s.run(); assert.equal(s.connects.length, 22);
});

test('duplicate errors schedule one restart; stale callbacks are invalidated', () => {
  const s = setup(); s.recovery.start();
  const first = s.connects[0];
  s.recovery.failed('EOF'); s.recovery.failed('socket closed');
  assert.equal(s.tasks.size, 1); assert.equal(s.stops(), 1);
  assert.equal(s.recovery.valid(first), false);
  s.run(); assert.equal(s.recovery.valid(s.connects.at(-1)), true);
});

test('repeated transient failures back off to once a minute and manual reconnect resets burst', () => {
  const s = setup(); s.recovery.start();
  for (let i = 0; i < 5; i++) { s.recovery.failed('WDA stopped'); s.run(); }
  s.recovery.failed('WDA stopped');
  assert.equal(s.tasks.size, 1); assert.equal(s.states.at(-1)[0], 'retrying');
  assert.equal([...s.tasks.values()][0].delay, 60000);
  s.run(); assert.equal(s.connects.length, 7);
  s.recovery.failed('still offline');
  assert.equal([...s.tasks.values()][0].delay, 60000);
  s.recovery.close(); assert.equal(s.tasks.size, 0);
  s.recovery.start(); s.recovery.failed('again');
  assert.match(s.states.at(-1)[1], /1\/5/);
});

test('one lucky frame does not reset failures; a minute of stable video does', () => {
  const s = setup(); s.recovery.start(); s.recovery.failed('first'); s.run();
  s.recovery.frame(); s.recovery.failed('second');
  assert.match(s.states.at(-1)[1], /2\/5/); s.run();
  s.recovery.frame(); s.advance(60000); s.recovery.frame();
  s.recovery.failed('new incident'); assert.match(s.states.at(-1)[1], /1\/5/);
});

test('navigation cancels polling and prevents delayed restarts; expiry does not retry', () => {
  const s = setup(); s.recovery.start(); s.recovery.wait('locked');
  const late = [...s.tasks.values()][0].fn;
  s.recovery.close(); late(); s.recovery.failed('late error');
  assert.equal(s.connects.length, 1); assert.equal(s.tasks.size, 0);
  s.recovery.start(); s.recovery.finish('session expired');
  assert.equal(s.tasks.size, 0); assert.equal(s.states.at(-1)[0], 'expired');
});

test('automation blocker preserves its reason and stops startup retry loops until manual reconnect', () => {
  const s = setup(); s.recovery.start();
  const oldToken = s.connects[0];
  s.recovery.blocked('系统启用 UI 自动化超时');
  s.recovery.failed('socket closed');
  assert.equal(s.recovery.valid(oldToken), false);
  assert.equal(s.tasks.size, 0);
  assert.deepEqual(s.states.at(-1), ['exhausted', '系统启用 UI 自动化超时']);
  s.recovery.start();
  assert.equal(s.connects.length, 2);
  assert.equal(s.recovery.valid(s.connects.at(-1)), true);
});

class FakeSocket {
  static last;
  readyState = 0;
  constructor(url) { this.url = url; FakeSocket.last = this; }
  send(data) { this.sent = JSON.parse(data); }
  close() { this.readyState = 3; this.onclose?.(); }
}
test('developer transport failure keeps its reason and does not restart WDA', () => {
  const s = setup(); s.recovery.start();
  assert.equal(blockUnavailableIosDeveloper('ready', s.recovery), false);
  assert.equal(blockUnavailableIosDeveloper('developer_unavailable', s.recovery), true);
  s.recovery.failed('socket closed');
  assert.equal(s.tasks.size, 0);
  assert.equal(s.connects.length, 1);
  assert.deepEqual(s.states.at(-1), ['exhausted', iosDeveloperUnavailableMessage]);
});
test('preflight reads device state without opening a remote session and cleans up', async () => {
  const promise = probeIosDevice('ws://agent', 'key', 'device', { WebSocketClass: FakeSocket });
  const socket = FakeSocket.last; socket.readyState = 1; socket.onopen();
  assert.equal(socket.url, 'ws://agent/websockets/agent/connection');
  assert.deepEqual(socket.sent, { key: 'key', iosDevice: 'device' });
  socket.onmessage({ data: '{"msg":"iosDeviceState","state":"locked"}' });
  assert.equal(await promise, 'locked'); assert.equal(socket.readyState, 3);
});
test('preflight cancellation closes socket and late replies do not reconnect', async () => {
  const controller = new AbortController();
  const promise = probeIosDevice('ws://agent', 'key', 'device', { signal: controller.signal, WebSocketClass: FakeSocket });
  const socket = FakeSocket.last; controller.abort();
  await assert.rejects(promise, /取消/); assert.equal(socket.readyState, 3);
  socket.onmessage({ data: '{"msg":"iosDeviceState","state":"ready"}' });
});
