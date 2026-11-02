// Fetch through the browser's normal origin/CORS rules; never turn Agent into an arbitrary host URL proxy.
export async function fetchHap(value, signal) {
  const url = new URL(value, location.href);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error('HTTP(S) package URL required');
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
    credentials: 'omit',
  });
  if (!response.ok)
    throw new Error(`Package download failed (${response.status})`);
  const maximum = 128 * 1024 * 1024;
  if (Number(response.headers.get('content-length')) > maximum) {
    await response.body?.cancel();
    throw new Error('Package exceeds 128 MiB');
  }
  const reader = response.body.getReader(),
    chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maximum) throw new Error('Package exceeds 128 MiB');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!size) throw new Error('Empty package');
  return new File(chunks, 'package.hap', { type: 'application/octet-stream' });
}
