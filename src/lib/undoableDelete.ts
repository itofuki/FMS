/* src/lib/undoableDelete.ts
 * 確認のダイアログの代わりに「元に戻す」で削除する（dev 共通ルール 9 章）。
 * 消したように見せて（hide）、「元に戻す」を数秒出す。押されなければ本当に消す（commit）。
 * 押されたら、見た目を元に戻す（restore）。待っているあいだにページを閉じたときは、消さずに残る（安全な側）。
 */
import { toast } from 'sonner';

export const UNDO_MS = 5000;

export function deleteWithUndo({
  message,
  undoLabel,
  hide,
  restore,
  commit,
  ms = UNDO_MS,
}: {
  message: string;
  undoLabel: string;
  hide: () => void;
  restore: () => void;
  commit: () => void | Promise<unknown>;
  ms?: number;
}) {
  hide();
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    void commit();
  };
  toast(message, {
    duration: ms,
    action: {
      label: undoLabel,
      onClick: () => {
        if (settled) return;
        settled = true;
        restore();
      },
    },
    onAutoClose: finish,
    onDismiss: finish,
  });
}
