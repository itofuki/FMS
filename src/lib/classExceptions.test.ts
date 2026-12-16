import { describe, it, expect } from 'vitest';
import { applyClassExceptions, type ClassException } from './classExceptions';
import type { Subject } from '../components/Timetable';
import { applyExceptionsForDate, type TimetableRowLike } from '../../supabase/functions/_shared/exceptions';

const subj = (course: number, period: number, extra: Partial<Subject> = {}): Subject => ({
  id: `${course}-Wed-${period}`, wday: 'Wed', period, name: `授業${course}`, classroom: '361', teacher: '先生', ...extra,
});
const ex = (e: Partial<ClassException>): ClassException => ({
  id: 1, course_id: 1, name: '授業1', date: '2026-11-25', kind: 'change', periods: null,
  period_times: null, classroom: null, note: null, attendance_id: null, ...e,
});
const day = [subj(1, 1, { startTime: '09:30' }), subj(1, 2), subj(2, 3)];

describe('画面の時間割へのイレギュラーな授業回の当てはめ（1 授業・1 日につき 1 件）', () => {
  it('休講の授業は一覧から除く（何も出さない）', () => {
    const list = applyClassExceptions(day, [ex({ kind: 'cancel', periods: [2], note: '学会のため' })], '2026-11-25', 'Wed', day);
    expect(list.map((s) => s.period)).toEqual([1, 3]);
  });

  it('別の日の登録は当てはめない', () => {
    const list = applyClassExceptions(day, [ex({ kind: 'cancel', date: '2026-12-02' })], '2026-11-25', 'Wed', day);
    expect(list.every((s) => !s.status)).toBe(true);
  });

  it('時限ごとに別の教室（時限の教室 > 全体の教室 > いつもの教室）', () => {
    const list = applyClassExceptions(day, [ex({ periods: [1, 2], period_times: { '1': { room: '501' }, '2': { room: '361' } } })], '2026-11-25', 'Wed', day);
    expect(list[0]).toMatchObject({ classroom: '501', roomChanged: true });
    // いつもと同じ教室なら「変更」にしない
    expect(list[1]).toMatchObject({ classroom: '361', roomChanged: false });
    const withAll = applyClassExceptions(day, [ex({ periods: [1, 2], period_times: { '1': { room: '501' } }, classroom: '401' })], '2026-11-25', 'Wed', day);
    expect(withAll.slice(0, 2).map((s) => s.classroom)).toEqual(['501', '401']);
  });

  it('1 件で 2 つの時限の時刻と教室を変える（指定のない時限はいつもの時刻）', () => {
    const list = applyClassExceptions(day, [ex({ periods: [1, 2], period_times: { '2': { start: '11:00' } }, classroom: '401' })], '2026-11-25', 'Wed', day);
    expect(list[0]).toMatchObject({ status: 'change', startTime: '09:30', classroom: '401' });
    expect(list[1]).toMatchObject({ status: 'change', startTime: '11:00', classroom: '401' });
    expect(list[2].status).toBeUndefined();
  });

  it('変更・補講でも、その授業の出席の受付の時刻（授業ごとの値）を引き継ぐ', () => {
    const withAttend = [subj(1, 1, { attendOpen: 10, attendClose: 20 }), subj(2, 3)];
    const changed = applyClassExceptions(withAttend, [ex({ periods: [2] })], '2026-11-25', 'Wed', withAttend);
    expect(changed.find((s) => s.period === 2)).toMatchObject({ status: 'change', attendOpen: 10, attendClose: 20 });
    const rows = applyExceptionsForDate([{ id: 1, name: '授業1', wday: 'Wed', period: 1, classroom: '361', attend_open: -10, attend_close: 0 }], [ex({ kind: 'extra', periods: [4] })], '2026-11-25');
    expect(rows.find((r) => r.period === 4)).toMatchObject({ exception: 'extra', attend_open: -10, attend_close: 0 });
  });

  it('1 件で時限を動かす（1・2 限 → 4 限）', () => {
    const list = applyClassExceptions(day, [ex({ periods: [4] })], '2026-11-25', 'Wed', day);
    expect(list.map((s) => `${s.id.split('-')[0]}-${s.period}`)).toEqual(['2-3', '1-4']);
    expect(list[1]).toMatchObject({ status: 'change', classroom: '361', name: '授業1' });
  });

  it('補講は、その時限に授業を足す（教室はいつもの教室）', () => {
    const week = [...day, subj(3, 1, { id: '3-Thu-1', wday: 'Thu', classroom: '342' })];
    const list = applyClassExceptions(day, [ex({ kind: 'extra', course_id: 3, name: '授業3', periods: [4] })], '2026-11-25', 'Wed', week);
    expect(list.map((s) => s.period)).toEqual([1, 2, 3, 4]);
    expect(list[3]).toMatchObject({ status: 'extra', classroom: '342', wday: 'Wed' });
    expect(list[3].id.split('-')[0]).toBe('3');
  });
});

