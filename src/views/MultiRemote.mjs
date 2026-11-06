export function parseDeviceIds(value) {
  return [...new Set(String(value || '').split(',').filter((id) => /^[1-9]\d{0,9}$/.test(id)).map(Number))];
}
export function remoteTileUrl(device) {
  const platform = { 1: 'Android', 2: 'IOS', 6: 'Harmony' }[device.platform];
  return platform ? `/${platform}Remote/${device.id}?embedded=1` : null;
}

// Fit the actual pixel surface, reserving separate space for controls instead of
// stretching a canvas across an equal-width column and putting black bars inside it.
export function fitTileScreen(viewWidth, viewHeight, pixelWidth, pixelHeight, options = {}) {
  const side = options.controls === false ? 0 : 44;
  const bottom = options.navigation === false ? 0 : 44;
  const shell = options.shell === false ? 0 : 8;
  const width = Math.max(1, viewWidth - side - shell - 8);
  const height = Math.max(1, viewHeight - bottom - shell - 8);
  const ratio = pixelWidth > 0 && pixelHeight > 0 ? pixelWidth / pixelHeight : 0.5;
  const scale = Math.min(width / ratio, height);
  return { width: Math.max(1, Math.floor(scale * ratio)), height: Math.max(1, Math.floor(scale)) };
}
