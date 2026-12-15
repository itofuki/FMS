/* src/entry-prerender.tsx
 * ビルドのときに、ログイン画面の HTML を作る（scripts/prerender.mjs から使う。ブラウザでは読み込まない）。
 * JS を読み込む前から画面が見えるので、最初の表示が速くなる。ブラウザでは、この HTML をそのまま使って動かす（main.tsx の hydrate）。
 */
import React from 'react';
import { prerenderToNodeStream } from 'react-dom/static';
import { MantineProvider } from '@mantine/core';
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from 'react-router-dom';
import { AppProviders } from './App';
import { routes } from './routes';
import { theme } from './theme';
import { alternateUrls, SITE_URL } from './i18n/lang';

/** その URL の canonical と hreflang（画面の LangHead.tsx と同じ決め方）。HTML に最初から書いておくのに使う */
export { alternateUrls };

/** その URL（/login・/en/login）の画面の HTML（<div id="root"> の中身） */
export async function render(path: string): Promise<string> {
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request(`${SITE_URL}${path}`));
  if (context instanceof Response) throw new Error(`${path} を描けませんでした（${context.status}）`);
  const router = createStaticRouter(handler.dataRoutes, context);
  const errors: unknown[] = [];
  const { prelude } = await prerenderToNodeStream(
    <React.StrictMode>
      <MantineProvider defaultColorScheme="auto" theme={theme}>
        <AppProviders>
          <StaticRouterProvider router={router} context={context} hydrate={false} />
        </AppProviders>
      </MantineProvider>
    </React.StrictMode>,
    // 描く途中のエラーは、ビルドを止めて知らせる（欠けた HTML を作らないように）
    { onError: (error) => { errors.push(error); } },
  );
  if (errors.length) throw new Error(`${path} を描けませんでした: ${String(errors[0])}`);
  // 描き終わるまで待ってから（読み込み途中の画面がない状態で）文字にする
  const chunks: Uint8Array[] = [];
  for await (const chunk of prelude) chunks.push(chunk as Uint8Array);
  return new TextDecoder().decode(Buffer.concat(chunks));
}
