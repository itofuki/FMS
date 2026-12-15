/* e2e/keyboard.e2e.ts
 * キー操作のテスト（dev 共通ルール 9 章）。マウスを使わずに、主な操作を最後まで通す。
 * Supabase は仮のもの（e2e/fakeSupabase.ts）。書き込みは window.__writes で確かめる。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

/** Tab を押して、目当てのものにフォーカスが来るまで進む（マウスを使わない） */
async function tabTo(page: Page, target: Locator, max = 60) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error('Tab で目当てのものに届きませんでした');
}

const writes = (page: Page) => page.evaluate(() => (window as unknown as { __writes: { table: string; op: string; payload?: unknown }[] }).__writes);
const tab = (page: Page) => new URL(page.url()).searchParams.get('tab');

test.beforeEach(async ({ page }) => {
  await page.goto('/mypage');
  await expect(page).toHaveURL(/tab=timetable/);
});

test('メニューを Tab と Enter で開き、ブラウザの戻る・進むで行き来できる', async ({ page }) => {
  // 題名（タブに出る名前）は、開いている画面の名前になる
  await expect(page).toHaveTitle('時間割 | FMS');
  const link = page.locator('aside').getByRole('link', { name: '課題' });
  await tabTo(page, link);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/tab=assignments/);
  await expect(page.getByRole('heading', { name: /^課題/ }).first()).toBeVisible();
  await expect(page).toHaveTitle('課題 | FMS');

  await page.goBack();
  await expect.poll(() => tab(page)).toBe('timetable');
  await expect(page).toHaveTitle('時間割 | FMS');
  await page.goForward();
  await expect.poll(() => tab(page)).toBe('assignments');
});

test('? でショートカットの一覧を開き、Esc で閉じるとフォーカスが元に戻る', async ({ page }) => {
  const link = page.locator('aside').getByRole('link', { name: '課題' });
  await tabTo(page, link);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'キーボードのショートカット' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('検索欄へ移る')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(link).toBeFocused();
});

test('Ctrl + K のコマンドパレットで、名前を入れて画面を開く', async ({ page }) => {
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', { name: 'コマンドパレット' });
  await expect(input).toBeFocused();
  await input.pressSequentially('課題');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/tab=assignments/);
});

test('課題の一覧：j で行へ移り、x で完了にし、n で追加のフォームを開く', async ({ page }) => {
  await page.goto('/mypage?tab=assignments');
  const rows = page.locator('[data-list-row]');
  await expect(rows).toHaveCount(2);

  await page.keyboard.press('j');
  await expect(rows.nth(0)).toBeFocused();
  await page.keyboard.press('j');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('k');
  await expect(rows.nth(0)).toBeFocused();

  await page.keyboard.press('x');
  await expect.poll(async () => (await writes(page)).some((w) => w.table === 'assignment_status' && w.op === 'upsert')).toBe(true);

  // n で追加のフォームを開くと、名前の欄にフォーカスが来て、前に入れた名前が候補に出る
  await page.keyboard.press('n');
  const name = page.getByLabel('課題名');
  await expect(name).toBeFocused();
  await expect(page.locator('#assignment-name-history option')).toHaveCount(2);
});

test('ご意見：開くと入力欄にフォーカスがあり、Ctrl + Enter で送信できる', async ({ page }) => {
  await page.goto('/mypage?tab=feedback');
  const box = page.getByRole('textbox', { name: 'ご意見・ご要望' });
  await expect(box).toBeFocused();
  await page.keyboard.type('キーボードだけで送ります');
  await page.keyboard.press('Control+Enter');
  await expect
    .poll(async () => (await writes(page)).find((w) => w.table === 'feedback' && w.op === 'insert')?.payload)
    .toMatchObject({ content: 'キーボードだけで送ります' });
});

test('/ で画面の検索欄へ移る（文字は入らない）', async ({ page }) => {
  // 検索欄は管理の画面にしかないので、ここでは仮の検索欄を置いて確かめる
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'search';
    input.setAttribute('aria-label', '仮の検索欄');
    document.querySelector('main')?.prepend(input);
  });
  await page.keyboard.press('/');
  const search = page.getByRole('searchbox', { name: '仮の検索欄' });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
});
