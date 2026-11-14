import { VideoPresentation } from './VideoPresentation.mjs';
// The Android remote already uses JMuxer/MediaSource, which also works on LAN HTTP.
// Keep WebCodecs as the preferred path; this adapter never polls device screenshots.
export class HarmonyMse {
  constructor(video, canvas, Muxer, rendered, failed, presented = () => {}) {
    this.presentation = new VideoPresentation(presented);
    this.video = video;
    this.canvas = canvas;
    this.rendered = rendered;
    this.failed = failed;
    this.closed = false;
    this.waitingForKey = true;
    this.muxer = new Muxer({
      node: video,
      mode: 'video',
      flushingTime: 0,
      fps: 60,
      maxDelay: 150,
      clearBuffer: true,
      debug: false,
      onReady: () => video.play().catch(failed),
      onError: failed,
    });
    this.draw = (_, metadata) => {
      if (this.closed) return;
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        if (
          canvas.width !== video.videoWidth ||
          canvas.height !== video.videoHeight
        ) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
        }
        canvas.getContext('2d', { alpha: false }).drawImage(video, 0, 0);
        rendered(video.videoWidth, video.videoHeight);
        if (metadata) this.presentation.frame(metadata.mediaTime, performance.timeOrigin + metadata.expectedDisplayTime);
        // Recover live position after tab suspension instead of playing an old touch response.
        const ranges = video.buffered;
        if (ranges.length) {
          const end = ranges.end(ranges.length - 1);
          if (end - video.currentTime > 0.3)
            video.currentTime = Math.max(0, end - 0.05);
        }
      }
      if (video.requestVideoFrameCallback)
        this.frame = video.requestVideoFrameCallback(this.draw);
      else this.frame = requestAnimationFrame(this.draw);
    };
    this.draw();
  }
  push(bytes, metadata) {
    if (this.closed) return;
    const starts = [];
    for (let i = 0; i + 3 < bytes.length; i++) {
      if (bytes[i] || bytes[i + 1]) continue;
      const prefix =
        bytes[i + 2] === 1
          ? 3
          : bytes[i + 2] === 0 && bytes[i + 3] === 1
          ? 4
          : 0;
      if (prefix) {
        starts.push({ start: i, body: i + prefix });
        i += prefix - 1;
      }
    }
    let hasPicture = false;
    for (let i = 0; i < starts.length; i++) {
      const unit = starts[i],
        type = bytes[unit.body] & 31;
      if (type === 7 || type === 8)
        this[type === 7 ? 'sps' : 'pps'] = bytes.slice(
          unit.start,
          starts[i + 1]?.start ?? bytes.length
        );
      if (type === 1 || type === 5) hasPicture = true;
    }
    let signature;
    for (let i = 0; i + 4 < bytes.length; i++) {
      if (bytes[i] || bytes[i + 1]) continue;
      const prefix =
        bytes[i + 2] === 1
          ? 3
          : bytes[i + 2] === 0 && bytes[i + 3] === 1
          ? 4
          : 0;
      if (!prefix || (bytes[i + prefix] & 31) !== 7) continue;
      let end = i + prefix + 1;
      while (
        end + 3 < bytes.length &&
        !(
          bytes[end] === 0 &&
          bytes[end + 1] === 0 &&
          (bytes[end + 2] === 1 ||
            (bytes[end + 2] === 0 && bytes[end + 3] === 1))
        )
      )
        end++;
      signature = Array.from(bytes.subarray(i + prefix, end)).join(',');
      break;
    }
    // Quality/rotation changes SPS. Recreate MSE before feeding the new dimensions.
    if (signature && this.signature && signature !== this.signature) {
      this.muxer.reset();
      this.presentation.reset();
      this.waitingForKey = true;
      this.previousTimestamp = undefined;
    }
    if (signature) this.signature = signature;
    // Some firmware sends SPS/PPS in an unflagged, picture-free packet. Preserve both.
    if (!hasPicture || metadata.config) return;
    // Bound queued media independently of WebSocket input. Restart at an IDR after congestion.
    const buffers = Object.values(this.muxer.bufferControllers || {});
    if (buffers.some((buffer) => buffer.queue?.length > 2 * 1024 * 1024)) {
      this.muxer.reset();
      this.presentation.reset();
      this.waitingForKey = true;
      this.previousTimestamp = undefined;
    }
    if (this.waitingForKey && !metadata.keyFrame) return;
    if (metadata.keyFrame && this.sps && this.pps) {
      const joined = new Uint8Array(
        this.sps.length + this.pps.length + bytes.length
      );
      joined.set(this.sps);
      joined.set(this.pps, this.sps.length);
      joined.set(bytes, this.sps.length + this.pps.length);
      bytes = joined;
    }
    this.waitingForKey = false;
    // SDK timestamps are milliseconds. Idle gaps must not become seconds of
    // queued media, and a complete picture must not wait for the next update.
    const delta = metadata.timestamp - this.previousTimestamp;
    const duration = delta > 0 && delta <= 34 ? Math.max(1, Math.round(delta)) : 17;
    // Terminate JMuxer's last NAL so even a lone picture is emitted immediately.
    const unit = new Uint8Array(bytes.length + 6);
    unit.set(bytes);
    unit.set([0, 0, 0, 1, 9, 240], bytes.length);
    this.presentation.add(metadata.timestamp, duration);
    this.muxer.feed({ video: unit, duration });
    this.previousTimestamp = metadata.timestamp;
  }
  destroy() {
    this.closed = true;
    if (this.video.cancelVideoFrameCallback)
      this.video.cancelVideoFrameCallback(this.frame);
    else cancelAnimationFrame(this.frame);
    this.previousTimestamp = undefined;
    this.muxer.destroy();
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }
}
