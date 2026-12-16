/* e2e/attendance.e2e.ts
 * LMS の出欠の画面（mobile_view_activity）を、本人が「出席」を押すまで読まないことを確かめる。
 * この画面は読むだけでも出席が付くことがある（先生が「状態を自動で付ける」にした、パスワードのない回）ので、
 * 時間割を開いた・時間がたった・画面に戻っただけで読んだら、このテストを落とす。
 * LMS への通信は、すべてここで受けて返す（本物の LMS には送らない）。
 */
import { expect, test, type Page } from '@playwright/test';

const LMS = 'https://lms-tokyo.iput.ac.jp';
const CMID = 5001;

// 火曜 2 限（10:55〜12:25）の授業。出欠ページあり
const timetable = [
  { id: 101, wday: 'Tue', period: 2, name: 'ネットワーク', teacher: '佐藤', classroom: '501', category_code: null, attendance_id: CMID, start_time: null, end_time: null },
];

// 出欠の画面（読んだ時点で LMS が自動で記録したあと: ボタンの代わりに状態の文字が出る）
const recordedView = `<div><ion-item><ion-label><h2>2026/12/15 (火) 10:55AM - 12:25PM</h2><h3></h3><h3>出席</h3></ion-label></ion-item></div>`;

// 受け付け中の回（パスワードが要る）と、その入力画面
const openView = `<div><ion-item><ion-label><h2>2026/12/15 (火) 10:55AM - 12:25PM</h2><h3></h3><h3></h3>
<ion-button method="mobile_user_form" [args]="{cmid: ${CMID}, courseid: 101, sessid: 9001, timestamp: 1}"></ion-button></ion-label></ion-item></div>`;
const passwordForm = `<div><ion-input type="text" name="studentpass"></ion-input></div>`;

/** LMS に送られた出欠の画面の読み込み（method の名前。出席を送ったものは「送信」） */
async function watchLms(page: Page, view = recordedView) {
  const calls: string[] = [];
  await page.route(`${LMS}/**`, async (route) => {
    const body = new URLSearchParams(route.request().postData() ?? '');
    const wsfunction = body.get('wsfunction') ?? '';
    const method = [...body.entries()].find(([k]) => k === 'method')?.[1] ?? '';
    const submitted = method === 'mobile_view_activity' && body.get('args[2][name]') === 'sessid';
    calls.push(submitted ? '送信' : method || wsfunction);
    const html = submitted
      ? `{{ 'plugin.mod_attendance.attendancesuccess' | translate }}`
      : method === 'mobile_view_activity' ? view : method === 'mobile_user_form' ? passwordForm : '';
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(wsfunction === 'tool_mobile_get_content' ? { templates: [{ html }] } : []) });
  });
  return calls;
}

async function openTimetable(page: Page, time = '2026-12-15T11:00:00+09:00', rows: unknown[] = timetable, stored: Record<string, string> = {}) {
  // 既定は火曜の 11:00（2 限の授業中。受付の時間〔10:50〜11:00〕のあと）
  await page.clock.install({ time: new Date(time) });
  await page.addInitScript(({ rows, stored }) => {
    (window as unknown as { __e2eTimetable: unknown }).__e2eTimetable = rows;
    localStorage.setItem('fms_lms_username', 'e2e');
    localStorage.setItem('fms_lms_token', 'e2e-token');
    localStorage.setItem('fms_lms_userid', '1');
    for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
  }, { rows, stored });
  await page.goto('/mypage?tab=timetable');
}

test('時間割を開いて時間がたっても、出欠の画面は読まない。「出席」を押したときだけ読む', async ({ page }) => {
  const calls = await watchLms(page);
  await openTimetable(page);
  const send = page.getByRole('button', { name: '出席', exact: true }).first();
  await expect(send).toBeVisible();

  // 5 分たつ（前は 1 分ごとに読んでいた）。画面に戻ったとき（focus）も読まない
  await page.clock.runFor(5 * 60_000);
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(60_000);
  expect(calls.filter((m) => m === 'mobile_view_activity')).toEqual([]);

  // パスワードが空でも押せる（パスワードの要らない回のため）。押すと、その授業の出欠を 1 回だけ読む
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByText('LMS の記録: 出席').first()).toBeVisible();
  expect(calls.filter((m) => m === 'mobile_view_activity')).toHaveLength(1);
});

