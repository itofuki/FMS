/* src/components/timetable/shared.ts
 * 今日・週・右の列・コースの部品で共通に使う、授業のリンク・出席の対象・「今」の時刻・出席率の文（時間割の画面〔../Timetable.tsx〕の部品）。
 */
import { useEffect, useState } from 'react';
import type { AttendTarget } from '../../hooks/useOpenAttendance';
import { type AttendanceSummary } from '../../lib/attendance';
import { minutesLeft, nowInJst, periodState, subjectTime } from '../../lib/schedule';
import { currentT, type Dict } from '../../i18n';
import type { Subject } from './types';

export const LMS_BASE = 'https://lms-tokyo.iput.ac.jp';
/** コースのトップページ（授業名・週の表のマスを押したとき） */
export const courseUrl = (s: Subject) => `${LMS_BASE}/course/view.php?id=${s.id.split('-')[0]}`;
/** 臨時授業（臨時授業など。LMS のコースではないので id が「x」で始まる） */
export const isPersonal = (s: Subject) => s.id.startsWith('x');
/** 出席ページ（なければコースページ）。「出席する」ボタン用。臨時授業は LMS にないので空 */
export const attendanceUrl = (s: Subject) =>
  isPersonal(s) ? '' : s.attendanceId ? `${LMS_BASE}/mod/attendance/view.php?id=${s.attendanceId}` : courseUrl(s);
/** 「出席する」で FMS の中から出席を入れるときの対象 */
export const attendTargetOf = (s: Subject): AttendTarget => ({
  name: s.name,
  cmid: s.attendanceId!,
  courseId: Number(s.id.split('-')[0]),
  url: attendanceUrl(s),
  subtitle: `${currentT().common.period(s.period)}${s.classroom ? ` · ${s.classroom}` : ''}`,
});
/** 授業名を押したときに開くページ（コースのトップ）。臨時授業は LMS にないので空 */
export const subjectUrl = (s: Subject) => (isPersonal(s) ? '' : courseUrl(s));

/** 出席を取る時間（開始10分前〜授業中）。この間だけ右の列の出席ボタンを目立たせる */
export const ATTENDANCE_LEAD_MIN = 10;

/** 出席を打てる時間（開始 10 分前〜授業中）か */
export function inAttendWindow(s: Subject, now: Date) {
  const t = subjectTime(s);
  if (!t) return false;
  const state = periodState(t, now);
  return state === 'current' || (state === 'before' && minutesLeft(t, now) <= ATTENDANCE_LEAD_MIN);
}

/** 1分ごとに更新される日本時間の「今」 */
export function useNow() {
  const [now, setNow] = useState(nowInJst);
  useEffect(() => {
    const t = window.setInterval(() => setNow(nowInJst()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** 「出席率 100%（記録 1 / 全 15 回）」。まだ記録がなければ「出席の記録はまだありません（全 15 回）」 */
export function attendanceLabel(a: AttendanceSummary, tr: Dict['timetable']) {
  return a.percent === null ? tr.noRecordYet(a.total) : tr.rate(Math.round(a.percent), a.completed, a.total);
}
