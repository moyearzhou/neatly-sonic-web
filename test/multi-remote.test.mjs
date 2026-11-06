import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceIds, remoteTileUrl, fitTileScreen } from '../src/views/MultiRemote.mjs';
import { frameRect, withinFrame } from '../src/views/RemoteEmulator/RemoteFullscreen.mjs';
test('selection ignores duplicates and invalid device IDs', () => {
  assert.deepEqual(parseDeviceIds('2,3,2,0,-1,abc,4<script>,99999999999'), [2, 3]);
  assert.deepEqual(parseDeviceIds(undefined), []);
});
test('each supported platform uses its existing independent remote page', () => {
  for (const [platform, prefix] of [[1, 'Android'], [2, 'IOS'], [6, 'Harmony']]) {
    assert.equal(remoteTileUrl({ id: 3, platform }), `/${prefix}Remote/3?embedded=1`);
  }
  assert.equal(remoteTileUrl({ id: 3, platform: 99 }), null);
});
test('multi-device fullscreen maps only visible image and rejects letterbox clicks', () => {
  const surface = {
    width: 500, height: 1000,
    ownerDocument: { documentElement: { classList: { contains: (name) => name === 'remote-tile-cinema' } } },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 1000 }),
  };
  const rect = frameRect(surface, null);
  assert.deepEqual(rect, { left: 150, top: 0, width: 500, height: 1000 });
  assert.equal(withinFrame({ clientX: 100, clientY: 500 }, rect), false);
  assert.equal(withinFrame({ clientX: 400, clientY: 500 }, rect), true);
  surface.width = 2000; surface.height = 1000;
  assert.deepEqual(frameRect(surface, null), { left: 0, top: 300, width: 800, height: 400 });
});
test('fullscreen reserves external controls and fits the actual portrait or landscape surface', () => {
  const portrait = fitTileScreen(650, 1000, 542, 1206);
  assert.ok(portrait.width + 44 + 8 + 8 <= 650);
  assert.ok(portrait.height + 44 + 8 + 8 <= 1000);
  assert.ok(Math.abs(portrait.width / portrait.height - 542 / 1206) < .002);
  const hidden = fitTileScreen(650, 1000, 542, 1206, { controls: false, navigation: false, shell: false });
  assert.ok(hidden.height > portrait.height);
  const landscape = fitTileScreen(650, 1000, 1206, 542);
  assert.ok(landscape.width <= 590);
  assert.ok(Math.abs(landscape.width / landscape.height - 1206 / 542) < .02);
});
