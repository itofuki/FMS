/* src/components/timetable/CourseList.tsx
 * 「コース」タブ（今学期の自分のコースの一覧）（時間割の画面〔../Timetable.tsx〕の部品）。
 */
import { useMemo, useState } from 'react';
import { FiCheckCircle, FiChevronRight } from 'react-icons/fi';
import { LIST_GROUP, LIST_GROUP_HEADING } from '../ChapterFrame';
import { supabase } from '../../lib/supabaseClient';
import CourseDetail from '../CourseDetail';
import type { UnifiedAssignment as UnifiedAssignmentItem } from '../../lib/assignments';
import { useQuery } from '@tanstack/react-query';
import { useCurrentUser } from '../../hooks/useCurrentUser';
import { type AttendanceMap } from '../../hooks/useAttendance';
import { WEEKDAYS } from '../../lib/schedule';
import { useLang, useT, weekdayShort } from '../../i18n';
import type { Subject, Day } from './types';

// ------------------------------------------------------------------
// コース（Open LMS のアプリの「マイコース」と同じく、今学期の自分のコースの一覧）
// ------------------------------------------------------------------

type MyCourse = { course_id: number; name: string; fullname: string; attendance_id: number | null };

/**
 * 今学期の自分のコース（LMS から取り込んだもの）。時間割に出る授業は曜日・時限の順に、
 * それ以外（お知らせ用など授業ではないコース・時間割に出さないコース）は「その他のコース」にまとめる。
 * 押すと、FMS の中でコースの内容（課題・お知らせ・資料）を見る画面を開く
 */
export function CourseList({ weeklySubjects, attendance, assignments }: { weeklySubjects: Record<Day, Subject[]>; attendance: AttendanceMap; assignments: UnifiedAssignmentItem[] }) {
  const user = useCurrentUser();
  const tr = useT();
  const lang = useLang();
  // 開いているコース（FMS の中でコースの内容を見る）
  const [opened, setOpened] = useState<MyCourse | null>(null);
  const { data: courses, isLoading } = useQuery({
    queryKey: ['myCourses', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from('user_lms_courses').select('course_id, name, fullname, attendance_id').eq('user_id', user!.id).order('name');
      if (error) throw error;
      return (data ?? []) as MyCourse[];
    },
  });

  // コースごとの曜日・時限（例: 月 1・2限 / 木 3限）と、並べる順（最初の曜日・時限）
  const slots = useMemo(() => {
    const map = new Map<number, { text: string[]; order: number }>();
    WEEKDAYS.forEach((d, di) => {
      const byCourse = new Map<number, number[]>();
      for (const s of weeklySubjects[d] ?? []) {
        const id = Number(s.id.split('-')[0]);
        byCourse.set(id, [...(byCourse.get(id) ?? []), s.period]);
      }
      for (const [id, periods] of byCourse) {
        const sorted = periods.sort((a, b) => a - b);
        const cur = map.get(id) ?? { text: [], order: di * 10 + sorted[0] };
        cur.text.push(tr.timetable.slot(weekdayShort(lang, di + 1), sorted.join(lang === 'en' ? ',' : '・')));
        map.set(id, cur);
      }
    });
    return map;
  }, [weeklySubjects, tr, lang]);

  if (isLoading || !courses) return <p className="px-5 py-10 text-center text-sm text-fg-muted">{tr.timetable.loading}</p>;
  if (courses.length === 0) return <p className="px-5 py-10 text-center text-sm text-fg-muted">{tr.timetable.noCourses}</p>;

  if (opened) {
    const slot = slots.get(opened.course_id);
    return (
      <CourseDetail
        course={{ course_id: opened.course_id, name: opened.name, slot: slot?.text.join(' / '), attendance: opened.attendance_id ? attendance[opened.attendance_id] : undefined }}
        assignments={assignments.filter((a) => a.subject_name === opened.name)}
        onBack={() => setOpened(null)}
      />
    );
  }

  const inTimetable = courses.filter((c) => slots.has(c.course_id)).sort((a, b) => slots.get(a.course_id)!.order - slots.get(b.course_id)!.order);
  const others = courses.filter((c) => !slots.has(c.course_id));

  const row = (c: MyCourse) => {
    const slot = slots.get(c.course_id);
    const summary = c.attendance_id ? attendance[c.attendance_id] : undefined;
    return (
      <li key={c.course_id}>
        <button
          type="button"
          onClick={() => { setOpened(c); document.querySelector('[data-scroll-root]')?.scrollTo({ top: 0 }); }}
          className="w-full text-left flex items-start gap-3 px-4 sm:px-5 py-3.5 hover:bg-surface-2 transition-colors"
        >
          <div className="flex-1 min-w-0">
            <p className="text-base font-bold text-fg leading-snug break-words">{c.name}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fg-muted">
              {slot && <span className="inline-flex items-center h-5 px-1.5 rounded bg-accent-soft text-accent text-xs font-bold"><span className="pill-text">{slot.text.join(' / ')}</span></span>}
              {summary && summary.percent !== null && (
                <span className="inline-flex items-center gap-1"><FiCheckCircle size={12} className="text-up" aria-hidden="true" />{tr.timetable.rateShort(Math.round(summary.percent))}</span>
              )}
            </div>
          </div>
          <FiChevronRight size={18} className="mt-1 flex-shrink-0 text-fg-subtle" aria-hidden="true" />
        </button>
      </li>
    );
  };

  return (
    <div>
      {inTimetable.length > 0 && (
        <section className={LIST_GROUP}>
          <h3 className={LIST_GROUP_HEADING}>{tr.timetable.inTimetable}<span className="text-sm font-normal text-fg-muted">{tr.timetable.count(inTimetable.length)}</span></h3>
          <ul className="divide-y divide-line">{inTimetable.map(row)}</ul>
        </section>
      )}
      {others.length > 0 && (
        <section className={LIST_GROUP}>
          <h3 className={LIST_GROUP_HEADING}>{tr.timetable.otherCourses}<span className="text-sm font-normal text-fg-muted">{tr.timetable.count(others.length)}</span></h3>
          <ul className="divide-y divide-line">{others.map(row)}</ul>
        </section>
      )}
    </div>
  );
}
