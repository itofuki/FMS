import { describe, it, expect } from 'vitest';
import { acceptedAnswers, isFillBlankCorrect } from './fillBlank';

describe('isFillBlankCorrect（穴埋めの正誤）', () => {
  it('大文字・小文字、全角・半角、前後の空白、最後の句読点は気にしない', () => {
    expect(isFillBlankCorrect('  Hard To Use ', 'hard to use')).toBe(true);
    expect(isFillBlankCorrect('ｏｕｔｄａｔｅｄ', 'outdated')).toBe(true);
    expect(isFillBlankCorrect('葉緑体。', '葉緑体')).toBe(true);
  });
  it('空白・ハイフンの有無は同じとみなす', () => {
    expect(isFillBlankCorrect('user-friendly', 'user friendly')).toBe(true);
    expect(isFillBlankCorrect('userfriendly', 'user friendly')).toBe(true);
  });
  it('「／」「|」で区切った別の答えも正解', () => {
    expect(acceptedAnswers('葉緑体／クロロプラスト')).toEqual(['葉緑体', 'クロロプラスト']);
    expect(isFillBlankCorrect('クロロプラスト', '葉緑体／クロロプラスト')).toBe(true);
    expect(isFillBlankCorrect('smart', 'smart | intelligent')).toBe(true);
  });
  it('違う答え・空の答えは不正解', () => {
    expect(isFillBlankCorrect('useful', 'reliable')).toBe(false);
    expect(isFillBlankCorrect('   ', 'reliable')).toBe(false);
    expect(isFillBlankCorrect('hard', 'hard to use')).toBe(false);
  });
});
