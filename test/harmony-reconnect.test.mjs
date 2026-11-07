import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../src/views/RemoteEmulator/HarmonyRemote.vue', import.meta.url), 'utf8');
const recover = source.slice(source.indexOf('async function recover()'), source.indexOf('\nfunction locate('));
function fixture(overrides = {}) {
 const calls = [];
 const scope = { connecting: false, disposed: false, ready: { value: true }, hasFrame: { value: true }, lastFrameAt: Date.now(),
  disconnect: () => calls.push('disconnect'), status: value => calls.push(value),
  connect: async () => calls.push('connect'), setTimeout: callback => callback(), ...overrides };
 vm.createContext(scope); vm.runInContext(recover, scope);
 return { calls, scope };
}
test('explicit reconnect replaces a live but frozen capture even with recent sparse frames', async () => {
 const f = fixture(); await f.scope.recover(); assert.deepEqual(f.calls, ['disconnect', 'disconnected', 'connect']);
});
test('reconnect never starts a replacement during navigation or another connection', async () => {
 const f = fixture({ connecting: true }); await f.scope.recover(); assert.deepEqual(f.calls, []);
 const g = fixture({ disposed: true }); await g.scope.recover(); assert.ok(!g.calls.includes('connect'));
});
