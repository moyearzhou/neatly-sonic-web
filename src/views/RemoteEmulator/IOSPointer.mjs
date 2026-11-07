export function isIosTap(start, end) {
  // Use CSS pixels so a small mouse wobble does not become a slow WDA swipe
  // when the device image is scaled down.
  return Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) <= 4;
}

export function mapIosPointer(event, rect, canvas, driverWidth, driverHeight, calibrate = false) {
  // WDA's initial window size already follows its orientation; use the current
  // image to choose axes, including after a rotation or an MJPEG downscale.
  const landscape = canvas.width > canvas.height;
  const shortSide = Math.min(driverWidth, driverHeight);
  const longSide = Math.max(driverWidth, driverHeight);
  let width = landscape ? longSide : shortSide;
  let height = landscape ? shortSide : longSide;
  if (calibrate) [width, height] = [height, width];
  return {
    x: Math.max(0, Math.min(width - 1, Math.floor((event.clientX - rect.left) * width / rect.width))),
    y: Math.max(0, Math.min(height - 1, Math.floor((event.clientY - rect.top) * height / rect.height))),
  };
}

export function iosContentRect(canvas, rect) {
  // getBoundingClientRect includes the decorative bezel; input maps to pixels
  // inside the canvas, including when the entire remote panel is scaled.
  const scaleX = canvas.offsetWidth ? rect.width / canvas.offsetWidth : 1;
  const scaleY = canvas.offsetHeight ? rect.height / canvas.offsetHeight : 1;
  const left = (canvas.clientLeft || 0) * scaleX;
  const top = (canvas.clientTop || 0) * scaleY;
  return { left: rect.left + left, top: rect.top + top,
    width: rect.width - 2 * left, height: rect.height - 2 * top };
}
