/* src/pages/Setting.tsx */

import { useState, useEffect, useRef } from "react";
import { supabase } from "../lib/supabaseClient";
import LocaleLink from "./LocaleLink";
import { useLocaleNavigate, useT, type Dict } from "../i18n";
import LangSwitch from "./LangSwitch";
import type { User } from "@supabase/supabase-js";
import { toast } from 'sonner';
import { Segmented, SettingRow, SettingRows, Switch } from "./ui/SettingControls";
import ChapterFrame, { CENTER_PANEL, PAGE_GRID, SIDE_TITLE, SIDE_WIDGET } from "../components/ChapterFrame";
import { PageSkeleton } from "./Skeleton";
import CalendarFeedSettings from "./CalendarFeedSettings";
import LmsCourseSettings from "./LmsCourseSettings";
import AvatarSettings from "./AvatarSettings";
import AdminCourseDefaults from "./AdminCourseDefaults";
import AdminClassExceptions from "./AdminClassExceptions";
import AttendanceLogView from "./AttendanceLogView";
import RootRoles from "./RootRoles";
import RootMenuVisibility from "./RootMenuVisibility";
import { useUserProfile } from "../hooks/useUserProfile";
import { ThemeSelector } from "./ThemeToggle";
import { useQueryClient } from "@tanstack/react-query";
import { getPushState, enablePush, disablePush, sendTestPush, sendClassTestPush, syncPushSubscription, pushErrorText, type PushState } from "../lib/push";
import { clearLmsSession, getLmsSession, purgeLegacyLmsSecrets } from "../lib/lms";
import { onSettingsSectionRequest, takeSettingsSection } from "../lib/menu";
import { useLmsIssue } from "../lib/lmsStatus";

type ClassStartAction = 'auto_open' | 'notify' | 'none';

// 文言は言語ごとの辞書の settings（deadlineOptions・classStartOptions・classStartHints・pushStates）
const DEADLINE_HOUR_VALUES = ['off', '72', '48', '24', '12', '6', '3', '1'] as const;
const CLASS_START_VALUES: ClassStartAction[] = ['notify', 'auto_open', 'none'];

// 設定のタブ。admin・root の項目は、その権限を持つ人にだけタブとして出す（普通の人にはタブ自体を出さない）。
// 名前は課題の「管理者モード」に合わせて日本語でそろえる（admin = 管理者、root = 開発者）
type SettingGroup = 'general' | 'admin' | 'root';
// 右の列の目次に並べる項目（id は各カードの id）。group = どのタブに入るか。名前は辞書の settings.sections・settings.groups
const SECTIONS: { id: keyof Dict['settings']['sections']; group: SettingGroup }[] = [
  { id: 'settings-notify', group: 'general' },
  { id: 'settings-courses', group: 'general' },
  { id: 'settings-calendar', group: 'general' },
  { id: 'settings-display', group: 'general' },
  { id: 'settings-account', group: 'general' },
  { id: 'settings-admin-defaults', group: 'admin' },
  { id: 'settings-admin-exceptions', group: 'admin' },
  { id: 'settings-root-menus', group: 'root' },
  { id: 'settings-root-roles', group: 'root' },
  { id: 'settings-root-attendlog', group: 'root' },
];


type SettingProps = {
  onSettingsSaved?: () => void;
};

