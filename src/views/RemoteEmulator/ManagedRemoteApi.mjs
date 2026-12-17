import http from '@/http/axios';
import { readManagedSession } from './ManagedSessionRead.mjs';
import { agentEndpoints, remoteAdbAddress } from './AgentEndpoint.mjs';

const resource = '/controller/remote-sessions';

function unwrap(response) {
  if (response.code !== 2000) throw new Error(response.message || '远程会话暂不可用');
  return response.data;
}

export function activeSessions(deviceId, signal) {
  return readManagedSession(http, { url: resource, params: { deviceId } }, signal);
}

export function sessionDevices(signal) {
  return readManagedSession(http, { url: '/controller/devices/listAll', params: { platform: 1 } }, signal);
}

export async function sessionChange(action, data) {
  return unwrap(await http.post(action ? `${resource}/${action}` : resource, data));
}

export async function listAdbRegistrations() {
  return unwrap(await http.get(`${resource}/adb-registrations`));
}

export function adbCommand(endpoint) {
  const address = remoteAdbAddress(endpoint, endpoint.port);
  return address ? `adb connect ${address}` : '';
}

export async function joinSocket(sessionId, controlId, events, signal) {
  const getTicket = () => readManagedSession(http, {
    method: 'POST', url: `${resource}/join`, data: { sessionId, controlId },
  }, signal);
  let ticket = await getTicket();
  if (signal.aborted) throw new Error('连接已取消');
  const origins = agentEndpoints(ticket);
  if (!origins.length) throw new Error('当前页面需要可用的 Agent WSS 地址');
  for (let i = 0; i < origins.length; i++) {
    if (i > 0) ticket = await getTicket();
    try {
      return await attach(`${origins[i]}/websockets/managed-android/${encodeURIComponent(ticket.udid)}`,
        ticket.ticket, events, signal);
    } catch (error) {
      if (signal.aborted || i === origins.length - 1) throw error;
    }
  }
}

function attach(url, ticket, events, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('连接已取消')); return; }
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    let joined = false;
    const abort = () => socket.close();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, 4500);
    socket.onopen = () => socket.send(JSON.stringify({ type: 'join', ticket }));
    socket.onmessage = ({ data }) => {
      if (typeof data !== 'string') { if (joined) events.frame(data); return; }
      const message = JSON.parse(data);
      if (message.msg === 'joined') {
        joined = true;
        clearTimeout(timer);
        resolve(socket);
      }
      if (joined) events.message(message);
    };
    socket.onerror = abort;
    socket.onclose = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (joined) events.closed();
      else reject(new Error('无法加入 Agent 会话，请检查连接后重试'));
    };
  });
}
