/* src/i18n/lang.ts
 * 言語と URL。日本語が既定で URL は「/…」、英語は「/en/…」（言語ごとに URL を分ける。Cookie やブラウザの設定では決めない）。
 * React に関係しない計算だけを置く（テストしやすいように）。画面からは i18n/index.ts の useLang などを使う。
 */
export type Lang = 'ja' | 'en';
export const LANGS: readonly Lang[] = ['ja', 'en'];
export const DEFAULT_LANG: Lang = 'ja';

/** 本番の URL（canonical・hreflang に使う） */
export const SITE_URL = 'https://fms-iput.app';

const EN_PREFIX = '/en';

/** URL のパスから言語を決める（/en・/en/… は英語、それ以外は日本語） */
export const langFromPath = (pathname: string): Lang =>
  pathname === EN_PREFIX || pathname.startsWith(`${EN_PREFIX}/`) ? 'en' : 'ja';

/** 言語の部分を除いたパス（/en/login → /login、/en → /） */
export const stripLang = (pathname: string): string =>
  langFromPath(pathname) === 'en' ? pathname.slice(EN_PREFIX.length) || '/' : pathname;

/** その言語のパス（'/login' → 英語なら '/en/login'）。? や # が続いていてもよい */
export function localePath(lang: Lang, path: string): string {
  if (lang === 'ja') return path;
  if (path === '/' || path === '') return EN_PREFIX;
  if (/^[?#]/.test(path)) return `${EN_PREFIX}${path}`;
  return `${EN_PREFIX}${path.startsWith('/') ? '' : '/'}${path}`;
}

/** 日付・数値の書き方に使うロケール */
export const intlLocale = (lang: Lang) => (lang === 'en' ? 'en-US' : 'ja-JP');

/** canonical と hreflang の URL（本番の URL で） */
export function alternateUrls(pathname: string) {
  const base = stripLang(pathname);
  const url = (lang: Lang) => `${SITE_URL}${localePath(lang, base)}`;
  return { canonical: url(langFromPath(pathname)), ja: url('ja'), en: url('en'), xDefault: url(DEFAULT_LANG) };
}
