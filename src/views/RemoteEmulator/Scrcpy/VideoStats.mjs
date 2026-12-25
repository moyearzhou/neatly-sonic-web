// One small upstream report per second, only after the screen socket advertises support.
// The Agent owns the ten-second history and decides when to log it.
export class VideoStats {
  constructor(socket, canMeasureRender, now = () => performance.now()) {
    this.socket = socket;
    this.canMeasureRender = canMeasureRender;
    this.now = now;
    this.seq = 0;
    this.reset(now());
    this.timer = setInterval(() => this.report(), 1000);
  }

  reset(now) {
    this.start = now;
    this.received = this.bytes = 0;
    this.rendered = this.canMeasureRender ? 0 : -1;
    // Unavailable measurements are distinct from a measured zero.
    this.bufferedMs = this.presentationLatencyMs = this.decodeQueue = -1;
    this.hidden = document.hidden;
  }

  receive(bytes, captureTime, queued) {
    this.bytes += bytes;
    if (Number.isFinite(captureTime)) this.received++; // exclude untimed SPS/PPS
    if (Number.isFinite(queued)) this.decodeQueue = Math.max(this.decodeQueue, queued);
  }

  presented(latency) {
    this.rendered++;
    if (Number.isFinite(latency)) this.presentationLatencyMs = Math.max(this.presentationLatencyMs, latency);
  }

  // Sample ahead of the player's catch-up seek, not after it has erased the backlog.
  buffered(seconds) {
    if (Number.isFinite(seconds)) this.bufferedMs = Math.max(this.bufferedMs, 0, Math.round(seconds * 1000));
  }

  report() {
    const now = this.now();
    const sampleMs = Math.round(now - this.start);
    const { socket, received, bytes, rendered, bufferedMs, presentationLatencyMs, decodeQueue } = this;
    const hidden = this.hidden || document.hidden ? 1 : 0;
    this.reset(now);
    const seq = ++this.seq;
    if (sampleMs < 250 || sampleMs > 60000 || socket.readyState !== 1 || socket.bufferedAmount > 65536) return;
    try {
      socket.send(JSON.stringify({ type: 'videoStats', seq, sampleMs, received, bytes, rendered,
        bufferedMs, presentationLatencyMs, decodeQueue, hidden }));
    } catch { /* Never retry, buffer, or fail a session for diagnostics. */ }
  }

  destroy() { clearInterval(this.timer); }
}
