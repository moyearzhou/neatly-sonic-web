import { iosModifiers } from './IOSKeyboard.mjs';

// Acknowledgement-driven coalescing prevents slow XCTest pointer calls from
// replaying stale movement/scroll long after the user has stopped.
export function createIosMouse({ send, point, focus, enabled, contains = () => true, schedule = setTimeout, clear = clearTimeout }) {
  let down, timer, pending, flight = 0, wheel, clicks;
  const emit = value => {
    if (flight && ['hover', 'scroll'].includes(value.action)) {
      if (value.action === 'scroll') wheel = value;
      else pending = value;
      return;
    }
    const packet = { type: 'iosMouse', ...value };
    // XCTest wheel units were ~10 CSS pixels on the verified iPad. Keep
    // browser pixel deltas bounded instead of amplifying a small wheel step.
    if (value.action === 'scroll') { packet.deltaX /= 10; packet.deltaY /= 10; }
    if (send(packet) !== false) flight++;
  };
  const flush = () => {
    timer = undefined;
    if (wheel) { const value = wheel; wheel = undefined; emit(value); }
    else if (pending && !flight) { const value = pending; pending = undefined; emit(value); }
  };
  const flushClick = () => {
    if (!clicks) return;
    clear(clicks.timer);
    const value = clicks; clicks = undefined;
    emit({ action: 'click', x: value.x, y: value.y, modifiers: value.modifiers });
  };
  return {
    flushClick,
    lostCapture() { if (down) this.cancel(); },
    down(event) {
      if (!enabled() || !contains(event) || ![0, 2].includes(event.button)) return false;
      event.preventDefault();
      down = { ...point(event), button: event.button, time: Date.now(), modifiers: iosModifiers(event) };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      return true;
    },
    move(event) {
      // XCTest hover takes several seconds on real iPadOS. Click/scroll already
      // position the native pointer; do not let hover starve keyboard input.
    },
    up(event) {
      if (!enabled()) return false;
      if (!down) return true;
      const start = down; down = undefined;
      const end = point(event);
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      if (timer !== undefined) clear(timer);
      timer = pending = undefined;
      if (clicks && (start.button === 2 || Math.hypot(end.x - start.x, end.y - start.y) > 5)) {
        clear(clicks.timer); emit({ action: 'click', x: clicks.x, y: clicks.y, modifiers: clicks.modifiers || 0 }); clicks = undefined;
      }
      if (start.button === 2) emit({ action: 'rightClick', x: end.x, y: end.y, modifiers: start.modifiers });
      else if (Math.hypot(end.x - start.x, end.y - start.y) > 5) {
        emit({ action: 'drag', x: start.x, y: start.y, toX: end.x, toY: end.y, modifiers: start.modifiers });
      } else {
        // XCTest doubleClick creates a real double click; avoid sending two
        // independent click commands while the browser's second click arrives.
        if (clicks && Date.now() - clicks.time < 350 && Math.hypot(end.x - clicks.x, end.y - clicks.y) < 8) {
          clear(clicks.timer); clicks = undefined; emit({ action: 'doubleClick', x: end.x, y: end.y, modifiers: start.modifiers });
        } else {
          if (clicks) { clear(clicks.timer); emit({ action: 'click', x: clicks.x, y: clicks.y, modifiers: clicks.modifiers }); }
          clicks = { ...end, modifiers: start.modifiers, time: Date.now(), timer: schedule(() => {
            clicks = undefined; emit({ action: 'click', x: end.x, y: end.y, modifiers: start.modifiers });
          }, 250) };
        }
      }
      focus(); return true;
    },
    wheel(event) {
      if (!enabled() || !contains(event) || event.ctrlKey) return false; // browser pinch zoom stays local
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const pos = point(event);
      wheel = { action: 'scroll', x: pos.x, y: pos.y, modifiers: iosModifiers(event),
        deltaX: Math.max(-600, Math.min(600, (wheel?.deltaX || 0) + event.deltaX * scale)),
        deltaY: Math.max(-600, Math.min(600, (wheel?.deltaY || 0) + event.deltaY * scale)) };
      if (timer === undefined) timer = schedule(flush, 80);
      return true;
    },
    result() { flight = Math.max(0, flight - 1); if (!flight && (wheel || pending)) flush(); },
    reset() { this.cancel(); flight = 0; },
    cancel() {
      if (timer !== undefined) clear(timer);
      if (clicks) clear(clicks.timer);
      down = pending = wheel = clicks = timer = undefined;
    },
  };
}
