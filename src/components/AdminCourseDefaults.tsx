/* src/components/AdminCourseDefaults.tsx
 * 設定の「コースの既定値（管理者）」。管理者だけに出す。
 * 誰かの時間割に出てくる LMS のコースごとに、曜日・時限・時刻・教室・担当の先生の既定値を決める（lms_course_defaults）。
 * 時刻は、本来の時限とずれている授業だけ入れる（時間割・授業前の通知・カレンダー連携がその時刻に合う）。
 * 対象は「全コース共通」か、特定のコース（IA・IS など）のユーザーだけ。
 * 時間割に使う値の優先順: 本人の設定 > コース別の既定値 > 全コース共通の既定値 > LMS のコース名から読み取った値。
 */
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { ATTEND_CLOSE_DEFAULT, ATTEND_OPEN_DEFAULT } from '../../supabase/functions/_shared/reminders';
import { deleteWithUndo } from '../lib/undoableDelete';
import { toast } from 'sonner';
import { FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi';
import { supabase } from '../lib/supabaseClient';
import { WEEKDAYS, formatHm, parseAttendOffset, periodTime, type Weekday } from '../lib/schedule';
import { courseLabel, fetchCourseOptions } from '../lib/courses';
import { useLang, useT, weekdayShort, type Dict, type Lang } from '../i18n';

type LmsCourse = { course_id: number; name: string; fullname: string; wday: Weekday | null; periods: number[] | null; users: number };
/** 時限ごとの時刻（'HH:MM'。空なら時限の本来の時刻）。ずれている時限だけ入れる */
type PeriodTimes = Record<string, { start?: string; end?: string; room?: string }>;
type Default = {
  id: number; course_id: number; course_code: string | null; wday: Weekday | null; periods: number[] | null;
  classroom: string | null; teacher: string | null;
  period_times: PeriodTimes | null;
  /** 授業ではない名目上のコース（時間割に出さない） */
  not_a_class: boolean;
  /** 以前の形（最初の時限の開始・最後の時限の終了）。読み込んだときに period_times に移す */
  start_time: string | null; end_time: string | null;
  /** 出席の受付の始まり・終わり（授業の開始から何分。前はマイナス）。null なら既定（5 分前〜5 分後） */
  attend_open: number | null; attend_close: number | null;
};
/** attendOpen・attendClose は入力のまま（空なら既定） */
type Draft = { id?: number; course_code: string | null; wday: Weekday | null; periods: number[]; classroom: string; teacher: string; times: PeriodTimes; notAClass: boolean; attendOpen: string; attendClose: string };

/** 受付の分の入力の誤り（なければ null） */
function attendOffsetError(open: string, close: string, tr: Dict): string | null {
  const o = parseAttendOffset(open);
  const c = parseAttendOffset(close);
  if ((o !== null && (Number.isNaN(o) || o < -60 || o > 120)) || (c !== null && (Number.isNaN(c) || c < -60 || c > 120))) return tr.courseDefaults.attendRange;
  if ((o ?? ATTEND_OPEN_DEFAULT) >= (c ?? ATTEND_CLOSE_DEFAULT)) return tr.courseDefaults.attendOrder;
  return null;
}

/** 一覧に出す受付の時刻（例: 「出席の受付 開始10分前〜開始5分後」）。既定のままなら空 */
function attendText(d: Default, tr: Dict): string {
  if (d.attend_open == null && d.attend_close == null) return '';
  return tr.courseDefaults.attendIs(tr.courseDefaults.attendOffset(d.attend_open ?? ATTEND_OPEN_DEFAULT), tr.courseDefaults.attendOffset(d.attend_close ?? ATTEND_CLOSE_DEFAULT));
}

/** 'HH:MM:SS' → 'HH:MM' */
const hm = (v: string | null | undefined) => (v ? v.slice(0, 5) : '');

/** 既定値の時刻を、時限ごとの形にそろえる（以前の形の開始・終了は、最初・最後の時限に当てはめる） */
function timesOf(d: Default, periods: number[]): PeriodTimes {
  const times: PeriodTimes = { ...(d.period_times ?? {}) };
  const sorted = [...periods].sort((a, b) => a - b);
  if (sorted.length) {
    const first = String(sorted[0]);
    const last = String(sorted[sorted.length - 1]);
    if (d.start_time && !times[first]?.start) times[first] = { ...times[first], start: hm(d.start_time) };
    if (d.end_time && !times[last]?.end) times[last] = { ...times[last], end: hm(d.end_time) };
  }
  return times;
}

/** 一覧に出す時刻の要約（例: 「1限 9:00〜10:30・2限 10:40〜」） */
function timesText(times: PeriodTimes | null | undefined, tr: Dict): string {
  const entries = Object.entries(times ?? {})
    .filter(([, t]) => t?.start || t?.end)
    .sort(([a], [b]) => Number(a) - Number(b));
  return entries.map(([p, t]) => `${tr.admin.periodN(p)} ${tr.admin.range(t.start ?? '', t.end ?? '')}`).join(tr.admin.sep);
}

/** 一覧に出す、時限ごとの教室の要約（例: 「1限 353・2限 361」） */
function roomsText(times: PeriodTimes | null | undefined, tr: Dict): string {
  return Object.entries(times ?? {})
    .filter(([, t]) => t?.room)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([p, t]) => `${tr.admin.periodN(p)} ${t.room}`).join(tr.admin.sep);
}

