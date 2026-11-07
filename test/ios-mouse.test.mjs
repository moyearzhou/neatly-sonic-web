import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIosMouse } from '../src/views/RemoteEmulator/IOSMouse.mjs';
function setup() {
  const sent = [], tasks = new Map(); let id = 0;
  const mouse = createIosMouse({ send: p => sent.push(p), enabled: () => true, point: e => ({ x: e.x, y: e.y }),
    focus() {}, schedule: fn => { tasks.set(++id, fn); return id; }, clear: n => tasks.delete(n) });
  const flush = () => { const list = [...tasks.values()]; tasks.clear(); list.forEach(fn => fn()); };
  const event = (args = {}) => ({ x: 100, y: 120, button: 0, currentTarget: {}, preventDefault() {}, ...args });
  return { sent, mouse, flush, event };
}
test('mouse emits native click, right click and drag rather than touch gestures', () => {
  const { mouse, sent, flush, event } = setup();
  mouse.down(event()); mouse.up(event()); flush(); mouse.result();
  mouse.down(event({ button: 2 })); mouse.up(event({ button: 2 })); mouse.result();
  mouse.down(event()); mouse.up(event({ y: 180 }));
  assert.deepEqual(sent.map(p => p.action), ['click', 'rightClick', 'drag']);
  assert.equal(sent[2].toY, 180); assert.equal(sent[2].y, 120);
});
test('wheel coalesces while a request runs, then emits bounded accumulated delta after ack', () => {
  const { mouse, sent, flush, event } = setup();
  mouse.wheel(event({ deltaX: 0, deltaY: 80, deltaMode: 0 })); flush();
  for (let i = 0; i < 10; i++) mouse.wheel(event({ deltaX: 0, deltaY: 80, deltaMode: 0 }));
  flush(); assert.equal(sent.length, 1);
  mouse.result(); assert.equal(sent.length, 2); assert.equal(sent[1].deltaY, 60);
  mouse.cancel(); mouse.result(); assert.equal(sent.length, 2);
});
test('cancel discards delayed click and hover; double click uses native doubleClick', () => {
  const { mouse, sent, flush, event } = setup();
  mouse.down(event()); mouse.up(event()); mouse.down(event()); mouse.up(event());
  flush(); assert.deepEqual(sent.map(p => p.action), ['doubleClick']);
  mouse.result(); mouse.move(event()); mouse.cancel(); flush(); assert.equal(sent.length, 1);
});

test('normal capture release preserves click; typing flushes focus click before its packet', () => {
  const { mouse, sent, flush, event } = setup();
  mouse.down(event()); mouse.up(event()); mouse.lostCapture();
  mouse.flushClick(); sent.push({ type: 'send', detail: 'synthetic' }); flush();
  assert.deepEqual(sent.map(p => p.type), ['iosMouse', 'send']);
});

test('a new connection does not wait for a lost acknowledgement from the previous one', () => {
  const { mouse, sent, flush, event } = setup();
  mouse.wheel(event({ deltaX: 0, deltaY: 80 })); flush(); mouse.reset();
  mouse.wheel(event({ deltaX: 0, deltaY: 80 })); flush();
  assert.equal(sent.length, 2); assert.equal(sent[1].deltaY, 8);
});
