import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuditSession } from '../src/views/RemoteEmulator/AuditSession.mjs';
function fixture(parentId) {
  const calls = []; let time = 100000, visible = true, ready = true, policy = { captureEnabled: true, sampleSeconds: 2 };
  const api = { async post(path, body) {
    calls.push({ path, body });
    return { code: 2000, data: path.endsWith('/connect') ? { ticket: 'ticket', deviceSessionId: 'child', policy } : path.endsWith('/heartbeat') ? policy : { id: 'root' } };
  } };
  const session = createAuditSession({ api, parentId, source: () => ({}), frameAt: () => time, ready: () => ready,
    now: () => time, hidden: () => !visible, encode: async () => 'jpeg' });
  return { session, calls, advance: ms => { time += ms; }, hidden: () => { visible = false; }, disconnect: () => { ready = false; }, disable: () => { policy = { ...policy, captureEnabled: false }; } };
}
test('same device session survives reconnect and samples respect dynamic policy', async () => {
  const f = fixture(); try {
    await f.session.connect(1); await f.session.sample(); await f.session.sample();
    assert.equal(f.calls.filter(c => c.path.endsWith('/frame')).length, 1);
    f.advance(2000); await f.session.sample();
    assert.equal(f.calls.filter(c => c.path.endsWith('/frame')).length, 2);
    await f.session.connect(1);
    assert.equal(f.calls.filter(c => c.path.endsWith('/connect'))[1].body.deviceSessionId, 'child');
    assert.equal(f.calls.filter(c => c.path === '/controller/audit/sessions').length, 1);
    f.disable(); await f.session.beat(); f.advance(2000); await f.session.sample();
    assert.equal(f.session.state, 'DISABLED');
  } finally { await f.session.close(); }
});
test('background and disconnected frames are gaps, never stale screenshots', async () => {
  const f = fixture('group'); try { await f.session.connect(1); f.hidden(); await f.session.sample(); assert.equal(f.session.state, 'BACKGROUND');
    assert.equal(f.calls.filter(c => c.path.endsWith('/frame')).length, 0);
  } finally { await f.session.close(); }
  assert.deepEqual(f.calls.at(-1).body, { sessionId: 'group', deviceSessionId: 'child' });
  const g = fixture(); try { await g.session.connect(1); g.disconnect(); await g.session.sample(); assert.equal(g.session.state, 'NO_FRAME'); } finally { await g.session.close(); }
});
test('unconnected tile teardown cannot close its parent group', async () => {
  const f = fixture('group'); await f.session.close(); assert.equal(f.calls.length, 0);
});
test('upload errors are observable and later samples can recover', async () => {
  let fail = true; const f = fixture();
  const original = f.session;
  await original.connect(1);
  // A failing encoder exercises the same failure state as failed uploads.
  const s = createAuditSession({ api: { async post(path) { return { code: 2000, data: path.endsWith('/connect') ? { deviceSessionId: 'c', ticket: 't', policy: { captureEnabled: true, sampleSeconds: 2 } } : { id: 'r' } }; } }, source: () => ({}), frameAt: () => Date.now(), ready: () => true, hidden: () => false, encode: async () => { if (fail) throw new Error(); return 'jpeg'; } });
  try { await s.connect(1); await s.sample(); assert.equal(s.state, 'UPLOAD_FAILED'); fail = false; await s.sample(); assert.equal(s.state, 'CAPTURING'); } finally { await s.close(); await original.close(); }
});

test('a late connect after navigation closes only its child and never starts sampling', async () => {
  let resolveConnect; const calls = [];
  const s = createAuditSession({ parentId: 'group', api: { async post(path, body) {
    calls.push({ path, body });
    if (path.endsWith('/connect')) return await new Promise(resolve => { resolveConnect = resolve; });
    return { code: 2000, data: {} };
  } }, source: () => ({}), frameAt: Date.now, ready: () => true, hidden: () => false });
  const pending = s.connect(1); await s.close();
  resolveConnect({ code: 2000, data: { deviceSessionId: 'late-child', policy: { captureEnabled: true, sampleSeconds: 2 }, ticket: 't' } });
  await assert.rejects(pending, /已关闭/); await s.sample();
  assert.deepEqual(calls.at(-1).body, { sessionId: 'group', deviceSessionId: 'late-child' });
  assert.equal(calls.filter(c => c.path.endsWith('/frame')).length, 0);
  await assert.rejects(s.connect(1), /已关闭/);
});

