/* src/hooks/useListKeys.ts
 * 一覧のキー操作（dev 共通ルール 9 章。メールソフトなどと同じキー）。
 *   j / k     : 次・前の行へ移る（行にフォーカスがあるときは ↓ / ↑ も）
 *   Enter     : 行のリンクを開く（行そのものにフォーカスがあるとき）
 *   x         : 行の完了を切り替える
 *   n         : 新しく追加する
 * 行には data-list-row と tabIndex={-1} を付け、完了の切り替えのボタンには data-row-toggle を付ける。
 * 入力中・修飾キー・変換中・ダイアログが開いているあいだは効かない。
 */
import { useEffect, useRef } from 'react';
import { isPlainKey } from '../lib/shortcuts';

export function useListKeys({ onNew }: { onNew?: () => void } = {}) {
  const onNewRef = useRef(onNew);
  useEffect(() => {
    onNewRef.current = onNew;
  }, [onNew]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPlainKey(e)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-list-row]'));
      const index = rows.findIndex((r) => r.contains(document.activeElement));
      const row = index >= 0 ? rows[index] : null;
      const move = (to: number) => {
        const target = rows[Math.max(0, Math.min(rows.length - 1, to))];
        if (!target) return;
        e.preventDefault();
        target.focus();
        target.scrollIntoView({ block: 'nearest' });
      };

      switch (e.key) {
        case 'j':
          return move(index + 1);
        case 'k':
          return move(index < 0 ? 0 : index - 1);
        case 'ArrowDown':
          if (row) move(index + 1);
          return;
        case 'ArrowUp':
          if (row) move(index - 1);
          return;
        case 'Enter': {
          // 行の中のボタンなどにフォーカスがあるときは、そのボタンの動きのまま
          if (!row || document.activeElement !== row) return;
          const link = row.querySelector<HTMLAnchorElement>('a[href]');
          if (!link) return;
          e.preventDefault();
          link.click();
          return;
        }
        case 'x': {
          const toggle = row?.querySelector<HTMLButtonElement>('[data-row-toggle]:not([disabled])');
          if (!toggle) return;
          e.preventDefault();
          toggle.click();
          return;
        }
        case 'n':
          if (!onNewRef.current) return;
          e.preventDefault();
          onNewRef.current();
          return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
