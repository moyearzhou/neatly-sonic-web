export const platforms = {
  Android: { type: 1, accept: '.apk' },
  iOS: { type: 2, accept: '.ipa' },
  Harmony: { type: 6, accept: '.hap' },
};
export function fileSize(bytes) {
  if (!Number.isFinite(Number(bytes)) || bytes == null) return '未知';
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.ceil(bytes / 1024)} KB`;
}
export function packageEndpoint(id) {
  return `/server/api/controller/packageLibrary/download?id=${id}`;
}
export async function packageFile(row, signal) {
  const response = await fetch(packageEndpoint(row.id), {
    signal,
    headers: { SonicToken: localStorage.getItem('SonicToken') || '' },
    credentials: 'same-origin',
  });
  if (
    !response.ok ||
    /json|text\/plain/.test(response.headers.get('content-type') || '')
  )
    throw new Error('安装包下载失败，请重新登录或检查包是否已删除');
  const blob = await response.blob();
  if (!blob.size || blob.size > 512 * 1024 * 1024)
    throw new Error('安装包为空或超过512MiB');
  return new File([blob], row.filename, { type: 'application/octet-stream' });
}
export const jobLabels = {
  QUEUED: '等待 Agent',
  DOWNLOADING: '传输中',
  INSTALLING: '安装中',
  SUCCESS: '安装成功',
  FAILED: '安装失败',
};

export function downloadProgressText(progress) {
  if (progress.stage === 'QUEUED') return '等待下载…';
  if (progress.stage === 'PARSING') return '文件下载完成，正在解析并保存…';
  const bytes = fileSize(progress.downloadedBytes);
  const total =
    progress.totalBytes > 0 ? fileSize(progress.totalBytes) : '总大小未知';
  return `${bytes} / ${total} · ${fileSize(progress.bytesPerSecond || 0)}/s`;
}
