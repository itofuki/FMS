import { describe, it, expect } from 'vitest';
import { normalizePasswordCandidates } from './passwordRead';

describe('normalizePasswordCandidates', () => {
  it('英数字の候補だけを、重ならないように残す', () => {
    expect(normalizePasswordCandidates({ candidates: ['ppzeq', 'PPzeq', 'ppzeq', ' pp zeq ', '13:15', 'ab', 'x'.repeat(17), 'ぱすわ', 42] }))
      .toEqual(['ppzeq', 'PPzeq']);
  });
  it('5 つまで', () => {
    expect(normalizePasswordCandidates({ candidates: ['aaa1', 'aaa2', 'aaa3', 'aaa4', 'aaa5', 'aaa6'] })).toHaveLength(5);
  });
  it('形が違えば空', () => {
    expect(normalizePasswordCandidates(null)).toEqual([]);
    expect(normalizePasswordCandidates({ candidates: 'ppzeq' })).toEqual([]);
  });
});
