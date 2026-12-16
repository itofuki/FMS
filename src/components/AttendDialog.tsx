/* src/components/AttendDialog.tsx
 * FMS の中で LMS の出欠に出席を入れる（Open LMS のアプリの「出席を送信」と同じ）。
 *   - AttendForm        : パスワード（と、あれば出欠の状態）を入れて送る。時間割の行の中にそのまま出す（ボタンを押さずに入れられる）
 *   - AttendDialog      : 通知から来たときなどの、下から出る画面（中身は AttendForm）
 * 送ったあと LMS を読み直して、記録できたかを確かめる。記録できた回は端末に覚えておき「出席済み」と出す。
 * 時間割の行の中では、出席済みでも入力欄は消さない（覚え違いで入れられなくなるのを避ける）。「出席済み」と添え、青く光らせない。
 * 確かめられないときは出席ページへのリンクを出す（今までどおり LMS で入れられる）。
 */
import { normalizeTyped } from '../lib/shortcuts';
import { lazy, Suspense, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FiCamera, FiCheckCircle, FiExternalLink } from 'react-icons/fi';
import { BsQrCodeScan } from 'react-icons/bs';
import { getLmsSession } from '../lib/lms';
import { submitAttendance, type AttendanceQr, type RecordedSession } from '../lib/attendanceMark';
import { debugSubmit, isDebugAttend } from '../lib/debugAttend';
import { addAttendLog } from '../lib/attendanceLog';
import { formatAttendDone, isAttendDoneFor, parseAttendDone, type AttendDone } from '../lib/attendDone';
import { nowInJst } from '../lib/schedule';
import { useOpenAttendance, type AttendTarget } from '../hooks/useOpenAttendance';
import { useDialog } from '../hooks/useDialog';
import { useT } from '../i18n';
import { useWhatsNewNotice } from '../lib/whatsNew';
import Coachmark from './Coachmark';

/** FMS から出席を入れた回と時刻（出欠ページごと・その日だけ。中身は ../lib/attendDone.ts） */
const doneKey = (cmid: number) => `fms_attended_${cmid}`;
const todayStr = () => new Date().toLocaleDateString('sv-SE');
const nowMinutes = () => { const d = nowInJst(); return d.getHours() * 60 + d.getMinutes(); };
const readDone = (cmid: number): AttendDone | null => {
  try {
    return parseAttendDone(localStorage.getItem(doneKey(cmid)), todayStr());
  } catch {
    return null;
  }
};
const writeDone = (cmid: number, sessid: number) => {
  try { localStorage.setItem(doneKey(cmid), formatAttendDone(todayStr(), sessid, nowMinutes())); } catch { /* 覚えられなくても記録は LMS にある */ }
};

// カメラで QR・黒板のパスワードを読む画面（開いたときだけ読み込む）
const TextScanner = lazy(() => import('./TextScanner'));

function LmsLink({ url }: { url: string }) {
  const t = useT();
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold text-link hover:underline">
      {t.attend.openPage}<FiExternalLink size={13} aria-hidden="true" />
    </a>
  );
}

/**
 * 出席の入力。inline のときは時間割の行の中に 1 本の入力バーで出し、受け付けていないときは QR の読み取りだけ出す
 * （出席済みなら「出席済み」）。inline でないとき（AttendDialog）は、状態をすべて文で出す
 */
