/* src/components/Timetable.tsx
 * 時間割。課題ページと同じ考え方で作る:
 *   - 今日の授業はタイムライン（左に時刻、右に1枚ずつのカード）。昼休みや空きコマも表示
 *   - カード右上に状態のバッジ（授業中・次の授業・終了）、終わった授業は薄く
 *   - カードから出席ページ・その科目の課題へ
 *   - 広い画面では右の列に「次の授業」と「今日締切の課題」
 *   - 今日／週の切り替えは文字のボタン
 * ここには画面全体（タブの切り替え・データの読み込み）だけを置き、部品は timetable/ の下に分けている
 * （今日の一覧 TodayTimeline・週の表 WeekGrid・授業中の欄 NextClassCard・コースの一覧 CourseList など）。
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import { DailyQuestionCard } from './DailyQuestion';
import ChapterFrame, { CENTER_PANEL, LIST_GROUP, PAGE_GRID, SIDE_WIDGET } from './ChapterFrame';
import { applyClassExceptions, fetchClassExceptions, type ClassException } from '../lib/classExceptions';
import { breakOn, fetchSchoolBreaks, type SchoolBreak } from '../lib/schoolBreaks';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCurrentUser } from '../hooks/useCurrentUser';
import { useUnifiedAssignments } from '../hooks/useUnifiedAssignments';
import { useAttendance } from '../hooks/useAttendance';
import { useLmsIssue } from '../lib/lmsStatus';
import type { Subject as AssignmentSubject } from '../lib/assignments';
import { WEEKDAYS, weekdayOf, currentPeriodLabel, mondayOf, toYmd } from '../lib/schedule';
import './Timetable.css';
import { formatMonthDayWeekday, formatShortMonthDay, useLang, useT, type Lang } from '../i18n';
import { useNow } from './timetable/shared';
import { LmsIssueNotice } from './timetable/badges';
import { TodayTimeline } from './timetable/TodayTimeline';
import { WeekGrid } from './timetable/WeekGrid';
import { NextClassCard } from './timetable/NextClassCard';
import { CourseList } from './timetable/CourseList';
import type { Subject, Day } from './timetable/types';

// 授業の型は、ほかのファイル（MyPage・出席率・授業の変更）からもここで読む
export type { Subject, Day } from './timetable/types';

/** 「コース」タブ（マイコース）を出すか。作ってあるが、まだ出さない（使うときは true にする） */
const SHOW_COURSES_TAB = false;

// ------------------------------------------------------------------
// メイン
// ------------------------------------------------------------------

interface TimetableContainerProps {
  isWeeklyView: boolean;
  onChangeView: (weekly: boolean) => void;
  isProfileSet: boolean;
  weeklySubjects: Record<Day, Subject[]>;
  /** 課題数を出すための科目一覧（課題ページと同じもの） */
  subjects: AssignmentSubject[];
  /** 今週から eventsUntil までのイレギュラーな授業回（休講・時刻や教室の変更・補講・臨時授業） */
  exceptions?: ClassException[];
  /** 今週から eventsUntil までにかかる休み（長期休み・休校日） */
  breaks?: SchoolBreak[];
  /** exceptions・breaks を読んである最後の日（YYYY-MM-DD）。それより先の週は、開いたときに読む */
  eventsUntil?: string;
}

const NO_EXCEPTIONS: ClassException[] = [];
const NO_BREAKS: SchoolBreak[] = [];

/** 月曜（YYYY-MM-DD）から、その週の各曜日の日付 */
function datesFromMonday(mon: string): Record<Day, string> {
  const monday = new Date(`${mon}T12:00:00`);
  return Object.fromEntries(WEEKDAYS.map((d, i) => {
    const x = new Date(monday); x.setDate(monday.getDate() + i);
    return [d, toYmd(x)];
  })) as Record<Day, string>;
}

