import { describe, it, expect } from 'vitest';
import { binarize, pickCandidates } from './passwordOcr';

describe('pickCandidates（パスワードの候補）', () => {
  it('英数字 3〜16 文字だけを、確からしい順に', () => {
    expect(pickCandidates([
      { text: 'pass', confidence: 60 },
      { text: 'ab', confidence: 99 },
      { text: 'Xk72p', confidence: 70 },
      { text: 'abcdefghijklmnopq', confidence: 95 },
    ])).toEqual(['Xk72p', 'pass']);
  });
  it('記号を外し、同じ文字列は 1 つにまとめる', () => {
    expect(pickCandidates([{ text: 'A1b2-', confidence: 50 }, { text: 'A1b2', confidence: 80 }])).toEqual(['A1b2']);
  });
  it('英字と数字が混じったものを少し優先する', () => {
    expect(pickCandidates([{ text: 'hello', confidence: 75 }, { text: 'h3llo', confidence: 70 }])).toEqual(['h3llo', 'hello']);
  });
});

describe('binarize（字の点を見つける）', () => {
  // 64×64 の画像。地の明るさ bg に、(30〜33, 30〜33) の字（ink）と、右端に明るい窓（x ≥ 56）を置く
  const make = (bg: number, ink: number) => {
    const w = 64, h = 64;
    const g = new Float32Array(w * h).fill(bg);
    for (let y = 0; y < h; y++) for (let x = 56; x < w; x++) g[y * w + x] = 250;
    for (let y = 30; y < 34; y++) for (let x = 30; x < 34; x++) g[y * w + x] = ink;
    return { out: binarize(g, w, h), at: (x: number, y: number) => y * w + x };
  };
  it('黒板（暗い地に明るい字）: 字だけを拾い、地は拾わない', () => {
    const { out, at } = make(50, 220);
    expect(out[at(31, 31)]).toBe(1);
    expect(out[at(10, 10)]).toBe(0);
  });
  it('白板・スライド（明るい地に暗い字）: 字だけを拾い、地は拾わない', () => {
    const { out, at } = make(200, 40);
    expect(out[at(31, 31)]).toBe(1);
    expect(out[at(10, 10)]).toBe(0);
  });
  it('窓などの明るいところは、字にしない', () => {
    const { out, at } = make(200, 40);
    expect(out[at(60, 10)]).toBe(0);
  });
});
