/* 出席率のお知らせと、右の列の「授業中・次の授業」（Timetable.tsx から分けた） */
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import LocaleLink from '../LocaleLink';
import { FiClock, FiAlertTriangle } from 'react-icons/fi';
import { SIDE_TITLE } from '../ChapterFrame';
import { BsQrCodeScan } from 'react-icons/bs';
import AttendPrompt from '../AttendPrompt';
import { AttendForm } from '../AttendDialog';
import { isDebugAttend } from '../../lib/debugAttend';
import { readAttendPrompt, type AttendPromptInfo } from '../../lib/attendPrompt';
import { breakPeriodLabel, type SchoolBreak } from '../../lib/schoolBreaks';
import { type AttendanceMap } from '../../hooks/useAttendance';
import { type AttendanceSummary } from '../../lib/attendance';
import { type LmsIssue } from '../../lib/lmsStatus';
import { formatHm, focusSubject, minutesLeft, subjectTime, weekdayOf } from '../../lib/schedule';
import { type Dict, useLang, useT } from '../../i18n';
import { attendTargetOf, ATTENDANCE_LEAD_MIN, type Subject } from './shared';

// QR の読み取り（カメラと ZXing）は、押したときだけ読み込む
const QrScanner = lazy(() => import('../QrScanner'));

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

/** 「出席率 100%（記録 1 / 全 15 回）」。まだ記録がなければ「出席の記録はまだありません（全 15 回）」 */
function attendanceLabel(a: AttendanceSummary, tr: Dict['timetable']) {
  return a.percent === null ? tr.noRecordYet(a.total) : tr.rate(Math.round(a.percent), a.completed, a.total);
}

// ------------------------------------------------------------------
// 右の列: 授業中・次の授業
// ------------------------------------------------------------------

/** 通知から来たときに、その授業の行を少しのあいだ目立たせる枠 */
const ARRIVAL_HIGHLIGHT = ['ring-2', 'ring-inset', 'ring-accent'];

