/* 休講・変更・補講の登録の画面で使う型と計算（AdminClassExceptions.tsx から分けた） */
import { periodTime, toYmd, type Weekday } from '../../lib/schedule';
import { type Dict, type Lang } from '../../i18n';


export type Kind = 'change' | 'cancel' | 'extra';
export type LmsCourse = { course_id: number; name: string; fullname: string; wday: Weekday | null; periods: number[] | null };
export type PeriodTimes = Record<string, { start?: string; end?: string; room?: string }>;
/** コースの既定値（lms_course_defaults）のうち、いつもの授業を決めるのに使うもの */
export type CourseDefault = {
  course_id: number; course_code: string | null; wday: Weekday | null; periods: number[] | null;
  classroom: string | null; period_times: PeriodTimes | null; start_time: string | null; end_time: string | null;
  not_a_class: boolean;
};
/** いつもの授業（曜日・時限・時限ごとの時刻・教室）。rooms は時限ごとの教室（時限ごとの設定 > コース全体の教室） */
export type Usual = { wday: Weekday | null; periods: number[]; times: Record<number, { start: string; end: string }>; classroom: string; rooms: Record<number, string> };
/** 登録済みの授業の変更（1 つの授業・1 日・1 対象につき 1 件） */
export type Row = {
  id: number; course_id: number; course_code: string | null; date: string; kind: Kind;
  periods: number[] | null; period_times: PeriodTimes | null; classroom: string | null; note: string | null;
};
/** 登録済みの臨時授業（LMS にない授業。class_events の授業なしの補講） */
export type ExtraRow = {
  id: number; name: string; course_code: string | null; date: string;
  periods: number[]; period_times: PeriodTimes | null; classroom: string | null; note: string | null;
};
/** periods: 対象の時限（コースの既定値と同じボタンで選ぶ）。times・rooms: 時限ごとの時刻・教室（いつもの値が入っていて、そこから変える） */
/** id・source: 編集中の登録とその保存先（新しく登録するときは空）。name: 臨時授業の名前 */
export type Draft = { id?: number; source?: 'exception' | 'extra'; name: string; courseId: string; courseCode: string; date: string; periods: number[]; times: Record<number, { start: string; end: string }>; rooms: Record<number, string>; note: string; nameEn: string; noteEn: string };

export const KIND_CLASS: Record<Kind, string> = {
  change: 'bg-warn-soft text-warn border-warn/40',
  cancel: 'bg-down-soft text-down border-down/40',
  extra: 'bg-info-soft text-info border-info-line',
};
export const hm = (v: string | null) => (v ? v.slice(0, 5) : '');
/** 期間の日数（両端を含む） */
export const daysOf = (start: string, end: string) =>
  Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
/** 授業の選択肢のうち「LMS にない授業（臨時授業）」 */
export const TEMP = 'temp';
export const TEMP_CLASS = 'bg-info-soft text-info border-info-line';
export const emptyDraft = (): Draft => ({ name: '', courseId: '', courseCode: '', date: '', periods: [], times: {}, rooms: {}, note: '', nameEn: '', noteEn: '' });

export const pad = (n: number) => String(n).padStart(2, '0');
export const hhmm = (t: { h: number; m: number }) => `${pad(t.h)}:${pad(t.m)}`;
export const WEEKDAY_INDEX: Record<Weekday, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5 };

/**
 * いつもの授業: コース別の既定値 > 全コース共通の既定値 > LMS のコース名から読み取った値（時間割と同じ優先順）。
 * 時刻は時限ごとに、既定値で調整した時刻、なければ時限の本来の時刻。
 */
export function usualOf(course: LmsCourse | undefined, defaults: CourseDefault[], code: string): Usual | null {
  if (!course) return null;
  const dc = code ? defaults.find((d) => d.course_id === course.course_id && d.course_code === code) : undefined;
  const da = defaults.find((d) => d.course_id === course.course_id && d.course_code === null);
  const periods = [...(dc?.periods ?? da?.periods ?? course.periods ?? [])].sort((a, b) => a - b);
  const times: Usual['times'] = {};
  const classroom = dc?.classroom ?? da?.classroom ?? '';
  const rooms: Usual['rooms'] = {};
  periods.forEach((p, i) => {
    rooms[p] = (dc?.period_times?.[String(p)]?.room ?? da?.period_times?.[String(p)]?.room ?? '').trim() || classroom;
    const base = periodTime(p);
    if (!base) return;
    const own = dc?.period_times?.[String(p)] ?? da?.period_times?.[String(p)];
    // 以前の形（最初の時限の開始・最後の時限の終了）
    const legacyStart = i === 0 ? hm(dc?.start_time ?? da?.start_time ?? null) : '';
    const legacyEnd = i === periods.length - 1 ? hm(dc?.end_time ?? da?.end_time ?? null) : '';
    times[p] = { start: own?.start || legacyStart || hhmm(base.start), end: own?.end || legacyEnd || hhmm(base.end) };
  });
  return { wday: dc?.wday ?? da?.wday ?? course.wday, periods, times, classroom, rooms };
}

