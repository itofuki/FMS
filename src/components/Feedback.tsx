/* src/components/Feedback.tsx */

import { hasFinePointer, modKey } from '../lib/shortcuts';
import React, { useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import ChapterFrame, { CENTER_PANEL, PAGE_GRID, SIDE_TITLE, SIDE_WIDGET } from './ChapterFrame';
import { FiSend, FiInfo } from 'react-icons/fi';
import { Textarea, Button } from '@mantine/core';
import { useT } from '../i18n';

const Feedback = () => {
  const tr = useT();
  const [content, setContent] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    
    setIsSubmitting(true);
    setMessage(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();

      const { error } = await supabase
        .from('feedback')
        .insert({
          user_id: user?.id || null, // ログインしていない場合はnull（設定次第）
          content: content.trim(),
        });

      if (error) throw error;

      setMessage({ type: 'success', text: tr.feedback.thanks });
      setContent(''); // フォームをクリア
    } catch (error) {
      console.error('Feedback submission error:', error);
      setMessage({ type: 'error', text: tr.feedback.failed });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ChapterFrame title={tr.feedback.title} bare>
      <div className={PAGE_GRID}>
        {/* 右の列: 送信について */}
        <aside className={`${SIDE_WIDGET} px-4 sm:px-5 py-4`}>
          <p className={`${SIDE_TITLE} flex items-center gap-1.5`}><FiInfo size={16} />{tr.feedback.about}</p>
          <ul className="mt-2 space-y-2 text-sm text-fg-muted leading-relaxed list-disc pl-4">
            <li>{tr.feedback.note1}</li>
            <li>{tr.feedback.note2}</li>
            <li>{tr.feedback.note3}</li>
            <li>{tr.feedback.note4}</li>
          </ul>
        </aside>

        {/* 真ん中の列: 白い 1 枚の面に入力フォーム */}
        <div className={CENTER_PANEL}>
          <form onSubmit={handleSubmit} className="px-4 sm:px-5 py-5">
            {/* ページ名（ご意見・ご要望）と同じ見出しは置かず、何を書けばよいかだけ添える */}
            <p className="text-[15px] text-fg-muted leading-relaxed">
              {tr.feedback.lead}
            </p>
            <Textarea
              className="mt-3"
              placeholder={tr.feedback.placeholder}
              minRows={6}
              autosize
              value={content}
              onChange={(e) => setContent(e.currentTarget.value)}
              disabled={isSubmitting}
              aria-label={tr.feedback.title}
              // パソコンでは開いたらすぐ書けるように（スマホでは勝手にキーボードを出さない）。Ctrl/⌘ + Enter で送信
              autoFocus={hasFinePointer()}
              title={tr.feedback.sendShortcut(modKey())}
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className="text-xs text-fg-subtle">{tr.feedback.chars(content.trim().length)}</span>
              <Button
                type="submit"
                color="brand"
                loading={isSubmitting}
                disabled={!content.trim()}
                leftSection={<FiSend />}
              >
                {tr.feedback.send}
              </Button>
            </div>
          </form>

          {message && (
            <div
              role="status"
              className={`mt-4 px-4 py-3 rounded-lg text-sm font-medium border ${
                message.type === 'success' ? 'bg-up-soft text-up border-up/40' : 'bg-down-soft text-down border-down/40'
              }`}
            >
              {message.text}
            </div>
          )}
        </div>
      </div>
    </ChapterFrame>
  );
};

export default Feedback;