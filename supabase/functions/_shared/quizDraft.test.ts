import { describe, it, expect } from 'vitest';
import { buildQuizPrompt, normalizeQuizDraft, normalizeQuizDrafts, parsePastedQuiz } from './quizDraft';

const mc = (over: Record<string, unknown> = {}) => ({
  question: '光合成が行われる細胞小器官は？', question_type: 'multiple_choice',
  choices: ['葉緑体', 'ミトコンドリア', 'リボソーム', 'ゴルジ体'], answer: '葉緑体', explanation: '葉緑体で行われる。', ...over,
});

describe('normalizeQuizDraft（AI が作った問題をそろえる）', () => {
  it('4択はそのまま使える', () => {
    expect(normalizeQuizDraft(mc())).toEqual({
      question: '光合成が行われる細胞小器官は？', question_type: 'multiple_choice',
      choices: ['葉緑体', 'ミトコンドリア', 'リボソーム', 'ゴルジ体'], answer: '葉緑体', explanation: '葉緑体で行われる。',
    });
  });
  it('答えが記号・番号なら、その選択肢に置き換える', () => {
    expect(normalizeQuizDraft(mc({ answer: 'B' }))?.answer).toBe('ミトコンドリア');
    expect(normalizeQuizDraft(mc({ answer: '3' }))?.answer).toBe('リボソーム');
  });
  it('答えが選択肢にない・選択肢が 4 つでない・重複する 4択は外す', () => {
    expect(normalizeQuizDraft(mc({ answer: '核' }))).toBeNull();
    expect(normalizeQuizDraft(mc({ choices: ['葉緑体', '核', '液胞'] }))).toBeNull();
    expect(normalizeQuizDraft(mc({ choices: ['葉緑体', '葉緑体', '核', '液胞'] }))).toBeNull();
  });
  it('自由記述は選択肢を持たない。問題文か答えがなければ外す', () => {
    expect(normalizeQuizDraft({ question: ' Q ', question_type: 'free_response', choices: ['x'], answer: ' A ', explanation: '' }))
      .toEqual({ question: 'Q', question_type: 'free_response', choices: null, answer: 'A', explanation: null });
    expect(normalizeQuizDraft({ question: '', question_type: 'free_response', answer: 'A' })).toBeNull();
  });
  it('穴埋め: 空欄の書き方をそろえ、自由記述でも空欄があれば穴埋めにする', () => {
    expect(normalizeQuizDraft({ question: '___ : not easy to operate', question_type: 'fill_blank', answer: 'hard to use' }))
      .toEqual({ question: '＿＿＿ : not easy to operate', question_type: 'fill_blank', choices: null, answer: 'hard to use', explanation: null });
    expect(normalizeQuizDraft({ question: '光合成は（　）で行われる', question_type: 'free_response', answer: '葉緑体' })?.question_type).toBe('fill_blank');
    // 空欄のない「穴埋め」は自由記述として残す
    expect(normalizeQuizDraft({ question: '光合成の場所は？', question_type: 'fill_blank', answer: '葉緑体' })?.question_type).toBe('free_response');
  });
  it('同じ問題文は 1 つにし、上限で切る', () => {
    expect(normalizeQuizDrafts({ questions: [mc(), mc(), mc({ question: '別の問題' }), null] })).toHaveLength(2);
    expect(normalizeQuizDrafts({ questions: [mc({ question: 'a' }), mc({ question: 'b' })] }, 1)).toHaveLength(1);
    expect(normalizeQuizDrafts('broken')).toEqual([]);
  });
});

describe('parsePastedQuiz（AI アプリの返事を貼り付けたもの）', () => {
  const q = { question: 'Q', question_type: 'free_response', choices: [], answer: 'A', explanation: 'E' };
  it('```json のかたまりを、前後の説明文ごと読める', () => {
    const text = 'はい、作りました。\n```json\n' + JSON.stringify({ questions: [q] }) + '\n```\nがんばってください！';
    expect(normalizeQuizDrafts(parsePastedQuiz(text))).toHaveLength(1);
  });
  it('かたまりで囲まれていない JSON・配列だけでも読める', () => {
    expect(normalizeQuizDrafts(parsePastedQuiz('結果: ' + JSON.stringify({ questions: [q, { ...q, question: 'Q2' }] })))).toHaveLength(2);
    expect(normalizeQuizDrafts(parsePastedQuiz(JSON.stringify([q])))).toHaveLength(1);
  });
  it('JSON がなければ null', () => {
    expect(parsePastedQuiz('ごめんなさい、写真が読めませんでした')).toBeNull();
  });
});

describe('buildQuizPrompt', () => {
  it('科目・問題数・形式・希望が入り、AI アプリ向けは ```json で返すよう頼む', () => {
    const p = buildQuizPrompt({ subjectName: 'AI概論', count: 10, kind: 'multiple_choice', note: '計算多め', forChat: true });
    expect(p).toContain('科目「AI概論」');
    expect(p).toContain('10問');
    expect(p).toContain('すべて4択問題');
    expect(p).toContain('計算多め');
    expect(p).toContain('```json');
    expect(buildQuizPrompt({ subjectName: 'x', count: 5, kind: 'mixed' })).not.toContain('```json');
  });
  it('問題数を写真に合わせるときは、練習問題の数と同じだけ頼む', () => {
    expect(buildQuizPrompt({ subjectName: '英語', count: 'auto', kind: 'fill_blank' })).toContain('写真にある練習問題（設問・空欄）と同じ数だけ');
    expect(buildQuizPrompt({ subjectName: '英語', count: 8, kind: 'fill_blank' })).toContain('8問作って');
  });
  it('穴埋めは、答えの部分を＿＿＿にした fill_blank として頼み、手書きの答えは答えとして使うよう頼む', () => {
    const p = buildQuizPrompt({ subjectName: '英語', count: 8, kind: 'fill_blank' });
    expect(p).toContain('すべて穴埋め問題');
    expect(p).toContain('＿＿＿');
    expect(p).toContain('手書きで書き込まれた答えは問題文に入れず');
  });
});
