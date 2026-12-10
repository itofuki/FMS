// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDialog } from './useDialog';

// jsdom は見た目の大きさを持たないので、どの要素も「見えている」ことにする
HTMLElement.prototype.getClientRects = function () {
  return [{}] as unknown as DOMRectList;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Dialog({ onClose, label }: { onClose: () => void; label: string }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return createElement(
    'div',
    { ref, role: 'dialog', tabIndex: -1 },
    createElement('button', { id: `${label}-a` }, 'a'),
    createElement('button', { id: `${label}-b` }, 'b'),
  );
}

function App({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState(false);
  return createElement(
    'div',
    null,
    createElement('button', { id: 'opener', onClick: () => setOpen(true) }, 'open'),
    createElement('button', { id: 'open-inner', onClick: () => setInner(true) }, 'inner'),
    open &&
      createElement(Dialog, {
        label: 'outer',
        onClose: () => {
          onClose();
          setOpen(false);
        },
      }),
    inner && createElement(Dialog, { label: 'inner', onClose: () => setInner(false) }),
  );
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }));
  });

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
afterEach(() => {
  act(() => root.unmount());
  container?.remove();
});

function mount(onClose = () => {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(App, { onClose })));
  return (id: string) => document.getElementById(id) as HTMLElement;
}

describe('useDialog', () => {
  it('開くと中へ、Esc で閉じると開いたボタンへフォーカスが移る', () => {
    const onClose = vi.fn();
    const $ = mount(onClose);
    $('opener').focus();
    act(() => $('opener').click());
    expect(document.activeElement).toBe($('outer-a'));
    press('Escape');
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe($('opener'));
  });

  it('日本語の変換中の Esc では閉じない', () => {
    const onClose = vi.fn();
    const $ = mount(onClose);
    act(() => $('opener').click());
    press('Escape', { isComposing: true });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Tab は中で回る', () => {
    const $ = mount();
    act(() => $('opener').click());
    $('outer-b').focus();
    press('Tab');
    expect(document.activeElement).toBe($('outer-a'));
    press('Tab', { shiftKey: true });
    expect(document.activeElement).toBe($('outer-b'));
  });

  it('重なったときは、上のダイアログだけが閉じる', () => {
    const onClose = vi.fn();
    const $ = mount(onClose);
    act(() => $('opener').click());
    act(() => $('open-inner').click());
    press('Escape');
    expect(document.getElementById('inner-a')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