/** 曜日と時限（例: 月曜 1・2限 / Mon P1,2） */
const slotText = (wday: Weekday | null, periods: number[] | null, tr: Dict, lang: Lang) => {
  const wd = wday ? tr.admin.weekday(weekdayShort(lang, WEEKDAYS.indexOf(wday) + 1)) : '';
  const ps = periods?.length ? tr.admin.periods(periods.join(lang === 'en' ? ',' : '・')) : '';
  return [wd, ps].filter(Boolean).join(' ');
};

export default function AdminCourseDefaults({ onChanged }: { onChanged?: () => void }) {
  const tr = useT();
  const lang = useLang();
  const [courses, setCourses] = useState<LmsCourse[] | null>(null);
  const [defaults, setDefaults] = useState<Default[]>([]);
  const [courseOptions, setCourseOptions] = useState<{ code: string; name: string }[]>([]);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ courseId: number; draft: Draft } | null>(null);

  const load = useCallback(async () => {
    const [c, d, o] = await Promise.all([
      supabase.rpc('admin_list_lms_courses'),
      supabase.from('lms_course_defaults').select('id, course_id, course_code, wday, periods, classroom, teacher, period_times, start_time, end_time, not_a_class, attend_open, attend_close').order('course_code', { nullsFirst: true }),
      fetchCourseOptions(),
    ]);
    if (c.error) toast.error(tr.courseDefaults.listFailed(c.error.message));
    setCourses((c.data ?? []) as LmsCourse[]);
    setDefaults((d.data ?? []) as Default[]);
    setCourseOptions(o);
  }, [tr]);

  useEffect(() => { load(); }, [load]);

  const courseName = (code: string | null) => courseLabel(code, lang);

  const save = async (courseId: number, draft: Draft) => {
    const row = {
      course_id: courseId,
      course_code: draft.course_code,
      wday: draft.wday,
      periods: draft.periods.length ? [...draft.periods].sort((a, b) => a - b) : null,
      classroom: draft.classroom.trim() || null,
      teacher: draft.teacher.trim() || null,
      // 時刻・教室は時限ごとの形で保存する（入っている時限だけ。教室はコース全体の教室と違うときだけ）。
      // 以前の形は使わないので空にする
      period_times: (() => {
        const whole = draft.classroom.trim();
        const kept = Object.fromEntries(
          Object.entries(draft.times)
            .filter(([p]) => draft.periods.includes(Number(p)))
            .map(([p, t]) => {
              const room = t.room?.trim();
              return [p, { ...(t.start ? { start: t.start } : {}), ...(t.end ? { end: t.end } : {}), ...(room && room !== whole ? { room } : {}) }];
            })
            .filter(([, t]) => Object.keys(t as object).length > 0),
        );
        return Object.keys(kept).length ? kept : null;
      })(),
      start_time: null,
      end_time: null,
      not_a_class: draft.notAClass,
      attend_open: parseAttendOffset(draft.attendOpen),
      attend_close: parseAttendOffset(draft.attendClose),
      updated_at: new Date().toISOString(),
    };
    // 同じコース・同じ対象の既定値は 1 つだけ（新規で重なったら既存を更新する）
    const existing = draft.id ?? defaults.find((d) => d.course_id === courseId && d.course_code === draft.course_code)?.id;
    const { error } = existing
      ? await supabase.from('lms_course_defaults').update(row).eq('id', existing)
      : await supabase.from('lms_course_defaults').insert(row);
    if (error) {
      toast.error(tr.admin.saveFailed(error.message));
      return;
    }
    setEditing(null);
    await load();
    onChanged?.();
  };

  // 確認のダイアログは出さず、消したあと数秒「元に戻す」を出す（押されなければ本当に消す）
  const remove = (id: number) => {
    deleteWithUndo({
      message: tr.courseDefaults.deleted,
      undoLabel: tr.common.undo,
      hide: () => setDefaults((prev) => prev.filter((d) => d.id !== id)),
      restore: () => void load(),
      commit: async () => {
        const { error } = await supabase.from('lms_course_defaults').delete().eq('id', id);
        if (error) toast.error(tr.admin.deleteFailed(error.message));
        await load();
        if (!error) onChanged?.();
      },
    });
  };

  const filtered = useMemo(
    () => (courses ?? []).filter((c) => !query || c.name.includes(query) || c.fullname.includes(query)),
    [courses, query],
  );

  if (courses === null) return <p className="text-sm text-fg-muted">{tr.admin.loading}</p>;

  return (
    <div className="space-y-3">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={tr.courseDefaults.filter}
        className="w-full h-10 bg-surface border border-line-strong rounded-md px-3 text-sm text-fg"
      />
      {filtered.length === 0 ? (
        <p className="text-sm text-fg-muted">{tr.courseDefaults.none}</p>
      ) : (
        <ul className="divide-y divide-line border border-line rounded-lg">
          {filtered.map((c) => {
            const rows = defaults.filter((d) => d.course_id === c.course_id);
            const parsed = slotText(c.wday, c.periods, tr, lang);
            return (
              <li key={c.course_id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-fg leading-snug">{c.name}</p>
                    <p className="mt-0.5 text-xs text-fg-subtle break-all">{c.fullname}</p>
                    <p className="mt-0.5 text-sm text-fg-muted">
                      {rows.some((d) => d.not_a_class && d.course_code === null)
                        ? <span className="font-semibold text-fg-subtle">{tr.courseDefaults.notAClassList}</span>
                        : parsed ? tr.courseDefaults.fromName(parsed) : <span className="text-warn font-semibold">{tr.courseDefaults.cannotParse}</span>}
                      <span className="ml-2">{tr.courseDefaults.users(c.users)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditing({ courseId: c.course_id, draft: { course_code: null, wday: null, periods: [], classroom: '', teacher: '', times: {}, notAClass: false, attendOpen: '', attendClose: '' } })}
                    className="flex-shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-surface-3 transition-colors"
                  >
                    <FiPlus size={13} aria-hidden="true" />
                    <span className="text-xs font-bold">{tr.courseDefaults.add}</span>
                  </button>
                </div>

                {rows.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {rows.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-2 text-sm">
                        <span className="min-w-0">
                          <span className="font-semibold text-fg">{courseName(d.course_code)}</span>
                          <span className="ml-2 text-fg-muted">{[d.not_a_class && tr.courseDefaults.notAClass, slotText(d.wday, d.periods, tr, lang), timesText(timesOf(d, d.periods ?? c.periods ?? []), tr) && tr.courseDefaults.times(timesText(timesOf(d, d.periods ?? c.periods ?? []), tr)), d.classroom && tr.courseDefaults.roomAll(d.classroom), roomsText(d.period_times, tr) && tr.courseDefaults.roomEach(roomsText(d.period_times, tr)), d.teacher && tr.courseDefaults.teacherIs(d.teacher), attendText(d, tr)].filter(Boolean).join(tr.admin.sep) || tr.courseDefaults.noValue}</span>
                        </span>
                        <span className="flex-shrink-0 flex items-center gap-1">
                          <button type="button" aria-label={tr.admin.edit} onClick={() => setEditing({ courseId: c.course_id, draft: { id: d.id, course_code: d.course_code, wday: d.wday, periods: d.periods ?? [], classroom: d.classroom ?? '', teacher: d.teacher ?? '', times: timesOf(d, d.periods ?? c.periods ?? []), notAClass: d.not_a_class, attendOpen: d.attend_open == null ? '' : String(d.attend_open), attendClose: d.attend_close == null ? '' : String(d.attend_close) } })} className="p-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-surface-3"><FiEdit2 size={14} /></button>
                          <button type="button" aria-label={tr.admin.delete} onClick={() => remove(d.id)} className="p-1.5 rounded-md text-down hover:bg-down-soft"><FiTrash2 size={14} /></button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {editing?.courseId === c.course_id && (
                  <DefaultEditor
                    draft={editing.draft}
                    coursePeriods={c.periods ?? []}
                    courseOptions={courseOptions}
                    onCancel={() => setEditing(null)}
                    onSave={(draft) => save(c.course_id, draft)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function DefaultEditor({ draft, coursePeriods, courseOptions, onCancel, onSave }: {
  draft: Draft;
  /** コース名から読み取った時限（既定値で時限を選んでいないときに、時刻を入れる時限として使う） */
  coursePeriods: number[];
  courseOptions: { code: string; name: string }[];
  onCancel: () => void;
  onSave: (draft: Draft) => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const tr = useT();
  const lang = useLang();
  const toggle = (p: number) => setD((x) => ({ ...x, periods: x.periods.includes(p) ? x.periods.filter((y) => y !== p) : [...x.periods, p] }));
  // 時刻を入れる時限: この既定値で選んだ時限、なければコース名から読み取った時限
  const timePeriods = [...(d.periods.length ? d.periods : coursePeriods)].sort((a, b) => a - b);
  const setTime = (p: number, key: 'start' | 'end' | 'room', value: string) =>
    setD((x) => ({ ...x, times: { ...x.times, [String(p)]: { ...x.times[String(p)], [key]: value } } }));
  // 開始が終了より後になっている時限がないか
  const badPeriod = timePeriods.find((p) => { const t = d.times[String(p)]; return t?.start && t?.end && t.start >= t.end; });
  const timeError = !d.notAClass && badPeriod ? tr.admin.endAfterStart(badPeriod) : null;
  const attendError = d.notAClass ? null : attendOffsetError(d.attendOpen, d.attendClose, tr);
  const attendErrorId = useId();
  return (
    <div className="mt-3 rounded-lg bg-surface-2 px-4 py-3 space-y-3">
      {/* 名目上のコース（お知らせ用など、曜日・時限がそもそもない）は「授業ではない」にして時間割に出さない */}
      <label className="flex items-start gap-2 text-sm text-fg">
        <input type="checkbox" checked={d.notAClass} onChange={(e) => setD({ ...d, notAClass: e.target.checked })} className="mt-0.5 w-4 h-4 accent-[var(--color-accent-solid)]" />
        <span>
          <span className="font-semibold">{tr.courseDefaults.notAClass}</span>
          <span className="block text-xs text-fg-muted">{tr.courseDefaults.notAClassHint}</span>
        </span>
      </label>
      {d.notAClass && (
        <div className="flex flex-wrap gap-4">
          <div>
            <label className="block text-sm font-semibold text-fg mb-1">{tr.admin.target}</label>
            <select value={d.course_code ?? ''} onChange={(e) => setD({ ...d, course_code: e.target.value || null })} className="h-9 bg-surface border border-line-strong rounded-md px-2 text-sm text-fg">
              <option value="">{tr.admin.allCourses}</option>
              {courseOptions.map((o) => <option key={o.code} value={o.code}>{courseLabel(o.code, lang)}</option>)}
            </select>
          </div>
        </div>
      )}
      {!d.notAClass && (<>
      <div className="flex flex-wrap gap-4">
        <div>
          <label className="block text-sm font-semibold text-fg mb-1">{tr.admin.target}</label>
          <select value={d.course_code ?? ''} onChange={(e) => setD({ ...d, course_code: e.target.value || null })} className="h-9 bg-surface border border-line-strong rounded-md px-2 text-sm text-fg">
            <option value="">{tr.admin.allCourses}</option>
            {courseOptions.map((o) => <option key={o.code} value={o.code}>{courseLabel(o.code, lang)}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-fg mb-1">{tr.admin.day}</label>
          <select value={d.wday ?? ''} onChange={(e) => setD({ ...d, wday: (e.target.value || null) as Weekday | null })} className="h-9 bg-surface border border-line-strong rounded-md px-2 text-sm text-fg">
            <option value="">{tr.courseDefaults.noDay}</option>
            {WEEKDAYS.map((w, i) => <option key={w} value={w}>{tr.admin.weekday(weekdayShort(lang, i + 1))}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-fg mb-1">{tr.courseDefaults.roomAllLabel}</label>
          <input value={d.classroom} maxLength={50} onChange={(e) => setD({ ...d, classroom: e.target.value })} placeholder={tr.courseDefaults.example} className="w-32 h-9 bg-surface border border-line-strong rounded-md px-3 text-sm text-fg" />
        </div>
        <div>
          <label className="block text-sm font-semibold text-fg mb-1">{tr.courseDefaults.teacher}</label>
          <input value={d.teacher} maxLength={100} onChange={(e) => setD({ ...d, teacher: e.target.value })} placeholder={tr.courseDefaults.teacherPlaceholder} className="w-48 h-9 bg-surface border border-line-strong rounded-md px-3 text-sm text-fg" />
        </div>
      </div>
      <fieldset>
        <legend className="text-sm font-semibold text-fg mb-1">{tr.courseDefaults.periodsLegend}</legend>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3, 4, 5, 6].map((p) => (
            <button key={p} type="button" aria-pressed={d.periods.includes(p)} onClick={() => toggle(p)}
              className={`w-10 h-9 rounded-md border text-sm font-bold transition-colors ${d.periods.includes(p) ? 'bg-accent-soft border-accent text-accent' : 'bg-surface border-line text-fg-muted hover:text-fg'}`}>
              {p}
            </button>
          ))}
        </div>
      </fieldset>
      {/* 授業の時刻: 時限ごとに、本来の時刻とずれているときだけ入れる（例: 水曜 1〜4 限がすべてずれている授業） */}
      <fieldset className="min-w-0">
        <legend className="text-sm font-semibold text-fg mb-1">{tr.courseDefaults.timesLegend}</legend>
        {timePeriods.length === 0 ? (
          <p className="text-xs text-fg-subtle">{tr.courseDefaults.pickPeriodFirst}</p>
        ) : (
          <div className="space-y-1.5">
            {timePeriods.map((p) => {
              const t = d.times[String(p)] ?? {};
              const base = periodTime(p);
              const bad = t.start && t.end && t.start >= t.end;
              return (
                // 1 行目: 時限と時刻、2 行目: 教室（この時限だけ違うとき。空なら「教室（全時限）」）と本来の時刻
                <div key={p} className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-9 flex-shrink-0 text-sm font-bold text-accent">{tr.admin.periodN(p)}</span>
                    <input type="time" aria-label={tr.admin.startOf(p)} value={t.start ?? ''} onChange={(e) => setTime(p, 'start', e.target.value)} className={`w-[6.5rem] min-w-0 h-9 bg-surface border rounded-md px-2 text-sm text-fg tabular-nums ${bad ? 'border-down' : 'border-line-strong'}`} />
                    <span className="text-fg-muted">{tr.admin.to}</span>
                    <input type="time" aria-label={tr.admin.endOf(p)} value={t.end ?? ''} onChange={(e) => setTime(p, 'end', e.target.value)} className={`w-[6.5rem] min-w-0 h-9 bg-surface border rounded-md px-2 text-sm text-fg tabular-nums ${bad ? 'border-down' : 'border-line-strong'}`} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pl-[2.625rem]">
                    <span className="text-xs text-fg-muted">{tr.admin.room}</span>
                    <input aria-label={tr.admin.roomOf(p)} value={t.room ?? ''} maxLength={50} onChange={(e) => setTime(p, 'room', e.target.value)} placeholder={d.classroom.trim() || tr.admin.room} className="w-20 h-8 bg-surface border border-line-strong rounded-md px-2 text-sm text-fg" />
                    {base && <span className="ml-1 text-xs text-fg-subtle tabular-nums">{tr.admin.usual(formatHm(base.start), formatHm(base.end))}</span>}
                  </div>
                </div>
              );
            })}
            {Object.values(d.times).some((t) => t?.start || t?.end) && (
              <button type="button" onClick={() => setD({ ...d, times: Object.fromEntries(Object.entries(d.times).map(([p, t]) => [p, t.room ? { room: t.room } : {}])) })} className="h-8 px-3 rounded-md text-fg-muted hover:bg-surface-3"><span className="text-xs font-bold">{tr.courseDefaults.resetTimes}</span></button>
            )}
          </div>
        )}
        <p className="mt-1 text-xs text-fg-subtle">{tr.courseDefaults.timesHint}</p>
        {timeError && <p role="alert" className="mt-1 text-xs text-down font-semibold">{timeError}</p>}
      </fieldset>
      {/* 出席の受付: 授業の開始から何分（前はマイナス）。空なら既定（5 分前〜5 分後）。授業前の通知は受付の始まりに届く */}
      <fieldset className="min-w-0">
        <legend className="text-sm font-semibold text-fg mb-1">{tr.courseDefaults.attendLegend}</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text" inputMode="text" autoComplete="off" enterKeyHint="done"
            aria-label={tr.courseDefaults.attendOpenLabel} aria-invalid={!!attendError} aria-describedby={attendError ? attendErrorId : undefined}
            value={d.attendOpen} onChange={(e) => setD({ ...d, attendOpen: e.target.value })} placeholder={String(ATTEND_OPEN_DEFAULT)}
            className={`w-16 h-9 bg-surface border rounded-md px-2 text-sm text-fg tabular-nums ${attendError ? 'border-down' : 'border-line-strong'}`}
          />
          <span className="text-sm text-fg-muted">{tr.courseDefaults.minutes}</span>
          <span className="text-fg-muted">{tr.admin.to}</span>
          <input
            type="text" inputMode="text" autoComplete="off" enterKeyHint="done"
            aria-label={tr.courseDefaults.attendCloseLabel} aria-invalid={!!attendError} aria-describedby={attendError ? attendErrorId : undefined}
            value={d.attendClose} onChange={(e) => setD({ ...d, attendClose: e.target.value })} placeholder={String(ATTEND_CLOSE_DEFAULT)}
            className={`w-16 h-9 bg-surface border rounded-md px-2 text-sm text-fg tabular-nums ${attendError ? 'border-down' : 'border-line-strong'}`}
          />
          <span className="text-sm text-fg-muted">{tr.courseDefaults.minutes}</span>
        </div>
        <p className="mt-1 text-xs text-fg-subtle">{tr.courseDefaults.attendHint}</p>
        {attendError && <p id={attendErrorId} role="alert" className="mt-1 text-xs text-down font-semibold">{attendError}</p>}
      </fieldset>
      </>)}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-9 px-4 rounded-md text-fg-muted hover:bg-surface-3"><span className="text-sm font-bold">{tr.admin.cancel}</span></button>
        <button type="button" onClick={() => onSave({ ...d, times: Object.fromEntries(Object.entries(d.times).filter(([p]) => timePeriods.includes(Number(p)))) })} disabled={!!timeError || !!attendError} className="h-9 px-5 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent disabled:opacity-50"><span className="text-sm font-bold">{tr.admin.save}</span></button>
      </div>
    </div>
  );
}
