// supabase/functions/_shared/messages.ts
// サーバーが作る文言（プッシュ通知・カレンダー）の日本語と英語。
// 画面の辞書（src/i18n）と同じく、日本語の形を英語にも使い、訳し忘れを型エラーで見つける。

export type Lang = "ja" | "en";

/** 'en' 以外は日本語 */
export const toLang = (v: string | null | undefined): Lang => (v === "en" ? "en" : "ja");

const ja = {
  /** 残り時間（約◯日 / 約◯時間 / 約◯分） */
  aboutMinutes: (n: number) => `約${n}分`,
  aboutHours: (n: number) => `約${n}時間`,
  aboutDays: (n: number) => `約${n}日`,
  /** 課題の締切が近いとき。題名は課題の名前、本文は締切の日時と残り時間（例: 締切 12/17（木）23:59・あと約3時間） */
  deadlineTitle: (title: string) => title,
  deadlineBody: (due: string, left: string) => `締切 ${due}・あと${left}`,
  open: "開く",
  close: "閉じる",
  /** 授業の出席の受付（開始 5 分前〜5 分後）が始まったとき */
  /** 例: 題名「出席受付中：2限 データベース」 */
  classTitle: (period: number, name: string) => `出席受付中：${period}限 ${name}`,
  /** スマホ: 受付の終わりと教室だけ（例: 11:00 まで・353） */
  classBody: (close: string, room: string | null) => `${close} まで${room ? `・${room}` : ""}`,
  /** PC: 受付の時間・開始・教室（例: 受付 10:50〜11:00・10:55 開始・353） */
  classBodyPc: (open: string, close: string, start: string, room: string | null) =>
    `受付 ${open}〜${close}・${start} 開始${room ? `・${room}` : ""}`,
  /** スマホのボタン */
  attendPage: "出席ページ",
  scanQr: "QR を読み取る",
  /** PC のボタン */
  attendFms: "FMS で出席",
  attendLms: "LMS の出席ページ",
  /** カレンダー */
  calTemp: "（臨時）",
  calExtra: "（補講）",
  calChange: "（変更）",
  calTeacher: (t: string) => `担当: ${t}`,
  calClass: (period: number, name: string, label: string) => `${period}限 ${name}${label}`,
  calCatClass: "授業",
  calCatBreak: "休み",
  calCatDeadline: "締切",
  calDeadline: (title: string) => `締切: ${title}`,
};

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : T[K] };
export type ServerMessages = Widen<typeof ja>;

const en: ServerMessages = {
  aboutMinutes: (n) => `about ${n} min`,
  aboutHours: (n) => `about ${n} ${n === 1 ? "hour" : "hours"}`,
  aboutDays: (n) => `about ${n} ${n === 1 ? "day" : "days"}`,
  deadlineTitle: (title) => title,
  deadlineBody: (due, left) => `Due ${due} · ${left} left`,
  open: "Open",
  close: "Close",
  classTitle: (period, name) => `Check in now: P${period} ${name}`,
  classBody: (close, room) => `Until ${close}${room ? ` · ${room}` : ""}`,
  classBodyPc: (open, close, start, room) => `Check-in ${open}–${close} · starts ${start}${room ? ` · ${room}` : ""}`,
  attendPage: "Attendance page",
  scanQr: "Scan QR",
  attendFms: "Check in on FMS",
  attendLms: "LMS attendance page",
  calTemp: " (special)",
  calExtra: " (make-up)",
  calChange: " (changed)",
  calTeacher: (t) => `Teacher: ${t}`,
  calClass: (period, name, label) => `P${period} ${name}${label}`,
  calCatClass: "Class",
  calCatBreak: "Break",
  calCatDeadline: "Deadline",
  calDeadline: (title) => `Due: ${title}`,
};

export const messages = (lang: Lang): ServerMessages => (lang === "en" ? en : ja);

/** 締切の日時（日本時間）。日本語「12/17（木）23:59」、英語「Thu, Dec 17, 23:59」 */
export function formatDue(ms: number, lang: Lang): string {
  const parts = (locale: string, o: Intl.DateTimeFormatOptions) =>
    Object.fromEntries(new Intl.DateTimeFormat(locale, { timeZone: "Asia/Tokyo", ...o }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  if (lang === "en") {
    const p = parts("en-US", { weekday: "short", month: "short", day: "numeric" });
    return `${p.weekday}, ${p.month} ${p.day}, ${time}`;
  }
  const p = parts("ja-JP", { weekday: "short", month: "numeric", day: "numeric" });
  return `${p.month}/${p.day}（${p.weekday}）${time}`;
}

/** アプリの中の URL（/mypage?…）を、その言語の URL にする（英語は /en を前に付ける） */
export const localeUrl = (lang: Lang, url: string) => (lang === "en" && url.startsWith("/") && !url.startsWith("/en/") ? `/en${url}` : url);
