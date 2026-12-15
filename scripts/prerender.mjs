// scripts/prerender.mjs
// ビルドの最後に動かす（npm run build）。ログイン画面の HTML を、ビルドのときに作っておく。
//   - JS を読み込む前から画面が見えるので、最初の表示が速くなる（スマホの回線で特に）
//   - ブラウザでは、この HTML をそのまま使って動かす（src/main.tsx の hydrateRoot）
// 作るファイル（vercel.json で URL をここに向ける）:
//   - dist/index.html・dist/en/index.html   : トップ（/・/en）。中身はログイン画面
//   - dist/login.html・dist/en/login.html   : ログイン画面（/login・/en/login）
//   - dist/app.html・dist/en/app.html       : 中身のない HTML（マイページ /mypage・/en/mypage。描くのはブラウザ）
// 画面の部品は、vite の SSR ビルド（dist-ssr/entry-prerender.js）で Node から描く。使い終わったら dist-ssr は消す。
// どの HTML にも、その URL の canonical と hreflang（ja / en / x-default）を書いておく（JS を動かさない検索エンジン・サービスのため）。
// URL の決め方は画面と同じ（alternateUrls）。JS が動いたあとは、LangHead.tsx が同じタグを書き換える（増やさない）。
import { readFile, rm, writeFile } from 'node:fs/promises';

const DIST = new URL('../dist/', import.meta.url);
const SSR = new URL('../dist-ssr/', import.meta.url);
const ROOT = '<div id="root"></div>';

const { render, alternateUrls } = await import(new URL('entry-prerender.js', SSR).href);

/** その URL の canonical と hreflang のタグを、</head> の前に入れる */
function withLinks(html, path) {
  if (!html.includes('</head>')) throw new Error('HTML に </head> がありません');
  const u = alternateUrls(path);
  const tags = [
    `<link rel="canonical" href="${u.canonical}" />`,
    `<link rel="alternate" hreflang="ja" href="${u.ja}" />`,
    `<link rel="alternate" hreflang="en" href="${u.en}" />`,
    `<link rel="alternate" hreflang="x-default" href="${u.xDefault}" />`,
  ].map((l) => `    ${l}`).join('\n');
  return html.replace('</head>', `${tags}\n  </head>`);
}

/** 題名（src/i18n/dict の meta と同じ） */
const LOGIN_TITLE = { ja: 'ログイン | FMS', en: 'Log in | FMS' };

for (const lang of ['ja', 'en']) {
  const dir = lang === 'ja' ? '' : 'en/';
  const prefix = lang === 'ja' ? '' : '/en';
  const html = await readFile(new URL(`${dir}index.html`, DIST), 'utf8');
  if (!html.includes(ROOT)) throw new Error(`dist/${dir}index.html に ${ROOT} がありません`);
  // 中身のない HTML を、マイページ用に残しておく
  await writeFile(new URL(`${dir}app.html`, DIST), withLinks(html, `${prefix}/mypage`));
  const fill = async (path, title) => {
    const body = await render(path);
    return withLinks(html.replace('<title>FMS</title>', `<title>${title}</title>`).replace(ROOT, `<div id="root">${body}</div>`), path);
  };
  await writeFile(new URL(`${dir}index.html`, DIST), await fill(prefix || '/', 'FMS'));
  await writeFile(new URL(`${dir}login.html`, DIST), await fill(`${prefix}/login`, LOGIN_TITLE[lang]));
}
await rm(SSR, { recursive: true, force: true });
console.log('prerender: dist/index.html・login.html・app.html（日本語・英語）を作りました');
