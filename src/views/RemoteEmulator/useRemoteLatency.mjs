import { ref, watch, onBeforeUnmount } from 'vue';
import { createRemoteLatency } from './RemoteLatency.mjs';

const key = 'nealty.remote.latency.v1';
export function useRemoteLatency(socket, ready, options = {}) {
  let stored;
  try { stored = localStorage.getItem(key); } catch { /* private browser storage */ }
  const enabled = ref(stored !== 'false'), milliseconds = ref(null);
  const monitor = createRemoteLatency({
    ...options,
    send: value => {
      const connection = socket();
      if (connection?.readyState !== WebSocket.OPEN || connection.bufferedAmount > 65536) return false;
      try { connection.send(JSON.stringify(value)); return true; } catch { return false; }
    },
    changed: value => { milliseconds.value = value; },
  });
  const reset = () => monitor.reset();
  watch(enabled, value => {
    try { localStorage.setItem(key, String(value)); } catch { /* preferences remain usable */ }
    reset();
  });
  const timer = setInterval(() => {
    if (!enabled.value || !ready() || document.hidden) reset();
    else monitor.tick();
  }, 250);
  onBeforeUnmount(() => { clearInterval(timer); reset(); });
  return { enabled, milliseconds, receive: monitor.receive, presented: monitor.presented, reset };
}
