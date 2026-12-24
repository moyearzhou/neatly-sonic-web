// One selected endpoint per remote session; media/control never race different Agents.
export function normalizeAgentUrl(value) {
  const text = value.trim();
  const url = new URL(text);
  if (text.length > 512 || !['ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)
      || !url.hostname || url.username || url.password || url.search || url.hash
      || url.pathname !== '/') {
    throw new Error('请输入完整的 Agent 地址，例如 ws://agent-name.tailnet.ts.net:7777，不能包含路径或账号');
  }
  url.protocol = ['https:', 'wss:'].includes(url.protocol) ? 'wss:' : 'ws:';
  return url.origin;
}

export function agentEndpoints(agent, protocol = globalThis.location?.protocol) {
  const host = agent.host?.includes(':') && !agent.host.startsWith('[') ? `[${agent.host}]` : agent.host;
  const candidates = [];
  if (host && agent.port > 0 && host !== 'unknown') {
    candidates.push(normalizeAgentUrl(`ws://${host}:${agent.port}`));
  }
  if (agent.remoteUrl?.trim()) candidates.push(normalizeAgentUrl(agent.remoteUrl));
  // HTTPS browsers block insecure WS before it can be probed.
  return [...new Set(candidates)].filter(url => protocol !== 'https:' || url.startsWith('wss:'));
}

// ADB uses a separate TCP port; an HTTPS/WSS proxy does not forward that port.
export function remoteAdbAddress(agent, port) {
  const host = agent.host?.trim();
  const tcpPort = Number(port);
  if (!host || host === 'unknown' || !Number.isInteger(tcpPort) || tcpPort < 1 || tcpPort > 65535) return '';
  const bracketedHost = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
  try {
    const url = new URL(normalizeAgentUrl(`ws://${bracketedHost}:${tcpPort}`));
    return `${url.hostname}:${tcpPort}`;
  } catch {
    return '';
  }
}

// Temporary per-attempt correlation only; never log endpoints, tickets, keys or message bodies.
export function createRemoteTrace(channel) {
  const start = performance.now();
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  const log = (event) => {
    console.info(`MST_REMOTE trace=${id} channel=${channel} elapsedMs=${Math.round(performance.now() - start)} event=${event}`);
  };
  log('start');
  return { query: `mstTrace=${id}`, log };
}

export function probeAgent(base, key, { signal, trace, timeout = 1500, WebSocketClass = globalThis.WebSocket } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('连接已取消')); return; }
    let socket;
    let timer;
    let settled = false;
    const finish = (event, error) => {
      if (settled) return;
      settled = true;
      trace?.log(event);
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (socket && socket.readyState < 2) socket.close();
      error ? reject(error) : resolve(base);
    };
    const abort = () => finish('probe_cancelled', new Error('连接已取消'));
    try {
      trace?.log(`probe_start timeoutMs=${timeout}`);
      socket = new WebSocketClass(`${base}/websockets/agent/connection${trace ? '?' + trace.query : ''}`);
      signal?.addEventListener('abort', abort, { once: true });
      timer = setTimeout(() => finish(`probe_timeout readyState=${socket.readyState}`, new Error('Agent 连接超时')), timeout);
      socket.addEventListener('open', () => {
        const sent = sendIfOpen(socket, JSON.stringify({ key }));
        trace?.log(`probe_open authSent=${sent}`);
      });
      socket.addEventListener('message', (event) => {
        try { if (JSON.parse(event.data).msg === 'agentReady') finish('agentReady_received'); }
        catch { finish('probe_invalid_response', new Error('Agent 响应无效')); }
      });
      socket.addEventListener('error', () => finish('probe_error', new Error('Agent 连接失败')));
      socket.addEventListener('close', event => finish(`probe_closed code=${event.code}`, new Error('Agent 未通过连接验证')));
    } catch (error) { finish('probe_start_failed', error); }
  });
}

export async function resolveAgentEndpoint(agent, options = {}) {
  const candidates = agentEndpoints(agent, options.protocol);
  const failures = [];
  for (let i = 0; i < candidates.length; i += 1) {
    if (options.signal?.aborted) throw new Error('连接已取消');
    try {
      return await (options.probe || probeAgent)(candidates[i], agent.secretKey, {
        ...options, timeout: i === 0 && candidates.length > 1 ? 1500 : 6000,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      // Only configured origins and a generic reason; never display auth keys or WS token paths.
      failures.push(`${candidates[i]}（${error.message}）`);
    }
  }
  throw new Error(candidates.length
    ? `无法连接此 Agent：${failures.join('；')}。请检查网络及 Agent 管理中的远程访问地址；域名需能在访问端解析`
    : '没有可用的 Agent 地址；HTTPS 页面需在 Agent 管理中配置 wss:// 远程地址');
}

// Never queue touch/commands: replay after a delayed connection could operate the wrong screen.
export function sendIfOpen(socket, message) {
  if (!socket || socket.readyState !== 1) return false;
  try { socket.send(message); return true; }
  catch { return false; }
}
