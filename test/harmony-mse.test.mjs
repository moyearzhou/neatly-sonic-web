import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HarmonyMse } from '../src/views/RemoteEmulator/HarmonyMse.mjs';
function fixture() {
  let callback,
    frames = 0;
  const video = {
    readyState: 2,
    videoWidth: 542,
    videoHeight: 1206,
    currentTime: 0,
    buffered: { length: 1, end: () => 2 },
    play: async () => {},
    pause() {},
    load() {},
    removeAttribute() {},
    requestVideoFrameCallback(fn) {
      callback = fn;
      return 1;
    },
    cancelVideoFrameCallback() {
      callback = null;
    },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage() {
        frames++;
      },
    }),
  };
  class Muxer {
    constructor(options) {
      this.options = options;
      this.feeds = [];
      this.resets = 0;
      this.bufferControllers = {};
    }
    feed(data) {
      this.feeds.push(data);
    }
    reset() {
      this.resets++;
      this.bufferControllers = {};
    }
    destroy() {
      this.destroyed = true;
    }
  }
  const adapter = new HarmonyMse(
    video,
    canvas,
    Muxer,
    () => {},
    () => assert.fail('unexpected error')
  );
  return {
    adapter,
    video,
    canvas,
    callback: () => callback,
    frames: () => frames,
  };
}
const frame = (sps = 1) =>
  Uint8Array.from([
    0,
    0,
    0,
    1,
    0x67,
    sps,
    0,
    0,
    0,
    1,
    0x68,
    2,
    0,
    0,
    0,
    1,
    0x65,
    3,
  ]);
test('LAN HTTP adapter works without VideoDecoder, waits for IDR and uses verified millisecond PTS duration', () => {
  const f = fixture(),
    a = f.adapter;
  a.push(frame(), { timestamp: 0, keyFrame: false });
  assert.equal(a.muxer.feeds.length, 0);
  a.push(frame(), { timestamp: 10, keyFrame: true });
  a.push(frame(), { timestamp: 26, keyFrame: false });
  assert.equal(a.muxer.feeds[0].duration, 17);
  assert.equal(a.muxer.feeds[1].duration, 16);
  assert.deepEqual(Array.from(a.muxer.feeds[0].video.slice(-6)), [0, 0, 0, 1, 9, 240]);
  assert.equal(f.canvas.width, 542);
  assert.equal(f.frames(), 1);
  assert.equal(f.video.currentTime, 1.95);
  a.destroy();
  assert.equal(a.muxer.destroyed, true);
  assert.equal(f.callback(), null);
  a.push(frame(), { timestamp: 42, keyFrame: true });
  assert.equal(a.muxer.feeds.length, 2);
});
test('quality change and congested buffer reset at a new IDR without replay', () => {
  const { adapter: a } = fixture();
  a.push(frame(), { timestamp: 0, keyFrame: true });
  a.push(frame(2), { timestamp: 20, keyFrame: true });
  assert.equal(a.muxer.resets, 1);
  assert.equal(a.muxer.feeds.length, 2);
  a.muxer.bufferControllers.video = { queue: { length: 3 * 1024 * 1024 } };
  a.push(frame(2), { timestamp: 30, keyFrame: false });
  assert.equal(a.muxer.resets, 2);
  assert.equal(a.waitingForKey, true);
  a.destroy();
});
test('unflagged SPS/PPS packet is retained and prepended to the following IDR', () => {
  const { adapter: a } = fixture();
  a.push(Uint8Array.from([0, 0, 0, 1, 0x67, 1, 0, 0, 0, 1, 0x68, 2]), {
    timestamp: 0,
  });
  a.push(Uint8Array.from([0, 0, 0, 1, 0x65, 3]), {
    timestamp: 10,
    keyFrame: true,
  });
  a.push(Uint8Array.from([0, 0, 0, 1, 0x61, 3]), { timestamp: 26 });
  const bytes = Array.from(a.muxer.feeds[0].video);
  assert.deepEqual(
    bytes.slice(0, 12),
    [0, 0, 0, 1, 0x67, 1, 0, 0, 0, 1, 0x68, 2]
  );
  a.destroy();
});
test('first complete picture and first update after idle are submitted without another frame', () => {
  const { adapter: a } = fixture();
  a.push(frame(), { timestamp: 1000, keyFrame: true });
  assert.equal(a.muxer.feeds.length, 1);
  a.push(Uint8Array.from([0, 0, 0, 1, 0x61, 8]), { timestamp: 6000 });
  assert.equal(a.muxer.feeds.length, 2);
  assert.ok(a.muxer.feeds[1].duration <= 34);
  assert.deepEqual(Array.from(a.muxer.feeds[1].video), [0, 0, 0, 1, 0x61, 8, 0, 0, 0, 1, 9, 240]);
  a.destroy();
});
