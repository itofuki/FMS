// src/main.tsx

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'

import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import { MantineProvider } from '@mantine/core';
import { theme } from './theme';

import { registerSW } from 'virtual:pwa-register';
// 新しい版を出した（デプロイした）ときの反映:
//   iPhone のホーム画面のアプリは、閉じても裏に残っていて、次に開いても「続きから」になることが多い。
//   そのままだと新しい版を確かめないので、アプリが前に出てくる（開く・切り替えて戻る）たびに確かめる。
//   新しい版があれば autoUpdate（vite.config.ts）により入れ替わり、画面が読み込み直されて反映される。
//   使っている途中で急に読み込み直さないよう、確かめるのは前に出てきた時だけ（最短 1 分おき）にする。
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastCheck < 60_000) return;
      lastCheck = Date.now();
      registration.update().catch(() => { /* 通信できないときは次の機会に */ });
    });
  },
});


const app = (
  <React.StrictMode>
    {/* テーマは端末ごとに localStorage（mantine-color-scheme-value）へ保存される */}
    <MantineProvider defaultColorScheme="auto" theme={theme}>
      <App />
    </MantineProvider>
  </React.StrictMode>
);
// ログイン画面は、ビルドのときに作った HTML が入っている（scripts/prerender.mjs）。その HTML をそのまま使って動かす（hydrate）。
// HTML は ? のない URL の画面なので、?relogin=1 などが付いているときは使わずに描き直す（中身が合わないため）
const container = document.getElementById('root')!;
if (container.hasChildNodes() && !window.location.search) ReactDOM.hydrateRoot(container, app);
else {
  container.replaceChildren();
  ReactDOM.createRoot(container).render(app);
}
