# FMS (Facility & Learning Management System)

## 📖 概要 (Overview)
FMSは、学内の施設開放スケジュール（自習室・談話室）、個人の時間割、およびLMS（Moodle）の課題を一元管理し、学生のキャンパスライフを効率化するためのWebアプリケーションです。

管理者がSlackに投稿した時間割PDFを自動で読み取ってデータベースに登録する「施設管理機能」に加え、LMS（Moodle）のWeb APIと同期した「課題タスク管理機能」、「テスト対策クイズ」や「自動出席機能」を備えており、学生に必要な情報へのアクセスとタスク管理をシームレスに提供します。

## ✨ 主な機能 (Features)

### 🔑 ログイン
* **LMS の ID とパスワードでログインします**（Open LMS アプリと同じ `login/token.php` で本人確認。パスワードは保存しません）。新規登録の画面はなく、LMS のユーザーごとに FMS のアカウントが自動で作られます（内部の識別子は `lms-<LMSのユーザーID>@users.fms.invalid`）。
* ログインと同時に LMS 連携も済みます。ログアウトすると、この端末の LMS のトークンとキャッシュも消えます。

### 👤 ユーザー（学生）向け機能
* **📅 スケジュール＆時間割確認機能**
  * 自習室・談話室の開放時間をカレンダー形式で一目で確認できます。
  * **時間割は LMS の今学期のコースから自動で作ります**（コース名の「火曜3・4限」などから曜日・時限を読み取り、担当教員・出欠ページも LMS から取得）。読み取れないコースの曜日・時限や教室は設定画面で入力できます。（LMS に接続していない場合は、以前に保存した学科・クラスがあればそこから DB の時間割を表示します。設定画面で学科・クラスを選ぶ欄はなくしました。）
  * 「今日」（タイムライン）と「週」の表示、授業中／次の授業の表示に対応しています。
* **✅ 出席率と「あと何回休めるか」**
  * LMS の出欠（`mod_attendance`）から科目ごとの出席率を 1 日 1 回取得し、授業カードに表示します。
  * 大学の基準（全15回・45点のうち減点11点まで。欠席 −3点・遅刻 −1点。1日のコマ数に応じて上限が増える）から、あと何回休めるかを表示します。
* **🗓 カレンダー購読**
  * 時間割（8週間先まで）と未完了課題の締切を、iPhone / Google カレンダーなどで購読できます（ユーザーごとの推測できない URL。作り直し・停止が可能）。
* **📝 LMS連携 ＆ 課題タスク管理（キャッシュによる超高速UI）**
  * 設定画面からLMS（Moodle）にログインすると、Moodle Web API（`mod_assign_get_assignments` / `core_calendar_get_action_events_by_timesort`）経由で課題・アンケート等の締切と提出状況を自動的に同期・集約します。
  * **パスワードは保存しません。** ログイン時に一度だけ使い、発行された Moodle のアクセストークンのみをブラウザに保存します（トークン失効時は再ログインを求めます）。
  * 登録された公式課題だけでなく、自分だけの「個人課題」を手動で追加・編集・削除することも可能です。
  * **⚡ 高いUXを実現するステータス管理**: 完了した課題のチェックボックスを操作した際、**楽観的アップデート（Optimistic Updates）**技術を導入しているため、サーバーの応答を待たずに画面上のチェック状態が瞬時に切り替わり、ストレスのない操作感を提供します。
* **🧠 テスト対策クイズ**
  * 管理者が登録した「過去問題」「予想問題」を科目ごとに出題します（自由記述 / 多肢選択、解説・複数画像に対応）。
* **🔔 プッシュ通知**
  * 未完了の課題について、締切の指定時間前（設定で 1〜72 時間前から1つ選択）に通知します。
  * 授業開始5分前に「出席ページを開く / 閉じる」を選べる通知を送ります（アプリを閉じていても届きます）。
* **⚡ 授業時間連動型・自動出席オープン機能**
  * 時間割と連動し、該当する授業の開始時間になると、ワンタップ（または自動）で出席登録画面や関連ページをスマートに開きます。
  * 時間割では、出欠を打てる時間（開始10分前〜授業終了）だけ「出席する」を表示します。

