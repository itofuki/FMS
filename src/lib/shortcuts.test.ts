// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { filterCommands, isPaletteKey, isPlainKey, isSubmitKey, isTypingTarget, normalizeTyped, type Command } from './shortcuts';

const key = (init: KeyboardEventInit & { target?: EventTarget }) => {
  const e = new KeyboardEvent('keydown', init);
  if (init.target) Object.defineProperty(e, 'target', { value: init.target });
  return e;
};

describe('isTypingTarget', () => {
  it('文字を入れる欄だけを入力中とみなす', () => {
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    const text = document.createElement('input');
    expect(isTypingTarget(text)).toBe(true);
    const box = document.createElement('input');
    box.type = 'checkbox';
    expect(isTypingTarget(box)).toBe(false);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('isPaletteKey', () => {
  it('Mac は ⌘ + K、ほかは Ctrl + K', () => {
    expect(isPaletteKey(key({ key: 'k', metaKey: true }), true)).toBe(true);
    expect(isPaletteKey(key({ key: 'k', ctrlKey: true }), true)).toBe(false);
    expect(isPaletteKey(key({ key: 'K', ctrlKey: true }), false)).toBe(true);
    expect(isPaletteKey(key({ key: 'k', ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(isPaletteKey(key({ key: 'k' }), false)).toBe(false);
  });
});

describe('isPlainKey', () => {
  it('入力欄の中・修飾キー・変換中では受け取らない', () => {
    expect(isPlainKey(key({ key: '?' }))).toBe(true);
    expect(isPlainKey(key({ key: 'j', ctrlKey: true }))).toBe(false);
    expect(isPlainKey(key({ key: 'j', isComposing: true }))).toBe(false);
    expect(isPlainKey(key({ key: 'j', target: document.createElement('input') }))).toBe(false);
  });
});

describe('filterCommands', () => {
  const run = () => {};
  const commands: Command[] = [
    { id: 'a', label: '時間割を開く', keywords: ['timetable'], run },
    { id: 'b', label: '課題を開く', keywords: ['assignments'], run },
  ];
  it('名前と別名で、すべての言葉を含むものに絞る', () => {
    expect(filterCommands(commands, '').map((c) => c.id)).toEqual(['a', 'b']);
    expect(filterCommands(commands, '課題').map((c) => c.id)).toEqual(['b']);
    expect(filterCommands(commands, ' TIME ').map((c) => c.id)).toEqual(['a']);
    expect(filterCommands(commands, '開く 時間').map((c) => c.id)).toEqual(['a']);
    expect(filterCommands(commands, 'xyz')).toEqual([]);
  });
});

describe('isSubmitKey', () => {
  const k = (o: Partial<KeyboardEvent>) => ({ key: 'Enter', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...o });
  it('Windows などは Ctrl + Enter、Mac は ⌘ + Enter', () => {
    expect(isSubmitKey(k({ ctrlKey: true }), false)).toBe(true);
    expect(isSubmitKey(k({ metaKey: true }), true)).toBe(true);
    expect(isSubmitKey(k({ metaKey: true }), false)).toBe(false);
  });
  it('Enter だけ・変換中・Shift 付きでは送らない', () => {
    expect(isSubmitKey(k({}), false)).toBe(false);
    expect(isSubmitKey(k({ ctrlKey: true, isComposing: true }), false)).toBe(false);
    expect(isSubmitKey(k({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
  });
});

describe('normalizeTyped', () => {
  it('全角の英数字を半角にし、前後の空白を除く（大文字・小文字はそのまま）', () => {
    expect(normalizeTyped('　ｐｐｚｅｑ１２ ')).toBe('ppzeq12');
    expect(normalizeTyped('ＡｂＣ')).toBe('AbC');
  });
});
