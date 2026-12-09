/* src/pages/NotFound.tsx
 * 存在しない URL の画面（日本語・英語）。サーバーは 404 を返し（vercel.json）、この画面を出す。
 */
import LocaleLink from '../components/LocaleLink';
import { useT } from '../i18n';

export default function NotFound() {
  const tr = useT();
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6 py-16 bg-surface text-fg">
      <div className="max-w-md text-center space-y-4">
        <p className="text-5xl font-bold text-fg-subtle tabular-nums">404</p>
        <h1 className="text-xl font-bold [word-break:auto-phrase]">{tr.notFound.heading}</h1>
        <p className="text-sm text-fg-muted">{tr.notFound.body}</p>
        <LocaleLink to="/" className="inline-flex items-center h-10 px-5 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent text-sm font-bold">
          {tr.notFound.back}
        </LocaleLink>
      </div>
    </div>
  );
}
