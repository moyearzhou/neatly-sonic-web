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
