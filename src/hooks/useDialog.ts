/* src/hooks/useDialog.ts
 * ダイアログのキーボード操作をまとめる（dev 共通ルール 9 章）。
 * - 開いたら、ダイアログの中の最初の押せるものへフォーカスを移す
 * - Esc で閉じる。Tab でダイアログの外へ出ないようにする
 * - 閉じたら、開く前にフォーカスがあった場所（開いたボタンなど）へ戻す
 * ダイアログが重なったときは、いちばん上のものだけがキーを受け取る。
 */
import { useEffect, useRef } from 'react';

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 開いているダイアログ（後ろほど上に重なっている） */
const stack: object[] = [];

/** ダイアログの中の、押したり入力したりできる要素（見えているものだけ） */
export function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0,
  );
}

/**
 * ダイアログの要素に付ける ref を返す。
 * 例：const ref = useDialog<HTMLDivElement>(onClose); … <div ref={ref} role="dialog" tabIndex={-1}>
 */
export function useDialog<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const me = {};
    stack.push(me);
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    // 中の欄に autoFocus などで先にフォーカスが入っていれば、そのままにする
    if (dialog && !dialog.contains(document.activeElement)) {
      (focusables(dialog)[0] ?? dialog).focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === 'Escape') {
        // 日本語の変換を取り消す Esc では閉じない
        if (e.isComposing) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = focusables(ref.current);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !ref.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !ref.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
      // 開いたボタンがまだ画面にあれば、そこへ戻す
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  return ref;
}
