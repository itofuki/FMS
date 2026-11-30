/* supabase/functions/_shared/quizDraft.ts
 * 写真から AI が作った問題（下書き）を、テスト対策の問題（quiz_questions）に入れてよい形にそろえる。
 * AI の出力は信用しないので、形がおかしいものは直すか外す。
 *   - 4択   : 選択肢がちょうど 4 つ（空や重複なし）で、答えが選択肢のどれかと同じ
 *   - 自由記述 : 問題文と答えがある
 *   - 穴埋め   : 問題文に空欄「＿＿＿」があり、答えがある（自由記述でも空欄があれば穴埋めにする）
 * 問題を作ってもらう文（プロンプト）もここで作る。FMS から Gemini に頼むとき（generate-quiz）と、
 * AI アプリ（Gemini・ChatGPT・Claude など）に貼って頼むとき（画面の「AI アプリで作る」）で同じ条件にする。
 * Edge Function（generate-quiz）と画面の両方から使う。
 */

export type QuizDraftType = 'multiple_choice' | 'free_response' | 'fill_blank';
export type QuizDraft = {
  question: string;
  question_type: QuizDraftType;
  choices: string[] | null;
  answer: string;
  explanation: string | null;
};

/** 問題数の上限（一度に作る数） */
export const QUIZ_MAX_COUNT = 20;

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** 1 問をそろえる。使えなければ null */
export function normalizeQuizDraft(raw: unknown): QuizDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const question = text(r.question, 2000);
  const explanation = text(r.explanation, 2000) || null;
  let answer = text(r.answer, 1000);
  if (!question || !answer) return null;

  if (r.question_type === 'multiple_choice') {
    const choices = Array.isArray(r.choices) ? r.choices.map((c) => text(c, 500)) : [];
    if (choices.length !== 4 || choices.some((c) => !c) || new Set(choices).size !== 4) return null;
    // 答えが「B」「2」のように記号・番号で返ってきたときは、その選択肢に置き換える
    if (!choices.includes(answer)) {
      const idx = 'ABCD'.indexOf(answer.toUpperCase());
      const num = Number(answer) - 1;
      if (answer.length === 1 && idx >= 0) answer = choices[idx];
      else if (Number.isInteger(num) && num >= 0 && num < 4) answer = choices[num];
      else return null;
    }
    return { question, question_type: 'multiple_choice', choices, answer, explanation };
  }
  // 空欄（＿＿＿）がある問題は穴埋め。空欄の書き方がまちまちでも「＿＿＿」にそろえる
  const blanked = question.replace(/[_＿]{3,}|（\s*）|\(\s*\)/g, '＿＿＿');
  if (r.question_type === 'fill_blank' || blanked.includes('＿＿＿')) {
    if (!blanked.includes('＿＿＿')) return { question, question_type: 'free_response', choices: null, answer, explanation };
    return { question: blanked, question_type: 'fill_blank', choices: null, answer, explanation };
  }
  return { question, question_type: 'free_response', choices: null, answer, explanation };
}

/** AI の出力（{ questions: [...] }）から、使える問題だけを取り出す（同じ問題文は 1 つにする） */
export function normalizeQuizDrafts(raw: unknown, max = QUIZ_MAX_COUNT): QuizDraft[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { questions?: unknown }).questions)
    ? (raw as { questions: unknown[] }).questions
    : [];
  const seen = new Set<string>();
  const out: QuizDraft[] = [];
  for (const q of list) {
    const d = normalizeQuizDraft(q);
    if (!d || seen.has(d.question)) continue;
    seen.add(d.question);
    out.push(d);
    if (out.length >= max) break;
  }
  return out;
}

/** 作る問題の形式。穴埋め（fill_blank）は、問題文の答えの部分を「＿＿＿」にする */
export type QuizKind = QuizDraftType | 'mixed';

/**
 * 問題を作ってもらう文。forChat は AI アプリに貼るとき（答えを ```json のかたまりで返してもらう）
 */
/** 問題数。'auto' は写真の練習問題の数に合わせる */
export type QuizCount = number | 'auto';

