/* src/components/WhatsNewNotice.tsx
 * 画面の上に出す「新しい機能」の説明。更新して初めて開いた人に、何が増えたかを伝える。
 * 「閉じる」を押すと、その端末では二度と出さない（足した日から 30 日たっても消える）。
 */
import { FiX } from 'react-icons/fi';
import { useT } from '../i18n';
import { useWhatsNewNotices } from '../lib/whatsNew';

export default function WhatsNewNotice({ menuId, className = '' }: { menuId: string; className?: string }) {
  const tr = useT();
  const { notices, dismiss } = useWhatsNewNotices(menuId);
  if (notices.length === 0) return null;
  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {notices.map((n) => {
        const text = tr.whatsNew.notices[n.notice!];
        return (
          <section
            key={`${n.menuId}@${n.date}`}
            aria-label={tr.whatsNew.label}
            className="relative rounded-lg border border-accent/40 bg-accent-soft pl-4 pr-11 py-3 text-sm"
          >
            <p className="text-xs font-bold text-accent">{tr.whatsNew.label}</p>
            <h2 className="mt-0.5 text-[15px] font-bold text-fg [word-break:auto-phrase]">{text.title}</h2>
            <p className="mt-1 text-fg-muted leading-relaxed">{text.body}</p>
            <button
              type="button"
              onClick={() => dismiss(n)}
              aria-label={tr.whatsNew.closeAria(text.title)}
              title={tr.whatsNew.close}
              className="absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center text-fg-muted hover:bg-surface-3 transition-colors"
            >
              <FiX size={18} aria-hidden="true" />
            </button>
          </section>
        );
      })}
    </div>
  );
}
