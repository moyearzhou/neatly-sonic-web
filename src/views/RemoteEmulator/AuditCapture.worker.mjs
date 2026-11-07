// Only a sampled bitmap crosses the thread boundary; the live canvas stays with its renderer.
let canvas;
export async function encodeBitmap(bitmap, policy) {
  try {
    const scale = Math.min(1, policy.maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    canvas ||= new OffscreenCanvas(width, height);
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: policy.jpegQuality / 100 });
    if (blob.size > 1048576) throw new Error('截图过大');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let at = 0; at < bytes.length; at += 32768) binary += String.fromCharCode(...bytes.subarray(at, at + 32768));
    return btoa(binary);
  } finally { bitmap.close(); }
}
if (typeof self !== 'undefined') self.onmessage = async ({ data: { id, bitmap, policy } }) => {
  try { self.postMessage({ id, jpeg: await encodeBitmap(bitmap, policy) }); }
  catch { self.postMessage({ id, error: '截图编码失败' }); }
};
