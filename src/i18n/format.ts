/* src/i18n/format.ts
 * 日付・数値の書き方を言語に合わせる（日本語「2024年4月」「4/1(月)」、英語「Apr 2024」「Mon, Apr 1」）。
 * 時刻は日本の時刻（Asia/Tokyo）のまま、書き方だけを変える。
 */
import { intlLocale, type Lang } from './lang';

const fmt = (lang: Lang, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intlLocale(lang), opts);

/** Date にする（'2024-04-01' のような日付だけの文字列は、その日の 0 時として読む） */
const toDate = (d: Date | string) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`) : new Date(d));

/** 曜日の短い名前（月 / Mon）。0 = 日曜 */
export function weekdayShort(lang: Lang, day: number): string {
  // 2024-01-07 は日曜
  return fmt(lang, { weekday: 'short' }).format(new Date(2024, 0, 7 + day));
}

/** 日曜から土曜までの曜日の短い名前 */
export const weekdaysShort = (lang: Lang) => Array.from({ length: 7 }, (_, i) => weekdayShort(lang, i));

/** 年と月（2024年4月 / Apr 2024）。m は 1〜12 */
export const formatYearMonth = (lang: Lang, y: number, m: number) =>
  fmt(lang, { year: 'numeric', month: lang === 'en' ? 'short' : 'long' }).format(new Date(y, m - 1, 1));

/** 月と日（4月1日 / Apr 1） */
export const formatMonthDay = (lang: Lang, d: Date | string) =>
  fmt(lang, { month: lang === 'en' ? 'short' : 'long', day: 'numeric' }).format(toDate(d));

/** 短い月と日（4/1 / Apr 1） */
export function formatShortMonthDay(lang: Lang, d: Date | string): string {
  const date = toDate(d);
  if (lang === 'en') return fmt(lang, { month: 'short', day: 'numeric' }).format(date);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

/** 月と日と曜日（4/1（月） / Mon, Apr 1） */
export function formatMonthDayWeekday(lang: Lang, d: Date | string): string {
  const date = toDate(d);
  if (lang === 'en') return fmt(lang, { weekday: 'short', month: 'short', day: 'numeric' }).format(date);
  return `${date.getMonth() + 1}/${date.getDate()}（${weekdayShort(lang, date.getDay())}）`;
}

/** 月日と時刻（4/1 9:15 / Apr 1, 9:15 AM） */
export const formatDateTime = (lang: Lang, d: Date | string, withSeconds = false) =>
  fmt(lang, {
    month: lang === 'en' ? 'short' : 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}), timeZone: 'Asia/Tokyo',
  }).format(toDate(d));

/** 数（1,234） */
export const formatNumber = (lang: Lang, n: number, opts?: Intl.NumberFormatOptions) => new Intl.NumberFormat(intlLocale(lang), opts).format(n);
