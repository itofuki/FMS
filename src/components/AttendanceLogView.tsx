/* src/components/AttendanceLogView.tsx
 * 設定（開発者）: FMS から出席を送ったときの記録（この端末の直近 20 件）。不具合の調査用。
 * 結果・LMS のエラー・返事の文言の名前・送る前と後の「記録された回の数」とボタンの有無を出し、まとめてコピーできる。
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { deleteWithUndo } from '../lib/undoableDelete';
import { formatDateTime, useLang, useT, type Dict } from '../i18n';
import { clearAttendLog, readAttendLog, type AttendLogEntry, type ViewState } from '../lib/attendanceLog';

const RESULT_CLASS: Record<AttendLogEntry['result'], string> = {
  ok: 'text-up', password: 'text-warn', unknown: 'text-down', error: 'text-down',
};

const stateText = (v: ViewState, tr: Dict) => (v ? tr.attendLog.state(String(v.completed ?? '?'), !!v.open) : tr.attendLog.unreadable);

export default function AttendanceLogView() {
  const [log, setLog] = useState(readAttendLog);
  const tr = useT();
  const lang = useLang();
  const timeText = (iso: string) => formatDateTime(lang, iso, true);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(log, null, 2));
      toast.success(tr.common.copied);
    } catch {
      toast.error(tr.common.copyFailed);
    }
  };
  // 確認のダイアログは出さず、消したあと数秒「元に戻す」を出す（押されなければ本当に消す）
  const clear = () => {
    const before = log;
    deleteWithUndo({
      message: tr.attendLog.cleared,
      undoLabel: tr.common.undo,
      hide: () => setLog([]),
      restore: () => setLog(before),
      commit: () => clearAttendLog(),
    });
  };

  if (log.length === 0) return <p className="text-sm text-fg-muted">{tr.attendLog.empty}</p>;

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-md border border-line">
        {log.map((e, i) => (
          <li key={i} className="px-3 py-2 text-sm">
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="tabular-nums text-fg-muted">{timeText(e.at)}</span>
              <span className="text-xs px-1.5 rounded bg-surface-3 text-fg-muted">{e.kind === 'assignment' ? tr.attendLog.assignment : tr.attendLog.attendance}</span>
              <span className="font-semibold text-fg">{e.course}</span>
              <span className={`font-bold ${RESULT_CLASS[e.result]}`}>{tr.attendLog.results[e.result]}</span>
            </p>
            <div className="mt-0.5 text-xs text-fg-muted space-y-0.5 break-all">
              <p>{e.kind === 'assignment' ? tr.attendLog.assignPage(e.cmid) : tr.attendLog.attendPage(e.cmid, e.sessid ?? '-')}</p>
              {e.error && <p className="text-down">{tr.attendLog.lmsError(e.error)}</p>}
              {e.assignDiag && (
                <>
                  <p>{tr.attendLog.steps(e.assignDiag.steps.join(' → ') || tr.attendLog.none)}</p>
                  {e.assignDiag.warnings.length > 0 && <p className="text-warn">{tr.attendLog.warnings(e.assignDiag.warnings.join(' / '))}</p>}
                  <p>{tr.attendLog.files(e.assignDiag.expected.join(', ') || tr.attendLog.none)}</p>
                  <p>{tr.attendLog.after(e.assignDiag.after ? `${e.assignDiag.after.status} · ${e.assignDiag.after.files.join(', ') || tr.attendLog.noFiles}` : tr.attendLog.unreadable)}</p>
                </>
              )}
              {e.diag && (
                <>
                  <p>{tr.attendLog.keys(e.diag.keys.length ? e.diag.keys.join(', ') : tr.attendLog.none)}</p>
                  <p>{tr.attendLog.beforeAfter(stateText(e.diag.before, tr), stateText(e.diag.after, tr))}</p>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <button type="button" onClick={copy} className="h-9 px-4 rounded-md border border-line-strong text-sm font-bold text-fg hover:bg-surface-3">{tr.attendLog.copyAll}</button>
        <button type="button" onClick={clear} className="h-9 px-4 rounded-md text-sm font-bold text-down hover:bg-down-soft">{tr.attendLog.clear}</button>
      </div>
    </div>
  );
}