### ⚙️ 管理者・システム向け機能
* **🤖 SlackからのPDF時間割自動取り込みパイプライン**
  * 管理者が指定のSlackチャンネルに時間割PDFを投稿するだけで、表組み（結合したセルを含む）を読み取り、時限ごとのスケジュールデータとしてデータベースに反映します。
  * AI は使わず、PDF の中の文字と線の位置から表を組み立てるので、読み違いが起きません。結果は Slack のスレッドに返信します。

## 🛠 技術スタック (Tech Stack)

### Frontend
* **Framework / Library**: React (Vite / React Router)
* **State Management & Caching**: `@tanstack/react-query` (React Query)
* **UI Components**: Mantine UI (`@mantine/core`, `@mantine/dates`), `react-icons`
* **Date Utility**: `date-fns`, `dayjs`
* **Styling**: Tailwind CSS
* **Hosting**: Vercel
  * `vercel.json` で、URL ごとに返す HTML（トップ・ログインは先に作った HTML、マイページは中身のない HTML、それ以外は 404）と、セキュリティのヘッダー（`X-Content-Type-Options`・`Referrer-Policy`・`X-Frame-Options`・CSP の `frame-ancestors`）を決めている
  * **一時停止の防止**：Supabase の無料プランは、7 日間使われないと一時停止する。長期休みでも止まらないように、Vercel の Cron が毎日 1 回（日本時間の午前 3 時ごろ）`api/keep-alive.ts` を呼び、DB の関数 `keep_alive()` で DB にアクセスする。最後にアクセスした時刻は `keep_alive` 表に残る
    * Vercel の環境変数に `CRON_SECRET`（長いランダムな文字列）を入れておく。これがないと Cron から呼べない
    * 構成の見直し（2026 年 12 月）：Supabase Pro（月 25 ドル）・Neon（毎分の通知で無料枠の計算時間を超える）・Cloudflare（作り直しが大きい）と比べ、無料で手間の小さいこの方法にした

### テーマ（ライト / ダーク）
* 設定画面とヘッダーのボタンで「ライト / ダーク」を切り替えられます（端末ごとに保存。未選択のときは端末の設定に合わせて表示）。
* 色は `src/index.css` のトークン（`--bg` / `--surface` / `--fg` / `--accent` / `--up` / `--down` など）で定義し、Tailwind からは `bg-surface` `text-fg` `border-line` `text-accent` `bg-accent-solid` `text-on-accent` `text-up` `text-down` `text-warn` のように使います。
* **コンポーネントに `slate-900` や `cyan-400` などの生の色を直接書かないでください。** トークンを使えばライト・ダーク両方に自動で対応します。

### Backend & Infrastructure (BaaS)
* **Database & Auth**: Supabase (PostgreSQL / Row Level Security)
* **Storage**: Supabase Storage (PDF原本のバックアップ保存)
* **Serverless Functions**: Supabase Edge Functions (Deno)

### AI & Integrations / APIs
* **AI Model**: Google Generative AI（テスト対策クイズの作成・出席パスワードの読み取り）
* **PDF**: pdfjs-dist（自習室の時間割 PDF から文字と線を取り出す）
* **LMS Integration**: Moodle Web Service API（`moodle_mobile_app` トークン）
* **Push**: Web Push（VAPID）
* **External API**: Slack API (Events API, Web API)

## 🏗 アーキテクチャ概略 (Architecture)

### 1. 施設スケジュール同期（自動取り込み）
`SlackでPDF投稿` -> `Edge Function検知` -> `PDFの文字と線から表を組み立てる(JSON化)` -> `Supabase DB保存` -> `Slackのスレッドに結果を返信`

### 2. LMS課題同期 ＆ クライアントキャッシュ
1. **データ同期**: ブラウザに保存した Moodle トークンを Supabase Edge Function (`fetch-lms-assignments`) に渡し、課題一覧・提出状況・カレンダーの締切イベントを取得。提出済みの課題は差分取得でスキップし、10分ごとにフルリフレッシュします。添付ファイルURLにはトークンを含めず、開く直前にフロントで付与します。
2. **重複排除と統合**: 取得したLMSの公式課題データと、Supabase内の `assignment` テーブルに保存された「個人課題」データをフロントエンド側で動的に統合。
3. **キャッシュ・状態管理**: `React Query` がデータをクライアント側にキャッシュし、不要なAPI通信を削減。
4. **楽観的アップデート**: 課題のチェック（完了/未完了のトグル）時は、DB（`assignment_status` / `lms_assignment_status`）への非同期書き込みと同時に、画面上のキャッシュを即座に書き換えて先行反映します。

