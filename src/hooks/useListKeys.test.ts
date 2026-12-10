// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useListKeys } from './useListKeys';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

const toggled: string[] = [];
const opened: string[] = [];

function List({ onNew }: { onNew: () => void }) {
  useListKeys({ onNew });
  return createElement(
    'ul',
    null,
    ['a', 'b', 'c'].map((id) =>
      createElement(
        'li',
        { key: id, id, 'data-list-row': '', tabIndex: -1 },
        createElement('button', { 'data-row-toggle': '', onClick: () => toggled.push(id) }, 'done'),
        createElement('a', { href: `#${id}`, onClick: (e: Event) => { e.preventDefault(); opened.push(id); } }, id),
      ),
    ),
    createElement('input', { id: 'field' }),
  );
}

const press = (key: string) =>
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
afterEach(() => {
  act(() => root.unmount());
  container?.remove();
  toggled.length = 0;
  opened.length = 0;
});

function mount(onNew = () => {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(List, { onNew })));
  return (id: string) => document.getElementById(id) as HTMLElement;
}

describe('useListKeys', () => {
  it('j / k で行を移り、↓ / ↑ も使える', () => {
    const $ = mount();
    press('j');
    expect(document.activeElement).toBe($('a'));
    press('j');
    expect(document.activeElement).toBe($('b'));
    press('ArrowDown');
    expect(document.activeElement).toBe($('c'));
    press('j');
    expect(document.activeElement).toBe($('c'));
    press('k');
    expect(document.activeElement).toBe($('b'));
  });

  it('Enter でリンクを開き、x で完了を切り替え、n で追加する', () => {
    const onNew = vi.fn();
    const $ = mount(onNew);
    press('j');
    press('j');
    press('Enter');
    expect(opened).toEqual(['b']);
    press('x');
    expect(toggled).toEqual(['b']);
    press('n');
    expect(onNew).toHaveBeenCalledOnce();
    expect($('b')).toBeTruthy();
  });

  it('入力欄の中では効かない', () => {
    const onNew = vi.fn();
    const $ = mount(onNew);
    $('field').focus();
    press('j');
    press('n');
    expect(document.activeElement).toBe($('field'));
    expect(onNew).not.toHaveBeenCalled();
  });
});
