import { describe, it, expect } from 'vitest';
import { planOf } from './classChangePlan';

const none = () => false;
const base = { usualPeriods: [1, 2], offDay: false, changedAt: none };

describe('授業の変更の種類を、入れた内容から決める', () => {
  it('何も変えていなければ登録しない', () => {
    expect(planOf({ ...base, selected: [1, 2] })).toBeNull();
  });
  it('時限をすべて外すと、その日の全時限の休講', () => {
    expect(planOf({ ...base, selected: [] })).toEqual({ kind: 'cancel', periods: null });
  });
  it('一部の時限を外すと、外した時限だけ休講', () => {
    expect(planOf({ ...base, selected: [1] })).toEqual({ kind: 'cancel', periods: [2] });
  });
  it('時限を足すと、足した時限の補講', () => {
    expect(planOf({ ...base, selected: [1, 2, 4] })).toEqual({ kind: 'extra', periods: [4] });
  });
  it('時限を動かすと変更（その日の時限）', () => {
    expect(planOf({ ...base, selected: [1, 4] })).toEqual({ kind: 'change', periods: [1, 4] });
  });
  it('時刻や教室だけ変えると変更（時限は既定値どおり）', () => {
    expect(planOf({ ...base, selected: [1, 2], changedAt: (p) => p === 2 })).toEqual({ kind: 'change', periods: null });
  });
  it('一部を外して、残りの時刻も変えると変更', () => {
    expect(planOf({ ...base, selected: [1], changedAt: (p) => p === 1 })).toEqual({ kind: 'change', periods: [1] });
  });
  it('足して、いつもの時限の教室も変えると変更', () => {
    expect(planOf({ ...base, selected: [1, 2, 4], changedAt: (p) => p === 1 })).toEqual({ kind: 'change', periods: [1, 2, 4] });
  });
  it('いつもの曜日でない日は、選んだ時限の補講', () => {
    expect(planOf({ ...base, offDay: true, selected: [5, 3] })).toEqual({ kind: 'extra', periods: [3, 5] });
    expect(planOf({ ...base, offDay: true, selected: [] })).toBeNull();
  });
  it('既定値の時限がない授業は、選んだ時限が補講', () => {
    expect(planOf({ usualPeriods: [], offDay: false, changedAt: none, selected: [3] })).toEqual({ kind: 'extra', periods: [3] });
    expect(planOf({ usualPeriods: [], offDay: false, changedAt: none, selected: [] })).toBeNull();
  });
});
