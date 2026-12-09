/* src/components/QrScanner.tsx
 * 出欠用の QR コードを、FMS の中でカメラを使って読み取る。
 * 出欠の QR（…/mod/attendance/attendance.php?qrpass=…&sessid=…）なら、今日の授業の中からその回を受け付けている授業を探し、
 * パスワードを入れた出席の画面を出す（LMS を開かずに FMS から送るので、ログイン・二段階認証が要らない）。
 * ほかの LMS の URL なら「開く」ボタンを出す（自動で開くと、タップを伴わないため
 * iPhone の Safari などでポップアップとしてブロックされる）。それ以外は開かずに内容だけ見せる（知らないサイトの QR を開かないため）。
 *
 * 読み取りは lib/qrReader.ts（ブラウザに BarcodeDetector があればそれ、なければ ZXing。iPhone の Safari など）。
 * このファイルは React.lazy で読み込むので、読み取りの部品は QR を開いたときだけダウンロードされる。
 */
import { useEffect, useRef, useState } from 'react';
import { FiExternalLink } from 'react-icons/fi';
import { LMS_BASE, getLmsSession } from '../lib/lms';
import { findOpenSessions, parseAttendanceQr, type AttendanceQr } from '../lib/attendanceMark';
import { AttendForm } from './AttendDialog';
import type { AttendTarget } from '../hooks/useOpenAttendance';
import { useCameraZoom, visibleRegion } from '../hooks/useCameraZoom';
import { createQrReader, drawRegion } from '../lib/qrReader';
import CameraScreen from './CameraScreen';
import { currentT, useT } from '../i18n';

/** targets: 出欠の QR の回を探す授業（今日の授業のうち、出欠ページのあるもの） */
type Props = { onClose: () => void; targets?: AttendTarget[] };

/** 出欠の QR の回を受け付けている授業（探している途中は 'finding'、見つからなければ null） */
type Match = 'finding' | AttendTarget | null;

/** その回（sessid）を受け付けている授業を探す。読めなかった授業は飛ばす */
async function findTarget(token: string, targets: AttendTarget[], qr: AttendanceQr): Promise<AttendTarget | null> {
  const found = await Promise.all(targets.map((t) => findOpenSessions(token, t.cmid, t.courseId)
    .then((sessions) => (sessions.some((x) => x.sessid === qr.sessid) ? t : null))
    .catch(() => null)));
  return found.find((t) => t) ?? null;
}

const LMS_HOST = new URL(LMS_BASE).host;

const isLmsUrl = (text: string) => {
  try {
    const u = new URL(text);
    return u.protocol === 'https:' && u.host === LMS_HOST;
  } catch {
    return false;
  }
};


export default function QrScanner({ onClose, targets = [] }: Props) {
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const qr = result ? parseAttendanceQr(result) : null;
  const [match, setMatch] = useState<Match>('finding');
  const token = getLmsSession()?.token ?? null;
  // 出欠の QR を読んだら、その回を受け付けている授業を探す
  useEffect(() => {
    if (!result) return;
    const q = parseAttendanceQr(result);
    if (!q || !token) return;
    let cancelled = false;
    setMatch('finding');
    findTarget(token, targets, q).then((t) => { if (!cancelled) setMatch(t); });
    return () => { cancelled = true; };
    // 授業の一覧は開いたときのもので探す（読み直しのたびに探し直さない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, token]);
  const closeRef = useRef<HTMLButtonElement>(null);
  // ズーム（1× / 2× / 3×）
  const zoom = useCameraZoom();
  const { attach, digitalRef } = zoom;

  // 開いたら選択中の位置をダイアログの中（閉じるボタン）へ移し、閉じたら元のボタンへ戻す（キーボード操作用）
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const readQr = createQrReader();
    const canvas = document.createElement('canvas');

    const found = (text: string) => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
      setResult(text);
    };

    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth) {
        try {
          // 映像を拡大しているときは、見えている範囲だけを、元の大きさまで引き伸ばして読む
          const digital = digitalRef.current;
          drawRegion(video, canvas, digital === 1 ? { x: 0, y: 0, w: 1, h: 1 } : visibleRegion(video, digital), digital);
          const text = await readQr(canvas);
          if (text) return found(text);
        } catch {
          /* 1 コマ読めなくても次のコマで続ける */
        }
      }
      raf = requestAnimationFrame(tick);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(currentT().scan.noCamera);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        attach(stream);
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        raf = requestAnimationFrame(tick);
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        setError(name === 'NotAllowedError'
          ? currentT().scan.denied
          : currentT().scan.failed);
      }
    })();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      // Tab でダイアログの外へ出ないよう、最後の要素の次は最初へ戻す
      if (e.key === 'Tab') {
        const dialog = closeRef.current?.closest('[role="dialog"]');
        const items = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>('button, a[href]')) : [];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, attach, digitalRef]);

  // 時間割の右の列の中ではなく body の直下に出す（外側の要素の重なり順・transform に縛られて、
  // 授業カードの後ろに回ってしまうのを防ぐ）
  // 読み取ったあと・エラーのときに、下から出る面の中身（なければカメラを出す）
  const sheet = error ? (
    <p className="px-4 py-8 text-sm text-warn text-center">{error}</p>
  ) : qr && token && match === 'finding' ? (
    <p className="px-4 py-8 text-sm text-fg-muted text-center">{t.scan.searching}</p>
  ) : qr && token && match && match !== 'finding' ? (
    // 見つかった授業の出席の画面（パスワードは入れてある。「出席」を押すと送る）
    <div className="px-4 py-5 space-y-3">
      <div>
        <p className="text-[15px] font-bold text-fg">{match.name}</p>
        {match.subtitle && <p className="text-xs text-fg-muted">{match.subtitle}</p>}
      </div>
      <AttendForm target={match} qr={qr} />
    </div>
  ) : qr && token ? (
    <div className="px-4 py-5 space-y-3">
      <p className="text-sm font-semibold text-fg">{t.scan.noClass}</p>
      <a href={result!} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex items-center justify-center gap-1.5 h-11 rounded-md border border-line-strong text-fg hover:bg-surface-3 transition-colors">
        <span className="text-sm font-bold">{t.scan.openInLms}</span>
        <FiExternalLink size={14} aria-hidden="true" />
      </a>
    </div>
  ) : result && isLmsUrl(result) ? (
    <div className="px-4 py-5 space-y-3">
      <p className="text-sm font-semibold text-fg">{t.scan.lmsPage}</p>
      <a
        href={result}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClose}
        className="flex items-center justify-center gap-1.5 h-11 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent transition-colors"
      >
        <span className="text-sm font-bold">{t.scan.open}</span>
        <FiExternalLink size={14} aria-hidden="true" />
      </a>
      <p className="text-xs text-fg-subtle break-all">{result}</p>
    </div>
  ) : result ? (
    <div className="px-4 py-5 space-y-2">
      <p className="text-sm font-semibold text-fg">{t.scan.notLms}</p>
      <p className="text-xs text-fg-muted break-all bg-surface-2 rounded-md px-3 py-2">{result}</p>
    </div>
  ) : null;

  return (
    <CameraScreen
      title={t.scan.readerTitle}
      onClose={onClose}
      closeRef={closeRef}
      videoRef={videoRef}
      zoom={zoom}
      frame
      hint={<>{t.scan.readerHint1}<br />{t.scan.readerHint2}</>}
      sheet={sheet}
    />
  );
}
