import test from 'node:test';
import assert from 'node:assert/strict';
import { gestureOf, gestureAt, gestureDiagram, eventSummary, loadReplayEvents, replayCoordinateSpace, gestureOverlay } from '../src/views/AuditReplayEvents.mjs';
const event = (values = {}, operation = { startX: 20, startY: 100, endX: 80, endY: 40, durationMs: 400 }) => ({ id: 1, deviceSessionId: 'phone', createdAt: '2026-11-07 15:00:02.000', action: 'TOUCH_SWIPE', result: 'REQUESTED', detail: JSON.stringify({ operation }), ...values });
const time = Date.parse('2026-11-07T15:00:02Z');
test('aggregated gesture uses end time, duration and matching device only', () => {
  const e = event(), g = gestureOf(e);
  assert.equal(g.startsAt, time - 400); assert.equal(g.endsAt, time);
  assert.equal(gestureAt([e], 'phone', time - 401), null);
  assert.equal(gestureAt([e], 'tablet', time), null);
  assert.equal(gestureAt([e], 'phone', time).event.id, 1);
  assert.equal(gestureAt([e], 'phone', time + 1201), null);
  const d = gestureDiagram(g, time - 200);
  assert(d.a[0] < d.b[0]); assert(d.a[1] > d.b[1]); assert.deepEqual(d.cursor, [50, 70]);
  assert.match(eventSummary(e), /\(20, 100\) → \(80, 40\).*400 ms/);
});
test('command points start at record time; tap and long press retain coordinates', () => {
  const tap = gestureOf(event({ action: 'TOUCH_TAP' }, { point: '0, 10' }));
  assert.deepEqual(tap.start, [0, 10]); assert.deepEqual(tap.end, [0, 10]); assert.equal(tap.startsAt, time);
  const long = gestureOf(event({ action: 'TOUCH_LONG_PRESS' }, { point: '20,30' }));
  assert.equal(long.duration, 1500); assert.equal(long.startsAt, time);
});
test('failed, malformed or absent coordinates never fabricate a gesture', () => {
  for (const e of [event({ result: 'FAILED' }), event({ detail: 'bad JSON' }), event({}, {}), event({}, { startX: -1, startY: 0, endX: 0, endY: 1 }), event({ action: 'DEVICE_KEY' })]) assert.equal(gestureOf(e), null);
  assert.equal(eventSummary(event({ action: 'DEVICE_KEY' }, { keyName: 'home' })), '按键 home');
});
test('logs paginate with fixed session/end, deduplicate and preserve chronological order', async () => {
  const calls = [], rows = Array.from({ length: 101 }, (_, i) => event({ id: i + 1 }));
  const result = await loadReplayEvents(async params => { calls.push(params); return { code: 2000, data: { totalElements: 101, content: params.page === 1 ? rows.slice(1).reverse() : [rows[0]] } }; }, 'root', () => true, '2026-11-07 15:10:00');
  assert.equal(result.length, 101); assert.equal(result[0].id, 1); assert.equal(calls[1].sessionId, 'root'); assert.equal(calls[0].end, calls[1].end);
  assert.equal(await loadReplayEvents(async () => ({}), 'root', () => false), null);
  await assert.rejects(loadReplayEvents(async () => ({ code: 1003 }), 'root'), /读取失败/);
  await assert.rejects(loadReplayEvents(async () => ({ code: 2000, data: { content: [], totalElements: 101 } }), 'root'), /分页异常/);
});
test('overlay uses device coordinates, excludes contain black bars and archive letterbox', () => {
  const device = { replayDevice: { platform: 1, size: '1080x2340' } };
  const space = replayCoordinateSpace(device, 540, 1170);
  const g = gestureOf(event({}, { startX: 540, startY: 1170, endX: 540, endY: 0, durationMs: 400 }));
  const raw = gestureOverlay(g, time, space, { width: 540, height: 1170 }, { width: 600, height: 580 });
  const archive = gestureOverlay(g, time, space, { width: 1280, height: 1280 }, { width: 600, height: 580 });
  assert.deepEqual(raw.a, [300, 290]); assert.deepEqual(raw.b, [300, 0]); assert.deepEqual(raw, archive);
  assert.deepEqual(replayCoordinateSpace(device, 1170, 540), { width: 2340, height: 1080 });
  assert.deepEqual(replayCoordinateSpace({ target: 'iPhone 13 mini', replayDevice: { platform: 2, size: '1080x2340' } }, 562, 1218), { width: 375, height: 812 });
  assert.equal(replayCoordinateSpace({ replayDevice: { platform: 2 } }, 500, 1000), null);
  assert.equal(gestureOverlay(g, time, null, { width: 540, height: 1170 }, { width: 600, height: 580 }), null);
  assert.equal(gestureOverlay(g, time, { width: 10, height: 10 }, { width: 540, height: 1170 }, { width: 600, height: 580 }), null);
});
