/* src/components/TestPrep.tsx */

import React, { useState, useMemo, lazy, Suspense } from 'react';
import { dbErrorText } from '../lib/dbError';
import { supabase } from '../lib/supabaseClient';
import { ExplanationBox, ResultBanner } from './QuizParts';
import { FeSession } from './DailyQuestion';
import { useFeDecks, type FeDeckKey } from '../hooks/useDailyQuestion';
import ChapterFrame, { CENTER_PANEL, LIST_GROUP, LIST_GROUP_HEADING, PAGE_GRID, SIDE_TITLE, SIDE_WIDGET } from './ChapterFrame';
import { PageSkeleton } from './Skeleton';
import { FiCheckSquare, FiCheck, FiX, FiPlus, FiEdit2, FiTrash2, FiTool, FiArrowLeft, FiRefreshCw, FiHelpCircle, FiInbox, FiChevronRight, FiCheckCircle, FiXCircle, FiImage } from 'react-icons/fi';
import { Textarea, TextInput, Select, SegmentedControl, Radio, Button, Group, FileInput } from '@mantine/core';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteWithUndo } from '../lib/undoableDelete';
import { useUserProfile } from '../hooks/useUserProfile';
import { acceptedAnswers, isFillBlankCorrect } from '../lib/fillBlank';
import { toast } from 'sonner';
import { useT } from '../i18n';
// 写真から問題を作る（管理者モードで開いたときだけ読み込む）
const QuizFromPhotos = lazy(() => import('./QuizFromPhotos'));

type Subject = { id: number; name: string };

type QuestionType = 'free_response' | 'multiple_choice' | 'fill_blank';

type QuestionSet = 'past_exam' | 'predicted';

const QUESTION_SET_BADGE_CLASSES: Record<QuestionSet, string> = {
  past_exam: 'bg-accent-soft text-accent border-accent/60',
  predicted: 'bg-warn-soft text-warn border-warn/60',
};

type QuizQuestion = {
  id: number;
  subject_id: number;
  question: string;
  answer: string;
  question_type: QuestionType;
  choices: string[] | null;
  question_set: QuestionSet;
  explanation: string | null;
  image_urls: string[] | null;
};

type Deck = {
  key: string;
  subjectId: number;
  subjectName: string;
  questionSet: QuestionSet;
  questions: QuizQuestion[];
};

interface TestPrepProps { subject: Subject[] }

