import { auditTime } from './AuditReplay.mjs';

export const actionNames = { REMOTE_START: '远控连接', REMOTE_END: '远控断开', TOUCH_TAP: '点击', TOUCH_LONG_PRESS: '长按', TOUCH_SWIPE: '滑动', DEVICE_KEY: '设备按键', DEVICE_OPERATION: '设备操作', TEXT_INPUT: '输入文本', APP_LAUNCH: '启动应用', APP_STOP: '停止应用', SCREENSHOT: '截图' };
export const resultNames = { REQUESTED: '已受理', SUCCESS: '成功', FAILED: '失败' };
export function operationOf(event) {
  try { const detail = typeof event.detail === 'string' ? JSON.parse(event.detail) : event.detail; return detail?.operation || {}; } catch { return {}; }
}
const number = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const point = value => typeof value === 'string' && /^\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*$/.test(value) ? value.split(',').map(Number) : null;
export function gestureOf(event) {
  if (!['TOUCH_TAP', 'TOUCH_LONG_PRESS', 'TOUCH_SWIPE'].includes(event.action) || event.result === 'FAILED') return null;
  const op = operationOf(event);
  let start = [number(op.startX), number(op.startY)], end = [number(op.endX), number(op.endY)];
  if (start.includes(null)) start = point(op.pointA || op.point);
  if (end.includes(null)) end = point(op.pointB || op.pointA || op.point);
  if (!start || !end || [...start, ...end].some(n => n === null || n < 0 || n >= 100000)) return null;
  const duration = Math.max(0, Math.min(60000, number(op.durationMs) ?? number(op.duration) ?? (event.action === 'TOUCH_LONG_PRESS' ? 1500 : 0)));
  const time = auditTime(event.createdAt);
  // Gestures aggregated from touchUp are recorded after the gesture. Command events are recorded before it.
  const startsAt = time - (op.startX != null ? duration : 0);
  return { event, start, end, duration, startsAt, endsAt: startsAt + duration };
}
export function eventSummary(event) {
  const op = operationOf(event), gesture = gestureOf(event), parts = [];
  if (gesture) { parts.push(`(${gesture.start.join(', ')})${event.action === 'TOUCH_SWIPE' ? ` → (${gesture.end.join(', ')})` : ''}`); if (gesture.duration) parts.push(`${gesture.duration} ms`); }
  else if (op.point || op.pointA) parts.push(`${op.point || op.pointA}${op.pointB ? ` → ${op.pointB}` : ''}`);
  if (op.keyName) parts.push(`按键 ${op.keyName}`);
  if (op.bundle || op.pkg || op.bundleId) parts.push(op.bundle || op.pkg || op.bundleId);
  if (op.characterCount != null) parts.push(`${op.characterCount} 字符`);
  if (!parts.length && op.operation) parts.push(op.operation);
  return parts.join(' · ') || '—';
}
export function gestureAt(events, child, time) {
  let latest = null;
  for (const event of events) {
    if (event.deviceSessionId !== child) continue;
    const gesture = gestureOf(event);
    if (gesture && time >= gesture.startsAt && time <= gesture.endsAt + 1200 && (!latest || gesture.startsAt > latest.startsAt)) latest = gesture;
  }
  return latest;
}
// This is a direction diagram, not a mapping onto historical screen pixels: old logs lack coordinate dimensions.
export function gestureDiagram(gesture, time) {
  const [x, y] = gesture.start, dx = gesture.end[0] - x, dy = gesture.end[1] - y;
  const scale = 65 / Math.max(Math.abs(dx), Math.abs(dy), 1);
  const a = [100 - dx * scale / 2, 65 - dy * scale / 2], b = [100 + dx * scale / 2, 65 + dy * scale / 2];
  const progress = gesture.duration ? Math.max(0, Math.min(1, (time - gesture.startsAt) / gesture.duration)) : 1;
  return { a, b, cursor: [a[0] + (b[0] - a[0]) * progress, a[1] + (b[1] - a[1]) * progress] };
}
export async function loadReplayEvents(get, sessionId, valid = () => true, end = new Date().toISOString().replace('T', ' ').replace('Z', '')) {
  const events = new Map();
  for (let page = 1; page <= 100000; page++) {
    const r = await get({ category: 'DEVICE', sessionId, end, page, pageSize: 100 });
    if (!valid()) return null;
    if (r.code !== 2000) throw new Error('操作日志读取失败');
    for (const event of r.data.content) events.set(event.id, event);
    if (page * 100 >= r.data.totalElements) return [...events.values()].sort((a, b) => auditTime(a.createdAt) - auditTime(b.createdAt) || a.id - b.id);
    if (!r.data.content.length) throw new Error('操作日志分页异常');
  }
  throw new Error('操作日志超出读取范围');
}
