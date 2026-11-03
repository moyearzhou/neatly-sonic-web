import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapIosPointer } from '../src/views/RemoteEmulator/IOSPointer.mjs';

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
