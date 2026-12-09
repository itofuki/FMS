// scripts/build-ogp.mjs
// ビルドのあとに動かす（npm run build の最後）。リンクを共有したときの表示（OGP）を、言語ごとに用意する。
//   - dist/og/ja.png・dist/og/en.png : 1200×630 の OGP 画像（satori で絵を描き、resvg で PNG にする）
//   - dist/index.html               : 日本語のメタタグ（description・og:*・twitter:*）を入れる
//   - dist/en/index.html            : 英語のメタタグを入れ、<html lang="en"> にしたもの（vercel.json で /en/… をここに向ける）
//   - dist/404.html                 : 存在しない URL のとき、Vercel が 404 と一緒に返す（画面は App.tsx の NotFound。言語は URL で決まる）
// リンクの表示を作るサービスの多くは JavaScript を動かさないので、タグは HTML に最初から書いておく。
// 日本語の文字は、Google Fonts から使う文字だけを取って渡す（フォントを渡さないと日本語が出ない）。
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

const SITE_URL = 'https://fms-iput.app';
const DIST = new URL('../dist/', import.meta.url);

/** 言語ごとの文言（画像とメタタグ） */
const COPY = {
  ja: {
    locale: 'ja_JP',
    path: '/',
    title: 'FMS',
    description: '時間割・LMS の課題・出席を、ひとつの画面で。授業の前の通知や、締切の確認もできる学生向けのアプリです。',
    headline: '時間割・課題・出席を、\nひとつの画面で。',
    sub: '授業の前の通知、締切の確認、\nQR・パスワードでの出席',
    card: {
      now: '2限',
      course: 'データベース',
      time: '10:55〜12:25・361',
      attend: '出席する',
      due: '締切まであと 1 日',
      report: 'レポート 第3回',
    },
  },
  en: {
    locale: 'en_US',
    path: '/en',
    title: 'FMS',
    description: 'Your timetable, LMS assignments and attendance on one screen. Get reminders before class and keep track of deadlines.',
    headline: 'Timetable, assignments\nand attendance in one place.',
    sub: 'Class reminders, deadlines,\nand check-in by QR or password',
    card: {
      now: 'P2',
      course: 'Database',
      time: '10:55–12:25 · Room 361',
      attend: 'Check in',
      due: 'Due in 1 day',
      report: 'Report 3',
    },
  },
};

// 色（src/index.css のライトのトークンと同じ）
const C = {
  bg: '#f8fafc',
  surface: '#ffffff',
  line: '#e2e8f0',
  fg: '#0f172a',
  muted: '#475569',
  accent: '#0e7490',
  accentSoft: '#ecfeff',
  warn: '#b45309',
  warnSoft: '#fffbeb',
};

/** satori に渡す要素（React を使わない書き方） */
const h = (type, style, children = [], props = {}) => ({ type, props: { style, children, ...props } });
const box = (style, children) => h('div', { display: 'flex', ...style }, children);

/** Google Fonts から、使う文字だけのフォント（TTF）を取る */
async function font(text, weight) {
  const css = await (await fetch(
    `https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@${weight}&text=${encodeURIComponent(text)}`,
  )).text();
  const url = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
  if (!url) throw new Error(`フォントを取れませんでした（weight ${weight}）`);
  return (await fetch(url)).arrayBuffer();
}

