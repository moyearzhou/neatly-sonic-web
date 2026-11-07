// Axios 0.21 uses CancelToken. Keep cancellation scoped to this audit session.
export function createAuditRequests(api, timeoutMs = 10000) {
  const active = new Set();
  return {
    async post(path, body) {
      const cancel = api.CancelToken?.source();
      let timer, rejectPending;
      const abort = () => { cancel?.cancel('审计请求已取消'); rejectPending(new Error('审计请求已取消')); };
      // Let late connect responses identify and close their child; cancel only background work.
      const background = path === '/frame' || path === '/heartbeat';
      if (background) active.add(abort);
      try {
        const deadline = new Promise((_, reject) => {
          rejectPending = reject;
          timer = setTimeout(abort, timeoutMs);
        });
        const r = await Promise.race([
          api.post(`/controller/audit/sessions${path}`, body, { timeout: timeoutMs, ...(cancel ? { cancelToken: cancel.token } : {}) }),
          deadline,
        ]);
        if (r.code !== 2000) throw new Error('审计会话请求失败');
        return r.data;
      } finally { clearTimeout(timer); active.delete(abort); }
    },
    cancel() { for (const abort of active) abort(); },
  };
}