describe('臨時授業', () => {
  it('id は「x」で始まり、LMS のコースとは結び付けない', () => {
    const list = applyClassExceptions([], [{ id: 7, course_id: -7, name: '臨時ゼミ', date: '2026-11-25', kind: 'extra', periods: [5], period_times: null, classroom: '401', note: null, attendance_id: null }], '2026-11-25', 'Wed', []);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'x7-Wed-5-extra', name: '臨時ゼミ', classroom: '401', status: 'extra' });
  });
});

describe('休み（長期休み・休校日）', () => {
  const winter = { id: 1, name: '冬休み', start_date: '2026-11-24', end_date: '2026-11-26', note: null };
  it('休みの日は、いつもの授業を出さない', () => {
    expect(applyClassExceptions(day, [], '2026-11-25', 'Wed', day, [winter])).toEqual([]);
  });
  it('休みの日でも、補講は出す', () => {
    const list = applyClassExceptions(day, [ex({ kind: 'extra', periods: [4] })], '2026-11-25', 'Wed', day, [winter]);
    expect(list.map((s) => [s.period, s.status])).toEqual([[4, 'extra']]);
  });
  it('休みの期間の外の日は、いつもどおり（最後の日の翌日）', () => {
    expect(applyClassExceptions(day, [], '2026-11-27', 'Wed', day, [winter])).toHaveLength(3);
  });
});

describe('画面と通知・カレンダー連携で、同じ当てはめになる', () => {
  // 同じ授業を、画面の形（Subject）とサーバーの形（時間割の行）の両方で用意する
  const week = [subj(1, 1, { startTime: '09:30' }), subj(1, 2), subj(2, 3), { ...subj(3, 1), id: '3-Thu-1', wday: 'Thu' }];
  const rows: TimetableRowLike[] = week.map((s) => ({
    id: Number(s.id.split('-')[0]), name: s.name, wday: s.wday, period: s.period, classroom: s.classroom,
    teacher: s.teacher, start_time: s.startTime ?? null, end_time: s.endTime ?? null,
  }));
  const winter = { id: 1, name: '冬休み', start_date: '2026-11-25', end_date: '2026-11-25', note: null };
  const cases: [string, ClassException[], typeof winter[]][] = [
    ['何もない', [], []],
    ['休講', [ex({ kind: 'cancel', periods: [2] })], []],
    ['変更（時限・時刻・教室）', [ex({ periods: [2, 4], period_times: { '4': { start: '14:00', room: '501' } } })], []],
    ['補講（ほかの曜日の授業）', [ex({ kind: 'extra', course_id: 3, name: '授業3', periods: [3] })], []],
    ['休み中の補講', [ex({ kind: 'extra', periods: [1, 2] })], [winter]],
  ];
  for (const [label, exs, breaks] of cases) {
    it(label, () => {
      const screen = applyClassExceptions(week.filter((s) => s.wday === 'Wed'), exs, '2026-11-25', 'Wed', week, breaks)
        .map((s) => [Number(s.id.replace(/^x/, '-').split('-')[0]), s.period, s.classroom, s.startTime ?? null, s.status ?? null]);
      const server = applyExceptionsForDate(rows, exs, '2026-11-25', breaks)
        .map((r) => [r.id, r.period, r.classroom, r.start_time ?? null, r.exception ?? null]);
      expect(screen).toEqual(server);
    });
  }
});
