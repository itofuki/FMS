/* src/lib/classChangePlan.ts
 * 管理者の「授業の変更」で、入れた「その日の授業」（時限・時刻・教室）と、いつもの授業との違いから、
 * 登録する種類（休講・補講・変更）と時限を決める（種類は選ばせない）。
 */
export type ChangeKind = 'change' | 'cancel' | 'extra';
export type ChangePlan = { kind: ChangeKind; periods: number[] | null };

/**
 * 入れた内容から決まる登録。いつもの授業と違いがなければ null
 *   - いつもの曜日でない日              : 選んだ時限の補講・振替
 *   - 時限をすべて外した                : その日の全時限の休講（periods = null）
 *   - いつもの時限を外しただけ          : 外した時限の休講
 *   - いつもの時限に足しただけ          : 足した時限の補講
 *   - それ以外（時刻・教室・時限の動き）: その日の授業をこの時限にする変更（時限が既定値どおりなら periods = null）
 * changedAt: その時限の時刻・教室を既定値から変えたか
 */
export function planOf(opts: {
  usualPeriods: number[];
  selected: number[];
  offDay: boolean;
  changedAt: (period: number) => boolean;
}): ChangePlan | null {
  const { usualPeriods, offDay, changedAt } = opts;
  const selected = [...opts.selected].sort((a, b) => a - b);
  if (offDay) return selected.length ? { kind: 'extra', periods: selected } : null;
  const removed = usualPeriods.filter((p) => !selected.includes(p));
  const added = selected.filter((p) => !usualPeriods.includes(p));
  if (selected.length === 0) return usualPeriods.length ? { kind: 'cancel', periods: null } : null;
  if (added.length === 0 && removed.length > 0 && !selected.some(changedAt)) return { kind: 'cancel', periods: removed };
  if (removed.length === 0 && added.length > 0 && !usualPeriods.some(changedAt)) return { kind: 'extra', periods: added };
  if (removed.length > 0 || added.length > 0) return { kind: 'change', periods: selected };
  if (selected.some(changedAt)) return { kind: 'change', periods: null };
  return null;
}
