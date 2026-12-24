import { describe, it, expect } from 'vitest';
import { cmidFromUrl, isQuestionnaireSubmitted, toLmsCalendarItems, type MoodleActionEvent } from './lmsCalendar';

const BASE = 'https://lms.example';
const ev = (over: Partial<MoodleActionEvent>): MoodleActionEvent => ({
  id: 1, name: 'アンケート', modulename: 'questionnaire', instance: 10, eventtype: 'close',
  timestart: 1000, timeduration: 0, timesort: 1000, url: `${BASE}/mod/questionnaire/view.php?id=5`, ...over,
});

describe('toLmsCalendarItems', () => {
  it('課題（assign）は除き、フォーラムの締切（due）は残す', () => {
    const items = toLmsCalendarItems([
      ev({ id: 1, modulename: 'assign', eventtype: 'due' }),
      ev({ id: 2, modulename: 'forum', eventtype: 'due' }),
    ], BASE);
    expect(items.map((i) => i.id)).toEqual([2]);
  });

  it('受付期間が短いもの（開始に長さがある）は、開始 ＋ 長さを締切にする', () => {
    const [item] = toLmsCalendarItems([ev({ eventtype: 'open', timestart: 1000, timesort: 1000, timeduration: 500 })], BASE);
    expect(item).toMatchObject({ start: 1000, end: 1500, noDeadline: false });
  });

  it('開始と終了が別々に載るものは、終了だけを出す', () => {
    const items = toLmsCalendarItems([
      ev({ id: 1, eventtype: 'open', timesort: 1000 }),
      ev({ id: 2, eventtype: 'close', timesort: 9000 }),
    ], BASE);
    expect(items.map((i) => [i.id, i.end, i.noDeadline])).toEqual([[2, 9000, false]]);
  });

  it('締切のない活動（開始だけで長さがない）は「締切なし」', () => {
    const items = toLmsCalendarItems([
      ev({ id: 1, instance: 10, eventtype: 'open' }),
      ev({ id: 2, instance: 11, eventtype: 'close' }), // ほかのアンケートの締切
    ], BASE);
    expect(items.find((i) => i.id === 1)?.noDeadline).toBe(true);
  });
});

describe('cmidFromUrl・isQuestionnaireSubmitted', () => {
  it('活動のページの URL から cmid を取り出す', () => {
    expect(cmidFromUrl(`${BASE}/mod/questionnaire/view.php?id=5`)).toBe(5);
    expect(cmidFromUrl(`${BASE}/calendar/view.php?view=day`)).toBeNull();
    expect(cmidFromUrl(undefined)).toBeNull();
  });

  it('「提出済み」の文言があれば回答済み', () => {
    expect(isQuestionnaireSubmitted(`<p>{{ 'plugin.mod_questionnaire.answerquestions' | translate }}</p><p>{{ 'plugin.mod_questionnaire.submitted' | translate }} 2026年 12月 24日 21:17</p>`)).toBe(true);
    expect(isQuestionnaireSubmitted(`<p>{{ 'plugin.mod_questionnaire.answerquestions' | translate }}</p>`)).toBe(false);
  });
});
