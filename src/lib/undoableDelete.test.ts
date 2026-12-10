import { beforeEach, describe, expect, it, vi } from 'vitest';

type Options = {
  action: { onClick: () => void };
  onAutoClose: () => void;
  onDismiss: () => void;
};
const calls: Options[] = [];
vi.mock('sonner', () => ({ toast: (_: string, o: Options) => calls.push(o) }));

import { deleteWithUndo } from './undoableDelete';

const setup = () => {
  const hide = vi.fn();
  const restore = vi.fn();
  const commit = vi.fn();
  deleteWithUndo({ message: 'm', undoLabel: 'u', hide, restore, commit });
  return { hide, restore, commit, toast: calls[calls.length - 1] };
};

beforeEach(() => {
  calls.length = 0;
});

describe('deleteWithUndo', () => {
  it('すぐに見た目から消し、時間がたったら本当に消す（1 回だけ）', () => {
    const { hide, commit, restore, toast } = setup();
    expect(hide).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
    toast.onAutoClose();
    toast.onDismiss();
    expect(commit).toHaveBeenCalledOnce();
    expect(restore).not.toHaveBeenCalled();
  });

  it('「元に戻す」を押したら、消さずに戻す', () => {
    const { commit, restore, toast } = setup();
    toast.action.onClick();
    // ボタンを押すとトーストは閉じる（onDismiss も呼ばれる）
    toast.onDismiss();
    expect(restore).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
  });

  it('トーストを手で閉じたら、消す', () => {
    const { commit, toast } = setup();
    toast.onDismiss();
    expect(commit).toHaveBeenCalledOnce();
  });
});
