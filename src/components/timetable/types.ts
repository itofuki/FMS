/* src/components/timetable/types.ts
 * 時間割の授業の型（../Timetable.tsx から、ほかのファイルにも出す）。
 */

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
  /** 出席の受付の始まり・終わり（授業の開始から何分。null なら既定の 5 分前〜5 分後） */
  attendOpen?: number | null;
  attendClose?: number | null;
  /** イレギュラーな授業回: 'change' 時刻・教室の変更 / 'extra' 補講（いつもの授業なら空）。休講の授業は一覧に入れない */
  status?: 'change' | 'extra';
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
