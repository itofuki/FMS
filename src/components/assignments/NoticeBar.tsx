/* お知らせの帯（Assignments.tsx から分けた） */

import React from 'react';
import { FiInfo, FiAlertTriangle } from 'react-icons/fi';

// お知らせの帯（左に色の線とアイコン、要点と補足、右端に操作）
const NOTICE_STYLE = {
  info: { box: 'bg-accent-soft border-accent/30', bar: 'bg-accent', icon: 'text-accent' },
  danger: { box: 'bg-down-soft border-down/30', bar: 'bg-down', icon: 'text-down' },
} as const;

export function NoticeBar({ tone, title, description, action }: { tone: keyof typeof NOTICE_STYLE; title: string; description: string; action: React.ReactNode }) {
  const st = NOTICE_STYLE[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`relative flex flex-col sm:flex-row sm:items-center gap-3 pl-5 pr-4 py-3 rounded-lg border overflow-hidden ${st.box}`}>
      <span className={`absolute left-0 inset-y-0 w-1 ${st.bar}`} aria-hidden="true" />
      <div className="flex items-start gap-2.5 flex-1 min-w-0">
        {tone === 'danger' ? <FiAlertTriangle className={`mt-0.5 flex-shrink-0 ${st.icon}`} size={18} /> : <FiInfo className={`mt-0.5 flex-shrink-0 ${st.icon}`} size={18} />}
        <div className="min-w-0">
          <p className="text-[15px] font-bold text-fg">{title}</p>
          <p className="text-sm text-fg-muted">{description}</p>
        </div>
      </div>
      <div className="flex-shrink-0 self-end sm:self-auto">{action}</div>
    </div>
  );
}

