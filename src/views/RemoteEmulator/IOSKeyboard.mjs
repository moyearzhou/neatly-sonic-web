// Native input events preserve IME composition and clipboard insertion.
export function createIosKeyboard({ send, input, activity = () => {}, error = () => {} }) {
  let composing = false;
  const transmit = value => {
    if (value.length > 10000) { error('单次输入最多支持 10000 个字符，请分段粘贴'); return false; }
    if (send({ type: 'send', detail: value }) === false) {
      error('远控连接已断开，文字未发送，请重新连接后粘贴');
      return false;
    }
    activity();
    return true;
  };
  const commit = event => {
    if (composing || event.isComposing) return;
    const field = event.target;
    if (field.value) {
      transmit(field.value);
      field.value = '';
    }
  };
  return {
    focus() { input()?.focus({ preventScroll: true }); },
    input: commit,
    paste(event) {
      if (composing || !event.clipboardData) return;
      // Read the paste event, not the asynchronous system clipboard. Preserve
      // blank lines, indentation, emoji and trailing newlines in one packet.
      const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
      event.preventDefault();
      event.target.value = '';
      if (value) transmit(value);
    },
    compositionStart() { composing = true; },
    compositionEnd(event) { composing = false; commit(event); },
    keydown(event) {
      // Enter confirms an IME candidate before it becomes a remote Return.
      if (composing || event.isComposing || event.keyCode === 229
          || event.metaKey || event.ctrlKey || event.altKey) return;
      const detail = event.key === 'Enter' ? '\n'
        : ['Backspace', 'Delete'].includes(event.key) ? '\u007f' : null;
      if (detail === null) return;
      event.preventDefault();
      transmit(detail);
    },
    blur() { composing = false; },
  };
}
