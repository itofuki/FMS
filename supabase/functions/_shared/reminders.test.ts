import { describe, it, expect } from 'vitest';
import { isDeadlineReminderDue, formatRemaining, toJst, classUrl, dueClasses, isNearAnyClassStart, classMinutes, attendWindow } from './reminders';

const H = 3600_000;
// JST の日時から Date を作る
const jst = (iso: string) => new Date(`${iso}+09:00`);

describe('isDeadlineReminderDue', () => {
  const now = Date.UTC(2026, 10, 16, 3, 0);
  it('残り時間が設定時間以内なら対象', () => {
    expect(isDeadlineReminderDue(now + 23 * H, now, 24)).toBe(true);
    expect(isDeadlineReminderDue(now + 24 * H, now, 24)).toBe(true);
  });
  it('設定時間より前は対象外', () => {
    expect(isDeadlineReminderDue(now + 25 * H, now, 24)).toBe(false);
  });
  it('締切を過ぎたものは対象外', () => {
    expect(isDeadlineReminderDue(now - 1, now, 24)).toBe(false);
    expect(isDeadlineReminderDue(now, now, 24)).toBe(false);
  });
});

describe('formatRemaining', () => {
  it('分・時間・日で丸める', () => {
    expect(formatRemaining(10 * 1000)).toBe('約1分');
    expect(formatRemaining(30 * 60 * 1000)).toBe('約30分');
    expect(formatRemaining(59.6 * 60 * 1000)).toBe('約1時間');
    expect(formatRemaining(23.7 * H)).toBe('約24時間');
    expect(formatRemaining(72 * H)).toBe('約3日');
  });

  it('英語でも書ける', () => {
    expect(formatRemaining(30 * 60 * 1000, 'en')).toBe('about 30 min');
    expect(formatRemaining(59.6 * 60 * 1000, 'en')).toBe('about 1 hour');
    expect(formatRemaining(23.7 * H, 'en')).toBe('about 24 hours');
    expect(formatRemaining(72 * H, 'en')).toBe('about 3 days');
  });
});

describe('toJst', () => {
  it('UTC 15:30 は JST の翌日 0:30', () => {
    expect(toJst(new Date(Date.UTC(2026, 10, 16, 15, 30)))).toEqual({ date: '2026-11-17', wday: 'Tue', minutes: 30 });
  });
});

describe('classUrl', () => {
  it('出席IDがあれば出席ページ、なければコースページ', () => {
    expect(classUrl(10, 99)).toBe('https://lms-tokyo.iput.ac.jp/mod/attendance/view.php?id=99');
    expect(classUrl(10, null)).toBe('https://lms-tokyo.iput.ac.jp/course/view.php?id=10');
  });
});

describe('授業ごとの時刻と、出席の受付の時間', () => {
  type Extra = { start_time?: string | null; end_time?: string | null; attend_open?: number | null; attend_close?: number | null };
  const row = (id: number, period: number, extra: Extra = {}) => ({ id, wday: 'Mon', period, ...extra });

  it('調整がなければ時限の本来の時刻、あればその時刻', () => {
    expect(classMinutes(row(1, 1))).toEqual({ start: 9 * 60 + 15, end: 10 * 60 + 45 });
    expect(classMinutes(row(1, 1, { start_time: '09:30', end_time: '11:00' }))).toEqual({ start: 9 * 60 + 30, end: 11 * 60 });
  });

  it('受付は、既定では開始 5 分前〜5 分後。混ぜて終わりが前になったら、始まりから 10 分', () => {
    expect(attendWindow(555)).toEqual({ open: 550, close: 560 });
    expect(attendWindow(555, -10, 0)).toEqual({ open: 545, close: 555 });
    expect(attendWindow(555, 10, null)).toEqual({ open: 565, close: 575 });
  });

  it('本来の時限の授業は、開始 5 分前〜5 分後に通知の対象', () => {
    expect(dueClasses(jst('2026-11-16T09:09:59'), [row(1, 1)])).toEqual([]);
    const due = dueClasses(jst('2026-11-16T09:10:00'), [row(1, 1), row(2, 3)]);
    expect(due.map((d) => d.row.id)).toEqual([1]);
    expect(due[0]).toMatchObject({ startLabel: '9:15', openLabel: '9:10', closeLabel: '9:20' });
    expect(dueClasses(jst('2026-11-16T09:19:00'), [row(1, 1)])).toHaveLength(1);
    expect(dueClasses(jst('2026-11-16T09:20:00'), [row(1, 1)])).toEqual([]);
  });

  it('受付を授業ごとに変えたら、その時刻に通知する（例: 開始 10 分後〜20 分後）', () => {
    const late = [row(1, 1, { attend_open: 10, attend_close: 20 })];
    expect(dueClasses(jst('2026-11-16T09:10:00'), late)).toEqual([]);
    const due = dueClasses(jst('2026-11-16T09:25:00'), late);
    expect(due[0]).toMatchObject({ openLabel: '9:25', closeLabel: '9:35' });
  });

  it('開始が 9:30 にずれた授業は、9:25 から対象（9:10 では対象外）', () => {
    const shifted = [row(1, 1, { start_time: '09:30' })];
    expect(dueClasses(jst('2026-11-16T09:10:00'), shifted)).toEqual([]);
    const due = dueClasses(jst('2026-11-16T09:25:00'), shifted);
    expect(due).toHaveLength(1);
    expect(due[0].startLabel).toBe('9:30');
  });

  it('続けて行う授業でも、時限ごとに通知する（出席を毎時限入力するため）', () => {
    // 1・2限続きの授業（id 5）。2限の開始 10:55 の前にも通知する
    const due = dueClasses(jst('2026-11-16T10:52:00'), [row(5, 1), row(5, 2)]);
    expect(due.map((d) => d.row.period)).toEqual([2]);
  });

  it('ほかの曜日・土日の授業は対象外', () => {
    expect(dueClasses(jst('2026-11-17T09:10:00'), [row(1, 1)])).toEqual([]); // 火曜
    expect(dueClasses(jst('2026-11-21T09:10:00'), [{ ...row(1, 1), wday: 'Sat' }])).toEqual([]);
  });

  it('受付の時間かどうか（全員の時間割を読むかの判断）', () => {
    expect(isNearAnyClassStart(jst('2026-11-16T09:12:00'), [])).toBe(true);
    expect(isNearAnyClassStart(jst('2026-11-16T09:18:00'), [])).toBe(true);
    expect(isNearAnyClassStart(jst('2026-11-16T09:27:00'), [])).toBe(false);
    expect(isNearAnyClassStart(jst('2026-11-16T09:27:00'), ['09:30'])).toBe(true);
    // 授業ごとの受付（開始 10 分後〜20 分後）も見る
    expect(isNearAnyClassStart(jst('2026-11-16T09:27:00'), [], [{ open: 10, close: 20 }])).toBe(true);
    expect(isNearAnyClassStart(jst('2026-11-21T09:12:00'), [])).toBe(false); // 土曜
  });
});
