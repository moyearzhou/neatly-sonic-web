import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
const source = readFileSync(new URL('../src/views/RemoteEmulator/H264Decoder.ts', import.meta.url), 'utf8');
const { default: H264Decoder } = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source, { mode: 'transform' })).toString('base64'));
const config = new Uint8Array([0,0,0,1,0x67,0x64,0,0x28,0,0,0,1,0x68,1]);
const key = new Uint8Array([0,0,0,1,0x65,1]), delta = new Uint8Array([0,0,1,0x41,1]);
function fixture() {
  const decoders = [], rendered = [];
  let time = 0;
  globalThis.VideoDecoder = class {
    state = 'unconfigured'; decodeQueueSize = 0; chunks = [];
    constructor(cb) { this.cb = cb; decoders.push(this); }
    configure(options) { this.options = options; this.state = 'configured'; }
    decode(chunk) { this.chunks.push(chunk); }
    close() { this.state = 'closed'; }
  };
  globalThis.EncodedVideoChunk = class { constructor(options) { Object.assign(this, options); } };
  const decoder = new H264Decoder(frame => rendered.push(frame), error => { throw error; }, () => time);
  const push = (bytes, metadata = {}) => decoder.push(bytes, { timestamp: time * 1000, ...metadata });
  push(config, { config: true });
  return { decoder, decoders, rendered, push, at: value => { time = value; } };
}
test('short arrival bursts preserve the decoder and reference frames', () => {
  const f = fixture();
  f.push(delta); assert.equal(f.decoders.length, 0);
  f.push(key); const original = f.decoders[0];
  assert.equal(original.options.optimizeForLatency, true);
  original.decodeQueueSize = 4; f.push(delta);
  f.at(100); original.decodeQueueSize = 12; f.push(delta);
  f.at(200); original.decodeQueueSize = 2; f.push(delta);
  f.at(500); original.decodeQueueSize = 4; f.push(delta);
  assert.equal(original.state, 'configured'); assert.equal(original.chunks.length, 5);
  const frame = { close() { throw new Error('valid output discarded'); } };
  original.cb.output(frame); assert.deepEqual(f.rendered, [frame]);
  f.decoder.destroy();
});
test('sustained backlog is bounded and resumes on IDR, rejecting old output', () => {
  const f = fixture(); f.push(key); const old = f.decoders[0];
  old.decodeQueueSize = 4; f.push(delta); f.at(249); f.push(delta);
  assert.equal(old.state, 'configured'); f.at(250); f.push(delta);
  assert.equal(old.state, 'closed'); f.push(delta); assert.equal(f.decoders.length, 1);
  let closed = false; old.cb.output({ close() { closed = true; } }); assert.equal(closed, true);
  f.push(key); assert.equal(f.decoders.length, 2); assert.equal(f.decoders[1].chunks[0].type, 'key');
  assert.ok(f.decoders[1].chunks[0].data.length > key.length); f.decoder.destroy();
});
test('large instantaneous bursts stay bounded and an available IDR recovers immediately', () => {
  const f = fixture(); f.push(key); f.decoders[0].decodeQueueSize = 60; f.push(delta);
  assert.equal(f.decoders[0].state, 'closed'); f.push(key);
  f.decoders[1].decodeQueueSize = 4; f.push(key);
  assert.equal(f.decoders[1].state, 'closed'); assert.equal(f.decoders[2].chunks[0].type, 'key');
  f.decoder.destroy(); f.push(key); assert.equal(f.decoders.length, 3);
});
