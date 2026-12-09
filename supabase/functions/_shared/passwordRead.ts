/* supabase/functions/_shared/passwordRead.ts
 * 黒板などの写真から AI（Gemini）でパスワードを読むときの、指示の文と、返事の整え方。
 * サーバー（read-password）で使い、テストは画面側の vitest で行う。
 */

/** パスワードの長さ（LMS の出席のパスワードは短い英数字） */
export const PASSWORD_MIN = 3;
export const PASSWORD_MAX = 16;
/** 返す候補の数 */
export const MAX_CANDIDATES = 5;

export const PASSWORD_PROMPT = [
  "この画像は、大学の教室の黒板・ホワイトボード・スライドの一部を写したものです。",
  "授業の出席のパスワード（英字と数字だけ、空白なし、3〜16 文字）が手書きまたは印刷で書かれています。",
  "書かれているパスワードを、1 文字ずつ正確に読み取ってください。",
  "- 大文字と小文字を区別してください（例: p と P、o と O、x と X、s と S、z と Z）。手書きで見分けにくいときは、文字の大きさや形（ほかの字との高さの比べ方）から判断してください。",
  "- 0 と O、1 と l と I なども、形から判断してください。",
  "- 時刻（13:15 など）、日本語、記号、「〜へ」のような添え書きは、パスワードに含めないでください。",
  "- 最も確からしい読み方を candidates の最初に入れてください。見分けにくい文字があるときだけ、別の読み方を確からしい順に続けてください（全部で 5 つまで）。",
  "- パスワードが見つからないときは、candidates を空にしてください。",
].join("\n");

/** AI の返事から、パスワードらしい候補だけを、重ならないように取り出す */
export function normalizePasswordCandidates(raw: unknown): string[] {
  const list = (raw as { candidates?: unknown } | null)?.candidates;
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    // 空白は詰める。英数字以外が入っていれば、その候補は使わない
    const text = item.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9]+$/.test(text)) continue;
    if (text.length < PASSWORD_MIN || text.length > PASSWORD_MAX) continue;
    if (!out.includes(text)) out.push(text);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}
