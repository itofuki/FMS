/* src/components/LangHead.tsx
 * いまの言語と画面に合わせて、<html lang>・題名（title）・説明（description）・canonical・hreflang（ja / en / x-default）を書き換える（画面には何も出さない）。
 * URL が変わるたびに書き直す。リンクを共有したときの表示（OGP）は、HTML に最初から書いておく必要があるので別にする。
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { alternateUrls, dictOf, langFromPath, stripLang } from '../i18n';

/** <head> の <link> を 1 つ用意する（なければ作る） */
function headLink(rel: string, hreflang?: string): HTMLLinkElement {
  const selector = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    if (hreflang) el.hreflang = hreflang;
    document.head.appendChild(el);
  }
  return el;
}

export default function LangHead() {
  const { pathname } = useLocation();
  useEffect(() => {
    const lang = langFromPath(pathname);
    document.documentElement.lang = lang;
    // 題名: ログイン・マイページは「ログイン | FMS」の形、トップは「FMS」、それ以外は 404 の画面
    const meta = dictOf(lang).meta;
    const base = stripLang(pathname).replace(/\/+$/, '') || '/';
    document.title = base === '/' ? 'FMS'
      : base === '/login' ? meta.title(meta.login)
        : base === '/mypage' ? meta.title(meta.mypage)
          : meta.title(meta.notFound);
    document.head.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute('content', meta.description);
    const urls = alternateUrls(pathname);
    headLink('canonical').href = urls.canonical;
    headLink('alternate', 'ja').href = urls.ja;
    headLink('alternate', 'en').href = urls.en;
    headLink('alternate', 'x-default').href = urls.xDefault;
  }, [pathname]);
  return null;
}
