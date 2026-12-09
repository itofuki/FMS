/* src/lib/supabaseClient.prerender.ts
 * ビルドのときにログイン画面の HTML を作るときだけ使う、仮の Supabase（vite.config.ts で差し替える）。
 * 描くだけなので通信はしない。環境変数（VITE_SUPABASE_URL など）がないビルド環境でも HTML を作れるようにする。
 */
import { createClient } from '@supabase/supabase-js';

export const supabase = createClient('https://prerender.invalid', 'prerender', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
