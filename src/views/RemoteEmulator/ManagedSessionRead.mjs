function requestError(response, message, fallbackCode) {
  const code = response?.data?.code ?? response?.status ?? fallbackCode;
  const trace = response?.data?.traceId ?? response?.headers?.['x-trace-id'] ?? '未返回';
  return new Error(`${message}（code: ${code}，traceId: ${trace}）`);
}

export async function readManagedSession(api, config, signal) {
  // Axios 0.21 supports CancelToken rather than AbortSignal.
  const source = api.CancelToken.source();
  const cancel = () => source.cancel('远控页面请求已取消');
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  let response;
  try {
    response = await api.request({ ...config, cancelToken: source.token, managedSessionRead: true });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw requestError(error.response, error.response?.data?.message || '远控服务暂不可用', error.code || 'NETWORK');
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
  if (response.data?.code !== 2000) {
    throw requestError(response, response.data?.message || '远程会话暂不可用', 'INVALID_RESPONSE');
  }
  return response.data.data;
}
