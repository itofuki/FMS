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
  deadlineTitle: (left: string) => `締切まで${left}`,
  deadlineBody: (title: string) => `「${title}」が未完了です。提出済みの場合はFMSを開くと更新されます。`,
  open: "開く",
  close: "閉じる",
  /** 授業の出席の受付が始まったとき（受付の時刻は授業ごと。既定は開始 5 分前〜5 分後） */
  classTitle: (period: number, name: string) => `${period}限「${name}」の出席の受付`,
  classBody: (open: string, close: string, start: string, room: string | null) =>
    `受付は ${open}〜${close}（${start} 開始${room ? `・${room}` : ""}）。押すと FMS の時間割が開き、パスワードか QR コードで出席できます。`,
  attendPage: "出席ページ",
  scanQr: "QR を読み取る",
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
  deadlineTitle: (left) => `Due in ${left}`,
  deadlineBody: (title) => `“${title}” is not done yet. If you have submitted it, open FMS to update.`,
  open: "Open",
  close: "Close",
  classTitle: (period, name) => `Check-in open: Period ${period} “${name}”`,
  classBody: (open, close, start, room) =>
    `Check-in ${open}–${close} (starts at ${start}${room ? `, ${room}` : ""}). Tap to open your FMS timetable and check in with a password or QR code.`,
  attendPage: "Attendance page",
  scanQr: "Scan QR",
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

/** アプリの中の URL（/mypage?…）を、その言語の URL にする（英語は /en を前に付ける） */
export const localeUrl = (lang: Lang, url: string) => (lang === "en" && url.startsWith("/") && !url.startsWith("/en/") ? `/en${url}` : url);
