/* src/components/QuizParts.tsx
 * テスト対策の問題画面で共通に使う部品（正解・不正解の帯、解説の箱）。
 */
import { FiCheckCircle, FiXCircle } from 'react-icons/fi';
import { useT } from '../i18n';

export function ResultBanner({ correct, label }: { correct: boolean; label?: string }) {
  const tr = useT();
  return (
    <div
      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 sm:px-4 sm:py-3 font-bold text-base sm:text-lg animate-in fade-in zoom-in-95 duration-300 ${
        correct
          ? 'border-accent bg-accent-soft text-accent'
          : 'border-down bg-down-soft text-down'
      }`}
    >
      {correct ? <FiCheckCircle size={22} /> : <FiXCircle size={22} />}
      {label ?? (correct ? tr.quiz.correctBang : tr.quiz.incorrectDots)}
    </div>
  );
}

export function ExplanationBox({ explanation }: { explanation: string }) {
  const tr = useT();
  return (
    <div className="rounded-xl border border-line bg-surface-2/60 p-3 sm:p-4 animate-in fade-in duration-300">
      <p className="text-xs font-bold text-accent mb-1">{tr.quiz.explanation}</p>
      <p className="text-sm text-fg whitespace-pre-wrap break-words">{explanation}</p>
    </div>
  );
}
