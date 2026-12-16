import { describe, it, expect } from 'vitest';
import { periodState, minutesLeft, focusPeriod, formatMinutes, mondayOf, toYmd, weekdayOf, currentPeriodLabel, parseDebugTime, jstYmd, subjectTime, focusSubject, inAttendAcceptance, inAttendWindow, parseAttendOffset } from './schedule';

// 2026-11-17 は火曜日
const at = (h: number, m: number, day = 17) => new Date(2026, 10, day, h, m);

describe('periodState / minutesLeft', () => {
  it('1限(9:15-10:45)の前・最中・後', () => {
    expect(periodState(1, at(9, 0))).toBe('before');
    expect(minutesLeft(1, at(9, 0))).toBe(15);
    expect(periodState(1, at(9, 15))).toBe('current');
    expect(minutesLeft(1, at(10, 20))).toBe(25);
    expect(periodState(1, at(10, 44))).toBe('current');
    expect(periodState(1, at(10, 45))).toBe('after');
    expect(minutesLeft(1, at(11, 0))).toBe(0);
  });
});

describe('focusPeriod', () => {
  it('授業中のものを優先し、なければ次に始まるもの', () => {
    expect(focusPeriod([1, 3], at(9, 30))).toEqual({ period: 1, state: 'current' });
    expect(focusPeriod([1, 3], at(12, 0))).toEqual({ period: 3, state: 'before' });
    expect(focusPeriod([3, 1], at(8, 0))).toEqual({ period: 1, state: 'before' });
  });
  it('全部終わっていれば null', () => {
    expect(focusPeriod([1, 2], at(13, 0))).toBeNull();
    expect(focusPeriod([], at(13, 0))).toBeNull();
  });
});

describe('formatMinutes', () => {
  it('60分未満は分、それ以上は時間と分', () => {
    expect(formatMinutes(35)).toBe('35分');
    expect(formatMinutes(60)).toBe('1時間');
    expect(formatMinutes(80)).toBe('1時間20分');
    expect(formatMinutes(35, 'en')).toBe('35 min');
    expect(formatMinutes(80, 'en')).toBe('1 h 20 min');
  });
});

describe('mondayOf / weekdayOf', () => {
  it('平日はその週の月曜、土日は次の週の月曜', () => {
    expect(toYmd(mondayOf(at(10, 0, 17)))).toBe('2026-11-16'); // 火
    expect(toYmd(mondayOf(at(10, 0, 16)))).toBe('2026-11-16'); // 月
    expect(toYmd(mondayOf(at(10, 0, 21)))).toBe('2026-11-23'); // 土
    expect(toYmd(mondayOf(at(10, 0, 22)))).toBe('2026-11-23'); // 日
  });
  it('土日は null', () => {
    expect(weekdayOf(at(10, 0, 17))).toBe('Tue');
    expect(weekdayOf(at(10, 0, 21))).toBeNull();
  });
});

describe('currentPeriodLabel', () => {
  it('1〜6限の授業時間中だけ何限かを返す', () => {
    expect(currentPeriodLabel(at(9, 15))).toBe('1限');
    expect(currentPeriodLabel(at(9, 15), 'en')).toBe('P1');
    expect(currentPeriodLabel(at(10, 55))).toBe('2限');
    expect(currentPeriodLabel(at(19, 49))).toBe('6限');
  });
  it('授業時間外（1限前・休み時間・昼休み・6限後・土日）は null', () => {
    expect(currentPeriodLabel(at(8, 0))).toBeNull();
    expect(currentPeriodLabel(at(12, 40))).toBeNull();
    expect(currentPeriodLabel(at(10, 50))).toBeNull();
    expect(currentPeriodLabel(at(14, 55))).toBeNull();
    expect(currentPeriodLabel(at(19, 50))).toBeNull();
    expect(currentPeriodLabel(at(10, 0, 21))).toBeNull();
  });
});

describe('parseDebugTime', () => {
  it('「13:30」は基準日のその時刻', () => {
    expect(parseDebugTime('13:30', at(9, 0))).toEqual(at(13, 30));
  });
  it('日付つきも読める', () => {
    expect(parseDebugTime('2026-11-24T09:20', at(9, 0))).toEqual(new Date(2026, 10, 24, 9, 20));
  });
  it('読めない形は null', () => {
    expect(parseDebugTime('1330', at(9, 0))).toBeNull();
  });
});