/** 選んだ日が、いつもの授業の曜日でないか（曜日が決まっていない授業は、いつもの曜日として扱う） */
export function offDayOf(usual: Usual | null, date: string): boolean {
  return !!(usual?.wday && date && new Date(`${date}T12:00:00`).getDay() !== WEEKDAY_INDEX[usual.wday]);
}

/** 休み（長期休み・休校日）。course_code が null なら全コース */
export type BreakRow = { id: number; name: string; course_code: string | null; start_date: string; end_date: string; note: string | null };
/** 休みの入力（start〜end。1 日だけなら同じ日） */
export type BreakDraft = { id?: number; name: string; courseCode: string; start: string; end: string; note: string; nameEn: string; noteEn: string };
/** 英語の訳（class_event_translations。訳がなければ、英語の画面にも日本語が出る） */
export type Translation = { name: string; note: string };

/** 一覧の 1 件（休み・授業の変更・臨時授業） */
export type ListItem = { type: 'break'; date: string; row: BreakRow } | { type: 'ex'; date: string; row: Row } | { type: 'temp'; date: string; row: ExtraRow };
export type Filter = 'all' | 'break' | 'class' | 'temp';
export const FILTERS: Filter[] = ['all', 'break', 'class', 'temp'];
/** 登録の種類（入力欄のいちばん上で選ぶ） */
export type Mode = 'class' | 'temp' | 'break';
export const MODES: Mode[] = ['class', 'temp', 'break'];
export const ROW_CLASS = 'flex items-start justify-between gap-3 px-4 py-2.5 border-t border-line first:border-t-0';
/** 休みの中の予定（休みの行の下に字下げして出す） */
export const NESTED_CLASS = 'relative pl-9 before:absolute before:left-[1.1rem] before:inset-y-0 before:border-l-2 before:border-line-strong';
export const BREAK_CLASS = 'bg-surface-3 text-fg-muted border-line-strong';

/** その日が入っている休みのうち、その対象（コース）に当てはまるもの。休みの日は、いつもの授業はない */
export function breakFor(breaks: BreakRow[], date: string, courseCode: string): BreakRow | undefined {
  return breaks.find((b) => b.start_date <= date && date <= b.end_date && (b.course_code == null || b.course_code === courseCode));
}

/** 登録される内容の説明（例: 休講（2限）） */
export function planLabel(kind: Kind, periods: number[] | null, tr: Dict, lang: Lang): string {
  const ps = periods?.length ? tr.classEvents.planPeriods([...periods].sort((a, b) => a - b).join(lang === 'en' ? ',' : '・')) : '';
  if (kind === 'cancel') return periods ? tr.classEvents.planCancel(ps) : tr.classEvents.planCancelAll;
  if (kind === 'extra') return tr.classEvents.planExtra(ps);
  return tr.classEvents.planChange;
}

/** その曜日の、今日以降でいちばん近い日（YYYY-MM-DD） */
export function nextDateOf(wday: Weekday | null, today: string): string {
  if (!wday) return today;
  const [y, m, d] = today.split('-').map(Number);
  const x = new Date(y, m - 1, d);
  const diff = (WEEKDAY_INDEX[wday] - x.getDay() + 7) % 7;
  x.setDate(x.getDate() + diff);
  return toYmd(x);
}

/**
 * その時限の既定の時刻（既定値にない時限なら、時限の本来の時刻）。
 * 補講は既定値の日とは別の日に行うので、いつも本来の時刻と比べる（plain = true）
 */
export function usualTimeOf(usual: Usual | null, p: number, plain = false): { start: string; end: string } {
  const own = plain ? undefined : usual?.times[p];
  if (own) return own;
  const base = periodTime(p);
  return base ? { start: hhmm(base.start), end: hhmm(base.end) } : { start: '', end: '' };
}

/** その時限のいつもの教室（既定値にない時限なら、コース全体の教室） */
export const usualRoomOf = (usual: Usual | null, p: number) => usual?.rooms[p] ?? usual?.classroom ?? '';

export const inputClass = 'h-9 bg-surface border border-line-strong rounded-md px-2.5 text-sm text-fg';

