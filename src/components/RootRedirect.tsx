/* src/components/RootRedirect.tsx
 * トップ（/・/en）は画面を持たず、ログイン済みならマイページ、未ログインならログイン画面へすぐ移る。
 */
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { useLocalePath } from '../i18n';

export default function RootRedirect() {
  const [to, setTo] = useState<string | null>(null);
  // 英語（/en）から来たら、英語のマイページ・ログイン画面へ
  const lp = useLocalePath();
  const mypage = lp('/mypage'), login = lp('/login');
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setTo(data.session ? mypage : login));
  }, [mypage, login]);
  return to ? <Navigate to={to} replace /> : null;
}
