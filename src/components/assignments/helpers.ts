/* 課題の画面で使う計算と決まり（Assignments.tsx から分けた） */

import { format } from 'date-fns';
import { DEADLINE_RANGES, getDeadlineStatus, type AssignmentGroupKey, type DeadlineRange } from '../../lib/assignments';
import { dictOf, formatDateTime as formatDateTimeIntl, type Lang } from '../../i18n';

/** 課題の科目の「その他」（科目なしとして保存する） */
export const OTHER_SUBJECT = 'other';

// --- ヘルパー関数 ---
export const formatDateTime = (isoString: string, lang: Lang = 'ja') => {
  if (!isoString) return '';
  return lang === 'en' ? formatDateTimeIntl('en', isoString) : format(new Date(isoString), "MM/dd HH:mm");
};
export const today = new Date();
today.setHours(0, 0, 0, 0);


// 残り時間のタグ（掲示板の「強く買いたい」タグの位置）
export const deadlineTag = (deadline: string, lang: Lang) => {
  const remaining = new Date(deadline).getTime() - Date.now();
  const { label } = getDeadlineStatus(deadline, false, new Date(), lang);
  const text = label.replace(/[()]/g, '');
  // 控えめな見た目（薄い背景＋色文字＋細い枠＋小さな点）。カードの縁にまたがって載せるので、
  // 背景には透けない色（*-soft / surface はいずれも不透明）を使う
  if (remaining < 0) return { label: dictOf(lang).assignments.overdue, className: 'bg-down-soft text-down border-down/50', dot: 'bg-down' };
  if (remaining <= 24 * 60 * 60 * 1000) return { label: text, className: 'bg-down-soft text-down border-down/40', dot: 'bg-down' };
  if (remaining <= 3 * 24 * 60 * 60 * 1000) return { label: text, className: 'bg-warn-soft text-warn border-warn/40', dot: 'bg-warn' };
  return { label: text, className: 'bg-surface text-fg-muted border-line-strong', dot: 'bg-fg-subtle' };
};

// お知らせの帯の右端のボタン
export const NOTICE_ACTION_CLASS = {
  info: 'inline-flex items-center justify-center h-9 px-4 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent text-sm font-bold whitespace-nowrap transition-colors',
  // 赤の塗りボタンはライト・ダークどちらでも白文字が読める red-600 で固定（ダークの --down は明るすぎるため）
  danger: 'inline-flex items-center justify-center h-9 px-4 rounded-md bg-danger-solid hover:bg-danger-solid-hover text-white text-sm font-bold whitespace-nowrap transition-colors disabled:opacity-60',
} as const;

// グループの色。締切が近いほど暖かい色（危ない）、遠いほど寒い色（まだ安全）。緑は「完了」に使う
//   期限切れ = 赤、24時間以内 = 橙、1週間以内 = 黄、それ以降 = 青（余裕あり）、完了 = 緑
export const GROUP_STYLE: Record<AssignmentGroupKey, { bar: string }> = {
  overdue: { bar: 'bg-group-overdue' },
  today: { bar: 'bg-group-today' },
  week: { bar: 'bg-group-week' },
  later: { bar: 'bg-group-later' },
  done: { bar: 'bg-group-done' },
};

// 進み具合バーの並び（完了したものは除いて、まだの課題だけ）
export const SUMMARY_ORDER: AssignmentGroupKey[] = ['overdue', 'today', 'week', 'later'];


// 課題の絞り込みを覚えておく場所
export const FILTER_STORAGE_KEY = 'fms_assignments_filter';

/** 前回選んだ絞り込み（なければ、すべて） */
export function savedDeadlineFilter(): DeadlineRange {
  try {
    const saved = localStorage.getItem(FILTER_STORAGE_KEY);
    return DEADLINE_RANGES.includes(saved as DeadlineRange) ? (saved as DeadlineRange) : 'all';
  } catch {
    return 'all';
  }
}

