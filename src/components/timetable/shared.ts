/* 時間割の画面で共通に使う型・URL・時計（Timetable.tsx から分けた） */
import { useEffect, useState } from 'react';
import type { AttendTarget } from '../../hooks/useOpenAttendance';
import { nowInJst } from '../../lib/schedule';
import { currentT } from '../../i18n';


export type Subject = {
  id: string;
  wday: string;
  period: number;
  name: string;
  classroom: string;
  teacher: string;
  categoryCode?: string;
  attendanceId?: number | null;
  /** 管理者が調整した開始・終了の時刻（'HH:MM'）。null なら時限の本来の時刻 */
  startTime?: string | null;
  endTime?: string | null;
  /** イレギュラーな授業回: 'cancel' 休講 / 'change' 時刻・教室の変更 / 'extra' 補講（いつもの授業なら空） */
  status?: 'cancel' | 'change' | 'extra';
  /** イレギュラーな授業回のメモ */
  note?: string | null;
  /** イレギュラーな授業回で教室が変わったか */
  roomChanged?: boolean;
  /** イレギュラーな授業回でその日だけ時刻が変わったか（既定値でいつもずれている時刻とは分けて見せる） */
  timeChanged?: boolean;
  /** イレギュラーな授業回で、いつもはない時限に動かしたか */
  periodMoved?: boolean;
};
export type Day = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';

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

/** 1分ごとに更新される日本時間の「今」 */
export function useNow() {
  const [now, setNow] = useState(nowInJst);
  useEffect(() => {
    const t = window.setInterval(() => setNow(nowInJst()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** 「コース」タブ（マイコース）を出すか。作ってあるが、まだ出さない（使うときは true にする） */
export const SHOW_COURSES_TAB = false;
