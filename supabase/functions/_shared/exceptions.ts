// supabase/functions/_shared/exceptions.ts
// ある日の時間割を決める（いつもの授業 → 休み → 休講・変更・補講）。考え方はここ 1 か所だけに書く。
// 純粋関数のみ（Deno / Vite / Vitest のどこからでも読み込める）。
//   - resolveDay            : 当てはめの本体（どの形の時間割の行にも使える）
//   - applyExceptionsForDate: 授業前の通知・カレンダー連携用（休講はなくす）
//   - 画面の時間割は src/lib/classExceptions.ts の applyClassExceptions（休講は「休講」として残す）が、resolveDay を使う

/** get_class_exceptions の 1 行 */
export type ClassException = {
  id: number;
  course_id: number;
  name: string;
  date: string; // YYYY-MM-DD
  kind: "change" | "cancel" | "extra";
  /** その日の授業の時限（変更: 動かした先も含めたその日の時限 / 休講: 休む時限 / 補講: 足す時限）。空なら既定値の時限すべて */
  periods: number[] | null;
  /** 時限ごとの時刻（既定値と違う時限だけ） */
  period_times: Record<string, { start?: string; end?: string; room?: string }> | null;
  classroom: string | null;
  note: string | null;
  attendance_id: number | null;
};

/** 時間割の 1 行（get_effective_timetable と同じ形） */
export type TimetableRowLike = {
  id: number;
  name: string;
  wday: string;
  period: number;
  classroom: string | null;
  teacher?: string | null;
  attendance_id?: number | null;
  start_time?: string | null;
  end_time?: string | null;
  /** 出席の受付の始まり・終わり（授業の開始から何分。null なら既定） */
  attend_open?: number | null;
  attend_close?: number | null;
  /** イレギュラーな授業回で変わった・足されたもの（当てはめた結果にだけ付く） */
  exception?: "change" | "extra";
  /** イレギュラーな授業回のメモ */
  exception_note?: string | null;
};

/** get_school_breaks の 1 行（休み: 長期休み・休校日。両端の日を含む） */
export type SchoolBreak = {
  id: number;
  name: string;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  note: string | null;
};

/** その日が入っている休み（なければ undefined） */
export function breakOn(breaks: SchoolBreak[] | null | undefined, date: string): SchoolBreak | undefined {
  return (breaks ?? []).find((b) => b.start_date <= date && date <= b.end_date);
}

const WDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** YYYY-MM-DD の曜日（Mon など） */
export function wdayOfDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return WDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** 当てはめに使う、いつもの授業の 1 コマ（どの形の行からでも作る） */
export type ClassSlot = {
  courseId: number;
  name: string;
  teacher: string | null;
  period: number;
  classroom: string | null;
  startTime: string | null;
  endTime: string | null;
  attendanceId: number | null;
  /** 出席の受付の始まり・終わり（授業の開始から何分。null なら既定） */
  attendOpen: number | null;
  attendClose: number | null;
};

/**
 * 当てはめた結果の 1 コマ。
 *   - regular / cancel : いつもの授業の行（row）をそのまま使う。cancel は休講になったもの
 *   - change / extra   : 変更・補講で入った授業（slot）。same はその時限のいつもの行（なければ null）
 */
export type ResolvedSlot<T> = KeptSlot<T> | PlacedSlot<T>;
/** いつもの授業（休講になったものも） */
export type KeptSlot<T> = { kind: "regular" | "cancel"; row: T; note: string | null };
/** 変更・補講で入った授業 */
export type PlacedSlot<T> = {
  kind: "change" | "extra";
  slot: ClassSlot;
  same: T | null;
  note: string | null;
  /** その日だけ教室・時刻が変わったか、いつもはない時限に動かしたか */
  roomChanged: boolean;
  timeChanged: boolean;
  periodMoved: boolean;
};

/** 変更・補講で入った授業か */
export const isPlaced = <T>(r: ResolvedSlot<T>): r is PlacedSlot<T> => r.kind === "change" || r.kind === "extra";

/**
 * ある日（date）の授業を決める（1 つの授業・1 日につき 1 件）。
 * dayRows はその日の曜日のいつもの授業、weekRows は週のすべての授業（補講のコースの名前・先生・教室を探す）。
 *   - 休み（breaks）の日は、いつもの授業はない。その日のイレギュラーな授業回（補講・臨時授業など）だけになる
 *   - cancel : periods の時限（空ならその日の全時限）を休講にする
 *   - change : その日のその授業を、periods の時限（空ならいつもの時限のまま）に置き換える。
 *              時刻は period_times にある時限だけ変え、ない時限はいつもの時刻。教室は 時限ごとの教室 > 全体の教室 > いつもの教室
 *   - extra  : 補講・振替として periods の時限に授業を足す（同じ時限にほかの授業があれば置き換える）
 */
