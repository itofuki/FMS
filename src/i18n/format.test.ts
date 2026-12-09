import { describe, it, expect } from 'vitest';
import { formatShortMonthDay, formatDateTime, formatMonthDay, formatMonthDayWeekday, formatYearMonth, weekdaysShort } from './format';

describe('日付の書き方', () => {
  it('年と月', () => {
    expect(formatYearMonth('ja', 2024, 4)).toBe('2024年4月');
    expect(formatYearMonth('en', 2024, 4)).toBe('Apr 2024');
  });
  it('曜日', () => {
    expect(weekdaysShort('ja')).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    expect(weekdaysShort('en')).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });
  it('月と日', () => {
    expect(formatMonthDay('ja', '2024-04-01')).toBe('4月1日');
    expect(formatMonthDay('en', '2024-04-01')).toBe('Apr 1');
    expect(formatMonthDayWeekday('ja', '2024-04-01')).toBe('4/1（月）');
    expect(formatShortMonthDay('ja', '2024-04-01')).toBe('4/1');
    expect(formatShortMonthDay('en', '2024-04-01')).toBe('Apr 1');
    expect(formatMonthDayWeekday('en', '2024-04-01')).toBe('Mon, Apr 1');
  });
  it('日時（日本の時刻）', () => {
    expect(formatDateTime('ja', '2024-04-01T00:15:00Z')).toBe('4/1 9:15');
    expect(formatDateTime('en', '2024-04-01T00:15:00Z')).toBe('Apr 1, 9:15 AM');
  });
});