### 3. 時間割＆出席連動
設定の「授業開始5分前」で動作を選べます。
* **通知する**: `pg_cron（毎分）` -> `notify-scheduler` -> `時間割（get_effective_timetable）から5分後に始まる授業を判定` -> `Web Push`
* **自動で開く**: FMS を開いている場合のみ、ブラウザが出席ページを自動で開きます。

### 4. 締切リマインダー
LMS のトークンはサーバーに保存しない方針のため、FMS（マイページ）を開いて課題を取得するたびに「未完了かつ締切前の課題」を `user_deadlines` に同期し、`notify-scheduler` はこの表だけを見て通知します。重複送信は `notification_log` で防ぎます。
> LMS で直接提出して FMS を開いていない場合は、提出済みでも通知されることがあります。

### 5. LMS からの時間割・出席率
LMS のトークンはブラウザにしかないため、LMS への問い合わせはブラウザから直接行い（Open LMS アプリと同じ Web サービス。読み出しのみ）、結果をサーバーへ同期します。
* **時間割**: `core_enrol_get_users_courses` / `core_course_get_courses_by_field` / `core_course_get_contents` で今学期のコース・担当・出欠ページを取得し、1日1回 `sync_user_lms_courses` で `user_lms_courses` に同期。`get_effective_timetable` が `user_course_settings`（手入力の曜日・時限・教室・非表示）と合わせて時間割を組み立てます。画面・授業前の通知・カレンダー購読はすべてこの RPC を使います。
* **出席率**: `tool_mobile_get_content`（`mod_attendance` / `mobile_view_activity`）の HTML から、`plugin.mod_attendance.<名前>` の直後の値を拾います。1日1回取得して端末にキャッシュします。
* LMS のログインが切れているなどで更新できないときは、時間割に控えめなお知らせを出し、前回の内容で表示を続けます。
* 時限の時刻は画面側 `src/lib/schedule.ts` とサーバー側 `supabase/functions/_shared/reminders.ts` の2か所にあり、`src/lib/periods.test.ts` で一致を確かめています。

### 6. カレンダー購読
`calendar_feeds`（ユーザーごとのトークン）-> `calendar-feed` Edge Function（JWT 検証なし。トークンで本人を特定）-> `get_effective_timetable` と `user_deadlines` から `.ics` を生成。

---

## 🚀 自習室時間割の自動取り込みシステム (Slack -> Supabase)

### 処理の詳細
1. **イベント検知**: Slack に時間割 PDF が投稿される（または、PDF の投稿へのリンクが共有される）と、Edge Function（`slack-schedule-receiver`）が Webhook を受け取ります。リクエストは Slack の署名（`X-Slack-Signature`, `SLACK_SIGNING_SECRET`）で検証し、5分より古いものは拒否します。
2. **すぐに返事**: Slack は 3 秒以内に返事がないと送り直してくるので、すぐに 200 を返し、残りは裏で続けます（`EdgeRuntime.waitUntil`）。しばらく使われていないと起動に 4〜5 秒かかり、最初の 1 回を受け取れないことがあるので、「時間切れ」（`x-slack-retry-reason: http_timeout`）による送り直しは処理します（保存は上書きなので、2 回処理しても結果は同じです）。それ以外の送り直しは無視します。
3. **PDF取得**: メッセージに付いたファイル、なければリンク先のメッセージ（`conversations.history`）から、名前に「自習室」が入った PDF を探してダウンロードします。リンク先は、本文に「談話室」と「自習室」の両方が入った投稿だけを読みます（スレッドの中の投稿は読めません）。
   * 全体連絡のチャンネルから `#自習室案内` へのリンクは、Slack のワークフロー（トリガー「メッセージが投稿されたとき」、キーワード「自習室」）で貼っています。ワークフローのキーワードは本文にしか当たらず、ファイル名には当たりません。
