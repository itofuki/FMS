/* src/components/AdminClassExceptions.tsx
 * 設定の「管理者」タブの「授業の変更」。イレギュラーな授業回を日付を指定して登録する（class_events）。
 * 種類は選ばない。授業と日付を選び、その日の実際の時限・時刻・教室を入れると、いつもの授業との違いから種類が決まる。
 *   - 休講             : いつもの時限を外した（すべて外せばその日の全時限）
 *   - 補講・振替       : いつもの時限に足した・いつもは授業のない曜日
 *   - 時刻・教室の変更 : それ以外（時刻・教室を変えた・時限を動かした）
 *   - 臨時授業         : LMS にない授業を、その日だけ足す（授業で「LMS にない授業」を選ぶ。class_events に授業なしの補講として保存）
 * 登録した日は、時間割の画面・授業前の通知・カレンダー連携のすべてでこちらを優先する。
 * 対象は「全コース共通」か、特定のコース（IA・IS など）のユーザーだけ（コースの既定値と同じ）。
 *
 * 時間割として決まっている「いつもの授業」（コース名から読み取った曜日・時限 ＋ コースの既定値の時刻・教室）を正とし、
 * 授業を選ぶとその曜日・時限・時刻・教室を出して、そこから変えた分だけを登録する。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi';
import { supabase } from '../lib/supabaseClient';
import { fetchCourseOptions } from '../lib/courses';
import { dbErrorText } from '../lib/dbError';
import { planOf } from '../lib/classChangePlan';
import { WEEKDAY_LABELS, nowInJst, periodTime, toYmd, type Weekday } from '../lib/schedule';

type Kind = 'change' | 'cancel' | 'extra';
type LmsCourse = { course_id: number; name: string; fullname: string; wday: Weekday | null; periods: number[] | null };
type PeriodTimes = Record<string, { start?: string; end?: string; room?: string }>;
/** コースの既定値（lms_course_defaults）のうち、いつもの授業を決めるのに使うもの */
type CourseDefault = {
  course_id: number; course_code: string | null; wday: Weekday | null; periods: number[] | null;
  classroom: string | null; period_times: PeriodTimes | null; start_time: string | null; end_time: string | null;
  not_a_class: boolean;
};
/** いつもの授業（曜日・時限・時限ごとの時刻・教室）。rooms は時限ごとの教室（時限ごとの設定 > コース全体の教室） */
type Usual = { wday: Weekday | null; periods: number[]; times: Record<number, { start: string; end: string }>; classroom: string; rooms: Record<number, string> };
/** 登録済みの授業の変更（1 つの授業・1 日・1 対象につき 1 件） */
type Row = {
  id: number; course_id: number; course_code: string | null; date: string; kind: Kind;
  periods: number[] | null; period_times: PeriodTimes | null; classroom: string | null; note: string | null;
};
/** 登録済みの臨時授業（LMS にない授業。class_events の授業なしの補講） */
type ExtraRow = {
  id: number; name: string; course_code: string | null; date: string;
  periods: number[]; period_times: PeriodTimes | null; classroom: string | null; note: string | null;
};
/** periods: 対象の時限（コースの既定値と同じボタンで選ぶ）。times・rooms: 時限ごとの時刻・教室（いつもの値が入っていて、そこから変える） */
/** id・source: 編集中の登録とその保存先（新しく登録するときは空）。name: 臨時授業の名前 */
type Draft = { id?: number; source?: 'exception' | 'extra'; name: string; courseId: string; courseCode: string; date: string; periods: number[]; times: Record<number, { start: string; end: string }>; rooms: Record<number, string>; note: string };

