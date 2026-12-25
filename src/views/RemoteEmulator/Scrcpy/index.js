/*
 *   sonic-client-web  Front end of Sonic cloud real machine platform.
 *   Copyright (C) 2022 SonicCloudOrg
 *
 *   This program is free software: you can redistribute it and/or modify
 *   it under the terms of the GNU Affero General Public License as published
 *   by the Free Software Foundation, either version 3 of the License, or
 *   (at your option) any later version.
 *
 *   This program is distributed in the hope that it will be useful,
 *   but WITHOUT ANY WARRANTY; without even the implied warranty of
 *   MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *   GNU Affero General Public License for more details.
 *
 *   You should have received a copy of the GNU Affero General Public License
 *   along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */
import JMuxer from 'jmuxer';
import { videoPacket } from '../RemoteLatency.mjs';
import { LiveVideo, catchUpLiveVideo } from './LiveVideo.mjs';
import H264Decoder from '../H264Decoder';
import { VideoStats } from './VideoStats.mjs';
import { CanvasVideo } from './CanvasVideo.mjs';
import { sendIfOpen } from '../AgentEndpoint.mjs';

class Scrcpy {
  // 构造
  constructor(props) {
    const {
      excuteMode, // 运行模式
    } = props;
    this.props = props;
    this.excuteMode = excuteMode;
    // JMuxer初始化
    this.initial(props);
    // websocket初始化
    this.websocketInit(props);
    // 监听页面激活状态
    this.onPageFocus();
  }

  cmdFN(cmd) {
    if (cmd.msg == 'size') {
      console.log(`init size: ${cmd.width},${cmd.height}`);
      this.isInit = true;
      this.stats?.destroy();
      this.stats = cmd.videoStats === 1 && this.excuteMode === 'Scrcpy'
        ? new VideoStats(this.websocket, !!(this.canvasVideo || this.video?.requestVideoFrameCallback)) : null;
    }
  }

  initial(props) {
    // 初始化播放器
    if (!this.jmuxer && !this.canvasVideo && this.excuteMode == 'Scrcpy') {
      const {
        node, // video dom节点
      } = props;
      const onPresented = (capture, at) => {
        const latency = props.onpresented?.(capture, at);
        this.stats?.presented(latency);
      };
      this.video = document.getElementById(node || 'player');
      const canvas = props.canvasNode && document.getElementById(props.canvasNode);
      if (canvas && typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function') {
        this.canvasVideo = new CanvasVideo({ canvas, Decoder: H264Decoder,
          presented: onPresented, error: e => props.onclose?.(e) });
        props.onCanvas?.(true);
        return;
      }
      props.onCanvas?.(false);
      const presented = (now, metadata) => {
        if (!this.jmuxer) return;
        this.liveVideo.frame(metadata.mediaTime, performance.timeOrigin + metadata.expectedDisplayTime);
        this.frameCallback = this.video.requestVideoFrameCallback(presented);
      };
      if (this.video?.requestVideoFrameCallback) this.frameCallback = this.video.requestVideoFrameCallback(presented);
      this.jmuxer = new JMuxer({
        node: node || 'player',
        mode: 'video',
        flushingTime: 0,
        fps: 60,
        maxDelay: 150,
        // readFpsFromTrack: true,
        debug: false,
      });
      this.liveVideo = new LiveVideo(this.jmuxer, onPresented);
      this.waiting = false;
      this.onWaiting = () => { if (!this.video.seeking) this.waiting = true; };
      this.onPlaying = () => { this.waiting = false; };
      this.video?.addEventListener('waiting', this.onWaiting);
      this.video?.addEventListener('playing', this.onPlaying);
      this.lastSeek = 0;
      this.playbackTimer = setInterval(() => {
        const now = performance.now();
        if (now - this.lastSeek < 250) return;
        if (catchUpLiveVideo(this.video, this.waiting, this.stats)) {
          this.lastSeek = now;
          this.waiting = false;
        }
      }, 50);
    }
  }

  websocketInit(props) {
    if (!this.websocket) {
      const { socketURL, onmessage } = props;
      this.websocket = new WebSocket(socketURL);
      this.websocket.binaryType = 'arraybuffer';
      this.websocket.addEventListener('message', (event) => {
        if (!this.websocket) return;
        if (typeof event.data === 'object') props.onframe?.();
        if (typeof event.data === 'string') {
          this.cmdFN(JSON.parse(event.data));
          onmessage && onmessage(event);
        } else if (
          typeof event.data === 'object' &&
          this.excuteMode == 'Scrcpy'
        ) {
          // console.log('feed!', this.excuteMode);
          const packet = videoPacket(event.data);
          this.stats?.receive(event.data.byteLength, packet.captureTime, this.canvasVideo?.decoder.queueSize);
          (this.canvasVideo || this.liveVideo)?.feed(packet);
        } else {
          onmessage && onmessage(event);
        }
      });
      this.websocket.addEventListener('error', (e) => props.onclose?.(e));
      this.websocket.addEventListener('close', (e) => props.onclose?.(e));
      this.websocket.addEventListener('open', (e) => {
        // console.log('open!!', e);
        sendIfOpen(this.websocket,
          JSON.stringify({
            type: 'switch',
            detail: this.excuteMode.toLowerCase(),
          })
        );
      });
    }
  }

  switchMode = (mode) => {
    if (this.excuteMode === mode) return;
    this.excuteMode = mode;
    this.destroyPlayer();
    this.initial(this.props);
    sendIfOpen(this.websocket,
      JSON.stringify({
        type: 'switch',
        detail: this.excuteMode.toLowerCase(),
      })
    );
    if (mode !== 'Scrcpy') {
      // 重置播放器
      this.jmuxer && this.jmuxer.reset();
    }
  };

  resetPlayer() {
    this.destroyPlayer();
    this.initial(this.props);
  }

  destroyPlayer() {
    this.stats?.destroy();
    this.stats = null;
    this.canvasVideo?.destroy();
    this.canvasVideo = null;
    clearInterval(this.playbackTimer);
    this.video?.removeEventListener('waiting', this.onWaiting);
    this.video?.removeEventListener('playing', this.onPlaying);
    if (this.frameCallback !== undefined) this.video?.cancelVideoFrameCallback?.(this.frameCallback);
    this.frameCallback = undefined;
    this.liveVideo = null;
    this.jmuxer && this.jmuxer.destroy();
    this.jmuxer = null;
  }

  destroy() {
    this.destroyPlayer();
    if (this.websocket) {
      // Explicit teardown must not trigger a stale session's failure callback.
      this.props.onclose = null;
      this.websocket.close();
      this.websocket = null;
    }
    window.removeEventListener('focus', this.focusHandler);
  }

  onPageFocus() {
    this.focusHandler = () => catchUpLiveVideo(this.video, true);
    window.addEventListener('focus', this.focusHandler);
  }
}

export default Scrcpy;
