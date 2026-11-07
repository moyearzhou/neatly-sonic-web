export function auditTime(value) {
  if (typeof value === 'number') return value;
  if (!value) return NaN;
  const text = String(value).replace(' ', 'T');
  return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(text) ? text : `${text}Z`);
}
export function prepareTrack(frames) {
  const rows = frames.map(f => ({ ...f, time: Number(f.captured_at) })).sort((a, b) => a.time - b.time);
  const intervals = rows.slice(1).map((f, i) => f.time - rows[i].time).filter(n => n > 0).sort((a, b) => a - b);
  const typical = intervals.length ? intervals[Math.floor((intervals.length - 1) / 2)] : 2000;
  return { rows, maxAge: Math.max(5000, Math.min(300000, typical * 1.5)) };
}
export function frameAt(track, time) {
  let lo = 0, hi = track.rows.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (track.rows[mid].time <= time) lo = mid + 1; else hi = mid; }
  const row = track.rows[lo - 1];
  if (!row) return { row: null, reason: '该时刻尚无采样' };
  if (row.storage_state === 'EXPIRED') return { row: null, reason: '画面已过期清理' };
  if (time - row.time > track.maxAge) return { row: null, reason: `采样缺口，距上一帧 ${Math.floor((time - row.time) / 1000)} 秒` };
  return { row, reason: '' };
}
export function adjacentTime(tracks, time, direction) {
  let candidate = direction > 0 ? Infinity : -Infinity;
  for (const track of tracks) for (const row of track.rows) {
    if (direction > 0 && row.time > time && row.time < candidate || direction < 0 && row.time < time && row.time > candidate) candidate = row.time;
  }
  return Number.isFinite(candidate) ? candidate : time;
}
export async function loadReplayIndex(get, child, valid = () => true) {
  let after = -1, through, rows = [];
  do {
    const r = await get({ deviceSessionId: child, after, through });
    if (!valid()) return null;
    if (r.code !== 2000) throw new Error('无法读取采样时间索引');
    rows.push(...r.data.frames); through = r.data.through;
    if (!r.data.hasMore) return prepareTrack(rows);
    if (r.data.next <= after) throw new Error('时间索引分页异常');
    after = r.data.next;
  } while (valid());
  return null;
}
// One request per tile, with only the newest pending frame retained. Old replies never repaint a seek.
export function createFrameLoader({ fetchFrame, show, fail, makeUrl = bytes => URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })), decode = async url => { const image = new Image(); image.src = url; await image.decode(); }, revoke = url => URL.revokeObjectURL(url) }) {
  let wanted = null, running = false, disposed = false;
  const cache = new Map();
  async function drain() {
    if (running || disposed) return;
    running = true;
    try {
      while (wanted && !disposed) {
        const id = wanted;
        if (cache.has(id)) { show(cache.get(id), id); break; }
        try {
          const bytes = await fetchFrame(id);
          if (disposed) break;
          const url = makeUrl(bytes);
          // Keep the visible frame until its replacement is decoded, not just downloaded.
          try { await decode(url); } catch (error) { revoke(url); throw error; }
          if (disposed) { revoke(url); break; }
          cache.set(id, url);
          if (wanted === id) show(url, id);
          while (cache.size > 12) { const oldest = cache.keys().next().value; revoke(cache.get(oldest)); cache.delete(oldest); }
        } catch (error) { if (wanted === id && !disposed) fail(error, id); }
        if (wanted === id) break;
      }
    } finally { running = false; }
  }
  return {
    request(id) { wanted = id; if (id) drain(); },
    dispose() { disposed = true; wanted = null; for (const url of cache.values()) revoke(url); cache.clear(); },
  };
}