export function NextClassCard({ subjects, now, attendance, onShowToday, holiday }: { subjects: Subject[]; now: Date; attendance: AttendanceMap; onShowToday: () => void; holiday?: SchoolBreak }) {
  const tr = useT();
  const lang = useLang();
  // 授業前の通知の「出席する」（設定で「QR コード」を選んだとき）は ?scan=1 で来るので、すぐ読み取りを始める
  const [searchParams, setSearchParams] = useSearchParams();
  const [scanning, setScanning] = useState(() => searchParams.get('scan') === '1');
  // 通知の本文を押して来たとき（?attend=1）: 時間割の「今日」で、その授業の行（パスワード欄のあるところ）まで
  // スクロールして少しのあいだ目立たせる。その授業が今日の時間割に見つからないときだけ、出席のしかたを選ぶ画面を出す
  const [attendPrompt, setAttendPrompt] = useState<AttendPromptInfo | null>(() => readAttendPrompt(searchParams));
  useEffect(() => {
    const scan = searchParams.get('scan') === '1';
    const prompt = readAttendPrompt(searchParams);
    if (!scan && !prompt) return;
    if (scan) setScanning(true);
    if (prompt) setAttendPrompt(prompt);
    // 読み取ったら URL から消す（再読み込みで何度も出ないように）
    const next = new URLSearchParams(searchParams);
    for (const k of ['scan', 'attend', 'name', 'period', 'start', 'room', 'link']) next.delete(k);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const closeAttendPrompt = useCallback(() => setAttendPrompt(null), []);
  const promptPeriod = attendPrompt ? Number(attendPrompt.period) : null;
  const promptFound = promptPeriod !== null && subjects.some((x) => x.period === promptPeriod);
  useEffect(() => {
    if (!attendPrompt || !promptFound) return;
    onShowToday();
    // 「今日」の表示が出てから、その行（広い画面では右の「授業中・次の授業」の欄）へ動かす
    const timer = window.setTimeout(() => {
      const wide = window.matchMedia('(min-width: 1024px)').matches;
      const el = document.querySelector<HTMLElement>(wide ? '[data-attend-card]' : `[data-class-period="${promptPeriod}"]`);
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add(...ARRIVAL_HIGHLIGHT);
        window.setTimeout(() => el.classList.remove(...ARRIVAL_HIGHLIGHT), 2500);
      }
      setAttendPrompt(null);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [attendPrompt, promptFound, promptPeriod, onShowToday]);
  const closeScanner = useCallback(() => setScanning(false), []);
  // 授業中・次の授業（授業ごとの時刻に従う）
  const focus = focusSubject(subjects, now);
  const s = focus?.subject;
  const t = s ? subjectTime(s) : undefined;
  return (
    <div className="px-4 sm:px-5 py-4">
      <p className={`${SIDE_TITLE} flex items-center gap-1.5`}><FiClock size={16} />{focus?.state === 'current' ? tr.timetable.inClass : tr.timetable.nextClass}</p>
      {s && t ? (
        <>
          <p className="mt-2 text-sm text-fg-muted"><span className="font-semibold text-accent mr-2">{tr.common.period(s.period)}</span>{s.classroom} · {s.teacher}</p>
          <p className="mt-1 text-lg font-bold text-fg leading-snug">{s.name}</p>
          <p className="mt-1 text-sm text-fg-muted">
            {focus!.state === 'current'
              ? <>{tr.timetable.until(formatHm(t.end))}</>
              : <>{tr.timetable.starts(formatHm(t.start))}</>}
          </p>
          {/* 出欠を打てる時間（開始10分前〜授業中）だけ、出席の操作を出す。
              出席の受け付けが始まると、パスワードの入力バー（QR もその中）がそのまま出る（1 分ごとに確かめる）。出欠ページのない授業は QR だけ */}
          {/* 区切りの線は出席の操作（パスワード欄）の上。出席率は線を付けず、その下に続ける */}
          {(focus!.state === 'current' || minutesLeft(t, now) <= ATTENDANCE_LEAD_MIN || isDebugAttend()) && s.attendanceId && (
            <div className="mt-3 pt-1 border-t border-line">
              <AttendForm target={attendTargetOf(s)} inline onScan={() => setScanning(true)} />
            </div>
          )}
          {(focus!.state === 'current' || minutesLeft(t, now) <= ATTENDANCE_LEAD_MIN) && !s.attendanceId && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setScanning(true)}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md border border-line-strong text-fg hover:bg-surface-2 transition-colors"
              >
                <BsQrCodeScan size={15} aria-hidden="true" />
                <span className="text-sm font-bold">{tr.timetable.scanQr}</span>
              </button>
            </div>
          )}
          {/* 出席率（パスワードの入力欄の下）。出席の操作がない時間は、ここに区切りの線を付ける */}
          {s.attendanceId && attendance[s.attendanceId] && (
            <div className={`text-sm ${focus!.state === 'current' || minutesLeft(t, now) <= ATTENDANCE_LEAD_MIN || isDebugAttend() ? 'mt-1.5' : 'mt-3 pt-2 border-t border-line'}`}>
              <p className="text-fg-muted">{attendanceLabel(attendance[s.attendanceId], tr.timetable)}</p>
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-fg-muted">{holiday && !subjects.length ? `${holiday.name}（${breakPeriodLabel(holiday, lang)}）` : weekdayOf(now) ? (subjects.length ? tr.timetable.classesOver : tr.timetable.noClassToday) : tr.timetable.noClassShort}</p>
      )}
      {/* 通知の授業が今日の時間割に見つからないとき（時間割の読み込み後）だけ、出席のしかたを選ぶ画面を出す */}
      {attendPrompt && subjects.length > 0 && !promptFound && <AttendPrompt info={attendPrompt} onScan={() => setScanning(true)} onClose={closeAttendPrompt} />}
      {/* 読み取りの画面（通知から来たときは、授業の表示に関係なく開く） */}
      {scanning && (
        <Suspense fallback={null}>
          {/* 出欠の QR は、今日の授業（出欠ページのあるもの）の中からその回を探して、FMS から出席を送る */}
          <QrScanner onClose={closeScanner} targets={subjects.filter((x) => x.attendanceId && x.status !== 'cancel').map(attendTargetOf)} />
        </Suspense>
      )}
    </div>
  );
}
