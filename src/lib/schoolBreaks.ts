/* src/lib/schoolBreaks.ts
 * 休み（長期休み・休校日）。管理者が期間で登録し、その期間はいつもの授業を時間割に出さない。
 * 型と breakOn は supabase/functions/_shared/exceptions.ts（授業前の通知・カレンダー連携と同じもの）。
 */
import { supabase } from './supabaseClient';
import { breakOn, type SchoolBreak } from '../../supabase/functions/_shared/exceptions';
import { formatShortMonthDay } from '../i18n/format';
import type { Lang } from '../i18n/lang';

export { breakOn, type SchoolBreak };

/** 自分に関係する休み（期間が from〜to に重なるもの）。名前とメモは lang の訳（なければ日本語） */
export async function fetchSchoolBreaks(userId: string, from: string, to: string, lang: Lang = 'ja'): Promise<SchoolBreak[]> {
  const { data, error } = await supabase.rpc('get_school_breaks', { p_user_id: userId, p_from: from, p_to: to, p_lang: lang });
  if (error) {
    console.error('休みの取得に失敗:', error);
    return [];
  }
  return (data ?? []) as SchoolBreak[];
}

/** 休みの期間の表示（12/24〜1/6。1 日だけなら 12/24） */
export function breakPeriodLabel(b: SchoolBreak, lang: Lang = 'ja'): string {
  const md = (ymd: string) => formatShortMonthDay(lang, ymd);
  return b.start_date === b.end_date ? md(b.start_date) : `${md(b.start_date)}${lang === 'en' ? ' – ' : '〜'}${md(b.end_date)}`;
}
