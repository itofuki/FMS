import { describe, it, expect } from 'vitest';
import { activeNotice, unseenMenuIds, withMenuSeen, type WhatsNew } from './whatsNew';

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

describe('ボタンの近くの説明', () => {
  const list: WhatsNew[] = [
    { menuId: 'timetable', date: '2026-12-15', title: 'qr', notice: 'qrAttend' },
    { menuId: 'timetable', date: '2026-12-01', title: 'dot only' },
  ];
  it('説明の付いたものを出す', () => {
    expect(activeNotice(list, new Set(), 'qrAttend', '2026-12-15')?.title).toBe('qr');
  });
  it('閉じたもの・30 日たったもの・まだ先の日付のものは出さない', () => {
    expect(activeNotice(list, new Set(['timetable@2026-12-15']), 'qrAttend', '2026-12-15')).toBeNull();
    expect(activeNotice(list, new Set(), 'qrAttend', '2027-01-14')).toBeNull();
    expect(activeNotice(list, new Set(), 'qrAttend', '2026-12-14')).toBeNull();
  });
  it('点を消しても（画面を開いても）説明は残る', () => {
    const seen = withMenuSeen(list, new Set(), 'timetable');
    expect(unseenMenuIds(list, seen, '2026-12-15').has('timetable')).toBe(false);
    expect(activeNotice(list, new Set(), 'qrAttend', '2026-12-15')).not.toBeNull();
  });
});
