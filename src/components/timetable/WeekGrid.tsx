/* 週の表（Timetable.tsx から分けた） */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { FiExternalLink, FiClock, FiCheckCircle } from 'react-icons/fi';
import { TbClockEdit } from 'react-icons/tb';
import { breakOn, breakPeriodLabel, type SchoolBreak } from '../../lib/schoolBreaks';
import { useDialog } from '../../hooks/useDialog';
import {
PERIODS,WEEKDAYS,formatHm,periodState,subjectTime,weekdayOf
} from '../../lib/schedule';
import { formatMonthDayWeekday, formatShortMonthDay, useLang, useT, weekdayShort } from '../../i18n';
import { isPersonal, attendanceUrl, subjectUrl, type Subject, type Day } from './shared';
import { ExceptionBadge } from './ExceptionBadge';


// ------------------------------------------------------------------
// 週の表
// ------------------------------------------------------------------

/**
 * 週の表のマスを長押ししたときの「ピーク」（iPhone の長押しプレビューと同じ形）。
 * まわりをぼかし、押したマスの位置から授業のカードが大きくなって画面の中ほどに出る。下に操作のメニューを出す。
 * スマホではマスが狭く、名前や教室が「…」で省かれるので、ここで省かずに見せる。外側を押すと、マスに戻るように閉じる
 */
