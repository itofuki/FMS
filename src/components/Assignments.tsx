/* src/components/Assignments.tsx */

import { useSearchParams } from 'react-router-dom';
import React, { useState, useMemo, useRef, useEffect, lazy, Suspense } from 'react';
import { dbErrorText } from '../lib/dbError';
import { supabase } from '../lib/supabaseClient';
import ChapterFrame, { CENTER_PANEL, LIST_GROUP, LIST_GROUP_HEADING, PAGE_GRID, SIDE_TITLE, SIDE_WIDGET } from './ChapterFrame';
import AssignmentCalendar from './AssignmentCalendar';
import { KIND_STYLE, kindLabel, kindOf } from '../lib/assignmentKind';
import { jstYmd } from '../lib/schedule';
import { PageSkeleton } from './Skeleton';
import { FiPlus, FiTrash2, FiInbox, FiTool, FiLink, FiEdit2, FiX, FiInfo, FiRefreshCw, FiPaperclip, FiPlay, FiExternalLink, FiMoreVertical, FiAlertTriangle, FiUpload, FiCheck, FiFilter, FiChevronDown } from 'react-icons/fi';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { enUS, ja } from 'date-fns/locale';
import { TextInput, Select, Button, Group, SimpleGrid, Menu, ActionIcon } from '@mantine/core';
import { DatePickerInput, type DayProps } from '@mantine/dates';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import LocaleLink from './LocaleLink';
import 'dayjs/locale/ja';
import { toast } from 'sonner';
import DOMPurify from 'dompurify';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { useUserProfile } from '../hooks/useUserProfile';
import { useLmsEvents } from '../hooks/useLmsEvents';
import { useListKeys } from '../hooks/useListKeys';
import { useDbAssignments, useDbSubjects, useLmsStatuses } from '../hooks/useAssignmentSources';
import { withLmsToken } from '../lib/lms';
import { deleteWithUndo } from '../lib/undoableDelete';
import { assignCmidFromUrl } from '../lib/assignSubmit';
import { DEADLINE_RANGES, deadlineRangeLabel, inDeadlineRange, type DeadlineRange } from '../lib/assignments';
// 課題の提出の欄（開いたときだけ読み込む）
const SubmitPanel = lazy(() => import('./SubmitPanel'));
import {
  getDeadlineStatus, mergeAssignments, groupAssignments, assignmentGroupLabel, compareAssignments, type AssignmentGroupKey,
  type Assignment, type Subject, type LmsStatus, type UnifiedAssignment, type LmsEvent,
} from '../lib/assignments';
import { dictOf, formatDateTime as formatDateTimeIntl, formatMonthDayWeekday, useLang, useT, type Lang } from '../i18n';

/** 課題の科目の「その他」（科目なしとして保存する） */
const OTHER_SUBJECT = 'other';

interface AssignmentsProps { subject: Subject[] }

type AssignmentPayload = {
  name: string;
  deadline: string;
  subject_id: number | null;
  url: string | null;
  classification?: 'official' | 'private';
  user_id?: string;
};

// --- ヘルパー関数 ---
const formatDateTime = (isoString: string, lang: Lang = 'ja') => {
  if (!isoString) return '';
  return lang === 'en' ? formatDateTimeIntl('en', isoString) : format(new Date(isoString), "MM/dd HH:mm");
};
const today = new Date();
today.setHours(0, 0, 0, 0);