export function buildQuizPrompt(opts: { subjectName: string; count: QuizCount; kind: QuizKind; note?: string; forChat?: boolean }): string {
  const { subjectName, count, kind, note, forChat } = opts;
  const countText = count === 'auto'
    ? `写真にある練習問題（設問・空欄）と同じ数だけ（練習問題がなければ内容に合わせて10問程度、最大${QUIZ_MAX_COUNT}問）`
    : `${count}問`;
  const kindText = kind === 'multiple_choice' ? 'すべて4択問題（question_type は "multiple_choice"）'
    : kind === 'free_response' ? 'すべて自由記述問題（question_type は "free_response"）'
    : kind === 'fill_blank' ? 'すべて穴埋め問題（question_type は "fill_blank"）'
    : '4択問題（"multiple_choice"）・穴埋め問題（"fill_blank"）・自由記述問題（"free_response"）を内容に合わせて組み合わせる';
  return `あなたは大学の授業の試験問題を作る講師です。添付の写真（授業の資料・板書・ノート・プリント）の内容だけをもとに、
科目「${subjectName || '（不明）'}」の期末試験対策の問題を${countText}作ってください。

【条件】
- 形式: ${kindText}
- 写真に書かれている内容から出題し、写真にない知識や推測で問題・答えを作らないこと。読み取れない部分からは出題しない。
- 重要な用語・定義・仕組み・計算・比較など、試験に出やすいところを優先し、同じ内容の問題を重複させない。
- 問題文は日本語で、それだけ読めば解ける完結した文にする（「写真の」「上の図の」などと書かない）。
- 4択問題: choices はちょうど4つ。正解は1つだけで、answer は choices のどれかと一字一句同じ文字列にする。
  誤りの選択肢は、もっともらしいが明確に誤りのものにする。正解の位置は問題ごとにばらけさせる。
- 自由記述問題: answer は短い語句または1〜2文。choices は空の配列にする。
- 穴埋め問題: question_type は "fill_blank"。問題文のうち答えにあたる部分を「＿＿＿」（1か所だけ）にし、answer はそこに入る語句にする。
  解く人が答えを入力して自動で採点するので、answer は短い語句にし、正解として認めてよい別の書き方があれば「／」で区切って並べる。choices は空の配列にする。
  例: {"question":"＿＿＿ : not easy to operate（使いにくい）","question_type":"fill_blank","choices":[],"answer":"hard to use","explanation":"「操作が簡単ではない」という意味。"}
- 写真が練習問題（穴埋め・語句と意味の組み合わせ・空欄のある文など）なら、その問題をそのまま問題にしてよい。
  手書きで書き込まれた答えは問題文に入れず、answer として使う（書き込みが明らかに誤っていれば正しい答えにする）。
  答えが書き込まれていない空欄は、内容から正しい答えが分かるときだけ出題する。
- 語句の問題で4択を作るときは、同じ写真にある別の語句を誤りの選択肢に使ってよい。
- explanation には、正解の理由を1〜2文で書く。
${note ? `- 作る人からの希望: ${note}\n` : ''}
【出力の形】
${forChat ? '説明や前置きは書かず、次の形の JSON だけを ```json と ``` で囲んで出力してください。' : '次の形の JSON だけを返してください。'}
{"questions":[{"question":"問題文","question_type":"multiple_choice","choices":["選択肢1","選択肢2","選択肢3","選択肢4"],"answer":"選択肢2","explanation":"解説"},{"question":"＿＿＿ を含む問題文","question_type":"fill_blank","choices":[],"answer":"空欄に入る語句","explanation":"解説"},{"question":"問題文","question_type":"free_response","choices":[],"answer":"答え","explanation":"解説"}]}`;
}

/**
 * AI アプリの返事（貼り付けた文）から、問題の JSON を取り出す。
 * ```json のかたまり・前後の説明文・{ "questions": [...] } でなく配列だけ、のどれでも読む。読めなければ null
 */
export function parsePastedQuiz(text: string): unknown | null {
  const candidates: string[] = [];
  for (const m of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) candidates.push(m[1]);
  const o1 = text.indexOf('{'), o2 = text.lastIndexOf('}');
  if (o1 >= 0 && o2 > o1) candidates.push(text.slice(o1, o2 + 1));
  const a1 = text.indexOf('['), a2 = text.lastIndexOf(']');
  if (a1 >= 0 && a2 > a1) candidates.push(text.slice(a1, a2 + 1));
  for (const c of candidates) {
    try {
      const v = JSON.parse(c.trim());
      if (Array.isArray(v)) return { questions: v };
      if (v && typeof v === 'object' && Array.isArray((v as { questions?: unknown }).questions)) return v;
    } catch { /* 次の候補 */ }
  }
  return null;
}
