/* 今日のタイムライン（Timetable.tsx から分けた） */
import { useSearchParams } from 'react-router-dom';
import { FiCoffee, FiCheckCircle, FiMapPin, FiUser } from 'react-icons/fi';
import { BsQrCodeScan } from 'react-icons/bs';
import { AttendForm } from '../AttendDialog';
import { isDebugAttend } from '../../lib/debugAttend';
import { breakPeriodLabel, type SchoolBreak } from '../../lib/schoolBreaks';
import { type AttendanceMap } from '../../hooks/useAttendance';
import {
PERIODS,formatHm,formatMinutes,focusSubject,minutesLeft,periodState,subjectTime,weekdayOf
} from '../../lib/schedule';
import { type Dict, useLang, useT } from '../../i18n';
import { isPersonal, attendTargetOf, subjectUrl, ATTENDANCE_LEAD_MIN, type Subject } from './shared';
import { ExceptionBadge } from './ExceptionBadge';


// ------------------------------------------------------------------
// 今日のタイムライン
// ------------------------------------------------------------------

type TimelineItem =
  | { kind: 'class'; subject: Subject }
  | { kind: 'gap'; label: string; from: string; to: string }
  /** 最初の授業より前・最後の授業より後の、授業のない時限（と昼休み）。小さく薄く出して、その日の中での位置が分かるようにする */
  | { kind: 'empty'; label: string; from: string };

/** 授業の間に、空き時間（空いた時限・昼休み・休み）を挟んだ並びを作る（実際の時刻で求める） */
function buildTimeline(subjects: Subject[], tr: Dict): TimelineItem[] {
  // 空き時間は、前後の授業の実際の時刻（管理者が調整した時刻・その日の変更を含む）から求める。
  // そのため、まれに 1 限と 2 限の間に昼休みが入るような日でも、その時間が空きとして出る。
  // 授業の間の通常の休み（10 分）より長いときだけ出す
  const toMin = (t: { h: number; m: number }) => t.h * 60 + t.m;
  const hm = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const LUNCH = { from: 12 * 60 + 25, to: 13 * 60 + 20 };
  const sorted = [...subjects]
    .map((s) => ({ s, t: subjectTime(s) }))
    .filter((x): x is { s: Subject; t: NonNullable<ReturnType<typeof subjectTime>> } => !!x.t)
    .sort((a, b) => toMin(a.t.start) - toMin(b.t.start) || a.s.period - b.s.period);
  const items: TimelineItem[] = [];
  sorted.forEach(({ s, t }, i) => {
    const prev = sorted[i - 1];
    if (prev) {
      const from = toMin(prev.t.end);
      const to = toMin(t.start);
      if (to - from > 10) {
        // 空き時間に丸ごと入る本来の時限と、本来の昼休みと 30 分以上重なるか
        const periods = PERIODS.filter((p) => toMin(p.start) >= from && toMin(p.end) <= to).map((p) => tr.common.period(p.period));
        const lunch = Math.min(to, LUNCH.to) - Math.max(from, LUNCH.from) >= 30 ? [tr.timetable.lunch] : [];
        const label = [...periods, ...lunch].join(tr.common.sep) || tr.timetable.break;
        items.push({ kind: 'gap', label, from: hm(from), to: hm(to) });
      }
    }
    items.push({ kind: 'class', subject: s });
  });
  // 最初の授業より前と、最後の授業より後（5 限まで）の、授業のない時限と昼休みを小さく足す
  // （例: 4 限だけの日に、4 限が一番上に来て一日の中での位置が分からなくならないように）
  if (sorted.length > 0) {
    const first = toMin(sorted[0].t.start);
    const last = toMin(sorted[sorted.length - 1].t.end);
    const lastPeriod = Math.max(5, ...sorted.map((x) => x.s.period));
    const slot = (from: number, label: string) => ({ kind: 'empty' as const, label, from: hm(from) });
    const before: TimelineItem[] = [];
    const after: TimelineItem[] = [];
    for (const p of PERIODS.filter((x) => x.period <= lastPeriod)) {
      const ps = toMin(p.start), pe = toMin(p.end);
      if (pe <= first) before.push(slot(ps, tr.common.period(p.period)));
      else if (ps >= last) after.push(slot(ps, tr.common.period(p.period)));
    }
    // 昼休み（12:25〜13:20）が丸ごと授業の外にあれば、時刻の順に入れる
    const lunch = slot(LUNCH.from, tr.timetable.lunch);
    if (LUNCH.to <= first) before.push(lunch);
    else if (LUNCH.from >= last) after.push(lunch);
    const byTime = (a: TimelineItem, b: TimelineItem) =>
      (a.kind === 'empty' && b.kind === 'empty' ? toMin({ h: +a.from.split(':')[0], m: +a.from.split(':')[1] }) - toMin({ h: +b.from.split(':')[0], m: +b.from.split(':')[1] }) : 0);
    return [...before.sort(byTime), ...items, ...after.sort(byTime)];
  }
  return items;
}

