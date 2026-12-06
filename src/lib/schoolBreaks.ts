/* src/lib/schoolBreaks.ts
 * 休み（長期休み・休校日）。管理者が期間で登録し、その期間はいつもの授業を時間割に出さない。
 * サーバー側（授業前の通知・カレンダー連携）は supabase/functions/_shared/exceptions.ts が同じ考え方で当てはめる。
 */
import { supabase } from './supabaseClient';

export type SchoolBreak = {
  id: number;
  name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD（この日を含む）
  note: string | null;
};

/** 自分に関係する休み（期間が from〜to に重なるもの） */
export async function fetchSchoolBreaks(userId: string, from: string, to: string): Promise<SchoolBreak[]> {
  const { data, error } = await supabase.rpc('get_school_breaks', { p_user_id: userId, p_from: from, p_to: to });
  if (error) {
    console.error('休みの取得に失敗:', error);
    return [];
  }
  return (data ?? []) as SchoolBreak[];
}

/** その日が入っている休み（なければ undefined） */
export function breakOn(breaks: SchoolBreak[] | null | undefined, date: string): SchoolBreak | undefined {
  return (breaks ?? []).find((b) => b.start_date <= date && date <= b.end_date);
}

/** 休みの期間の表示（12/24〜1/6。1 日だけなら 12/24） */
export function breakPeriodLabel(b: SchoolBreak): string {
  const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;
  return b.start_date === b.end_date ? md(b.start_date) : `${md(b.start_date)}〜${md(b.end_date)}`;
}
