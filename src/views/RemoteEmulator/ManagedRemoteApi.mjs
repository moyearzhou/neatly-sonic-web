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

export async function joinSocket(sessionId, controlId, events, signal, trace) {
  const getTicket = () => readManagedSession(http, {
    method: 'POST', url: `${resource}/join`, data: { sessionId, controlId },
  }, signal);
  trace.log('ticket_start');
  let ticket = await getTicket();
  trace.log('ticket_received');
  if (signal.aborted) throw new Error('连接已取消');
  const origins = agentEndpoints(ticket);
  if (!origins.length) throw new Error('当前页面需要可用的 Agent WSS 地址');
  for (let i = 0; i < origins.length; i++) {
    if (i > 0) ticket = await getTicket();
    try {
      trace.log('socket_start');
      return await attach(`${origins[i]}/websockets/managed-android/${encodeURIComponent(ticket.udid)}?${trace.query}`,
        ticket.ticket, events, signal, trace);
    } catch (error) {
      if (signal.aborted || i === origins.length - 1) throw error;
    }
  }
}

function attach(url, ticket, events, signal, trace) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('连接已取消')); return; }
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    let joined = false;
    let firstBinary = true;
    const abort = () => { trace.log('local_cancel'); socket.close(); };
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { trace.log(`join_timeout readyState=${socket.readyState}`); socket.close(); }, 4500);
    socket.onopen = () => {
      trace.log('socket_open');
      socket.send(JSON.stringify({ type: 'join', ticket }));
    };
    socket.onmessage = ({ data }) => {
      if (typeof data !== 'string') {
        if (joined && firstBinary) { firstBinary = false; trace.log('first_binary_received'); }
        if (joined) events.frame(data);
        return;
      }
      const message = JSON.parse(data);
      if (message.msg === 'screenUnavailable') trace.log('screenUnavailable');
      if (message.msg === 'joined') {
        trace.log('joined');
        joined = true;
        clearTimeout(timer);
        resolve(socket);
      }
      if (joined) events.message(message);
    };
    socket.onerror = () => { trace.log('socket_error'); socket.close(); };
    socket.onclose = event => {
      trace.log(`closed code=${event.code} joined=${joined}`);
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (joined) events.closed();
      else reject(new Error('无法加入 Agent 会话，请检查连接后重试'));
    };
  });
}
