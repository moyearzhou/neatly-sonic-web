import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { VideoStats } from '../src/views/RemoteEmulator/Scrcpy/VideoStats.mjs';
import { catchUpLiveVideo } from '../src/views/RemoteEmulator/Scrcpy/LiveVideo.mjs';

function fixture(t) {
  const sent = [], timers = new Set();
  const socket = { readyState: 1, bufferedAmount: 0, send: text => sent.push(JSON.parse(text)) };
  globalThis.document = { hidden: false };
  t.after(() => { delete globalThis.document; });
  t.mock.method(globalThis, 'setInterval', (fn, ms) => {
    assert.equal(ms, 1000);
    timers.add(fn);
    return fn;
  });
  t.mock.method(globalThis, 'clearInterval', fn => timers.delete(fn));
  return { socket, sent, timers, tick: () => timers.forEach(fn => fn()) };
}

test('counts pictures separately from configuration and reports only numeric window summaries', t => {
  const { socket, sent, tick, timers } = fixture(t);
  let now = 0;
  const stats = new VideoStats(socket, true, () => now);
  stats.receive(50, undefined, 0);
  stats.receive(1000, 456789, 5);
  stats.receive(450, 456790, 1);
  stats.presented(540);
  stats.presented(undefined);
  now += 1100;
  tick();
  assert.deepEqual(sent[0], { type: 'videoStats', seq: 1, sampleMs: 1100, received: 2, bytes: 1500,
    rendered: 2, bufferedMs: -1, presentationLatencyMs: 540, decodeQueue: 5, hidden: 0 });
  document.hidden = true;
  now += 1000;
  tick();
  assert.deepEqual(sent[1], { type: 'videoStats', seq: 2, sampleMs: 1000, received: 0, bytes: 0,
    rendered: 0, bufferedMs: -1, presentationLatencyMs: -1, decodeQueue: -1, hidden: 1 });
  stats.destroy();
  assert.equal(timers.size, 0);
});

test('samples MSE backlog before seek and distinguishes unsupported render callbacks', t => {
  const { socket, sent, tick } = fixture(t);
  let now = 0;
  const stats = new VideoStats(socket, false, () => now);
  const video = { buffered: { length: 1, start: () => 0, end: () => 1.75 }, currentTime: 1 };
  assert.ok(catchUpLiveVideo(video, false, stats));
  now = 1000;
  tick();
  assert.equal(sent[0].bufferedMs, 750);
  assert.equal(sent[0].rendered, -1);
  stats.destroy();
});

test('never queues or retries telemetry on a congested or closing socket', t => {
  const { socket, sent, tick } = fixture(t);
  let now = 0;
  const stats = new VideoStats(socket, true, () => now);
  stats.receive(4000, 1234);
  socket.bufferedAmount = 70000;
  now += 1000; tick();
  socket.bufferedAmount = 0;
  socket.readyState = 3;
  now += 1000; tick();
  socket.readyState = 1;
  const send = socket.send;
  socket.send = () => { throw new Error('closed'); };
  now += 1000; tick();
  socket.send = send;
  now += 1000; tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].seq, 4);
  assert.equal(sent[0].bytes, 0);
  stats.destroy();
});

test('only an opted-in scrcpy size message starts reporting; replacement and teardown clear timers', async t => {
  const source = await readFile(new URL('../src/views/RemoteEmulator/Scrcpy/index.js', import.meta.url), 'utf8');
  const Scrcpy = new Function('VideoStats', source.replace(/^import .*;$/gm, '').replace('export default Scrcpy;', 'return Scrcpy;'))(VideoStats);
  const { socket, timers } = fixture(t);
  const player = Object.assign(Object.create(Scrcpy.prototype), { websocket: socket, excuteMode: 'Scrcpy', canvasVideo: { destroy() {} } });
  player.cmdFN({ msg: 'size' });
  assert.equal(timers.size, 0);
  player.cmdFN({ msg: 'size', videoStats: 1 });
  player.cmdFN({ msg: 'size', videoStats: 1 });
  assert.equal(timers.size, 1);
  player.destroyPlayer();
  assert.equal(timers.size, 0);
  player.excuteMode = 'MiniCap';
  player.cmdFN({ msg: 'size', videoStats: 1 });
  assert.equal(timers.size, 0);
});
