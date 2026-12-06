/* src/lib/dailyQuestion.ts
 * 今日の1問（基本情報技術者試験）。問題は IPA の公開問題（src/data/feDailyQuestions.json）。
 * 日付だけで問題が決まるので、全員に同じ問題が出る。一巡するまでは同じ問題が出ない（巡ごとに順番を変える）。
 * 答えた記録は端末ごとに localStorage に残す（サーバーには送らない）。
 */
import { useCallback, useSyncExternalStore } from 'react';

export type FeBlock =
  | { type: 'table'; caption?: string; head?: string[]; rows: string[][]; note?: string }
  | { type: 'code'; title?: string; text: string };

export type FeQuestion = {
  /** fe-r05-01 など（年度と問番号） */
  id: string;
  /** 出典（IPA の求める書き方: 年度・試験区分・問番号） */
  source: string;
  question: string;
  /** 問題文のあとに出す表・SQL など */
  blocks?: FeBlock[];
  /** ア〜エ */
  choices: string[];
  /** 正解の番号（0 = ア） */
  answer: number;
  /** 解説（FMS で書いたもの。IPA の解答例には解説はない） */
  explanation: string;
  /** SQL など、選択肢を等幅で出す */
  codeChoices?: boolean;
  /** 図を文字で書き直したなど、問題の一部を変えた（出典に「一部改変」と出す） */
  altered?: boolean;
};

export const CHOICE_LABELS = ['ア', 'イ', 'ウ', 'エ'];

/** 問題を読み込む（初めて使うときだけ。ほかの画面の読み込みを重くしない） */
export const loadFeQuestions = (): Promise<FeQuestion[]> =>
  import('../data/feDailyQuestions.json').then((m) => m.default as FeQuestion[]);

/** YYYY-MM-DD を、1970-01-01 から数えた日数にする */
const dayNumber = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);

/** 決まった種から作る乱数（同じ種なら、どの端末でも同じ並びになる） */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 巡（cycle）ごとの出題順 */
function orderOf(n: number, cycle: number): number[] {
  const rand = mulberry32(cycle * 2654435761 + 12345);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** その日に出す問題の番号（n 問の中から） */
export function questionIndexFor(ymd: string, n: number): number {
  const day = dayNumber(ymd);
  const cycle = Math.floor(day / n);
  return orderOf(n, cycle)[day - cycle * n];
}

/** ymd から days 日前・後の日付 */
export function addDays(ymd: string, days: number): string {
  return new Date((dayNumber(ymd) + days) * 86400000).toISOString().slice(0, 10);
}

// ---- 答えた記録 ----

export type DailyAnswer = { id: string; choice: number; correct: boolean };
/** 日付（YYYY-MM-DD）ごとの、その日の問題への答え */
export type DailyHistory = Record<string, DailyAnswer>;

/** 残す日数（古いものは捨てる） */
const KEEP_DAYS = 120;

/** 続けて答えた日数。今日まだなら昨日から数える（今日答えなくても、まだ途切れていない） */
export function streakOf(history: DailyHistory, today: string): number {
  let day = history[today] ? today : addDays(today, -1);
  let n = 0;
  while (history[day]) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

/** 答えを足した記録（同じ日に答え直しても、最初の答えのまま） */
export function withAnswer(history: DailyHistory, ymd: string, answer: DailyAnswer): DailyHistory {
  if (history[ymd]) return history;
  const next: DailyHistory = { ...history, [ymd]: answer };
  const oldest = addDays(ymd, -KEEP_DAYS);
  for (const d of Object.keys(next)) if (d < oldest) delete next[d];
  return next;
}

const STORAGE_KEY = 'fms.dailyQuestion';
const CHANGE_EVENT = 'fms:daily-question';

function readRaw(): string {
  try { return localStorage.getItem(STORAGE_KEY) ?? '{}'; } catch { return '{}'; }
}
export function parseHistory(raw: string): DailyHistory {
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: DailyHistory = {};
    for (const [d, a] of Object.entries(v as Record<string, unknown>)) {
      const x = a as Partial<DailyAnswer> | null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && x && typeof x.id === 'string' && typeof x.choice === 'number' && typeof x.correct === 'boolean') {
        out[d] = { id: x.id, choice: x.choice, correct: x.correct };
      }
    }
    return out;
  } catch { return {}; }
}

function subscribe(cb: () => void) {
  window.addEventListener(CHANGE_EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(CHANGE_EVENT, cb);
    window.removeEventListener('storage', cb);
  };
}

/** 答えた記録と、答えを残す関数 */
export function useDailyHistory() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => '{}');
  const history = parseHistory(raw);
  const record = useCallback((ymd: string, answer: DailyAnswer) => {
    const next = withAnswer(parseHistory(readRaw()), ymd, answer);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* 残せなくても解ける */ }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return { history, record };
}