async function image(lang, iconDataUrl) {
  const t = COPY[lang];
  const card = t.card;
  const tree = box({ width: 1200, height: 630, background: C.bg, padding: '72px 80px', fontFamily: 'Noto Sans JP', color: C.fg }, [
    // 左: 名前と一言
    // 左の列の幅は固定（中身の長さで右の列を押し出さないように）。1200 − 左右の余白 160 − 右の列 400 − あいだ 56
    box({ flexDirection: 'column', width: 584, flexShrink: 0, justifyContent: 'center', marginRight: 56 }, [
      box({ alignItems: 'center', gap: 20 }, [
        h('img', { width: 64, height: 72 }, [], { src: iconDataUrl, width: 64, height: 72 }),
        box({ fontSize: 64, fontWeight: 700, letterSpacing: 2 }, [t.title]),
      ]),
      box({ marginTop: 36, flexDirection: 'column', fontSize: lang === 'ja' ? 46 : 40, fontWeight: 700, lineHeight: 1.35 },
        t.headline.split('\n').map((line) => box({}, [line]))),
      // 改行の位置は文言の \n で決める（単語の途中で折り返さないように）
      box({ marginTop: 28, flexDirection: 'column', fontSize: 26, color: C.muted, lineHeight: 1.5 }, t.sub.split('\n').map((line) => box({}, [line]))),
    ]),
    // 右: アプリの画面のようす（今の授業と、近い締切）
    box({ flexDirection: 'column', width: 400, flexShrink: 0, justifyContent: 'center', gap: 24 }, [
      box({ flexDirection: 'column', background: C.surface, border: `2px solid ${C.line}`, borderRadius: 24, padding: 32 }, [
        box({ alignItems: 'center', gap: 14 }, [
          box({ background: C.accentSoft, color: C.accent, fontSize: 24, fontWeight: 700, padding: '6px 16px', borderRadius: 999 }, [card.now]),
          box({ fontSize: 34, fontWeight: 700 }, [card.course]),
        ]),
        box({ marginTop: 14, fontSize: 24, color: C.muted }, [card.time]),
        box({ marginTop: 24, justifyContent: 'center', background: C.accent, color: '#ffffff', fontSize: 26, fontWeight: 700, padding: '14px 0', borderRadius: 14 }, [card.attend]),
      ]),
      box({ flexDirection: 'column', background: C.surface, border: `2px solid ${C.line}`, borderRadius: 24, padding: '24px 32px' }, [
        box({ color: C.warn, fontSize: 24, fontWeight: 700 }, [card.due]),
        box({ marginTop: 8, fontSize: 30, fontWeight: 700 }, [card.report]),
      ]),
    ]),
  ]);

  // 使う文字だけ（画像に出す文字すべて）
  const text = JSON.stringify(COPY[lang]);
  const svg = await satori(tree, {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Noto Sans JP', data: await font(text, 400), weight: 400, style: 'normal' },
      { name: 'Noto Sans JP', data: await font(text, 700), weight: 700, style: 'normal' },
    ],
  });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}

/** エスケープ（属性に入れる文字） */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 言語ごとのメタタグ */
function metaTags(lang) {
  const t = COPY[lang];
  const url = `${SITE_URL}${t.path}`;
  const image = `${SITE_URL}/og/${lang}.png`;
  const alt = lang === 'ja' ? COPY.ja.headline.replace('\n', '') : COPY.en.headline.replace('\n', ' ');
  return [
    `<meta name="description" content="${esc(t.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="FMS" />`,
    `<meta property="og:title" content="${esc(t.title)}" />`,
    `<meta property="og:description" content="${esc(t.description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(alt)}" />`,
    `<meta property="og:locale" content="${t.locale}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'ja' ? COPY.en.locale : COPY.ja.locale}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(t.title)}" />`,
    `<meta name="twitter:description" content="${esc(t.description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
  ].map((l) => `    ${l}`).join('\n');
}

const MARK = '<!-- OGP -->';

const html = await readFile(new URL('index.html', DIST), 'utf8');
if (!html.includes(MARK)) throw new Error(`dist/index.html に ${MARK} がありません`);

const icon = await readFile(new URL('../public/favicon.svg', import.meta.url));
const iconDataUrl = `data:image/svg+xml;base64,${icon.toString('base64')}`;

await mkdir(new URL('og/', DIST), { recursive: true });
await mkdir(new URL('en/', DIST), { recursive: true });
for (const lang of ['ja', 'en']) {
  await writeFile(new URL(`og/${lang}.png`, DIST), await image(lang, iconDataUrl));
}
await writeFile(new URL('index.html', DIST), html.replace(MARK, metaTags('ja').trimStart()));
await writeFile(
  new URL('en/index.html', DIST),
  html.replace('<html lang="ja">', '<html lang="en">').replace(MARK, metaTags('en').trimStart()),
);
// 404 のページ: 検索結果に出さない（noindex）。OGP のタグは入れない
await writeFile(new URL('404.html', DIST), html.replace(MARK, '<meta name="robots" content="noindex" />'));
console.log('OGP: dist/og/ja.png・dist/og/en.png・dist/en/index.html・dist/404.html を作りました');
