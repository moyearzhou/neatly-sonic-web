// Paired source timestamp -> local presentation. Harmony opts into an
// encoder-output upper bound; other sources retain capture-age semantics.
export function createRemoteLatency({ send, changed, now = () => performance.timeOrigin + performance.now(), maxClockWidth = 40, upperBound = false }) {
  let pending, sequence = 0, sentAt = 0, presentedAt = 0, lastCapture = 0;
  let samples = [], offset;
  const clear = () => changed(null);
  const calibrate = time => {
    samples = samples.filter(sample => time - sample.at <= 15000);
    if (samples.length < 3) { offset = undefined; return; }
    // A source sample happened between send and receive. Intersect these causal
    // bounds; never assume symmetric transport or publish probe RTT as video age.
    // Allow 1ms/second clock drift plus timestamp quantization on each bound.
    const low = Math.max(...samples.map(s => s.low - 1 - (time - s.at) / 1000));
    const high = Math.min(...samples.map(s => s.high + 1 + (time - s.at) / 1000));
    offset = high >= low && high - low <= maxClockWidth ? { low, high } : undefined;
  };
  return {
    tick() {
      const time = now();
      calibrate(time);
      if (!offset || presentedAt && time - presentedAt > 1500) clear();
      if (pending && time - sentAt < 3000) return;
      if (sequence && time - sentAt < (offset && offset.high - offset.low <= maxClockWidth - 10 ? 3000 : 250)) return;
      pending = `video-clock-${++sequence}`; sentAt = time;
      if (!send({ type: 'videoClock', id: pending })) pending = undefined;
    },
    receive(value) {
      if (value.type === 'latencyPong') return true;
      if (value.type !== 'videoClock') return false;
      if (!pending || value.id !== pending) return true;
      const time = now(), rtt = time - sentAt; pending = undefined;
      if (!Number.isFinite(value.sourceTime) || value.sourceTime <= 0 || rtt < 0 || rtt > 200) return true;
      const sample = { low: value.sourceTime - time, high: value.sourceTime - sentAt, at: time };
      // Contradicting fresh intervals indicate a clock step, not negative latency.
      if (offset && (sample.high < offset.low - 2 || sample.low > offset.high + 2)) { samples = []; clear(); }
      samples.push(sample); samples = samples.slice(-12); calibrate(time);
      return true;
    },
    presented(captureTime, at = now()) {
      const time = now(); calibrate(time);
      if (!offset || !Number.isFinite(at) || at > time + 5 || time - at > 1500 ||
          !Number.isFinite(captureTime) || captureTime <= lastCapture || captureTime <= 0) return;
      const low = at + offset.low - captureTime, high = at + offset.high - captureTime;
      if ((!upperBound && low < 0) || high < 0 || high > 60000) { clear(); return; }
      // Shell clock probes are broader than native probes. Publish their causal
      // upper bound explicitly instead of pretending the midpoint is precise.
      lastCapture = captureTime; presentedAt = at;
      const latency = upperBound ? Math.ceil(high) : Math.round((low + high) / 2);
      changed(latency);
      return latency;
    },
    reset() { pending = undefined; samples = []; offset = undefined; lastCapture = presentedAt = 0; clear(); },
  };
}
export const latencyTone = ms => ms <= 80 ? 'good' : ms <= 150 ? 'fair' : 'poor';
// Versioned metadata is opt-in; legacy streams still decode without a numeric age.
export function videoPacket(input) {
  const bytes = input instanceof Uint8Array ? input : typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  if (bytes.length >= 12 && bytes[0] === 78 && bytes[1] === 86 && bytes[2] === 84 && bytes[3] === 49) {
    return { bytes: bytes.subarray(12), captureTime: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat64(4) };
  }
  return { bytes, captureTime: undefined };
}
