import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  frameRect,
  withinFrame,
} from '../src/views/RemoteEmulator/RemoteFullscreen.mjs';
import { mapIosPointer } from '../src/views/RemoteEmulator/IOSPointer.mjs';
test('fullscreen portrait frame excludes side bars and preserves touch scaling', () => {
  const element = {
    width: 400,
    height: 800,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 1200,
      height: 800,
    }),
  };
  const rect = frameRect(element, element);
  assert.deepEqual(rect, { left: 400, top: 0, width: 400, height: 800 });
  assert.equal(withinFrame({ clientX: 100, clientY: 400 }, rect), false);
  assert.deepEqual(
    mapIosPointer({ clientX: 600, clientY: 400 }, rect, element, 400, 800),
    { x: 200, y: 400 }
  );
});
test('fullscreen landscape video excludes top bars and normal layout stays unchanged', () => {
  const original = { left: 10, top: 20, width: 800, height: 800 };
  const video = {
    videoWidth: 1600,
    videoHeight: 800,
    getBoundingClientRect: () => original,
  };
  assert.deepEqual(frameRect(video, video), {
    left: 10,
    top: 220,
    width: 800,
    height: 400,
  });
  assert.equal(frameRect(video, null), original);
});

test('fullscreen stage keeps video letterbox mapping while nested input stays in the stage', () => {
  const video = {
    videoWidth: 400,
    videoHeight: 800,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 1200,
      height: 800,
    }),
  };
  const stage = { contains: (node) => node === video };
  const rect = frameRect(video, stage);
  assert.deepEqual(rect, { left: 400, top: 0, width: 400, height: 800 });
  assert.equal(withinFrame({ clientX: 100, clientY: 400 }, rect), false);
  assert.equal(withinFrame({ clientX: 600, clientY: 400 }, rect), true);
});
