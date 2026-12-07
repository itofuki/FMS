// supabase/functions/notify-scheduler/index.ts
// pg_cron から毎分呼ばれ、課題の締切リマインダーと授業開始前の通知を送る。
// 認証: Supabase の JWT ではなく、共有シークレット（x-scheduler-secret）で検証する。
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sendToUser } from "../_shared/push.ts";
import {
  classUrl, dueClasses, formatRemaining, isDeadlineReminderDue, isNearAnyClassStart, toJst,
} from "../_shared/reminders.ts";
import { applyExceptionsForDate, type ClassException, type SchoolBreak } from "../_shared/exceptions.ts";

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

    await sendToUser(supabase, d.user_id, {
      title: `締切まで${formatRemaining(deadlineMs - now.getTime())}`,
      body: `「${d.title}」が未完了です。提出済みの場合はFMSを開くと更新されます。`,
      url: d.url || "/mypage?tab=assignments",
      tag: `deadline:${d.uid}`,
      actions: [{ action: "open", title: "開く" }, { action: "dismiss", title: "閉じる" }],
    });
    sent++;
  }
  return sent;
}

type TimetableRow = {
  id: number; name: string; wday: string; period: number; classroom: string | null; attendance_id?: number | null;
  start_time?: string | null; end_time?: string | null;
};

async function runClassReminders(supabase: SupabaseClient, now: Date) {
  // 授業の開始前でなければ、全員の時間割は読まない（本来の時限と、管理者が調整した開始時刻の両方を見る）
  const { data: shifted, error: shiftedError } = await supabase
    .from("lms_course_defaults")
    .select("start_time, period_times")
    .or("start_time.not.is.null,period_times.not.is.null");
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
  if (!isNearAnyClassStart(now, extraStarts)) return 0;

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
    // 今日のイレギュラーな授業回（休講・変更・補講）を当てはめてから、開始前の授業を探す
    const { data: exceptions, error: exListError } = await supabase.rpc("get_class_exceptions", { p_user_id: user_id, p_from: today, p_to: today });
    if (exListError) console.error(`イレギュラーな授業回の取得に失敗 (${user_id}):`, exListError);
    // 休み（長期休み・休校日）の日は、いつもの授業を知らせない（補講・臨時授業は知らせる）
    const { data: breaks, error: breakError } = await supabase.rpc("get_school_breaks", { p_user_id: user_id, p_from: today, p_to: today });
    if (breakError) console.error(`休みの取得に失敗 (${user_id}):`, breakError);
    const todayRows = applyExceptionsForDate(
      (timetable as TimetableRow[] | null) ?? [], (exceptions as ClassException[] | null) ?? [], today,
      (breaks as SchoolBreak[] | null) ?? [],
    ) as TimetableRow[];
    // 開始時刻は授業ごと（管理者が調整していればその時刻）
    for (const { row: subject, date, startLabel } of dueClasses(now, todayRows)) {
      if (!(await claim(supabase, user_id, "class", `${date}:${subject.period}`))) continue;

      await sendToUser(supabase, user_id, {
        title: `まもなく${subject.period}限「${subject.name}」`,
        body: `${startLabel} 開始${subject.classroom ? `（${subject.classroom}）` : ""}。押すと FMS の時間割が開き、パスワードか QR コードで出席できます。`,
        // 本文を押したとき（iPhone は通知にボタンがないので必ずこちら）: FMS の時間割を開き、その授業の行（パスワード欄）へ移る
        // 臨時授業（id が負の数）は LMS にないので、出席ページのリンクは付けない
        url: "/mypage?" + new URLSearchParams({
          tab: "timetable", attend: "1", name: subject.name, period: String(subject.period),
          start: startLabel, room: subject.classroom ?? "", link: subject.id > 0 ? classUrl(subject.id, subject.attendance_id) : "",
        }).toString(),
        tag: `class:${date}:${subject.period}`,
        // 通知の上で出席のしかたを選ぶ（ボタンは対応する端末だけ）
        actions: subject.id > 0
          ? [{ action: "attend", title: "出席ページ" }, { action: "qr", title: "QR を読み取る" }]
          : [{ action: "qr", title: "QR を読み取る" }],
        actionUrls: {
          ...(subject.id > 0 ? { attend: classUrl(subject.id, subject.attendance_id) } : {}),
          qr: "/mypage?tab=timetable&scan=1",
        },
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