export function AttendForm({ target, inline = false, onScan, onDone, qr, accepting = false }: {
  target: AttendTarget; inline?: boolean; onScan?: () => void; onDone?: () => void;
  /** 時間割で、いまが出席の受付の時間か（LMS を読まずに、時刻だけで青く光らせる） */
  accepting?: boolean;
  /** 出欠の QR コードから来たとき: パスワードを入れておき、その回に送る（QR の回でなければ送らない） */
  qr?: AttendanceQr;
}) {
  const token = getLmsSession()?.token ?? null;
  const t = useT();
  const queryClient = useQueryClient();
  // LMS の出欠は自動では読まない（読むだけで出席が付くことがあるため）。「出席」を押したときに読む
  const open = useOpenAttendance(target);
  const [password, setPassword] = useState(qr?.password ?? '');
  // QR コードで読んだ回（その回のときだけ送る）
  const [qrSessid, setQrSessid] = useState<number | null>(qr?.sessid ?? null);
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);
  // 同じ授業が続くとき（2・3・4 限など）は出欠ページが同じなので、この時限の欄が出てから入れたときだけ「出席済み」にする
  const [done, setDone] = useState(() => !isDebugAttend() && isAttendDoneFor(readDone(target.cmid), { opensAt: target.opensAt, qrSessid: qr?.sessid }));
  const [error, setError] = useState<'password' | 'needPassword' | 'unknown' | 'closed' | 'otherSession' | null>(null);
  // 押したときに読んだら、受け付け中の回はなく、もう記録されていた回（LMS が出している状態の文字）
  const [recorded, setRecorded] = useState<RecordedSession | null>(null);
  // この画面で出席を送れた回（読み直しが終わるまでのあいだも、入力を出さない）
  const [sentSessid, setSentSessid] = useState<number | null>(() => (isDebugAttend() ? null : readDone(target.cmid)?.sessid ?? null));
  // カメラ（QR・黒板のパスワード）を開いているか
  const [readingText, setReadingText] = useState(false);
  // QR コードで出席できることを、カメラのボタンを囲んで知らせる（新しい機能のうちだけ）
  const qrNotice = useWhatsNewNotice('qrAttend');
  const [cameraEl, setCameraEl] = useState<HTMLButtonElement | null>(null);
  const coachId = useId();
  const textScanner = readingText && (
    <Suspense fallback={null}>
      <TextScanner
        onPick={(text) => { setPassword(text); setQrSessid(null); setError(null); }}
        // 出欠の QR コード: パスワードを入れて、そのまま送る（「この授業の出席を送信」を押したとき）
        onAttendQr={(q) => { setPassword(q.password); setQrSessid(q.sessid); setError(null); submit(q.password, q.sessid); }}
        onClose={() => setReadingText(false)}
      />
    </Suspense>
  );

  /** 出席を送る。expectSessid があれば（QR コードで読んだ回）、受け付け中の回がそれと同じときだけ送る */
  const submit = async (pw: string = password, expectSessid: number | null = qrSessid) => {
    const debug = isDebugAttend();
    if (!token && !debug) return;
    setSending(true);
    setError(null);
    setRecorded(null);
    // 不具合の調査用に、LMS に送ったときだけ記録する（パスワードは残さない）
    let sessid: number | null = null;
    try {
      // 押したときに、その授業の出欠だけを読む（受け付け中の回と入力画面）。
      // パスワードのない「自動で付く」回は、この読み込みで LMS が出席を付ける（本人が押したので、それでよい）
      const read = await open.refetch();
      if (read.isError) throw read.error;
      const current = read.data;
      if (current?.session && current.session.sessid === sentSessid) {
        // もう入れた回（記録したあとも LMS がボタンを残すことがある）: 送り直さず「出席済み」と出す
        setDone(true);
        return;
      }
      if (!current || !current.session) {
        if (current && !current.session && current.recorded) {
          // 受け付け中の回はなく、記録された回がある（自動で付いた・前に付けた）: LMS の状態をそのまま出す
          setRecorded(current.recorded);
        } else setError('closed');
        return;
      }
      if (current.form.needsPassword && !pw.trim()) {
        // パスワードの要る回だった（欄はもう出ている）
        setError('needPassword');
        return;
      }
      if (expectSessid !== null && !debug && current.session.sessid !== expectSessid) {
        setError('otherSession');
        return;
      }
      // 見た目を試しているときは LMS に送らない（覚えもしない）
      sessid = current.session.sessid;
      const r = debug
        ? await debugSubmit(pw.trim())
        : await submitAttendance(token!, current.session, current.form, { password: normalizeTyped(pw), status: status || undefined });
      if (!debug && 'diag' in r) {
        addAttendLog({
          at: new Date().toISOString(), course: target.name, cmid: target.cmid, sessid,
          result: r.ok ? 'ok' : r.reason, error: r.diag.sendError, diag: r.diag,
        });
      }
      if (r.ok) {
        if (!debug) writeDone(target.cmid, current.session.sessid);
        setSentSessid(current.session.sessid);
        setDone(true);
        setPassword('');
        queryClient.invalidateQueries({ queryKey: ['attendOpen', target.cmid] });
        onDone?.();
      } else setError(r.reason);
    } catch (e) {
      setError('unknown');
      if (!debug) {
        addAttendLog({
          at: new Date().toISOString(), course: target.name, cmid: target.cmid, sessid,
          result: 'error', error: e instanceof Error ? e.message : String(e), diag: null,
        });
      }
    } finally {
      setSending(false);
      // 結果にかかわらず出席率を取り直す（確かめられなかっただけで、LMS には記録されていることがある）
      if (!isDebugAttend()) queryClient.invalidateQueries({ queryKey: ['attendance'] });
    }
  };

  // 押して読んだら受け付け中だった回（同じ日に別の回が開いたときも入れられるように、「出席済み」より優先）
  const opened = open.data && 'form' in open.data && open.data.session.sessid !== sentSessid ? open.data : null;
  const isOpen = !!opened;
  // 青く光らせるか: 押して読んだら受け付け中だったとき。読む前でも、受付の時間なら光らせる
  // （押して読んだら受け付けていなかった・もう記録されていたときは光らせない）
  // 出席済みのときも光らせない（もう入れたことが、ひと目で分かるように）
  const lit = isOpen || (accepting && !done && !open.data && error !== 'closed' && !recorded);
  // まだ読んでいないときは、パスワードの欄を出しておく（要らない回でも「出席」は押せる）
  const form = opened ? opened.form : { needsPassword: true, statuses: [] as { id: string; label: string }[] };
  // 時間割の行の中: 出席の時間帯（10 分前〜授業中）は、受付前でもいつもバーを出す（元の「出席する」と同じ時間帯）。
  // 受付前は色を付けず、送ったときにまだ受け付けていなければそう出す。出席済みなら「出席済み」
  // 時間割の行の中・下から出る画面のどちらも、LMS に接続していれば入力を出す（読むのは押したとき）
  // 時間割の行の中は、出席済みでも入力欄を出したままにする（「出席済み」と添える）。下から出る画面・QR は、済んだら「出席済み」だけ
  const showForm = isOpen || ((inline || !done) && (!!token || isDebugAttend()));
  if (showForm) {
    // まだ読んでいないときは、空でも押せる（パスワードの要らない回のため。要る回なら、読んだあとで入れてもらう）
    const canSend = !isOpen || ((!form.needsPassword || password.trim() !== '') && (form.statuses.length === 0 || status !== ''));
    const onSubmit = (e: React.FormEvent) => { e.preventDefault(); if (canSend && !sending) submit(); };
    const otherSessionText = t.attend.otherSession;
    // 時間割の行の中: 1 本の入力バー。受付の時間は点滅する点と青い枠で表す（受付の前・後は灰色の点・灰色の枠）。
    // 右端にカメラ（QR・パスワード）と「出席」を置く
    if (inline) {
      return (
        <form onSubmit={onSubmit} className="mt-2">
          {form.statuses.length > 0 && (
            <fieldset className="mb-1.5 flex flex-wrap gap-1.5">
              <legend className="sr-only">{t.attend.legend}</legend>
              {form.statuses.map((st) => (
                <label key={st.id} className={`inline-flex items-center h-7 px-2.5 rounded-full border text-xs cursor-pointer ${status === st.id ? 'border-accent text-accent font-bold' : 'border-line-strong text-fg'}`}>
                  <input type="radio" name={`status-${target.cmid}`} value={st.id} checked={status === st.id} onChange={() => setStatus(st.id)} className="sr-only" />
                  {st.label}
                </label>
              ))}
            </fieldset>
          )}
          <div
            title={opened ? `${t.attend.open}${opened.session.label ? ` ${opened.session.label}` : ''}` : t.attend.passwordLabel}
            // パスワードは半角 10 文字ほどなので、横幅いっぱいにはせず 10 文字とカメラのアイコンが入る幅にとどめる
            className={`flex items-center w-full max-w-[15.5rem] h-10 pl-3 pr-1 rounded-lg border-[1.5px] bg-surface transition-colors focus-within:ring-2 focus-within:ring-accent/30 ${error === 'password' ? 'border-down' : lit ? 'border-accent' : 'border-line-strong'}`}
          >
            <span className="relative flex w-2 h-2 flex-shrink-0" aria-hidden="true">
              {lit && <span className="absolute inline-flex w-full h-full rounded-full bg-accent opacity-60 motion-safe:animate-ping" />}
              <span className={`relative inline-flex w-2 h-2 rounded-full ${lit ? 'bg-accent' : 'bg-line-strong'}`} />
            </span>
            {form.needsPassword ? (
              <input
                type="text"
                aria-label={isOpen ? t.attend.passwordOpen : t.attend.passwordLabel}
                placeholder={t.attend.password}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="send"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setQrSessid(null); setError(null); }}
                // 文字は 16px（iPhone で入力時に画面が拡大されないように）
                className="flex-1 min-w-0 h-full pl-2 border-0 bg-transparent text-fg text-base placeholder:text-fg-subtle !outline-none !ring-0 !shadow-none"
              />
            ) : (
              <span className="flex-1 pl-2 text-sm font-semibold text-accent">{t.attend.open}</span>
            )}
            {/* カメラ（QR コードも黒板のパスワードも、ここから読む）。新しい機能のうちは、囲んで吹き出しで知らせる */}
            <button
              ref={setCameraEl}
              type="button"
              onClick={() => { setReadingText(true); qrNotice.dismiss(); }}
              aria-label={t.attend.camera}
              aria-describedby={qrNotice.active ? coachId : undefined}
              title={t.attend.camera}
              className="w-8 h-8 flex-shrink-0 rounded-md flex items-center justify-center text-fg-muted hover:bg-surface-3 transition-colors"
            >
              <FiCamera size={17} aria-hidden="true" />
            </button>
            <button
              type="submit"
              disabled={!canSend || sending}
              className="ml-1 inline-flex flex-shrink-0 items-center gap-1 h-8 px-3 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent text-[13px] font-bold transition-colors disabled:opacity-40"
            >
              <FiCheckCircle size={13} aria-hidden="true" />
              {sending ? t.attend.sending : t.attend.send}
            </button>
          </div>
          {error === 'password' && <p className="mt-1 text-xs font-semibold text-down">{t.attend.wrongPassword}</p>}
          {error === 'needPassword' && <p className="mt-1 text-xs font-semibold text-down">{t.attend.needPassword}</p>}
          {recorded && <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-up"><FiCheckCircle size={13} aria-hidden="true" />{t.attend.recorded(recorded.status)}</p>}
          {done && !isOpen && !error && !recorded && <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-up"><FiCheckCircle size={13} aria-hidden="true" />{t.attend.done}</p>}
          {error === 'closed' && <p className="mt-1 text-xs font-semibold text-warn">{t.attend.notAccepting}</p>}
          {error === 'otherSession' && <p className="mt-1 text-xs font-semibold text-down">{otherSessionText}</p>}
          {error === 'unknown' && <p className="mt-1 text-xs font-semibold text-down">{t.attend.unknown} <LmsLink url={target.url} /></p>}
          {textScanner}
          {qrNotice.active && !readingText && (
            <Coachmark
              anchor={cameraEl}
              id={coachId}
              label={t.whatsNew.label}
              title={t.whatsNew.notices.qrAttend.title}
              body={t.whatsNew.notices.qrAttend.body}
              closeLabel={t.whatsNew.close}
              onClose={qrNotice.dismiss}
            />
          )}
        </form>
      );
    }
    return (
      <form
        onSubmit={onSubmit}
        className="flex flex-col gap-3"
      >
        {opened && (
          <p className="flex items-center gap-1.5 text-sm font-bold text-accent">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse" aria-hidden="true" />
            {t.attend.open}
            {opened.session.label && <span className="font-normal text-fg-muted tabular-nums">{opened.session.label.replace(/^\d{4}\/\d{1,2}\/\d{1,2}\s*\([^)]*\)\s*/, '')}</span>}
          </p>
        )}
        {form.statuses.length > 0 && (
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">{t.attend.legend}</legend>
            {form.statuses.map((st) => (
              <label key={st.id} className={`inline-flex items-center h-8 px-3 rounded-full border text-sm cursor-pointer ${status === st.id ? 'border-accent bg-surface text-accent font-bold' : 'border-line-strong bg-surface text-fg'}`}>
                <input type="radio" name={`status-${target.cmid}`} value={st.id} checked={status === st.id} onChange={() => setStatus(st.id)} className="sr-only" />
                {st.label}
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex gap-2">
          {form.needsPassword && (
            <input
              type="text"
              aria-label={t.attend.passwordLabel}
              placeholder={t.attend.password}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="send"
              autoFocus
              value={password}
              onChange={(e) => { setPassword(e.target.value); setQrSessid(null); setError(null); }}
              className={`flex-1 min-w-0 px-3 rounded-lg border bg-surface text-fg text-base focus:outline-none focus:ring-2 focus:ring-accent ${error === 'password' ? 'border-down' : 'border-line-strong'} h-11`}
            />
          )}
          <button
            type="submit"
            disabled={!canSend || sending}
            className={`flex-shrink-0 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-accent-solid hover:bg-accent-solid-hover text-on-accent font-bold transition-colors disabled:opacity-50 h-11 text-[15px] ${form.needsPassword ? '' : 'flex-1'}`}
          >
            <FiCheckCircle size={15} aria-hidden="true" />
            {sending ? t.attend.sendingDots : t.attend.send}
          </button>
        </div>
        {error === 'password' && <p className="mt-1.5 text-[13px] font-semibold text-down">{t.attend.wrongPassword}</p>}
        {error === 'needPassword' && <p className="mt-1.5 text-[13px] font-semibold text-down">{t.attend.needPassword}</p>}
        {recorded && <p className="mt-1.5 flex items-center gap-1 text-[13px] font-semibold text-up"><FiCheckCircle size={14} aria-hidden="true" />{t.attend.recorded(recorded.status)}</p>}
        {error === 'otherSession' && <p className="mt-1.5 text-[13px] font-semibold text-down">{otherSessionText}</p>}
        {error === 'closed' && <p className="mt-1.5 text-[13px] font-semibold text-warn">{t.attend.notAccepting}</p>}
        {error === 'unknown' && (
          <p className="mt-1.5 text-[13px] font-semibold text-down">{t.attend.unknown} <LmsLink url={target.url} /></p>
        )}
        <button type="button" onClick={() => setReadingText(true)} className="inline-flex items-center justify-center gap-2 h-10 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors">
          <FiCamera size={16} aria-hidden="true" />
          <span className="text-sm font-bold">{t.attend.camera}</span>
        </button>
        {textScanner}
      </form>
    );
  }

  if (done) {
    return (
      <p className={`flex items-center gap-1 font-bold text-up ${inline ? 'mt-1.5 text-xs' : 'justify-center gap-1.5 py-4 text-base'}`}>
        <FiCheckCircle size={inline ? 13 : 20} aria-hidden="true" />{t.attend.done}
      </p>
    );
  }
  // 時間割の行の中で LMS に接続していないとき: QR の読み取りだけ出す
  if (inline) {
    return onScan ? (
      <button type="button" onClick={onScan} className="mt-2 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors">
        <BsQrCodeScan size={14} aria-hidden="true" />
        <span className="pill-text text-[13px] font-bold">{t.attend.scanQr}</span>
      </button>
    ) : null;
  }

  // ダイアログ: 受け付けていない・読めないときの説明。QR の出欠のこともあるので、QR の読み取りも出す
  const qrButton = onScan && (
    <button type="button" onClick={onScan} className="mt-2 w-full inline-flex items-center justify-center gap-2 h-10 rounded-full border border-line-strong text-fg hover:bg-surface-3 transition-colors">
      <BsQrCodeScan size={15} aria-hidden="true" />
      <span className="text-sm font-bold">{t.attend.scanQr}</span>
    </button>
  );
  if (!token) return <div><p className="text-sm text-fg-muted">{t.attend.noLms} <LmsLink url={target.url} /></p>{qrButton}</div>;
  if (open.isLoading) return <p className="py-6 text-center text-sm text-fg-muted">{t.attend.checking}</p>;
  if (open.isError) return <div><p className="text-sm text-fg-muted">{t.attend.loadFailed} <LmsLink url={target.url} /></p>{qrButton}</div>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-fg-muted">{t.attend.closed}</p>
      <LmsLink url={target.url} />
      {qrButton}
    </div>
  );
}

/** 下から出る出席の画面（通知から来たときなど） */
export default function AttendDialog({ target, onScan, onClose }: { target: AttendTarget; onScan?: () => void; onClose: () => void }) {
  const t = useT();
  // Esc で閉じる・Tab を中で回す・閉じたら開いたボタンへフォーカスを戻す
  const dialogRef = useDialog<HTMLDivElement>(onClose);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attend-dialog-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-surface rounded-t-2xl sm:rounded-2xl shadow-xl px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5"
      >
        {target.subtitle && <p className="text-sm font-semibold text-accent">{target.subtitle}</p>}
        <h2 id="attend-dialog-title" className="mt-1 mb-4 text-lg font-extrabold text-fg leading-snug">{target.name}</h2>
        {/* 受付中はカメラのボタン（QR・パスワード）が中にあるので、QR だけのボタンは受け付けていないときだけ出す */}
        <AttendForm target={target} onScan={onScan ? () => { onClose(); onScan(); } : undefined} />
        <div className="mt-4 flex flex-col gap-1">
          <button type="button" onClick={onClose} className="h-10 rounded-full text-fg-muted hover:bg-surface-3 transition-colors">
            <span className="text-sm font-semibold">{t.common.close}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