const shuffle = <T,>(items: T[]): T[] => {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

type View = 'subjects' | 'session' | 'result';

const TestPrep: React.FC<TestPrepProps> = ({ subject }) => {
  const tr = useT();
  // 学生が見る問題集の名前（管理者モードの画面は日本語のまま）
  const setLabel = (s: QuestionSet) => tr.quiz.setLabels[s];
  const queryClient = useQueryClient();

  // --- 管理者モード ---
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formSubjectId, setFormSubjectId] = useState<string | null>(null);
  const [formQuestionSet, setFormQuestionSet] = useState<QuestionSet>('past_exam');
  const [formQuestion, setFormQuestion] = useState('');
  const [formType, setFormType] = useState<QuestionType>('multiple_choice');
  const [formAnswer, setFormAnswer] = useState('');
  const [formChoices, setFormChoices] = useState<string[]>(['', '', '', '']);
  const [correctChoiceIndex, setCorrectChoiceIndex] = useState<number | null>(null);
  const [formExplanation, setFormExplanation] = useState('');
  const [formImageUrls, setFormImageUrls] = useState<string[]>([]);
  const [formImageFiles, setFormImageFiles] = useState<File[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // --- 出題セッション ---
  const [view, setView] = useState<View>('subjects');
  const [selectedDeckKey, setSelectedDeckKey] = useState<string | null>(null);
  const [sessionQuestions, setSessionQuestions] = useState<QuizQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isAnswerRevealed, setIsAnswerRevealed] = useState(false);
  const [selectedChoiceIndex, setSelectedChoiceIndex] = useState<number | null>(null);
  const [frAnswered, setFrAnswered] = useState<boolean | null>(null);
  // 穴埋め: 入力中の答え（答え合わせの結果は frAnswered に入れる）
  const [fbInput, setFbInput] = useState('');
  const [results, setResults] = useState<boolean[]>([]);
  // 基本情報技術者試験（今日の1問・この1週間の問題）。選んでいる問題集
  const feDecks = useFeDecks();
  const [feDeckKey, setFeDeckKey] = useState<FeDeckKey | null>(null);
  const feDeck = feDecks.find(d => d.key === feDeckKey);

  // --- データ取得 ---
  const { currentUser, userRole, isLoading: isLoadingProfile } = useUserProfile();

  const { data: quizQuestions = [], isLoading: isLoadingQuestions } = useQuery<QuizQuestion[]>({
    queryKey: ['quizQuestions'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('quiz_questions')
        .select('id, subject_id, question, answer, question_type, choices, question_set, explanation, image_urls')
        .order('id');
      if (error) {
        console.error('Error fetching quiz questions:', error);
        return [];
      }
      return data as QuizQuestion[];
    },
  });

  const loading = isLoadingProfile || isLoadingQuestions;

  const deckKey = (subjectId: number, questionSet: QuestionSet) => `${subjectId}:${questionSet}`;

  const questionsByDeck = useMemo(() => {
    const map: Record<string, QuizQuestion[]> = {};
    for (const q of quizQuestions) {
      const key = deckKey(q.subject_id, q.question_set);
      if (!map[key]) map[key] = [];
      map[key].push(q);
    }
    return map;
  }, [quizQuestions]);

  const decks = useMemo(() => {
    const result: Deck[] = [];
    const setOrder: QuestionSet[] = ['past_exam', 'predicted'];
    for (const s of subject) {
      for (const qs of setOrder) {
        const key = deckKey(s.id, qs);
        const questions = questionsByDeck[key];
        if (questions?.length) {
          result.push({ key, subjectId: s.id, subjectName: s.name, questionSet: qs, questions });
        }
      }
    }
    return result;
  }, [subject, questionsByDeck]);

  // --- 管理者用ミューテーション ---
  const upsertMutation = useMutation({
    mutationFn: async (payload: { isEdit: boolean; id?: number; data: Record<string, unknown> }) => {
      if (payload.isEdit) {
        const { error } = await supabase.from('quiz_questions').update(payload.data).eq('id', payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('quiz_questions').insert(payload.data);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['quizQuestions'] });
      toast.success(tr.quizAdmin.saved);
    },
    onError: (error) => {
      console.error('Error saving quiz question:', error);
      toast.error(tr.quizAdmin.saveFailed(dbErrorText(error)));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from('quiz_questions').delete().eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['quizQuestions'] });
    },
    onError: (error) => {
      console.error('Error deleting quiz question:', error);
      toast.error(tr.quizAdmin.deleteFailed);
      // 消せなかったので、一覧を読み直して元に戻す
      queryClient.invalidateQueries({ queryKey: ['quizQuestions'] });
    },
  });

  const resetForm = () => {
    setEditingId(null);
    setFormSubjectId(null);
    setFormQuestionSet('past_exam');
    setFormQuestion('');
    setFormType('multiple_choice');
    setFormAnswer('');
    setFormChoices(['', '', '', '']);
    setCorrectChoiceIndex(null);
    setFormExplanation('');
    setFormImageUrls([]);
    setFormImageFiles([]);
  };

  const handleEditClick = (q: QuizQuestion) => {
    setEditingId(q.id);
    setFormSubjectId(q.subject_id.toString());
    setFormQuestionSet(q.question_set);
    setFormQuestion(q.question);
    setFormType(q.question_type);
    setFormExplanation(q.explanation ?? '');
    setFormImageUrls(q.image_urls ?? []);
    setFormImageFiles([]);
    if (q.question_type === 'multiple_choice' && q.choices) {
      setFormChoices(q.choices);
      const idx = q.choices.findIndex(c => c === q.answer);
      setCorrectChoiceIndex(idx >= 0 ? idx : null);
      setFormAnswer('');
    } else {
      setFormAnswer(q.answer);
      setFormChoices(['', '', '', '']);
      setCorrectChoiceIndex(null);
    }
  };

  // 確認のダイアログは出さず、消したあと数秒「元に戻す」を出す（押されなければ本当に消す）
  const handleDeleteQuestion = (id: number) => {
    deleteWithUndo({
      message: tr.quizAdmin.deleted,
      undoLabel: tr.common.undo,
      hide: () => queryClient.setQueriesData<{ id: number }[]>({ queryKey: ['quizQuestions'] }, (old) => old?.filter((q) => q.id !== id)),
      restore: () => queryClient.invalidateQueries({ queryKey: ['quizQuestions'] }),
      commit: () => deleteMutation.mutate(id),
    });
  };

  const handleChoiceTextChange = (index: number, value: string) => {
    setFormChoices(prev => prev.map((c, i) => (i === index ? value : c)));
  };

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formSubjectId || !formQuestion) return;

    if (formType === 'multiple_choice' && (formChoices.some(c => !c.trim()) || correctChoiceIndex === null)) {
      toast.error(tr.quizAdmin.needChoices);
      return;
    }
    if (formType !== 'multiple_choice' && !formAnswer) return;
    if (formType === 'fill_blank' && !/[_＿]{3,}/.test(formQuestion)) {
      toast.error(tr.quizAdmin.needBlank);
      return;
    }

    let imageUrls = formImageUrls;
    if (formImageFiles.length > 0) {
      setIsUploadingImage(true);
      try {
        const uploaded = await Promise.all(formImageFiles.map(async (file) => {
          const ext = file.name.split('.').pop();
          const path = `quiz/${crypto.randomUUID()}.${ext}`;
          const { error: uploadError } = await supabase.storage.from('images').upload(path, file);
          if (uploadError) throw uploadError;
          return supabase.storage.from('images').getPublicUrl(path).data.publicUrl;
        }));
        imageUrls = [...imageUrls, ...uploaded];
      } catch (err) {
        console.error('Error uploading image:', err);
        toast.error(tr.quizAdmin.uploadFailed);
        setIsUploadingImage(false);
        return;
      }
      setIsUploadingImage(false);
    }

    let data: Record<string, unknown>;
    if (formType === 'multiple_choice') {
      data = {
        subject_id: parseInt(formSubjectId, 10),
        question_set: formQuestionSet,
        question: formQuestion,
        question_type: 'multiple_choice',
        choices: formChoices,
        answer: formChoices[correctChoiceIndex as number],
        explanation: formExplanation || null,
        image_urls: imageUrls.length > 0 ? imageUrls : null,
      };
    } else {
      data = {
        subject_id: parseInt(formSubjectId, 10),
        question_set: formQuestionSet,
        question: formQuestion,
        question_type: formType,
        choices: null,
        answer: formAnswer,
        explanation: formExplanation || null,
        image_urls: imageUrls.length > 0 ? imageUrls : null,
      };
    }

    if (editingId) {
      upsertMutation.mutate({ isEdit: true, id: editingId, data });
    } else {
      upsertMutation.mutate({ isEdit: false, data: { ...data, created_by: currentUser?.id ?? null } });
    }
  };

  // --- 出題セッション操作 ---
  const startSession = (key: string) => {
    const questions = shuffle(questionsByDeck[key] ?? []);
    setSelectedDeckKey(key);
    setSessionQuestions(questions);
    setCurrentIndex(0);
    setIsAnswerRevealed(false);
    setSelectedChoiceIndex(null);
    setFrAnswered(null);
    setFbInput('');
    setResults([]);
    setView('session');
  };

  const restartSession = () => {
    if (selectedDeckKey === null) return;
    startSession(selectedDeckKey);
  };

  const backToSubjects = () => {
    setView('subjects');
    setSelectedDeckKey(null);
    setSessionQuestions([]);
    setCurrentIndex(0);
    setIsAnswerRevealed(false);
    setSelectedChoiceIndex(null);
    setFrAnswered(null);
    setFbInput('');
    setResults([]);
  };

  const markAnswer = (correct: boolean) => {
    const nextResults = [...results, correct];
    setResults(nextResults);
    if (currentIndex + 1 >= sessionQuestions.length) {
      setView('result');
    } else {
      setCurrentIndex(currentIndex + 1);
      setIsAnswerRevealed(false);
      setSelectedChoiceIndex(null);
      setFrAnswered(null);
      setFbInput('');
    }
  };

  const handleChoiceClick = (index: number) => {
    if (selectedChoiceIndex !== null) return;
    setSelectedChoiceIndex(index);
  };

  const handleFreeResponseAnswer = (correct: boolean) => {
    setFrAnswered(correct);
  };

  const handleNextQuestion = () => {
    const question = sessionQuestions[currentIndex];
    const correct = question.question_type === 'multiple_choice'
      ? question.choices?.[selectedChoiceIndex ?? -1] === question.answer
      : !!frAnswered;
    markAnswer(correct);
  };

  if (loading) return <PageSkeleton rows={3} />;

  const selectedDeck = decks.find(d => d.key === selectedDeckKey);
  const selectedSubjectName = selectedDeck
    ? tr.quiz.sessionTitle(selectedDeck.subjectName, setLabel(selectedDeck.questionSet))
    : '';
  const currentQuestion = sessionQuestions[currentIndex];
  const correctCount = results.filter(Boolean).length;

  // 科目選択の一覧（管理者モードでないとき）は、外側のカードを付けずに課題ページと同じ2列にする
  const isSubjectList = !(isAdminMode && userRole === 'admin') && view === 'subjects' && !feDeck;
  const adminToggle = (
          // 課題ページと同じく、管理者モードはひと目で分かるよう黄色
          <button
            type="button"
            onClick={() => { setIsAdminMode(prev => !prev); resetForm(); }}
            aria-pressed={isAdminMode}
            aria-label={isAdminMode ? tr.quizAdmin.exitAdmin : tr.quizAdmin.adminMode}
            title={isAdminMode ? tr.quizAdmin.exitAdmin : tr.quizAdmin.adminMode}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold transition-colors ${
              isAdminMode
                ? 'bg-amber-400 border-amber-400 text-slate-900 hover:bg-amber-300'
                : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100 dark:bg-amber-400/10 dark:border-amber-400/40 dark:text-amber-300 dark:hover:bg-amber-400/20'
            }`}
          >
            <FiTool size={13} />
            {/* Mantine の CSS が button の文字指定を上書きするため、文字は span 側で指定する */}
            <span className="text-xs font-bold">{isAdminMode ? tr.quizAdmin.exit : tr.quizAdmin.adminMode}</span>
          </button>
  );

  return (
    <div>
      <ChapterFrame
        title={tr.quiz.title}
        bare={isSubjectList}
        meta={isAdminMode
          ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-slate-900 text-xs font-bold"><FiTool size={12} />{tr.quizAdmin.adminMode}</span>
          : isSubjectList ? <span>{tr.quiz.deckCountPre}<span className="font-bold text-fg">{decks.length + feDecks.length}</span></span> : undefined}
        actions={userRole === 'admin' && adminToggle}
      >
        <div className="w-full flex flex-col gap-6">

          {isAdminMode && userRole === 'admin' ? (
            <div className="flex flex-col gap-6">
              {/* 写真から問題を作る（AI が下書きを作り、確かめてから保存） */}
              {!editingId && (
                <Suspense fallback={null}>
                  <QuizFromPhotos
                    subjects={subject}
                    userId={currentUser?.id ?? null}
                    onSaved={() => queryClient.invalidateQueries({ queryKey: ['quizQuestions'] })}
                  />
                </Suspense>
              )}
              {/* 問題追加・編集フォーム */}
              <div className={`bg-surface-2/50 p-5 rounded-xl transition-all duration-300 ring-accent border border-line ${editingId ? 'ring-2 shadow-lg' : ''}`}>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-bold text-md text-fg flex items-center gap-2">
                    {editingId ? <><FiEdit2 className="text-accent" /> {tr.quizAdmin.editTitle}</> : <><FiPlus className="text-fg-muted" /> {tr.quizAdmin.addTitle}</>}
                  </h3>
                  {editingId && <Button size="xs" variant="subtle" color="gray" onClick={resetForm} leftSection={<FiX />}>{tr.quizAdmin.cancel}</Button>}
                </div>
                <form onSubmit={handleSubmitQuestion} className="space-y-3">
                  <Select
                    label={tr.quizAdmin.subject}
                    placeholder={tr.quizAdmin.pickSubject}
                    data={subject.map(s => ({ value: s.id.toString(), label: s.name }))}
                    value={formSubjectId}
                    onChange={setFormSubjectId}
                    searchable
                    nothingFoundMessage={tr.quizAdmin.noSubject}
                    required
                  />
                  <div>
                    <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.questionSet}</label>
                    <SegmentedControl
                      fullWidth
                      color="brand"
                      value={formQuestionSet}
                      onChange={(value) => setFormQuestionSet(value as QuestionSet)}
                      data={[
                        { label: setLabel('past_exam'), value: 'past_exam' },
                        { label: setLabel('predicted'), value: 'predicted' },
                      ]}
                    />
                  </div>
                  <Textarea label={tr.quizAdmin.question} placeholder={tr.quizAdmin.questionPlaceholder} value={formQuestion} onChange={(e) => setFormQuestion(e.currentTarget.value)} autosize minRows={2} required />

                  <div>
                    <FileInput
                      label={tr.quizAdmin.images}
                      placeholder={tr.quizAdmin.pickImages}
                      accept="image/*"
                      multiple
                      value={formImageFiles}
                      onChange={(files) => setFormImageFiles(files ?? [])}
                      clearable
                      leftSection={<FiImage size={16} />}
                    />
                    {(formImageUrls.length > 0 || formImageFiles.length > 0) && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {formImageUrls.map((url, i) => (
                          <div key={`existing-${i}`} className="relative inline-block">
                            <img src={url} alt={tr.quizAdmin.preview} className="max-h-32 rounded-lg border border-line object-contain" />
                            <button
                              type="button"
                              onClick={() => setFormImageUrls(prev => prev.filter((_, idx) => idx !== i))}
                              className="absolute -top-2 -right-2 bg-surface-2 border border-line rounded-full p-1 text-fg-muted hover:text-down hover:border-down transition-colors"
                              aria-label={tr.quizAdmin.removeImage}
                            >
                              <FiX size={14} />
                            </button>
                          </div>
                        ))}
                        {formImageFiles.map((file, i) => (
                          <div key={`new-${i}`} className="relative inline-block">
                            <img src={URL.createObjectURL(file)} alt={tr.quizAdmin.preview} className="max-h-32 rounded-lg border border-line object-contain" />
                            <button
                              type="button"
                              onClick={() => setFormImageFiles(prev => prev.filter((_, idx) => idx !== i))}
                              className="absolute -top-2 -right-2 bg-surface-2 border border-line rounded-full p-1 text-fg-muted hover:text-down hover:border-down transition-colors"
                              aria-label={tr.quizAdmin.removeImage}
                            >
                              <FiX size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.format}</label>
                    <SegmentedControl
                      fullWidth
                      color="brand"
                      value={formType}
                      onChange={(value) => setFormType(value as QuestionType)}
                      data={[
                        { label: tr.quizAdmin.types.multiple_choice, value: 'multiple_choice' },
                        { label: tr.quizAdmin.types.fill_blank, value: 'fill_blank' },
                        { label: tr.quizAdmin.types.free_response, value: 'free_response' },
                      ]}
                    />
                  </div>

                  {formType === 'fill_blank' ? (
                    // 穴埋め: 問題文の答えの部分に「＿＿＿」を入れる。解く人が入力した答えを自動で採点する
                    <TextInput
                      label={tr.quizAdmin.blankAnswer}
                      description={tr.quizAdmin.blankHint}
                      placeholder={tr.quizAdmin.answerPlaceholder}
                      value={formAnswer}
                      onChange={(e) => setFormAnswer(e.currentTarget.value)}
                      required
                    />
                  ) : formType === 'free_response' ? (
                    <Textarea label={tr.quizAdmin.answer} placeholder={tr.quizAdmin.answerPlaceholder} value={formAnswer} onChange={(e) => setFormAnswer(e.currentTarget.value)} autosize minRows={2} required />
                  ) : (
                    <Radio.Group
                      label={tr.quizAdmin.choices}
                      color="brand"
                      value={correctChoiceIndex !== null ? correctChoiceIndex.toString() : ''}
                      onChange={(value) => setCorrectChoiceIndex(parseInt(value, 10))}
                    >
                      <div className="flex flex-col gap-2 mt-2">
                        {formChoices.map((choice, i) => (
                          <div key={i} className="flex items-center gap-2">
                            <Radio value={i.toString()} />
                            <TextInput
                              className="flex-1"
                              placeholder={tr.quizAdmin.choiceN(i + 1)}
                              value={choice}
                              onChange={(e) => handleChoiceTextChange(i, e.currentTarget.value)}
                              required
                            />
                          </div>
                        ))}
                      </div>
                    </Radio.Group>
                  )}

                  <Textarea
                    label={tr.quizAdmin.explanationOpt}
                    placeholder={tr.quizAdmin.explanationPlaceholder}
                    value={formExplanation}
                    onChange={(e) => setFormExplanation(e.currentTarget.value)}
                    autosize
                    minRows={2}
                  />

                  <Group grow className="mt-2 max-w-md mx-auto">
                    <Button type="submit" color="brand" loading={isUploadingImage || upsertMutation.isPending} leftSection={editingId ? <FiEdit2 size={16} /> : <FiPlus size={16} />}>
                      {editingId ? tr.quizAdmin.update : tr.quizAdmin.add}
                    </Button>
                  </Group>
                </form>
              </div>

              {/* 既存問題一覧 */}
              <div className="flex flex-col gap-3">
                {decks.map(deck => {
                  const qs = deck.questions;
                  return (
                    <div key={deck.key} className="bg-surface-2 border border-line rounded-lg p-4">
                      <h4 className="text-sm font-bold text-accent mb-2">
                        {deck.subjectName}
                        <span className={`ml-2 text-[10px] px-1.5 py-0.5 rounded border align-middle ${QUESTION_SET_BADGE_CLASSES[deck.questionSet]}`}>
                          {setLabel(deck.questionSet)}
                        </span>
                        <span className="ml-2 text-fg-muted font-normal">{tr.quizAdmin.count(qs.length)}</span>
                      </h4>
                      <div className="flex flex-col gap-2">
                        {qs.map(q => (
                          <div key={q.id} className="flex items-start justify-between gap-3 bg-surface rounded-lg p-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded border flex-shrink-0 ${q.question_type === 'multiple_choice' ? 'bg-link/10 text-link border-link/30' : q.question_type === 'fill_blank' ? 'bg-warn-soft text-warn border-warn/30' : 'bg-accent-soft text-accent border-accent/30'}`}>
                                  {tr.quizAdmin.types[q.question_type]}
                                </span>
                                {q.image_urls && q.image_urls.length > 0 && (
                                  <span className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded border flex-shrink-0 bg-surface-3 text-fg-muted border-line">
                                    <FiImage size={10} /> {tr.quizAdmin.image}{q.image_urls.length > 1 ? ` x${q.image_urls.length}` : ''}
                                  </span>
                                )}
                              </div>
                              <p className="text-sm text-fg truncate">{q.question}</p>
                              {q.question_type === 'multiple_choice' && q.choices ? (
                                <p className="text-xs text-fg-subtle truncate">{tr.quizAdmin.choicesLine(q.choices.join(' / '), q.answer)}</p>
                              ) : (
                                <p className="text-xs text-fg-subtle truncate">{tr.quizAdmin.answerLine(q.answer)}</p>
                              )}
                            </div>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button onClick={() => handleEditClick(q)} className="p-1.5 text-fg-muted hover:text-accent hover:bg-surface-3/80 rounded transition-colors"><FiEdit2 size={14} /></button>
                              <button onClick={() => handleDeleteQuestion(q.id)} className="p-1.5 text-fg-muted hover:text-down hover:bg-surface-3/80 rounded transition-colors"><FiTrash2 size={14} /></button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {quizQuestions.length === 0 && (
                  <div className="text-center py-10 px-4 bg-surface-2 rounded-lg border border-line">
                    <FiInbox size={32} className="mx-auto text-fg-subtle mb-3" />
                    <p className="text-fg-muted text-sm">{tr.quizAdmin.empty}</p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* 基本情報技術者試験の問題集を解いているとき */}
              {feDeck && <FeSession deck={feDeck} onBack={() => setFeDeckKey(null)} />}

              {!feDeck && view === 'subjects' && (
                // 課題ページと同じく「科目ごとの小見出し＋1件ずつのカード」、広い画面では右に概要の列
                <div className={PAGE_GRID}>
                  <aside className={SIDE_WIDGET}>
                    <div className="px-4 sm:px-5 py-4 border-b border-line">
                      <p className={SIDE_TITLE}>{tr.quiz.overview}</p>
                      <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1.5 text-sm">
                        <dt className="text-fg-muted">{tr.quiz.subject}</dt>
                        <dd className="font-bold text-fg text-right">{new Set(decks.map(d => d.subjectId)).size}</dd>
                        <dt className="text-fg-muted">{tr.quiz.total}</dt>
                        <dd className="font-bold text-fg text-right">{decks.reduce((n, d) => n + d.questions.length, 0)}</dd>
                      </dl>
                    </div>
                    <p className="px-4 sm:px-5 py-4 text-sm text-fg-muted leading-relaxed">
                      {tr.quiz.overviewBody}
                    </p>
                  </aside>

                  {/* 真ん中の列: 白い 1 枚の面に、科目ごとの小見出しと問題集の行 */}
                  <div className={CENTER_PANEL}>
                    {/* 基本情報技術者試験（今日の1問・この1週間の問題）。ほかの科目と同じ形で並べる */}
                    {feDecks.length > 0 && (
                      <section className={LIST_GROUP}>
                        <h3 className={LIST_GROUP_HEADING}>
                          <span className="w-1 h-4 rounded-full bg-accent" aria-hidden="true" />
                          {tr.daily.examName}
                          <span className="text-sm font-normal text-fg-muted">{tr.quiz.sets(feDecks.length)}</span>
                        </h3>
                        <ul className="flex flex-col">
                          {feDecks.map(deck => (
                            <li key={deck.key}>
                              <button
                                onClick={() => setFeDeckKey(deck.key)}
                                className="group w-full flex items-center gap-4 px-4 sm:px-5 py-4 border-b border-line hover:bg-surface-2 transition-colors text-left"
                              >
                                <FiHelpCircle className="text-accent flex-shrink-0" size={22} />
                                <span className="flex-1 min-w-0">
                                  <span className={`inline-block text-xs px-1.5 py-0.5 rounded border ${QUESTION_SET_BADGE_CLASSES.past_exam}`}>
                                    {setLabel('past_exam')}
                                  </span>
                                  <span className="block mt-1 text-base font-bold text-fg leading-snug truncate">{deck.title}</span>
                                  <span className="block mt-0.5 text-sm text-fg-muted truncate">
                                    {tr.quiz.questions(deck.questions.length)}{deck.status && `${tr.common.sep}${deck.status}`}
                                  </span>
                                </span>
                                <span className="flex-shrink-0 inline-flex items-center gap-1 h-9 px-3 rounded-full bg-accent-soft text-accent group-hover:bg-accent-solid group-hover:text-on-accent transition-colors">
                                  <span className="pill-text text-sm font-bold">{tr.quiz.start}</span>
                                  <FiChevronRight size={16} />
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                    {decks.length === 0 ? (feDecks.length > 0 ? null : (
                      <div className="text-center py-16 px-4">
                        <FiInbox size={28} className="mx-auto text-fg-subtle mb-2" />
                        <p className="text-fg-muted text-sm">{tr.quiz.noSubjects}</p>
                      </div>
                    )) : (
                      Array.from(new Map(decks.map(d => [d.subjectId, d.subjectName])).entries()).map(([subjectId, subjectName]) => {
                        const subjectDecks = decks.filter(d => d.subjectId === subjectId);
                        return (
                          <section key={subjectId} className={LIST_GROUP}>
                            {/* まとまりの中見出し（科目） */}
                            <h3 className={LIST_GROUP_HEADING}>
                              <span className="w-1 h-4 rounded-full bg-accent" aria-hidden="true" />
                              {subjectName}
                              <span className="text-sm font-normal text-fg-muted">{tr.quiz.sets(subjectDecks.length)}</span>
                            </h3>
                            <ul className="flex flex-col">
                              {subjectDecks.map(deck => (
                                <li key={deck.key}>
                                  <button
                                    onClick={() => startSession(deck.key)}
                                    className="group w-full flex items-center gap-4 px-4 sm:px-5 py-4 border-b border-line hover:bg-surface-2 transition-colors text-left"
                                  >
                                    <FiHelpCircle className="text-accent flex-shrink-0" size={22} />
                                    <span className="flex-1 min-w-0">
                                      <span className={`inline-block text-xs px-1.5 py-0.5 rounded border ${QUESTION_SET_BADGE_CLASSES[deck.questionSet]}`}>
                                        {setLabel(deck.questionSet)}
                                      </span>
                                      <span className="block mt-1 text-base font-bold text-fg leading-snug truncate">
                                        {tr.quiz.deckTitle(subjectName, setLabel(deck.questionSet))}
                                      </span>
                                      <span className="block mt-0.5 text-sm text-fg-muted">{tr.quiz.questions(deck.questions.length)}</span>
                                    </span>
                                    <span className="flex-shrink-0 inline-flex items-center gap-1 h-9 px-3 rounded-full bg-accent-soft text-accent group-hover:bg-accent-solid group-hover:text-on-accent transition-colors">
                                      <span className="pill-text text-sm font-bold">{tr.quiz.start}</span>
                                      <FiChevronRight size={16} />
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </section>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {view === 'session' && currentQuestion && (
                <div className="flex flex-col gap-3 sm:gap-6 w-full max-w-xl mx-auto">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <button onClick={backToSubjects} className="flex items-center gap-1 min-h-6 text-xs! sm:text-sm! text-fg-muted hover:text-accent transition-colors flex-shrink-0">
                      <FiArrowLeft size={12} /> {tr.quiz.back}
                    </button>
                    <span className="text-xs sm:text-sm font-medium text-fg-muted truncate">{selectedSubjectName} ({currentIndex + 1} / {sessionQuestions.length})</span>
                  </div>

                  <div className="bg-surface-2/60 border border-line rounded-xl p-4 sm:p-6 min-h-[100px] sm:min-h-[160px] flex flex-col items-center justify-center gap-2 sm:gap-4">
                    {currentQuestion.image_urls && currentQuestion.image_urls.length > 0 && (
                      <div className={`grid gap-2 w-full ${currentQuestion.image_urls.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                        {currentQuestion.image_urls.map((url, i) => (
                          <img
                            key={i}
                            src={url}
                            alt={tr.quiz.imageAlt}
                            className="max-h-40 sm:max-h-56 w-full max-w-full rounded-lg object-contain mx-auto"
                          />
                        ))}
                      </div>
                    )}
                    <p className="w-full text-base sm:text-lg font-bold text-fg text-center whitespace-pre-wrap break-words">{currentQuestion.question}</p>
                    {currentQuestion.question_type === 'free_response' && isAnswerRevealed && (
                      <p className="w-full text-accent text-center whitespace-pre-wrap break-words animate-in fade-in duration-300">{currentQuestion.answer}</p>
                    )}
                  </div>

                  {currentQuestion.question_type === 'multiple_choice' ? (
                    <div className="flex flex-col gap-2 sm:gap-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
                        {(currentQuestion.choices ?? []).map((choice, i) => {
                          const isSelected = selectedChoiceIndex === i;
                          const isCorrectChoice = choice === currentQuestion.answer;
                          const showResult = selectedChoiceIndex !== null;
                          let stateClasses = 'border-line bg-surface-2/60 text-fg hover:border-accent';
                          if (showResult && isCorrectChoice) stateClasses = 'border-accent bg-accent-soft text-accent shadow-md';
                          else if (showResult && isSelected) stateClasses = 'border-down bg-down-soft text-down shadow-md';
                          return (
                            <button
                              key={i}
                              onClick={() => handleChoiceClick(i)}
                              disabled={showResult}
                              className={`p-4 sm:p-5 text-[13px]! sm:text-base! rounded-xl border font-medium transition-colors disabled:cursor-default flex items-center justify-between gap-2 ${stateClasses}`}
                            >
                              <span className="text-left min-w-0 break-words">{choice}</span>
                              {showResult && isCorrectChoice && (
                                <FiCheckCircle className="flex-shrink-0 animate-in zoom-in duration-300" size={18} />
                              )}
                              {showResult && isSelected && !isCorrectChoice && (
                                <FiXCircle className="flex-shrink-0 animate-in zoom-in duration-300" size={18} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                      {selectedChoiceIndex !== null && (
                        <>
                          <ResultBanner correct={currentQuestion.choices?.[selectedChoiceIndex] === currentQuestion.answer} />
                          {currentQuestion.explanation && <ExplanationBox explanation={currentQuestion.explanation} />}
                          <Button onClick={handleNextQuestion} size="md" color="brand" rightSection={<FiChevronRight size={16} />}>
                            {currentIndex + 1 >= sessionQuestions.length ? tr.quiz.seeResult : tr.quiz.next}
                          </Button>
                        </>
                      )}
                    </div>
                  ) : currentQuestion.question_type === 'fill_blank' ? (
                    // 穴埋め: 答えを入力して「答え合わせ」。表記のゆれ（大文字・小文字、全角・半角、空白・ハイフン）は気にしない
                    frAnswered === null ? (
                      <form
                        className="flex flex-col gap-2 sm:gap-3"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (fbInput.trim()) setFrAnswered(isFillBlankCorrect(fbInput, currentQuestion.answer));
                        }}
                      >
                        <TextInput
                          aria-label={tr.quiz.answer}
                          placeholder={tr.quiz.answerPlaceholder}
                          size="md"
                          value={fbInput}
                          onChange={(e) => setFbInput(e.currentTarget.value)}
                          autoFocus
                          autoComplete="off"
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          enterKeyHint="done"
                        />
                        <Group grow>
                          <Button type="button" variant="outline" color="gray" onClick={() => { setFbInput(''); setFrAnswered(false); }}>{tr.quiz.dontKnow}</Button>
                          <Button type="submit" color="brand" disabled={!fbInput.trim()}>{tr.quiz.check}</Button>
                        </Group>
                      </form>
                    ) : (
                      <div className="flex flex-col gap-2 sm:gap-4">
                        <ResultBanner correct={frAnswered} />
                        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-sm sm:text-base space-y-1">
                          {fbInput.trim() && (
                            <p className="break-words">
                              <span className="text-fg-muted">{tr.quiz.yourAnswer}</span>
                              <span className={`font-semibold ${frAnswered ? 'text-accent' : 'text-down line-through'}`}>{fbInput}</span>
                            </p>
                          )}
                          <p className="break-words">
                            <span className="text-fg-muted">{tr.quiz.correctAnswer}</span>
                            <span className="font-semibold text-accent">{acceptedAnswers(currentQuestion.answer).join('／')}</span>
                          </p>
                        </div>
                        {/* 自動の判定が厳しすぎたとき（言い換え・つづりの細かな違いなど）に、自分で正解にできる */}
                        {!frAnswered && fbInput.trim() && (
                          <button type="button" onClick={() => setFrAnswered(true)} className="self-center text-sm font-semibold text-link hover:underline">
                            {tr.quiz.markCorrect}
                          </button>
                        )}
                        {currentQuestion.explanation && <ExplanationBox explanation={currentQuestion.explanation} />}
                        <Button onClick={handleNextQuestion} size="md" color="brand" rightSection={<FiChevronRight size={16} />}>
                          {currentIndex + 1 >= sessionQuestions.length ? tr.quiz.seeResult : tr.quiz.next}
                        </Button>
                      </div>
                    )
                  ) : !isAnswerRevealed ? (
                    <Button onClick={() => setIsAnswerRevealed(true)} size="md" color="brand">{tr.quiz.reveal}</Button>
                  ) : frAnswered === null ? (
                    <Group grow>
                      <Button onClick={() => handleFreeResponseAnswer(false)} color="red" variant="outline" leftSection={<FiX size={16} />}>{tr.quiz.incorrect}</Button>
                      <Button onClick={() => handleFreeResponseAnswer(true)} color="green" leftSection={<FiCheck size={16} />}>{tr.quiz.correct}</Button>
                    </Group>
                  ) : (
                    <div className="flex flex-col gap-2 sm:gap-4">
                      <ResultBanner correct={frAnswered} />
                      {currentQuestion.explanation && <ExplanationBox explanation={currentQuestion.explanation} />}
                      <Button onClick={handleNextQuestion} size="md" color="brand" rightSection={<FiChevronRight size={16} />}>
                        {currentIndex + 1 >= sessionQuestions.length ? tr.quiz.seeResult : tr.quiz.next}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {view === 'result' && (
                <div className="flex flex-col items-center gap-6 w-full max-w-xl mx-auto text-center">
                  <FiCheckSquare className="text-accent" size={40} />
                  <h3 className="text-2xl font-bold text-fg">{tr.quiz.resultTitle(selectedSubjectName)}</h3>
                  <p className="text-3xl font-bold text-accent">{tr.quiz.score(correctCount, sessionQuestions.length)}</p>
                  <Group grow className="w-full">
                    <Button onClick={backToSubjects} variant="outline" color="gray" leftSection={<FiArrowLeft size={16} />}>{tr.quiz.back}</Button>
                    <Button onClick={restartSession} color="brand" leftSection={<FiRefreshCw size={16} />}>{tr.quiz.again}</Button>
                  </Group>
                </div>
              )}
            </>
          )}

        </div>
      </ChapterFrame>
    </div>
  );
};

export default TestPrep;
