/* src/components/DailyQuestion.tsx
 * 今日の1問（基本情報技術者試験・IPA の公開問題）。
 *   - DailyQuestionCard : 時間割に出すカード（広い画面は右の列、スマホは今日の授業の下）。押すと下から出る画面で解ける
 *   - FeSession         : テスト対策の画面で、ほかの科目と同じく問題集（今日の1問・この 1 週間の問題）を 1 問ずつ解く
 * 問題は日付で決まるので全員同じ。答えた記録は端末に残す（src/lib/dailyQuestion.ts）。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, Group } from '@mantine/core';
import { FiArrowLeft, FiCheckCircle, FiCheckSquare, FiChevronRight, FiEdit3, FiRefreshCw, FiRotateCcw, FiXCircle } from 'react-icons/fi';
import { ExplanationBox, ResultBanner } from './QuizParts';
import { CHOICE_LABELS, type DailyAnswer, type FeBlock, type FeQuestion } from '../lib/dailyQuestion';
import { useToday, type FeDeck } from '../hooks/useDailyQuestion';
import { useDialog } from '../hooks/useDialog';
import { useLang, useT } from '../i18n';

// ---- 問題の表示 ----

function Block({ block }: { block: FeBlock }) {
  if (block.type === 'code') {
    return (
      <figure className="mt-3">
        {block.title && <figcaption className="mb-1 text-sm font-semibold text-fg-muted">{block.title}</figcaption>}
        <pre className="overflow-x-auto rounded-lg bg-surface border border-line px-3 py-2 text-[13px] leading-relaxed text-fg font-mono whitespace-pre-wrap break-words">{block.text}</pre>
      </figure>
    );
  }
  return (
    <figure className="mt-3">
      {block.caption && <figcaption className="mb-1 text-sm font-semibold text-fg-muted">{block.caption}</figcaption>}
      <div className="overflow-x-auto">
        <table className="text-sm border-collapse">
          {block.head && (
            <thead>
              <tr>{block.head.map((h, i) => <th key={i} className="border border-line bg-surface-3 px-2.5 py-1.5 font-semibold text-fg text-left whitespace-nowrap">{h}</th>)}</tr>
            </thead>
          )}
          <tbody>
            {block.rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} className="border border-line bg-surface px-2.5 py-1.5 text-fg whitespace-nowrap tabular-nums">{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.note && <p className="mt-1 text-xs text-fg-muted">{block.note}</p>}
    </figure>
  );
}

/**
 * 問題・選択肢・（答えたら）正解と解説（テスト対策のほかの科目と同じ見た目）。
 * answered があれば答えたあとの表示。onAnswer は選択肢を押したとき（答えたあとは押せない）。
 * actions は答えたあとに出すボタン（もう一度解く・次の問題へ など）
 */
export function QuestionView({ question, answered, onAnswer, actions }: { question: FeQuestion; answered?: number; onAnswer: (choice: number) => void; actions?: ReactNode }) {
  const tr = useT();
  const lang = useLang();
  const done = answered !== undefined;
  const correct = answered === question.answer;
  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      <div className="bg-surface-2/60 border border-line rounded-xl p-4 sm:p-5">
        <p className="text-[15px] sm:text-base font-bold leading-relaxed text-fg whitespace-pre-line break-words">{question.question}</p>
        {question.blocks?.map((b, i) => <Block key={i} block={b} />)}
      </div>

      <ul className="flex flex-col gap-2">
        {question.choices.map((c, i) => {
          const isAnswer = i === question.answer;
          const isPicked = i === answered;
          const state = !done
            ? 'border-line bg-surface-2/60 text-fg hover:border-accent'
            : isAnswer ? 'border-accent bg-accent-soft text-accent shadow-md' : isPicked ? 'border-down bg-down-soft text-down shadow-md' : 'border-line bg-surface-2/60 text-fg opacity-60';
          return (
            <li key={i}>
              <button
                type="button"
                disabled={done}
                onClick={() => onAnswer(i)}
                className={`w-full flex items-start gap-3 rounded-xl border px-3 py-3 sm:px-4 text-left font-medium transition-colors disabled:cursor-default ${state}`}
              >
                <span className="flex-shrink-0 w-6 pt-px text-[15px] font-bold">{CHOICE_LABELS[i]}</span>
                <span className={`flex-1 min-w-0 text-[14px] sm:text-[15px] leading-relaxed break-words ${question.codeChoices ? 'font-mono text-[13px] whitespace-pre-wrap' : ''}`}>{c}</span>
                {done && isAnswer && <FiCheckCircle className="flex-shrink-0 mt-0.5 animate-in zoom-in duration-300" size={18} aria-label={tr.quiz.correct} />}
                {done && isPicked && !isAnswer && <FiXCircle className="flex-shrink-0 mt-0.5 animate-in zoom-in duration-300" size={18} aria-label={tr.daily.yourAnswer} />}
              </button>
            </li>
          );
        })}
      </ul>

      {done && (
        <>
          <ResultBanner correct={correct} label={correct ? undefined : tr.daily.incorrectWith(CHOICE_LABELS[question.answer])} />
          <ExplanationBox explanation={question.explanation} />
          {actions}
        </>
      )}

      <p className="text-xs text-fg-muted leading-relaxed">
        {tr.daily.source(question.source)}{question.altered ? tr.daily.altered : ''}
        {done && <><br />{tr.daily.byFms}</>}
        {lang === 'en' && <><br />{tr.daily.jaOnly}</>}
      </p>
    </div>
  );
}

