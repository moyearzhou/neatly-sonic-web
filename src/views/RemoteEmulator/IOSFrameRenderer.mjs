import { videoPacket } from './RemoteLatency.mjs';
// Bound decoding to one active image and one latest pending frame. Intermediate
// frames are expendable in a live view; decoding all of them adds visible lag.
export function createIosFrameRenderer(getCanvas, {
  presented = () => {},
  schedule = callback => requestAnimationFrame(callback),
  createImage = () => new Image(),
  urls = globalThis.URL,
} = {}) {
  let active = null;
  let pending = null;
  let closed = false, paintedFrame;

  const release = (frame) => {
    frame.image.onload = null;
    frame.image.onerror = null;
    urls.revokeObjectURL(frame.url);
  };

  const decode = (data) => {
    const packet = videoPacket(data);
    const image = createImage();
    const url = urls.createObjectURL(new Blob([packet.bytes], { type: 'image/jpeg' }));
    const frame = { image, url };
    active = frame;
    const finish = (loaded) => {
      if (closed || active !== frame) return;
      try {
        const canvas = getCanvas();
        if (loaded && canvas) {
          // Resizing clears the context and reallocates its backing store.
          if (canvas.width !== image.width) canvas.width = image.width;
          if (canvas.height !== image.height) canvas.height = image.height;
          canvas.getContext('2d').drawImage(image, 0, 0, image.width, image.height);
          paintedFrame = frame;
          schedule(() => { if (!closed && paintedFrame === frame) presented(packet.captureTime); });
        }
      } finally {
        release(frame);
        active = null;
        if (pending !== null) {
          const next = pending;
          pending = null;
          decode(next);
        }
      }
    };
    image.onload = () => finish(true);
    image.onerror = () => finish(false);
    image.src = url;
  };

  return {
    push(data) {
      if (closed) return;
      if (active) pending = data;
      else decode(data);
    },
    close() {
      closed = true;
      pending = null;
      if (active) {
        release(active);
        active.image.src = '';
        active = null;
      }
    },
  };
}
