/* src/i18n/index.ts
 * 画面から使う言語の道具。言語は URL で決まる（/en… は英語）。
 *   - useLang()        : いまの言語
 *   - useT()           : いまの言語の辞書（t.login.title など）
 *   - useLocalePath()  : いまの言語のパスにする関数（'/mypage' → 英語なら '/en/mypage'）
 *   - useSwitchLangPath(): もう一方の言語の、同じ画面のパス（言語の切り替えのリンクに使う）
 *   - useLocaleNavigate(): いまの言語の URL へ移る navigate（リンクは components/LocaleLink.tsx）
 */
import { useCallback } from 'react';
import { useLocation, useNavigate, type NavigateOptions } from 'react-router-dom';
import { ja, type Dict } from './dict/ja';
import { en } from './dict/en';
import { langFromPath, localePath, stripLang, type Lang } from './lang';

export * from './lang';
export type { Dict };

const DICTS: Record<Lang, Dict> = { ja, en };

/** 言語の辞書（React の外で使うとき） */
export const dictOf = (lang: Lang): Dict => DICTS[lang];

export function useLang(): Lang {
  return langFromPath(useLocation().pathname);
}

export function useT(): Dict {
  return DICTS[useLang()];
}

export function useLocalePath(): (path: string) => string {
  const lang = useLang();
  return (path: string) => localePath(lang, path);
}

export function useSwitchLangPath(): string {
  const { pathname, search, hash } = useLocation();
  const other: Lang = langFromPath(pathname) === 'en' ? 'ja' : 'en';
  return `${localePath(other, stripLang(pathname))}${search}${hash}`;
}

/** いまの言語の URL へ移る navigate（navigate('/mypage') → 英語の画面では '/en/mypage'） */
export function useLocaleNavigate() {
  const navigate = useNavigate();
  const lang = useLang();
  return useCallback((path: string, options?: NavigateOptions) => navigate(localePath(lang, path), options), [navigate, lang]);
}
