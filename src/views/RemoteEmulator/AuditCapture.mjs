export function createAuditEncoder({
  supported = () => typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function',
  workerFactory = async () => {
    const { default: AuditWorker } = await import('./AuditCapture.worker.mjs?worker');
    return new AuditWorker();
  },
  snapshot = element => createImageBitmap(element), fallback = encodeJpeg, timeoutMs = 5000,
} = {}) {
  let worker, pending, sequence = 0, closed = false, fallbackOnly = false;
  function stopWorker() { worker?.terminate(); worker = undefined; }
  function finish(error, jpeg) {
    if (!pending) return;
    const task = pending; pending = undefined; clearTimeout(task.timer);
    if (error) task.reject(error); else task.resolve(jpeg);
  }
  return {
    encode(element, policy) {
      if (closed || pending) return Promise.reject(new Error('采集不可用'));
      return new Promise((resolve, reject) => {
        const task = { id: ++sequence, resolve, reject };
        pending = task;
        task.timer = setTimeout(() => {
          stopWorker(); finish(new Error('截图编码超时'));
        }, timeoutMs);
        (async () => {
          let bitmap;
          try {
            if (!fallbackOnly && supported()) {
              try {
                if (!worker) {
                  const created = await workerFactory();
                  if (pending !== task) { created.terminate(); return; }
                  worker = created;
                  const instance = worker;
                  worker.onmessage = ({ data }) => {
                    if (worker !== instance) return;
                    if (pending?.id !== data.id) return;
                    if (data.error) { stopWorker(); fallbackOnly = true; finish(new Error(data.error)); }
                    else finish(null, data.jpeg);
                  };
                  worker.onerror = () => { if (worker !== instance) return; stopWorker(); fallbackOnly = true; finish(new Error('截图编码失败')); };
                }
              } catch { fallbackOnly = true; stopWorker(); }
              if (!fallbackOnly) {
                bitmap = await snapshot(element);
                if (pending !== task) return;
                worker.postMessage({ id: task.id, bitmap, policy: { maxDimension: policy.maxDimension, jpegQuality: policy.jpegQuality } }, [bitmap]);
                bitmap = undefined; // Worker owns and closes the transferred bitmap.
                return;
              }
            }
            const jpeg = await fallback(element, policy);
            if (pending === task) finish(null, jpeg);
          } catch (error) {
            if (pending === task) { stopWorker(); fallbackOnly = true; finish(error); }
          }
          finally { bitmap?.close(); }
        })();
      });
    },
    close() { closed = true; stopWorker(); finish(new Error('采集已关闭')); },
  };
}

// Compatibility path for browsers without Worker/OffscreenCanvas support.
export async function encodeJpeg(element, policy) {
  if (!element) throw new Error('没有可用画面');
  const w = element.videoWidth || element.width, h = element.videoHeight || element.height;
  if (!w || !h) throw new Error('画面尚未就绪');
  const scale = Math.min(1, policy.maxDimension / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', policy.jpegQuality / 100));
  if (!blob || blob.size > 1048576) throw new Error('截图过大或编码失败');
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob);
  });
}
