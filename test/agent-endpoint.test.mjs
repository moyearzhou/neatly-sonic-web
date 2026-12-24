import test from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteTrace, agentEndpoints, normalizeAgentUrl, remoteAdbAddress, resolveAgentEndpoint, probeAgent, sendIfOpen } from '../src/views/RemoteEmulator/AgentEndpoint.mjs';
const agent = { host: '192.168.1.2', port: 7777, secretKey: 'test', remoteUrl: 'http://mini.example.ts.net:7777' };

test('LAN first, configured MagicDNS fallback; no page-host substitution', () => {
  assert.deepEqual(agentEndpoints(agent, 'http:'), ['ws://192.168.1.2:7777', 'ws://mini.example.ts.net:7777']);
  assert.deepEqual(agentEndpoints({ ...agent, remoteUrl: '' }, 'http:'), ['ws://192.168.1.2:7777']);
  assert.equal(normalizeAgentUrl(' https://mini.example.ts.net:443/ '), 'wss://mini.example.ts.net');
  assert.deepEqual(agentEndpoints({ host: '::1', port: 7777 }, 'http:'), ['ws://[::1]:7777']);
});
test('invalid endpoints rejected; HTTPS requires secure endpoint', () => {
  for (const url of ['javascript:alert(1)', 'ws://user:pass@host', 'ws://host/path', 'ws://host?key=1', 'ws://host/#key', 'ws://host:99999']) {
    assert.throws(() => normalizeAgentUrl(url));
  }
  assert.deepEqual(agentEndpoints({ ...agent, remoteUrl: 'wss://remote.example:8443' }, 'https:'), ['wss://remote.example:8443']);
  assert.deepEqual(agentEndpoints(agent, 'https:'), []);
});
test('ADB uses the reported TCP host when remote control uses an HTTPS proxy', () => {
  const nas = { ...agent, host: '100.112.227.56', remoteUrl: 'wss://proxy.example.com' };
  assert.equal(remoteAdbAddress(nas, 39689), '100.112.227.56:39689');
  assert.equal(remoteAdbAddress(nas, 43153), '100.112.227.56:43153');
  assert.equal(remoteAdbAddress(agent, 5038), '192.168.1.2:5038');
  assert.deepEqual(agentEndpoints(nas, 'https:'), ['wss://proxy.example.com']);
});
test('ADB supports IPv6 and never substitutes a proxy for a missing or invalid TCP address', () => {
  assert.equal(remoteAdbAddress({ host: 'fd7a:115c:a1e0::1' }, 39689), '[fd7a:115c:a1e0::1]:39689');
  assert.equal(remoteAdbAddress({ host: '[::1]' }, 5038), '[::1]:5038');
  for (const host of ['', 'unknown', 'ws://agent', 'agent/path', 'user@agent']) {
    assert.equal(remoteAdbAddress({ host, remoteUrl: 'wss://proxy.example.com' }, 39689), '');
  }
  for (const port of [0, -1, 65536, 1.5, 'invalid']) assert.equal(remoteAdbAddress(agent, port), '');
});
test('reachable LAN never attempts remote; failing LAN falls back', async () => {
  const attempts = [];
  const probe = async base => { attempts.push(base); return base; };
  assert.equal(await resolveAgentEndpoint(agent, { probe }), 'ws://192.168.1.2:7777');
  assert.equal(attempts.length, 1);
  const result = await resolveAgentEndpoint(agent, { probe: async (base, key, options) => {
    assert.equal(key, 'test');
    if (base.includes('192.168')) { assert.equal(options.timeout, 1500); throw Error('unreachable'); }
    assert.equal(options.timeout, 6000); return base;
  } });
  assert.equal(result, 'ws://mini.example.ts.net:7777');
});
test('concurrent Agents and devices do not share endpoint state', async () => {
  const probe = async base => { if (base.includes('192.168')) throw Error(); return base; };
  const [a, b, c] = await Promise.all([
    resolveAgentEndpoint(agent, { probe }),
    resolveAgentEndpoint({ ...agent, remoteUrl: 'ws://other.example:8888' }, { probe }),
    resolveAgentEndpoint(agent, { probe }),
  ]);
  assert.equal(a, c); assert.notEqual(a, b);
});
test('cancel prevents fallback; all failures produce actionable error', async () => {
  const controller = new AbortController(); let attempts = 0;
  await assert.rejects(resolveAgentEndpoint(agent, { signal: controller.signal, probe: async () => {
    attempts += 1; controller.abort(); throw Error('cancelled');
  } }), /cancelled/);
  assert.equal(attempts, 1);
  await assert.rejects(resolveAgentEndpoint(agent, { probe: async () => { throw Error(); } }), /远程访问地址/);
});
class FakeSocket extends EventTarget {
  static instances = [];
  readyState = 0; sent = []; closed = false;
  constructor(url) { super(); this.url = url; FakeSocket.instances.push(this); }
  send(value) { this.sent.push(value); }
  close() { this.closed = true; this.readyState = 3; }
  emit(type, data) { const e = new Event(type); e.data = data; this.dispatchEvent(e); }
}
test('probe validates Agent identity without device connection; closes on success', async () => {
  const promise = probeAgent('ws://mini:7777', 'identity', { WebSocketClass: FakeSocket });
  const socket = FakeSocket.instances.at(-1);
  assert.equal(socket.url, 'ws://mini:7777/websockets/agent/connection');
  socket.readyState = 1; socket.emit('open');
  assert.deepEqual(JSON.parse(socket.sent[0]), { key: 'identity' });
  socket.emit('message', '{"msg":"agentReady"}');
  assert.equal(await promise, 'ws://mini:7777'); assert.equal(socket.closed, true);
});
test('probe times out and cancels without leaving sockets', async () => {
  const promise = probeAgent('ws://mini', 'key', { WebSocketClass: FakeSocket, timeout: 10 });
  const socket = FakeSocket.instances.at(-1);
  await assert.rejects(promise, /超时/); assert.equal(socket.closed, true);
  const controller = new AbortController();
  const cancelled = probeAgent('ws://mini', 'key', { WebSocketClass: FakeSocket, signal: controller.signal });
  const other = FakeSocket.instances.at(-1); controller.abort();
  await assert.rejects(cancelled, /取消/); assert.equal(other.closed, true);
});
test('CONNECTING/CLOSED/null commands are dropped, never queued or replayed', () => {
  const socket = new FakeSocket('ws://mini');
  assert.equal(sendIfOpen(socket, 'touch-before-open'), false);
  socket.readyState = 1;
  assert.equal(sendIfOpen(socket, 'touch-now'), true);
  assert.deepEqual(socket.sent, ['touch-now']);
  socket.close(); assert.equal(sendIfOpen(socket, 'touch-after-close'), false);
  assert.equal(sendIfOpen(null, 'touch'), false);
});

