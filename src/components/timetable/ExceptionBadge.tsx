/* イレギュラーな授業回のしるし（Timetable.tsx から分けた） */
import { useT } from '../../i18n';
import type { Subject } from './shared';

/** イレギュラーな授業回のしるし（休講・変更・補講） */
export function ExceptionBadge({ status, compact = false, personal = false }: { status: Subject['status']; compact?: boolean; personal?: boolean }) {
  const tr = useT();
  if (!status) return null;
  const map = {
    cancel: { label: tr.timetable.cancel, cls: 'bg-down-soft text-down border-down/40' },
    change: { label: tr.timetable.change, cls: 'bg-warn-soft text-warn border-warn/40' },
    // 休講は赤、補講は青（大学のポータルなどでよく使われる色）
    extra: { label: tr.timetable.extra, cls: 'bg-info-soft text-info border-info-line' },
  }[status];
  return (
    <span className={`flex-shrink-0 inline-flex items-center rounded-full border font-bold whitespace-nowrap ${compact ? 'h-4 px-1.5 text-[10px]' : 'h-5 px-2 text-xs'} ${map.cls}`}>
      {/* 臨時授業は「臨時」 */}
      <span className="pill-text">{personal && status === 'extra' ? tr.timetable.temporary : map.label}</span>
    </span>
  );
}

/**
 * 今日の授業を、X のタイムラインのように区切り線で並べる（箱で囲まない）。
 * 左に時刻、右に時限・教室・先生、授業名、出席率と課題。授業中の行は淡く色付けし、終わった授業は薄くする。
 */
