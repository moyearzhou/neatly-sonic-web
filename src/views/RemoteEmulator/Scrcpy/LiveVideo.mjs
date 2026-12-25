import { VideoPresentation } from '../VideoPresentation.mjs';

// scrcpy packets are complete access units. Never wait for the following picture:
// a static screen may not produce one for several seconds.
export class LiveVideo {
  constructor(muxer, presented) {
    this.muxer = muxer;
    this.presentation = new VideoPresentation(presented);
  }
  feed(packet) {
    if (!Number.isFinite(packet.captureTime)) {
      // SPS/PPS (and legacy untimed packets) are retained by JMuxer's parser;
      // parameter sets must not advance the presentation timeline.
      this.muxer.feed({ video: packet.bytes });
      return;
    }
    const delta = packet.captureTime - this.previousCapture;
    const duration = delta > 0 && delta <= 34 ? Math.max(1, Math.round(delta)) : 17;
    const unit = new Uint8Array(packet.bytes.length + 6);
    unit.set(packet.bytes);
    unit.set([0, 0, 0, 1, 9, 240], packet.bytes.length);
    // Bound media duration after idle without changing the device capture time.
    this.presentation.add(packet.captureTime, duration);
    this.muxer.feed({ video: unit, duration });
    this.previousCapture = packet.captureTime;
  }
  frame(mediaTime, at) { this.presentation.frame(mediaTime, at); }
}

export function catchUpLiveVideo(video, waiting = false, stats) {
  if (!video?.buffered?.length || video.seeking) return;
  const end = video.buffered.end(video.buffered.length - 1);
  const start = video.buffered.start(video.buffered.length - 1);
  const ahead = end - video.currentTime;
  stats?.buffered(ahead);
  // Check frequently: JMuxer's one-second correction allows visible buildup.
  // When playback underruns, seek inside the newly appended range so that even
  // a single fresh frame can be displayed without browser rebuffer hysteresis.
  if (ahead > 0.18 || video.currentTime < start || waiting && ahead > 0.005) {
    video.currentTime = Math.max(start, end - (waiting ? 0.001 : 0.05));
    return true;
  }
  return false;
}