/** ある週（mon〜fri）の授業の変更・臨時授業と休みを、まとめて読む（どの週の分か mon も返す） */
async function fetchWeekEvents(userId: string, mon: string, fri: string, lang: Lang) {
  const [exceptions, breaks] = await Promise.all([fetchClassExceptions(userId, mon, fri, lang), fetchSchoolBreaks(userId, mon, fri, lang)]);
  return { mon, exceptions, breaks };
}

export const TimetableContainer: React.FC<TimetableContainerProps> = ({
  isWeeklyView, onChangeView, isProfileSet, weeklySubjects: regularWeek, subjects, exceptions = NO_EXCEPTIONS, breaks = NO_BREAKS, eventsUntil,
}) => {
  const now = useNow();
  const today = weekdayOf(now);
  const tr = useT();
  const lang = useLang();
  // 今週（土日は次の週）の各曜日の日付と、その日のイレギュラーな授業回（休講・変更・補講）を当てはめた時間割
  const todayYmd = toYmd(now);
  const weekDates = useMemo(() => {
    const monday = mondayOf(new Date(`${todayYmd}T12:00:00`));
    return Object.fromEntries(WEEKDAYS.map((d, i) => {
      const x = new Date(monday); x.setDate(monday.getDate() + i);
      return [d, toYmd(x)];
    })) as Record<Day, string>;
  }, [todayYmd]);
  const weeklySubjects = useMemo(() => {
    const all = Object.values(regularWeek).flat();
    return Object.fromEntries(WEEKDAYS.map((d) => [d, applyClassExceptions(regularWeek[d] ?? [], exceptions, weekDates[d], d, all, breaks)])) as Record<Day, Subject[]>;
  }, [regularWeek, exceptions, breaks, weekDates]);
  const todaySubjects = useMemo(() => (today ? weeklySubjects[today] ?? [] : []), [today, weeklySubjects]);
  // 今日が休み（長期休み・休校日）なら、その休み（土日は出さない）
  const todayBreak = today ? breakOn(breaks, todayYmd) : undefined;

  // 「コース」タブを開いているか
  const [showCourses, setShowCourses] = useState(false);
  // 通知から来たときに「今日」を出す
  const showToday = useCallback(() => { setShowCourses(false); onChangeView(false); }, [onChangeView]);
  // 週の表で見ている週（0 = 今週、1 = 次の週…）。今日・次の授業はいつも今週
  const [weekOffset, setWeekOffset] = useState(0);
  const datesOfWeek = useCallback((offset: number) => {
    const monday = mondayOf(new Date(`${todayYmd}T12:00:00`));
    monday.setDate(monday.getDate() + offset * 7);
    return datesFromMonday(toYmd(monday));
  }, [todayYmd]);
  const shownDates = useMemo(() => (weekOffset === 0 ? weekDates : datesOfWeek(weekOffset)), [weekOffset, weekDates, datesOfWeek]);

  // 予定（休み・授業の変更・臨時授業）は、eventsUntil の日までは最初にまとめて読んである（exceptions・breaks）。
  // その範囲の週は、手元のデータから計算するだけ（読み込み待ちがないので、ちらつかない）。
  // 範囲より先の週だけ、開いたときに読む。読み終わるまでは前に出していた週をそのまま出す
  // （「まだ読んでいない」を「予定はない」として、いつもの授業を出さない）
  const covered = weekOffset === 0 || (!!eventsUntil && shownDates.Fri <= eventsUntil);
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const weekQuery = useCallback((dates: Record<Day, string>) => ({
    queryKey: ['weekEvents', dates.Mon, dates.Fri, lang],
    queryFn: () => fetchWeekEvents(user!.id, dates.Mon, dates.Fri, lang),
    staleTime: 5 * 60 * 1000,
  }), [user, lang]);
  const farWeek = useQuery({ ...weekQuery(shownDates), enabled: !covered && !!user, placeholderData: keepPreviousData });
  // 範囲より先を見ているときは、その次の週も先に読んでおく
  useEffect(() => {
    const next = datesOfWeek(weekOffset + 1);
    if (user && eventsUntil && next.Fri > eventsUntil) queryClient.prefetchQuery(weekQuery(next));
  }, [user, queryClient, weekQuery, datesOfWeek, weekOffset, eventsUntil]);
  const farEvents = covered ? null : farWeek.data ?? null;
  const loadingWeek = !covered && (!farWeek.data || farWeek.isPlaceholderData);
  // 出す週: 範囲の中なら見ている週。範囲の外は読んだ週（まだ何も読んでいなければ、その前の週＝範囲の最後の週）
  const gridDates = useMemo(
    () => (covered ? shownDates : farEvents ? datesFromMonday(farEvents.mon) : datesOfWeek(weekOffset - 1)),
    [covered, shownDates, farEvents, datesOfWeek, weekOffset],
  );
  const shownBreaks = farEvents ? farEvents.breaks : breaks;
  const shownWeek = useMemo(() => {
    if (gridDates.Mon === weekDates.Mon) return weeklySubjects;
    const all = Object.values(regularWeek).flat();
    const ex = farEvents ? farEvents.exceptions : exceptions;
    return Object.fromEntries(WEEKDAYS.map((d) => [d, applyClassExceptions(regularWeek[d] ?? [], ex, gridDates[d], d, all, shownBreaks)])) as Record<Day, Subject[]>;
  }, [gridDates, weekDates, weeklySubjects, regularWeek, farEvents, exceptions, shownBreaks]);
  const { items } = useUnifiedAssignments(subjects);
  const lmsIssue = useLmsIssue();
  // 出席率（LMS の出欠）。1 日 1 回取得し、端末にキャッシュする
  const attendance = useAttendance(useMemo(() => Object.values(weeklySubjects).flat(), [weeklySubjects]));

  // 今が何限か（1〜6限の授業時間中だけ出す）
  const periodLabel = currentPeriodLabel(now, lang);
  // 列の見出しの補足: 日付・時刻・何限か
  const meta = (
    <span className="text-[15px] font-bold text-fg tabular-nums">
      {formatMonthDayWeekday(lang, now)}
      <span className="ml-2 text-fg-muted">{String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}</span>
      {periodLabel && <span className="ml-2 text-accent">{periodLabel}</span>}
    </span>
  );
  // 列の見出しの下線タブ: 今日 / 週
  // 列の見出しの下線タブ: 今日 / 週 / コース（Open LMS のアプリの「マイコース」にあたる、今学期のコースの一覧）
  const tabs = [
    { key: 'today', label: tr.timetable.tabToday, active: !isWeeklyView && !showCourses, onSelect: () => { setShowCourses(false); onChangeView(false); } },
    { key: 'week', label: tr.timetable.tabWeek, active: isWeeklyView && !showCourses, onSelect: () => { setShowCourses(false); onChangeView(true); } },
    ...(SHOW_COURSES_TAB ? [{ key: 'courses', label: tr.timetable.tabCourses, active: showCourses, onSelect: () => setShowCourses(true) }] : []),
  ];

  if (!isProfileSet) {
    return (
      <ChapterFrame title={tr.timetable.title} meta={meta}>
        <div className="text-center py-10 px-4">
          {/* LMS のコースから時間割を作れなかったとき（取り込み前・曜日や時限が読み取れないコースだけのときなど） */}
          <h2 className="text-xl font-semibold text-fg mb-2">{tr.timetable.emptyTitle}</h2>
          <p className="text-fg-muted mb-6">{tr.timetable.emptyBody}</p>
          <Link to="?tab=setting" className="inline-flex items-center gap-2 bg-accent-solid hover:bg-accent-solid-hover text-on-accent font-bold py-3 px-6 rounded-lg transition-colors">
            <span>{tr.timetable.openSettings}</span>
            <FiArrowRight />
          </Link>
        </div>
      </ChapterFrame>
    );
  }

  return (
    <ChapterFrame title={tr.timetable.title} meta={meta} tabs={tabs} bare>
      <div className={PAGE_GRID}>
        {/* 右の列（スマホでは見出しのすぐ下）: 授業中・次の授業。週の表のときは出さない（表を広く使う）。
            通知から来たときの出席の選択・QR の読み取りはこの中で扱うので、消さずに隠すだけにする */}
        <div className="lg:order-2 lg:sticky lg:top-3 flex flex-col gap-3">
          <aside data-attend-card className={`${SIDE_WIDGET} ${isWeeklyView || showCourses ? '!hidden' : 'hidden lg:block'}`}>
            <NextClassCard subjects={todaySubjects} now={now} attendance={attendance} onShowToday={showToday} holiday={todayBreak} />
          </aside>
          {/* 今日の1問（基本情報技術者試験）。スマホでは今日の授業の下に出す */}
          <aside className={`lg:order-3 rounded-2xl bg-surface-2 dark:bg-bg overflow-hidden ${isWeeklyView || showCourses ? '!hidden' : 'hidden lg:block'}`}>
            <DailyQuestionCard variant="side" />
          </aside>
        </div>
        {/* 真ん中の列: 白い 1 枚の面に、今日の授業（区切り線）または週の表 */}
        <div className={CENTER_PANEL}>
          {lmsIssue && <div className="px-3 pt-3"><LmsIssueNotice issue={lmsIssue} /></div>}
          {showCourses ? (
            <CourseList weeklySubjects={regularWeek} attendance={attendance} assignments={items} />
          ) : isWeeklyView ? (
            <>
              {/* 週の切り替え（前の週・次の週・今週） */}
              <div className="flex items-center justify-between gap-2 px-2 sm:px-4 pt-2 sm:pt-3">
                {/* 今週より前には戻らない（課題のカレンダーと同じ） */}
                <button type="button" onClick={() => setWeekOffset((w) => Math.max(0, w - 1))} disabled={weekOffset <= 0} aria-label={tr.timetable.prevWeek} className="w-9 h-9 rounded-full flex items-center justify-center text-fg hover:bg-surface-3 transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-default"><FiChevronLeft size={20} /></button>
                <div className="flex items-center gap-2">
                  <p className="text-[15px] font-bold text-fg tabular-nums">
                    {formatShortMonthDay(lang, shownDates.Mon)}{tr.timetable.rangeSep}{formatShortMonthDay(lang, shownDates.Fri)}
                  </p>
                  <button
                    type="button"
                    onClick={() => setWeekOffset(0)}
                    disabled={weekOffset === 0}
                    aria-label={weekOffset === 0 ? tr.timetable.showingThisWeek : tr.timetable.backToThisWeek}
                    className="inline-flex items-center h-7 px-3 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-default"
                  >
                    <span className="pill-text text-xs font-bold">{tr.timetable.thisWeek}</span>
                  </button>
                </div>
                <button type="button" onClick={() => setWeekOffset((w) => w + 1)} aria-label={tr.timetable.nextWeek} className="w-9 h-9 rounded-full flex items-center justify-center text-fg hover:bg-surface-3 transition-colors"><FiChevronRight size={20} /></button>
              </div>
              {/* 範囲より先の週を読んでいる間は、前に出していた週を少し薄くして出す */}
              <div className={`transition-opacity ${loadingWeek ? 'opacity-60' : ''}`} aria-busy={loadingWeek}>
                <WeekGrid weeklySubjects={shownWeek} now={now} dates={gridDates} isCurrentWeek={gridDates.Mon === weekDates.Mon} breaks={shownBreaks} />
              </div>
            </>
          ) : (
            <>
              <TodayTimeline subjects={todaySubjects} now={now} attendance={attendance} holiday={todayBreak} />
              {/* 今日の1問（スマホ）。広い画面では右の列に出す */}
              <section className={`${LIST_GROUP} lg:hidden`}><DailyQuestionCard variant="section" /></section>
            </>
          )}
        </div>
      </div>
    </ChapterFrame>
  );
};
