import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/views/RemoteEmulator/Scrcpy/index.js', import.meta.url), 'utf8');
class Socket extends EventTarget {
  readyState = 0; sent = [];
  send(value) { assert.equal(this.readyState, 1); this.sent.push(JSON.parse(value)); }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
}
class Muxer { feed() {} destroy() {} reset() {} }
globalThis.WebSocket = Socket;
globalThis.window = new EventTarget();
globalThis.document = { getElementById: () => ({ buffered: { length: 0 }, addEventListener() {}, removeEventListener() {} }) };
globalThis.testMuxer = Muxer;
const transformed = source.replace("import JMuxer from 'jmuxer';", 'const JMuxer = globalThis.testMuxer;')
  .replace("import H264Decoder from '../H264Decoder';", 'const H264Decoder = undefined;')
  .replace(/from '(\.\.?\/[^']+\.mjs)'/g, (_, path) => `from '${new URL(path, new URL('../src/views/RemoteEmulator/Scrcpy/index.js', import.meta.url)).href}'`);
const { default: Scrcpy } = await import(`data:text/javascript;base64,${Buffer.from(transformed).toString('base64')}`);

test('switch before OPEN does not throw and sends latest initialization exactly once on OPEN', () => {
  const player = new Scrcpy({ socketURL: 'ws://agent', excuteMode: 'Scrcpy' });
  const socket = player.websocket;
  player.switchMode('Minicap');
  assert.equal(socket.sent.length, 0);
  socket.readyState = 1; socket.dispatchEvent(new Event('open'));
  assert.deepEqual(socket.sent, [{ type: 'switch', detail: 'minicap' }]);
  player.switchMode('Scrcpy');
  assert.deepEqual(socket.sent[1], { type: 'switch', detail: 'scrcpy' });
  player.destroy();
});
test('network close notifies UI; explicit teardown suppresses callback and closes socket', () => {
  let failures = 0;
  const player = new Scrcpy({ socketURL: 'ws://agent', excuteMode: 'Scrcpy', onclose: () => failures++ });
  const socket = player.websocket;
  socket.dispatchEvent(new Event('error'));
  assert.equal(failures, 1);
  player.destroy();
  assert.equal(socket.readyState, 3);
  assert.equal(failures, 1);
  assert.equal(player.websocket, null);
});
test('page focus with empty video buffer does not throw', () => {
  const player = new Scrcpy({ socketURL: 'ws://agent', excuteMode: 'Scrcpy' });
  assert.doesNotThrow(() => window.dispatchEvent(new Event('focus')));
  player.destroy();
});
