export function frameRect(element, fullscreenElement) {
  const rect = element.getBoundingClientRect();
  const cinema = element.ownerDocument?.documentElement.classList.contains('remote-tile-cinema');
  if (!cinema && fullscreenElement !== element && !fullscreenElement?.contains(element))
    return rect;
  const width = element.videoWidth || element.width;
  const height = element.videoHeight || element.height;
  if (!width || !height) return rect;
  // object-fit: contain leaves black bars. Only the visible frame maps to the device.
  const scale = Math.min(rect.width / width, rect.height / height);
  return {
    left: rect.left + (rect.width - width * scale) / 2,
    top: rect.top + (rect.height - height * scale) / 2,
    width: width * scale,
    height: height * scale,
  };
}
export function withinFrame(event, rect) {
  return (
    event.clientX >= rect.left &&
    event.clientX <= rect.left + rect.width &&
    event.clientY >= rect.top &&
    event.clientY <= rect.top + rect.height
  );
}
