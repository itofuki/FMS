/* src/i18n/dicts.ts
 * 言語ごとの辞書を取り出す（React を使わない。lib の計算からも使える）。
 */
import { ja, type Dict } from './dict/ja';
import { en } from './dict/en';
import type { Lang } from './lang';

const DICTS: Record<Lang, Dict> = { ja, en };

export const dictOf = (lang: Lang): Dict => DICTS[lang];
