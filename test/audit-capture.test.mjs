import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditEncoder } from '../src/views/RemoteEmulator/AuditCapture.mjs';
import { encodeBitmap } from '../src/views/RemoteEmulator/AuditCapture.worker.mjs';
const policy = { maxDimension: 1280, jpegQuality: 75 };
function fixture(options = {}) {
  const messages = [], bitmaps = []; let terminations = 0, fallbacks = 0;
  const worker = { postMessage: (...args) => messages.push(args), terminate: () => terminations++ };
  const encoder = createAuditEncoder({ supported: () => true, workerFactory: () => worker,
    snapshot: async () => { const bitmap = { width: 1200, height: 2400, closed: false, close() { this.closed = true; } }; bitmaps.push(bitmap); return bitmap; },
    fallback: async () => { fallbacks++; return 'fallback'; }, ...options });
  return { encoder, worker, messages, bitmaps, get terminations() { return terminations; }, get fallbacks() { return fallbacks; } };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test('capture transfers one bitmap to a reused worker, without main-thread JPEG work', async () => {
  const f = fixture();
  try {
    for (let i = 0; i < 2; i++) {
      const result = f.encoder.encode({}, policy); await flush();
      const [message, transfers] = f.messages.at(-1);
      assert.equal(transfers[0], message.bitmap); assert.deepEqual(message.policy, policy);
      f.worker.onmessage({ data: { id: message.id, jpeg: 'jpeg' } }); assert.equal(await result, 'jpeg');
    }
    assert.equal(f.fallbacks, 0); assert.equal(f.terminations, 0);
  } finally { f.encoder.close(); }
  assert.equal(f.terminations, 1);
});
test('a hung worker is terminated, rejects concurrent work and can recover', async () => {
  const f = fixture({ timeoutMs: 20 });
  const first = f.encoder.encode({}, policy);
  await assert.rejects(f.encoder.encode({}, policy), /不可用/);
  await assert.rejects(first, /超时/); assert.equal(f.terminations, 1);
  const next = f.encoder.encode({}, policy); await flush();
  f.worker.onmessage({ data: { id: f.messages.at(-1)[0].id, jpeg: 'recovered' } });
  assert.equal(await next, 'recovered'); f.encoder.close();
});
test('close during snapshot releases the late bitmap and never transfers it', async () => {
  let resolve;
  const f = fixture({ snapshot: () => new Promise(done => { resolve = done; }) });
  const pending = f.encoder.encode({}, policy); await flush(); f.encoder.close();
  await assert.rejects(pending, /已关闭/);
  let closed = false; resolve({ close() { closed = true; } }); await flush();
  assert.equal(closed, true); assert.equal(f.messages.length, 0);
});
test('unsupported or failed worker uses the compatibility encoder on later samples', async () => {
  const f = fixture({ supported: () => false });
  assert.equal(await f.encoder.encode({}, policy), 'fallback'); assert.equal(f.messages.length, 0); f.encoder.close();
  const g = fixture(); const bad = g.encoder.encode({}, policy); await flush();
  g.worker.onerror(); await assert.rejects(bad, /失败/);
  assert.equal(await g.encoder.encode({}, policy), 'fallback'); g.encoder.close();
});
test('worker scales, encodes quality and base64, and closes bitmap on success and failure', async () => {
  let dimensions, draw, settings, closed = 0, oversized = false;
  globalThis.OffscreenCanvas = class {
    constructor() { dimensions = this; }
    getContext() { return { drawImage: (...args) => { draw = args; } }; }
    async convertToBlob(value) { settings = value; return oversized ? { size: 1048577 } : new Blob([new Uint8Array([255, 216, 255, 217])]); }
  };
  const bitmap = { width: 1200, height: 2400, close() { closed++; } };
  assert.equal(await encodeBitmap(bitmap, policy), '/9j/2Q==');
  assert.equal(dimensions.width, 640); assert.equal(dimensions.height, 1280);
  assert.deepEqual(draw.slice(1), [0, 0, 640, 1280]);
  assert.deepEqual(settings, { type: 'image/jpeg', quality: .75 });
  oversized = true; await assert.rejects(encodeBitmap(bitmap, policy), /过大/); assert.equal(closed, 2);
  delete globalThis.OffscreenCanvas;
});
test('closing during Worker startup terminates it without starting a snapshot', async () => {
  let resolve, snapshots = 0, terminated = 0;
  const encoder = createAuditEncoder({ supported: () => true,
    workerFactory: () => new Promise(done => { resolve = done; }), snapshot: () => { snapshots++; } });
  const pending = encoder.encode({}, policy); encoder.close(); await assert.rejects(pending, /已关闭/);
  resolve({ terminate() { terminated++; } }); await flush();
  assert.equal(terminated, 1); assert.equal(snapshots, 0);
});
