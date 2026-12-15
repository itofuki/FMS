/* src/components/timetable/badges.tsx
 * 授業のしるし（変更・補講）と、LMS を更新できなかったときのお知らせ（時間割の画面〔../Timetable.tsx〕の部品）。
 */
import LocaleLink from '../LocaleLink';
import { FiAlertTriangle } from 'react-icons/fi';
import { type LmsIssue } from '../../lib/lmsStatus';
import { useT } from '../../i18n';
import type { Subject } from './types';

/** イレギュラーな授業回のしるし（変更・補講） */
export function ExceptionBadge({ status, compact = false, personal = false }: { status: Subject['status']; compact?: boolean; personal?: boolean }) {
  const tr = useT();
  if (!status) return null;
  const map = {
    change: { label: tr.timetable.change, cls: 'bg-warn-soft text-warn border-warn/40' },
    // 補講は青（大学のポータルなどでよく使われる色）
    extra: { label: tr.timetable.extra, cls: 'bg-info-soft text-info border-info-line' },
  }[status];
  return (
    <span className={`flex-shrink-0 inline-flex items-center rounded-full border font-bold whitespace-nowrap ${compact ? 'h-4 px-1.5 text-[10px]' : 'h-5 px-2 text-xs'} ${map.cls}`}>
      {/* 臨時授業は「臨時」 */}
      <span className="pill-text">{personal && status === 'extra' ? tr.timetable.temporary : map.label}</span>
    </span>
  );
}

// ------------------------------------------------------------------
// 出席率（LMS の出欠）
// ------------------------------------------------------------------

/** LMS（出席率・コース）を更新できなかったときの控えめなお知らせ。時間割自体は前回の内容で表示を続ける */
export function LmsIssueNotice({ issue }: { issue: LmsIssue }) {
  const tr = useT();
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-warn/40 bg-warn-soft px-4 py-2.5 text-sm">
      <p className="text-fg">
        <FiAlertTriangle size={14} className="inline -mt-0.5 mr-1.5 text-warn" aria-hidden="true" />
        {issue === 'expired'
          ? tr.timetable.lmsExpired
          : tr.timetable.lmsDown}
      </p>
      {issue === 'expired'
        ? <LocaleLink to="/login?relogin=1" className="font-bold text-link hover:underline whitespace-nowrap">{tr.timetable.relogin}</LocaleLink>
        : <span className="text-fg-muted whitespace-nowrap">{tr.timetable.retryLater}</span>}
    </div>
  );
}
