import { describe, expect, it } from 'vitest';
import { formatAttendDone, isAttendDoneFor, parseAttendDone } from './attendDone';

const today = '2026-12-16';

describe('出席を入れたことの覚え方', () => {
  it('今日の「日付:回:分」を読む。ほかの日は読まない', () => {
    expect(parseAttendDone(formatAttendDone(today, 123, 13 * 60 + 2), today)).toEqual({ sessid: 123, at: 782 });
    expect(parseAttendDone('2026-12-15:123:782', today)).toBeNull();
    expect(parseAttendDone(null, today)).toBeNull();
  });

  it('前の形（「日付:回」「日付」）も読む（時刻は分からない）', () => {
    expect(parseAttendDone(`${today}:123`, today)).toEqual({ sessid: 123, at: null });
    expect(parseAttendDone(today, today)).toEqual({ sessid: -1, at: null });
  });

  it('同じ授業が続くとき、3 限で入れても 4 限の欄は「出席済み」にしない', () => {
    // 3 限 13:00 開始（13:02 に入れた）、4 限 14:40 開始（入力欄は 14:35 から）
    const done = parseAttendDone(formatAttendDone(today, 300, 13 * 60 + 2), today);
    expect(isAttendDoneFor(done, { opensAt: 12 * 60 + 55 })).toBe(true); // 3 限の欄
    expect(isAttendDoneFor(done, { opensAt: 14 * 60 + 35 })).toBe(false); // 4 限の欄
  });

  it('4 限の欄が出てから入れたら、4 限の欄は「出席済み」', () => {
    const done = parseAttendDone(formatAttendDone(today, 400, 14 * 60 + 38), today);
    expect(isAttendDoneFor(done, { opensAt: 14 * 60 + 35 })).toBe(true);
  });

  it('時刻の分からない前の形は、時限の欄では「出席済み」にしない', () => {
    expect(isAttendDoneFor(parseAttendDone(`${today}:300`, today), { opensAt: 14 * 60 + 35 })).toBe(false);
  });

  it('QR コードの回が、入れた回と違えば「出席済み」にしない', () => {
    const done = parseAttendDone(formatAttendDone(today, 300, 13 * 60 + 2), today);
    expect(isAttendDoneFor(done, { qrSessid: 400 })).toBe(false);
    expect(isAttendDoneFor(done, { qrSessid: 300 })).toBe(true);
  });

  it('時限も QR もないときは、今日入れていれば「出席済み」', () => {
    expect(isAttendDoneFor(parseAttendDone(`${today}:300`, today), {})).toBe(true);
    expect(isAttendDoneFor(null, {})).toBe(false);
  });
});
