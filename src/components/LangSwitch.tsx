/* src/components/LangSwitch.tsx
 * 言語を切り替えるリンク（日本語 ⇔ English）。同じ画面の、もう一方の言語の URL へ移る。
 */
import { Link } from 'react-router-dom';
import { FiGlobe } from 'react-icons/fi';
import { useLang, useSwitchLangPath, useT } from '../i18n';

export default function LangSwitch({ className = '', iconSize = 18, compact = false }: { className?: string; iconSize?: number; compact?: boolean }) {
  const t = useT();
  const to = useSwitchLangPath();
  const other = useLang() === 'en' ? 'ja' : 'en';
  return (
    <Link to={to} hrefLang={other} lang={other} aria-label={t.langSwitch.aria} title={compact ? t.langSwitch.label : undefined} className={className}>
      <FiGlobe size={iconSize} strokeWidth={1.8} aria-hidden="true" />
      {!compact && <span>{t.langSwitch.label}</span>}
    </Link>
  );
}