test('probe trace correlates ready and timeout stages without endpoint or auth data', async t => {
  const logs = [];
  t.mock.method(console, 'info', line => logs.push(line));
  const trace = createRemoteTrace('harmony');
  const options = { trace, WebSocketClass: FakeSocket, timeout: 15 };
  const probe = () => probeAgent('wss://private.test', 'private-key', options);
  const ok = probe();
  const socket = FakeSocket.instances.at(-1);
  assert.match(trace.query, /^mstTrace=[a-f0-9]{16}$/);
  assert.equal(socket.url, `wss://private.test/websockets/agent/connection?${trace.query}`);
  socket.readyState = 1;
  socket.emit('open');
  socket.emit('message', '{"msg":"agentReady"}');
  await ok;
  await assert.rejects(probe(), /超时/);
  const noReply = probe();
  const waiting = FakeSocket.instances.at(-1);
  waiting.readyState = 1;
  waiting.emit('open');
  await assert.rejects(noReply, /超时/);
  assert.ok(logs.every(line => line.includes(`trace=${trace.query.slice(9)}`) && !line.includes('private')));
  assert.deepEqual(logs.map(line => line.split('event=')[1].split(' timeoutMs')[0]), [
    'start', 'probe_start', 'probe_open authSent=true', 'agentReady_received',
    'probe_start', 'probe_timeout readyState=0', 'probe_start', 'probe_open authSent=true', 'probe_timeout readyState=1',
  ]);
});
