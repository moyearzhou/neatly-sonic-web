// Map the MSE sample timeline to the capture time of that exact access unit.
// Never pair the newest received timestamp with an older displayed frame.
export class VideoPresentation {
  constructor(presented) { this.presented = presented; this.reset(); }
  reset() { this.samples = []; this.timeline = 0; }
  add(captureTime, duration) {
    this.samples.push({ start: this.timeline / 1000, captureTime });
    this.timeline += duration;
    if (this.samples.length > 1800) this.samples.shift();
  }
  frame(mediaTime, at) {
    if (!Number.isFinite(mediaTime)) return;
    let index = -1;
    for (let i = 0; i < this.samples.length && this.samples[i].start <= mediaTime + 0.0005; i++) index = i;
    if (index < 0) return;
    const sample = this.samples[index];
    if (index) this.samples.splice(0, index);
    if (Number.isFinite(sample.captureTime)) this.presented(sample.captureTime, at);
  }
}
