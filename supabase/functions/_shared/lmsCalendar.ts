// supabase/functions/_shared/lmsCalendar.ts
// LMS（Moodle）のカレンダーの「アクションイベント」を、課題の一覧に出す形へ変える。
// fetch-lms-assignments で使う（画面からは使わない。テストのためにここに置く）。

/** Moodle の返すイベントのうち、使うところだけ */
export type MoodleActionEvent = {
  id: number;
  name: string;
  description?: string;
  modulename?: string;
  instance?: number;
  eventtype?: string;
  timestart?: number;
  timeduration?: number;
  timesort: number;
  url?: string;
  action?: { url?: string };
  course?: { id?: number; shortname?: string; fullname?: string };
};

export type LmsCalendarItem = {
  id: number;
  name: string;
  description: string;
  /** 秒 */
  start: number;
  /** 秒。締切のないものは start と同じ */
  end: number;
  courseShortname: string;
  courseId: number | null;
  courseName: string;
  url: string;
  noDeadline: boolean;
  /** 活動の種類（questionnaire など） */
  modulename: string;
  /** 活動のページの id（url の ?id=）。分からなければ null */
  cmid: number | null;
};

/** 活動のページの URL（…/view.php?id=<cmid>）から cmid を取り出す */
export function cmidFromUrl(url: string | undefined): number | null {
  if (!url) return null;
  try {
    const id = Number(new URL(url).searchParams.get("id"));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

/**
 * アンケートに回答済みか。Open LMS のアプリと同じ画面（tool_mobile_get_content の
 * mod_questionnaire・mobile_view_activity）の HTML に、「提出済み」の文言と回答の日時が入っていれば回答済み。
 */
export const isQuestionnaireSubmitted = (html: string) => html.includes("plugin.mod_questionnaire.submitted");

/**
 * イベントを課題の一覧に出すものへ変える。
 * - 課題（assign）は mod_assign_get_assignments で取るので除く。種類（eventtype）では分けない
 *   （"due" はフォーラムの締切にも使われるため）
 * - 「受付開始」（open）は次のように扱う
 *   - 長さ（timeduration）がある：受付の期間が短い（5 日以内）ので、開始と締切が 1 件にまとまっている。
 *     締切は「開始 ＋ 長さ」
 *   - 長さがなく、同じ活動の締切（close など）もある：締切のほうで出すので、開始は除く
 *   - 長さがなく、締切もない：締切のない活動。「締切なし」として出す
 */
export function toLmsCalendarItems(events: MoodleActionEvent[], lmsBase: string): LmsCalendarItem[] {
  const key = (e: MoodleActionEvent) => `${e.modulename ?? ""}:${e.instance ?? e.id}`;
  const own = events.filter((e) => e.modulename !== "assign" && e.timesort);
  const hasDeadline = new Set(own.filter((e) => e.eventtype !== "open").map(key));

  return own.flatMap((e) => {
    const isOpen = e.eventtype === "open";
    const duration = Number(e.timeduration) || 0;
    if (isOpen && duration <= 0 && hasDeadline.has(key(e))) return [];
    const start = isOpen ? (Number(e.timestart) || e.timesort) : e.timesort;
    return [{
      id: e.id,
      name: e.name,
      description: e.description ?? "",
      start,
      end: isOpen && duration > 0 ? start + duration : e.timesort,
      courseShortname: e.course?.shortname ?? "",
      courseId: typeof e.course?.id === "number" ? e.course.id : null,
      courseName: e.course?.fullname ?? "",
      url: e.url || e.action?.url || `${lmsBase}/calendar/view.php?view=day&time=${e.timesort}`,
      noDeadline: isOpen && duration <= 0,
      modulename: e.modulename ?? "",
      cmid: cmidFromUrl(e.url),
    }];
  });
}
