import { describe, it, expect } from 'vitest';
import { formatDue, localeUrl, messages, toLang } from './messages';

describe('messages', () => {
  it('en 以外は日本語', () => {
    expect(toLang('en')).toBe('en');
    expect(toLang('fr')).toBe('ja');
    expect(toLang(null)).toBe('ja');
  });

  it('通知の文言を言語ごとに作る', () => {
    expect(messages('ja').classTitle(2, 'データベース')).toBe('出席受付中：2限 データベース');
    expect(messages('en').classTitle(2, 'Database')).toBe('Check in now: P2 Database');
    // 本文は授業の時間と教室
    expect(messages('ja').classBody('10:55', '12:25', '353')).toBe('10:55〜12:25・353');
    expect(messages('en').classBody('10:55', '12:25', null)).toBe('10:55–12:25');
  });

  it('締切の通知: 題名は課題の名前、本文は締切の日時と残り時間', () => {
    // 2026-12-17 23:59 JST（木）
    const due = Date.UTC(2026, 11, 17, 14, 59);
    expect(formatDue(due, 'ja')).toBe('12/17（木）23:59');
    expect(formatDue(due, 'en')).toBe('Thu, Dec 17, 23:59');
    expect(messages('ja').deadlineTitle('レポート1')).toBe('レポート1');
    expect(messages('ja').deadlineBody(formatDue(due, 'ja'), '約3時間')).toBe('締切 12/17（木）23:59・あと約3時間');
    expect(messages('en').deadlineBody(formatDue(due, 'en'), 'about 3 hours')).toBe('Due Thu, Dec 17, 23:59 · about 3 hours left');
  });

  it('英語のときだけ、アプリの中の URL に /en を付ける', () => {
    expect(localeUrl('ja', '/mypage?tab=timetable')).toBe('/mypage?tab=timetable');
    expect(localeUrl('en', '/mypage?tab=timetable')).toBe('/en/mypage?tab=timetable');
    expect(localeUrl('en', '/en/mypage')).toBe('/en/mypage');
    expect(localeUrl('en', 'https://lms.example/a')).toBe('https://lms.example/a');
  });
});
