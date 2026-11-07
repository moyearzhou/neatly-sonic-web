import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDeviceIds, remoteTileUrl, fitTileScreen, fitTileColumns, resizeTileColumns } from '../src/views/MultiRemote.mjs';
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
test('mixed phone and landscape tablet share image height without equal-column waste', () => {
  const ratios = [0.46, 1.6];
  const widths = fitTileColumns(2048, 1180, ratios);
  assert.ok(widths[1] > widths[0] * 2.5);
  assert.ok(widths.reduce((a, b) => a + b, 2) <= 2048.001);
  const images = widths.map((width, i) => fitTileScreen(width, 1180, ratios[i] * 1000, 1000));
  assert.ok(Math.abs(images[0].height - images[1].height) <= 1);
  assert.ok(images[1].height > fitTileScreen(1023, 1180, 1600, 1000).height * 1.4);
});
test('adaptive columns handle rotation, hidden controls and height limits', () => {
  for (const ratios of [[0.5], [0.5, 0.5], [0.5, 1.6, 0.75], [1.6, 1.6]]) {
    for (const options of [{}, { controls: false, navigation: false, shell: false }]) {
      const widths = fitTileColumns(1800, 900, ratios, options);
      assert.ok(widths.reduce((a, b) => a + b, (ratios.length - 1) * 2) <= 1800.001);
      const heights = widths.map((width, i) => fitTileScreen(width, 900, ratios[i] * 1000, 1000, options).height);
      assert.ok(Math.max(...heights) - Math.min(...heights) <= 1);
      assert.ok(Math.max(...heights) <= 900);
    }
  }
  assert.deepEqual(fitTileColumns(1800, 900, []), []);
  assert.deepEqual(fitTileColumns(1800, 900, [NaN]), fitTileColumns(1800, 900, [0.5]));
});
test('divider changes only neighboring columns, preserves total width and cannot collapse a device', () => {
  const original = [450, 1300, 300];
  assert.deepEqual(resizeTileColumns(original, 0, -150), [300, 1450, 300]);
  assert.deepEqual(original, [450, 1300, 300]);
  for (const delta of [-10000, 10000]) {
    const widths = resizeTileColumns(original, 0, delta);
    assert.equal(widths[0] + widths[1], 1750);
    assert.ok(Math.min(widths[0], widths[1]) >= 160);
    assert.equal(widths[2], 300);
  }
  assert.deepEqual(resizeTileColumns([100, 100], 0, -1000), [200 / 3, 200 - 200 / 3]);
});
