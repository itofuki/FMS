/* src/components/ShortcutHelp.tsx
 * キーボードのショートカットの一覧（? で開く）。
 */
import { createPortal } from 'react-dom';
import { useT } from '../i18n';
import { useDialog } from '../hooks/useDialog';
import { modKey } from '../lib/shortcuts';

export type ShortcutRow = { keys: string[]; label: string };

export default function ShortcutHelp({ rows, onClose }: { rows: ShortcutRow[]; onClose: () => void }) {
  const t = useT();
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-help-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-surface rounded-t-2xl sm:rounded-2xl shadow-xl px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5"
      >
        <h2 id="shortcut-help-title" className="text-lg font-extrabold text-fg [word-break:auto-phrase]">{t.shortcuts.title}</h2>
        <dl className="mt-4 divide-y divide-line">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-4 py-2.5">
              <dt className="text-sm text-fg [word-break:auto-phrase]">{r.label}</dt>
              <dd className="flex shrink-0 gap-1">
                {r.keys.map((k) => (
                  <kbd key={k} className="min-w-7 rounded-md border border-line-strong bg-surface-2 px-1.5 py-0.5 text-center text-xs font-semibold text-fg">
                    {k === 'Mod' ? modKey() : k}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-fg-muted">{t.shortcuts.note}</p>
        <button type="button" onClick={onClose} className="mt-4 w-full h-10 rounded-full text-fg-muted hover:bg-surface-3 transition-colors">
          {t.common.close}
        </button>
      </div>
    </div>,
    document.body,
  );
}
