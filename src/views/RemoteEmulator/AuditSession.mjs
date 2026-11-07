import { createAuditEncoder } from './AuditCapture.mjs';
import { createAuditRequests } from './AuditRequests.mjs';
export { encodeJpeg } from './AuditCapture.mjs';

// Audit identity outlives socket reconnects; a new page opens a new logical session.
export function createAuditSession({ api, parentId, source, frameAt, ready, now = Date.now, hidden = () => document.hidden, encode, requestTimeoutMs = 10000, encoderFactory = createAuditEncoder }) {
  let root = parentId || null, child = null, sequence = 0, policy = null, disposed = false;
  let sampleTimer, heartbeatTimer, busy = false, state = 'WAITING', lastUploaded = 0;
  const requests = createAuditRequests(api, requestTimeoutMs);
  const post = requests.post;
  const encoder = encode ? null : encoderFactory();
  const capture = encode || ((element, value) => encoder.encode(element, value));
  let beating = false;
  const beat = async () => {
    if (!child || disposed || beating) return;
    beating = true;
    try { policy = await post('/heartbeat', { sessionId: root, deviceSessionId: child, state }); }
    catch { if (!disposed) state = 'UPLOAD_FAILED'; }
    finally { beating = false; }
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
      const jpeg = await capture(source(), policy);
      if (disposed || hidden() || !policy.captureEnabled || !ready()) return;
      await post('/frame', { sessionId: root, deviceSessionId: child, sequence: ++sequence, capturedAt, jpeg });
      if (!disposed) { lastUploaded = capturedAt; state = 'CAPTURING'; }
    } catch { if (!disposed) state = 'UPLOAD_FAILED'; }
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
        if (disposed) throw error;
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
      encoder?.close(); requests.cancel();
      if (root && (!parentId || child)) try { await post('/close', { sessionId: root, ...(parentId ? { deviceSessionId: child } : {}) }); } catch { /* Server timeout closes abandoned sessions. */ }
    },
    sample, beat, get state() { return state; },
  };
}