test('hung frame request times out, cancels transport, and permits a later sample', async () => {
  let hang = true, cancelled = 0; const frames = [];
  const api = {
    CancelToken: { source() { return { token: {}, cancel() { cancelled++; } }; } },
    async post(path, body, options) {
      if (path.endsWith('/frame')) {
        frames.push({ body, options }); if (hang) return new Promise(() => {});
      }
      return { code: 2000, data: path.endsWith('/connect') ? { deviceSessionId: 'c', ticket: 't', policy: { captureEnabled: true, sampleSeconds: 2 } } : { id: 'r' } };
    },
  };
  const s = createAuditSession({ api, source: () => ({}), frameAt: Date.now, ready: () => true, hidden: () => false, encode: async () => 'jpeg', requestTimeoutMs: 20 });
  try {
    await s.connect(1); const pending = s.sample(); await s.sample(); await pending;
    assert.equal(frames.length, 1); assert.equal(s.state, 'UPLOAD_FAILED'); assert.equal(cancelled, 1);
    assert.equal(frames[0].options.timeout, 20); assert.ok(frames[0].options.cancelToken);
    hang = false; await s.sample(); assert.equal(s.state, 'CAPTURING'); assert.equal(frames.length, 2);
  } finally { await s.close(); }
});
test('close immediately cancels an upload and encoder, heartbeat requests never overlap', async () => {
  const calls = []; let cancelled = 0, closed = 0, resolveFrame;
  const api = {
    CancelToken: { source() { return { token: {}, cancel() { cancelled++; } }; } },
    async post(path) {
      calls.push(path);
      if (path.endsWith('/heartbeat')) return new Promise(() => {});
      if (path.endsWith('/frame')) { resolveFrame?.(); return new Promise(() => {}); }
      return { code: 2000, data: path.endsWith('/connect') ? { deviceSessionId: 'c', ticket: 't', policy: { captureEnabled: true, sampleSeconds: 2 } } : { id: 'r' } };
    },
  };
  const s = createAuditSession({ api, source: () => ({}), frameAt: Date.now, ready: () => true, hidden: () => false,
    encoderFactory: () => ({ encode: async () => 'jpeg', close() { closed++; } }) });
  await s.connect(1); const beat = s.beat(); await s.beat();
  const uploading = new Promise(done => { resolveFrame = done; }); const sample = s.sample(); await uploading;
  await s.close(); await Promise.all([sample, beat]);
  assert.equal(closed, 1); assert.equal(cancelled, 2);
  assert.equal(calls.filter(p => p.endsWith('/heartbeat')).length, 1);
});
test('a reconnect failure after page close cannot create a replacement audit session', async () => {
  let rejectReconnect, connects = 0; const calls = [];
  const s = createAuditSession({ api: { async post(path) {
    calls.push(path);
    if (path.endsWith('/connect')) {
      if (++connects === 2) return new Promise((_, reject) => { rejectReconnect = reject; });
      return { code: 2000, data: { deviceSessionId: 'c', ticket: 't', policy: {} } };
    }
    return { code: 2000, data: { id: 'r' } };
  } }, source: () => ({}), frameAt: Date.now, ready: () => true, hidden: () => false });
  await s.connect(1); const reconnect = s.connect(1); await s.close();
  rejectReconnect(new Error('offline')); await assert.rejects(reconnect, /offline/);
  assert.equal(calls.filter(p => p === '/controller/audit/sessions').length, 1);
  assert.equal(connects, 2);
});
