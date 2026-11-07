// Audit identity outlives socket reconnects; a new page opens a new logical session.
export function createAuditSession({ api, parentId, source, frameAt, ready, now = Date.now, hidden = () => document.hidden, encode = encodeJpeg }) {
  let root = parentId || null, child = null, sequence = 0, policy = null, disposed = false;
  let sampleTimer, heartbeatTimer, busy = false, state = 'WAITING', lastUploaded = 0;
  const post = async (path, body) => {
    const r = await api.post(`/controller/audit/sessions${path}`, body);
    if (r.code !== 2000) throw new Error('审计会话请求失败');
    return r.data;
  };
  const beat = async () => {
    if (!child || disposed) return;
    try { policy = await post('/heartbeat', { sessionId: root, deviceSessionId: child, state }); }
    catch { state = 'UPLOAD_FAILED'; }
  };
  const sample = async () => {
    if (disposed || !child || busy || !policy) return;
    if (!policy.captureEnabled) { state = 'DISABLED'; return; }
    if (hidden()) { state = 'BACKGROUND'; return; }
    const capturedAt = now(), latest = frameAt();
    if (!ready() || !latest || capturedAt - latest > 15000) { state = 'NO_FRAME'; return; }
    if (capturedAt - lastUploaded < policy.sampleSeconds * 1000) return;
    busy = true;
    try {
      const jpeg = await encode(source(), policy);
      if (disposed) return;
      await post('/frame', { sessionId: root, deviceSessionId: child, sequence: ++sequence, capturedAt, jpeg });
      lastUploaded = capturedAt; state = 'CAPTURING';
    } catch { state = 'UPLOAD_FAILED'; }
    finally { busy = false; }
  };
  return {
    async connect(deviceId) {
      if (disposed) throw new Error('审计会话已关闭');
      if (!root) root = (await post('', { mode: 'SINGLE' })).id;
      if (disposed) { await post('/close', { sessionId: root }); throw new Error('审计会话已关闭'); }
      let result;
      try { result = await post('/connect', { sessionId: root, deviceSessionId: child, deviceId }); }
      catch (error) {
        // A timeout-ended child cannot be resumed. Keep its history and start a new segment.
        if (!child) throw error;
        child = null;
        if (!parentId) root = (await post('', { mode: 'SINGLE' })).id;
        result = await post('/connect', { sessionId: root, deviceId });
        sequence = 0; lastUploaded = 0;
      }
      child = result.deviceSessionId; policy = result.policy;
      // Navigation can finish while connect is in flight; close the late child without starting timers.
      if (disposed) { await post('/close', { sessionId: root, ...(parentId ? { deviceSessionId: child } : {}) }); throw new Error('审计会话已关闭'); }
      if (!sampleTimer) { sampleTimer = setInterval(sample, 500); heartbeatTimer = setInterval(beat, 15000); }
      return result.ticket;
    },
    async close() {
      disposed = true; clearInterval(sampleTimer); clearInterval(heartbeatTimer);
      if (root && (!parentId || child)) try { await post('/close', { sessionId: root, ...(parentId ? { deviceSessionId: child } : {}) }); } catch { /* Server timeout closes abandoned sessions. */ }
    },
    sample, beat, get state() { return state; },
  };
}
export async function encodeJpeg(element, policy) {
  if (!element) throw new Error('没有可用画面');
  const w = element.videoWidth || element.width, h = element.videoHeight || element.height;
  if (!w || !h) throw new Error('画面尚未就绪');
  const scale = Math.min(1, policy.maxDimension / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', policy.jpegQuality / 100));
  if (!blob || blob.size > 1048576) throw new Error('截图过大或编码失败');
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob);
  });
}
