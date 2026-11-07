import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIosTap, mapIosPointer } from '../src/views/RemoteEmulator/IOSPointer.mjs';

test('small mouse wobble remains a tap while intentional dragging is a swipe', () => {
  const start = { clientX: 100, clientY: 100 };
  assert.equal(isIosTap(start, { clientX: 102, clientY: 101 }), true);
  assert.equal(isIosTap(start, { clientX: 104, clientY: 100 }), true);
  assert.equal(isIosTap(start, { clientX: 104, clientY: 104 }), false);
  assert.equal(isIosTap(start, { clientX: 100, clientY: 140 }), false);
});

test('landscape iPad uses WDA landscape dimensions without swapping twice', () => {
  assert.deepEqual(mapIosPointer({clientX: 415, clientY: 320},
    {left: 10, top: 20, width: 540, height: 405}, {width: 1080, height: 810}, 1080, 810),
  {x: 810, y: 600});
});

test('rotation and scaled MJPEG preserve logical coordinates', () => {
  assert.deepEqual(mapIosPointer({clientX: 202.5, clientY: 270},
    {left: 0, top: 0, width: 405, height: 540}, {width: 405, height: 540}, 1080, 810),
  {x: 405, y: 540});
});

test('portrait initialization and pointer boundaries remain within the screen', () => {
  assert.deepEqual(mapIosPointer({clientX: 410, clientY: -1},
    {left: 0, top: 0, width: 405, height: 540}, {width: 810, height: 1080}, 810, 1080),
  {x: 809, y: 0});
});

test('decorative canvas border is excluded from device coordinates even when scaled', async () => {
  const { iosContentRect } = await import('../src/views/RemoteEmulator/IOSPointer.mjs');
  assert.deepEqual(iosContentRect({ offsetWidth: 381, offsetHeight: 818, clientLeft: 3, clientTop: 3 },
    { left: 10, top: 20, width: 762, height: 1636 }), { left: 16, top: 26, width: 750, height: 1624 });
});
