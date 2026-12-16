/* src/lib/attendDone.ts
 * FMS から出席を入れたことを、端末に覚えておく（出欠ページ〔cmid〕ごと・その日だけ）。
 * 記録したあとも LMS が「出席を送信」ボタンを残すことがあるので、覚えた回には入力を出さずに「出席済み」と出す。
 *
 * 2・3・4 限と同じ授業が続くと、出欠ページは同じになる。そのため「今日入れたか」だけで決めると、
 * 3 限で入れたあとに 4 限の欄まで「出席済み」になってしまう。入れた時刻も覚えておき、
 * その時限の入力欄が出始めた時刻（開始 5 分前）より後に入れたときだけ、その時限を「出席済み」にする。
 */

/** 覚えた中身: 入れた回（sessid。分からなければ -1）と、入れた時刻（日本時間の 0 時からの分。分からなければ null） */
export type AttendDone = { sessid: number; at: number | null };

/** 覚えた文字（「日付:回:分」。前の形「日付:回」「日付」も読む）を読む。今日のものでなければ null */
export function parseAttendDone(raw: string | null, today: string): AttendDone | null {
  const [day, sessid, at] = (raw ?? '').split(':');
  if (!day || day !== today) return null;
  const n = sessid === undefined || sessid === '' ? -1 : Number(sessid);
  const m = at === undefined || at === '' ? null : Number(at);
  return { sessid: Number.isFinite(n) ? n : -1, at: m !== null && Number.isFinite(m) ? m : null };
}

export const formatAttendDone = (today: string, sessid: number, at: number) => `${today}:${sessid}:${at}`;

/**
 * この欄を「出席済み」にするか。
 *   - opensAt（その時限の入力欄が出始める分）があれば、その時刻より後に入れたときだけ（時刻が分からない前の形は、済みにしない）
 *   - qrSessid（QR コードで読んだ回）があれば、その回を入れたときだけ
 */
export function isAttendDoneFor(done: AttendDone | null, opts: { opensAt?: number; qrSessid?: number | null }): boolean {
  if (!done) return false;
  if (opts.qrSessid != null && done.sessid !== opts.qrSessid) return false;
  if (opts.opensAt != null && (done.at === null || done.at < opts.opensAt)) return false;
  return true;
}
