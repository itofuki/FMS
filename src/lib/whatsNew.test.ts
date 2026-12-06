import { describe, it, expect } from 'vitest';
import { unseenMenuIds, withMenuSeen, type WhatsNew } from './whatsNew';

const entries: WhatsNew[] = [
  { menuId: 'tips', date: '2026-12-06', title: 'a' },
  { menuId: 'timetable', date: '2026-12-01', title: 'b' },
  { menuId: 'timetable', date: '2026-10-01', title: 'old' },
];

describe('新しい機能の点', () => {
  it('見ていない、30 日以内のものに点を出す', () => {
    expect([...unseenMenuIds(entries, new Set(), '2026-12-06')].sort()).toEqual(['timetable', 'tips']);
  });
  it('30 日たったら出さない・まだ先の日付も出さない', () => {
    expect([...unseenMenuIds(entries, new Set(), '2027-01-01')]).toEqual(['tips']);
    expect([...unseenMenuIds(entries, new Set(), '2026-12-02')]).toEqual(['timetable']);
  });
  it('開いたメニューの点は消え、ほかは残る', () => {
    const seen = withMenuSeen(entries, new Set(), 'tips');
    expect([...unseenMenuIds(entries, seen, '2026-12-06')]).toEqual(['timetable']);
  });
  it('同じメニューに新しい機能を足すと、また点が出る', () => {
    const seen = withMenuSeen(entries, new Set(), 'tips');
    const more = [...entries, { menuId: 'tips', date: '2026-12-10', title: 'c' }];
    expect([...unseenMenuIds(more, seen, '2026-12-10')]).toContain('tips');
  });
  it('一覧から消えたものの記録は捨てる', () => {
    const seen = withMenuSeen(entries, new Set(['gone@2026-01-01']), 'tips');
    expect(seen.has('gone@2026-01-01')).toBe(false);
  });
});
