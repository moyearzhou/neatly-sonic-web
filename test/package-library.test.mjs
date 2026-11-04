import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  platforms,
  fileSize,
  packageFile,
  packageEndpoint,
  downloadProgressText,
} from '../src/components/PackageLibrary.mjs';
test('platforms accept only installable package formats', () => {
  assert.equal(platforms.Harmony.accept, '.hap');
  assert.equal(platforms.iOS.accept, '.ipa');
  assert.equal(platforms.Android.type, 1);
  assert.equal(fileSize(null), '未知');
});
test('download uses authenticated same-origin endpoint and rejects JSON auth failures', async () => {
  globalThis.localStorage = { getItem: () => 'test-token' };
  globalThis.fetch = async (url, options) => {
    assert.equal(url, packageEndpoint(4));
    assert.equal(options.headers.SonicToken, 'test-token');
    return new Response('{"code":1001}', {
      headers: { 'content-type': 'application/json' },
    });
  };
  await assert.rejects(
    () => packageFile({ id: 4, filename: 'test.apk' }),
    /下载失败/
  );
});

test('download progress distinguishes unknown size, transfer and parsing', () => {
  assert.equal(downloadProgressText({ stage: 'QUEUED' }), '等待下载…');
  assert.match(downloadProgressText({ stage: 'PARSING' }), /正在解析并保存/);
  assert.equal(
    downloadProgressText({
      stage: 'DOWNLOADING',
      downloadedBytes: 1048576,
      totalBytes: 2097152,
      bytesPerSecond: 524288,
    }),
    '1.0 MB / 2.0 MB · 512 KB/s'
  );
  assert.match(
    downloadProgressText({
      stage: 'DOWNLOADING',
      downloadedBytes: 100,
      totalBytes: -1,
    }),
    /总大小未知/
  );
});
