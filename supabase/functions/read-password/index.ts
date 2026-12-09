/* supabase/functions/read-password/index.ts
 * 出席のカメラ: 黒板・ホワイトボード・スライドの写真（画面で横長の枠の中だけを切り出したもの）から、
 * AI（Gemini）でパスワードを読み、候補を返す。手書きの字は、端末の中の文字認識（Tesseract）では読みにくいため。
 *   - 呼べるのはログインしている人だけ。
 *   - 写真はこの関数の中で Gemini に渡すだけで、どこにも保存しない。
 *   - 使うキーは GEMINI_QUIZ_API_KEY（課金していない無料のキー。テスト対策と同じ）だけ。上限を超えてもエラーになるだけで、請求は起きない。
 *   - 上限・混雑のときは次のモデルへ（モデルごとに上限が別）。すべてだめなら 429 を返し、画面は端末の中の文字認識で読む。
 * 入力: { image: base64, mimeType }
 * 出力: { candidates: string[] }（確からしい順。見つからなければ空）
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { GoogleGenerativeAI, SchemaType, type Schema } from "npm:@google/generative-ai";
import { normalizePasswordCandidates, PASSWORD_PROMPT } from "../_shared/passwordRead.ts";

const geminiApiKey = Deno.env.get("GEMINI_QUIZ_API_KEY") ?? "";
// 手書きを読むので、まず Flash。上限・混雑なら Flash-Lite。変えるときは GEMINI_OCR_MODEL にカンマ区切りで設定する
const geminiModels = (Deno.env.get("GEMINI_OCR_MODEL") ?? "gemini-flash-latest,gemini-flash-lite-latest")
  .split(",").map((m) => m.trim()).filter(Boolean);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// 画面側で横 1024px までに縮めて送るので、ふつうは数百 KB
const MAX_IMAGE_CHARS = 2_000_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const responseSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: { candidates: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } } },
  required: ["candidates"],
};

const statusOf = (e: unknown) => (e as { status?: number }).status;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (!geminiApiKey) return json({ error: "AI の読み取りの設定がまだです", code: "NOT_CONFIGURED" }, 503);

  // ログインしている人だけ
  const authHeader = req.headers.get("Authorization") ?? "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await supabase.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
  if (!user) return json({ error: "ログインしてください" }, 401);

  const body = await req.json().catch(() => null) as { image?: unknown; mimeType?: unknown } | null;
  if (typeof body?.image !== "string" || !body.image || body.image.length > MAX_IMAGE_CHARS) return json({ error: "写真が大きすぎるか、読み込めません" }, 400);
  if (typeof body.mimeType !== "string" || !IMAGE_TYPES.has(body.mimeType)) return json({ error: "写真の種類に対応していません" }, 400);

  const genAI = new GoogleGenerativeAI(geminiApiKey);
  let limited = false;
  for (const name of geminiModels) {
    const model = genAI.getGenerativeModel({
      model: name,
      generationConfig: { responseMimeType: "application/json", responseSchema, temperature: 0 },
    });
    try {
      const result = await model.generateContent([PASSWORD_PROMPT, { inlineData: { data: body.image, mimeType: body.mimeType } }]);
      let parsed: unknown = null;
      try { parsed = JSON.parse(result.response.text()); } catch { /* 読めなければ候補なし */ }
      return json({ candidates: normalizePasswordCandidates(parsed), model: name });
    } catch (e) {
      const status = statusOf(e);
      // 上限・混雑・モデルがないときは次のモデルへ
      if (status === 429 || status === 503 || status === 404 || status === 500) {
        if (status === 429) limited = true;
        continue;
      }
      console.error("read-password", name, e);
      return json({ error: "AI で読み取れませんでした" }, 502);
    }
  }
  return limited ? json({ error: "混み合っています", code: "RATE_LIMITED" }, 429) : json({ error: "AI で読み取れませんでした" }, 502);
});
