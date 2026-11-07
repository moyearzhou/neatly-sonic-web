// Keeps only the newest pointer position; down/up never wait for a move frame.
export function createIosLiveTouch({ send, schedule = requestAnimationFrame, cancel = cancelAnimationFrame,
  interval = setInterval, clear = clearInterval }) {
  let held = false; let pending; let frame; let heartbeat;
  const packet = (type, point) => send({ type, ...point });
  const flush = () => {
    frame = undefined;
    if (pending && held) { packet('touchMove', pending); pending = undefined; }
  };
  const stop = () => {
    if (frame !== undefined) cancel(frame);
    clear(heartbeat); frame = heartbeat = undefined; pending = undefined;
  };
  return {
    get held() { return held; },
    down(point) {
      if (held) return;
      held = true; packet('touchDown', point);
      heartbeat = interval(() => packet('touchPing'), 500);
    },
    move(point) {
      if (!held) return;
      pending = point;
      if (frame === undefined) frame = schedule(flush);
    },
    up(point) {
      if (!held) return;
      if (frame !== undefined) cancel(frame);
      if (pending) flush();
      packet('touchUp', point);
      held = false; stop();
    },
    cancel() {
      if (held) packet('touchCancel');
      held = false; stop();
    },
  };
}
