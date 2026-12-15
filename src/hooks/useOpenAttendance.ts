/* src/hooks/useOpenAttendance.ts
 * LMS の出欠で、いま受け付けている回と、その入力画面。
 * 出欠の画面は、読むだけでも出席が付くことがある（先生が「状態を自動で付ける」にした、パスワードのない回。
 * src/lib/attendanceMark.ts の先頭の説明）。そのため自動では読まず、本人が「出席」を押したときに
 * refetch() で読む（開いたとき・1 分ごと・画面に戻ったときには読まない）。
 */
import { useQuery } from '@tanstack/react-query';
import { getLmsSession } from '../lib/lms';
import { debugOpenSession, isDebugAttend } from '../lib/debugAttend';
import { fetchSessionForm, readAttendanceView, type OpenSession, type RecordedSession, type SessionForm } from '../lib/attendanceMark';

export type AttendTarget = { name: string; cmid: number; courseId: number; url: string; subtitle?: string };

/** 読んだ結果: 受け付け中の回があればその回と入力画面。なければ、もう記録された回（最後のもの） */
export type OpenAttendance =
  | { session: OpenSession; form: SessionForm }
  | { session: null; recorded: RecordedSession | null };

/** いま受け付けている回と入力画面。本人が押したときに refetch() で読む（見た目を試しているときだけ、すぐ出す） */
export function useOpenAttendance(target: AttendTarget | null) {
  const token = getLmsSession()?.token ?? null;
  // 見た目を試しているときは、LMS を読まずに「受け付け中」にする
  const debug = isDebugAttend();
  return useQuery({
    queryKey: ['attendOpen', target?.cmid],
    // LMS は自動では読まない（refetch() は enabled に関係なく読む）
    enabled: debug && !!target,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
    retry: false,
    queryFn: async (): Promise<OpenAttendance | null> => {
      if (!target) return null;
      if (debug) return debugOpenSession(target.cmid, target.courseId);
      if (!token) return null;
      const view = await readAttendanceView(token, target.cmid, target.courseId);
      const session = view.open[view.open.length - 1];
      if (!session) return { session: null, recorded: view.recorded[view.recorded.length - 1] ?? null };
      return { session, form: await fetchSessionForm(token, session) };
    },
  });
}
