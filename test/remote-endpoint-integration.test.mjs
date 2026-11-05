import test from 'node:test';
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
    useRoute: () => ({params:{deviceId:3}}), useRouter: () => ({replace:noop}), useI18n: () => ({t:x=>x}),
    useStore: () => ({state:{project:{id:1}}}), useClipboard: () => ({toClipboard:noop}), defineProps:noop,
    axios: { get: async (path) => ({ code:2000, data: path.includes('/agents') ? agent : {id:3,udId:'device',platform,status:'ONLINE',agentId:7} }) },
    resolveAgentEndpoint: async (value, options) => { calls.push({value,options}); return 'ws://tail.example:7777'; }, sendIfOpen:noop,
    createIosFrameRenderer: () => ({close:noop,push:noop}), isIosTap:noop, mapIosPointer:noop,
    createIosRecovery: () => ({valid:()=>true, close:noop}), probeIosDevice:async()=> 'ready',
    HarmonyMse: class { destroy() {} }, H264Decoder: class { destroy() {} }, JMuxer:class {},
    ElMessage: Object.assign(noop,{error:noop,info:noop}),
    window: { innerWidth:1440, localStorage:{getItem:()=>null} }, localStorage:{getItem:()=> 'token'},
    document: {getElementById:()=>null}, WebSocket:Socket, VideoDecoder:undefined, MediaSource:class {},
    setTimeout:()=>1, setInterval:()=>1, clearTimeout:noop, clearInterval:noop, AbortController, console,
  };
  const names=Object.keys(context);
  const suffix=file.startsWith('Harmony') ? 'await connect(); return {disconnect};' : 'device.value = {udId:"device"}; agent.value = await axios.get("/agents").then(r=>r.data); await openSocket(); return {disconnect:stopConnections};';
  const run = new Function(...names, `return (async()=>{${source}\n${suffix}})();`);
  const session=await run(...names.map(n=>context[n]));
  return { session,sockets,calls,unmount };
}
test('Harmony session uses configured resolver endpoint and aborts probe on teardown', async () => {
  const {session,sockets,calls}=await loadSession('HarmonyRemote.vue',6);
  assert.equal(calls.length,1);
  assert.equal(sockets[0].url,'ws://tail.example:7777/websockets/harmony/device');
  session.disconnect(); assert.equal(calls[0].options.signal.aborted,true); assert.equal(sockets[0].readyState,3);
});
test('iOS control, terminal and screen all use the resolved endpoint and teardown together', async () => {
  const {session,sockets,calls}=await loadSession('IOSRemote.vue',2);
  assert.equal(calls.length,1);assert.equal(sockets.length,3);
  for(const socket of sockets) assert.ok(socket.url.startsWith('ws://tail.example:7777/websockets/ios/'));
  session.disconnect(); assert.equal(calls[0].options.signal.aborted,true);
  assert.ok(sockets.every(s=>s.readyState===3));
});
