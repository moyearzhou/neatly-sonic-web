export function iosDeviceStatus(state = {}, status, now = Date.now()) {
  const offline = ['OFFLINE', 'DISCONNECTED'].includes(status);
  const expired = !state.observedAt || now - state.observedAt > 75000;
  const type = offline ? 'DISCONNECTED' : expired ? 'UNKNOWN' : state.connectionType;
  const remote = offline ? 'disconnected' : expired ? 'unknown' : state.remoteState;
  const stale = offline || expired || type === 'DISCONNECTED' || state.batteryStale
    || !state.batteryUpdatedAt || now - state.batteryUpdatedAt > 90000;
  return {
    connection: { USB: 'USB 连接', NETWORK: '无线连接', 'USB+NETWORK': 'USB + 无线', DISCONNECTED: '已断开' }[type] || '连接待确认',
    remote: { ready: '已就绪', starting: '启动中', locked: '等待解锁', pairing: '等待信任此电脑', automation_unavailable: '等待自动化授权', signing_required: 'WDA 需要续签', not_started: '尚未启动', unavailable: '服务不可用', disconnected: '设备已断开' }[remote] || '待确认',
    stale,
    batteryTime: state.batteryUpdatedAt ? new Date(state.batteryUpdatedAt).toLocaleTimeString() : '尚未采集',
  };
}
