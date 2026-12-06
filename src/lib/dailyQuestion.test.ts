import { describe, expect, it } from 'vitest';
import { addDays, parseHistory, questionIndexFor, streakOf, withAnswer, type DailyHistory } from './dailyQuestion';
import questions from '../data/feDailyQuestions.json';

describe('questionIndexFor', () => {
  it('同じ日なら同じ問題', () => {
    expect(questionIndexFor('2026-12-07', 72)).toBe(questionIndexFor('2026-12-07', 72));
  });

  it('一巡するまで同じ問題は出ない', () => {
    // 巡の区切りは 1970-01-01 から数えた日数で決まるので、どこから数えても n 日ずつ見れば全部出る
    const n = 72;
    const start = new Date(Math.floor(Date.parse('2026-12-07T00:00:00Z') / 86400000 / n) * n * 86400000).toISOString().slice(0, 10);
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) seen.add(questionIndexFor(addDays(start, i), n));
    expect(seen.size).toBe(n);
  });

  it('範囲の中の番号を返す', () => {
    for (let i = 0; i < 400; i++) {
      const k = questionIndexFor(addDays('2026-01-01', i), 72);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(72);
    }
  });
});

describe('addDays', () => {
  it('月・年をまたぐ', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('streakOf', () => {
  const a = { id: 'x', choice: 0, correct: true };
  it('今日まで続けた日数', () => {
    const h: DailyHistory = { '2026-12-05': a, '2026-12-06': a, '2026-12-07': a };
    expect(streakOf(h, '2026-12-07')).toBe(3);
  });
  it('今日まだなら昨日まで', () => {
    const h: DailyHistory = { '2026-12-05': a, '2026-12-06': a };
    expect(streakOf(h, '2026-12-07')).toBe(2);
  });
  it('間が空いたら途切れる', () => {
    const h: DailyHistory = { '2026-12-03': a, '2026-12-05': a };
    expect(streakOf(h, '2026-12-07')).toBe(0);
  });
});

describe('withAnswer', () => {
  it('同じ日の答えは上書きしない', () => {
    const h = withAnswer({}, '2026-12-07', { id: 'x', choice: 1, correct: false });
    expect(withAnswer(h, '2026-12-07', { id: 'x', choice: 2, correct: true })['2026-12-07'].choice).toBe(1);
  });
  it('古い記録は捨てる', () => {
    const h = withAnswer({ '2026-01-01': { id: 'x', choice: 0, correct: true } }, '2026-12-07', { id: 'y', choice: 0, correct: true });
    expect(Object.keys(h)).toEqual(['2026-12-07']);
  });
});

describe('parseHistory', () => {
  it('壊れた値は捨てる', () => {
    expect(parseHistory('nope')).toEqual({});
    expect(parseHistory('{"2026-12-07":{"id":"x","choice":0,"correct":true},"bad":1}')).toEqual({ '2026-12-07': { id: 'x', choice: 0, correct: true } });
  });
});

describe('問題のデータ', () => {
  it('どの問題も選択肢が 4 つ・正解・解説・出典がある', () => {
    const ids = new Set<string>();
    for (const q of questions) {
      expect(q.choices).toHaveLength(4);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.answer).toBeLessThan(4);
      expect(q.explanation.length).toBeGreaterThan(10);
      expect(q.source).toMatch(/^令和\d+年度 基本情報技術者試験 科目A 公開問題 問\d+$/);
      expect(ids.has(q.id)).toBe(false);
      ids.add(q.id);
    }
  });
});
