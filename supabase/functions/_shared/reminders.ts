// supabase/functions/_shared/reminders.ts
// 通知タイミングの判定ロジック（純粋関数のみ。Deno / Vitest の両方から読み込める）

import { messages, type Lang } from "./messages.ts";

export const LMS_BASE = "https://lms-tokyo.iput.ac.jp";

// 時限ごとの開始・終了時刻（JST）。サーバー側（通知・カレンダー購読）はここだけを見る。
// 画面側の src/lib/schedule.ts の PERIODS と同じであること（src/lib/periods.test.ts で確かめている）
export const PERIOD_TIMES: { period: number; start: [number, number]; end: [number, number] }[] = [
  { period: 1, start: [9, 15], end: [10, 45] },
  { period: 2, start: [10, 55], end: [12, 25] },
  { period: 3, start: [13, 20], end: [14, 50] },
  { period: 4, start: [15, 0], end: [16, 30] },
  { period: 5, start: [16, 40], end: [18, 10] },
  { period: 6, start: [18, 20], end: [19, 50] },
];

export const PERIOD_STARTS: { period: number; h: number; m: number }[] =
  PERIOD_TIMES.map((p) => ({ period: p.period, h: p.start[0], m: p.start[1] }));

/** 出席の受付の既定（授業の開始から何分）: 開始 5 分前〜開始 5 分後。管理者は授業ごとに変えられる（lms_course_defaults.attend_open / attend_close） */
export const ATTEND_OPEN_DEFAULT = -5;
export const ATTEND_CLOSE_DEFAULT = 5;

/**
 * 出席の受付の始まり・終わり（0 時からの分）。start は授業の開始（0 時からの分）、open・close は開始から何分（null なら既定）。
 * コース別と全コース共通の値を混ぜて終わりが始まりより前になったときは、始まりから既定の長さ（10 分）にする
 */
export function attendWindow(start: number, open?: number | null, close?: number | null): { open: number; close: number } {
  const o = start + (open ?? ATTEND_OPEN_DEFAULT);
  const c = start + (close ?? ATTEND_CLOSE_DEFAULT);
  return { open: o, close: c > o ? c : o + (ATTEND_CLOSE_DEFAULT - ATTEND_OPEN_DEFAULT) };
}

const HOUR_MS = 60 * 60 * 1000;
const WDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** 締切まで残り hours 時間以内（かつ締切前）なら通知対象 */
export function isDeadlineReminderDue(deadlineMs: number, nowMs: number, hours: number): boolean {
  const remaining = deadlineMs - nowMs;
  return remaining > 0 && remaining <= hours * HOUR_MS;
}

/** 残り時間を「約◯日 / 約◯時間 / 約◯分」で表す（英語は about ◯ days など） */
export function formatRemaining(ms: number, lang: Lang = "ja"): string {
  const t = messages(lang);
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return t.aboutMinutes(minutes);
  const hours = Math.round(minutes / 60);
  if (hours < 48) return t.aboutHours(hours);
  return t.aboutDays(Math.round(hours / 24));
}

/** UTC の時刻を JST の日付・曜日・0時からの分に変換する */
export function toJst(now: Date): { date: string; wday: (typeof WDAYS)[number]; minutes: number } {
  const jst = new Date(now.getTime() + 9 * HOUR_MS);
  const date = jst.toISOString().slice(0, 10);
  return { date, wday: WDAYS[jst.getUTCDay()], minutes: jst.getUTCHours() * 60 + jst.getUTCMinutes() };
}

/** 'HH:MM' を 0 時からの分に（読めなければ null） */
export function hmToMinutes(v: string | null | undefined): number | null {
  const m = v ? /^(\d{1,2}):(\d{2})/.exec(v) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** 授業の開始・終了（0 時からの分）。管理者が調整した時刻があればそれ、なければ時限の本来の時刻 */
export function classMinutes(row: { period: number; start_time?: string | null; end_time?: string | null }): { start: number; end: number } | null {
  const p = PERIOD_TIMES.find((x) => x.period === row.period);
  if (!p) return null;
  return {
    start: hmToMinutes(row.start_time) ?? p.start[0] * 60 + p.start[1],
    end: hmToMinutes(row.end_time) ?? p.end[0] * 60 + p.end[1],
  };
}

/** 0 時からの分を 'H:MM' に */
export const minutesLabel = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;

type AttendRow = { id: number; wday: string; period: number; start_time?: string | null; end_time?: string | null; attend_open?: number | null; attend_close?: number | null };

/**
 * 今日の授業のうち、出席の受付の時間（既定は開始 5 分前〜5 分後。授業ごとに変えられる）の中にあるものを返す（平日のみ）。
 * cron は毎分動くので、受付が始まった最初の 1 分で送る（止まっていても、受付のあいだなら送る。重複は notification_log で防ぐ）。
 * 開始時刻は授業ごと（管理者が調整した時刻があればそれ）。
 * 続けて行う授業でも、時限ごとに出席を入力するので、どの時限も対象にする。
 */
export function dueClasses<T extends AttendRow>(
  now: Date, rows: T[],
): { row: T; date: string; startLabel: string; openLabel: string; closeLabel: string }[] {
  const { date, wday, minutes } = toJst(now);
  if (wday === "Sat" || wday === "Sun") return [];
  const today = rows.filter((r) => r.wday === wday);
  const result: { row: T; date: string; startLabel: string; openLabel: string; closeLabel: string }[] = [];
  for (const r of today) {
    const t = classMinutes(r);
    if (!t) continue;
    const w = attendWindow(t.start, r.attend_open, r.attend_close);
    if (minutes >= w.open && minutes < w.close) {
      result.push({ row: r, date, startLabel: minutesLabel(t.start), openLabel: minutesLabel(w.open), closeLabel: minutesLabel(w.close) });
    }
  }
  return result;
}

/**
 * 今が、どれかの授業の出席の受付の時間の中か（平日のみ）。当てはまらないときは、全員の時間割を読まずに済ませるために使う。
 * 開始は、本来の時限の開始と、管理者が調整した開始時刻（extraStarts: 'HH:MM'）。
 * 受付の時刻は、既定と、管理者が授業ごとに決めた値（windows）のすべての組み合わせを見る（多めに当てはまってよい）。
 */
export function isNearAnyClassStart(
  now: Date, extraStarts: (string | null | undefined)[], windows: { open?: number | null; close?: number | null }[] = [],
): boolean {
  const { wday, minutes } = toJst(now);
  if (wday === "Sat" || wday === "Sun") return false;
  const starts = [
    ...PERIOD_STARTS.map((p) => p.h * 60 + p.m),
    ...extraStarts.map(hmToMinutes).filter((v): v is number => v !== null),
  ];
  const ws = [{ open: null, close: null }, ...windows];
  return starts.some((st) => ws.some((x) => {
    const w = attendWindow(st, x.open, x.close);
    return minutes >= w.open && minutes < w.close;
  }));
}

/** 授業のLMSページ（出席IDがあれば出席ページ） */
export function classUrl(subjectId: number, attendanceId?: number | null): string {
  return attendanceId
    ? `${LMS_BASE}/mod/attendance/view.php?id=${attendanceId}`
    : `${LMS_BASE}/course/view.php?id=${subjectId}`;
}
