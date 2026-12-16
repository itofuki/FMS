import { describe, it, expect } from 'vitest';
import { localeUrl, messages, toLang } from './messages';

describe('messages', () => {
  it('en 以外は日本語', () => {
    expect(toLang('en')).toBe('en');
    expect(toLang('fr')).toBe('ja');
    expect(toLang(null)).toBe('ja');
  });

  it('通知の文言を言語ごとに作る', () => {
    expect(messages('ja').classTitle(2, 'データベース')).toBe('2限「データベース」の出席の受付');
    expect(messages('en').classTitle(2, 'Database')).toBe('Check-in open: Period 2 “Database”');
    expect(messages('ja').classBody('10:50', '11:00', '10:55', '353')).toMatch(/^受付は 10:50〜11:00（10:55 開始・353）。/);
    expect(messages('en').classBody('10:50', '11:00', '10:55', null)).toMatch(/^Check-in 10:50–11:00 \(starts at 10:55\)\. /);
  });

  it('英語のときだけ、アプリの中の URL に /en を付ける', () => {
    expect(localeUrl('ja', '/mypage?tab=timetable')).toBe('/mypage?tab=timetable');
    expect(localeUrl('en', '/mypage?tab=timetable')).toBe('/en/mypage?tab=timetable');
    expect(localeUrl('en', '/en/mypage')).toBe('/en/mypage');
    expect(localeUrl('en', 'https://lms.example/a')).toBe('https://lms.example/a');
  });
});