// 残り時間のタグ（掲示板の「強く買いたい」タグの位置）
const deadlineTag = (deadline: string, lang: Lang) => {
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

// お知らせの帯（左に色の線とアイコン、要点と補足、右端に操作）
const NOTICE_STYLE = {
  info: { box: 'bg-accent-soft border-accent/30', bar: 'bg-accent', icon: 'text-accent' },
  danger: { box: 'bg-down-soft border-down/30', bar: 'bg-down', icon: 'text-down' },
} as const;
const NOTICE_ACTION_CLASS = {
  info: 'inline-flex items-center justify-center h-9 px-4 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent text-sm font-bold whitespace-nowrap transition-colors',
  // 赤の塗りボタンはライト・ダークどちらでも白文字が読める red-600 で固定（ダークの --down は明るすぎるため）
  danger: 'inline-flex items-center justify-center h-9 px-4 rounded-md bg-danger-solid hover:bg-danger-solid-hover text-white text-sm font-bold whitespace-nowrap transition-colors disabled:opacity-60',
} as const;

function NoticeBar({ tone, title, description, action }: { tone: keyof typeof NOTICE_STYLE; title: string; description: string; action: React.ReactNode }) {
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

// グループの色。締切が近いほど暖かい色（危ない）、遠いほど寒い色（まだ安全）。緑は「完了」に使う
//   期限切れ = 赤、24時間以内 = 橙、1週間以内 = 黄、それ以降 = 青（余裕あり）、完了 = 緑
const GROUP_STYLE: Record<AssignmentGroupKey, { bar: string }> = {
  overdue: { bar: 'bg-group-overdue' },
  today: { bar: 'bg-group-today' },
  week: { bar: 'bg-group-week' },
  later: { bar: 'bg-group-later' },
  none: { bar: 'bg-fg-subtle' },
  done: { bar: 'bg-group-done' },
};

// 進み具合バーの並び（完了したものは除いて、まだの課題だけ）
const SUMMARY_ORDER: AssignmentGroupKey[] = ['overdue', 'today', 'week', 'later', 'none'];


// 課題の絞り込みを覚えておく場所
const FILTER_STORAGE_KEY = 'fms_assignments_filter';

/** 前回選んだ絞り込み（なければ、すべて） */
function savedDeadlineFilter(): DeadlineRange {
  try {
    const saved = localStorage.getItem(FILTER_STORAGE_KEY);
    return DEADLINE_RANGES.includes(saved as DeadlineRange) ? (saved as DeadlineRange) : 'all';
  } catch {
    return 'all';
  }
}

const Assignments: React.FC<AssignmentsProps> = ({ subject }) => {
  const queryClient = useQueryClient();
  const tr = useT();
  const lang = useLang();

  // --- ローカルステート ---
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  // 提出の欄を開いている課題（カードの下にアコーディオンで伸ばす。1 つだけ開く）
  const [openSubmitKey, setOpenSubmitKey] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const [newName, setNewName] = useState('');
  const [newDate, setNewDate] = useState<Date | null>(null);
  const [newTime, setNewTime] = useState('');
  const [newSubjectId, setNewSubjectId] = useState<string | null>(null);
  const [newUrl, setNewUrl] = useState('');
  // 追加フォームは「追加」ボタンを押したときだけ開く（掲示板の「投稿する」と同じく一覧の上）
  const [isFormOpen, setIsFormOpen] = useState(false);
  // 完了にした直後の課題を、元のグループにしばらく残す（押した結果を目で確かめられるように）
  const LINGER_MS = 1200;
  // 提出できたあと、欄を閉じるまで（「提出しました」を目で確かめられるように）
  const CLOSE_AFTER_SUBMIT_MS = 1000;
  const [lingering, setLingering] = useState<Set<string>>(() => new Set());
  const lingerTimers = useRef(new Map<string, number>());
  useEffect(() => {
    const timers = lingerTimers.current;
    return () => timers.forEach(t => window.clearTimeout(t));
  }, []);
  // 「LMS 同期：〇分前」の表示を30秒ごとに更新するための時計
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  // 完了した課題は普段は畳んでおく
  const [showDone, setShowDone] = useState(false);
  // 絞り込み（すべて / 24時間以内 / 1週間以内 / 1ヶ月以内 / 期限切れ / 完了）と、一覧 / カレンダーは URL（?due=…&view=…）に入れる。
  // 再読み込みや共有で同じ画面に戻れるようにするため。URL にない絞り込みは、前回選んだもの（この端末の中だけ）。初めてはすべて
  const [searchParams, setSearchParams] = useSearchParams();
  const dueParam = searchParams.get('due');
  const deadlineFilter: DeadlineRange = DEADLINE_RANGES.includes(dueParam as DeadlineRange)
    ? (dueParam as DeadlineRange)
    : savedDeadlineFilter();
  const setParam = (key: string, value: string, replace: boolean) =>
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set(key, value);
      return next;
    }, { replace });
  const setDeadlineFilter = (r: DeadlineRange) => {
    try { localStorage.setItem(FILTER_STORAGE_KEY, r); } catch { /* 保存できなくても絞り込みは効く */ }
    setParam('due', r, true);
  };
  // 見出しのタブ: 一覧 / カレンダー（戻るで前のタブに戻れるように、履歴に残す）。カレンダーで選んでいる日（日本時間の YYYY-MM-DD）
  const view: 'list' | 'calendar' = searchParams.get('view') === 'calendar' ? 'calendar' : 'list';
  const setView = (v: 'list' | 'calendar') => { if (v !== view) setParam('view', v, false); };
  const [calendarDay, setCalendarDay] = useState(() => jstYmd(new Date()));

  // 添付の音声ファイル再生用（tokenクエリ付きURLはRangeリクエストに対応していないため、Blobで一括取得して再生する）
  const [audioBlobUrls, setAudioBlobUrls] = useState<Record<string, string>>({});
  const [loadingAudioKeys, setLoadingAudioKeys] = useState<Set<string>>(new Set());
  const [audioErrorKeys, setAudioErrorKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      Object.values(audioBlobUrls).forEach(url => URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- React Queryによるデータ取得 ---
  const { currentUser, userRole, isLoading: isLoadingProfile } = useUserProfile();

  const { data: assignments = [], isLoading: isLoadingAssignments } = useDbAssignments();

  const {
    data: lmsEvents = [], isLoading: isLoadingLmsEvents, isFetching: isFetchingLmsEvents,
    isError: isLmsApiError, isTokenExpired, hasLmsSession, session: lmsSession, forceFullRefresh,
    dataUpdatedAt: lmsDataUpdatedAt, isPlaceholderData: isLmsPlaceholder,
  } = useLmsEvents();

  const { data: dbSubjects = [], isLoading: isLoadingDbSubjects } = useDbSubjects();
  const { data: lmsStatuses = [], isLoading: isLoadingLmsStatuses } = useLmsStatuses(currentUser?.id);

  const loading = isLoadingProfile || isLoadingAssignments || isLoadingLmsEvents || isLoadingDbSubjects || isLoadingLmsStatuses;

  // --- React Queryによるデータ更新 (Mutations) ---
  const upsertMutation = useMutation({
    mutationFn: async (payload: { isEdit: boolean, data: AssignmentPayload, id?: number }) => {
      if (payload.isEdit) {
        const { error } = await supabase.from('assignment').update(payload.data).eq('id', payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('assignment').insert(payload.data);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      resetForm();
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    },
    onError: (error) => {
      console.error('Error saving assignment:', error);
      toast.error(tr.assignments.saveFailed(dbErrorText(error)));
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from('assignment').delete().eq('id', id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      queryClient.setQueryData(['assignments'], (old: Assignment[] | undefined) => {
        if (!old) return old;
        return old.filter(a => a.id !== id);
      });
      if (editingId === id) resetForm();
    },
    onError: (error) => {
      console.error('Error deleting assignment:', error);
      toast.error(tr.assignments.deleteFailed);
    }
  });

  const toggleDbMutation = useMutation({
    mutationFn: async ({ assignmentId, newStatus, userId }: { assignmentId: number, newStatus: boolean, userId: string }) => {
      const { error } = await supabase.from('assignment_status').upsert(
        { user_id: userId, assignment_id: assignmentId, done: newStatus }, 
        { onConflict: 'user_id, assignment_id' }
      );
      if (error) throw error;
    },
    onMutate: async ({ assignmentId, newStatus }) => {
      await queryClient.cancelQueries({ queryKey: ['assignments'] });
      const previous = queryClient.getQueryData(['assignments']);
      queryClient.setQueryData(['assignments'], (old: Assignment[] | undefined) => {
        if (!old) return old;
        return old.map(assign => assign.id === assignmentId ? { ...assign, done: newStatus } : assign);
      });
      return { previous };
    },
    onError: (error, _variables, context) => {
      console.error('Error updating status:', error);
      if (context?.previous) queryClient.setQueryData(['assignments'], context.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['assignments'] });
    }
  });

  const toggleLmsMutation = useMutation({
    mutationFn: async ({ assignmentId, newStatus, userId }: { assignmentId: string, newStatus: boolean, userId: string }) => {
      const { error } = await supabase.from('lms_assignment_status').upsert(
        { user_id: userId, lms_uid: assignmentId, done: newStatus }, 
        { onConflict: 'user_id, lms_uid' }
      );
      if (error) throw error;
    },
    onMutate: async ({ assignmentId, newStatus }) => {
      await queryClient.cancelQueries({ queryKey: ['lmsStatuses', currentUser?.id] });
      const previous = queryClient.getQueryData(['lmsStatuses', currentUser?.id]);
      queryClient.setQueryData(['lmsStatuses', currentUser?.id], (old: LmsStatus[] | undefined) => {
        if (!old) return [{ lms_uid: assignmentId, done: newStatus }];
        const existing = old.find(s => s.lms_uid === assignmentId);
        if (existing) return old.map(s => s.lms_uid === assignmentId ? { ...s, done: newStatus } : s);
        return [...old, { lms_uid: assignmentId, done: newStatus }];
      });
      return { previous };
    },
    onError: (error, _variables, context) => {
      console.error('Error updating LMS status:', error);
      toast.error(tr.assignments.statusFailed);
      if (context?.previous) queryClient.setQueryData(['lmsStatuses', currentUser?.id], context.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['lmsStatuses', currentUser?.id] });
    }
  });

  // --- イベントハンドラー ---
  const getDayProps = (dateString: string): Partial<DayProps> => {
    const [year, month, day] = dateString.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    const styles: React.CSSProperties = {};
    if (date.getDay() === 6) { styles.color = 'var(--link)'; }
    if (date.getTime() === today.getTime()) {
      styles.outline = '2px solid var(--accent)';
      styles.outlineOffset = '-2px';
    }
    return { style: styles };
  };

  const handleDateChange = (value: Date | string | null) => {
    if (!value) {
      setNewDate(null);
      return;
    }
    setNewDate(new Date(value));
  };

  const resetForm = () => {
    setIsFormOpen(false);
    setEditingId(null);
    setNewName('');
    setNewDate(null);
    setNewTime('');
    setNewSubjectId(null);
    setNewUrl('');
  };

  const handleEditClick = (assign: UnifiedAssignment) => {
    if (assign.isLms) return; 
    setEditingId(assign.id as number);
    setNewName(assign.name);
    setNewUrl(assign.url || '');
    const matchedSubject = subject.find(s => s.name === assign.subject_name);
    setNewSubjectId(matchedSubject ? matchedSubject.id.toString() : null);
    const dateObj = new Date(assign.deadline);
    setNewDate(dateObj);
    setNewTime(format(dateObj, 'HH:mm'));
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  };

  const handleAddOrUpdateAssignment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !newName || !newDate) return;
    const datePart = format(newDate, 'yyyy-MM-dd');
    const timePart = newTime || '23:59';
    const deadlineForSupabase = new Date(`${datePart}T${timePart}:00`).toISOString();
    const isOfficial = isAdminMode && userRole === 'admin';
    
    if (editingId) {
      const updatePayload: AssignmentPayload = {
        name: newName,
        deadline: deadlineForSupabase,
        subject_id: newSubjectId ? parseInt(newSubjectId, 10) : null,
        url: newUrl || null,
      };
      upsertMutation.mutate({ isEdit: true, id: editingId, data: updatePayload });
    } else {
      const newAssignment: AssignmentPayload = {
        name: newName,
        deadline: deadlineForSupabase,
        subject_id: newSubjectId ? parseInt(newSubjectId, 10) : null,
        classification: isOfficial ? 'official' : 'private',
        user_id: currentUser.id,
        url: newUrl || null,
      };
      upsertMutation.mutate({ isEdit: false, data: newAssignment });
    }
  };
  
  const handleToggleDone = (assignmentId: number | string, currentStatus: boolean, isLms: boolean) => {
    if (!currentUser) return;
    const newStatus = !currentStatus;
    if (isLms) {
      toggleLmsMutation.mutate({ assignmentId: assignmentId as string, newStatus, userId: currentUser.id });
    } else {
      toggleDbMutation.mutate({ assignmentId: assignmentId as number, newStatus, userId: currentUser.id });
    }
  };

  const stopLingering = (key: string) => {
    const t = lingerTimers.current.get(key);
    if (t) window.clearTimeout(t);
    lingerTimers.current.delete(key);
    setLingering(prev => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  const handleCheck = (assignment: UnifiedAssignment) => {
    const key = String(assignment.id);
    const title = assignment.name.replace(/[「」]|の提出期限/g, '');
    const isDone = assignment.done || lingering.has(key);
    if (!isDone) {
      handleToggleDone(assignment.id, false, assignment.isLms);
      setLingering(prev => new Set(prev).add(key));
      lingerTimers.current.set(key, window.setTimeout(() => stopLingering(key), LINGER_MS));
      toast.success(tr.assignments.markedDone(title), {
        duration: 5000,
        action: {
          label: tr.assignments.undo,
          onClick: () => { stopLingering(key); handleToggleDone(assignment.id, true, assignment.isLms); },
        },
      });
    } else {
      stopLingering(key);
      handleToggleDone(assignment.id, true, assignment.isLms);
      toast(tr.assignments.markedPending(title));
    }
  };

  // FMS から提出できたとき: 通知を出し、すぐ✓にする。1 秒ほどで欄を閉じ、完了チェックと同じく少し残してから完了へ移す
  const handleSubmitted = (assignment: UnifiedAssignment) => {
    const key = String(assignment.id);
    toast.success(tr.assignments.submitted(assignment.name.replace(/[「」]|の提出期限/g, "")));
    queryClient.setQueriesData<LmsEvent[]>({ queryKey: ['lmsEvents'] }, old =>
      old?.map(e => (e.uid === key ? { ...e, submissionStatus: 'submitted' } : e)));
    setLingering(prev => new Set(prev).add(key));
    const old = lingerTimers.current.get(key);
    if (old) window.clearTimeout(old);
    window.setTimeout(() => setOpenSubmitKey(k => (k === key ? null : k)), CLOSE_AFTER_SUBMIT_MS);
    lingerTimers.current.set(key, window.setTimeout(() => {
      stopLingering(key);
      // LMS の課題一覧（提出の状態）を取り直す
      queryClient.invalidateQueries({ queryKey: ['lmsEvents'] });
    }, CLOSE_AFTER_SUBMIT_MS + LINGER_MS));
  };

  const handleForceRefreshLms = forceFullRefresh;

  // 添付ファイルのURLにはトークンを保存していないため、開く直前に付与する
  const attachmentUrl = (url: string) => (lmsSession ? withLmsToken(url, lmsSession.token) : url);

  const isAudioFile = (filename: string) => /\.(mp3|wav|m4a|aac|ogg|oga|flac|wma)$/i.test(filename);

  const handlePlayAudio = async (key: string, url: string) => {
    if (audioBlobUrls[key] || loadingAudioKeys.has(key)) return;
    setAudioErrorKeys(prev => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setLoadingAudioKeys(prev => new Set(prev).add(key));
    try {
      // token付きURLへの直接再生はMoodle側がRangeリクエストに対応しておらず途中で止まるため、
      // 一旦Blobとして丸ごと取得してからaudio要素に渡す
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      setAudioBlobUrls(prev => ({ ...prev, [key]: blobUrl }));
    } catch (err) {
      console.error('音声の読み込みに失敗しました:', err);
      setAudioErrorKeys(prev => new Set(prev).add(key));
    } finally {
      setLoadingAudioKeys(prev => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  // 確認のダイアログは出さず、消したあと数秒「元に戻す」を出す（押されなければ本当に消す）
  const handleDeleteAssignment = (id: number | string, isLms: boolean, title: string) => {
    if (isLms) return;
    deleteWithUndo({
      message: tr.assignments.deleted(title),
      undoLabel: tr.common.undo,
      hide: () => {
        if (editingId === id) resetForm();
        queryClient.setQueryData(['assignments'], (old: Assignment[] | undefined) => old?.filter(a => a.id !== id));
      },
      // まだ DB からは消していないので、読み直せば戻る
      restore: () => queryClient.invalidateQueries({ queryKey: ['assignments'] }),
      commit: () => deleteMutation.mutateAsync(id as number).catch(() => queryClient.invalidateQueries({ queryKey: ['assignments'] })),
    });
  };

  const unifiedAssignments = useMemo(() => mergeAssignments({
    assignments,
    lmsEvents,
    dbSubjects,
    subjects: subject,
    lmsStatuses,
    officialOnly: isAdminMode && userRole === 'admin',
  }), [assignments, lmsEvents, dbSubjects, subject, isAdminMode, userRole, lmsStatuses]);
  // 自分で追加した課題の名前（新しい順・重ならないように）。追加するときの候補に出す
  const nameHistory = useMemo(() => {
    const own = unifiedAssignments
      .filter(a => !a.isLms)
      .sort((a, b) => b.deadline.localeCompare(a.deadline))
      .map(a => a.name.trim())
      .filter(Boolean);
    return [...new Set(own)].slice(0, 20);
  }, [unifiedAssignments]);

  // 一覧のキー操作：j / k で移る、Enter で開く、x で完了、n で追加（入力中は効かない）
  // 読み込み中は追加の欄の関数がまだないので、n を効かせない
  useListKeys({ onNew: loading ? undefined : () => openNewFormForView() });

  if (loading) return <PageSkeleton rows={4} />;

  const isOfficialMode = isAdminMode && userRole === 'admin';
  const cleanTitle = (title: string) => title.replace(/[「」]|の提出期限/g, '');
  const pendingCount = unifiedAssignments.filter(a => !a.done).length;
  const groups = groupAssignments(unifiedAssignments);
  // 一覧の表示用: 完了にした直後の課題は、しばらく元のグループに残す
  // （未完了として並べ直すので、残している間は元の位置のまま動かない）
  const displayGroups = lingering.size === 0 ? groups : groupAssignments(
    unifiedAssignments
      .map(a => (lingering.has(String(a.id)) ? { ...a, done: false } : a))
      .sort(compareAssignments),
  );
  // 進み具合は絞り込みに合わせる（いま選んでいる締切の範囲に入る課題だけで数える）
  const groupCounts = Object.fromEntries(
    (['overdue', 'today', 'week', 'later', 'none', 'done'] as AssignmentGroupKey[]).map(k => [
      k, groups.find(g => g.key === k)?.items.filter(a => inDeadlineRange(a, deadlineFilter, nowTick)).length ?? 0,
    ]),
  ) as Record<AssignmentGroupKey, number>;
  const pendingTotal = SUMMARY_ORDER.reduce((n, k) => n + groupCounts[k], 0);
  // 進み具合に出す区分（「完了」で絞り込んだときは、完了した件数を出す）
  const summaryDone = deadlineFilter === 'done';
  const summaryKeys: AssignmentGroupKey[] = summaryDone ? ['done'] : SUMMARY_ORDER;
  const summaryTotal = summaryDone ? groupCounts.done : pendingTotal;
  const summaryLabel = summaryDone ? tr.assignments.done : tr.assignments.pending;
  const summaryBar = (key: AssignmentGroupKey) => GROUP_STYLE[key].bar;
  // 絞り込んだ一覧（区切りはそのまま、範囲に入る課題だけ残す）
  const rangeCounts = Object.fromEntries(
    DEADLINE_RANGES.map(r => [r, unifiedAssignments.filter(a => inDeadlineRange(a, r, nowTick)).length]),
  ) as Record<DeadlineRange, number>;
  const filteredGroups = displayGroups
    .map(g => ({ ...g, items: g.items.filter(a => inDeadlineRange(a, deadlineFilter, nowTick)) }))
    .filter(g => g.items.length > 0);
  const showForm = isFormOpen || editingId !== null;
  // LMS を最後に取得できた時刻（「2分前」のように表示。キャッシュ表示中はまだ取得していない）
  const lmsSyncedLabel = !lmsDataUpdatedAt || isLmsPlaceholder
    ? (isFetchingLmsEvents ? tr.assignments.fetching : tr.assignments.notFetched)
    : nowTick - lmsDataUpdatedAt < 60_000
      ? tr.assignments.justNow
      : formatDistanceToNowStrict(lmsDataUpdatedAt, { locale: lang === 'en' ? enUS : ja, addSuffix: true });

  /**
   * 課題1件（掲示板のコメントの構成をコンパクトにしたもの。アイコンは置かない）
   *   左: 丸い完了チェック（ToDo の定番の形）
   *   中央 1行目: 科目名・種別・締切・残り時間 ／ 2行目: 課題名（リンクなら押すと開く） ／ 3行目: 説明・添付
   *   右端: 「⋯」メニュー（編集・削除）。チェックと「⋯」はどちらもカードの上下中央
   */
  const renderRow = (assignment: UnifiedAssignment) => {
    const key = String(assignment.id);
    const isLingering = lingering.has(key);
    // 表示上の完了状態（残している間も完了として見せる）
    const isDone = assignment.done || isLingering;
    const canDelete = !assignment.isLms && (isOfficialMode || (assignment.classification === 'private' && assignment.user_id === currentUser?.id));
    // 科目が分からない（科目に「その他」を選んだ課題・時間割にないコースの課題など）ときは「その他」
    const subjectName = assignment.subject_name || tr.assignments.other;
    const title = cleanTitle(assignment.name);
    const hasAttachments = assignment.isLms && !!assignment.attachments?.length;
    // LMS の課題（ファイルで出すもの）なら、FMS から提出できる
    const submitCmid = assignment.isLms && !isAdminMode ? assignCmidFromUrl(assignment.url) : null;
    const tag = isDone || assignment.noDeadline ? null : deadlineTag(assignment.deadline, lang);
    const titleClass = `text-base font-bold leading-snug break-words ${isDone ? 'text-fg-subtle line-through' : 'text-fg'}`;

    // 左の丸いチェック（ToDo の定番の形）。見た目は 24px、押せる範囲は 44px 四方
    // LMS で提出済みの課題は、提出の状態で完了になっている（チェックを外しても未完了には戻らない）ので押せなくする
    const lockedDone = assignment.isLms && assignment.submissionStatus === 'submitted';
    const doneCheck = (
      <button
        type="button"
        onClick={() => handleCheck(assignment)}
        data-row-toggle
        disabled={lockedDone}
        aria-pressed={isDone}
        aria-label={lockedDone ? tr.assignments.lmsSubmittedAria(title) : isDone ? tr.assignments.markPendingAria(title) : tr.assignments.markDoneAria(title)}
        title={lockedDone ? tr.assignments.lmsSubmitted : isDone ? tr.assignments.markPending : tr.assignments.markDone}
        className="group/check flex-shrink-0 -m-2.5 p-2.5 rounded-full disabled:cursor-default"
      >
        {/* 押した瞬間: 緑に塗られて一度ふくらみ、チェックの線が描かれる */}
        <motion.span
          key={isDone ? 'on' : 'off'}
          initial={isDone ? { scale: 0.6 } : false}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 520, damping: 14 }}
          className={`flex items-center justify-center w-6 h-6 rounded-full border-2 transition-colors ${
            isDone
              ? 'bg-up border-up text-white'
              : 'border-line-strong group-hover/check:border-up group-hover/check:bg-up-soft'
          }`}
        >
          {isDone && (
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.25, delay: 0.05 }} />
            </svg>
          )}
        </motion.span>
      </button>
    );

    // 提出のボタン（完了チェックと同じ場所・同じ大きさの丸）。提出済みなら緑のチェック。押すと提出の画面
    const submitted = assignment.submissionStatus === 'submitted';
    const submitButton = submitCmid ? (
      <button
        type="button"
        onClick={() => setOpenSubmitKey((k) => (k === key ? null : key))}
        aria-expanded={openSubmitKey === key}
        aria-label={submitted ? tr.assignments.checkSubmissionAria(title) : tr.assignments.submitAria(title)}
        title={submitted ? tr.assignments.submittedTitle : tr.assignments.submit}
        // 完了チェックと同じ大きさ（見た目 24px、押せる範囲 44px 四方）。文字は付けずアイコンだけ
        className="group/submit flex-shrink-0 -m-2.5 p-2.5 rounded-full"
      >
        {/* 見た目は完了チェックとそろえる（同じ大きさ・同じ灰色の枠）。中の小さな矢印だけで提出のボタンと分かるようにする */}
        <span className={`flex items-center justify-center w-6 h-6 rounded-full border-2 transition-colors ${
          submitted ? 'bg-up border-up text-white' : 'border-line-strong text-fg-subtle group-hover/submit:border-accent group-hover/submit:text-accent group-hover/submit:bg-accent-soft'
        }`}>
          {submitted ? <FiCheck size={14} strokeWidth={3.5} aria-hidden="true" /> : <FiUpload size={11} strokeWidth={2.5} aria-hidden="true" />}
        </span>
      </button>
    ) : null;

    const moreMenu = canDelete ? (
      <Menu position="bottom-end" withinPortal shadow="md" width={140}>
        <Menu.Target>
          <ActionIcon variant="subtle" color="gray" size="lg" radius="xl" aria-label={tr.assignments.moreActions}>
            <FiMoreVertical size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<FiEdit2 size={14} />} onClick={() => handleEditClick(assignment)}>{tr.assignments.edit}</Menu.Item>
          <Menu.Item color="red" leftSection={<FiTrash2 size={14} />} onClick={() => handleDeleteAssignment(assignment.id, assignment.isLms, title)}>{tr.assignments.delete}</Menu.Item>
        </Menu.Dropdown>
      </Menu>
    ) : null;

    return (
      <motion.li
        key={key}
        // j / k で移れるように（useListKeys）
        data-list-row
        tabIndex={-1}
        layout="position"
        exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.25 } }}
        transition={{ layout: { duration: 0.3, ease: 'easeOut' } }}
        // X のタイムラインと同じく、箱で囲まずに区切り線で並べる（編集中・チェック直後だけ色を付ける）
        className={`relative px-4 sm:px-5 py-4 border-b border-line transition-colors duration-300 ${
          editingId === assignment.id ? 'bg-accent-soft'
          : isLingering ? 'bg-up-soft'
          // 提出の欄を開いている間は、カード全体を少し色付けして、欄がカードの一部だと分かるようにする
          : openSubmitKey === key ? 'bg-surface-2'
          : 'hover:bg-surface-2'
        }`}
      >

        {/* 課題の行（左の丸と中身）。提出の欄はこの行の下に伸びるので、開いても丸の位置は動かない */}
        <div className="flex items-start gap-3.5">
        {/* 左（行の上下中央）: FMS から提出できる LMS の課題は提出のボタン（提出済みが完了）、ほかは完了チェック */}
        <div className="self-center">{submitCmid ? submitButton : doneCheck}</div>

        <div className={`flex-1 min-w-0 transition-opacity duration-300 ${isDone && openSubmitKey !== key ? 'opacity-70' : ''}`}>
          {/* 1行目: 科目・種別・締切・残り時間 */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
            {/* 科目名の色で課題の種類（公式＝青緑、個人＝紫） */}
            <span className={`font-semibold truncate max-w-[60%] ${KIND_STYLE[kindOf(assignment)].text}`} title={kindLabel(kindOf(assignment), lang)}>{subjectName}</span>
            {assignment.submissionStatus === 'draft' && (
              <span className="text-xs px-1.5 rounded bg-accent-soft text-accent font-semibold">{tr.assignments.draft}</span>
            )}
            <span className="text-fg-muted whitespace-nowrap">{assignment.noDeadline ? tr.assignments.noDeadline : tr.assignments.deadline(formatDateTime(assignment.deadline, lang))}</span>
            {/* 残り時間は 1 行目の右端に */}
            {tag && (
              <span className={`ml-auto inline-flex items-center gap-1 h-5 px-2 rounded-full border text-xs font-bold whitespace-nowrap ${tag.className}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${tag.dot}`} aria-hidden="true" />
                <span className="pill-text">{tag.label}</span>
              </span>
            )}
          </div>

          {/* 2行目: 課題名（リンクがあれば押すと開く）と、右端に「⋮」（自分で足した課題・公式課題の編集・削除）。
              「⋮」を 1 行目の右に置くと、その分だけ「あと ○ 日」が左にずれるので、課題名の行に置く */}
          <div className="mt-2 flex items-start gap-2">
            {assignment.url ? (
              <a
                href={assignment.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-w-0 inline-flex items-start gap-1.5 hover:text-link hover:underline ${titleClass}`}
              >
                <span className="line-clamp-2">{title}</span>
                <FiExternalLink size={14} className="mt-1.5 flex-shrink-0 text-fg-subtle" aria-label={tr.assignments.newTab} />
              </a>
            ) : (
              <p className={`min-w-0 line-clamp-2 ${titleClass}`}>{title}</p>
            )}
            {moreMenu && <div className="ml-auto -my-1.5 -mr-2 flex-shrink-0">{moreMenu}</div>}
          </div>

          {/* 3行目: 説明（1行）と添付 */}
          {((assignment.isLms && assignment.description) || hasAttachments) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
              {assignment.isLms && assignment.description && (
                <div
                  className="min-w-0 flex-1 basis-60 text-sm leading-relaxed line-clamp-2 text-fg-muted"
                  dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(assignment.description) }}
                />
              )}
              {hasAttachments && assignment.attachments!.map((file, i) => {
                const key = `${assignment.id}_${i}`;
                const chip = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border max-w-[240px] transition-colors';
                if (isAudioFile(file.filename)) {
                  if (audioBlobUrls[key]) {
                    return <audio key={key} controls autoPlay src={audioBlobUrls[key]} className="h-8 w-full max-w-[260px]" />;
                  }
                  const isLoading = loadingAudioKeys.has(key);
                  const isError = audioErrorKeys.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handlePlayAudio(key, attachmentUrl(file.url))}
                      disabled={isLoading}
                      title={file.filename}
                      className={`${chip} disabled:opacity-60 ${isError ? 'border-down/40 bg-down-soft text-down' : 'border-line text-fg-muted hover:text-accent hover:border-accent/50'}`}
                    >
                      <FiPlay size={11} className={`flex-shrink-0 ${isLoading ? 'animate-pulse' : ''}`} />
                      <span className="text-xs truncate">{isError ? tr.assignments.playFailed : isLoading ? tr.assignments.loading : file.filename}</span>
                    </button>
                  );
                }
                return (
                  <a
                    key={key}
                    href={attachmentUrl(file.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={file.filename}
                    className={`${chip} border-line text-fg-muted hover:text-accent hover:border-accent/50`}
                  >
                    <FiPaperclip size={11} className="flex-shrink-0" />
                    <span className="text-xs truncate">{file.filename}</span>
                  </a>
                );
              })}
            </div>
          )}
        </div>
        </div>
        {/* 提出の欄（課題の行の下に、カードの左端から横いっぱいに伸びる） */}
        <AnimatePresence initial={false}>
          {submitCmid && openSubmitKey === key && (
            <motion.div
              key="submit"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <Suspense fallback={<p className="mt-3 text-sm text-fg-muted">{tr.assignments.loading}</p>}>
                <SubmitPanel
                  cmid={submitCmid}
                  title={title}
                  url={assignment.url!}
                  // 提出したら、LMS の課題一覧（提出の状態）を取り直す
                  onSubmitted={() => handleSubmitted(assignment)}
                  onCancel={() => setOpenSubmitKey(null)}
                />
              </Suspense>
            </motion.div>
          )}
        </AnimatePresence>

      </motion.li>
    );
  };

  // LMS の状態のお知らせ（カードの外、操作行のすぐ下に1行で出す）
  const lmsNotice = isAdminMode ? null : !hasLmsSession ? (
    <NoticeBar
      tone="info"
      title={tr.assignments.noLmsTitle}
      description={tr.assignments.noLmsBody}
      action={<LocaleLink to="/login?relogin=1" className={NOTICE_ACTION_CLASS.info}>{tr.assignments.lmsLogin}</LocaleLink>}
    />
  ) : isLmsApiError ? (
    isTokenExpired ? (
      <NoticeBar
        tone="danger"
        title={tr.assignments.expiredTitle}
        description={tr.assignments.expiredBody}
        action={<LocaleLink to="/login?relogin=1" className={NOTICE_ACTION_CLASS.danger}>{tr.assignments.relogin}</LocaleLink>}
      />
    ) : (
      <NoticeBar
        tone="danger"
        title={tr.assignments.errorTitle}
        description={tr.assignments.errorBody}
        action={
          <button type="button" onClick={handleForceRefreshLms} disabled={isFetchingLmsEvents} className={NOTICE_ACTION_CLASS.danger}>
            {isFetchingLmsEvents ? tr.assignments.retrying : tr.assignments.retry}
          </button>
        }
      />
    )
  ) : null;

  // 列の見出しの右端: 管理者モードの切り替えと「追加」（スマホでは「追加」は右下の丸いボタン）
  const headerActions = (
    <>
      {/* LMS の提出状況を今すぐ更新（同期の時刻は見出しの横に出す）。エラーのときは赤い点 */}
      {hasLmsSession && (
        <button
          type="button"
          onClick={handleForceRefreshLms}
          disabled={isFetchingLmsEvents}
          title={isFetchingLmsEvents ? tr.assignments.syncing : tr.assignments.syncNow}
          aria-label={tr.assignments.syncNow}
          className="relative w-9 h-9 rounded-full flex items-center justify-center text-fg-muted hover:text-accent hover:bg-surface-3 disabled:cursor-not-allowed transition-colors"
        >
          <FiRefreshCw size={17} className={isFetchingLmsEvents ? 'animate-spin' : ''} />
          {isLmsApiError && <span className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-down ring-2 ring-surface" aria-hidden="true" />}
        </button>
      )}
      {/* 管理者モード: 切り替えると一覧と「追加」の動きが変わるので、そのすぐ隣に置く（管理者にだけ表示） */}
      {userRole === 'admin' && (
        <button
          type="button"
          onClick={() => { setIsAdminMode(prev => !prev); resetForm(); }}
          aria-pressed={isAdminMode}
          aria-label={isAdminMode ? tr.assignments.exitAdmin : tr.assignments.admin}
          title={isAdminMode ? tr.assignments.exitAdmin : tr.assignments.admin}
          className={`inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 rounded-md border text-sm font-bold transition-colors ${
            isAdminMode
              ? 'bg-highlight border-highlight text-on-highlight hover:bg-highlight-hover'
              : 'bg-highlight-soft border-highlight-line text-highlight-fg hover:bg-highlight-soft-hover'
          }`}
        >
          <FiTool size={15} />
          {/* Mantine の CSS が button の文字指定を上書きするため、文字は span 側で指定する */}
          <span className="hidden sm:inline text-sm font-bold">{isAdminMode ? tr.assignments.exit : tr.assignments.admin}</span>
        </button>
      )}
      <Button onClick={() => openNewFormForView()} leftSection={<FiPlus size={16} />} radius="xl" className="!hidden md:!inline-flex">
        {isOfficialMode ? tr.assignments.addOfficial : tr.assignments.add}
      </Button>
    </>
  );

  const openNewFormForView = () => {
    openNewForm();
    if (view === 'calendar') setNewDate(new Date(`${calendarDay}T00:00:00`));
  };

  const openNewForm = () => {
    resetForm();
    setIsFormOpen(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };

  return (
    <ChapterFrame
      title={tr.assignments.title}
      meta={isAdminMode
        ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-highlight text-on-highlight text-xs font-bold whitespace-nowrap"><FiTool size={12} />{tr.assignments.admin}</span>
        : (
          <span>
            {tr.assignments.pendingPre}<span className="font-bold text-fg">{pendingCount}</span>{tr.assignments.pendingPost}
            {/* LMS の同期の状態（右上の更新ボタンと対になる）。一覧の量を減らさないよう、右の列ではなくここに出す */}
            <span className={`ml-2 text-xs ${isLmsApiError ? 'text-down font-semibold' : 'text-fg-subtle'}`}>
              {!hasLmsSession ? tr.assignments.lmsNotConnected : isLmsApiError ? tr.assignments.lmsSyncError : tr.assignments.lmsSynced(lmsSyncedLabel)}
            </span>
          </span>
        )}
      actions={headerActions}
      tabs={[
        { key: 'list', label: tr.assignments.tabList, active: view === 'list', onSelect: () => setView('list') },
        { key: 'calendar', label: tr.assignments.tabCalendar, active: view === 'calendar', onSelect: () => setView('calendar') },
      ]}
      bare
      notice={lmsNotice}
    >
      {/* 画面が広い（xl 以上）ときは、ヤフーファイナンスの掲示板のように「左に一覧・右に補足」の2列にする。
          課題カードが横に間延びしないようにし、進み具合はスクロールしても右に残す */}
      <div className={PAGE_GRID}>
        {/* 右の列（スマホでは一覧の上）: 進み具合。一覧のときだけ（カレンダーでは日付の表を広く使う） */}
        {view === 'list' && unifiedAssignments.length > 0 && (
        <aside className={SIDE_WIDGET}>
          <div>
            {/* 進み具合（掲示板の「みんなの評価」の割合バーのように、全体の状況をひと目で） */}
              <div className="px-4 sm:px-6 xl:px-5 py-5">
                <div className="flex items-baseline justify-between gap-3 mb-3">
                  <span className={SIDE_TITLE}>{tr.assignments.progress}</span>
                  <span className="text-sm text-fg-muted">
                    {summaryLabel} <span className="text-2xl font-bold text-fg">{summaryTotal}</span>{tr.assignments.unit}
                  </span>
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-3" role="img" aria-label={tr.assignments.countOf(summaryLabel, summaryTotal)}>
                  {summaryTotal > 0 && summaryKeys.map(key => {
                    const n = groupCounts[key];
                    return n > 0 ? <div key={key} className={`${summaryBar(key)} transition-[width] duration-500 ease-out`} style={{ width: `${(n / summaryTotal) * 100}%` }} /> : null;
                  })}
                </div>
                <ul className="mt-3 flex flex-wrap xl:flex-col gap-x-5 gap-y-1.5 xl:gap-y-2 text-sm text-fg-muted">
                  {/* 絞り込みの範囲に入らない区分（0 件）は出さない */}
                  {summaryKeys.filter(key => groupCounts[key] > 0).map(key => (
                    <li key={key} className="inline-flex items-center gap-1.5">
                      <span className={`w-2.5 h-2.5 rounded-full ${summaryBar(key)}`} />
                      {assignmentGroupLabel(key, lang)}
                      <span className="font-semibold text-fg">{groupCounts[key]}</span>
                    </li>
                  ))}
                </ul>
              </div>
          </div>
        </aside>
        )}
        {/* 真ん中の列: 白い 1 枚の面 */}
        <div className={CENTER_PANEL}>
      {/* 追加・編集フォーム（一覧の上に開く） */}
      {showForm && (
        <div ref={formRef} className="p-4 sm:p-5 bg-surface-2 border-b border-line">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-bold text-sm text-fg flex items-center gap-2">
              {editingId ? <><FiEdit2 className="text-accent" /> {tr.assignments.editTitle}</> : <><FiPlus className="text-accent" /> {isOfficialMode ? tr.assignments.newOfficial : tr.assignments.newPrivate}</>}
            </h3>
            <Button size="xs" variant="subtle" color="gray" onClick={resetForm} leftSection={<FiX />}>{tr.assignments.close}</Button>
          </div>
          <form onSubmit={handleAddOrUpdateAssignment} className="space-y-2">
            {/* 開いたらすぐ名前を入れられるように。前に入れた名前を候補に出す（↓ で選んで Enter） */}
            <TextInput label={tr.assignments.name} placeholder={tr.assignments.namePlaceholder} value={newName} onChange={(e) => setNewName(e.currentTarget.value)} required data-autofocus autoFocus={!editingId} list="assignment-name-history" autoComplete="off" enterKeyHint="done" />
            <datalist id="assignment-name-history">
              {nameHistory.map(n => <option key={n} value={n} />)}
            </datalist>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              {/* 科目。授業に当てはまらない課題は「その他」（科目なしとして保存する）。最初は「その他」 */}
              <Select
                label={tr.assignments.subject}
                data={[...subject.map(s => ({ value: s.id.toString(), label: s.name })), { value: OTHER_SUBJECT, label: tr.assignments.other }]}
                value={newSubjectId ?? OTHER_SUBJECT}
                onChange={(value) => setNewSubjectId(!value || value === OTHER_SUBJECT ? null : value)}
                allowDeselect={false}
                searchable
                nothingFoundMessage={tr.assignments.noSubject}
              />
              <TextInput label={tr.assignments.url} placeholder="https://example.com" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="done" value={newUrl} onChange={(e) => setNewUrl(e.currentTarget.value)} leftSection={<FiLink size={16} />} />
            </SimpleGrid>
            <Group grow>
              <DatePickerInput label={tr.assignments.date} placeholder={tr.assignments.datePlaceholder} value={newDate} onChange={handleDateChange} locale={lang} valueFormat="YYYY/MM/DD" required firstDayOfWeek={0} getDayProps={getDayProps} />
              <TextInput label={tr.assignments.time} type="time" value={newTime} onChange={(e) => setNewTime(e.currentTarget.value)} />
            </Group>
            <div className="flex justify-end pt-2">
              <Button type="submit" color="brand" leftSection={editingId ? <FiEdit2 size={16} /> : <FiPlus size={16} />}>
                {editingId ? tr.assignments.saveEdit : (isOfficialMode ? tr.assignments.addAsOfficial : tr.assignments.addPrivate)}
              </Button>
            </div>
          </form>
        </div>
      )}

      {view === 'calendar' ? (
        // カレンダー: 月のマスに締切の点。日を押すと、その日の締切を下に一覧と同じ行で並べる
        <>
          <AssignmentCalendar items={unifiedAssignments} selected={calendarDay} onSelect={setCalendarDay} />
          {(() => {
            const dayItems = unifiedAssignments.filter(a => !a.noDeadline && jstYmd(a.deadline) === calendarDay);
            return (
              <section>
                <h3 className="flex items-center gap-2 px-4 sm:px-5 py-3 border-b border-line text-base font-bold text-fg">
                  {tr.assignments.dayDeadlines(formatMonthDayWeekday(lang, calendarDay))}
                  <span className="text-sm font-normal text-fg-muted">{tr.assignments.count(dayItems.length)}</span>
                </h3>
                {dayItems.length === 0 ? (
                  <p className="px-4 sm:px-5 py-10 text-center text-sm text-fg-muted">{tr.assignments.noneThisDay}</p>
                ) : (
                  <MotionConfig reducedMotion="user">
                    <ul className="flex flex-col">
                      <AnimatePresence initial={false}>{dayItems.map(renderRow)}</AnimatePresence>
                    </ul>
                  </MotionConfig>
                )}
              </section>
            );
          })()}
        </>
      ) : null}

      {/* 一覧: 期限の近さで小見出しを付けて区切る */}
      {view === 'calendar' ? null : unifiedAssignments.length === 0 ? (
        <div className="text-center py-16 px-4">
          <FiInbox size={28} className="mx-auto text-fg-subtle mb-2" />
          <p className="text-fg-muted text-sm">{isAdminMode ? tr.assignments.noOfficial : tr.assignments.noneSoon}</p>
        </div>
      ) : (
        <>
        {/* 締切での絞り込み（よくある「並べ替え・絞り込み」のドロップダウン。ボタンにいまの選択を出す） */}
        <div className="flex items-center gap-2 px-4 sm:px-5 py-2 border-b border-line">
          <span className="text-sm text-fg-muted tabular-nums">{tr.assignments.count(rangeCounts[deadlineFilter])}</span>
          <Menu position="bottom-end" withinPortal shadow="md" width={160}>
            <Menu.Target>
              <button
                type="button"
                aria-label={tr.assignments.filterAria(deadlineRangeLabel(deadlineFilter, lang))}
                className="ml-auto inline-flex items-center gap-1.5 h-8 pl-3 pr-2 rounded-md border border-line-strong bg-surface text-[13px] font-semibold text-fg hover:bg-surface-3 transition-colors"
              >
                <FiFilter size={13} className="text-fg-muted" />
                <span className="pill-text">{deadlineRangeLabel(deadlineFilter, lang)}</span>
                <FiChevronDown size={14} className="text-fg-muted" />
              </button>
            </Menu.Target>
            <Menu.Dropdown>
              {DEADLINE_RANGES.map(r => (
                <Menu.Item
                  key={r}
                  onClick={() => setDeadlineFilter(r)}
                  rightSection={deadlineFilter === r ? <FiCheck size={14} className="text-accent" /> : null}
                >
                  <span className={deadlineFilter === r ? 'font-semibold' : ''}>{deadlineRangeLabel(r, lang)}</span>
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </div>
        {filteredGroups.length === 0 && (
          <p className="text-center py-12 px-4 text-sm text-fg-muted">{tr.assignments.noneInRange(deadlineRangeLabel(deadlineFilter, lang))}</p>
        )}
        {filteredGroups.map(group => {
          // 絞り込んでいるときは、完了もたたまずに出す
          const collapsed = group.key === 'done' && !showDone && deadlineFilter !== 'done';
          return (
            <section key={group.key} className={LIST_GROUP}>
              {/* まとまりの中見出し（締切の近さ） */}
              <h3 className={LIST_GROUP_HEADING}>
                <span className={`w-1 h-4 rounded-full ${GROUP_STYLE[group.key].bar}`} aria-hidden="true" />
                {group.label}
                <span className="text-sm font-normal text-fg-muted">{tr.assignments.count(group.items.length)}</span>
                {group.key === 'done' && deadlineFilter !== 'done' && (
                  <button
                    type="button"
                    onClick={() => setShowDone(v => !v)}
                    className="ml-auto text-sm font-semibold text-link hover:underline"
                  >
                    {collapsed ? tr.assignments.show : tr.assignments.hide}
                  </button>
                )}
              </h3>
              {!collapsed && (
                <MotionConfig reducedMotion="user">
                  <ul className="flex flex-col">
                    <AnimatePresence initial={false}>
                      {group.items.map(renderRow)}
                    </AnimatePresence>
                  </ul>
                </MotionConfig>
              )}
            </section>
          );
        })}
        </>
      )}
        </div>
      </div>
      {/* スマホ: 右下の丸い「＋」で課題を追加（X の投稿ボタンと同じ位置） */}
      <button
        type="button"
        onClick={() => openNewFormForView()}
        aria-label={isOfficialMode ? tr.assignments.addOfficial : tr.assignments.add}
        className="md:hidden fixed right-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 w-14 h-14 rounded-full bg-accent-solid hover:bg-accent-solid-hover text-on-accent shadow-lg flex items-center justify-center"
      >
        <FiPlus size={26} />
      </button>
    </ChapterFrame>
  );
};

export default Assignments;