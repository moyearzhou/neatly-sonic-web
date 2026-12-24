export function hasPicture(bytes) {
  return bytes.some((byte, i, data) => {
    if (byte !== 1 || i < 2 || data[i - 1] || data[i - 2]) return false;
    const type = data[i + 1] & 31;
    return type === 1 || type === 5;
  });
}

// Render decoded pictures directly: MSE playback buffers and seeks are unsuitable
// for sparse interactive frames, especially at tablet resolution.
export class CanvasVideo {
  constructor({ canvas, Decoder, presented, error, schedule = requestAnimationFrame, cancel = cancelAnimationFrame,
    now = () => performance.timeOrigin + performance.now() }) {
    this.canvas = canvas;
    this.schedule = schedule;
    this.cancel = cancel;
    this.now = now;
    this.presented = presented;
    this.decoder = new Decoder(frame => {
      this.pending?.close();
      this.pending = frame;
      if (this.callback === undefined) this.callback = schedule(() => this.draw());
    }, error);
  }
  feed(packet) {
    this.decoder.push(packet.bytes, { timestamp: Number.isFinite(packet.captureTime) ? Math.round(packet.captureTime * 1000) : 0,
      config: !hasPicture(packet.bytes) });
  }
  draw() {
    this.callback = undefined;
    const frame = this.pending;
    this.pending = undefined;
    if (!frame) return;
    try {
      if (this.canvas.width !== frame.displayWidth) this.canvas.width = frame.displayWidth;
      if (this.canvas.height !== frame.displayHeight) this.canvas.height = frame.displayHeight;
      this.canvas.getContext('2d').drawImage(frame, 0, 0);
      if (frame.timestamp > 0) this.presented(frame.timestamp / 1000, this.now());
    } finally { frame.close(); }
  }
  destroy() {
    if (this.callback !== undefined) this.cancel(this.callback);
    this.pending?.close();
    this.pending = undefined;
    this.decoder.destroy();
  }
}
