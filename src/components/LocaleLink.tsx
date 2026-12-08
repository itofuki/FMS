/* src/components/LocaleLink.tsx
 * いまの言語の URL へのリンク（to="/login" → 英語の画面では "/en/login"）。アプリの中のページへのリンクはこれを使う。
 */
import { Link, type LinkProps } from 'react-router-dom';
import { useLocalePath } from '../i18n';

export default function LocaleLink({ to, ...props }: Omit<LinkProps, 'to'> & { to: string }) {
  const lp = useLocalePath();
  return <Link to={to.startsWith('/') ? lp(to) : to} {...props} />;
}
