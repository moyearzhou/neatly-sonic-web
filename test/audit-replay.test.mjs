import test from 'node:test';
import assert from 'node:assert/strict';
import { auditTime, prepareTrack, frameAt, adjacentTime, loadReplayIndex, createFrameLoader } from '../src/views/AuditReplay.mjs';
const row = (id, time, state = 'RAW') => ({ id, captured_at: time, frame_sequence: Number(id), storage_state: state });
test('real capture time drives frames, gaps and expiry rather than sample index', () => {
  const track = prepareTrack([row('1', 1000), row('4', 3000), row('8', 20000, 'ARCHIVED'), row('9', 22000, 'EXPIRED')]);
  assert.equal(frameAt(track, 999).row, null);
  assert.equal(frameAt(track, 4000).row.id, '4');
  assert.match(frameAt(track, 10000).reason, /缺口/);
  assert.equal(frameAt(track, 20000).row.id, '8');
  assert.match(frameAt(track, 22000).reason, /过期/);
  assert.equal(auditTime('2026-11-07 15:00:00'), Date.parse('2026-11-07T15:00:00Z'));
});
test('frame stepping spans selected devices on their shared time axis', () => {
  const a = prepareTrack([row('1', 1000), row('2', 3000)]), b = prepareTrack([row('3', 2000), row('4', 4000)]);
  assert.equal(adjacentTime([a, b], 2000, 1), 3000);
  assert.equal(adjacentTime([a, b], 2000, -1), 1000);
  assert.equal(adjacentTime([a], 3000, 1), 3000);
});
test('index pagination holds a snapshot and stops when view is disposed', async () => {
  const calls = [];
  const track = await loadReplayIndex(async params => { calls.push(params); return { code: 2000, data: calls.length === 1 ? { frames: [row('1', 1000)], through: 9, next: 1, hasMore: true } : { frames: [row('9', 5000)], through: 9, next: 9, hasMore: false } }; }, 'child');
  assert.equal(calls[1].through, 9); assert.equal(calls[1].after, 1); assert.equal(track.rows.length, 2);
  assert.equal(await loadReplayIndex(async () => ({ code: 2000, data: {} }), 'child', () => false), null);
  await assert.rejects(loadReplayIndex(async () => ({ code: 2000, data: { frames: [], through: 9, next: -1, hasMore: true } }), 'child'), /分页异常/);
});
test('rapid seeks discard old replies and dispose revokes cached media', async () => {
  const pending = [], shown = [], revoked = [];
  const loader = createFrameLoader({ fetchFrame: id => new Promise(resolve => pending.push({ id, resolve })), show: (url, id) => shown.push(id), fail: () => assert.fail(), makeUrl: b => `blob:${b}`, decode: async () => {}, revoke: url => revoked.push(url) });
  loader.request('1'); loader.request('2'); loader.request('3'); assert.equal(pending.length, 1);
  pending[0].resolve('1'); await new Promise(setImmediate); assert.equal(pending[1].id, '3'); assert.deepEqual(shown, []);
  pending[1].resolve('3'); await new Promise(setImmediate); assert.deepEqual(shown, ['3']);
  loader.request('1'); assert.deepEqual(shown, ['3', '1']);
  loader.dispose(); assert.deepEqual(revoked.sort(), ['blob:1', 'blob:3']);
});
test('a gap or navigation prevents an in-flight image from becoming visible', async () => {
  let resolve; const shown = [], revoked = [];
  const loader = createFrameLoader({ fetchFrame: () => new Promise(r => { resolve = r; }), show: x => shown.push(x), fail: () => {}, makeUrl: x => x, decode: async () => {}, revoke: x => revoked.push(x) });
  loader.request('1'); loader.request(null); resolve('old'); await new Promise(setImmediate); assert.deepEqual(shown, []);
  loader.request('2'); loader.dispose(); resolve('late'); await new Promise(setImmediate); assert.deepEqual(shown, []); assert.deepEqual(revoked, ['old']);
});
test('failed frame can be retried without leaking the request queue', async () => {
  let attempts = 0; const shown = [], failed = [];
  const loader = createFrameLoader({ fetchFrame: async () => { if (++attempts === 1) throw new Error('decode busy'); return 'ok'; }, show: x => shown.push(x), fail: e => failed.push(e.message), makeUrl: x => x, decode: async () => {}, revoke: () => {} });
  loader.request('1'); await new Promise(setImmediate); assert.deepEqual(failed, ['decode busy']);
  loader.request('1'); await new Promise(setImmediate); assert.deepEqual(shown, ['ok']); loader.dispose();
});
test('downloaded frames are shown only after decode; stale decodes and disposed URLs stay hidden', async () => {
  const decodes = [], shown = [], revoked = [];
  const loader = createFrameLoader({ fetchFrame: async id => id, makeUrl: id => `blob:${id}`, decode: url => new Promise(resolve => decodes.push({ url, resolve })), show: (_, id) => shown.push(id), fail: () => assert.fail(), revoke: url => revoked.push(url) });
  loader.request('1'); await new Promise(setImmediate); assert.deepEqual(shown, []);
  decodes[0].resolve(); await new Promise(setImmediate); assert.deepEqual(shown, ['1']);
  loader.request('2'); await new Promise(setImmediate); assert.deepEqual(shown, ['1']);
  loader.request('3'); decodes[1].resolve(); await new Promise(setImmediate); assert.deepEqual(shown, ['1']);
  decodes[2].resolve(); await new Promise(setImmediate); assert.deepEqual(shown, ['1', '3']);
  loader.request('4'); await new Promise(setImmediate); loader.dispose(); decodes[3].resolve(); await new Promise(setImmediate);
  assert.deepEqual(shown, ['1', '3']); assert.deepEqual(revoked.sort(), ['blob:1', 'blob:2', 'blob:3', 'blob:4']);
});
test('decode failure revokes the broken image and retry can display it', async () => {
  const shown = [], revoked = [], failed = []; let attempts = 0;
  const loader = createFrameLoader({ fetchFrame: async id => id, makeUrl: id => id, decode: async () => { if (++attempts === 1) throw new Error('bad JPEG'); }, show: url => shown.push(url), fail: error => failed.push(error.message), revoke: url => revoked.push(url) });
  loader.request('1'); await new Promise(setImmediate); assert.deepEqual(shown, []); assert.deepEqual(revoked, ['1']); assert.deepEqual(failed, ['bad JPEG']);
  loader.request('1'); await new Promise(setImmediate); assert.deepEqual(shown, ['1']); loader.dispose();
});
