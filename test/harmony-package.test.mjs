import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchHap } from '../src/views/RemoteEmulator/HarmonyPackage.mjs';
test('package URL fetch respects browser boundary and rejects oversized/empty packages', async () => {
 const previousFetch=globalThis.fetch, previousLocation=globalThis.location;
 globalThis.location={href:'https://example.test/'};
 try {
  await assert.rejects(fetchHap('file:///tmp/test.hap',new AbortController().signal),/HTTP/);
  await assert.rejects(fetchHap('https://user:password@example.test/',new AbortController().signal),/HTTP/);
  let options;
  globalThis.fetch=async (_,opts)=>{options=opts;return new Response(new Uint8Array([1,2,3]));};
  const file=await fetchHap('/package.hap',new AbortController().signal);
  assert.equal(file.size,3);assert.equal(file.name,'package.hap');assert.equal(options.credentials,'omit');
  globalThis.fetch=async()=>new Response('',{headers:{'content-length':String(129*1024*1024)}});
  await assert.rejects(fetchHap('/large.hap',new AbortController().signal),/128 MiB/);
  globalThis.fetch=async()=>new Response('');await assert.rejects(fetchHap('/empty.hap',new AbortController().signal),/Empty/);
 } finally {globalThis.fetch=previousFetch;globalThis.location=previousLocation;}
});
