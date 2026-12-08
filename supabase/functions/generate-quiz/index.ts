/* supabase/functions/generate-quiz/index.ts
 * テスト対策: 授業の資料・ノート・プリントの写真から、AI（Gemini）が問題の下書きを作る。
 *   - 呼べるのは管理者だけ（role = 'admin' または is_root）。
 *   - 作るだけで保存はしない。管理者が画面で確かめて直してから、quiz_questions に保存する。
 *   - 写真はこの関数の中で Gemini に渡すだけで、どこにも保存しない。
 *   - 使うキーは GEMINI_QUIZ_API_KEY（課金していない無料のキー）だけ。なければ「設定がまだ」と返す。
 * 入力: { images: [{ data: base64, mimeType }], subjectName, count（1〜20 または 'auto'）, type: 'multiple_choice' | 'free_response' | 'fill_blank' | 'mixed', note? }
 * 出力: { questions: QuizDraft[] }
 */
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { GoogleGenerativeAI, SchemaType, type GenerativeModel, type Schema } from "npm:@google/generative-ai";
import { buildQuizPrompt, normalizeQuizDrafts, QUIZ_MAX_COUNT, type QuizCount, type QuizKind } from "../_shared/quizDraft.ts";

// 問題づくりは、課金していない（請求先のない）Google AI Studio のキーだけで動かす。
// 無料枠の上限を超えてもエラーになるだけで、請求は起きない。時間割の取り込み用の GEMINI_API_KEY（課金あり）には戻らない
const geminiApiKey = Deno.env.get("GEMINI_QUIZ_API_KEY") ?? "";
// 無料枠のあるモデルを順に試す（混雑・上限・見つからないときは次へ）。
// まず Flash（最新）、混んでいれば軽い Flash-Lite（最新）。変えるときは GEMINI_QUIZ_MODEL にカンマ区切りで設定する
const geminiModels = (Deno.env.get("GEMINI_QUIZ_MODEL") ?? "gemini-flash-latest,gemini-flash-lite-latest")
  .split(",").map((m) => m.trim()).filter(Boolean);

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

// 型を付けておく（付けないと format: "enum" がただの string になり、SDK の Schema 型に合わない）
const responseSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    questions: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          question: { type: SchemaType.STRING },
          question_type: { type: SchemaType.STRING, format: "enum", enum: ["multiple_choice", "fill_blank", "free_response"] },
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

type GenRequest = Parameters<GenerativeModel["generateContent"]>[0];
const statusOf = (e: unknown) => (e as { status?: number }).status;

/**
 * モデルを順に試して作る。混雑（503）は同じモデルでもう 1 回だけ待って試し、だめなら次のモデルへ。
 * 上限（429）・モデルが見つからない（404）ときもすぐ次のモデルへ。関数の実行時間に収まるよう待ちは短め
 */
async function generateWithFallback(genAI: GoogleGenerativeAI, req: GenRequest) {
  const tried: string[] = [];
  let lastError: unknown = null;
  for (const name of geminiModels) {
    const model = genAI.getGenerativeModel({
      model: name,
      generationConfig: { responseMimeType: "application/json", responseSchema, temperature: 0.4 },
    });
    for (let i = 0; i < 2; i++) {
      try {
        return { result: await model.generateContent(req), model: name };
      } catch (e) {
        lastError = e;
        const status = statusOf(e);
        if (status === 503 && i === 0) {
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        if (status === 503 || status === 429 || status === 404 || status === 500) break;
        throw Object.assign(e as object, { tried: [...tried, name] });
      }
    }
    tried.push(name);
  }
  throw Object.assign((lastError ?? new Error("Gemini の呼び出しに失敗しました")) as object, { tried });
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
    // 問題数（1〜20）。'auto' は写真の練習問題の数に合わせる
    const count: QuizCount = body?.count === "auto" ? "auto" : Math.min(QUIZ_MAX_COUNT, Math.max(1, Math.round(Number(body?.count) || 10)));
    const kind: QuizKind = body?.type === "multiple_choice" || body?.type === "free_response" || body?.type === "fill_blank" ? body.type : "mixed";
    const subjectName = typeof body?.subjectName === "string" ? body.subjectName.slice(0, 100) : "";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";

    // ── Gemini に写真を渡して問題を作る
    const { result } = await generateWithFallback(new GoogleGenerativeAI(geminiApiKey), [
      buildQuizPrompt({ subjectName, count, kind, note }),
      ...images.map((img) => ({ inlineData: { data: img.data as string, mimeType: img.mimeType as string } })),
    ]);
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.response.text());
    } catch {
      return json({ error: "AI の返事を読み取れませんでした。もう一度試してください", detail: result.response.text().slice(0, 300) }, 502);
    }
    const questions = normalizeQuizDrafts(parsed, count === "auto" ? QUIZ_MAX_COUNT : count);
    if (questions.length === 0) return json({ error: "写真から問題を作れませんでした。文字がはっきり写った写真で試してください" }, 422);
    return json({ questions });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("generate-quiz:", message);
    // 原因を画面に出す（呼べるのは管理者だけ。Gemini のエラー文にキーは含まれない）
    const tried = (e as { tried?: string[] }).tried ?? geminiModels;
    const detail = `${tried.join(" → ")}: ${message}`.slice(0, 400);
    // 無料枠の上限（429）は、時間をおくか AI アプリで作ってもらう
    if (statusOf(e) === 503) {
      return json({ error: "AI が混み合っています。少し時間をおいてもう一度試すか、「AI アプリで作る」を使ってください", code: "BUSY", detail }, 503);
    }
    if (statusOf(e) === 429) {
      return json({ error: "無料で使える回数の上限に達しました。しばらくしてから試すか、「AI アプリで作る」を使ってください", code: "QUOTA", detail }, 429);
    }
    return json({ error: "問題を作れませんでした（AI の呼び出しに失敗）。しばらくしてからもう一度試すか、「AI アプリで作る」を使ってください", detail }, 502);
  }
});