4. **読み取り**（`supabase/functions/_shared/studyRoomPdf.ts`）:
   * 時間割の PDF は Excel から書き出したもので、文字と線が座標つきで入っています。pdfjs で取り出し、AI を使わずに表を組み立てます。
   * 「1限」〜「6限～」の見出しで列を、「談話室」「自習室」で行を決め、行を通る黒い縦線のない境目は「セルがつながっている」と判断します。部屋番号は、文字が入っているブロックの時限すべてに入れます。
   * 「談話室」「自習室」の行がない日（終日閉館など）は、すべて `"-"` にします。
   * 年は年度で決めます（ファイル名の「26年度」、なければ今日の年度。1〜3 月は次の年）。
   * 形がいつもと違うとき（見出しがそろわない、境目でないところに線がある、部屋の欄が部屋番号の形でない、など）は、何も保存しません。
5. **データ保存**:
   * **Storage**: 元のPDFファイルを `images` バケットの `studyroom/` に保存。
   * **Database**: `schedule_metadata`（期間情報）および `room_schedules`（日別の詳細スケジュール）に `upsert` で保存。
6. **結果の返信**: 取り込めたか、取り込めなかった理由を、そのメッセージのスレッドに返信します（トークンに `chat:write` の権限が必要。なくても取り込みは行います）。

テストは、実物の PDF（`supabase/functions/_shared/__fixtures__/studyroom/`）と正しい答えで確かめています。

---

## 💻 ローカル環境の構築 (Getting Started)

### 前提条件 (Prerequisites)
* Node.js (v18以上推奨)
* パッケージマネージャー (npm / yarn / pnpm)
* Supabase CLI（`package.json` の開発依存に含まれているので `npx supabase ...` で実行できます）
* Docker Desktop (Supabaseローカル起動用。本番への `db push` / `functions deploy` には不要)
* Deno（任意。Edge Functions の型チェック用。CI でも実行しています）

### インストールと起動 (Installation & Running)

#### 1. パッケージのインストール
```bash
npm install
```

#### 2. 環境変数
```bash
cp .env.example .env.local   # VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY を設定
```

#### 3. 起動・検査
```bash
npm run dev     # 開発サーバー (http://localhost:5173)
npm test        # ユニットテスト (Vitest)
npm run test:e2e  # キー操作のテスト (Playwright。e2e/*.e2e.ts)。マウスを使わずに主な操作を通す。Supabase は仮のもの（e2e/fakeSupabase.ts）
                  # 初めては npx playwright install chromium。入っているブラウザを使うときは PLAYWRIGHT_CHROMIUM=<chrome の場所>
npm run lint    # ESLint（supabase/functions は Deno 向けのため対象外）
npm run build   # 型チェック + 本番ビルド + OGP（dist/og/ja.png・en.png と英語の dist/en/index.html。scripts/build-ogp.mjs。Google Fonts から字を取るのでネットが要る）
                # + ログイン画面の HTML を先に作る（トップ・/login の日本語・英語。scripts/prerender.mjs。マイページ用の中身のない HTML は dist/app.html）
deno check supabase/functions/*/index.ts   # Edge Functions の型チェック（任意。CI でも実行）
```

#### DB のバックアップ
Supabase の無料プランにはバックアップがないので、GitHub Actions（`.github/workflows/backup.yml`）が毎日 日本時間の 5:00 に DB を書き出す。
* 書き出すもの：`public`（アプリのデータ）・`auth`（ログインの情報）・`storage`（ファイルの目録）。画像などのファイルそのものは入らない
* リポジトリは公開なので、パスフレーズで暗号化（AES256）してから、Actions の成果物として 90 日置く
* 必要なシークレット：`SUPABASE_DB_URL`（Supabase の「Connect」→ Session pooler の接続文字列）、`BACKUP_PASSPHRASE`（なくすと戻せないので、別の場所にも控えておく）
* 手で動かす：Actions の「DB backup」→「Run workflow」
* 戻し方：
  ```bash
  gh run download <実行の番号> -n <成果物の名前>          # Actions の画面からも落とせる
  gpg --decrypt fms-db-….dump.gpg > fms.dump            # パスフレーズを聞かれる
  pg_restore --list fms.dump | head                      # 中身を確かめる
  pg_restore --dbname "<戻す先の接続文字列>" --no-owner --no-privileges --clean --if-exists fms.dump
  ```
  本番に戻す前に、まず新しいプロジェクトや手元の DB に戻して、中身を確かめる

