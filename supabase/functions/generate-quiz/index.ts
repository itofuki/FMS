/* supabase/functions/generate-quiz/index.ts
 * テスト対策: 授業の資料・ノート・プリントの写真から、AI（Gemini）が問題の下書きを作る。
 *   - 呼べるのは管理者だけ（role = 'admin' または is_root）。
 *   - 作るだけで保存はしない。管理者が画面で確かめて直してから、quiz_questions に保存する。
 *   - 写真はこの関数の中で Gemini に渡すだけで、どこにも保存しない。
 *   - 使うキーは GEMINI_QUIZ_API_KEY（課金していない無料のキー）だけ。なければ「設定がまだ」と返す。
 * 入力: { images: [{ data: base64, mimeType }], subjectName, count, type: 'multiple_choice' | 'free_response' | 'mixed', note? }
 * 出力: { questions: QuizDraft[] }
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { GoogleGenerativeAI, SchemaType, type GenerativeModel } from "npm:@google/generative-ai";
import { buildQuizPrompt, normalizeQuizDrafts, QUIZ_MAX_COUNT, type QuizKind } from "../_shared/quizDraft.ts";

// 問題づくりは、課金していない（請求先のない）Google AI Studio のキーだけで動かす。
// 無料枠の上限を超えてもエラーになるだけで、請求は起きない。時間割の取り込み用の GEMINI_API_KEY（課金あり）には戻らない
const geminiApiKey = Deno.env.get("GEMINI_QUIZ_API_KEY") ?? "";
// 無料枠のある Flash 系（最新の Flash を指す名前）。変えるときは GEMINI_QUIZ_MODEL を設定する
const geminiModel = Deno.env.get("GEMINI_QUIZ_MODEL") ?? "gemini-flash-latest";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const MAX_IMAGES = 6;
// 1 枚あたり（base64 の文字数）。画面側で縮めて送るので、ふつうは 1MB に届かない
const MAX_IMAGE_CHARS = 6_000_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const responseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    questions: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          question: { type: SchemaType.STRING },
          question_type: { type: SchemaType.STRING, format: "enum", enum: ["multiple_choice", "free_response"] },
          choices: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
          answer: { type: SchemaType.STRING },
          explanation: { type: SchemaType.STRING },
        },
        required: ["question", "question_type", "answer", "explanation"],
      },
    },
  },
  required: ["questions"],
};

async function generateWithRetry(model: GenerativeModel, req: Parameters<GenerativeModel["generateContent"]>[0]) {
  // 関数の実行時間に収まるよう、混雑時の再試行は短めに 3 回まで
  for (let i = 0; i < 3; i++) {
    try {
      return await model.generateContent(req);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if ((status === 503 || status === 429) && i < 2) {
        await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
        continue;
      }
      throw e;
    }
  }
  throw new Error("Gemini の呼び出しに失敗しました");
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);

  if (!geminiApiKey) {
    return json({ error: "FMS から問題を作る設定（無料の Gemini キー）がまだです。「AI アプリで作る」を使ってください", code: "NOT_CONFIGURED" }, 503);
  }

  try {
    // ── 認可: ログインしている管理者だけ（is_admin() を本人の権限で呼ぶ）
    const authHeader = req.headers.get("Authorization") ?? "";
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await supabase.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
    if (!user) return json({ error: "ログインしてください" }, 401);
    const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin");
    if (adminError || !isAdmin) return json({ error: "管理者だけが使えます" }, 403);

    // ── 入力の確認
    const body = await req.json().catch(() => null) as {
      images?: { data?: unknown; mimeType?: unknown }[]; subjectName?: unknown; count?: unknown; type?: unknown; note?: unknown;
    } | null;
    const images = Array.isArray(body?.images) ? body!.images : [];
    if (images.length === 0) return json({ error: "写真がありません" }, 400);
    if (images.length > MAX_IMAGES) return json({ error: `写真は ${MAX_IMAGES} 枚までです` }, 400);
    for (const img of images) {
      if (typeof img?.data !== "string" || !img.data || img.data.length > MAX_IMAGE_CHARS) return json({ error: "写真が大きすぎるか、読み込めません" }, 400);
      if (typeof img.mimeType !== "string" || !IMAGE_TYPES.has(img.mimeType)) return json({ error: "写真の種類に対応していません（JPEG・PNG・WebP）" }, 400);
    }
    const count = Math.min(QUIZ_MAX_COUNT, Math.max(1, Math.round(Number(body?.count) || 5)));
    const kind: QuizKind = body?.type === "multiple_choice" || body?.type === "free_response" ? body.type : "mixed";
    const subjectName = typeof body?.subjectName === "string" ? body.subjectName.slice(0, 100) : "";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";

    // ── Gemini に写真を渡して問題を作る
    const model = new GoogleGenerativeAI(geminiApiKey).getGenerativeModel({
      model: geminiModel,
      generationConfig: { responseMimeType: "application/json", responseSchema, temperature: 0.4 },
    });
    const result = await generateWithRetry(model, [
      buildQuizPrompt({ subjectName, count, kind, note }),
      ...images.map((img) => ({ inlineData: { data: img.data as string, mimeType: img.mimeType as string } })),
    ]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.response.text());
    } catch {
      return json({ error: "AI の返事を読み取れませんでした。もう一度試してください", detail: result.response.text().slice(0, 300) }, 502);
    }
    const questions = normalizeQuizDrafts(parsed, count);
    if (questions.length === 0) return json({ error: "写真から問題を作れませんでした。文字がはっきり写った写真で試してください" }, 422);
    return json({ questions });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("generate-quiz:", message);
    // 原因を画面に出す（呼べるのは管理者だけ。Gemini のエラー文にキーは含まれない）
    const detail = `${geminiModel}: ${message}`.slice(0, 400);
    // 無料枠の上限（429）は、時間をおくか AI アプリで作ってもらう
    if ((e as { status?: number }).status === 429) {
      return json({ error: "無料で使える回数の上限に達しました。しばらくしてから試すか、「AI アプリで作る」を使ってください", code: "QUOTA", detail }, 429);
    }
    return json({ error: "問題を作れませんでした（AI の呼び出しに失敗）。しばらくしてからもう一度試すか、「AI アプリで作る」を使ってください", detail }, 502);
  }
});
