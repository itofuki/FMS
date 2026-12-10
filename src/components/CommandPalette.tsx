/* src/components/CommandPalette.tsx
 * コマンドパレット（Ctrl/⌘ + K）。画面や操作を名前で探して、Enter で実行する。
 */
import { useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n';
import { useDialog } from '../hooks/useDialog';
import { filterCommands, type Command } from '../lib/shortcuts';

export default function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const results = useMemo(() => filterCommands(commands, query), [commands, query]);
  const current = Math.min(active, Math.max(results.length - 1, 0));

  const run = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // 日本語の変換中の ↑↓・Enter は、変換のために使う
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((current + 1) % Math.max(results.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((current - 1 + results.length) % Math.max(results.length, 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(results[current]);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/40 px-4 pt-[12vh]" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t.shortcuts.paletteLabel}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl bg-surface shadow-xl"
      >
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={results[current] ? `${id}-${results[current].id}` : undefined}
          aria-label={t.shortcuts.paletteLabel}
          placeholder={t.shortcuts.palettePlaceholder}
          enterKeyHint="go"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="w-full h-12 border-b border-line bg-transparent px-4 text-fg placeholder:text-fg-subtle focus:outline-none"
        />
        <ul id={`${id}-list`} role="listbox" aria-label={t.shortcuts.paletteLabel} className="max-h-[50dvh] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <li className="px-3 py-3 text-sm text-fg-muted">{t.shortcuts.noResults}</li>
          ) : (
            results.map((c, i) => (
              <li
                key={c.id}
                id={`${id}-${c.id}`}
                role="option"
                aria-selected={i === current}
                // マウスでも選べるように（キーボードでは ↑↓ と Enter）
                onMouseMove={() => setActive(i)}
                onClick={() => run(c)}
                className={`flex min-h-10 cursor-pointer items-center rounded-lg px-3 text-sm text-fg ${i === current ? 'bg-surface-3' : ''}`}
              >
                {c.label}
              </li>
            ))
          )}
        </ul>
        <p className="border-t border-line px-4 py-2 text-xs text-fg-muted">{t.shortcuts.paletteHint}</p>
      </div>
    </div>,
    document.body,
  );
}
