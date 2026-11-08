// Only the focused screen's hidden textarea captures typing, never the page's tools.
export function createHarmonyInput({ input, send, error, schedule = setTimeout, clear = clearTimeout }) {
  let composing = false, timer, wheel, flight = false, revision = 0;
  const packet = value => {
    try { return Promise.resolve(send(value)).catch(e => error(e.message)); }
    catch (e) { error(e.message); return Promise.resolve(); }
  };
  const text = value => {
    if (!value) return;
    if (value.length > 10000) { error('单次输入最多支持 10000 个字符，请分段粘贴'); return; }
    return packet({ type: 'text', text: value });
  };
  const commit = event => {
    if (composing || event.isComposing) return;
    const value = event.target.value; event.target.value = ''; text(value);
  };
  const flush = () => {
    timer = undefined;
    if (flight || !wheel) return;
    const value = wheel; wheel = undefined;
    if (!value.delta) return;
    flight = true;
    const owner = revision;
    packet({ type: 'mouse', action: 'scroll', x: value.x, y: value.y,
      ticks: Math.sign(value.delta) * Math.max(1, Math.min(5, Math.round(Math.abs(value.delta) / 120))) })
      .finally(() => { if (owner === revision) { flight = false; if (wheel) flush(); } });
  };
  return {
    focus() { input()?.focus({ preventScroll: true }); },
    input: commit,
    compositionStart() { composing = true; },
    compositionEnd(event) { composing = false; commit(event); },
    blur() { composing = false; },
    paste(event) {
      if (composing || !event.clipboardData) return;
      event.preventDefault(); event.target.value = '';
      text(event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'));
    },
    copy(event) { event.preventDefault(); },
    cut(event) { event.preventDefault(); },
    keydown(event) {
      if (composing || event.isComposing || event.keyCode === 229) return;
      const key = event.key, lower = key.toLowerCase();
      if (['Control', 'Shift', 'Alt', 'Meta', 'CapsLock'].includes(key)) return;
      const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey;
      if (shortcut && lower === 'v' && !event.shiftKey) return; // local browser paste
      const special = ['Enter', 'Backspace', 'Delete', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft',
        'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(key);
      if (!special && !event.ctrlKey && !event.metaKey && !event.altKey) return;
      event.preventDefault();
      let modifiers = (event.ctrlKey ? 1 : 0) | (event.shiftKey ? 2 : 0) | (event.altKey ? 4 : 0);
      if (event.metaKey) {
        if (!['a', 'c', 'x', 'z', 'y', 'v'].includes(lower)) { error('此组合键未映射到鸿蒙，请使用 Ctrl 组合键'); return; }
        modifiers |= 1;
      }
      if (shortcut && lower === 'v') modifiers &= ~2; // explicit device clipboard
      if (!special && !/^[a-z0-9 ,.`=\[\]\\;'\/-]$/i.test(key)) {
        error('当前不支持此按键'); return;
      }
      packet({ type: 'keyboard', key: key.length === 1 ? lower : key, modifiers });
    },
    rightClick(event, point) {
      event.preventDefault();
      if (point) packet({ type: 'mouse', action: 'rightClick', ...point });
    },
    wheel(event, point) {
      if (!point || event.ctrlKey) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      if (!event.deltaY) return;
      wheel = { ...point, delta: Math.max(-600, Math.min(600, (wheel?.delta || 0) + event.deltaY * scale)) };
      if (timer === undefined) timer = schedule(flush, 80);
    },
    cancelWheel() { wheel = undefined; if (timer !== undefined) clear(timer); timer = undefined; },
    reset() { revision++; composing = false; flight = false; wheel = undefined; if (timer !== undefined) clear(timer); timer = undefined; },
  };
}
