import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { hasPicture } from '../src/views/RemoteEmulator/Scrcpy/CanvasVideo.mjs';
import { LiveVideo } from '../src/views/RemoteEmulator/Scrcpy/LiveVideo.mjs';

const script = (await readFile(new URL('../src/views/RemoteEmulator/ManagedRemote.vue', import.meta.url), 'utf8'))
  .split('<script setup>')[1].split('</script>')[0].replace(/^import .*;$/gm, '');
const config = Uint8Array.of(0, 0, 0, 1, 103, 128);
const key = Uint8Array.of(0, 0, 1, 101, 128);

async function monitor({ canvas = true, controller = false, failure } = {}) {
  const sockets = [], players = [], logs = [], timers = new Set();
  const node = new EventTarget();
  let unmount;
  class Player {
    constructor(options) { this.options = options; this.feeds = []; players.push(this); }
    feed(data) { this.feeds.push(data); }
    destroy() { this.destroyed = true; }
  }
  const context = {
    ref: value => ({ value }), computed: fn => ({ get value() { return fn(); } }),
    defineProps: () => ({ session: { id: 2, canView: true } }),
    onMounted() {}, onBeforeUnmount(fn) { unmount = fn; }, useRouter() {}, useClipboard: () => ({}),
    createRemoteTrace: () => ({ log: event => logs.push(event) }),
    setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); },
    VideoDecoder: canvas ? Player : undefined, EncodedVideoChunk: Player,
    CanvasVideo: Player, JMuxer: Player, LiveVideo, hasPicture, H264Decoder: class {},
    async joinSocket(id, controlId, events, signal) {
      const socket = { events, signal, close() {} };
      sockets.push(socket);
      events.message({ msg: 'joined', controller });
      if (failure) events.message({ msg: 'screenUnavailable', reason: failure });
      return socket;
    },
  };
  const view = new Function(...Object.keys(context), `${script}\nreturn { join, video, controller, screen, screenError, canRetry, statusLabel, point };`)(...Object.values(context));
  view.video.value = node;
  await view.join();
  return { ...view, node, timers, sockets, players, logs, unmount, events: sockets[0].events };
}

test('joined and binary packets are not a picture; first-frame timeout allows late presentation', async () => {
  const v = await monitor();
  assert.equal(v.screen.value, 'waiting');
  assert.notEqual(v.statusLabel.value, '只读监看');
  assert.equal(v.canRetry.value, false);
  [...v.timers][0]();
  assert.match(v.screenError.value, /未收到视频数据/);
  assert.equal(v.canRetry.value, true);
  v.events.frame(key);
  assert.equal(v.screen.value, 'unavailable');
  v.players[0].options.presented();
  assert.equal(v.statusLabel.value, '只读监看');
  assert.equal(v.canRetry.value, false);
  assert.equal(v.screenError.value, '');
  assert.equal(v.timers.size, 0);
  v.unmount();
});

test('capture closure and restart preserve control, discard stale decoder and restore on first drawing', async () => {
  const v = await monitor({ controller: true });
  v.events.frame(key);
  const old = v.players[0];
  old.options.presented();
  v.events.message({ msg: 'size', width: 1080, height: 1920 });
  v.node.getBoundingClientRect = () => ({ width: 800, height: 960, left: 20, top: 10 });
  assert.deepEqual(v.point({ clientX: 420, clientY: 490 }), { x: 540, y: 960 });
  assert.equal(v.point({ clientX: 30, clientY: 490 }), null);
  v.events.message({ msg: 'screenUnavailable', reason: 'capture_closed' });
  assert.equal(old.destroyed, true);
  assert.equal(v.controller.value, true);
  assert.match(v.screenError.value, /采集已中断/);
  assert.equal(v.point({}), null);
  v.events.message({ msg: 'screenRestarting' });
  old.options.presented(); old.options.error();
  assert.equal(v.screen.value, 'waiting');
  assert.equal(v.sockets.length, 1);
  assert.equal(v.sockets[0].signal.aborted, false);
  v.events.frame(config); v.events.frame(key);
  v.players[1].options.presented();
  assert.equal(v.screen.value, 'playing');
  assert.equal(v.controller.value, true);
  assert.deepEqual(v.logs, ['first_video_loaded', 'first_video_loaded']);
  v.events.message({ msg: 'roleChanged', controller: false });
  assert.equal(v.controller.value, false);
  assert.equal(v.players.length, 2);
  v.unmount();
});

test('early failure survives join resolution; reconnect and teardown isolate old events', async () => {
  const v = await monitor({ failure: 'start_failed' });
  assert.match(v.screenError.value, /未能启动/);
  assert.equal(v.canRetry.value, true);
  assert.equal(v.timers.size, 0);
  await v.join();
  assert.equal(v.sockets[0].signal.aborted, true);
  v.events.message({ msg: 'screenRestarting' }); v.events.closed();
  assert.equal(v.players.length, 2);
  assert.equal(v.screen.value, 'unavailable');
  const fresh = v.sockets[1].events;
  fresh.message({ msg: 'screenRestarting' });
  fresh.frame(config);
  [...v.timers][0]();
  assert.match(v.screenError.value, /首帧未能显示/);
  fresh.closed();
  assert.equal(v.screen.value, 'disconnected');
  assert.equal(v.timers.size, 0);
  v.unmount();
  fresh.message({ msg: 'screenRestarting' });
  assert.equal(v.players.length, 3);
});

test('decode failure and legacy unavailable message both offer retry', async () => {
  const v = await monitor();
  v.players[0].options.error();
  assert.equal(v.canRetry.value, true);
  assert.match(v.screenError.value, /解码失败/);
  v.events.message({ msg: 'screenUnavailable' });
  assert.equal(v.screenError.value, '设备画面暂不可用');
  v.unmount();
});

test('MSE fallback flushes a single complete picture and waits for loadeddata', async () => {
  const v = await monitor({ canvas: false });
  v.events.frame(config); v.events.frame(key);
  assert.equal(v.players[0].feeds.length, 0);
  assert.ok(v.players[0].options.flushingTime > 0);
  v.players[0].options.onReady();
  const [params, picture] = v.players[0].feeds;
  assert.equal(params.duration, undefined);
  assert.ok(picture.duration > 0);
  assert.deepEqual([...picture.video.slice(-6)], [0, 0, 0, 1, 9, 240]);
  assert.equal(v.screen.value, 'waiting');
  v.node.dispatchEvent(new Event('loadeddata'));
  assert.equal(v.screen.value, 'playing');
  v.unmount();
  v.node.dispatchEvent(new Event('error'));
  assert.equal(v.screen.value, 'disconnected');
});

test('delayed MSE startup cannot retain unbounded packets or revive a replaced player', async () => {
  const v = await monitor({ canvas: false });
  const first = v.players[0];
  v.events.frame(config);
  v.events.message({ msg: 'screenRestarting' });
  first.options.onReady();
  assert.equal(first.feeds.length, 0);
  assert.equal(first.destroyed, true);
  for (let i = 0; i < 61; i++) v.events.frame(key);
  assert.equal(v.canRetry.value, true);
  assert.equal(v.players[1].destroyed, true);
  v.unmount();
});
