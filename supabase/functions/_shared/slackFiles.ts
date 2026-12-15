/**
 * Slack のメッセージから、自習室の時間割 PDF を探すための小さな計算。
 * slack-schedule-receiver で使う（テストは slackFiles.test.ts）。
 */

export type SlackFile = { id?: string; name?: string; filetype?: string; url_private_download?: string };

/**
 * メッセージの本文にある Slack のメッセージへのリンク（…/archives/C0123/p1700000000123456）から、
 * チャンネルとタイムスタンプ（"1700000000.123456"）を取り出す。なければ null
 */
export function parseArchiveLink(text: string): { channel: string; ts: string } | null {
  const m = text.match(/\/archives\/([CG][A-Z0-9]+)\/p(\d{7,})/);
  if (!m) return null;
  const digits = m[2];
  return { channel: m[1], ts: `${digits.slice(0, -6)}.${digits.slice(-6)}` };
}

/** 添付ファイルのうち、名前に「自習室」が入った PDF を 1 つ選ぶ。なければ null */
export function pickStudyRoomPdf<T extends SlackFile>(files: T[] | undefined): T | null {
  return (files ?? []).find(f =>
    (f.filetype === 'pdf' || /\.pdf$/i.test(f.name ?? '')) && (f.name ?? '').includes('自習室'),
  ) ?? null;
}

/** 本文に「談話室」と「自習室」の両方が入っているか（全体連絡から時間割の投稿だけを選ぶため） */
export function mentionsStudyAndTalkRooms(text: string | undefined): boolean {
  return !!text && text.includes('談話室') && text.includes('自習室');
}

/** 日本時間の今日の年と月 */
export function jstYearMonth(now: Date = new Date()): { year: number; month: number } {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return { year: jst.getUTCFullYear(), month: jst.getUTCMonth() + 1 };
}

/**
 * Slack からのリクエストを処理するか。初回は処理する。
 * 送り直しは、こちらの返事が「時間切れ」（http_timeout）だったときだけ処理する
 */
export function shouldHandleRetry(retryNum: string | null, retryReason: string | null): boolean {
  if (!retryNum) return true;
  return retryReason === 'http_timeout';
}
