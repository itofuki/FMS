# FMS の作業メモ（Claude Code 用）

`/home/tk240383/dev/CLAUDE.md`（dev 共通のルール）もあわせて読む。ここに違うことが書いてあれば、こちらを優先する。

## このアプリ
学生向けの Web アプリ。時間割・LMS（Moodle）の課題と出欠・施設の開放時間・テスト対策クイズ・プッシュ通知をまとめて扱う。
- 画面：React + Vite + TypeScript、Tailwind（色はトークン）、Mantine、react-query。Vercel で公開（main に入ると自動で公開）
- サーバー：Supabase（PostgreSQL・RLS・Edge Functions〔Deno〕）
- 詳しい説明は `README.md`

## やりとり
- 返事・報告は日本語で書く。UI は派手にせず、ふつうの形にする
- 作業は Issue → ブランチ → PR。main に直接コミットしない
- コミット・push・PR は、ユーザーに言われてから。マージは「マージして」と言われてから（`gh pr merge <番号> --squash --delete-branch`）
- 本番の DB（マイグレーション）と Edge Functions の公開は、そのたびにユーザーの OK をもらってから

## コマンド
| すること | コマンド |
|---|---|
| 開発サーバー | `npm run dev` |
| 型チェック | `npx tsc -p tsconfig.app.json --noEmit` |
| lint | `npx eslint src`（CI は `npm run lint`） |
| テスト | `npx vitest run`（CI は `npm test`） |
| キー操作のテスト | `PLAYWRIGHT_CHROMIUM=~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome npm run test:e2e`（Supabase は仮のもの。CI でも動く） |
| ビルド | `npm run build` |
| Edge Functions の型チェック | `deno check --config supabase/functions/<名前>/deno.json supabase/functions/<名前>/index.ts`（deno は手元にない。使うときは作業用の一時フォルダに入れ、できた `deno.lock` は消す） |
| 本番 DB にマイグレーションを当てる | `npx --no-install supabase db push --linked`（OK をもらってから） |
| 本番 DB を読むだけ | `npx --no-install supabase db query --linked "<SQL>"` |
| Edge Functions を公開 | `npx --no-install supabase functions deploy <名前>…`（`--linked` は付けない。OK をもらってから） |

PR を出す前に、型チェック・lint・テストを通す。CI（`.github/workflows/ci.yml`）は、画面（lint・テスト・ビルド）、キー操作のテスト（Playwright）、Edge Functions（deno check）を確かめる。

## 構成
- `src/pages`・`src/components`：画面。`src/hooks`：データの取得（react-query）。`src/lib`：計算・LMS との通信（テストは同じ名前の `.test.ts`）
- `supabase/migrations`：DB の変更（ファイル名は日付順）。`supabase/functions/<名前>`：Edge Functions。`supabase/functions/_shared`：画面とサーバーの両方で使う計算
- `scraper-api/`：別の小さな道具（Playwright が入っている。画面の確認に使う）

## 気をつけること
- **時限の時刻は 2 か所にある**：`src/lib/schedule.ts`（画面）と `supabase/functions/_shared/reminders.ts`（通知・カレンダー）。両方を直し、`src/lib/periods.test.ts` で同じことを確かめる。サーバー側を変えたら `notify-scheduler` と `calendar-feed` を公開し直す
- **授業の休み・休講・変更・補講は `class_events` 表**（kind = break / cancel / change / extra）。日ごとの計算は `_shared/exceptions.ts` の `resolveDay` に 1 つだけあり、画面とサーバーの両方で使う
- **LMS の出欠**：出席を送るのは、モバイル用の `tool_mobile_get_content`（`mod_attendance` の `mobile_view_activity`）だけ（`src/lib/attendanceMark.ts`）。`mod_iledt_mark_attendance` は呼ばない。送ったあとは読み直して、記録できたかを確かめる
- 出欠の QR は `…/mod/attendance/attendance.php?qrpass=<パスワード>&sessid=<回>`。`qrpass` は、その回の出席パスワードと同じ
- 出席の画面を LMS に送らずに試すときは、URL に `?debugAttend=1` を付ける（「出席」を押すと仮の「受け付け中」の回になり、パスワード `test` で「出席済み」）。入力欄が出る時間・青く光る時間は本番と同じく時刻で決まるので、`?debugTime=11:37` などで時刻をずらす
- 色は `src/index.css` のトークン（`bg-surface`・`text-fg`・`text-accent` など）を使う。`slate-900` などの色を直接書かない
- コメントと画面の文言は日本語で、やさしい言葉で書く

## 画面の確かめ方
- 一時的に `__vite.preview.config.ts`・`__preview.html`・`src/__preview.tsx` を作り、確かめたい部品だけを出す（Supabase は必要なら差し替える）
- Playwright は `scraper-api/` のものを使う（`createRequire("/home/tk240383/dev/myfms/scraper-api/")`。ブラウザは `~/.cache/ms-playwright/chromium-1255`）
- カメラは `--use-fake-device-for-media-stream --use-file-for-fake-video-capture=<y4m>` で、画像（ffmpeg で y4m に変換）に差し替えられる
- 横幅 320px・390px、ライト・ダークで見る。終わったら一時ファイルと `dev-dist` を消す

## 秘密の値
- `.env` は読まない（`.claude/settings.json` で禁止している）。必要な変数の名前は `.env.example` を見る