// ---- 時間割のカードと、下から出る画面 ----

function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const tr = useT();
  // Esc で閉じる・Tab を中で回す・閉じたら開いたボタンへフォーカスを戻す
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  useEffect(() => {
    // 後ろの画面はスクロールさせない
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-question-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto bg-surface rounded-t-2xl sm:rounded-2xl shadow-xl px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5"
      >
        {children}
        <button type="button" onClick={onClose} className="mt-4 w-full h-10 rounded-full text-fg-muted hover:bg-surface-3 transition-colors">
          <span className="text-sm font-semibold">{tr.daily.close}</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}

function StatusText({ answer, streak }: { answer?: DailyAnswer; streak: number }) {
  const tr = useT();
  return (
    <>
      {answer ? (answer.correct
        ? <span className="inline-flex items-center gap-1 text-accent font-semibold"><FiCheckCircle size={14} />{tr.quiz.correct}</span>
        : <span className="inline-flex items-center gap-1 text-down font-semibold"><FiXCircle size={14} />{tr.quiz.incorrect}</span>)
        : <span>{tr.daily.examName}</span>}
      {streak >= 2 && <span className="tabular-nums">{tr.common.sep}{tr.daily.streak(streak)}</span>}
    </>
  );
}

/**
 * 時間割に出す今日の1問のカード（問題の書き出しと「解く」ボタン）。押すと下から出る画面で解ける。
 *   side    : 広い画面の右の列（次の授業の下）
 *   section : スマホの今日の授業の下（まとまりの見出し付き）
 */
export function DailyQuestionCard({ variant }: { variant: 'side' | 'section' }) {
  const { today, question, answer, streak, record } = useToday();
  const tr = useT();
  const [open, setOpen] = useState(false);
  // もう一度解いているときの答え（undefined = 最初の答えを出す、null = 解き直し中でまだ選んでいない）。記録は最初の答えのまま
  const [retry, setRetry] = useState<number | null | undefined>(undefined);
  if (!question) return null;

  const shown = retry === undefined ? answer?.choice : retry ?? undefined;
  const body = (
    <>
      <p className="text-sm text-fg-muted"><StatusText answer={answer} streak={streak} /></p>
      <p className="mt-2 text-[15px] leading-relaxed text-fg line-clamp-2 break-words">{question.question.split('\n')[0]}</p>
      <button
        type="button"
        onClick={() => { setRetry(undefined); setOpen(true); }}
        className={`mt-3 inline-flex items-center gap-1 h-9 px-4 rounded-full transition-colors ${answer ? 'border border-line-strong text-fg hover:bg-surface-3' : 'bg-accent-soft text-accent hover:bg-accent-solid hover:text-on-accent'}`}
      >
        <span className="pill-text text-sm font-bold">{answer ? tr.daily.seeAnswer : tr.daily.solve}</span>
        <FiChevronRight size={16} aria-hidden="true" />
      </button>
    </>
  );

  return (
    <>
      {variant === 'side' ? (
        <div className="px-4 sm:px-5 py-4">
          <p className="text-[17px] font-extrabold text-fg flex items-center gap-1.5"><FiEdit3 size={16} aria-hidden="true" />{tr.daily.title}</p>
          <div className="mt-1">{body}</div>
        </div>
      ) : (
        <>
          <h3 className="flex items-center gap-2 px-4 sm:px-5 pt-4 pb-3 border-b border-line text-lg font-extrabold text-fg">
            <FiEdit3 size={17} className="text-accent" aria-hidden="true" />{tr.daily.title}
          </h3>
          <div className="px-4 sm:px-5 py-4">{body}</div>
        </>
      )}
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <p className="text-sm font-semibold text-accent">{tr.daily.examName}</p>
          <h2 id="daily-question-title" className="mt-0.5 mb-3 text-lg font-extrabold text-fg">{tr.daily.title}</h2>
          <QuestionView
            key={retry === null ? 'retry' : 'first'}
            question={question}
            answered={shown}
            onAnswer={(choice) => {
              if (!answer) record(today, { id: question.id, choice, correct: choice === question.answer });
              else setRetry(choice);
            }}
            actions={
              <Button onClick={() => setRetry(null)} size="md" variant="outline" color="gray" leftSection={<FiRotateCcw size={16} />}>{tr.daily.retry}</Button>
            }
          />
        </Sheet>
      )}
    </>
  );
}

