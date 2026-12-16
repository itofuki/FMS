/* src/lib/classExceptions.ts
 * イレギュラーな授業回（管理者が日付を指定して登録した休講・時刻や教室の変更・補講）と休みを、画面の時間割に当てはめる。
 * 当てはめ方は supabase/functions/_shared/exceptions.ts の resolveDay（授業前の通知・カレンダー連携と同じ 1 か所）。
 * ここでは画面の形（Subject）に直すだけ。画面では休講を消さずに「休講」として残す。
 */
import { supabase } from './supabaseClient';
import type { Subject, Day } from '../components/Timetable';
import type { SchoolBreak } from './schoolBreaks';
import type { Lang } from '../i18n/lang';
import { isPlaced, resolveDay, type ClassException, type ClassSlot } from '../../supabase/functions/_shared/exceptions';

export type { ClassException };

/** 自分に関係するイレギュラーな授業回（from〜to）。臨時授業の名前とメモは lang の訳（なければ日本語） */
export async function fetchClassExceptions(userId: string, from: string, to: string, lang: Lang = 'ja'): Promise<ClassException[]> {
  const { data, error } = await supabase.rpc('get_class_exceptions', { p_user_id: userId, p_from: from, p_to: to, p_lang: lang });
  if (error) {
    console.error('イレギュラーな授業回の取得に失敗:', error);
    return [];
  }
  return (data ?? []) as ClassException[];
}

const courseOf = (s: Subject) => Number(s.id.split('-')[0]);

const slotOf = (s: Subject): ClassSlot => ({
  courseId: courseOf(s), name: s.name, teacher: s.teacher, period: s.period, classroom: s.classroom,
  startTime: s.startTime ?? null, endTime: s.endTime ?? null, attendanceId: s.attendanceId ?? null,
  attendOpen: s.attendOpen ?? null, attendClose: s.attendClose ?? null,
});

/**
 * ある日（date・曜日 day）のいつもの授業に、休みとその日のイレギュラーな授業回を当てはめる（当てはめ方は resolveDay）。
 * 休講になった授業は、一覧から除く。
 * allSubjects は、補講のコースのいつもの教室・先生を探すのに使う（週のすべての授業）。
 */
export function applyClassExceptions(
  daySubjects: Subject[], exceptions: ClassException[], date: string, day: Day, allSubjects: Subject[],
  breaks?: SchoolBreak[],
): Subject[] {
  return resolveDay(daySubjects, allSubjects, exceptions, date, breaks, slotOf).flatMap((r): Subject[] => {
    // 休講の授業は画面に何も出さない（授業前の通知・カレンダー連携と同じ）
    if (!isPlaced(r)) return r.kind === 'cancel' ? [] : [{ ...r.row }];
    const { slot } = r;
    return [{
      // 臨時授業（course_id が負の数）は「x」で始まる id にする（「-」で区切って読むため、負の数にしない）
      id: slot.courseId < 0 ? `x${-slot.courseId}-${day}-${slot.period}-extra` : `${slot.courseId}-${day}-${slot.period}${r.kind === 'extra' ? '-extra' : ''}`,
      name: slot.name,
      teacher: slot.teacher ?? '',
      wday: day,
      period: slot.period,
      classroom: slot.classroom ?? '',
      attendanceId: slot.attendanceId,
      startTime: slot.startTime,
      endTime: slot.endTime,
      attendOpen: slot.attendOpen,
      attendClose: slot.attendClose,
      status: r.kind,
      note: r.note,
      roomChanged: r.roomChanged,
      timeChanged: r.timeChanged,
      // いつもはこの時限にない（時限を動かした・補講）
      periodMoved: r.periodMoved,
    }];
  });
}