export default function Setting({ onSettingsSaved }: SettingProps) {
  const navigate = useLocaleNavigate();
  const tr = useT();
  const queryClient = useQueryClient();
  const { userRole, isRoot } = useUserProfile();
  const lmsIssue = useLmsIssue();
  const isAdmin = userRole === 'admin';
  const [user, setUser] = useState<User | null>(null);
  

  
  const [classStartAction, setClassStartAction] = useState<ClassStartAction>('notify');
  const [deadlineHours, setDeadlineHours] = useState<number | null>(24);
  const [pushState, setPushState] = useState<PushState | null>(null);
  const [isPushBusy, setIsPushBusy] = useState(false);
  // 通知の設定を保存している間は、選択肢を押せないようにする
  const [savingNotify, setSavingNotify] = useState(false);

  // いま開いているタブ（通常・admin・root）と、そのタブの項目
  const [group, setGroup] = useState<SettingGroup>('general');
  const groups: SettingGroup[] = ['general', ...(isAdmin ? ['admin' as const] : []), ...(isRoot ? ['root' as const] : [])];
  const sections = SECTIONS.filter(sec => sec.group === group);
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;

  // 目次: いま画面のどの項目を見ているか
  const [activeSection, setActiveSection] = useState<string>(SECTIONS[0].id);

  // 目次を押した直後は、スクロールの途中経過で表示が揺れないよう少しの間だけ追従を止める
  const followPausedUntilRef = useRef(0);
  useEffect(() => {
    if (!user) return;
    const onScroll = () => {
      if (Date.now() < followPausedUntilRef.current) return;
      const list = sectionsRef.current;
      let current = list[0]?.id ?? '';
      for (const { id } of list) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 160) current = id;
      }
      // いちばん下まで来たら、最後の項目（短くて上まで届かないため）
      // （スクロールする領域がいちばん下まで来ているかで判断する）
      const root = document.querySelector<HTMLElement>('[data-scroll-root]');
      if (root && root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 8) current = list[list.length - 1]?.id ?? current;
      setActiveSection(current);
    };
    onScroll();
    // スクロールするのはページ全体ではなく中身の領域なので、capture で拾う
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onScroll);
    };
  }, [user, group]);


  // 自分のアイコンから来たとき: 設定が描かれたあとに、予約された項目（アカウント）までスクロールする。
  // 上の項目が後から読み込まれて高さが変わるので、最長 5 秒の間は高さが変わるたびに合わせ直す（自分でスクロールしたらやめる）。
  // ログイン中のユーザーを読み直すたびに作り直されないよう、「読み込み済みかどうか」だけで動かす
  const ready = !!user;
  useEffect(() => {
    if (!ready) return;
    let stop: (() => void) | null = null;
    const go = () => {
      const id = takeSettingsSection();
      if (!id) return;
      stop?.();
      // 項目が入っているタブに切り替えてから移る
      const target = SECTIONS.find(sec => sec.id === id);
      if (target) setGroup(target.group);
      // 中身の領域（設定が読み込み中に描き直されても入れ替わらない外側）の高さの変化を見る
      const page = document.querySelector('[data-scroll-root] main');
      if (!page) return;
      setActiveSection(id);
      const align = () => {
        followPausedUntilRef.current = Date.now() + 400;
        // 描き直しで要素が入れ替わることがあるので、毎回探し直す
        document.getElementById(id)?.scrollIntoView({ behavior: 'auto', block: 'end' });
      };
      // タブの切り替えでスクロール位置が戻されたあとに合わせる
      const first = window.setTimeout(align, 60);
      const ro = new ResizeObserver(align);
      ro.observe(page);
      const end = () => {
        ro.disconnect();
        clearTimeout(first);
        clearTimeout(limit);
        window.removeEventListener('wheel', end);
        window.removeEventListener('touchmove', end);
        window.removeEventListener('keydown', end);
        stop = null;
      };
      const limit = window.setTimeout(end, 5000);
      window.addEventListener('wheel', end, { passive: true });
      window.addEventListener('touchmove', end, { passive: true });
      window.addEventListener('keydown', end);
      stop = end;
    };
    go();
    const off = onSettingsSectionRequest(go);
    return () => { off(); stop?.(); };
  }, [ready]);

  useEffect(() => {
    const fetchAllData = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        navigate("/login");
        return;
      }

      // 学科・コース・クラスは設定画面で選ばなくなったので、通知の設定だけを読む
      const { data: profile } = await supabase
        .from('profiles')
        .select('class_start_action, deadline_reminder_hours')
        .eq('user_id', user.id)
        .maybeSingle();

      // プロフィールの行がまだない人は、画面の初期値（授業開始5分前は通知・締切は24時間前）を出す
      setClassStartAction((profile?.class_start_action as ClassStartAction | null | undefined) ?? 'notify');
      setDeadlineHours(profile ? profile.deadline_reminder_hours ?? null : 24);

      // 設定を読み込んでから user をセットし、フォームを1回で描画する
      setUser(user);
    };
    fetchAllData();
  }, [navigate]);



  useEffect(() => {
    getPushState().then(setPushState).catch(() => setPushState('unsupported'));
    // 端末で通知がオンなら、今のアカウントの通知先として登録し直す（古いアカウントの登録が残っていない場合に備えて）
    syncPushSubscription();
  }, []);

  const handleTogglePush = async () => {
    if (!user || isPushBusy) return;
    setIsPushBusy(true);
    try {
      const next = pushState === 'enabled' ? await disablePush() : await enablePush();
      setPushState(next);
      if (next === 'enabled') toast.success(tr.settings.pushOn);
      else if (next === 'denied') toast.error(tr.settings.pushDenied);
      else toast.success(tr.settings.pushOff);
    } catch (e) {
      console.error('[Push Error]', e);
      toast.error(tr.settings.pushFailed(e instanceof Error ? e.message : String(e)));
    } finally {
      setIsPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    if (!user) return;
    try {
      const { sent } = await sendTestPush(user.id);
      toast.success(tr.settings.testSent(sent));
    } catch (e) {
      toast.error(tr.settings.testFailed(await pushErrorText(e)));
    }
  };

  // 出席の受付が始まったときの通知を試す（「出席ページ」「QR を読み取る」のボタン付き）
  const handleClassTestPush = async () => {
    if (!user) return;
    try {
      const { sent } = await sendClassTestPush(user.id);
      toast.success(tr.settings.classTestSent(sent));
    } catch (e) {
      toast.error(tr.settings.sendFailed(await pushErrorText(e)));
    }
  };

  useEffect(() => {
    purgeLegacyLmsSecrets();
  }, []);


  // 通知の設定は、選んだ瞬間に保存する（保存ボタンはない）。失敗したら元の値に戻す
  const saveNotify = async (next: { classStartAction?: ClassStartAction; deadlineHours?: number | null }) => {
    if (!user) return;
    const prev = { classStartAction, deadlineHours };
    const action = next.classStartAction ?? classStartAction;
    const hours = next.deadlineHours !== undefined ? next.deadlineHours : deadlineHours;
    setClassStartAction(action);
    setDeadlineHours(hours);
    setSavingNotify(true);
    try {
      const { error } = await supabase.from("profiles").upsert({
        user_id: user.id,
        // 学科・クラスは設定画面では扱わない（時間割は LMS から作る）。以前の値は送らずにそのまま残す
        class_start_action: action,
        deadline_reminder_hours: hours,
        // 旧バージョンのクライアント向けに auto_open も同期しておく
        auto_open: action === 'auto_open',
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      // 成功したときは知らせない（選んだ表示がそのまま残ることが合図）。失敗したときだけ元に戻して知らせる
      // 「自動で開く」の切り替えなどをマイページに反映する
      onSettingsSaved?.();
    } catch (error) {
      setClassStartAction(prev.classStartAction);
      setDeadlineHours(prev.deadlineHours);
      // Supabase のエラーは Error ではなく { message, details, hint, code } の形なので、中身を取り出して見せる
      const e = error as { message?: string; details?: string; hint?: string; code?: string };
      const text = [e?.message, e?.details, e?.hint, e?.code && `(${e.code})`].filter(Boolean).join(' ') || String(error);
      toast.error(tr.settings.saveFailed(text), { duration: 15000 });
    } finally {
      setSavingNotify(false);
    }
  };

  const handleLogout = async () => {
    // ログインは LMS の ID で行うので、ログアウトしたら LMS のトークンとキャッシュも消す（共用の端末で残さないため）
    clearLmsSession();
    queryClient.clear();
    await supabase.auth.signOut();
    toast.success(tr.settings.loggedOut);
    navigate("/");
  };



  if (!user) {
    return (
      // 仮表示も列の見出しの形を持っているので、そのまま出す
      <PageSkeleton rows={4} />
    );
  }

  const scrollTo = (id: string) => {
    setActiveSection(id);
    followPausedUntilRef.current = Date.now() + 1000;
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <ChapterFrame
      title={tr.settings.title}
      bare
      tabs={groups.length > 1 ? groups.map(g => ({
        key: g,
        label: tr.settings.groups[g],
        active: group === g,
        onSelect: () => {
          if (g === group) return;
          setGroup(g);
          setActiveSection(SECTIONS.find(sec => sec.group === g)?.id ?? '');
          const root = document.querySelector<HTMLElement>('[data-scroll-root]');
          if (root) root.scrollTop = 0;
        },
      })) : undefined}
    >
      <div className={`${PAGE_GRID} animate-in fade-in duration-300`}>
        {/* 右の列（広い画面）: 項目の目次と、保存が必要な項目の説明 */}
        <aside className={`hidden lg:block ${SIDE_WIDGET}`}>
          <nav aria-label={tr.settings.tocAria} className="px-5 py-4 border-b border-line">
            <p className={SIDE_TITLE}>{tr.settings.toc}</p>
            <ul className="mt-2 space-y-1">
              {sections.map(sec => (
                <li key={sec.id}>
                  <button
                    type="button"
                    onClick={() => scrollTo(sec.id)}
                    aria-current={activeSection === sec.id ? 'location' : undefined}
                    className={`w-full text-left px-2 py-1.5 -mx-2 rounded-md transition-colors ${
                      activeSection === sec.id ? 'bg-accent-soft text-accent font-semibold' : 'text-fg hover:bg-surface-3'
                    }`}
                  >
                    <span className="text-sm">{tr.settings.sections[sec.id]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <p className="px-5 py-4 text-sm text-fg-muted leading-relaxed">
            {tr.settings.autoSave}
          </p>
        </aside>

        {/* 真ん中の列: 白い 1 枚の面に、項目を区切り線で並べる */}
        <div className={`${CENTER_PANEL} flex flex-col`}>
          {/* 通常のタブ */}
          {group === 'general' && (<>
          {/* 通知（選んだ瞬間に保存） */}
          <SettingsCard id="settings-notify" title={tr.settings.sections['settings-notify']}>
            <SettingRows>
              {/* この端末で受け取るか（その場で反映） */}
              <SettingRow
                label={tr.settings.receiveHere}
                hint={pushState && pushState !== 'enabled' && pushState !== 'disabled' ? tr.settings.pushStates[pushState] : (
                  <>
                    {tr.settings.receiveHint}
                    {/* オンのときだけ、届くかを確かめるリンクを添える */}
                    {pushState === 'enabled' && (
                      <span className="block mt-1">
                        <button type="button" onClick={handleTestPush} className="text-link font-semibold hover:underline">
                          <span className="text-[13px]">{tr.settings.sendTest}</span>
                        </button>
                        <button type="button" onClick={handleClassTestPush} className="ml-3 text-link font-semibold hover:underline">
                          <span className="text-[13px]">{tr.settings.tryClass}</span>
                        </button>
                      </span>
                    )}
                  </>
                )}
                hintTone={pushState === 'denied' || pushState === 'needs-install' ? 'warn' : 'muted'}
              >
                {(pushState === 'enabled' || pushState === 'disabled') && (
                  <Switch checked={pushState === 'enabled'} onChange={() => handleTogglePush()} label={tr.settings.receiveSwitch} disabled={isPushBusy} />
                )}
              </SettingRow>
              <SettingRow label={tr.settings.deadline} hint={tr.settings.deadlineHint} htmlFor="deadline-reminder">
                <select
                  id="deadline-reminder"
                  value={deadlineHours === null ? 'off' : String(deadlineHours)}
                  onChange={(e) => saveNotify({ deadlineHours: e.target.value === 'off' ? null : Number(e.target.value) })}
                  disabled={savingNotify}
                  className="w-32 h-9 bg-surface border border-line-strong rounded-md px-2.5 text-fg outline-none text-sm focus:border-accent transition-colors"
                >
                  {DEADLINE_HOUR_VALUES.map((v) => <option key={v} value={v}>{tr.settings.deadlineOptions[v]}</option>)}
                </select>
              </SettingRow>
              <SettingRow label={tr.settings.classStart} hint={tr.settings.classStartHints[classStartAction]} stack>
                <Segmented
                  label={tr.settings.classStart}
                  options={CLASS_START_VALUES.map((value) => ({ value, label: tr.settings.classStartOptions[value] }))}
                  value={classStartAction}
                  onChange={(val) => { if (!savingNotify) saveNotify({ classStartAction: val }); }}
                  disabled={savingNotify}
                />
              </SettingRow>
            </SettingRows>
          </SettingsCard>

          {/* 時間割。読み取れなかった曜日・時限や教室を手で入れる（その場で反映） */}
          <SettingsCard id="settings-courses" title={tr.settings.sections['settings-courses']} description={tr.settings.coursesDesc}>
            <LmsCourseSettings userId={user.id} onChanged={onSettingsSaved} />
          </SettingsCard>

          {/* カレンダー連携（その場で反映） */}
          <SettingsCard id="settings-calendar" title={tr.settings.sections['settings-calendar']} description={tr.settings.calendarDesc}>
            <CalendarFeedSettings userId={user.id} />
          </SettingsCard>

          {/* 表示（その場で反映。この端末だけ） */}
          <SettingsCard id="settings-display" title={tr.settings.sections['settings-display']}>
            <SettingRows>
              <SettingRow label={tr.settings.theme} hint={tr.settings.themeHint} stack>
                <ThemeSelector />
              </SettingRow>
              {/* 言語（日本語 ⇔ English。URL が /en に変わる） */}
              <SettingRow label={tr.settings.language} hint={tr.settings.languageHint}>
                <LangSwitch className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-line-strong text-sm font-semibold text-fg hover:bg-surface-3 transition-colors" />
              </SettingRow>
            </SettingRows>
          </SettingsCard>

          {/* アカウント */}
          <SettingsCard id="settings-account" title={tr.settings.sections['settings-account']}>
            {/* アイコン（画像を選ぶとすぐ保存） */}
            <div className="mb-4"><AvatarSettings /></div>
            <SettingRows>
              {/* LMS の名前と ID。LMS のトークンが切れていれば、ログイン画面で入れ直す案内を出す */}
              <SettingRow
                label={user.user_metadata?.full_name || `@${user.user_metadata?.lms_username ?? ''}`}
                hint={user.user_metadata?.full_name ? tr.settings.loggedInAs(user.user_metadata?.lms_username ?? '') : tr.settings.loggedIn}
              >
                {lmsIssue === 'expired' || !getLmsSession() ? (
                  <LocaleLink to="/login?relogin=1" className="inline-flex items-center h-8 px-3.5 rounded-full bg-warn-soft text-warn hover:underline">
                    <span className="pill-text text-sm font-bold">{tr.settings.lmsRelogin}</span>
                  </LocaleLink>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-up">
                    <span className="w-2 h-2 rounded-full bg-up" aria-hidden="true" />{tr.settings.lmsConnected}
                  </span>
                )}
              </SettingRow>
              <div className="py-3">
                <button onClick={handleLogout} className="h-9 px-4 -ml-4 rounded-full text-down hover:bg-down-soft transition-colors">
                  <span className="text-[15px] font-bold">{tr.settings.logout}</span>
                </button>
              </div>
            </SettingRows>
          </SettingsCard>
          </>)}

          {/* admin のタブ・root のタブ */}
          {/* 管理者だけ: コースの既定値（曜日・時限・時刻・教室）と、授業の予定（休み・休講・補講など） */}
          {isAdmin && group === 'admin' && (
            <>
            <SettingsCard id="settings-admin-defaults" title={tr.settings.sections['settings-admin-defaults']} description={tr.settings.adminDefaultsDesc}>
              <AdminCourseDefaults onChanged={onSettingsSaved} />
            </SettingsCard>
            <SettingsCard id="settings-admin-exceptions" title={tr.settings.sections['settings-admin-exceptions']} description={tr.settings.adminExceptionsDesc}>
              <AdminClassExceptions onChanged={onSettingsSaved} />
            </SettingsCard>
            </>
          )}

          {/* 開発者（root）だけ: サブメニューの表示・並び順と、権限の管理（ほかのアカウントを管理者にする・外す） */}
          {isRoot && group === 'root' && (
            <>
            <SettingsCard id="settings-root-menus" title={tr.settings.sections['settings-root-menus']} description={tr.settings.rootMenusDesc}>
              <RootMenuVisibility />
            </SettingsCard>
            <SettingsCard id="settings-root-roles" title={tr.settings.sections['settings-root-roles']} description={tr.settings.rootRolesDesc}>
              <RootRoles />
            </SettingsCard>
            <SettingsCard id="settings-root-attendlog" title={tr.settings.sections['settings-root-attendlog']} description={tr.settings.rootLogDesc}>
              <AttendanceLogView />
            </SettingsCard>
            </>
          )}

        </div>
      </div>
    </ChapterFrame>
  );
}

/** 設定の1項目（1枚のカード）。highlight は「ここを見てほしい」ときの強調 */
function SettingsCard({ id, title, description, badge, highlight = false, children }: {
  id: string;
  title: string;
  description?: string;
  badge?: React.ReactNode;
  highlight?: boolean;
  children: React.ReactNode;
}) {
  return (
    // 見出しの段: 大 = ページ名（列の見出し）、中 = この項目名、小 = 各行の名前（SettingRow）。
    // 項目どうしは太い帯で区切り、中見出しの下は少しあけて、どこからどこまでが 1 つの項目かを見せる
    <section id={id} className={`scroll-mt-16 px-4 sm:px-5 pt-6 pb-5 border-b-8 border-bg transition-colors duration-700 ${highlight ? 'bg-accent-soft/60' : ''}`}>
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-extrabold text-fg leading-tight">{title}</h2>
        {badge}
      </div>
      {description && <p className="mt-1.5 text-[13px] text-fg-muted leading-snug">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