export function TodayTimeline({ subjects, now, attendance, holiday }: { subjects: Subject[]; now: Date; attendance: AttendanceMap; holiday?: SchoolBreak }) {
  const tr = useT();
  const lang = useLang();
  // 休講の授業は「授業中・次の授業」の対象にしない
  const focus = focusSubject(subjects.filter(x => x.status !== 'cancel'), now);
  const items = buildTimeline(subjects, tr);
  // スマホでは右の列（授業中・次の授業）を出さないので、出席の操作はその授業の行に出す。QR は ?scan=1 で読み取りを始める
  const [, setSearchParams] = useSearchParams();
  const startScan = () => setSearchParams((p) => { const n = new URLSearchParams(p); n.set('scan', '1'); return n; });

  if (subjects.length === 0) {
    return (
      <div className="text-center py-16 px-4">
        <FiCoffee size={28} className="mx-auto text-fg-subtle mb-2" />
        {holiday ? (
          <>
            <p className="text-fg font-bold">{holiday.name}</p>
            <p className="mt-1 text-fg-muted text-sm tabular-nums">{breakPeriodLabel(holiday, lang)}{holiday.note ? `${tr.common.sep}${holiday.note}` : ''}</p>
          </>
        ) : (
          <p className="text-fg-muted text-sm">{weekdayOf(now) ? tr.timetable.noClassToday : tr.timetable.noClassTodayWeekend}</p>
        )}
      </div>
    );
  }

  // 続く空きコマ・昼休みは 1 行にまとめる（帯を何本も並べない）
  const rows: ({ kind: 'gaps'; gaps: Extract<TimelineItem, { kind: 'gap' }>[] } | Extract<TimelineItem, { kind: 'class' | 'empty' }>)[] = [];
  for (const item of items) {
    const last = rows[rows.length - 1];
    if (item.kind === 'gap') {
      if (last?.kind === 'gaps') last.gaps.push(item);
      else rows.push({ kind: 'gaps', gaps: [item] });
    } else rows.push(item);
  }

  return (
    <ol className="divide-y divide-line">
      {rows.map((row, i) => {
        // 授業のない時限（最初の授業より前・最後の授業より後）: 小さく薄い 1 行
        if (row.kind === 'empty') {
          return (
            <li key={`empty-${i}`} className="flex items-center gap-4 px-4 sm:px-5 py-1.5 text-fg-subtle">
              <span className="w-12 flex-shrink-0 text-right text-[11px] tabular-nums">{row.from}</span>
              <span className="text-xs">{row.label}{row.label !== tr.timetable.lunch && <span className="ml-2">{tr.timetable.noClass}</span>}</span>
            </li>
          );
        }
        if (row.kind === 'gaps') {
          // 続く空き時間は 1 つにまとめ、授業と同じ並び（左に時刻）で「空き ○時間○分」と大きめに出す
          const from = row.gaps[0].from;
          const to = row.gaps[row.gaps.length - 1].to;
          const mins = (() => {
            const [fh, fm] = from.split(':').map(Number);
            const [th, tm] = to.split(':').map(Number);
            return th * 60 + tm - (fh * 60 + fm);
          })();
          const length = formatMinutes(mins, lang);
          return (
            <li key={`gap-${i}`} className="flex gap-4 px-4 sm:px-5 py-2.5">
              <div className="w-12 flex-shrink-0 text-right tabular-nums text-fg-subtle">
                <p className="text-xs leading-none">{from}</p>
                <p className="mt-1 text-xs">{to}</p>
              </div>
              <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-fg-muted">
                <FiCoffee size={14} className="flex-shrink-0 text-fg-subtle" aria-hidden="true" />
                <span className="text-sm font-semibold">{tr.timetable.free(length)}</span>
                <span className="text-xs text-fg-subtle">{row.gaps.map((g) => g.label).join(tr.common.sep)}</span>
              </div>
            </li>
          );
        }
        const s = row.subject;
        // 時刻は授業ごと（管理者が調整していればその時刻）
        const t = subjectTime(s)!;
        const cancelled = s.status === 'cancel';
        // 休講は「終了」と同じく薄くする
        const state = cancelled ? 'after' : periodState(t, now);
        const isFocus = focus?.subject.id === s.id;
        const left = minutesLeft(t, now);
        const summary = s.attendanceId ? attendance[s.attendanceId] : undefined;
        // 時刻の色（週の表と同じ 2 色）: その日だけ変わった → オレンジ、そもそも本来の時限と違う → アクセント
        const dayChanged = !!(s.timeChanged || s.periodMoved);
        const timeColor = dayChanged ? 'text-warn' : (s.startTime || s.endTime) ? 'text-accent' : '';
        // 出欠を打てる時間（開始 10 分前〜授業中）
        // 出席の見た目を試しているときは、時刻に関係なく次の授業（授業中の授業）に出す
        const canAttend = isFocus && (state === 'current' || left <= ATTENDANCE_LEAD_MIN || isDebugAttend());
        return (
          <li
            key={s.id}
            // 授業前の通知から来たとき、この行までスクロールする目印
            data-class-period={s.period}
            aria-current={state === 'current' ? 'time' : undefined}
            className={`relative flex gap-4 px-4 sm:px-5 py-3.5 transition-colors ${
              state === 'current'
                ? 'bg-accent-soft/60 before:absolute before:left-0 before:inset-y-0 before:w-1 before:bg-accent'
                : cancelled ? 'bg-down-soft/40' : 'hover:bg-surface-2'
            } ${state === 'after' && !cancelled ? 'opacity-55' : ''}`}
          >
            {/* 左: 時刻 */}
            <div className="w-12 flex-shrink-0 text-right tabular-nums pt-0.5">
              <p className={`text-base font-bold leading-none ${timeColor || 'text-fg'}`}>{formatHm(t.start)}</p>
              <p className={`mt-1 text-xs ${timeColor || 'text-fg-muted'}`}>{formatHm(t.end)}</p>
            </div>
            {/* 右: 授業 */}
            <div className="flex-1 min-w-0">
              {/* 1 行目: 授業名（押すとコースのトップ）と、いま注目する授業の残り時間・休講・補講 */}
              <div className="flex items-start justify-between gap-2">
                {subjectUrl(s) ? (
                  <a
                    href={subjectUrl(s)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={tr.timetable.openCourse}
                    className={`min-w-0 text-base font-bold leading-snug break-words hover:text-link hover:underline ${cancelled ? 'line-through text-fg-subtle' : 'text-fg'}`}
                  >
                    {s.name}
                  </a>
                ) : (
                  // 臨時授業（LMS にないのでリンクなし）
                  <span className="min-w-0 text-base font-bold leading-snug break-words text-fg">{s.name}</span>
                )}
                <span className="flex-shrink-0 flex items-center gap-1.5 pt-0.5">
                  {(s.status === 'cancel' || s.status === 'extra') && <ExceptionBadge status={s.status} personal={isPersonal(s)} />}
                  {!cancelled && state === 'current' && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-accent whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden="true" />{tr.timetable.inClass}
                    </span>
                  )}
                </span>
              </div>
              {/* 2 行目: 時限・教室・先生・課題（1 行に控えめに） */}
              {/* 2 行目: 情報の種類ごとに色とアイコンを分ける（時限＝アクセントの小さな札、教室＝濃い文字、先生＝灰色、課題＝オレンジ） */}
              <div className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] ${cancelled ? 'opacity-50' : ''}`}>
                <span className="inline-flex items-center h-5 px-1.5 rounded bg-accent-soft text-accent text-xs font-bold"><span className="pill-text">{tr.common.period(s.period)}</span></span>
                <span className={`inline-flex items-center gap-1 ${s.roomChanged ? 'text-warn font-semibold' : 'text-fg font-medium'}`}>
                  <FiMapPin size={12} className={s.roomChanged ? '' : 'text-fg-subtle'} aria-hidden="true" />{s.classroom || tr.timetable.roomTbd}
                </span>
                {s.teacher && (
                  <span className="inline-flex items-center gap-1 text-fg-muted">
                    <FiUser size={12} className="text-fg-subtle" aria-hidden="true" />{s.teacher}
                  </span>
                )}
              </div>
              {/* イレギュラーな授業回のメモ（例: 第5回の振替） */}
              {s.note && <p className="mt-0.5 text-[13px] text-fg-muted">{s.note}</p>}
              {/* スマホ: 出席の操作（広い画面では右の列にある） */}
              {/* 出席の受け付けが始まると、パスワードの入力バー（QR もその中）がここに出る（1 分ごとに確かめる）。
                  出欠ページのない授業は QR の読み取りだけ */}
              {canAttend && s.attendanceId && <div className="lg:hidden"><AttendForm target={attendTargetOf(s)} inline onScan={startScan} /></div>}
              {canAttend && !s.attendanceId && (
                <div className="mt-2 flex flex-wrap gap-2 lg:hidden">
                  <button type="button" onClick={startScan} className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors">
                    <BsQrCodeScan size={14} aria-hidden="true" />
                    <span className="pill-text text-[13px] font-bold">{tr.timetable.scanQr}</span>
                  </button>
                </div>
              )}
              {/* 出席率（LMS の出欠）。出席の操作（パスワードの入力）があるときは、その下に出す */}
              {summary && (
                <p className="mt-1 inline-flex flex-wrap items-center gap-1 text-xs text-fg-muted" title={tr.timetable.fromLms}>
                  <FiCheckCircle size={12} className="text-up" aria-hidden="true" />
                  {summary.percent === null ? tr.timetable.noRecord(summary.total) : tr.timetable.rate(Math.round(summary.percent), summary.completed, summary.total)}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
