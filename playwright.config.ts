// playwright.config.ts
// キー操作のテスト（dev 共通ルール 9 章）。マウスを使わずに、主な操作を最後まで通す。
// 手元では、すでに入っているブラウザを使うときに PLAYWRIGHT_CHROMIUM に実行ファイルの場所を入れる。
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  // 手元では同時に動かす数を 2 つまでにする（パソコンが重いと、開発用のサーバーの最初の読み込みが遅れて時間切れで落ちるため）。
  // CI はこれまでどおり（Playwright が決める数）
  workers: process.env.CI ? undefined : 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5188',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {},
      },
    },
  ],
  webServer: {
    command: 'npx vite --config vite.e2e.config.ts',
    url: 'http://localhost:5188',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