const KIND_LABEL: Record<Kind, string> = { change: '変更', cancel: '休講', extra: '補講' };
const KIND_CLASS: Record<Kind, string> = {
  change: 'bg-warn-soft text-warn border-warn/40',
  cancel: 'bg-down-soft text-down border-down/40',
  extra: 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-400/10 dark:text-blue-300 dark:border-blue-400/40',
};
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const hm = (v: string | null) => (v ? v.slice(0, 5) : '');
const dateLabel = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}（${WD[new Date(y, m - 1, d).getDay()]}）`;
};
/** 授業の選択肢のうち「LMS にない授業（臨時授業）」 */
const TEMP = 'temp';
const TEMP_CLASS = 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-400/10 dark:text-blue-300 dark:border-blue-400/40';
const emptyDraft = (): Draft => ({ name: '', courseId: '', courseCode: '', date: '', periods: [], times: {}, rooms: {}, note: '' });

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (t: { h: number; m: number }) => `${pad(t.h)}:${pad(t.m)}`;
const WEEKDAY_INDEX: Record<Weekday, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5 };

/**
 * いつもの授業: コース別の既定値 > 全コース共通の既定値 > LMS のコース名から読み取った値（時間割と同じ優先順）。
 * 時刻は時限ごとに、既定値で調整した時刻、なければ時限の本来の時刻。
 */
function usualOf(course: LmsCourse | undefined, defaults: CourseDefault[], code: string): Usual | null {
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
function offDayOf(usual: Usual | null, date: string): boolean {
  return !!(usual?.wday && date && new Date(`${date}T12:00:00`).getDay() !== WEEKDAY_INDEX[usual.wday]);
}

/** 休み（長期休み・休校日）。course_code が null なら全コース */
type BreakRow = { name: string; course_code: string | null; start_date: string; end_date: string };

/** その日が入っている休みのうち、その対象（コース）に当てはまるもの。休みの日は、いつもの授業はない */
function breakFor(breaks: BreakRow[], date: string, courseCode: string): BreakRow | undefined {
  return breaks.find((b) => b.start_date <= date && date <= b.end_date && (b.course_code == null || b.course_code === courseCode));
}

/** 登録される内容の説明（例: 休講（2限）） */
function planLabel(kind: Kind, periods: number[] | null): string {
  const ps = periods?.length ? `（${[...periods].sort((a, b) => a - b).join('・')}限）` : '';
  if (kind === 'cancel') return periods ? `休講${ps}` : '休講（この日の全時限）';
  if (kind === 'extra') return `補講・振替${ps}`;
  return '時刻・教室・時限の変更';
}

/** その曜日の、今日以降でいちばん近い日（YYYY-MM-DD） */
function nextDateOf(wday: Weekday | null, today: string): string {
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
function usualTimeOf(usual: Usual | null, p: number, plain = false): { start: string; end: string } {
  const own = plain ? undefined : usual?.times[p];
  if (own) return own;
  const base = periodTime(p);
  return base ? { start: hhmm(base.start), end: hhmm(base.end) } : { start: '', end: '' };
}

/** その時限のいつもの教室（既定値にない時限なら、コース全体の教室） */
const usualRoomOf = (usual: Usual | null, p: number) => usual?.rooms[p] ?? usual?.classroom ?? '';

const inputClass = 'h-9 bg-surface border border-line-strong rounded-md px-2.5 text-sm text-fg';

export default function AdminClassExceptions({ onChanged }: { onChanged?: () => void }) {
  const [courses, setCourses] = useState<LmsCourse[]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [extraRows, setExtraRows] = useState<ExtraRow[]>([]);
  const [courseOptions, setCourseOptions] = useState<{ code: string; name: string }[]>([]);
  const [courseDefaults, setCourseDefaults] = useState<CourseDefault[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  // 休み（長期休み・休校日）。休みの日は、いつもの曜日でも、いつもの授業はない（選んだ時限が補講になる）
  const [breaks, setBreaks] = useState<BreakRow[]>([]);
  const today = toYmd(nowInJst());

  /** その日に、いつもの授業がないか（いつもの曜日でない日・休みの日） */
  const noUsualClass = (u: Usual | null, date: string, courseCode: string) => offDayOf(u, date) || !!breakFor(breaks, date, courseCode);
  /** その日の授業の時限（入れ始め）: いつもの授業がある日ならいつもの時限すべて、ない日は何も選ばない（足す時限を選ぶ） */
  const startPeriodsOf = (u: Usual | null, date: string, courseCode: string) => (noUsualClass(u, date, courseCode) ? [] : [...(u?.periods ?? [])]);

  /** 今日以降にかかる休み */
  const loadBreaks = useCallback(async (): Promise<BreakRow[]> => {
    const { data, error } = await supabase.from('class_events').select('name, course_code, start_date, end_date').eq('kind', 'break').gte('end_date', today);
    if (error) toast.error(`休みを読めませんでした: ${dbErrorText(error)}`);
    return (data ?? []) as BreakRow[];
  }, [today]);

  const load = useCallback(async () => {
    const [c, r, o, d, x, b] = await Promise.all([
      supabase.rpc('admin_list_lms_courses'),
      // 今日以降のもの（過ぎたものは出さない）
      supabase.from('class_events')
        .select('id, course_id, course_code, date:start_date, kind, periods, period_times, classroom, note')
        .neq('kind', 'break').not('course_id', 'is', null)
        .gte('start_date', today)
        .order('start_date').order('course_id'),
      fetchCourseOptions(),
      supabase.from('lms_course_defaults').select('course_id, course_code, wday, periods, classroom, period_times, start_time, end_time, not_a_class'),
      // 臨時授業（LMS にない授業）も今日以降のもの
      supabase.from('class_events')
        .select('id, name, course_code, date:start_date, periods, period_times, classroom, note')
        .eq('kind', 'extra').is('course_id', null)
        .gte('start_date', today)
        .order('start_date'),
      loadBreaks(),
    ]);
    setBreaks(b);
    if (x.error) toast.error(`臨時授業を読めませんでした: ${dbErrorText(x.error)}`);
    setExtraRows((x.data ?? []) as ExtraRow[]);
    if (c.error) toast.error(`コースの一覧を読めませんでした: ${dbErrorText(c.error)}`);
    setCourseDefaults((d.data ?? []) as CourseDefault[]);
    if (r.error) toast.error(`授業の変更を読めませんでした: ${dbErrorText(r.error)}`);
    setCourses(((c.data ?? []) as LmsCourse[]).sort((a, b) => a.name.localeCompare(b.name, 'ja')));
    setRows((r.data ?? []) as Row[]);
    setCourseOptions(o);
  }, [today, loadBreaks]);

  useEffect(() => { load(); }, [load]);
  // 入力を始めるたびに休みを読み直す（同じ画面の「休み」で足した休みも、すぐ当てはめる）
  const editing = !!draft;
  useEffect(() => {
    if (editing) loadBreaks().then(setBreaks);
  }, [editing, loadBreaks]);

  const courseName = (id: number) => courses.find((c) => c.course_id === id)?.name ?? `コース ${id}`;
  const targetName = (code: string | null) => (code ? courseOptions.find((o) => o.code === code)?.name ?? code : '');

  // 臨時授業（LMS にない授業）を登録・編集しているか
  const isTemp = draft?.courseId === TEMP;
  // 選んだ授業のいつもの授業（対象のコースの既定値も含めて）。臨時授業にはない
  const usual = useMemo(
    () => (draft ? usualOf(courses.find((c) => String(c.course_id) === draft.courseId), courseDefaults, draft.courseCode) : null),
    [draft, courses, courseDefaults],
  );
  // 選んだ日が休みか・いつもの曜日でないか（どちらも、いつもの授業はない日。その日の授業はすべて補講・振替になる）
  const draftBreak = draft && !isTemp ? breakFor(breaks, draft.date, draft.courseCode) : undefined;
  const offDay = !!draft && !isTemp && (offDayOf(usual, draft.date) || !!draftBreak);
  // 時刻を比べる元: いつもの曜日ならいつもの時刻（休みの日も）、ほかの曜日・臨時授業なら時限の本来の時刻
  const plain = isTemp || (!!draft && offDayOf(usual, draft.date));
  const selected = draft ? [...draft.periods].sort((a, b) => a - b) : [];
  const timeChanged = (p: number, key: 'start' | 'end') => !!draft && (draft.times[p]?.[key] ?? '') !== usualTimeOf(usual, p, plain)[key];
  const roomChanged = (p: number) => !!draft && (draft.rooms[p] ?? usualRoomOf(usual, p)).trim() !== usualRoomOf(usual, p);
  const changedAt = (p: number) => timeChanged(p, 'start') || timeChanged(p, 'end') || roomChanged(p);

  // 入れた内容から決まる登録（種類と時限）。決め方は src/lib/classChangePlan.ts
  const plan = useMemo(
    () => (!draft || isTemp ? null : planOf({ usualPeriods: usual?.periods ?? [], selected, offDay, changedAt })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, usual, isTemp, offDay],
  );

  // 入力の確認（足りないものがあれば、その理由）
  const problem = useMemo(() => {
    if (!draft) return null;
    if (!draft.courseId) return '授業を選んでください';
    if (draft.courseId === TEMP && !draft.name.trim()) return '授業名を入れてください';
    if (!draft.date) return '日付を選んでください';
    const bad = selected.find((p) => { const t = draft.times[p]; return t?.start && t?.end && t.start >= t.end; });
    if (bad) return `${bad}限: 終了は開始より後にしてください`;
    if (isTemp || offDay) return selected.length === 0 ? '時限を選んでください' : null;
    if (!plan) return selected.length === 0 ? '時限を選んでください' : '既定値から、時限・時刻・教室のどれかを変えてください（時限をすべて外すと休講になります）';
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, usual, plan]);

  /** 臨時授業（LMS にない授業）を、授業なしの補講として保存する。授業の変更から切り替えて編集したときは、その登録を書き換える */
  const saveTemp = async (d: Draft) => {
    // 時刻: 本来の時刻と違うところだけ。教室: 入れた時限だけ（臨時授業にはいつもの教室がない）
    const times: PeriodTimes = {};
    for (const p of selected) {
      const t: { start?: string; end?: string; room?: string } = {};
      if (timeChanged(p, 'start') && d.times[p]?.start) t.start = d.times[p].start;
      if (timeChanged(p, 'end') && d.times[p]?.end) t.end = d.times[p].end;
      if (d.rooms[p]?.trim()) t.room = d.rooms[p].trim();
      if (t.start || t.end || t.room) times[String(p)] = t;
    }
    const row = {
      kind: 'extra',
      course_id: null,
      name: d.name.trim(),
      course_code: d.courseCode || null,
      start_date: d.date,
      end_date: d.date,
      periods: selected,
      period_times: Object.keys(times).length ? times : null,
      classroom: null,
      note: d.note.trim() || null,
    };
    setSaving(true);
    // 授業の変更から臨時授業に切り替えて編集したときも、同じ登録を書き換える（同じ表なので）
    const { error } = d.id != null
      ? await supabase.from('class_events').update(row).eq('id', d.id)
      : await supabase.from('class_events').insert(row);
    setSaving(false);
    if (error) {
      toast.error(`登録できませんでした: ${dbErrorText(error)}`);
      return;
    }
    setDraft(null);
    await load();
    onChanged?.();
  };

  const save = async () => {
    if (!draft || problem) return;
    if (draft.courseId === TEMP) return saveTemp(draft);
    if (!plan) return;
    // 臨時授業を、LMS の授業の変更に切り替えて編集したとき: 授業の変更として新しく登録し、元の臨時授業を消す
    const fromTemp = draft.id != null && draft.source === 'extra' ? draft.id : null;
    // 編集中の授業の変更（臨時授業から切り替えたときは、新しく登録する）
    const editingId = fromTemp != null ? undefined : draft.id;
    const courseId = Number(draft.courseId);
    const code = draft.courseCode || null;
    // 1 つの授業・1 日・1 対象につき 1 件。編集中ならその登録を、新しく登録するときは同じ授業・日の登録があれば置き換える
    const existing = editingId != null
      ? rows?.find((r) => r.id === editingId)
      : rows?.find((r) => r.course_id === courseId && (r.course_code ?? null) === code && r.date === draft.date);
    // 編集で授業・日・対象を変えて、ほかの登録と重なるとき
    const clash = editingId != null && rows?.find((r) => r.id !== editingId && r.course_id === courseId && (r.course_code ?? null) === code && r.date === draft.date);
    if (clash) {
      toast.error(`${dateLabel(draft.date)} の${courseName(courseId)}には、ほかの変更が登録されています。先にそちらを削除してください。`);
      return;
    }
    if (existing && editingId == null && !window.confirm(`${dateLabel(draft.date)} の${courseName(courseId)}には、すでに変更（${KIND_LABEL[existing.kind]}）が登録されています。置き換えますか？`)) return;
    setSaving(true);
    // 時限: 休講は休む時限（空ならその日の全時限）、補講は足す時限、変更はその日の時限（空なら既定値どおり）
    const periods = plan.periods;
    // 時刻・教室: 既定値（ほかの曜日は本来の時刻）と違う時限の、違うところだけ。教室も時限ごとに持つ
    const times: PeriodTimes = {};
    if (plan.kind !== 'cancel') {
      for (const p of plan.periods ?? selected) {
        const t: { start?: string; end?: string; room?: string } = {};
        if (timeChanged(p, 'start') && draft.times[p]?.start) t.start = draft.times[p].start;
        if (timeChanged(p, 'end') && draft.times[p]?.end) t.end = draft.times[p].end;
        if (roomChanged(p) && draft.rooms[p]?.trim()) t.room = draft.rooms[p].trim();
        if (t.start || t.end || t.room) times[String(p)] = t;
      }
    }
    const row = {
      course_id: courseId,
      name: null,
      course_code: code,
      start_date: draft.date,
      end_date: draft.date,
      kind: plan.kind,
      periods,
      period_times: Object.keys(times).length ? times : null,
      // 教室は時限ごと（period_times の room）に入れるので、全体の教室は使わない
      classroom: null,
      note: draft.note.trim() || null,
    };
    // 臨時授業から切り替えたときは、その登録を書き換える（同じ授業・日の登録があれば、そちらを書き換えて臨時授業を消す）
    const target = existing?.id ?? fromTemp;
    const { error } = target != null
      ? await supabase.from('class_events').update(row).eq('id', target)
      : await supabase.from('class_events').insert(row);
    setSaving(false);
    if (error) {
      toast.error(`登録できませんでした: ${dbErrorText(error)}`);
      return;
    }
    if (fromTemp != null && existing) await supabase.from('class_events').delete().eq('id', fromTemp);
    setDraft(null);
    await load();
    onChanged?.();
  };

  const removeTemp = async (row: ExtraRow) => {
    if (!window.confirm(`${dateLabel(row.date)} の臨時授業「${row.name}」を削除しますか？`)) return;
    const { error } = await supabase.from('class_events').delete().eq('id', row.id);
    if (error) {
      toast.error(`削除できませんでした: ${dbErrorText(error)}`);
      return;
    }
    await load();
    onChanged?.();
  };

  const remove = async (row: Row) => {
    if (!window.confirm(`${dateLabel(row.date)} ${courseName(row.course_id)} の${KIND_LABEL[row.kind]}を削除しますか？`)) return;
    const { error } = await supabase.from('class_events').delete().eq('id', row.id);
    if (error) {
      toast.error(`削除できませんでした: ${dbErrorText(error)}`);
      return;
    }
    await load();
    onChanged?.();
  };

  if (rows === null) return <p className="text-sm text-fg-muted">読み込み中...</p>;

  /**
   * 入力を変える。授業・対象・種類が変わったら、いつもの授業の時限・時刻・教室を入れ直す（そこから変えてもらう）。
   * 授業を選び直したときは、日付をその授業のいつもの曜日のいちばん近い日にする
   */
  const changeDraft = (patch: Partial<Draft>, courseChanged = false) => {
    setDraft((d) => {
      if (!d) return d;
      let next = { ...d, ...patch };
      const temp = next.courseId === TEMP;
      const u = temp ? null : usualOf(courses.find((c) => String(c.course_id) === next.courseId), courseDefaults, next.courseCode);
      // 授業を選び直したら、日付をその授業のいつもの曜日のいちばん近い日にする（臨時授業は日付を変えない）
      if (courseChanged && !temp) next = { ...next, date: nextDateOf(u?.wday ?? null, today) };
      // 授業・対象を選び直したとき、日付がいつもの曜日とそうでない日のあいだで変わったときは、時限を入れ直す
      const flipped = 'date' in patch && !temp && noUsualClass(u, d.date, d.courseCode) !== noUsualClass(u, next.date, next.courseCode);
      if (courseChanged || 'courseCode' in patch || flipped) {
        const periods = temp ? [] : startPeriodsOf(u, next.date, next.courseCode);
        const plainTimes = temp || offDayOf(u, next.date);
        next = {
          ...next,
          periods,
          times: Object.fromEntries(periods.map((p) => [p, usualTimeOf(u, p, plainTimes)])),
          rooms: Object.fromEntries(periods.map((p) => [p, usualRoomOf(u, p)])),
        };
      }
      return next;
    });
  };

  /** 登録済みの変更を編集する（登録した内容を、既定値に重ねてフォームに入れる） */
  const startEdit = (r: Row) => {
    const u = usualOf(courses.find((c) => c.course_id === r.course_id), courseDefaults, r.course_code ?? '');
    const off = noUsualClass(u, r.date, r.course_code ?? '');
    const usualPeriods = u?.periods ?? [];
    // 登録した内容を「その日の授業の時限」に直す（休講は外した時限を除く・補講はいつもの時限に足す）
    const dayPeriods = r.kind === 'cancel'
      ? (r.periods ? usualPeriods.filter((p) => !r.periods!.includes(p)) : [])
      : r.kind === 'extra'
        ? (off ? r.periods ?? [] : [...new Set([...usualPeriods, ...(r.periods ?? [])])])
        : r.periods ?? usualPeriods;
    const periods = [...dayPeriods].sort((a, b) => a - b);
    setDraft({
      id: r.id,
      source: 'exception',
      name: '',
      courseId: String(r.course_id),
      courseCode: r.course_code ?? '',
      date: r.date,
      periods,
      times: Object.fromEntries(periods.map((p) => {
        const base = usualTimeOf(u, p, off);
        const own = r.period_times?.[String(p)];
        return [p, { start: own?.start || base.start, end: own?.end || base.end }];
      })),
      // 時限ごとの教室 > 以前の形（変更全体の教室）> いつもの教室
      rooms: Object.fromEntries(periods.map((p) => [p, r.period_times?.[String(p)]?.room || r.classroom || usualRoomOf(u, p)])),
      note: r.note ?? '',
    });
    requestAnimationFrame(() => document.getElementById('ex-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  /** 登録済みの臨時授業を編集する */
  const startEditTemp = (r: ExtraRow) => {
    const periods = [...r.periods].sort((a, b) => a - b);
    setDraft({
      id: r.id,
      source: 'extra',
      name: r.name,
      courseId: TEMP,
      courseCode: r.course_code ?? '',
      date: r.date,
      periods,
      times: Object.fromEntries(periods.map((p) => {
        const base = usualTimeOf(null, p, true);
        const own = r.period_times?.[String(p)];
        return [p, { start: own?.start || base.start, end: own?.end || base.end }];
      })),
      rooms: Object.fromEntries(periods.map((p) => [p, r.period_times?.[String(p)]?.room || r.classroom || ''])),
      note: r.note ?? '',
    });
    requestAnimationFrame(() => document.getElementById('ex-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  /** 時限のボタン: 選ぶと、その時限のいつもの時刻を入れる */
  const togglePeriod = (p: number) => {
    setDraft((d) => {
      if (!d) return d;
      const on = d.periods.includes(p);
      return {
        ...d,
        periods: on ? d.periods.filter((x) => x !== p) : [...d.periods, p],
        times: on ? d.times : { ...d.times, [p]: d.times[p] ?? usualTimeOf(usual, p, plain) },
        rooms: on ? d.rooms : { ...d.rooms, [p]: d.rooms[p] ?? usualRoomOf(usual, p) },
      };
    });
  };
  const setRoom = (p: number, value: string) => setDraft((d) => (d ? { ...d, rooms: { ...d.rooms, [p]: value } } : d));
  const setTime = (p: number, key: 'start' | 'end', value: string) =>
    setDraft((d) => (d ? { ...d, times: { ...d.times, [p]: { ...(d.times[p] ?? usualTimeOf(usual, p, plain)), [key]: value } } } : d));

  return (
    <div className="space-y-3">
      {/* 登録済み（今日以降） */}
      {rows.length === 0 && extraRows.length === 0 ? (
        <p className="text-sm text-fg-muted">これからの授業の変更はありません。</p>
      ) : (
        <ul className="divide-y divide-line border border-line rounded-lg">
          {/* 授業の変更と臨時授業を、日付の順に 1 つの一覧にする */}
          {[...rows.map((r) => ({ date: r.date, ex: r, temp: undefined })), ...extraRows.map((r) => ({ date: r.date, ex: undefined, temp: r }))]
            .sort((a, b) => a.date.localeCompare(b.date))
            .map(({ ex: r, temp }) => {
            if (temp) {
              return (
                <li key={`t${temp.id}`} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0 text-sm">
                    <p className="flex items-center gap-2">
                      <span className={`flex-shrink-0 inline-flex items-center h-5 px-2 rounded-full border text-xs font-bold ${TEMP_CLASS}`}><span className="pill-text">臨時</span></span>
                      <span className="font-semibold text-fg truncate">{temp.name}</span>
                    </p>
                    <p className="mt-1 text-fg-muted">
                      <span className="font-semibold text-fg tabular-nums">{dateLabel(temp.date)}</span>
                      {[
                        `${[...temp.periods].sort((a, b) => a - b).join('・')}限`,
                        Object.values(temp.period_times ?? {}).some((t) => t.start || t.end) && `時刻 ${Object.entries(temp.period_times ?? {})
                          .filter(([, t]) => t.start || t.end)
                          .sort(([a], [b]) => Number(a) - Number(b))
                          .map(([p, t]) => `${p}限 ${t.start ?? ''}〜${t.end ?? ''}`).join('・')}`,
                        Object.values(temp.period_times ?? {}).some((t) => t.room) && `教室 ${Object.entries(temp.period_times ?? {})
                          .filter(([, t]) => t.room)
                          .sort(([a], [b]) => Number(a) - Number(b))
                          .map(([p, t]) => `${p}限 ${t.room}`).join('・')}`,
                        temp.classroom && `教室 ${temp.classroom}`,
                        targetName(temp.course_code) && `対象 ${targetName(temp.course_code)}`,
                        temp.note,
                      ].filter(Boolean).map((t) => <span key={String(t)}><span className="mx-1.5 text-fg-subtle">·</span>{t}</span>)}
                    </p>
                  </div>
                  <span className="flex-shrink-0 flex items-center gap-1">
                    <button type="button" aria-label="編集" onClick={() => startEditTemp(temp)} className="p-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-surface-3"><FiEdit2 size={14} /></button>
                    <button type="button" aria-label="削除" onClick={() => removeTemp(temp)} className="p-1.5 rounded-md text-down hover:bg-down-soft"><FiTrash2 size={14} /></button>
                  </span>
                </li>
              );
            }
            if (!r) return null;
            // 時限: 登録した時限、なければ既定値の時限（実際の時限を出す）
            const ps = r.periods?.length ? r.periods : usualOf(courses.find((c) => c.course_id === r.course_id), courseDefaults, r.course_code ?? '')?.periods ?? [];
            return (
              <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0 text-sm">
                  {/* 1 行目: 種類のしるしと授業名 */}
                  <p className="flex items-center gap-2">
                    <span className={`flex-shrink-0 inline-flex items-center h-5 px-2 rounded-full border text-xs font-bold ${KIND_CLASS[r.kind]}`}><span className="pill-text">{KIND_LABEL[r.kind]}</span></span>
                    <span className="font-semibold text-fg truncate">{courseName(r.course_id)}</span>
                  </p>
                  {/* 2 行目: 日付・時限・時刻・教室・対象・メモ */}
                  <p className="mt-1 text-fg-muted">
                    <span className="font-semibold text-fg tabular-nums">{dateLabel(r.date)}</span>
                    {[
                      ps.length > 0 && `${[...ps].sort((a, b) => a - b).join('・')}限`,
                      Object.values(r.period_times ?? {}).some((t) => t.start || t.end) && `時刻 ${Object.entries(r.period_times ?? {})
                        .filter(([, t]) => t.start || t.end)
                        .sort(([a], [b]) => Number(a) - Number(b))
                        .map(([p, t]) => `${p}限 ${t.start ?? ''}〜${t.end ?? ''}`).join('・')}`,
                      Object.values(r.period_times ?? {}).some((t) => t.room) && `教室 ${Object.entries(r.period_times ?? {})
                        .filter(([, t]) => t.room)
                        .sort(([a], [b]) => Number(a) - Number(b))
                        .map(([p, t]) => `${p}限 ${t.room}`).join('・')}`,
                      r.classroom && `教室 ${r.classroom}`,
                      targetName(r.course_code) && `対象 ${targetName(r.course_code)}`,
                      r.note,
                    ].filter(Boolean).map((t) => <span key={String(t)}><span className="mx-1.5 text-fg-subtle">·</span>{t}</span>)}
                  </p>
                </div>
                <span className="flex-shrink-0 flex items-center gap-1">
                  <button type="button" aria-label="編集" onClick={() => startEdit(r)} className="p-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-surface-3"><FiEdit2 size={14} /></button>
                  <button type="button" aria-label="削除" onClick={() => remove(r)} className="p-1.5 rounded-md text-down hover:bg-down-soft"><FiTrash2 size={14} /></button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {/* 追加 */}
      {!draft ? (
        <button type="button" onClick={() => setDraft({ ...emptyDraft(), date: today })} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors">
          <FiPlus size={14} aria-hidden="true" />
          <span className="pill-text text-sm font-bold">授業の変更を登録</span>
        </button>
      ) : (
        <div id="ex-form" className="scroll-mt-20 rounded-lg bg-surface-2 px-4 py-3 space-y-3">
          {draft.id != null && <p className="text-sm font-bold text-fg">{draft.source === 'extra' ? '臨時授業を編集' : '変更を編集'}</p>}
          {/* 1. 授業（選ぶと、いつもの授業の内容が下の欄に入る） */}
          <div>
            <label htmlFor="ex-course" className="block text-sm font-semibold text-fg mb-1">授業</label>
            <select id="ex-course" value={draft.courseId} onChange={(e) => changeDraft({ courseId: e.target.value }, true)} className={`${inputClass} w-full max-w-md`}>
              <option value="">選んでください</option>
              <option value={TEMP}>LMS にない授業（臨時授業）</option>
              {/* 授業ではない名目上のコースは選べない */}
              {courses
                .filter((c) => !courseDefaults.some((d) => d.course_id === c.course_id && d.course_code === null && d.not_a_class))
                .map((c) => <option key={c.course_id} value={c.course_id}>{c.name}</option>)}
            </select>
          </div>

          {/* 臨時授業: 授業名（LMS にないので名前を入れる） */}
          {isTemp && (
            <div>
              <label htmlFor="ex-name" className="block text-sm font-semibold text-fg mb-1">授業名</label>
              <input id="ex-name" value={draft.name} maxLength={100} onChange={(e) => changeDraft({ name: e.target.value })} placeholder="例: 臨時ゼミ" className={`${inputClass} w-full max-w-md`} />
              <p className="mt-1 text-xs text-fg-subtle">対象の学生の時間割・授業前の通知・カレンダー連携に「臨時」として出ます。</p>
            </div>
          )}

          {draft.courseId && (
            <>
              {/* いつもの授業（時間割として決まっているもの。ここから変える）。臨時授業にはない */}
              {!isTemp && (
              <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm">
                <p className="font-semibold text-fg">
                  既定値：
                  {usual?.wday ? `${WEEKDAY_LABELS[usual.wday]}曜 ` : '曜日未設定 '}
                  {usual?.periods.length ? `${usual.periods.join('・')}限` : '時限未設定'}
                  {/* 教室が時限ごとに違うときは、下の時限ごとの行に出す */}
                  {usual && new Set(usual.periods.map((p) => usualRoomOf(usual, p))).size <= 1 && (
                    <span className="ml-2 font-normal text-fg-muted">教室 {usual.classroom || usualRoomOf(usual, usual.periods[0]) || '未設定'}</span>
                  )}
                </p>
                {!!usual?.periods.length && (
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-fg-muted tabular-nums">
                    {usual.periods.map((p) => {
                      const t = usual.times[p];
                      const base = periodTime(p);
                      const shifted = base && t && (t.start !== hhmm(base.start) || t.end !== hhmm(base.end));
                      return (
                        <span key={p} className="whitespace-nowrap">
                          {p}限 <span className={shifted ? 'text-warn font-semibold' : ''}>{t?.start}〜{t?.end}</span>
                          {new Set(usual.periods.map((x) => usualRoomOf(usual, x))).size > 1 && <span className="ml-1">{usualRoomOf(usual, p) || '教室未設定'}</span>}
                        </span>
                      );
                    })}
                  </p>
                )}
              </div>

              )}

              {/* 2. 日付・対象（種類は選ばない。入れた内容から決まる） */}
              <div className="flex flex-wrap gap-4">
                <div>
                  <label htmlFor="ex-date" className="block text-sm font-semibold text-fg mb-1">日付</label>
                  <input id="ex-date" type="date" value={draft.date} onChange={(e) => changeDraft({ date: e.target.value })} className={`${inputClass} tabular-nums`} />
                  {draft.date && <p className="mt-1 text-xs text-fg-muted">{dateLabel(draft.date)}</p>}
                </div>
                <div>
                  <label htmlFor="ex-target" className="block text-sm font-semibold text-fg mb-1">対象</label>
                  <select id="ex-target" value={draft.courseCode} onChange={(e) => changeDraft({ courseCode: e.target.value })} className={inputClass}>
                    <option value="">全コース共通</option>
                    {courseOptions.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
                  </select>
                </div>
              </div>
              {draftBreak ? (
                <p className="text-xs text-warn font-semibold">この日は休み（{draftBreak.name}）です（いつもの授業はない日です）。選んだ時限が補講になります。</p>
              ) : offDay && usual?.wday && (
                <p className="text-xs text-warn font-semibold">この日は{WEEKDAY_LABELS[usual.wday]}曜ではありません（既定値では授業がない日です）。選んだ時限が補講・振替になります。</p>
              )}

              {/* 3. その日の授業の時限（コースの既定値と同じボタン）。いつもの曜日なら、いつもの時限が選ばれた状態から */}
              <fieldset>
                <legend className="text-sm font-semibold text-fg mb-1">{isTemp ? '時限' : 'この日の授業の時限'}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5, 6].map((p) => {
                    const on = draft.periods.includes(p);
                    const isUsual = !!usual?.periods.includes(p);
                    return (
                      <button key={p} type="button" aria-pressed={on} onClick={() => togglePeriod(p)}
                        title={isUsual ? '既定値の時限' : undefined}
                        className={`w-10 h-9 rounded-md border text-sm font-bold transition-colors ${on ? 'bg-accent-soft border-accent text-accent' : 'bg-surface border-line text-fg-muted hover:text-fg'} ${isUsual && !on ? 'border-dashed border-accent/50' : ''}`}>
                        {p}
                      </button>
                    );
                  })}
                </div>
                {!isTemp && !offDay && <p className="mt-1 text-xs text-fg-subtle">既定値の時限が選ばれています。すべて外すと休講、一部を外すとその時限だけ休講、足すと補講になります。時限を動かすときは、元の時限を外して新しい時限を選んでください（例: 2 限 → 4 限）。</p>}
              </fieldset>

              {/* 4. 時刻（時限ごと。いつもの時刻が入っている）と教室。変えたところだけ登録する */}
              {selected.length > 0 && (
                <fieldset>
                  <legend className="text-sm font-semibold text-fg mb-1">時刻・教室</legend>
                  <div className="space-y-1.5">
                    {selected.map((p) => {
                      const t = draft.times[p] ?? usualTimeOf(usual, p, plain);
                      const u = usualTimeOf(usual, p, plain);
                      return (
                        // 1 行目: 時限と時刻、2 行目: 教室（時限ごと）と既定値
                        <div key={p} className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="w-9 flex-shrink-0 text-sm font-bold text-accent">{p}限</span>
                            <input type="time" aria-label={`${p}限の開始`} value={t.start} onChange={(e) => setTime(p, 'start', e.target.value)} className={`w-[6.5rem] min-w-0 ${inputClass} tabular-nums ${timeChanged(p, 'start') ? '!border-warn !bg-warn-soft' : ''}`} />
                            <span className="text-fg-muted">〜</span>
                            <input type="time" aria-label={`${p}限の終了`} value={t.end} onChange={(e) => setTime(p, 'end', e.target.value)} className={`w-[6.5rem] min-w-0 ${inputClass} tabular-nums ${timeChanged(p, 'end') ? '!border-warn !bg-warn-soft' : ''}`} />
                          </div>
                          <div className="flex items-center gap-1.5 pl-[2.625rem]">
                            <span className="text-xs text-fg-muted">教室</span>
                            <input aria-label={`${p}限の教室`} value={draft.rooms[p] ?? usualRoomOf(usual, p)} maxLength={50} onChange={(e) => setRoom(p, e.target.value)} placeholder="教室" className={`w-20 !h-8 ${inputClass} ${roomChanged(p) ? '!border-warn !bg-warn-soft' : ''}`} />
                            <span className="ml-1 text-xs text-fg-subtle tabular-nums">{usual?.times[p] ? '既定' : '本来'} {u.start}〜{u.end}・{usualRoomOf(usual, p) || '教室未設定'}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              )}
              {!isTemp && <p className="text-xs text-fg-subtle">既定値と違う欄は黄色になります。登録されるのは、既定値と違うところだけです。</p>}

              <div>
                <label htmlFor="ex-note" className="block text-sm font-semibold text-fg mb-1">メモ（任意。時間割に出ます）</label>
                <input id="ex-note" value={draft.note} maxLength={200} onChange={(e) => changeDraft({ note: e.target.value })} placeholder="例: 第5回の振替" className={`${inputClass} w-full`} />
              </div>
            </>
          )}
          {/* 入れた内容から決まった種類（間違いに気づけるように） */}
          {!problem && (plan || isTemp) && (
            <p className="text-sm text-fg">
              この内容は<span className="font-bold">「{isTemp ? '臨時授業' : planLabel(plan!.kind, plan!.periods)}」</span>として登録されます
            </p>
          )}
          {problem && <p role="alert" className="text-xs text-down font-semibold">{problem}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDraft(null)} className="h-9 px-4 rounded-md text-fg-muted hover:bg-surface-3"><span className="text-sm font-bold">やめる</span></button>
            <button type="button" onClick={save} disabled={!!problem || saving} className="h-9 px-5 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent disabled:opacity-50"><span className="text-sm font-bold">{saving ? '保存中...' : draft.id != null ? '保存' : '登録'}</span></button>
          </div>
        </div>
      )}
    </div>
  );
}