// ---- テスト対策の画面（ほかの科目と同じ問題集の形） ----

/**
 * 問題集を 1 問ずつ解く（テスト対策のほかの科目と同じ流れ: 問題 → 答え合わせ・解説 → 次の問題 → 結果）。
 * 今日の1問を今日はじめて答えたときだけ、答えを記録する（もう一度解いても記録は最初の答えのまま）
 */
export function FeSession({ deck, onBack }: { deck: FeDeck; onBack: () => void }) {
  const { today, question: todayQuestion, answer: todayAnswer, record } = useToday();
  const tr = useT();
  const [round, setRound] = useState(0);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const [results, setResults] = useState<boolean[]>([]);
  const finished = results.length === deck.questions.length && picked === undefined;
  const q = deck.questions[index];

  const restart = () => { setRound((r) => r + 1); setIndex(0); setPicked(undefined); setResults([]); };
  // 次の問題・結果は、いちばん上から見せる（問題が長いので、下までスクロールしたままにしない）
  const next = () => { setPicked(undefined); if (index + 1 < deck.questions.length) setIndex(index + 1); window.scrollTo({ top: 0 }); };

  if (finished) {
    const correctCount = results.filter(Boolean).length;
    return (
      <div className="flex flex-col items-center gap-6 w-full max-w-xl mx-auto text-center">
        <FiCheckSquare className="text-accent" size={40} />
        <h3 className="text-2xl font-bold text-fg">{tr.quiz.resultTitle(deck.title)}</h3>
        <p className="text-3xl font-bold text-accent">{tr.quiz.score(correctCount, deck.questions.length)}</p>
        <Group grow className="w-full">
          <Button onClick={onBack} variant="outline" color="gray" leftSection={<FiArrowLeft size={16} />}>{tr.quiz.back}</Button>
          <Button onClick={restart} color="brand" leftSection={<FiRefreshCw size={16} />}>{tr.quiz.again}</Button>
        </Group>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 sm:gap-6 w-full max-w-xl mx-auto">
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
        <button onClick={onBack} className="flex items-center gap-1 min-h-6 text-xs! sm:text-sm! text-fg-muted hover:text-accent transition-colors flex-shrink-0">
          <FiArrowLeft size={12} /> {tr.quiz.back}
        </button>
        <span className="text-xs sm:text-sm font-medium text-fg-muted truncate">{tr.daily.examName}{tr.common.sep}{deck.title} ({index + 1} / {deck.questions.length})</span>
      </div>
      <QuestionView
        key={`${round}:${index}`}
        question={q}
        answered={picked}
        onAnswer={(choice) => {
          setPicked(choice);
          setResults((r) => [...r, choice === q.answer]);
          if (deck.key === 'today' && todayQuestion?.id === q.id && !todayAnswer) {
            record(today, { id: q.id, choice, correct: choice === q.answer });
          }
        }}
        actions={
          <Button onClick={next} size="md" color="brand" rightSection={<FiChevronRight size={16} />}>
            {index + 1 >= deck.questions.length ? tr.quiz.seeResult : tr.quiz.next}
          </Button>
        }
      />
    </div>
  );
}
