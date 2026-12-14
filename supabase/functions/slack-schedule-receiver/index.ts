/* supabase/functions/slack-schedule-receiver/index.ts
 *
 * Slack に流れた自習室・談話室の時間割 PDF を読み、DB に入れる。
 * PDF は AI を使わず、中の文字と線の位置から表を組み立てる（_shared/studyRoomPdf.ts）。
 *
 * 1. Slack の署名を確かめる
 * 2. すぐに 200 を返し、残りは裏で続ける（Slack は 3 秒以内に返事がないと送り直してくるため）
 * 3. メッセージに付いた PDF、またはリンク先のメッセージの PDF をダウンロードする
 *    （リンク先は、本文に「談話室」と「自習室」の両方が入った投稿だけ）
 * 4. 読んで、Storage・schedule_metadata・room_schedules に保存する
 * 5. 結果を、そのメッセージのスレッドに返信する（読めなかったときも知らせる）
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import * as pdfjs from "npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs";
// worker を先に読み込んでおく（pdfjs は globalThis.pdfjsWorker があればそれを使う。公開時にまとめて含めるため）
import * as pdfjsWorker from "npm:pdfjs-dist@4.10.38/legacy/build/pdf.worker.mjs";
import {
  extractPdfPage, fiscalYearFromFileName, fiscalYearOf, parseStudyRoomPage, StudyRoomPdfError, type PdfjsLike,
} from "../_shared/studyRoomPdf.ts";
import {
  jstYearMonth, mentionsStudyAndTalkRooms, parseArchiveLink, pickStudyRoomPdf, shouldHandleRetry, type SlackFile,
} from "../_shared/slackFiles.ts";

(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = pdfjsWorker;

const slackUserToken = Deno.env.get("SLACK_USER_TOKEN")!;
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const slackSigningSecret = Deno.env.get("SLACK_SIGNING_SECRET");

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

type SlackMessageEvent = {
  type: string;
  subtype?: string;
  channel: string;
  ts: string;
  text?: string;
  blocks?: unknown[];
  files?: SlackFile[];
};

/** Slack の署名（X-Slack-Signature）を検証する。5分より古いリクエストはリプレイとみなして拒否 */
async function verifySlackSignature(req: Request, rawBody: string): Promise<boolean> {
  if (!slackSigningSecret) {
    console.error("🚨 SLACK_SIGNING_SECRET が設定されていません");
    return false;
  }
  const timestamp = req.headers.get("x-slack-request-timestamp");
  const signature = req.headers.get("x-slack-signature");
  if (!timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 60 * 5) return false;

  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(slackSigningSecret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`v0:${timestamp}:${rawBody}`));
  const expected = "v0=" + Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");

  // 定数時間比較
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

async function slackApi<T>(method: string, params: Record<string, string>): Promise<T & { ok: boolean; error?: string }> {
  const res = await fetch(`https://slack.com/api/${method}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${slackUserToken}` },
  });
  return await res.json();
}

/** スレッドに返信する。返信できなくても（chat:write の権限がないなど）、取り込みは止めない */
async function reply(event: SlackMessageEvent, text: string) {
  try {
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: { Authorization: `Bearer ${slackUserToken}`, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel: event.channel, thread_ts: event.ts, text, unfurl_links: false }),
    });
    const data = await res.json();
    if (!data.ok) console.error(`⚠️ Slack に返信できませんでした: ${data.error}`);
  } catch (e) {
    console.error("⚠️ Slack に返信できませんでした:", e);
  }
}

/** メッセージに付いた PDF、なければリンク先のメッセージの PDF を探す */
async function findPdf(event: SlackMessageEvent): Promise<SlackFile | null> {
  let file = pickStudyRoomPdf(event.files);
  if (!file) {
    // ワークフローが貼ったリンクは、本文（text）でなく blocks にだけ入っていることがある
    const link = parseArchiveLink(event.text ?? "") ?? parseArchiveLink(JSON.stringify(event.blocks ?? []));
    if (!link) return null;
    const history = await slackApi<{ messages?: { ts?: string; text?: string; files?: SlackFile[] }[] }>("conversations.history", {
      channel: link.channel, latest: link.ts, limit: "1", inclusive: "true",
    });
    if (!history.ok) throw new Error(`リンク先のメッセージを読めませんでした（${history.error}）`);
    const linked = history.messages?.[0];
    // スレッドの中の投稿は conversations.history に出てこず、その前の投稿が返る。別のメッセージは読まない
    if (!linked || linked.ts !== link.ts) return null;
    // 「談話室」と「自習室」の両方が本文に入った投稿だけを取り込む
    if (!mentionsStudyAndTalkRooms(linked.text)) return null;
    file = pickStudyRoomPdf(linked.files);
  }
  // メッセージに付いたファイルは、ダウンロード先が省かれていることがある
  if (file && !file.url_private_download && file.id) {
    const info = await slackApi<{ file?: SlackFile }>("files.info", { file: file.id });
    if (!info.ok || !info.file) throw new Error(`ファイルの情報を読めませんでした（${info.error}）`);
    file = info.file;
  }
  return file;
}

