/* src/components/AdminSchoolBreaks.tsx
 * 設定の「管理者」タブの「休み」。長期休み（夏休み・冬休みなど）や休校日（大学祭・入試など）を、期間で登録する（class_events の kind = break）。
 * その期間は、対象（全コース共通か特定のコース）の学生の時間割・授業前の通知・カレンダー連携に、いつもの授業を出さない。
 * 休みの間でも、「授業の変更」の補講や「臨時授業」で登録した授業は出る。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { FiEdit2, FiPlus, FiTrash2 } from 'react-icons/fi';
import { supabase } from '../lib/supabaseClient';
import { dbErrorText } from '../lib/dbError';
import { fetchCourseOptions } from '../lib/courses';
import { nowInJst, toYmd } from '../lib/schedule';

type Row = { id: number; name: string; course_code: string | null; start_date: string; end_date: string; note: string | null };
type Draft = { id?: number; name: string; courseCode: string; start: string; end: string; note: string };

const WD = ['日', '月', '火', '水', '木', '金', '土'];
const dateLabel = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${m}/${d}（${WD[new Date(y, m - 1, d).getDay()]}）`;
};
/** 期間の日数（両端を含む） */
const daysOf = (start: string, end: string) =>
  Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
const periodLabel = (r: { start_date: string; end_date: string }) =>
  r.start_date === r.end_date ? dateLabel(r.start_date) : `${dateLabel(r.start_date)}〜${dateLabel(r.end_date)}（${daysOf(r.start_date, r.end_date)}日間）`;
const inputClass = 'h-9 bg-surface border border-line-strong rounded-md px-2.5 text-sm text-fg';

export default function AdminSchoolBreaks({ onChanged }: { onChanged?: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [courseOptions, setCourseOptions] = useState<{ code: string; name: string }[]>([]);
  const targetName = (code: string | null) => (code ? courseOptions.find((o) => o.code === code)?.name ?? code : '');
  const today = toYmd(nowInJst());

  const load = useCallback(async () => {
    // 今の休みと、これからの休み（終わったものは出さない）
    const [{ data, error }, options] = await Promise.all([
      supabase.from('class_events')
        .select('id, name, course_code, start_date, end_date, note')
        .eq('kind', 'break')
        .gte('end_date', today)
        .order('start_date'),
      fetchCourseOptions(),
    ]);
    if (error) toast.error(`休みを読めませんでした: ${dbErrorText(error)}`);
    setRows((data ?? []) as Row[]);
    setCourseOptions(options);
  }, [today]);

  useEffect(() => { load(); }, [load]);

  const problem = useMemo(() => {
    if (!draft) return null;
    if (!draft.name.trim()) return '名前を入れてください';
    if (!draft.start || !draft.end) return '期間を選んでください';
    if (draft.end < draft.start) return '最後の日は、最初の日と同じか後にしてください';
    return null;
  }, [draft]);

  const startEdit = (r: Row) => setDraft({
    id: r.id, name: r.name, courseCode: r.course_code ?? '', start: r.start_date, end: r.end_date, note: r.note ?? '',
  });

  const save = async () => {
    if (!draft || problem) return;
    setSaving(true);
    const row = {
      kind: 'break',
      name: draft.name.trim(),
      course_code: draft.courseCode || null,
      start_date: draft.start,
      end_date: draft.end,
      note: draft.note.trim() || null,
    };
    const { error } = draft.id != null
      ? await supabase.from('class_events').update(row).eq('id', draft.id)
      : await supabase.from('class_events').insert(row);
    setSaving(false);
    if (error) {
      toast.error(`保存できませんでした: ${dbErrorText(error)}`);
      return;
    }
    setDraft(null);
    await load();
    onChanged?.();
  };

  const remove = async (r: Row) => {
    if (!window.confirm(`「${r.name}」（${periodLabel(r)}）を削除しますか？`)) return;
    const { error } = await supabase.from('class_events').delete().eq('id', r.id);
    if (error) {
      toast.error(`削除できませんでした: ${dbErrorText(error)}`);
      return;
    }
    await load();
    onChanged?.();
  };

  if (rows === null) return <p className="text-sm text-fg-muted">読み込み中...</p>;

  return (
    <div className="space-y-3">
      {rows.length > 0 && (
        <ul className="divide-y divide-line border border-line rounded-lg">
          {rows.map((r) => (
            <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0 text-sm">
                <p className="flex items-center gap-2">
                  <span className="font-semibold text-fg truncate">{r.name}</span>
                  {r.start_date <= today && (
                    <span className="flex-shrink-0 inline-flex items-center h-5 px-2 rounded-full border text-xs font-bold bg-surface-2 text-fg-muted border-line-strong"><span className="pill-text">期間中</span></span>
                  )}
                </p>
                <p className="mt-1 text-fg-muted">
                  <span className="font-semibold text-fg tabular-nums">{periodLabel(r)}</span>
                  {[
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
          ))}
        </ul>
      )}

      {!draft ? (
        <button type="button" onClick={() => setDraft({ name: '', courseCode: '', start: today, end: today, note: '' })} className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors">
          <FiPlus size={14} aria-hidden="true" />
          <span className="pill-text text-sm font-bold">休みを登録</span>
        </button>
      ) : (
        <div className="rounded-lg bg-surface-2 px-4 py-3 space-y-3">
          {draft.id != null && <p className="text-sm font-bold text-fg">休みを編集</p>}
          <div className="flex flex-wrap gap-4">
            <div className="flex-1 min-w-48">
              <label htmlFor="sb-name" className="block text-sm font-semibold text-fg mb-1">名前</label>
              <input id="sb-name" value={draft.name} maxLength={50} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="例: 冬休み" className={`${inputClass} w-full`} />
            </div>
            <div>
              <label htmlFor="sb-target" className="block text-sm font-semibold text-fg mb-1">対象</label>
              <select id="sb-target" value={draft.courseCode} onChange={(e) => setDraft({ ...draft, courseCode: e.target.value })} className={inputClass}>
                <option value="">全コース共通</option>
                {courseOptions.map((o) => <option key={o.code} value={o.code}>{o.name}</option>)}
              </select>
            </div>
          </div>
          <fieldset>
            <legend className="text-sm font-semibold text-fg mb-1">期間（1 日だけなら同じ日）</legend>
            <div className="flex flex-wrap items-center gap-2">
              <input type="date" aria-label="最初の日" value={draft.start}
                // 最初の日を最後の日より後にしたら、最後の日もそろえる
                onChange={(e) => setDraft({ ...draft, start: e.target.value, end: draft.end && draft.end < e.target.value ? e.target.value : draft.end })}
                className={`${inputClass} tabular-nums`} />
              <span className="text-fg-muted">〜</span>
              <input type="date" aria-label="最後の日" value={draft.end} min={draft.start || undefined} onChange={(e) => setDraft({ ...draft, end: e.target.value })} className={`${inputClass} tabular-nums`} />
            </div>
            {draft.start && draft.end && draft.start <= draft.end && (
              <p className="mt-1 text-xs text-fg-muted tabular-nums">{periodLabel({ start_date: draft.start, end_date: draft.end })}</p>
            )}
          </fieldset>
          <div>
            <label htmlFor="sb-note" className="block text-sm font-semibold text-fg mb-1">メモ（任意）</label>
            <input id="sb-note" value={draft.note} maxLength={200} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="例: 1/7（水）から授業再開" className={`${inputClass} w-full`} />
          </div>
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
