// scripts/prerender.mjs
// ビルドの最後に動かす（npm run build）。ログイン画面の HTML を、ビルドのときに作っておく。
//   - JS を読み込む前から画面が見えるので、最初の表示が速くなる（スマホの回線で特に）
//   - ブラウザでは、この HTML をそのまま使って動かす（src/main.tsx の hydrateRoot）
// 作るファイル（vercel.json で URL をここに向ける）:
//   - dist/index.html・dist/en/index.html   : トップ（/・/en）。中身はログイン画面
//   - dist/login.html・dist/en/login.html   : ログイン画面（/login・/en/login）
//   - dist/app.html・dist/en/app.html       : 中身のない HTML（マイページ /mypage・/en/mypage。描くのはブラウザ）
// 画面の部品は、vite の SSR ビルド（dist-ssr/entry-prerender.js）で Node から描く。使い終わったら dist-ssr は消す。
import { copyFile, readFile, rm, writeFile } from 'node:fs/promises';

const DIST = new URL('../dist/', import.meta.url);
const SSR = new URL('../dist-ssr/', import.meta.url);
const ROOT = '<div id="root"></div>';

const { render } = await import(new URL('entry-prerender.js', SSR).href);

/** 題名（src/i18n/dict の meta と同じ） */
const LOGIN_TITLE = { ja: 'ログイン | FMS', en: 'Log in | FMS' };

for (const lang of ['ja', 'en']) {
  const dir = lang === 'ja' ? '' : 'en/';
  const prefix = lang === 'ja' ? '' : '/en';
  // 中身のない HTML を、マイページ用に先に残しておく
  await copyFile(new URL(`${dir}index.html`, DIST), new URL(`${dir}app.html`, DIST));
  const html = await readFile(new URL(`${dir}index.html`, DIST), 'utf8');
  if (!html.includes(ROOT)) throw new Error(`dist/${dir}index.html に ${ROOT} がありません`);
  const fill = async (path, title) => {
    const body = await render(path);
    return html.replace('<title>FMS</title>', `<title>${title}</title>`).replace(ROOT, `<div id="root">${body}</div>`);
  };
  await writeFile(new URL(`${dir}index.html`, DIST), await fill(prefix || '/', 'FMS'));
  await writeFile(new URL(`${dir}login.html`, DIST), await fill(`${prefix}/login`, LOGIN_TITLE[lang]));
}
await rm(SSR, { recursive: true, force: true });
console.log('prerender: dist/index.html・login.html・app.html（日本語・英語）を作りました');