async function importStudyRoomPdf(event: SlackMessageEvent) {
  const file = await findPdf(event);
  if (!file) return; // 自習室の PDF がないメッセージは何もしない
  const name = file.name ?? "";
  try {
    if (!file.url_private_download) throw new Error("PDF のダウンロード先がわかりません");
    const res = await fetch(file.url_private_download, { headers: { Authorization: `Bearer ${slackUserToken}` } });
    if (!res.ok) throw new Error(`PDF をダウンロードできませんでした（${res.status}）`);
    const pdf = new Uint8Array(await res.arrayBuffer());

    // 年は年度で決める（PDF には年が書かれていない）。ファイル名の「26年度」、なければ今日の年度
    const now = jstYearMonth();
    const fiscalYear = fiscalYearFromFileName(name) ?? fiscalYearOf(now.year, now.month);
    const table = parseStudyRoomPage(await extractPdfPage(pdfjs as unknown as PdfjsLike, pdf), fiscalYear);
    console.log(`📄 ${name}: ${table.start_date}〜${table.end_date}（${table.schedules.length}日分）を読みました`);

    const fileName = `timetable_${table.start_date}_${table.end_date}.pdf`;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const { error: uploadError } = await supabase.storage.from("images").upload(`studyroom/${fileName}`, pdf, {
      upsert: true,
      contentType: "application/pdf",
    });
    if (uploadError) throw new Error(`PDF を保存できませんでした: ${uploadError.message}`);

    const { error: metaError } = await supabase.from("schedule_metadata").upsert({
      filename: fileName,
      start_date: table.start_date,
      end_date: table.end_date,
    }, { onConflict: "filename" });
    if (metaError) throw new Error(`期間を保存できませんでした: ${metaError.message}`);

    const { error: dbError } = await supabase.from("room_schedules").upsert(table.schedules, { onConflict: "target_date" });
    if (dbError) throw new Error(`時間割を保存できませんでした: ${dbError.message}`);

    const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    console.log(`✅ ${fileName} を保存しました`);
    await reply(event, `✅ 自習室の時間割を取り込みました：${md(table.start_date)}〜${md(table.end_date)}（${table.schedules.length}日分）`);
  } catch (e) {
    const why = e instanceof StudyRoomPdfError
      ? `PDF の形がいつもと違うようです（${e.message}）`
      : (e as Error).message;
    console.error(`🚨 ${name} を取り込めませんでした:`, e);
    await reply(event, `⚠️ 自習室の時間割「${name}」を取り込めませんでした。アプリには反映していません。\n理由：${why}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "GET") return new Response("API is running!", { status: 200 });

  const bodyText = await req.text();
  if (!(await verifySlackSignature(req, bodyText))) {
    return new Response("Invalid signature", { status: 401 });
  }

  // Slack は 3 秒以内に返事がないと送り直してくる。しばらく使われていないと起動に時間がかかり（4〜5 秒）、
  // 最初の 1 回を受け取れないことがあるので、「時間切れ」による送り直しは処理する。
  // 保存は上書き（upsert）なので、2 回処理しても結果は同じ（スレッドへの返信が 2 回になることはある）。
  // それ以外の理由の送り直しは、同じ処理を二重にしないよう無視する
  if (!shouldHandleRetry(req.headers.get("x-slack-retry-num"), req.headers.get("x-slack-retry-reason"))) {
    return new Response("OK", { status: 200 });
  }
  const body = JSON.parse(bodyText);
  if (body.type === "url_verification") return new Response(body.challenge, { status: 200 });

  const event = body.event as SlackMessageEvent | undefined;
  // 新しいメッセージだけを見る（ファイル付き・ワークフローやボットが投稿したものを含む）。編集・削除などは無視する。
  // この関数の返信は SLACK_USER_TOKEN の持ち主として投稿され、リンクも PDF も含まないので、また動くことはない
  if (event?.type === "message" && (!event.subtype || event.subtype === "file_share" || event.subtype === "bot_message")) {
    const job = importStudyRoomPdf(event).catch((e) => console.error("🚨 エラー:", e));
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(job);
    else await job; // 手元で動かすとき
  }
  return new Response("OK", { status: 200 });
});
