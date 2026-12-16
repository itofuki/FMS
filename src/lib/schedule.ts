/* src/lib/schedule.ts
 * 時限の時刻表と、「今は何限か」「次の授業まで何分か」などの計算（時間割・自習室で共通）。
 * 時刻はすべて日本時間で扱う（nowInJst() の値を渡す）。
 * サーバー側（supabase/functions/_shared/reminders.ts の PERIOD_TIMES）と同じであること。src/lib/periods.test.ts で確かめている。
 */
import { dictOf } from '../i18n/dicts';
import type { Lang } from '../i18n/lang';
import { attendWindow } from '../../supabase/functions/_shared/reminders';

export type PeriodTime = { period: number; start: { h: number; m: number }; end: { h: number; m: number } };

export const PERIODS: PeriodTime[] = [
  { period: 1, start: { h: 9, m: 15 }, end: { h: 10, m: 45 } },
  { period: 2, start: { h: 10, m: 55 }, end: { h: 12, m: 25 } },
  { period: 3, start: { h: 13, m: 20 }, end: { h: 14, m: 50 } },
  { period: 4, start: { h: 15, m: 0 }, end: { h: 16, m: 30 } },
  { period: 5, start: { h: 16, m: 40 }, end: { h: 18, m: 10 } },
  { period: 6, start: { h: 18, m: 20 }, end: { h: 19, m: 50 } },
];

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const realNowInJst = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo' }));

// ------------------------------------------------------------------
// デバッグ用の時刻ずらし（この端末の画面表示だけ。サーバーの通知・LMS には影響しない）
//   URL に ?debugTime=13:30 （今日の 13:30）または ?debugTime=2026-11-24T13:30 を付けて開くと、
//   その時刻から時計が進む。?debugTime=off で解除。タブを閉じても解除される（sessionStorage）。
// ------------------------------------------------------------------
const DEBUG_KEY = 'fms_debug_time_offset_ms';

/** "13:30" または "2026-11-24T13:30" を、その時刻の Date（JST の時刻をローカルとして）に */
export function parseDebugTime(value: string, base: Date): Date | null {
  const hm = value.match(/^(\d{1,2}):(\d{2})$/);
  if (hm) {
    const d = new Date(base);
    d.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
    return d;
  }
  const full = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{1,2}):(\d{2})$/);
  if (full) return new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]), Number(full[4]), Number(full[5]));
  return null;
}

function readDebugOffset(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const param = new URLSearchParams(window.location.search).get('debugTime');
    if (param === 'off') sessionStorage.removeItem(DEBUG_KEY);
    else if (param) {
      const target = parseDebugTime(param, realNowInJst());
      if (target) sessionStorage.setItem(DEBUG_KEY, String(target.getTime() - realNowInJst().getTime()));
    }
    return Number(sessionStorage.getItem(DEBUG_KEY)) || 0;
  } catch {
    return 0;
  }
}

let debugOffsetMs = readDebugOffset();

/** デバッグで時刻をずらしているか */
export const isDebugTime = () => debugOffsetMs !== 0;

/** 時刻ずらしをやめる */
export function clearDebugTime() {
  debugOffsetMs = 0;
  try { sessionStorage.removeItem(DEBUG_KEY); } catch { /* noop */ }
}

/** 日本時間の「今」を、その時刻を表すローカルの Date として返す（デバッグで時刻をずらしていればその分ずらす） */
export const nowInJst = () => {
  const now = realNowInJst();
  return debugOffsetMs ? new Date(now.getTime() + debugOffsetMs) : now;
};

export const formatHm = (t: { h: number; m: number }) => `${t.h}:${String(t.m).padStart(2, '0')}`;

const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
const toMin = (t: { h: number; m: number }) => t.h * 60 + t.m;

export const periodTime = (period: number) => PERIODS.find((p) => p.period === period);

/** 開始・終了の時刻（時限の本来の時刻か、管理者が調整した授業の時刻） */
export type SlotTime = { start: { h: number; m: number }; end: { h: number; m: number } };

const parseHm = (v: string | null | undefined): { h: number; m: number } | null => {
  const m = v ? /^(\d{1,2}):(\d{2})/.exec(v) : null;
  return m ? { h: Number(m[1]), m: Number(m[2]) } : null;
};

/**
 * その授業の開始・終了の時刻。管理者が調整した時刻（startTime / endTime。'HH:MM'）があればそれを、
 * なければ時限の本来の時刻を使う。時限が分からなければ undefined
 */
export function subjectTime(s: { period: number; startTime?: string | null; endTime?: string | null }): SlotTime | undefined {
  const p = periodTime(s.period);
  if (!p) return undefined;
  return { start: parseHm(s.startTime) ?? p.start, end: parseHm(s.endTime) ?? p.end };
}

/**
 * 出席の受付の始まり・終わり（0 時からの分。既定は開始 5 分前〜5 分後。管理者が授業ごとに変えられる）。
 * 計算は通知（supabase/functions/_shared/reminders.ts の attendWindow）と同じものを使う
 */
export function attendTimes(s: { period: number; startTime?: string | null; endTime?: string | null; attendOpen?: number | null; attendClose?: number | null }) {
  const t = subjectTime(s);
  if (!t) return undefined;
  return { ...attendWindow(toMin(t.start), s.attendOpen, s.attendClose), end: toMin(t.end) };
}

