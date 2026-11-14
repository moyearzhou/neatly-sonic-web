import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveVideo, catchUpLiveVideo } from '../src/views/RemoteEmulator/Scrcpy/LiveVideo.mjs';

test('one complete picture is fed immediately, including the first picture after idle', () => {
  const feeds = [], presented = [];
  const live = new LiveVideo({ feed: v => feeds.push(v) }, (capture, at) => presented.push([capture, at]));
  const bytes = new Uint8Array([0, 0, 0, 1, 101, 128]);
  live.feed({ bytes }); // SPS/PPS carry no capture timestamp.
  assert.equal(live.presentation.samples.length, 0);
  live.feed({ bytes, captureTime: 10000 });
  assert.equal(feeds.length, 2);
  assert.equal(feeds[1].duration, 17);
  assert.deepEqual([...feeds[1].video.slice(-6)], [0, 0, 0, 1, 9, 240]);
  live.feed({ bytes, captureTime: 10016 });
  live.feed({ bytes, captureTime: 30000 });
  assert.equal(feeds.length, 4); // No following picture is needed to flush.
  assert.equal(feeds[3].duration, 17); // Idle is not replayed as 20s of media.
  live.frame(0.033, 30100);
  assert.deepEqual(presented, [[30000, 30100]]);
});

test('catch-up bounds backlog, recovers a single fresh frame and respects an active seek', () => {
  const video = { buffered: { length: 1, start: () => 0, end: () => 1 }, currentTime: 0.5, seeking: false };
  catchUpLiveVideo(video);
  assert.equal(video.currentTime, 0.95);
  video.currentTime = 0.97;
  catchUpLiveVideo(video);
  assert.equal(video.currentTime, 0.97);
  catchUpLiveVideo(video, true);
  assert.equal(video.currentTime, 0.999);
  video.currentTime = 0.5; video.seeking = true;
  catchUpLiveVideo(video, true);
  assert.equal(video.currentTime, 0.5);
});
