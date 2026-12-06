/* src/components/Tips.tsx
 * 便利ガイド。FMS や LMS をもっと便利に使うための手順を、ページに直接書いて並べる（1件 = 1枚のカード）。
 * 広い画面では右に補足の列。ガイドを増やすときは GUIDES に追加し、本文は別のコンポーネントにする。
 * （メニューの id は、表示の設定が保存されているので 'tips' のまま）
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FiArrowRight, FiInfo } from 'react-icons/fi';
import LmsFastLoginGuide from './LmsFastLoginGuide';
import ChapterFrame, { CENTER_PANEL, PAGE_GRID, SIDE_TITLE, SIDE_WIDGET } from './ChapterFrame';

type Guide = {
  title: string;
  description: string;
  isNew?: boolean;
  meta: string;
  /** 見出しの横のアイコン */
  icon?: string;
  /** 本文 */
  body: ReactNode;
};

const GUIDES: Guide[] = [
  {
    title: 'LMS の2段階認証を自動入力する',
    description: 'ログインのたびに、2段階認証のコードが自動で入るようにします。',
    isNew: true,
    meta: '設定は約5分',
    icon: '/images/tips/totp-autofill-icon.png',
    body: <LmsFastLoginGuide />,
  },
];

export default function Tips() {
  return (
    <ChapterFrame title="便利ガイド" meta={<span>ガイド <span className="font-semibold text-fg">{GUIDES.length}</span>件</span>} bare>
      <div className={PAGE_GRID}>
        {/* 右の列: 便利ガイドについて */}
        <aside className={`${SIDE_WIDGET} px-4 sm:px-5 py-4`}>
          <p className={`${SIDE_TITLE} flex items-center gap-1.5`}><FiInfo size={16} />便利ガイドについて</p>
          <p className="mt-2 text-sm text-fg-muted leading-relaxed">
            FMS や LMS をもっと便利に使うための手順をまとめています。
          </p>
          <Link to="?tab=feedback" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-link hover:underline">
            ほしいガイドを提案する <FiArrowRight size={14} />
          </Link>
        </aside>

        {/* 左: ガイドの一覧 */}
        <ul className={`${CENTER_PANEL} flex flex-col`}>
          {GUIDES.map(guide => (
            <li key={guide.title} className="px-4 sm:px-5 py-5 border-b border-line">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {guide.isNew && <span className="inline-flex items-center h-5 px-2 rounded-full bg-accent-soft text-accent text-xs font-bold"><span className="pill-text">NEW</span></span>}
                <span className="text-fg-muted">{guide.meta}</span>
              </div>
              <h3 className="mt-2 flex items-start gap-2 text-lg sm:text-xl font-bold text-fg leading-snug">
                {guide.icon && <img src={guide.icon} alt="" className="flex-shrink-0 mt-0.5 w-6 h-6" />}
                {guide.title}
              </h3>
              <p className="mt-2 text-[15px] leading-relaxed text-fg-muted">{guide.description}</p>
              {guide.body}
            </li>
          ))}
        </ul>
      </div>
    </ChapterFrame>
  );
}