/** 今が出席の受付の時間か（「自動で開く」に使う） */
export function inAttendAcceptance(s: Parameters<typeof attendTimes>[0], now: Date): boolean {
  const w = attendTimes(s);
  const n = minutesOf(now);
  return !!w && n >= w.open && n < w.close;
}

/** 出席の入力バーを、授業の開始の何分前から出すか */
export const ATTEND_INPUT_LEAD_MIN = 5;

/**
 * 出席の入力バー（パスワード・QR）を、その時限の欄に出す時間か: 開始 5 分前から授業の終わりまで、いつも出す。
 * 受付が授業ごとにそれより早い・遅いときは、受付の始まり・終わりまで広げる。
 * 受付の時間かどうかは、青く光らせるのに使う（inAttendAcceptance）。LMS は「出席」を押したときに読む
 */
export function inAttendWindow(s: Parameters<typeof attendTimes>[0], now: Date): boolean {
  const t = subjectTime(s);
  const w = attendTimes(s);
  if (!t || !w) return false;
  const n = minutesOf(now);
  return n >= Math.min(toMin(t.start) - ATTEND_INPUT_LEAD_MIN, w.open) && n < Math.max(w.end, w.close);
}

/** 出席の受付の分（管理画面の入力）を数にする（全角の数字・マイナスも受け付ける）。空なら null、読めなければ NaN */
export function parseAttendOffset(v: string): number | null {
  const s = v.normalize('NFKC').replace(/[−ー‐–—]/g, '-').replace(/\s/g, '');
  if (s === '') return null;
  return /^[+-]?\d{1,3}$/.test(s) ? Number(s) : NaN;
}

/** 時限の番号か時刻を、時刻にそろえる */
const slotOf = (x: number | SlotTime): SlotTime | undefined => (typeof x === 'number' ? periodTime(x) : x);

/** 平日なら曜日キー、土日は null */
export const weekdayOf = (d: Date): Weekday | null => {
  const i = d.getDay();
  return i >= 1 && i <= 5 ? WEEKDAYS[i - 1] : null;
};

export type PeriodState = 'before' | 'current' | 'after';

/** その時限（または授業の時刻）が、今から見て「これから / 授業中 / 終了」のどれか */
export function periodState(period: number | SlotTime, now: Date): PeriodState {
  const p = slotOf(period);
  if (!p) return 'after';
  const n = minutesOf(now);
  if (n < toMin(p.start)) return 'before';
  if (n < toMin(p.end)) return 'current';
  return 'after';
}

/** 開始まで（before）または終了まで（current）の残り分。after は 0 */
export function minutesLeft(period: number | SlotTime, now: Date): number {
  const p = slotOf(period);
  if (!p) return 0;
  const n = minutesOf(now);
  const state = periodState(period, now);
  if (state === 'before') return toMin(p.start) - n;
  if (state === 'current') return toMin(p.end) - n;
  return 0;
}

/** 「35分」「1時間20分」（英語は「35 min」「1 h 20 min」） */
export function formatMinutes(min: number, lang: Lang = 'ja'): string {
  const d = dictOf(lang).duration;
  if (min < 60) return d.min(min);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? d.h(h) : d.hm(h, m);
}

/**
 * 授業のうち、今いちばん注目すべきもの（授業中のもの、なければ次に始まるもの）。授業ごとの時刻に従う。
 * どれも終わっていれば null。
 */
export function focusSubject<T extends { period: number; startTime?: string | null; endTime?: string | null }>(
  subjects: T[], now: Date,
): { subject: T; state: 'current' | 'before' } | null {
  const sorted = [...subjects].sort((a, b) => a.period - b.period);
  const stateOf = (s: T) => { const t = subjectTime(s); return t ? periodState(t, now) : 'after'; };
  const current = sorted.find((s) => stateOf(s) === 'current');
  if (current) return { subject: current, state: 'current' };
  const next = sorted.find((s) => stateOf(s) === 'before');
  return next ? { subject: next, state: 'before' } : null;
}

/**
 * 指定した時限のうち、今いちばん注目すべきもの（授業中のもの、なければ次に始まるもの）。
 * どれも終わっていれば null。
 */
export function focusPeriod(periods: number[], now: Date): { period: number; state: 'current' | 'before' } | null {
  const sorted = [...periods].sort((a, b) => a - b);
  const current = sorted.find((p) => periodState(p, now) === 'current');
  if (current) return { period: current, state: 'current' };
  const next = sorted.find((p) => periodState(p, now) === 'before');
  return next ? { period: next, state: 'before' } : null;
}

/** その週の月曜日（0:00）。土日は次の週の月曜日 */
export function mondayOf(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay();
  const diff = day === 0 ? 1 : day === 6 ? 2 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

export const toYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** 今が何限か（見出し用）。1〜6限の授業時間中だけ「3限」を返し、それ以外（休み時間・昼休み・授業時間外・土日）は null */
export function currentPeriodLabel(now: Date, lang: Lang = 'ja'): string | null {
  if (!weekdayOf(now)) return null;
  const n = minutesOf(now);
  const current = PERIODS.find((p) => n >= toMin(p.start) && n < toMin(p.end));
  return current ? dictOf(lang).common.periodShort(current.period) : null;
}

/** ある時刻の日付を、日本時間の YYYY-MM-DD で（締切がどの日に入るかの判定に使う） */
export const jstYmd = (iso: string | Date) => toYmd(new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Tokyo' })));
