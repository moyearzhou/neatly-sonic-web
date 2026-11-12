import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createIosFrameRenderer } from '../src/views/RemoteEmulator/IOSFrameRenderer.mjs';

function setup(options = {}) {
  const images = [];
  const blobs = [];
  const revoked = [];
  const drawn = [];
  let resizes = 0;
  let width = 810;
  let height = 1080;
  const canvas = {
    get width() { return width; },
    set width(value) { width = value; resizes++; },
    get height() { return height; },
    set height(value) { height = value; resizes++; },
    getContext: () => ({ drawImage: (image) => drawn.push(image.src) }),
  };
  const renderer = createIosFrameRenderer(() => canvas, {
    schedule: callback => callback(),
    createImage: () => {
      const image = { width: 810, height: 1080 };
      images.push(image);
      return image;
    },
    ...options,
    urls: {
      createObjectURL: (blob) => {
        blobs.push(blob);
        return `frame-${blobs.length}`;
      },
      revokeObjectURL: (url) => revoked.push(url),
    },
  });
  return { renderer, images, blobs, revoked, drawn, canvas, resizes: () => resizes };
}

test('slow decoding keeps only the latest pending frame and releases every URL', async () => {
  const s = setup();
  s.renderer.push('first');
  for (let i = 0; i < 100; i++) s.renderer.push(`pending-${i}`);
  assert.equal(s.images.length, 1);
  s.images[0].onload();
  assert.equal(s.images.length, 2);
  assert.equal(await s.blobs[1].text(), 'pending-99');
  s.images[1].onload();
  assert.deepEqual(s.drawn, ['frame-1', 'frame-2']);
  assert.deepEqual(s.revoked, ['frame-1', 'frame-2']);
  assert.equal(s.resizes(), 0);
});

test('rotation resizes the canvas to the decoded image dimensions', () => {
  const s = setup();
  s.renderer.push('landscape');
  Object.assign(s.images[0], { width: 1080, height: 810 });
  s.images[0].onload();
  assert.equal(s.canvas.width, 1080);
  assert.equal(s.canvas.height, 810);
  assert.equal(s.resizes(), 2);
});

test('a corrupt frame releases resources and allows the next frame to render', () => {
  const s = setup();
  s.renderer.push('bad');
  s.renderer.push('good');
  s.images[0].onerror();
  assert.deepEqual(s.drawn, []);
  s.images[1].onload();
  assert.deepEqual(s.drawn, ['frame-2']);
  assert.deepEqual(s.revoked, ['frame-1', 'frame-2']);
});

test('closing during decode discards pending work and ignores a late callback', () => {
  const s = setup();
  s.renderer.push('first');
  s.renderer.push('pending');
  const lateLoad = s.images[0].onload;
  s.renderer.close();
  s.renderer.close();
  lateLoad();
  s.renderer.push('after close');
  assert.equal(s.images.length, 1);
  assert.equal(s.images[0].onload, null);
  assert.deepEqual(s.drawn, []);
  assert.deepEqual(s.revoked, ['frame-1']);
});

test('missing canvas still releases the decoded image', () => {
  let image;
  const revoked = [];
  const renderer = createIosFrameRenderer(() => null, {
    createImage: () => (image = {}),
    urls: { createObjectURL: () => 'frame', revokeObjectURL: (url) => revoked.push(url) },
  });
  renderer.push('frame');
  image.onload();
  assert.deepEqual(revoked, ['frame']);
});


test('capture time reaches presentation only for the frame still on the canvas', () => {
  const callbacks = [], presented = [];
  const s = setup({ schedule: callback => callbacks.push(callback), presented: capture => presented.push(capture) });
  const packet = capture => {
    const bytes = new Uint8Array(14), view = new DataView(bytes.buffer);
    view.setUint32(0, 0x4e565431); view.setFloat64(4, capture);
    bytes.set([255, 216], 12); return bytes;
  };
  s.renderer.push(packet(10000));
  assert.deepEqual(presented, []);
  s.images[0].onload();
  assert.deepEqual(presented, []);
  s.renderer.push(packet(10016));
  s.images[1].onload();
  callbacks[0](); // A newer decoded frame replaced this one before paint.
  assert.deepEqual(presented, []);
  callbacks[1]();
  assert.deepEqual(presented, [10016]);
  s.renderer.close();
});