test('パスワードの要る回: 空で押すと入れるように言い、入れて押すと送る', async ({ page }) => {
  const calls = await watchLms(page, openView);
  await openTimetable(page);
  const send = page.getByRole('button', { name: '出席', exact: true }).first();
  await send.click();
  await expect(page.getByText('この授業はパスワードが要ります').first()).toBeVisible();
  expect(calls).not.toContain('送信');

  await page.getByRole('textbox', { name: '出席パスワード（出席受付中）' }).first().fill('abc123');
  await send.click();
  await expect(page.getByText('出席済み').first()).toBeVisible();
  expect(calls.filter((m) => m === '送信')).toHaveLength(1);
});

test('開始 5 分前〜授業の終わりは入力欄を出し、受付の時間（既定は 5 分前〜5 分後）だけ青く光る。LMS は読まない', async ({ page }) => {
  const calls = await watchLms(page);
  // 火曜 10:52（2 限の開始 3 分前。受付の時間）
  await openTimetable(page, '2026-12-15T10:52:00+09:00');
  const bar = page.locator('form:visible div[title]').first();
  await expect(bar).toBeVisible();
  await expect(bar).toHaveClass(/border-accent/);

  // 11:01（受付は終わったが授業中）: 入力欄はそのまま、光らない
  await page.clock.runFor(9 * 60_000);
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveClass(/border-accent/);
  expect(calls.filter((m) => m === 'mobile_view_activity')).toEqual([]);
});

test('開始 5 分前より前は、入力欄を出さない', async ({ page }) => {
  await watchLms(page);
  // 火曜 10:49（2 限の開始 6 分前）
  await openTimetable(page, '2026-12-15T10:49:00+09:00');
  await expect(page.getByText('ネットワーク').first()).toBeVisible();
  await expect(page.locator('form:visible div[title]')).toHaveCount(0);
  // 1 分たつと出る
  await page.clock.runFor(60_000);
  await expect(page.locator('form:visible div[title]').first()).toBeVisible();
});

test('同じ授業が 3・4 限と続くとき、3 限で出席を入れても、4 限の欄は「出席済み」にせず青く光る', async ({ page }) => {
  await watchLms(page);
  // 火曜 3 限（13:20〜14:50）と 4 限（15:00〜16:30）が同じ授業（出欠ページも同じ）
  const rows = [3, 4].map((period) => ({ ...timetable[0], period }));
  // 3 限の 13:23 に、FMS から出席を入れた
  const stored = { [`fms_attended_${CMID}`]: `2026-12-15:9001:${13 * 60 + 23}` };

  // 13:24（3 限の受付の時間）: 3 限の欄は入力欄を出したまま「出席済み」と添え、光らせない
  await openTimetable(page, '2026-12-15T13:24:00+09:00', rows, stored);
  const bar = page.locator('form:visible div[title]').first();
  await expect(bar).toBeVisible();
  await expect(page.getByText('出席済み').first()).toBeVisible();
  await expect(bar).not.toHaveClass(/border-accent/);

  // 14:57（4 限の受付の時間）: 4 限の欄は「出席済み」にせず、青く光る
  await page.clock.runFor(93 * 60_000);
  await expect(bar).toBeVisible();
  await expect(bar).toHaveClass(/border-accent/);
  await expect(page.getByText('出席済み')).toHaveCount(0);
});

test('もう入れた回で「出席」を押すと、送り直さず「出席済み」と出す', async ({ page }) => {
  const calls = await watchLms(page, openView);
  // 2 限の 10:53 に、FMS からこの回（9001）を入れた。LMS は記録したあともボタンを残している
  await openTimetable(page, '2026-12-15T10:56:00+09:00', timetable, { [`fms_attended_${CMID}`]: `2026-12-15:9001:${10 * 60 + 53}` });
  await expect(page.getByText('出席済み').first()).toBeVisible();
  await page.getByRole('textbox', { name: '出席のパスワード' }).first().fill('abc123');
  await page.getByRole('button', { name: '出席', exact: true }).first().click();
  await expect(page.getByText('出席済み').first()).toBeVisible();
  await expect(page.getByText('まだ出席を受け付けていません')).toHaveCount(0);
  expect(calls).not.toContain('送信');
});
