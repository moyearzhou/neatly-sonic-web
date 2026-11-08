import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Exercise the actual Vue handlers with pointer capture and a letterboxed frame.
const source = readFileSync(new URL('../src/views/RemoteEmulator/HarmonyRemote.vue', import.meta.url), 'utf8');
function fixture() {
  const sent = [], timers = new Map(); let timer = 0;
  const context = vm.createContext({
    keyboard: { focus() {}, cancelWheel() {} }, ready: { value: true }, videoBusy: { value: false },
    canvas: { value: { setPointerCapture() {} } },
    point: event => event.inside === false ? null : { x: event.x ?? 100, y: event.y ?? 200 },
    send: action => sent.push(action), performance: { now: () => 0 },
    setTimeout: fn => { timers.set(++timer, fn); return timer; },
    clearTimeout: id => timers.delete(id),
  });
  vm.runInContext('let pointer, lastPoint, pendingMove, moveTimer, lastMove = 0;\n' + source.slice(source.indexOf('function down(event)'), source.indexOf('function disconnect()')), context);
  const event = (extra = {}) => ({ pointerId: 1, button: 0, preventDefault() {}, ...extra });
  return { sent, timers, down: e => context.down(event(e)), move: e => context.move(event(e)), up: e => context.up(event(e)), cancel: () => context.cancelPointer() };
}
test('drag outside visible frame still releases at last valid point', () => {
  const f = fixture(); f.down(); f.move({ x: 300, y: 400 }); f.move({ inside: false }); f.up({ inside: false });
  assert.deepEqual(f.sent.map(a => [a.type, a.x, a.y]), [['touchDown', 100, 200], ['touchMove', 300, 400], ['touchUp', 300, 400]]);
  assert.equal(f.timers.size, 0);
  f.down(); f.up(); assert.equal(f.sent.at(-1).type, 'touchUp');
});
test('blur or lost capture releases once after moving outside', () => {
  const f = fixture(); f.down(); f.move({ inside: false }); f.cancel(); f.up({ inside: false });
  assert.deepEqual(f.sent.map(a => a.type), ['touchDown', 'touchUp']);
  assert.equal(f.sent.at(-1).x, 100);
  assert.match(source, /@lostpointercapture="up"/);
});
test('outside start and unrelated pointers never create or release a gesture', () => {
  const f = fixture(); f.down({ inside: false }); f.up(); assert.equal(f.sent.length, 0);
  f.down(); f.move({ pointerId: 2 }); f.up({ pointerId: 2 }); assert.equal(f.sent.length, 1);
  f.up(); assert.equal(f.sent.at(-1).type, 'touchUp');
});
