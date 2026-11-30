/* src/lib/fillBlank.ts
 * テスト対策の穴埋め問題: 入力した答えが正解かを決める。
 * 細かい表記の違いでは不正解にしない:
 *   - 全角・半角、大文字・小文字の違い
 *   - 空白・ハイフン・中黒の有無（user friendly = user-friendly = userfriendly）
 *   - 前後の空白、最後の句読点
 * 正解が複数あるときは「／」か「|」で区切って登録する（例: 葉緑体／クロロプラスト）。最初のものを正解として見せる。
 */

/** 見比べるためにそろえる */
export function normalizeAnswer(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .trim()
    .replace(/^["'「『(（]+|["'」』)）]+$/g, '')
    .replace(/[。．.、,，!！?？]+$/, '')
    .replace(/[\s\-‐−–—_・･]+/g, '');
}

/** 登録された答えを、正解として認めるもの（複数）に分ける */
export function acceptedAnswers(answer: string): string[] {
  return answer.split(/\s*[／|]\s*/).map((a) => a.trim()).filter(Boolean);
}

/** 入力した答えが正解か */
export function isFillBlankCorrect(input: string, answer: string): boolean {
  const got = normalizeAnswer(input);
  if (!got) return false;
  return acceptedAnswers(answer).some((a) => normalizeAnswer(a) === got);
}