export function resolveDay<T>(
  dayRows: T[], weekRows: T[], exceptions: ClassException[], date: string, breaks: SchoolBreak[] | null | undefined,
  slotOf: (row: T) => ClassSlot,
): ResolvedSlot<T>[] {
  let day: ResolvedSlot<T>[] = breakOn(breaks, date) ? [] : dayRows.map((row) => ({ kind: "regular" as const, row, note: null }));
  const courseOf = (r: ResolvedSlot<T>) => (isPlaced(r) ? r.slot.courseId : slotOf(r.row).courseId);
  const periodOf = (r: ResolvedSlot<T>) => (isPlaced(r) ? r.slot.period : slotOf(r.row).period);

  for (const e of exceptions.filter((x) => x.date === date)) {
    // その日のこの授業のいつもの行（休講にしたものも含む）
    const mine = day.flatMap((r) => !isPlaced(r) && slotOf(r.row).courseId === e.course_id ? [r.row] : []);
    const regularRow = mine[0] ?? weekRows.find((r) => slotOf(r).courseId === e.course_id);
    const regular = regularRow ? slotOf(regularRow) : null;
    const timeOf = (p: number, key: "start" | "end") => e.period_times?.[String(p)]?.[key] || null;
    const roomOf = (p: number) => e.period_times?.[String(p)]?.room?.trim() || e.classroom || null;

    if (e.kind === "cancel") {
      day = day.map((r) => (!isPlaced(r) && r.kind === "regular" && courseOf(r) === e.course_id && (e.periods == null || e.periods.includes(periodOf(r)))
        ? { kind: "cancel" as const, row: r.row, note: e.note } : r));
      continue;
    }
    if (e.kind !== "change" && e.kind !== "extra") continue;
    const periods = e.periods ?? mine.map((r) => slotOf(r).period);
    // 変更はその日のその授業をすべて置き換える。補講は足す時限にあるほかの授業も置き換える
    day = day.filter((r) => !(e.kind === "change" && courseOf(r) === e.course_id) && !periods.includes(periodOf(r)));
    for (const p of periods) {
      const sameRow = mine.find((r) => slotOf(r).period === p) ?? null;
      const same = sameRow ? slotOf(sameRow) : null;
      const usualRoom = same?.classroom ?? regular?.classroom ?? null;
      day.push({
        kind: e.kind,
        slot: {
          courseId: e.course_id,
          name: regular?.name ?? e.name,
          teacher: regular?.teacher ?? null,
          period: p,
          classroom: roomOf(p) ?? usualRoom,
          startTime: timeOf(p, "start") ?? same?.startTime ?? null,
          endTime: timeOf(p, "end") ?? same?.endTime ?? null,
          attendanceId: e.attendance_id ?? regular?.attendanceId ?? null,
          // 受付の時刻は、その授業の既定値のまま（開始時刻が変われば、受付もいっしょに動く）
          attendOpen: same?.attendOpen ?? regular?.attendOpen ?? null,
          attendClose: same?.attendClose ?? regular?.attendClose ?? null,
        },
        same: sameRow,
        note: e.note,
        roomChanged: !!roomOf(p) && roomOf(p) !== usualRoom,
        timeChanged: !!(timeOf(p, "start") || timeOf(p, "end")),
        periodMoved: e.kind === "change" && !same,
      });
    }
  }
  return day.sort((a, b) => periodOf(a) - periodOf(b));
}

/**
 * 授業前の通知・カレンダー連携用: ある日（date）のいつもの授業（rows のうちその曜日のもの）に、休み・イレギュラーな授業回を当てはめる。
 * 休講になった授業はなくす。当てはめ方は resolveDay
 */
export function applyExceptionsForDate<T extends TimetableRowLike>(
  rows: T[], exceptions: ClassException[], date: string, breaks?: SchoolBreak[] | null,
): (T | TimetableRowLike)[] {
  const wday = wdayOfDate(date);
  const slotOf = (r: T): ClassSlot => ({
    courseId: r.id, name: r.name, teacher: r.teacher ?? null, period: r.period, classroom: r.classroom,
    startTime: r.start_time ?? null, endTime: r.end_time ?? null, attendanceId: r.attendance_id ?? null,
    attendOpen: r.attend_open ?? null, attendClose: r.attend_close ?? null,
  });
  return resolveDay(rows.filter((r) => r.wday === wday), rows, exceptions, date, breaks, slotOf).flatMap((r): (T | TimetableRowLike)[] => {
    if (!isPlaced(r)) return r.kind === "cancel" ? [] : [{ ...r.row }];
    return [{
      id: r.slot.courseId,
      name: r.slot.name,
      wday,
      period: r.slot.period,
      classroom: r.slot.classroom,
      teacher: r.slot.teacher,
      attendance_id: r.slot.attendanceId,
      start_time: r.slot.startTime,
      end_time: r.slot.endTime,
      attend_open: r.slot.attendOpen,
      attend_close: r.slot.attendClose,
      exception: r.kind,
      exception_note: r.note,
    }];
  });
}
