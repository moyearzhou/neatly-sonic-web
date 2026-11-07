const namedKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End',
  'PageUp', 'PageDown', 'Tab', 'Escape', 'Delete']);
// XCTest uses Shift=2, Control=4, Option=8, Command=16.
export function iosModifiers(event) {
  return (event.shiftKey ? 2 : 0) | (event.ctrlKey ? 4 : 0)
    | (event.altKey ? 8 : 0) | (event.metaKey ? 16 : 0);
}

// Text/IME and hardware keys share the Agent's ordered input channel.
export function createIosKeyboard({ send, input, activity = () => {}, error = () => {},
  native = () => false }) {
  let composing = false;
  const packet = value => {
    if (send(value) === false) { error('远控连接已断开，输入未发送，请重新连接'); return false; }
    activity(); return true;
  };
  const transmit = value => {
    if (value.length > 10000) { error('单次输入最多支持 10000 个字符，请分段粘贴'); return false; }
    return packet({ type: 'send', detail: value });
  };
  const hardware = (key, modifiers) => {
    if (!native()) { error('当前设备或 WDA 不支持原生快捷键，请更新 WDA'); return false; }
    return packet({ type: 'iosKey', key, modifiers });
  };
  const commit = event => {
    if (composing || event.isComposing) return;
    const field = event.target;
    if (field.value) { transmit(field.value); field.value = ''; }
  };
  return {
    focus() { input()?.focus({ preventScroll: true }); },
    input: commit,
    paste(event) {
      if (composing || !event.clipboardData) return;
      // Browser clipboard insertion transfers the local computer's text.
      const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
      event.preventDefault(); event.target.value = '';
      if (value) transmit(value);
    },
    compositionStart() { composing = true; },
    compositionEnd(event) { composing = false; commit(event); },
    keydown(event) {
      if (composing || event.isComposing || event.keyCode === 229) return;
      const lower = event.key.toLowerCase();
      const shortcut = (event.metaKey || event.ctrlKey) && !event.altKey;
      // Keep ordinary Cmd/Ctrl+V as a browser paste event. It carries local text.
      // Shift+Cmd/Ctrl+V explicitly pastes the device clipboard instead.
      if (shortcut && lower === 'v' && !event.shiftKey) return;
      if (!native() && event.key === 'Delete' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault(); transmit('\u007f'); return;
      }
      const modified = event.metaKey || event.ctrlKey || event.altKey;
      if (modified || namedKeys.has(event.key)) {
        if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) return;
        event.preventDefault();
        let modifiers = iosModifiers(event);
        if (event.ctrlKey && !event.metaKey && !event.altKey && ['a', 'c', 'x', 'z', 'y', 'v'].includes(lower)) {
          modifiers = (modifiers & ~4) | 16; // Windows/Linux editing shortcuts → iPad Command.
        }
        let key = event.key;
        if (shortcut && lower === 'y') { key = 'z'; modifiers |= 2; }
        if (shortcut && lower === 'v') modifiers &= ~2;
        hardware(key.length === 1 ? key.toLowerCase() : key, modifiers);
        return;
      }
      const detail = event.key === 'Enter' ? '\n' : event.key === 'Backspace' ? '\u007f' : null;
      if (detail === null) return;
      event.preventDefault(); transmit(detail);
    },
    // A browser cannot synchronously read the device clipboard in its copy
    // event. Keep native selection/copy on the device; never copy the hidden field.
    copy(event) { event.preventDefault(); },
    cut(event) { event.preventDefault(); },
    blur() { composing = false; },
  };
}
