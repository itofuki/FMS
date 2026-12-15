/* src/lib/whatsNew.ts
 * 新しい機能を足したとき、そのメニューに小さな点を付けて知らせる（開いたら消える）。
 * 機能を足したら WHATS_NEW に 1 行足す。点は足した日から SHOW_DAYS 日だけ出す（古いものは自然に消える）。
 * 見たかどうかは、端末ごとに localStorage に残す（サーバーには送らない）。
 *
 * notice を付けたものは、その機能のボタンを囲んで、すぐ近くに吹き出しで説明も出す（components/Coachmark.tsx）。
 * 更新して初めて使う人に、何が増えたか・どこを押せばよいかが分かるように。
 * 点は画面を開くと消えるが、吹き出しは「わかった」かそのボタンを押すまで（または SHOW_DAYS 日たつまで）残す。
 */
import { useCallback, useSyncExternalStore } from 'react';

export type WhatsNew = {
  /** 点を付けるメニューの id（timetable・assignments・tips など） */
  menuId: string;
  /** 足した日（YYYY-MM-DD） */
  date: string;
  /** 何を足したか（コードを読む人のためのメモ。画面には出さない） */
  title: string;
  /** ボタンの近くに出す説明（辞書 whatsNew.notices のキー）。なければ点だけ */
  notice?: WhatsNewNoticeKey;
};

/** 説明の文言のキー（辞書 whatsNew.notices と同じ） */
export type WhatsNewNoticeKey = 'qrAttend';

export const WHATS_NEW: WhatsNew[] = [
  { menuId: 'tips', date: '2026-12-06', title: '便利ガイド: LMS の2段階認証を自動入力する' },
  { menuId: 'test-prep', date: '2026-12-06', title: 'テスト対策: 今日の1問（基本情報技術者試験）' },
  { menuId: 'timetable', date: '2026-12-15', title: '時間割: 出席の QR コードを読み取って出席する', notice: 'qrAttend' },
];

/** 点を出す日数 */
export const SHOW_DAYS = 30;
const STORAGE_KEY = 'fms.whatsNewSeen';
const CHANGE_EVENT = 'fms:whats-new-seen';
const DISMISS_KEY = 'fms.whatsNewDismissed';

const keyOf = (n: WhatsNew) => `${n.menuId}@${n.date}`;

/** 日付が SHOW_DAYS 日の間に入っているか（まだ先の日付・古いものは false） */
function isFresh(n: WhatsNew, today: string): boolean {
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${n.date}T00:00:00Z`)) / 86400000;
  return age >= 0 && age < SHOW_DAYS;
}

/** 点を出すメニューの id（today: YYYY-MM-DD、seen: 見たものの key） */
export function unseenMenuIds(entries: WhatsNew[], seen: ReadonlySet<string>, today: string): Set<string> {
  const ids = new Set<string>();
  for (const n of entries) {
    if (isFresh(n, today) && !seen.has(keyOf(n))) ids.add(n.menuId);
  }
  return ids;
}

/** その説明（notice）を出すか（閉じていない、SHOW_DAYS 日以内のものがあれば、その行） */
export function activeNotice(entries: WhatsNew[], dismissed: ReadonlySet<string>, notice: WhatsNewNoticeKey, today: string): WhatsNew | null {
  return entries.find((n) => n.notice === notice && isFresh(n, today) && !dismissed.has(keyOf(n))) ?? null;
}

/** そのメニューの新しい機能を、すべて見たことにした key の一覧 */
export function withMenuSeen(entries: WhatsNew[], seen: ReadonlySet<string>, menuId: string): Set<string> {
  const next = new Set(seen);
  for (const n of entries) if (n.menuId === menuId) next.add(keyOf(n));
  // 一覧から消えたものの key は捨てる（たまり続けないように）
  const alive = new Set(entries.map(keyOf));
  for (const k of next) if (!alive.has(k)) next.delete(k);
  return next;
}

function readKey(key: string): string {
  try { return localStorage.getItem(key) ?? '[]'; } catch { return '[]'; }
}
const readSeen = () => readKey(STORAGE_KEY);
const readDismissed = () => readKey(DISMISS_KEY);
const parseSeen = (raw: string): Set<string> => {
  try {
    const v: unknown = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch { return new Set(); }
};

function subscribe(cb: () => void) {
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 点を出すメニューと、メニューを見たことにする関数 */
export function useWhatsNew() {
  const raw = useSyncExternalStore(subscribe, readSeen, () => '[]');
  const unseen = unseenMenuIds(WHATS_NEW, parseSeen(raw), todayYmd());
  const markSeen = useCallback((menuId: string) => {
    const seen = parseSeen(readSeen());
    if (!WHATS_NEW.some((n) => n.menuId === menuId && !seen.has(keyOf(n)))) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...withMenuSeen(WHATS_NEW, seen, menuId)])); } catch { /* 保存できなくても困らない */ }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return { unseen, markSeen };
}

/** ボタンの近くに出す説明を出すかどうかと、閉じる（もう出さない）関数 */
export function useWhatsNewNotice(notice: WhatsNewNoticeKey) {
  const raw = useSyncExternalStore(subscribe, readDismissed, () => '[]');
  const active = activeNotice(WHATS_NEW, parseSeen(raw), notice, todayYmd()) !== null;
  const dismiss = useCallback(() => {
    const dismissed = parseSeen(readDismissed());
    const entry = activeNotice(WHATS_NEW, dismissed, notice, todayYmd());
    if (!entry) return;
    dismissed.add(keyOf(entry));
    // 一覧から消えたものの key は捨てる（たまり続けないように）
    const alive = new Set(WHATS_NEW.map(keyOf));
    const next = [...dismissed].filter((k) => alive.has(k));
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(next)); } catch { /* 保存できなくても困らない */ }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [notice]);
  return { active, dismiss };
}
