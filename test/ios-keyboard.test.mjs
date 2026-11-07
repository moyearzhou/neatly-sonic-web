import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createIosKeyboard } from '../src/views/RemoteEmulator/IOSKeyboard.mjs';

function setup() {
  const sent = []; let focused;
  const field = { value: '', focus: options => { focused = options; } };
  const keyboard = createIosKeyboard({ send: p => sent.push(p), input: () => field });
  return { keyboard, field, sent, focus: () => focused };
}
test('remote pointer focus accepts ordinary text and pasted Unicode', () => {
  const { keyboard, field, sent, focus } = setup();
  keyboard.focus(); assert.deepEqual(focus(), { preventScroll: true });
  for (const value of ['a', '中文 😀\n第二行']) {
    field.value = value; keyboard.input({ target: field });
    assert.equal(field.value, '');
  }
  assert.deepEqual(sent.map(p => p.detail), ['a', '中文 😀\n第二行']);
});
test('IME candidate text and confirmation Enter are never sent before commit', () => {
  const { keyboard, field, sent } = setup();
  keyboard.compositionStart(); field.value = 'ni';
  keyboard.input({ target: field, isComposing: true });
  keyboard.keydown({ key: 'Enter', isComposing: true });
  assert.equal(sent.length, 0);
  field.value = '你好'; keyboard.compositionEnd({ target: field });
  keyboard.input({ target: field });
  assert.deepEqual(sent, [{ type: 'send', detail: '你好' }]);
});
test('Return and repeat deletion use WDA text keys without browser navigation', () => {
  const { keyboard, sent } = setup(); let prevented = 0;
  for (const key of ['Enter', 'Backspace', 'Backspace', 'Delete'])
    keyboard.keydown({ key, preventDefault: () => prevented++ });
  keyboard.keydown({ key: 'v', ctrlKey: true });
  keyboard.keydown({ key: 'Enter', keyCode: 229 });
  assert.deepEqual(sent.map(p => p.detail), ['\n', '\u007f', '\u007f', '\u007f']);
  assert.equal(prevented, 4);
});
test('both touch modes focus the same keyboard and fullscreen retains its input', () => {
  const source = readFileSync(new URL('../src/views/RemoteEmulator/IOSRemote.vue', import.meta.url), 'utf8');
  const liveUp = source.slice(source.indexOf('const livePointerUp ='), source.indexOf("window.addEventListener('blur'"));
  const mouseUp = source.slice(source.indexOf('const mouseup ='), source.indexOf('const mouseleave ='));
  assert.match(liveUp, /keyboard\.focus\(\)/);
  assert.match(mouseUp, /keyboard\.focus\(\)/);
  assert.match(source, /id="iosStage" class="remote-screen-stage">\s*<textarea/);
  assert.match(source, /target-id="'iosStage'"/);
});

test('multiline paste is one packet with blank lines, spaces and emoji intact', () => {
  const { keyboard, field, sent } = setup(); let prevented = false;
  const value = '第一行 😀\r\n\r\n  indentation\r尾行\n';
  keyboard.paste({ target: field, clipboardData: { getData: () => value },
    preventDefault: () => { prevented = true; } });
  keyboard.input({ target: field });
  assert.equal(prevented, true);
  assert.deepEqual(sent, [{ type: 'send', detail: '第一行 😀\n\n  indentation\n尾行\n' }]);
});
test('large paste stays whole; oversized or disconnected input is reported without replay', () => {
  const sent = [], errors = []; const field = { value: '' };
  const keyboard = createIosKeyboard({ input: () => field, send: p => { sent.push(p); return false; },
    error: message => errors.push(message) });
  const paste = value => keyboard.paste({ target: field, clipboardData: { getData: () => value }, preventDefault() {} });
  paste('汉😀\n'.repeat(2000));
  assert.equal(sent.length, 1); assert.equal(sent[0].detail, '汉😀\n'.repeat(2000));
  assert.equal(errors.length, 1);
  paste('x'.repeat(10001));
  assert.equal(sent.length, 1); assert.equal(errors.length, 2);
});

test('native shortcuts map Ctrl editing to Command and preserve native modifiers', () => {
  const sent = []; const keyboard = createIosKeyboard({ input: () => ({}), native: () => true, send: p => sent.push(p) });
  let count = 0;
  for (const event of [
    { key: 'a', ctrlKey: true }, { key: 'c', metaKey: true }, { key: 'z', ctrlKey: true, shiftKey: true },
    { key: 'y', ctrlKey: true }, { key: 'ArrowRight', shiftKey: true }, { key: 'Backspace', altKey: true },
    { key: 'Tab' }, { key: 'Delete' },
  ]) keyboard.keydown({ ...event, preventDefault() { count++; } });
  assert.deepEqual(sent, [
    { type: 'iosKey', key: 'a', modifiers: 16 }, { type: 'iosKey', key: 'c', modifiers: 16 },
    { type: 'iosKey', key: 'z', modifiers: 18 }, { type: 'iosKey', key: 'z', modifiers: 18 },
    { type: 'iosKey', key: 'ArrowRight', modifiers: 2 }, { type: 'iosKey', key: 'Backspace', modifiers: 8 },
    { type: 'iosKey', key: 'Tab', modifiers: 0 }, { type: 'iosKey', key: 'Delete', modifiers: 0 },
  ]);
  assert.equal(count, 8);
});
test('local paste remains a paste event; device clipboard paste requires explicit Shift shortcut', () => {
  const sent = []; let prevented = 0;
  const keyboard = createIosKeyboard({ input: () => ({}), native: () => true, send: p => sent.push(p) });
  keyboard.keydown({ key: 'v', ctrlKey: true, preventDefault() { prevented++; } });
  assert.equal(sent.length, 0); assert.equal(prevented, 0);
  keyboard.keydown({ key: 'v', ctrlKey: true, shiftKey: true, preventDefault() { prevented++; } });
  assert.deepEqual(sent, [{ type: 'iosKey', key: 'v', modifiers: 16 }]);
  keyboard.compositionStart(); keyboard.keydown({ key: 'a', ctrlKey: true });
  assert.equal(sent.length, 1);
});
