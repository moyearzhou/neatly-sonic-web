export function screenPreview(device, dimensions) {
  const reported = String(device.size || '').split('x').map(Number);
  const [width, height] = dimensions || reported;
  const ratio = width > 0 && height > 0 ? width / height : device.deviceType === 'TABLET' ? 0.75 : 0.5;
  // Fit the full screenshot inside the frame, including landscape devices, without stretching/cropping.
  const frameHeight = Math.min(160, 120 / ratio);
  return { width: frameHeight * ratio, height: frameHeight,
    offline: !['ONLINE', 'DEBUGGING', 'TESTING'].includes(device.status) };
}
