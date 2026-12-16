// supabase/functions/notify-scheduler/index.ts
// pg_cron から毎分呼ばれ、課題の締切リマインダーと授業の出席の受付が始まったときの通知を送る。
// 認証: Supabase の JWT ではなく、共有シークレット（x-scheduler-secret）で検証する。
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sendToUser } from "../_shared/push.ts";
import {
  classUrl, dueClasses, formatRemaining, isDeadlineReminderDue, isNearAnyClassStart, toJst,
} from "../_shared/reminders.ts";
import { applyExceptionsForDate, type ClassException, type SchoolBreak } from "../_shared/exceptions.ts";
import { localeUrl, messages, type Lang } from "../_shared/messages.ts";

const schedulerSecret = Deno.env.get("NOTIFY_SCHEDULER_SECRET");

const timingSafeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

/** notification_log に記録できた（＝初回）ものだけ true。先に記録してから送ることで二重送信を防ぐ */
async function claim(supabase: SupabaseClient, userId: string, kind: string, ref: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("notification_log")
    .upsert({ user_id: userId, kind, ref }, { onConflict: "user_id,kind,ref", ignoreDuplicates: true })
    .select("user_id");
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

async function runDeadlineReminders(supabase: SupabaseClient, now: Date) {
  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("user_id, deadline_reminder_hours")
    .not("deadline_reminder_hours", "is", null);
  if (error) throw error;
  if (!profiles?.length) return 0;

  const hoursByUser = new Map(profiles.map((p) => [p.user_id as string, p.deadline_reminder_hours as number]));
  const maxHours = Math.max(...hoursByUser.values());

  const { data: deadlines, error: dlError } = await supabase
    .from("user_deadlines")
    .select("user_id, uid, title, deadline, url")
    .in("user_id", [...hoursByUser.keys()])
    .gt("deadline", now.toISOString())
    .lte("deadline", new Date(now.getTime() + maxHours * 3600_000).toISOString());
  if (dlError) throw dlError;

  let sent = 0;
  for (const d of deadlines ?? []) {
    const hours = hoursByUser.get(d.user_id)!;
    const deadlineMs = new Date(d.deadline).getTime();
    if (!isDeadlineReminderDue(deadlineMs, now.getTime(), hours)) continue;
    // 設定時間を ref に含める（設定を変えたら新しい設定で1回通知される）
    if (!(await claim(supabase, d.user_id, "deadline", `${d.uid}:${d.deadline}:${hours}`))) continue;

    // 文言は端末ごとの言語で作る
    await sendToUser(supabase, d.user_id, ({ lang }) => {
      const t = messages(lang);
      return {
        title: t.deadlineTitle(formatRemaining(deadlineMs - now.getTime(), lang)),
        body: t.deadlineBody(d.title),
        url: d.url || localeUrl(lang, "/mypage?tab=assignments"),
        tag: `deadline:${d.uid}`,
        actions: [{ action: "open", title: t.open }, { action: "dismiss", title: t.close }],
      };
    });
    sent++;
  }
  return sent;
}

type TimetableRow = {
  id: number; name: string; wday: string; period: number; classroom: string | null; attendance_id?: number | null;
  start_time?: string | null; end_time?: string | null;
  /** 出席の受付の始まり・終わり（授業の開始から何分。null なら既定） */
  attend_open?: number | null; attend_close?: number | null;
};

async function runClassReminders(supabase: SupabaseClient, now: Date) {
  // 出席の受付の時間でなければ、全員の時間割は読まない
  // （本来の時限と、管理者が調整した開始時刻・受付の時刻のすべてを見る）
  const { data: shifted, error: shiftedError } = await supabase
    .from("lms_course_defaults")
    .select("start_time, period_times, attend_open, attend_close")
    .or("start_time.not.is.null,period_times.not.is.null,attend_open.not.is.null,attend_close.not.is.null");
  if (shiftedError) throw shiftedError;
  // 今日のイレギュラーな授業回（補講・臨時授業・時刻の変更）の開始時刻も見る
  const today = toJst(now).date;
  const { data: todayExceptions, error: exError } = await supabase
    .from("class_events")
    .select("period_times")
    .neq("kind", "break")
    .eq("start_date", today)
    .not("period_times", "is", null);
  if (exError) throw exError;
  // 調整した開始時刻（以前の形の start_time と、時限ごとの period_times の start、今日のイレギュラーな授業回）
  const extraStarts = [
    ...(shifted ?? []).flatMap((r) => [
      r.start_time as string | null,
      ...Object.values((r.period_times ?? {}) as Record<string, { start?: string }>).map((t) => t?.start ?? null),
    ]),
    ...(todayExceptions ?? []).flatMap((r) =>
      Object.values((r.period_times ?? {}) as Record<string, { start?: string }>).map((t) => t?.start ?? null)),
  ];
  const windows = (shifted ?? [])
    .filter((r) => r.attend_open != null || r.attend_close != null)
    .map((r) => ({ open: r.attend_open as number | null, close: r.attend_close as number | null }));
  if (!isNearAnyClassStart(now, extraStarts, windows)) return 0;

  const { data: profiles, error } = await supabase
    .from("profiles")
    .select("user_id")
    .eq("class_start_action", "notify");
  if (error) throw error;

  let sent = 0;
  for (const { user_id } of profiles ?? []) {
    const { data: timetable, error: ttError } = await supabase.rpc("get_effective_timetable", { p_user_id: user_id });
    if (ttError) {
      console.error(`時間割の取得に失敗 (${user_id}):`, ttError);
      continue;
    }
    // 今日のイレギュラーな授業回（休講・変更・補講）を当てはめてから、開始前の授業を探す。
    // 休み（長期休み・休校日）の日は、いつもの授業を知らせない（補講・臨時授業は知らせる）。
    // 臨時授業の名前は言語ごとに訳があるので、言語ごとに読む（英語は、英語の端末に送るときだけ読む）
    const rowsByLang = new Map<Lang, Promise<TimetableRow[]>>();
    const rowsFor = (lang: Lang) => {
      if (!rowsByLang.has(lang)) {
        rowsByLang.set(lang, (async () => {
          const { data: exceptions, error: exListError } = await supabase.rpc("get_class_exceptions", { p_user_id: user_id, p_from: today, p_to: today, p_lang: lang });
          if (exListError) console.error(`イレギュラーな授業回の取得に失敗 (${user_id}):`, exListError);
          const { data: breaks, error: breakError } = await supabase.rpc("get_school_breaks", { p_user_id: user_id, p_from: today, p_to: today, p_lang: lang });
          if (breakError) console.error(`休みの取得に失敗 (${user_id}):`, breakError);
          return applyExceptionsForDate(
            (timetable as TimetableRow[] | null) ?? [], (exceptions as ClassException[] | null) ?? [], today,
            (breaks as SchoolBreak[] | null) ?? [],
          ) as TimetableRow[];
        })());
      }
      return rowsByLang.get(lang)!;
    };
    const todayRows = await rowsFor("ja");
    // 開始時刻は授業ごと（管理者が調整していればその時刻）
    // 受付の時刻は授業ごと（既定は開始 5 分前〜5 分後）。受付が始まったら知らせる
    for (const { row: subject, date, startLabel, openLabel, closeLabel } of dueClasses(now, todayRows)) {
      if (!(await claim(supabase, user_id, "class", `${date}:${subject.period}`))) continue;

      // QR を読み取るボタンはスマホだけ（パソコンのカメラで QR は読まないため）
      await sendToUser(supabase, user_id, async ({ lang, mobile }) => {
        const t = messages(lang);
        // 臨時授業の名前は、その言語の訳（なければ日本語）。LMS の授業は LMS の名前のまま
        const name = lang === "ja" ? subject.name
          : (await rowsFor(lang)).find((r) => r.id === subject.id && r.period === subject.period)?.name ?? subject.name;
        return {
          title: t.classTitle(subject.period, name),
          body: t.classBody(openLabel, closeLabel, startLabel, subject.classroom),
          // 本文を押したとき（iPhone は通知にボタンがないので必ずこちら）: FMS の時間割を開き、その授業の行（パスワード欄）へ移る
          // 臨時授業（id が負の数）は LMS にないので、出席ページのリンクは付けない
          url: localeUrl(lang, "/mypage?" + new URLSearchParams({
            tab: "timetable", attend: "1", name, period: String(subject.period),
            start: startLabel, room: subject.classroom ?? "", link: subject.id > 0 ? classUrl(subject.id, subject.attendance_id) : "",
          }).toString()),
          tag: `class:${date}:${subject.period}`,
          // 通知の上で出席のしかたを選ぶ（ボタンは対応する端末だけ）
          actions: [
            ...(subject.id > 0 ? [{ action: "attend", title: t.attendPage }] : []),
            ...(mobile ? [{ action: "qr", title: t.scanQr }] : []),
          ],
          actionUrls: {
            ...(subject.id > 0 ? { attend: classUrl(subject.id, subject.attendance_id) } : {}),
            ...(mobile ? { qr: localeUrl(lang, "/mypage?tab=timetable&scan=1") } : {}),
          },
        };
      });
      sent++;
    }
  }
  return sent;
}

Deno.serve(async (req) => {
  if (!schedulerSecret) {
    console.error("🚨 NOTIFY_SCHEDULER_SECRET が設定されていません");
    return new Response("Not configured", { status: 500 });
  }
  if (!timingSafeEqual(req.headers.get("x-scheduler-secret") ?? "", schedulerSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const now = new Date();

  // 片方が失敗してももう片方は実行する
  const [deadline, klass] = await Promise.allSettled([
    runDeadlineReminders(supabase, now),
    runClassReminders(supabase, now),
  ]);
  for (const r of [deadline, klass]) if (r.status === "rejected") console.error("🚨", r.reason);

  return Response.json({
    deadline: deadline.status === "fulfilled" ? deadline.value : "error",
    class: klass.status === "fulfilled" ? klass.value : "error",
  });
});
