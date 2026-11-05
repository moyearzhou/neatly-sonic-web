import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenPreview } from '../src/components/DeviceScreen.mjs';
test('portrait, tablet and landscape screenshots fit the frame without cropping', () => {
  for (const dimensions of [[1080,2340], [1620,2160], [2800,1752]]) {
    const preview = screenPreview({ status: 'ONLINE' }, dimensions);
    assert.ok(preview.width <= 120 && preview.height <= 160);
    assert.equal(preview.width / preview.height, dimensions[0] / dimensions[1]);
  }
});
test('offline screenshots turn grayscale while busy and testing devices stay in color', () => {
  for (const status of ['OFFLINE','DISCONNECTED','UNAUTHORIZED','ERROR'])
    assert.equal(screenPreview({status}).offline,true);
  for (const status of ['ONLINE','DEBUGGING','TESTING'])
    assert.equal(screenPreview({status}).offline,false);
});
test('missing dimensions fall back to the device category', () => {
  assert.equal(screenPreview({deviceType:'TABLET'}).width,120);
  assert.equal(screenPreview({deviceType:'PHONE'}).height,160);
});