describe('jstYmd', () => {
  it('日本時間の日付で数える（UTC の 15 時以降は翌日）', () => {
    expect(jstYmd('2026-11-19T14:59:00Z')).toBe('2026-11-19');
    expect(jstYmd('2026-11-19T15:00:00Z')).toBe('2026-11-20');
  });
});

describe('授業ごとの時刻（管理者が調整した時刻）', () => {
  it('調整がなければ時限の本来の時刻、あればその時刻', () => {
    expect(subjectTime({ period: 1 })).toEqual({ start: { h: 9, m: 15 }, end: { h: 10, m: 45 } });
    expect(subjectTime({ period: 1, startTime: '09:30', endTime: '11:00' })).toEqual({ start: { h: 9, m: 30 }, end: { h: 11, m: 0 } });
    expect(subjectTime({ period: 1, startTime: '09:30' })).toEqual({ start: { h: 9, m: 30 }, end: { h: 10, m: 45 } });
  });

  it('授業中・残り時間は調整した時刻で数える', () => {
    const t = subjectTime({ period: 1, startTime: '09:30', endTime: '11:00' })!;
    expect(periodState(t, at(9, 20))).toBe('before');
    expect(minutesLeft(t, at(9, 20))).toBe(10);
    expect(periodState(t, at(10, 58))).toBe('current'); // 本来の 1 限は終わっているが、この授業は 11:00 まで
    expect(minutesLeft(t, at(10, 58))).toBe(2);
  });

  it('次の授業は、調整した時刻に従って選ぶ', () => {
    const subjects = [{ id: 'a', period: 1, startTime: '09:30', endTime: '11:00' }, { id: 'b', period: 3 }];
    expect(focusSubject(subjects, at(10, 58))).toEqual({ subject: subjects[0], state: 'current' });
    expect(focusSubject(subjects, at(11, 5))).toEqual({ subject: subjects[1], state: 'before' });
  });
});

describe('出席の受付の時間（授業ごと）', () => {
  const p1 = { period: 1 }; // 9:15〜10:45

  it('既定では、受付は開始 5 分前〜5 分後（「自動で開く」に使う）', () => {
    expect(inAttendAcceptance(p1, at(9, 9))).toBe(false);
    expect(inAttendAcceptance(p1, at(9, 10))).toBe(true);
    expect(inAttendAcceptance(p1, at(9, 19))).toBe(true);
    expect(inAttendAcceptance(p1, at(9, 20))).toBe(false);
  });

  it('入力バーは、開始 5 分前から授業の終わりまで、いつも出す', () => {
    expect(inAttendWindow(p1, at(9, 9))).toBe(false);
    expect(inAttendWindow(p1, at(9, 10))).toBe(true);
    expect(inAttendWindow(p1, at(10, 44))).toBe(true);
    expect(inAttendWindow(p1, at(10, 45))).toBe(false);
  });

  it('授業ごとの受付（開始 10 分後〜20 分後）と、調整した開始時刻に合わせる', () => {
    const late = { period: 1, attendOpen: 10, attendClose: 20 };
    // 受付が遅くても、入力バーは開始 5 分前から出す（光るのは受付の時間だけ）
    expect(inAttendWindow(late, at(9, 10))).toBe(true);
    expect(inAttendAcceptance(late, at(9, 10))).toBe(false);
    // 受付が早ければ、入力バーもそこから出す
    expect(inAttendWindow({ period: 1, attendOpen: -15 }, at(9, 0))).toBe(true);
    expect(inAttendWindow({ period: 1, attendOpen: -15 }, at(8, 59))).toBe(false);
    expect(inAttendAcceptance(late, at(9, 25))).toBe(true);
    expect(inAttendAcceptance(late, at(9, 35))).toBe(false);
    expect(inAttendAcceptance({ period: 1, startTime: '09:30' }, at(9, 25))).toBe(true);
  });

  it('管理画面の分の入力を数にする（全角・マイナスの記号も受け付ける）', () => {
    expect(parseAttendOffset('')).toBeNull();
    expect(parseAttendOffset(' -5 ')).toBe(-5);
    expect(parseAttendOffset('－１０')).toBe(-10);
    expect(parseAttendOffset('−3')).toBe(-3);
    expect(parseAttendOffset('+15')).toBe(15);
    expect(parseAttendOffset('5分')).toBeNaN();
  });
});