#### データベース（マイグレーション）
```bash
npx supabase db push --linked   # supabase/migrations の未適用分を本番に反映（--linked を付けて本番を指定）
```

#### 4. Edge Functions
| 関数 | 用途 | JWT検証 | 必要なシークレット |
|---|---|---|---|
| `fetch-lms-assignments` | Moodle から課題を取得 | あり | なし |
| `send-push` | Web Push 送信（service_role / 本人あて / admin のみ） | あり | `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` |
| `notify-scheduler` | 締切リマインダー・授業前通知（pg_cron から毎分） | なし（`x-scheduler-secret` で検証） | `NOTIFY_SCHEDULER_SECRET`, VAPID 3種 |
| `slack-schedule-receiver` | Slack から時間割PDFを取り込み | なし（Slack署名で検証） | `SLACK_USER_TOKEN`（`channels:history`・`files:read`・`chat:write`）, `SLACK_SIGNING_SECRET` |
| `calendar-feed` | カレンダー購読用の .ics を返す | なし（`calendar_feeds` のトークンで本人を特定） | なし |
| `lms-login` | LMS の ID とパスワードでログイン（アカウント作成・セッション発行） | なし（LMS で本人確認） | なし |

```bash
npx supabase secrets set SLACK_SIGNING_SECRET=... GEMINI_QUIZ_API_KEY=...
npx supabase functions deploy fetch-lms-assignments
npx supabase functions deploy send-push
npx supabase functions deploy slack-schedule-receiver   # JWT 検証の有無は supabase/config.toml に記載
npx supabase functions deploy notify-scheduler
npx supabase functions deploy calendar-feed
npx supabase functions deploy lms-login
```

#### 5. 通知の定期実行（pg_cron）
`notify-scheduler` は migration で登録される cron ジョブから毎分呼ばれます。URL と共有シークレットは Vault に保存します（SQL Editor で実行）。
```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/notify-scheduler', 'notify_scheduler_url');
select vault.create_secret('<NOTIFY_SCHEDULER_SECRET と同じ値>', 'notify_scheduler_secret');
```

## 📁 主要なデータベーススキーマ (Database Schema)
### 施設管理関連
- schedule_metadata
    - filename (PK): PDFのファイル名
    - start_date: 時間割の開始日
    - end_date: 時間割の終了日
- room_schedules
    - target_date (PK): 対象日
    - talk_rooms: 談話室のスケジュール（要素数6のtext配列）
    - study_rooms: 自習室のスケジュール（要素数6のtext配列）

### 課題管理関連
- assignment: 手動で登録された個人課題・公式課題を格納
- assignment_status: 手動課題のユーザーごとの完了（done）ステータスを管理
- lms_assignment_status: LMSから同期された課題のユーザーごとの完了（done）ステータスを管理

### 通知
- push_subscriptions: 端末ごとのプッシュ購読（`register_push_subscription` RPC で登録）
- user_deadlines: 締切リマインダー対象の未完了課題（`sync_user_deadlines` RPC でクライアントが同期）
- notification_log: 送信済み通知（重複防止）
- profiles.deadline_reminder_hours / profiles.class_start_action: 通知設定

### 時間割（LMS）
- user_lms_courses: LMS から取った今学期のコース（コース名から読み取った曜日・時限、担当、出欠ページ。`sync_user_lms_courses` RPC でクライアントが同期）
- user_course_settings: 設定画面で入れた曜日・時限・教室・非表示
- get_effective_timetable(p_user_id): 共通の時間割。LMS のコースがあればそこから、なければ `get_user_timetable` から。本人と service_role のみ
- get_user_timetable(p_user_id): 学科・クラスからの従来の時間割（本人と service_role のみ。中身は `get_user_timetable_unchecked`）

### カレンダー購読
- calendar_feeds: ユーザーごとの購読用トークン（`ensure_calendar_feed` / `delete_calendar_feed` RPC）

### テスト対策
- quiz_questions: 一問一答の問題（`supabase/migrations` で管理）

> ⚠️ `supabase/migrations` には、クイズ・通知・時間割（LMS）・カレンダー購読などのテーブルしか含まれていません。それ以前からあるテーブル・RPC・RLS（`subjects`, `profiles`, `get_user_timetable_unchecked` など）は `supabase db pull` で取り込んでください。