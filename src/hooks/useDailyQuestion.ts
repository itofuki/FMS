/* src/hooks/useDailyQuestion.ts
 * 今日の1問（基本情報技術者試験）のデータ: 今日の問題・答えた記録・テスト対策に並べる問題集。
 * 画面は src/components/DailyQuestion.tsx。
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toYmd } from '../lib/schedule';
import { addDays, loadFeQuestions, questionIndexFor, streakOf, useDailyHistory, type FeQuestion } from '../lib/dailyQuestion';
import { useT } from '../i18n';

/** その日の問題 */
const questionOn = (questions: FeQuestion[], ymd: string) => questions[questionIndexFor(ymd, questions.length)];

/** 今日の問題・答え・続けた日数 */
export function useToday() {
  const today = toYmd(new Date());
  const { data: questions } = useQuery({ queryKey: ['feDailyQuestions'], queryFn: loadFeQuestions, staleTime: Infinity, gcTime: Infinity });
  const { history, record } = useDailyHistory();
  const question = questions ? questionOn(questions, today) : undefined;
  // 答えた記録が別の問題のもの（問題を足して並びが変わった日など）なら、まだ答えていないことにする
  const answer = question && history[today]?.id === question.id ? history[today] : undefined;
  return { today, questions, question, answer, streak: streakOf(history, today), history, record };
}

/** この 1 週間（今日を除く 6 日）の問題 */
const PAST_DAYS = 6;

export type FeDeckKey = 'today' | 'past';
/** status: 一覧に出す補足（今日の1問なら 正解・3日連続 など） */
export type FeDeck = { key: FeDeckKey; title: string; questions: FeQuestion[]; status?: string };

/** テスト対策に並べる問題集（今日の1問・この 1 週間の問題）。問題を読み込むまでは空 */
export function useFeDecks(): FeDeck[] {
  const { today, questions, question, answer, streak } = useToday();
  const tr = useT();
  return useMemo(() => {
    if (!questions || !question) return [];
    const past = Array.from({ length: PAST_DAYS }, (_, i) => questionOn(questions, addDays(today, -(i + 1))));
    const status = [answer ? (answer.correct ? tr.quiz.correct : tr.quiz.incorrect) : tr.daily.unanswered, streak >= 2 ? tr.daily.streak(streak) : ''].filter(Boolean).join(tr.common.sep);
    return [
      { key: 'today', title: tr.daily.title, questions: [question], status },
      { key: 'past', title: tr.daily.pastTitle, questions: past },
    ];
  }, [today, questions, question, answer, streak, tr]);
}
