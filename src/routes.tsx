/* src/routes.tsx
 * 画面の一覧（URL と画面）。ブラウザ（App.tsx）と、ビルド時に HTML を作るとき（entry-prerender.tsx）の両方で使う。
 */
import { lazy, Suspense, type ReactNode } from "react";
import type { RouteObject } from "react-router-dom";
import Layout from './components/Layout';

// 画面ごとに JS を分け、開いた画面の分だけ読み込む（ログイン画面でマイページの JS を読まない）
const LoginForm = lazy(() => import('./pages/LoginForm'));
const MyPage = lazy(() => import('./pages/MyPage'));
const NotFound = lazy(() => import('./pages/NotFound'));
/** 画面の JS を読み込むあいだは何も出さない（すぐ終わるので、仮の表示は出さない） */
const page = (node: ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

// 画面の一覧。日本語は「/…」、英語は「/en/…」に同じ画面を置く（言語は URL から決める。i18n/lang.ts）
const pages: RouteObject[] = [
  {
    // トップ（/・/en）はログイン画面と同じ。ログイン済みならマイページへ移る
    // （index.html の小さなスクリプトが描く前に移し、ログイン画面の中でも確かめる）
    index: true,
    element: page(<LoginForm />),
  },
  {
    path: "login",
    element: page(<LoginForm />),
  },
  {
    path: "mypage",
    element: page(<MyPage />),
  },
  {
    // 存在しない URL（サーバーも 404 を返す。vercel.json）
    path: "*",
    element: page(<NotFound />),
  },
];

export const routes: RouteObject[] = [
  { path: "/en", element: <Layout />, children: pages },
  { path: "/", element: <Layout />, children: pages },
];
