import test from 'node:test';
import { createRemoteTrace, agentEndpoints } from '../src/views/RemoteEmulator/AgentEndpoint.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Compile the actual Vue script with mocked platform services, retaining session lifecycle logic.
async function loadSession(file, platform) {
  let source = (await readFile(new URL(`../src/views/RemoteEmulator/${file}`, import.meta.url), 'utf8')).split('<script setup>')[1].split('</script>')[0];
  source = source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\s*/gm, '').replace(/^import ['"][^'"]+['"];\s*/gm, '');
  source = source.replace(/const img = import.meta.globEager\([^;]+;/, 'const img = {};');
  const sockets = []; const calls = []; const unmount = [];
  class Socket {
    readyState = 0; bufferedAmount = 0;
    constructor(url) { this.url = url; sockets.push(this); }
    send() {} close() { this.readyState = 3; }
  }
  const agent = { id: 7, host: '192.168.4.2', port: 7777, secretKey: 'test', remoteUrl: 'ws://tail.example:7777' };
  const refs = value => ({ value });
  const noop = () => {};
  const context = {
    ref: refs, computed: fn => ({ get value() { return fn(); } }), onMounted: noop, onBeforeUnmount: fn => unmount.push(fn), watch: noop, nextTick: noop,
    createRemoteTrace, createAuditSession: () => ({ connect: async () => 'audit-ticket', close: noop }),
    useRemoteLatency: () => ({ reset: noop, presented: noop, receive: () => false }),
    createHarmonyInput: () => ({ reset: noop }),
    useRoute: () => ({query: {},params:{deviceId:3}}), useRouter: () => ({replace:noop}), useI18n: () => ({t:x=>x}),
    useStore: () => ({state:{project:{id:1}}}), useClipboard: () => ({toClipboard:noop}), defineProps:noop,
    axios: { get: async (path) => ({ code:2000, data: path.includes('/agents') ? agent : {id:3,udId:'device',platform,status:'ONLINE',agentId:7} }) },
    resolveAgentEndpoint: async (value, options) => { calls.push({value,options}); return 'ws://tail.example:7777'; }, sendIfOpen:noop,
    createIosMouse: () => ({ reset: noop, cancel: noop }), createIosLiveTouch: () => ({ cancel: noop }),
    createIosKeyboard: () => ({}), blockUnavailableIosDeveloper: () => false,
    createIosFrameRenderer: () => ({close:noop,push:noop}), isIosTap:noop, mapIosPointer:noop,
    createIosRecovery: () => ({valid:()=>true, close:noop}), probeIosDevice:async()=> 'ready',
    HarmonyMse: class { constructor(video, canvas, muxer, render) { this.render = render; } push() { this.render(400, 800); } destroy() {} }, H264Decoder: class { destroy() {} }, JMuxer:class {},
    ElMessage: Object.assign(noop,{error:noop,info:noop}),
    window: { addEventListener:noop, innerWidth:1440, localStorage:{getItem:()=>null} }, localStorage:{getItem:()=> 'token'},
    document: {addEventListener:noop, getElementById:()=>null}, WebSocket:Socket, VideoDecoder:undefined, MediaSource:class {},
    setTimeout:()=>1, setInterval:()=>1, clearTimeout:noop, clearInterval:noop, AbortController, console,
  };
  const names=Object.keys(context);
  const suffix=file.startsWith('Harmony') ? 'await connect(); return {disconnect};' : 'device.value = {udId:"device"}; agent.value = await axios.get("/agents").then(r=>r.data); await openSocket(); return {disconnect:stopConnections};';
  const run = new Function(...names, `return (async()=>{${source}\n${suffix}})();`);
  const session=await run(...names.map(n=>context[n]));
  return { session,sockets,calls,unmount };
}
test('Harmony session correlates probe, ready, first render and teardown', async t => {
  const logs = [];
  t.mock.method(console, 'info', line => logs.push(line));
  const {session,sockets,calls}=await loadSession('HarmonyRemote.vue',6);
  assert.equal(calls.length,1);
  const url = new URL(sockets[0].url);
  assert.equal(url.origin + url.pathname, 'ws://tail.example:7777/websockets/harmony/device');
  assert.equal(url.searchParams.get('auditTicket'), 'audit-ticket');
  assert.equal('mstTrace=' + url.searchParams.get('mstTrace'), calls[0].options.trace.query);
  sockets[0].onmessage({ data: '{"type":"ready"}' });
  sockets[0].onmessage({ data: new ArrayBuffer(12) });
  sockets[0].onmessage({ data: new ArrayBuffer(12) });
  assert.deepEqual(logs.map(line => line.split('event=')[1]).slice(-3),
    ['ready_received', 'first_video_received', 'first_render']);
  assert.ok(logs.every(line => !line.includes('audit-ticket')));
  session.disconnect(); assert.equal(calls[0].options.signal.aborted,true); assert.equal(sockets[0].readyState,3);
});
test('iOS control, terminal and screen all use the resolved endpoint and teardown together', async () => {
  const {session,sockets,calls}=await loadSession('IOSRemote.vue',2);
  assert.equal(calls.length,1);assert.equal(sockets.length,3);
  for(const socket of sockets) assert.ok(socket.url.startsWith('ws://tail.example:7777/websockets/ios/'));
  session.disconnect(); assert.equal(calls[0].options.signal.aborted,true);
  assert.ok(sockets.every(s=>s.readyState===3));
});

test('managed monitor traces join, first binary and unavailable without exposing the ticket', async t => {
  const source = (await readFile(new URL('../src/views/RemoteEmulator/ManagedRemoteApi.mjs', import.meta.url), 'utf8'))
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const logs = [];
  t.mock.method(console, 'info', line => logs.push(line));
  const trace = createRemoteTrace('managed_android');
  const events = [];
  const ticket = { ticket: 'private-ticket', udid: 'private-udid', remoteUrl: 'wss://private.example' };
  class Socket {
    constructor(url) { this.url = url; queueMicrotask(() => this.onopen()); }
    send(body) {
      assert.deepEqual(JSON.parse(body), { type: 'join', ticket: ticket.ticket });
      this.onmessage({ data: '{"msg":"joined"}' });
    }
  }
  const join = new Function('http', 'readManagedSession', 'WebSocket', 'agentEndpoints', `${source}\nreturn joinSocket;`)(
    {}, async () => ticket, Socket, agentEndpoints);
  const socket = await join(1, null, {
    frame: () => events.push('frame'), message: msg => events.push(msg.msg), closed: () => events.push('closed'),
  }, new AbortController().signal, trace);
  assert.ok(socket.url.endsWith('?' + trace.query));
  socket.onmessage({ data: new ArrayBuffer(32) });
  socket.onmessage({ data: new ArrayBuffer(64) });
  socket.onmessage({ data: '{"msg":"screenUnavailable"}' });
  socket.onclose({ code: 1006, reason: 'private-reason' });
  assert.deepEqual(events, ['joined', 'frame', 'frame', 'screenUnavailable', 'closed']);
  assert.equal(logs.filter(line => line.includes('first_binary_received')).length, 1);
  assert.ok(logs.some(line => line.includes('event=screenUnavailable')));
  assert.ok(logs.some(line => line.includes('event=closed code=1006 joined=true')));
  assert.ok(logs.every(line => !line.includes('private')));
});
