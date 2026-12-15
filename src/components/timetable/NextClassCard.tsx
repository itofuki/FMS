/* src/components/timetable/NextClassCard.tsx
 * 右の列（スマホでは見出しの下）の「授業中・次の授業」と、出席・QR の読み取り（時間割の画面〔../Timetable.tsx〕の部品）。
 */
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FiClock } from 'react-icons/fi';
import { SIDE_TITLE } from '../ChapterFrame';
import { BsQrCodeScan } from 'react-icons/bs';
import AttendPrompt from '../AttendPrompt';
import { AttendForm } from '../AttendDialog';
import { isDebugAttend } from '../../lib/debugAttend';
import { readAttendPrompt, type AttendPromptInfo } from '../../lib/attendPrompt';
import { breakPeriodLabel, type SchoolBreak } from '../../lib/schoolBreaks';
import { type AttendanceMap } from '../../hooks/useAttendance';
import { formatHm, focusSubject, minutesLeft, subjectTime, weekdayOf } from '../../lib/schedule';
import { useLang, useT } from '../../i18n';

import type { Subject } from './types';
import { attendTargetOf, ATTENDANCE_LEAD_MIN, inAttendWindow, attendanceLabel } from './shared';

// QR の読み取り（カメラと ZXing）は、押したときだけ読み込む
const QrScanner = lazy(() => import('../QrScanner'));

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
        <p className="mt-2 text-sm text-fg-muted">{holiday && !subjects.length ? tr.timetable.breakLabel(holiday.name, breakPeriodLabel(holiday, lang)) : weekdayOf(now) ? (subjects.length ? tr.timetable.classesOver : tr.timetable.noClassToday) : tr.timetable.noClassShort}</p>
      )}
      {/* 通知の授業が今日の時間割に見つからないとき（時間割の読み込み後）だけ、出席のしかたを選ぶ画面を出す */}
      {attendPrompt && subjects.length > 0 && !promptFound && <AttendPrompt info={attendPrompt} onScan={() => setScanning(true)} onClose={closeAttendPrompt} />}
      {/* 読み取りの画面（通知から来たときは、授業の表示に関係なく開く） */}
      {scanning && (
        <Suspense fallback={null}>
          {/* 出欠の QR は、いま出席を打てる授業（開始 10 分前〜授業中で、出欠ページのあるもの）の中からその回を探して、
              FMS から出席を送る。出欠の画面は読むだけで出席が付くことがあるので、ほかの授業は読まない */}
          <QrScanner onClose={closeScanner} targets={subjects.filter((x) => x.attendanceId && inAttendWindow(x, now)).map(attendTargetOf)} />
        </Suspense>
      )}
    </div>
  );
}
