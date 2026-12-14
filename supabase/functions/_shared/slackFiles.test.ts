import { describe, it, expect } from 'vitest';
import { jstYearMonth, mentionsStudyAndTalkRooms, parseArchiveLink, pickStudyRoomPdf, shouldHandleRetry } from './slackFiles';

describe('parseArchiveLink', () => {
  it('Slack のメッセージへのリンクから、チャンネルとタイムスタンプを取り出す', () => {
    expect(parseArchiveLink('これです <https://example.slack.com/archives/C0ABC123/p1765700000123456>'))
      .toEqual({ channel: 'C0ABC123', ts: '1765700000.123456' });
    // 非公開チャンネル（G から始まる）
    expect(parseArchiveLink('https://example.slack.com/archives/G0XYZ/p1765700000000001?thread_ts=1'))
      .toEqual({ channel: 'G0XYZ', ts: '1765700000.000001' });
  });

  it('リンクがなければ null', () => {
    expect(parseArchiveLink('自習室の時間割です')).toBeNull();
  });
});

describe('pickStudyRoomPdf', () => {
  it('名前に「自習室」が入った PDF を選ぶ（1 つ目でなくてもよい）', () => {
    const files = [
      { name: '案内.png', filetype: 'png' },
      { name: '26年度_自習室案内_12月後半.pdf', filetype: 'pdf' },
    ];
    expect(pickStudyRoomPdf(files)?.name).toBe('26年度_自習室案内_12月後半.pdf');
  });

  it('PDF でないもの・名前に「自習室」がないものは選ばない', () => {
    expect(pickStudyRoomPdf([{ name: '自習室案内.xlsx', filetype: 'xlsx' }, { name: '時間割.pdf', filetype: 'pdf' }])).toBeNull();
    expect(pickStudyRoomPdf(undefined)).toBeNull();
  });
});

describe('jstYearMonth', () => {
  it('日本時間で数える（UTC の 3/31 15:00 は日本の 4/1）', () => {
    expect(jstYearMonth(new Date('2027-03-31T15:00:00Z'))).toEqual({ year: 2027, month: 4 });
    expect(jstYearMonth(new Date('2027-03-31T14:59:00Z'))).toEqual({ year: 2027, month: 3 });
  });
});

describe('shouldHandleRetry', () => {
  it('初回は処理する', () => {
    expect(shouldHandleRetry(null, null)).toBe(true);
  });

  it('「時間切れ」による送り直しは処理する（起動が遅くて最初の 1 回を受け取れなかったとき）', () => {
    expect(shouldHandleRetry('1', 'http_timeout')).toBe(true);
    expect(shouldHandleRetry('3', 'http_timeout')).toBe(true);
  });

  it('それ以外の送り直しは処理しない', () => {
    expect(shouldHandleRetry('1', 'http_error')).toBe(false);
    expect(shouldHandleRetry('1', null)).toBe(false);
  });
});

describe('mentionsStudyAndTalkRooms', () => {
  it('「談話室」と「自習室」の両方が入っているときだけ true', () => {
    expect(mentionsStudyAndTalkRooms('12月後半の談話室・自習室の開放時間です')).toBe(true);
    expect(mentionsStudyAndTalkRooms('自習室は静かに使ってください')).toBe(false);
    expect(mentionsStudyAndTalkRooms('談話室の机を移動します')).toBe(false);
    expect(mentionsStudyAndTalkRooms('')).toBe(false);
    expect(mentionsStudyAndTalkRooms(undefined)).toBe(false);
  });
});
