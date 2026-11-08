import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHarmonyInput } from '../src/views/RemoteEmulator/HarmonyInput.mjs';
function fixture(send) {
  const sent = [], errors = [], timers = new Map(); let id = 0;
  const field = { value: '', focus() { this.focused = true; } };
  const input = createHarmonyInput({ input: () => field, send: send || (v => { sent.push(v); return Promise.resolve(); }),
    error: e => errors.push(e), schedule: fn => { timers.set(++id, fn); return id; }, clear: id => timers.delete(id) });
  const event = args => ({ target: field, preventDefault() { this.prevented = true; }, ...args });
  const flush = () => { const list = [...timers.values()]; timers.clear(); list.forEach(fn => fn()); };
  return { input, sent, errors, field, event, flush };
}
test('focused screen accepts ordinary text and only finalized IME, pasted multiline is one packet', () => {
  const f = fixture(); f.input.focus(); assert.equal(f.field.focused, true);
  f.field.value = 'a'; f.input.input(f.event());
  f.input.compositionStart(); f.field.value = 'zhong'; f.input.input(f.event());
  f.input.keydown(f.event({ key: 'Enter', isComposing: true }));
  f.field.value = '中文'; f.input.compositionEnd(f.event()); f.input.input(f.event());
  f.input.paste(f.event({ clipboardData: { getData: () => 'line 1\r\n\r\n 中文😀\n' } }));
  assert.deepEqual(f.sent, [{ type: 'text', text: 'a' }, { type: 'text', text: '中文' }, { type: 'text', text: 'line 1\n\n 中文😀\n' }]);
});
test('editing keys are native combinations; local paste stays browser-driven; device paste is explicit', () => {
  const f = fixture();
  for (const args of [{ key: 'a', ctrlKey: true }, { key: 'c', metaKey: true }, { key: 'ArrowRight', shiftKey: true },
    { key: 'Backspace' }, { key: 'Enter' }, { key: 'Tab' }]) f.input.keydown(f.event(args));
  const paste = f.event({ key: 'v', ctrlKey: true }); f.input.keydown(paste); assert.equal(paste.prevented, undefined);
  f.input.keydown(f.event({ key: 'v', metaKey: true, shiftKey: true }));
  assert.deepEqual(f.sent.map(v => [v.key, v.modifiers]), [['a', 1], ['c', 1], ['ArrowRight', 2], ['Backspace', 0], ['Enter', 0], ['Tab', 0], ['v', 1]]);
  f.input.keydown(f.event({ key: 'F12', ctrlKey: true })); assert.equal(f.sent.length, 7); assert.equal(f.errors.length, 1);
});
test('wheel uses native ticks, coalesces while busy, reset discards stale actions', async () => {
  const sent = [], resolves = [];
  const f = fixture(value => { sent.push(value); return new Promise(resolve => resolves.push(resolve)); });
  f.input.wheel(f.event({ deltaY: 120 }), { x: 10, y: 20 }); f.flush();
  for (let i = 0; i < 30; i++) f.input.wheel(f.event({ deltaY: 120 }), { x: 10, y: 20 });
  f.flush(); assert.equal(sent.length, 1); resolves.shift()(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.length, 2); assert.equal(sent[1].ticks, 5);
  f.input.wheel(f.event({ deltaY: -240 }), { x: 10, y: 20 }); f.input.reset();
  resolves.shift()(); await new Promise(resolve => setImmediate(resolve)); f.flush(); assert.equal(sent.length, 2);
});
test('input failures are surfaced without replay; oversized text is rejected', async () => {
  const f = fixture(() => Promise.reject(new Error('unknown result')));
  f.field.value = 'one'; f.input.input(f.event()); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.errors, ['unknown result']);
  f.input.paste(f.event({ clipboardData: { getData: () => 'a'.repeat(10001) } })); assert.equal(f.errors.length, 2);
});
test('screen owns its input and fullscreen container retains textarea; tools keep their own keyboard', () => {
  const source = readFileSync(new URL('../src/views/RemoteEmulator/HarmonyRemote.vue', import.meta.url), 'utf8');
  assert.match(source, /screenContainer\.value\?\.requestFullscreen/);
  assert.match(source, /<div ref="screenContainer" class="screen-container">\s*<textarea ref="keyboardInput"/);
  assert.match(source, /keyboard\.focus\(\)/); assert.match(source, /@wheel=/);
  assert.doesNotMatch(source, /addEventListener\(['"]keydown/);
});

test('wheel reversal to zero and starting a touch discard unsent wheel actions', () => {
  const f = fixture();
  f.input.wheel(f.event({ deltaY: 120 }), { x: 10, y: 20 });
  f.input.wheel(f.event({ deltaY: -120 }), { x: 10, y: 20 }); f.flush();
  assert.equal(f.sent.length, 0);
  f.input.wheel(f.event({ deltaY: 120 }), { x: 10, y: 20 }); f.input.cancelWheel(); f.flush();
  assert.equal(f.sent.length, 0);
});
