/* src/components/KeyboardShortcuts.tsx
 * 画面全体のショートカット（dev 共通ルール 9 章）。
 *   ?           : ショートカットの一覧
 *   Ctrl/⌘ + K  : コマンドパレット（入力欄の中でも効く）
 *   /           : 画面の検索欄へ移る
 *   Ctrl/⌘ + Enter : 複数行の入力欄で、そのフォームを送信する
 * 一覧とパレットは、開いたときに読み込む（最初の表示を重くしないため）。
 */
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useT } from '../i18n';
import { useSidebar } from '../contexts/SidebarContext';
import { findSearchInput, isPaletteKey, isPlainKey, isSubmitKey, type Command } from '../lib/shortcuts';
import type { ShortcutRow } from './ShortcutHelp';

const ShortcutHelp = lazy(() => import('./ShortcutHelp'));
const CommandPalette = lazy(() => import('./CommandPalette'));

export default function KeyboardShortcuts({ extraRows = [] }: { extraRows?: ShortcutRow[] }) {
  const t = useT();
  const { chapterLinks, requestChapter } = useSidebar();
  const [open, setOpen] = useState<'help' | 'palette' | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (isPaletteKey(e)) {
        e.preventDefault();
        setOpen((o) => (o === 'palette' ? null : 'palette'));
      } else if (isSubmitKey(e) && e.target instanceof HTMLTextAreaElement && e.target.form) {
        e.preventDefault();
        e.target.form.requestSubmit();
      } else if (e.key === '?' && isPlainKey(e)) {
        e.preventDefault();
        setOpen('help');
      } else if (e.key === '/' && isPlainKey(e)) {
        const search = findSearchInput();
        if (!search) return;
        e.preventDefault();
        search.focus();
        search.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const commands: Command[] = useMemo(
    () => [
      ...chapterLinks.map((c) => ({
        id: `open-${c.id}`,
        label: t.shortcuts.open(c.label),
        keywords: [c.id],
        run: () => requestChapter(c.id),
      })),
      { id: 'help', label: t.shortcuts.showHelp, keywords: ['?', 'shortcut'], run: () => setOpen('help') },
    ],
    [chapterLinks, requestChapter, t],
  );

  const rows: ShortcutRow[] = [
    { keys: ['?'], label: t.shortcuts.keys.help },
    { keys: ['Mod', 'K'], label: t.shortcuts.keys.palette },
    { keys: ['/'], label: t.shortcuts.keys.search },
    { keys: ['Mod', 'Enter'], label: t.shortcuts.keys.submit },
    { keys: ['Esc'], label: t.shortcuts.keys.close },
    { keys: ['j'], label: t.shortcuts.keys.next },
    { keys: ['k'], label: t.shortcuts.keys.prev },
    { keys: ['Enter'], label: t.shortcuts.keys.open },
    { keys: ['x'], label: t.shortcuts.keys.done },
    { keys: ['n'], label: t.shortcuts.keys.add },
    ...extraRows,
  ];

  const close = () => setOpen(null);
  return (
    <Suspense fallback={null}>
      {open === 'help' && <ShortcutHelp rows={rows} onClose={close} />}
      {open === 'palette' && <CommandPalette commands={commands} onClose={close} />}
    </Suspense>
  );
}
