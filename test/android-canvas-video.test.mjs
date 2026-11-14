import test from 'node:test';
import assert from 'node:assert/strict';
import { CanvasVideo } from '../src/views/RemoteEmulator/Scrcpy/CanvasVideo.mjs';

test('draws the freshest decoded frame after idle, preserving its timestamp and closing every frame', () => {
  let output, task, decoder, stopped = false;
  const drawn = [], shown = [], closed = [];
  class Decoder {
    constructor(cb) { output = cb; decoder = this; this.packets = []; }
    push(...packet) { this.packets.push(packet); }
    destroy() { stopped = true; }
  }
  const player = new CanvasVideo({ canvas: { width: 0, height: 0, getContext: () => ({ drawImage: f => drawn.push(f.timestamp) }) },
    Decoder, presented: (...v) => shown.push(v), error: assert.fail, schedule: cb => { task = cb; return 1; }, cancel: () => { task = undefined; }, now: () => 30080 });
  const bytes = new Uint8Array([0,0,0,1,101,128]);
  player.feed({ bytes: new Uint8Array([0,0,0,1,103,128]) }); player.feed({ bytes, captureTime: 30000 });
  player.feed({ bytes }); // Legacy pictures still decode without inventing latency.
  assert.deepEqual(decoder.packets.map(p => p[1]), [{ timestamp: 0, config: true }, { timestamp: 30000000, config: false }, { timestamp: 0, config: false }]);
  const frame = timestamp => ({ timestamp, displayWidth: 2800, displayHeight: 1752, close: () => closed.push(timestamp) });
  output(frame(10000000)); output(frame(30000000)); task();
  assert.deepEqual(drawn, [30000000]); assert.deepEqual(shown, [[30000, 30080]]);
  assert.deepEqual(closed, [10000000, 30000000]);
  output(frame(30017000)); player.destroy();
  assert.equal(stopped, true); assert.equal(task, undefined); assert.equal(closed.at(-1), 30017000);
});
