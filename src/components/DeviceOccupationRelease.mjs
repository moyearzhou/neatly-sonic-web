export function releaseConfirmation(occupation) {
  return occupation.kind === 'TASK'
    ? '释放后将中断该设备上的任务会话及远控连接，是否继续？'
    : '释放后将断开该设备的远控连接，是否继续？';
}

export function releaseExpectation(occupation) {
  return { sessionId: occupation.sessionId ?? null, revision: occupation.revision ?? null };
}

export async function waitForDeviceRelease(inspect, original, {
  attempts = 12,
  delay = () => new Promise(resolve => setTimeout(resolve, 2000)),
  isActive = () => true,
} = {}) {
  for (let i = 0; i < attempts && isActive(); i++) {
    if (i > 0) await delay();
    if (!isActive()) return 'CANCELLED';
    const current = await inspect();
    if (!isActive()) return 'CANCELLED';
    if (current.state === 'AVAILABLE') return 'AVAILABLE';
    if (current.state === 'UNAVAILABLE') return 'UNAVAILABLE';
    if (current.sessionId && current.sessionId !== original.sessionId) return 'CHANGED';
  }
  return isActive() ? 'UNCONFIRMED' : 'CANCELLED';
}
