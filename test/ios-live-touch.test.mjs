import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIosLiveTouch } from '../src/views/RemoteEmulator/IOSLiveTouch.mjs';
test('coalesces moves but preserves down, final move and up order', () => {
  const sent = []; let frame;
  const touch = createIosLiveTouch({ send: p => sent.push(p), schedule: fn => { frame = fn; return 1; },
    cancel: () => {}, interval: () => 1, clear: () => {} });
  touch.down({ x: .1, y: .2 }); touch.move({ x: .2 }); touch.move({ x: .3 });
  frame(); touch.move({ x: .4 }); touch.up({ x: .5 });
  assert.deepEqual(sent.map(p => p.type), ['touchDown','touchMove','touchMove','touchUp']);
  assert.equal(sent[1].x, .3); assert.equal(sent[2].x, .4);
  frame(); assert.equal(sent.length, 4);
});
test('cancel ends ownership and prevents queued moves, heartbeat only while held', () => {
  const sent = []; let heartbeat; let frame; let cleared = false;
  const touch = createIosLiveTouch({ send: p => sent.push(p), schedule: fn => { frame = fn; return 1; },
    cancel: () => {}, interval: fn => { heartbeat = fn; return 2; }, clear: () => { cleared = true; } });
  touch.down({ x: .2 }); heartbeat(); touch.move({ x: .3 }); touch.cancel(); frame();
  assert.deepEqual(sent.map(p => p.type), ['touchDown','touchPing','touchCancel']);
  assert.equal(touch.held, false); assert.equal(cleared, true);
});
test('bottom upward drag only forwards real touch and never substitutes a Home command', () => {
  const sent = [];
  const touch = createIosLiveTouch({ send: p => sent.push(p), schedule: () => 1,
    cancel: () => {}, interval: () => 1, clear: () => {} });
  touch.down({ x: 187, y: 800, width: 375, height: 812, rotation: 0 });
  touch.up({ x: 190, y: 560, width: 375, height: 812, rotation: 0 });
  assert.deepEqual(sent.map(p => p.type), ['touchDown','touchUp']);
  sent.length = 0;
  touch.down({ x: 187, y: 600, width: 375, height: 812, rotation: 0 });
  touch.up({ x: 190, y: 400, width: 375, height: 812, rotation: 0 });
  assert.deepEqual(sent.map(p => p.type), ['touchDown','touchUp']);
});
