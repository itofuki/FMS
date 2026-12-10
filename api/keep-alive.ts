/* api/keep-alive.ts
 * Vercel の Cron から毎日 1 回呼ばれる（vercel.json の crons）。Supabase の DB に 1 回アクセスして、
 * 長期休みなどで使われない時期でも、無料プランの一時停止（7 日間使われないと止まる）が起きないようにする。
 * Vercel は、Cron から呼ぶときに「Authorization: Bearer <CRON_SECRET>」を付ける。これがないと呼べない。
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('Unauthorized', { status: 401 });
  }
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return new Response('Supabase の環境変数がありません', { status: 500 });

  // DB の関数 keep_alive() を呼ぶ（最後にアクセスした時刻を書き換えて返す）
  const res = await fetch(`${url}/rest/v1/rpc/keep_alive`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  const body = await res.text();
  if (!res.ok) {
    console.error('keep_alive failed:', res.status, body);
    return new Response(`keep_alive failed: ${res.status}`, { status: 502 });
  }
  return Response.json({ ok: true, last_at: JSON.parse(body) });
}