function ClassPeek({ subject: s, date, from, onClose }: { subject: Subject; date: string; from: DOMRect; onClose: () => void }) {
  const tr = useT();
  const lang = useLang();
  // 長押しで開いた直後、指を離したときの「押した」が背景に当たって閉じてしまわないよう、開いてすぐの押下は無視する
  const [openedAt] = useState(() => Date.now());
  const onBackdrop = () => { if (Date.now() - openedAt > 500) onClose(); };
  // Esc で閉じる・Tab を中で回す・閉じたら開いたボタンへフォーカスを戻す
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  const t = subjectTime(s);
  const url = subjectUrl(s);
  const dayChanged = !!(s.timeChanged || s.periodMoved);

  // カードの最後の位置（画面の中ほど）と、押したマスの位置からの差（そこから大きくなって出てくる）
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const W = Math.min(340, vw - 32);
  const left = (vw - W) / 2;
  const top = Math.max(24, Math.round(vh * 0.16));
  const estH = 190;
  const fromState = {
    x: from.left + from.width / 2 - (left + W / 2),
    y: from.top + from.height / 2 - (top + estH / 2),
    scale: Math.max(0.2, from.width / W),
    opacity: 0.6,
  };

  return createPortal(
    <div className="fixed inset-0 z-[70]" onClick={onBackdrop}>
      {/* まわりをぼかして暗くする */}
      <motion.div
        className="absolute inset-0 bg-black/25 backdrop-blur-md"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
      />
      <motion.div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="class-peek-title"
        onClick={(e) => e.stopPropagation()}
        style={{ position: 'fixed', left, top, width: W }}
        initial={fromState}
        animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
        exit={{ ...fromState, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      >
        {/* 授業のカード */}
        <div className="rounded-2xl bg-surface shadow-2xl px-5 py-4">
          <p className="flex items-center gap-2 text-sm text-fg-muted">
            <span className="font-semibold text-fg tabular-nums">{formatMonthDayWeekday(lang, date)}</span>
            <span className="inline-flex items-center h-5 px-1.5 rounded bg-accent-soft text-accent text-xs font-bold"><span className="pill-text">{tr.common.period(s.period)}</span></span>
            {(s.status === 'cancel' || s.status === 'extra') && <ExceptionBadge status={s.status} personal={isPersonal(s)} />}
          </p>
          <h2 id="class-peek-title" className={`mt-2 text-lg font-extrabold leading-snug ${s.status === 'cancel' ? 'line-through text-fg-subtle' : 'text-fg'}`}>{s.name}</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-fg-muted">{tr.timetable.time}</dt>
            <dd className={`tabular-nums font-semibold ${dayChanged ? 'text-warn' : (s.startTime || s.endTime) ? 'text-accent' : 'text-fg'}`}>
              {t ? `${formatHm(t.start)}${tr.common.range}${formatHm(t.end)}` : '—'}
              {dayChanged && <span className="ml-2 text-xs font-normal">{tr.timetable.onlyThisDay}</span>}
            </dd>
            <dt className="text-fg-muted">{tr.timetable.room}</dt>
            <dd className={s.roomChanged ? 'text-warn font-semibold' : 'text-fg'}>{s.classroom || tr.timetable.tbd}{s.roomChanged && <span className="ml-2 text-xs font-normal">{tr.timetable.onlyThisDay}</span>}</dd>
            {s.teacher && (<><dt className="text-fg-muted">{tr.timetable.teacher}</dt><dd className="text-fg">{s.teacher}</dd></>)}
            {s.note && (<><dt className="text-fg-muted">{tr.timetable.note}</dt><dd className="text-fg">{s.note}</dd></>)}
          </dl>
        </div>
        {/* 操作のメニュー（iPhone の長押しメニューと同じく、カードの下に） */}
        {url && (
          <motion.div
            className="mt-2 ml-auto w-60 max-w-full overflow-hidden rounded-xl bg-surface/90 backdrop-blur-xl shadow-xl"
            initial={{ opacity: 0, y: -6, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
            transition={{ delay: 0.06, duration: 0.18 }}
          >
            <a href={url} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex items-center justify-between gap-3 px-4 py-3 text-fg hover:bg-surface-3 transition-colors">
              <span className="text-[15px]">{tr.timetable.openCourse}</span>
              <FiExternalLink size={16} className="text-fg-muted" aria-hidden="true" />
            </a>
            {s.attendanceId && (
              <a href={attendanceUrl(s)} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex items-center justify-between gap-3 px-4 py-3 border-t border-line text-fg hover:bg-surface-3 transition-colors">
                <span className="text-[15px]">{tr.timetable.openAttendance}</span>
                <FiCheckCircle size={16} className="text-fg-muted" aria-hidden="true" />
              </a>
            )}
          </motion.div>
        )}
      </motion.div>
    </div>,
    document.body,
  );
}

/** 長押しとみなす時間（ミリ秒） */
const LONG_PRESS_MS = 450;

export function WeekGrid({ weeklySubjects, now, dates, isCurrentWeek = true, breaks }: { weeklySubjects: Record<Day, Subject[]>; now: Date; dates: Record<Day, string>; isCurrentWeek?: boolean; breaks?: SchoolBreak[] }) {
  const tr = useT();
  const lang = useLang();
  // 今日の強調と「授業中」は、今週を見ているときだけ
  const today = isCurrentWeek ? weekdayOf(now) : null;
  // 長押しで開いた授業（押したマスの位置から大きくなって出る）
  const [detail, setDetail] = useState<{ subject: Subject; date: string; from: DOMRect } | null>(null);
  // 押している間のマス（iPhone と同じく、押し続けると少し縮む）
  const [pressing, setPressing] = useState<string | null>(null);
  // 長押し: 押し続けたら詳しい内容を出し、そのあとの「押した」（LMS を開く）は止める。指が動いたら（スクロール）やめる
  const pressRef = React.useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null);
  const pressHandlers = (s: Subject, date: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      const el = e.currentTarget as HTMLElement;
      setPressing(s.id);
      const timer = window.setTimeout(() => {
        if (pressRef.current) pressRef.current.fired = true;
        setPressing(null);
        // Android では短く震わせる（iPhone のブラウザでは震わせられない）
        navigator.vibrate?.(10);
        setDetail({ subject: s, date, from: el.getBoundingClientRect() });
      }, LONG_PRESS_MS);
      pressRef.current = { timer, x: e.clientX, y: e.clientY, fired: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const p = pressRef.current;
      if (p && !p.fired && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) { clearTimeout(p.timer); pressRef.current = null; setPressing(null); }
    },
    onPointerUp: () => { if (pressRef.current && !pressRef.current.fired) clearTimeout(pressRef.current.timer); setPressing(null); },
    onPointerCancel: () => { if (pressRef.current) clearTimeout(pressRef.current.timer); pressRef.current = null; setPressing(null); },
    onClick: (e: React.MouseEvent) => {
      // 長押しのあとの「押した」は、LMS を開かない
      if (pressRef.current?.fired) { e.preventDefault(); pressRef.current = null; }
    },
    // スマホのリンクの長押しメニュー（プレビュー）を出さない
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  return (
    <div className="p-2 sm:p-4">
      {/* スマホでも5日分が1画面に収まるよう、最小幅は付けない。科目名は2行まで出し、超える分は「…」で省く（全文はマスの title で見られる） */}
      <div className="grid gap-1 sm:gap-2" style={{ gridTemplateColumns: 'auto repeat(5, minmax(0, 1fr))' }}>
        <div />
        {WEEKDAYS.map(d => {
          const md = formatShortMonthDay(lang, dates[d]);
          const brk = breakOn(breaks, dates[d]);
          return (
            <div key={d} className="flex justify-center pb-1 min-w-0">
              <span
                className={`flex flex-col items-center max-w-full px-2 sm:px-2.5 py-0.5 rounded-full ${d === today ? 'bg-accent-solid text-on-accent' : 'text-fg-muted'}`}
                title={brk ? `${md} ${brk.name}（${breakPeriodLabel(brk, lang)}）` : undefined}
              >
                <span className="text-sm font-bold leading-tight">{weekdayShort(lang, WEEKDAYS.indexOf(d) + 1)}</span>
                {/* 日付（休講・補講は日付ごとに変わるため）。休み（長期休み・休校日）の日は、日付の代わりに休みの名前（見出しの高さを変えない） */}
                {brk
                  ? <span className="max-w-full truncate text-[10px] leading-tight font-bold">{brk.name}</span>
                  : <span className="text-[10px] leading-tight tabular-nums opacity-80">{md}</span>}
              </span>
            </div>
          );
        })}
        {PERIODS.map(p => (
          <React.Fragment key={p.period}>
            <div className="pr-0.5 sm:pr-2 flex flex-col items-end justify-center">
              <span className="text-xs sm:text-sm font-bold text-accent">{p.period}{tr.timetable.periodSuffix && <span className="hidden sm:inline">{tr.timetable.periodSuffix}</span>}</span>
              <span className="hidden sm:block text-[10px] text-fg-subtle">{formatHm(p.start)}</span>
            </div>
            {WEEKDAYS.map(d => {
              const s = weeklySubjects[d]?.find(x => x.period === p.period);
              const st = s ? subjectTime(s) : undefined;
              const cancelled = s?.status === 'cancel';
              const isNow = d === today && !cancelled && !!st && periodState(st, now) === 'current';
              // 本来の時限とずれている授業は、マスに時刻を出す
              const shifted = !!s && (!!s.startTime || !!s.endTime);
              // 授業の変更（時限・時刻・教室）はしるしを付けず、変わったところだけをオレンジで出す
              const changed = s?.status === 'change';
              const badge = s?.status === 'change' ? undefined : s?.status;
              // その日だけ時刻が変わった・時限を動かしたときは、時刻をオレンジで出す（時限を動かしただけでも、変わったと分かるように）
              const timeDiff = !!s && (!!s.timeChanged || !!s.periodMoved);
              // 休みの日の空いたマスは、枠を付けずに薄く塗る（授業がないことが一目で分かるように）
              if (!s) return <div key={d} className={`min-h-16 rounded-md sm:rounded-lg ${breakOn(breaks, dates[d]) ? 'bg-surface-2' : 'border border-dashed border-line'}`} />;
              return (
                <a
                  key={d}
                  {...pressHandlers(s, dates[d])}
                  // 臨時授業は LMS にないのでリンクにしない
                  href={subjectUrl(s) || undefined}
                  target={subjectUrl(s) ? '_blank' : undefined}
                  rel="noopener noreferrer"
                  title={`${s.name}（${s.classroom} / ${s.teacher}）${changed ? tr.timetable.changedThisDay(s.note ?? '') : ''}`}
                  // 長押しで詳しい内容を出すので、文字の選択と iPhone のリンクの長押しメニューを止める
                  style={{ WebkitTouchCallout: 'none', transform: pressing === s.id ? 'scale(0.94)' : undefined, transition: 'transform 0.35s ease-out, background-color 0.15s' }}
                  className={`select-none min-h-16 rounded-md sm:rounded-lg px-1 sm:px-2 py-1 sm:py-1.5 flex flex-col justify-center items-stretch gap-0.5 shadow-sm transition-colors ${
                    // 授業のマスも課題カードと同じ色。休講は薄く
                    isNow ? 'bg-accent-soft ring-2 ring-accent' : 'bg-slot hover:bg-slot-hover'
                  } ${cancelled ? 'opacity-55' : ''}`}
                >
                  {/* いちばん上: 休講・補講のしるしと、本来の時限とずれている授業の時刻（同じ行に並べて段を増やさない）。
                      時刻はスマホでは開始だけ、広い画面では開始〜終了 */}
                  {(badge || ((shifted || timeDiff) && st)) && (
                    <span className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5">
                      {badge && <ExceptionBadge status={badge} compact personal={isPersonal(s)} />}
                      {(shifted || timeDiff) && st && (
                        // 2 色で塗り分ける: そもそも本来の時限と時刻が違う授業（既定値）はアクセントの色＋時計、
                        // その日だけ変更のあった授業はオレンジ＋「時計に鉛筆」（大学のポータルなどと同じく「変更＝注意」の色）
                        <span className={`inline-flex items-center gap-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight tabular-nums ${timeDiff ? 'text-warn' : 'text-accent'}`}>
                          {timeDiff
                            ? <TbClockEdit size={12} aria-label={tr.timetable.timeChangedThisDay} className="flex-shrink-0" />
                            : <FiClock size={10} aria-label={tr.timetable.unusualTime} className="flex-shrink-0" />}
                          {formatHm(st.start)}{tr.common.range}<span className="hidden sm:inline">{formatHm(st.end)}</span>
                        </span>
                      )}
                    </span>
                  )}
                  <span className={`text-[11px] sm:text-[13px] font-bold text-fg leading-tight line-clamp-2 break-all sm:break-normal text-center ${cancelled ? 'line-through' : ''}`}>{s.name}</span>
                  {/* 教室と先生を左右半分ずつ（それぞれ中央揃え）。収まらない分は「…」で省く（全文はマスの title で見られる） */}
                  <span className="grid grid-cols-2 gap-1 text-[10px] sm:text-[11px] text-fg-muted leading-tight">
                    <span className={`truncate text-center ${s.roomChanged ? 'text-warn font-semibold' : ''}`}>{s.classroom}</span>
                    <span className="truncate text-center">{s.teacher}</span>
                  </span>
                </a>
              );
            })}
          </React.Fragment>
        ))}
      </div>
      <p className="mt-2 text-xs text-fg-subtle text-center">{tr.timetable.longPress}</p>
      <AnimatePresence>
        {detail && <ClassPeek key={detail.subject.id} subject={detail.subject} date={detail.date} from={detail.from} onClose={() => setDetail(null)} />}
      </AnimatePresence>
    </div>
  );
}
