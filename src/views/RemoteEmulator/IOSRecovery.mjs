// Waiting for a cable/passcode is cheap polling; only actual connection failures
// use a short recovery burst followed by a low-frequency retry. Stable video resets the burst.
export const iosDeveloperUnavailableMessage = 'Mac 的 iOS 开发连接不可用，WDA 无法启动；请在 Mac 的 Xcode 设备窗口确认连接恢复后重试';

export function blockUnavailableIosDeveloper(state, recovery) {
  if (state !== 'developer_unavailable') return false;
  recovery.blocked(iosDeveloperUnavailableMessage);
  return true;
}

export function createIosRecovery({ connect, stop, status, schedule = setTimeout, cancel = clearTimeout, now = Date.now }) {
  let timer;
  let enabled = false;
  let generation = 0;
  let failures = 0;
  let stableSince = null;
  const clear = () => { cancel(timer); timer = undefined; };
  const later = (delay) => {
    clear();
    timer = schedule(() => { timer = undefined; if (enabled) connect(generation); }, delay);
  };
  return {
    start() {
      clear(); enabled = true; generation++; failures = 0; stableSince = null;
      connect(generation);
    },
    valid(token) { return enabled && token === generation; },
    wait(state) {
      if (!enabled) return;
      stableSince = null;
      status(state);
      later(state === 'busy' ? 5000 : 10000);
    },
    failed(message) {
      if (!enabled || timer !== undefined) return;
      stableSince = null;
      generation++; stop(); failures++;
      if (failures > 5) {
        status('retrying', `${message}；连续恢复失败，改为每分钟检查一次`);
        later(60000);
      } else {
        status('retrying', `${message}；正在自动恢复（${failures}/5）`);
        later(Math.min(3000 * 2 ** (failures - 1), 30000));
      }
    },
    frame() {
      if (!enabled) return;
      if (stableSince === null) stableSince = now();
      if (now() - stableSince >= 60000) failures = 0;
      status('streaming');
    },
    finish(message) {
      this.close(); status('expired', message);
    },
    blocked(message) {
      this.close(); status('exhausted', message);
    },
    close() {
      enabled = false; generation++; clear(); stop();
    },
  };
}

export function probeIosDevice(base, key, iosDevice, { signal, WebSocketClass = globalThis.WebSocket } = {}) {
  return new Promise((resolve, reject) => {
    let socket;
    let timer;
    let settled = false;
    const finish = (error, state) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      if (socket && socket.readyState < 2) socket.close();
      error ? reject(error) : resolve(state);
    };
    const abort = () => finish(new Error('连接已取消'));
    if (signal?.aborted) { abort(); return; }
    try {
      socket = new WebSocketClass(`${base}/websockets/agent/connection`);
      timer = setTimeout(() => finish(new Error('设备状态检查超时')), 10000);
      signal?.addEventListener('abort', abort, { once: true });
      socket.onopen = () => socket.send(JSON.stringify({ key, iosDevice }));
      socket.onmessage = ({ data }) => {
        try {
          const message = JSON.parse(data);
          if (message.msg !== 'iosDeviceState') throw Error('Agent 需要更新以支持 iOS 自动恢复');
          finish(null, message.state);
        } catch (error) { finish(error); }
      };
      socket.onerror = () => finish(new Error('无法检查设备状态'));
      socket.onclose = () => finish(new Error('设备状态连接已断开'));
    } catch (error) { finish(error); }
  });
}
