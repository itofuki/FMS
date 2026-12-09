import { describe, it, expect } from 'vitest';
import { buildCalendar, escapeText, foldLine } from './calendar';

// 2026-11-17（火）10:00 JST = 01:00 UTC
const NOW = new Date('2026-11-17T01:00:00Z');

describe('buildCalendar', () => {
  const ics = buildCalendar({
    now: NOW,
    classes: [{ id: 103, name: '英語コミュニケーション', wday: 'Tue', period: 3, classroom: '353', teacher: 'Smith', attendance_id: 9001 }],
    deadlines: [{ uid: 'assign_1', title: '中間レポート, 第1回', deadline: '2026-11-20T14:59:00Z', url: 'https://example.com/a' }],
    weeksBefore: 0,
    weeksAfter: 2,
  });
  const unfolded = ics.replace(/\r\n /g, '');

  it('授業を毎週分、JST の時刻を UTC にして入れる', () => {
    // 火曜 3 限 13:20〜14:50 JST = 04:20〜05:50 UTC
    expect(unfolded).toContain('DTSTART:20261117T042000Z');
    expect(unfolded).toContain('DTEND:20261117T055000Z');
    expect(unfolded).toContain('DTSTART:20261124T042000Z');
    expect(unfolded).not.toContain('DTSTART:20261201T042000Z');
    expect(unfolded).toContain('SUMMARY:3限 英語コミュニケーション');
    expect(unfolded).toContain('LOCATION:353');
    expect(unfolded).toContain('UID:class-103-20261117-3@fms-iput.app');
    expect(unfolded).toContain('URL:https://lms-tokyo.iput.ac.jp/mod/attendance/view.php?id=9001');
  });

  it('締切を時刻ちょうどの予定として入れ、カンマをエスケープする', () => {
    expect(unfolded).toContain('DTSTART:20261120T145900Z');
    expect(unfolded).toContain('SUMMARY:締切: 中間レポート\\, 第1回');
    expect(unfolded).toContain('UID:deadline-assign_1@fms-iput.app');
  });

  it('行末は CRLF で、カレンダーの始まりと終わりがある', () => {
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('escapeText / foldLine', () => {
  it('特殊文字をエスケープする', () => {
    expect(escapeText('a;b,c\nd\\e')).toBe('a\\;b\\,c\\nd\\\\e');
  });
  it('75 オクテットを超える行を折り返す（日本語でも文字の途中で切らない）', () => {
    const line = 'SUMMARY:' + 'あ'.repeat(40);
    const folded = foldLine(line);
    const enc = new TextEncoder();
    for (const part of folded.split('\r\n')) expect(enc.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });
});

describe('buildCalendar（管理者が調整した時刻）', () => {
  it('開始・終了の時刻がずれた授業は、その時刻で入れる', () => {
    const ics = buildCalendar({
      now: NOW,
      // 火曜 1 限だが 9:30〜11:00 JST = 00:30〜02:00 UTC
      classes: [{ id: 7, name: 'ゼミ', wday: 'Tue', period: 1, start_time: '09:30', end_time: '11:00' }],
      deadlines: [],
      weeksBefore: 0,
      weeksAfter: 1,
    }).replace(/\r\n /g, '');
    expect(ics).toContain('DTSTART:20261117T003000Z');
    expect(ics).toContain('DTEND:20261117T020000Z');
  });
});

describe('buildCalendar（イレギュラーな授業回）', () => {
  const classes = [{ id: 103, name: '英語コミュニケーション', wday: 'Tue', period: 3, classroom: '353' }];
  const base = { id: 1, course_id: 103, name: '英語コミュニケーション', periods: null, period_times: null, classroom: null, note: null, attendance_id: null };
  const build = (exceptions: Parameters<typeof buildCalendar>[0]['exceptions']) =>
    buildCalendar({ now: NOW, classes, deadlines: [], exceptions, weeksBefore: 0, weeksAfter: 2 }).replace(/\r\n /g, '');

  it('休講の日は入れない（ほかの週は入れる）', () => {
    const ics = build([{ ...base, date: '2026-11-17', kind: 'cancel' }]);
    expect(ics).not.toContain('DTSTART:20261117T042000Z');
    expect(ics).toContain('DTSTART:20261124T042000Z');
  });

  it('時刻・教室の変更と、補講', () => {
    const ics = build([
      { ...base, date: '2026-11-24', kind: 'change', periods: [3], period_times: { '3': { start: '14:00', end: '15:30' } }, classroom: '401' },
      { ...base, id: 2, date: '2026-11-20', kind: 'extra', periods: [4], note: '第5回の振替' },
    ]);
    // 11/24 は 14:00〜15:30 JST = 05:00〜06:30 UTC、教室 401、（変更）
    expect(ics).toContain('DTSTART:20261124T050000Z');
    expect(ics).toContain('LOCATION:401');
    expect(ics).toContain('SUMMARY:3限 英語コミュニケーション（変更）');
    // 11/20（金）4 限 15:00 JST = 06:00 UTC に補講
    expect(ics).toContain('DTSTART:20261120T060000Z');
    expect(ics).toContain('SUMMARY:4限 英語コミュニケーション（補講）');
    expect(ics).toContain('第5回の振替');
  });
});

describe('buildCalendar（臨時授業）', () => {
  it('「（臨時）」を付け、LMS のリンクは付けない', () => {
    const ics = buildCalendar({
      now: NOW,
      classes: [],
      deadlines: [],
      exceptions: [{ id: 5, course_id: -5, name: '臨時ゼミ', date: '2026-11-19', kind: 'extra', periods: [5], period_times: null, classroom: '401', note: null, attendance_id: null }],
      weeksBefore: 0,
      weeksAfter: 1,
    }).replace(/\r\n /g, '');
    expect(ics).toContain('SUMMARY:5限 臨時ゼミ（臨時）');
    expect(ics).toContain('LOCATION:401');
    expect(ics).not.toContain('course/view.php?id=-5');
  });
});

describe('buildCalendar（休み）', () => {
  const ics = buildCalendar({
    now: NOW,
    classes: [{ id: 103, name: '英語コミュニケーション', wday: 'Tue', period: 3, classroom: '353' }],
    deadlines: [],
    breaks: [{ id: 5, name: '冬休み', start_date: '2026-11-23', end_date: '2026-11-29', note: '11/30 から授業再開' }],
    weeksBefore: 0,
    weeksAfter: 2,
  });
  const unfolded = ics.replace(/\r\n /g, '');

  it('休みの日の授業は入れない', () => {
    expect(unfolded).toContain('DTSTART:20261117T042000Z');
    expect(unfolded).not.toContain('DTSTART:20261124T042000Z');
  });
  it('休みを終日の予定として入れる（DTEND は最後の日の翌日）', () => {
    expect(unfolded).toContain('UID:break-5@fms-iput.app');
    expect(unfolded).toContain('DTSTART;VALUE=DATE:20261123');
    expect(unfolded).toContain('DTEND;VALUE=DATE:20261130');
    expect(unfolded).toContain('SUMMARY:冬休み');
    expect(unfolded).toContain('DESCRIPTION:11/30 から授業再開');
  });
});

describe('buildCalendar（英語）', () => {
  const ics = buildCalendar({
    now: NOW,
    classes: [{ id: 103, name: '英語コミュニケーション', wday: 'Tue', period: 3, classroom: '353', teacher: 'Smith', attendance_id: 9001 }],
    deadlines: [{ uid: 'assign_1', title: 'Report', deadline: '2026-11-20T14:59:00Z', url: '' }],
    breaks: [{ id: 7, name: 'Winter break', start_date: '2026-11-26', end_date: '2026-11-27', note: null }],
    weeksBefore: 0,
    weeksAfter: 1,
    lang: 'en',
  }).replace(/\r\n /g, '');

  it('予定の名前と種類を英語にする（授業名は LMS の名前のまま）', () => {
    expect(ics).toContain('SUMMARY:P3 英語コミュニケーション');
    expect(ics).toContain('DESCRIPTION:Teacher: Smith');
    expect(ics).toContain('CATEGORIES:Class');
    expect(ics).toContain('SUMMARY:Due: Report');
    expect(ics).toContain('CATEGORIES:Deadline');
    expect(ics).toContain('SUMMARY:Winter break');
    expect(ics).toContain('CATEGORIES:Break');
    expect(ics).toContain('PRODID:-//FMS//Timetable and deadlines//EN');
  });
});
