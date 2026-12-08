/* src/components/TextScanner.tsx
 * 出席用のカメラ（QR コードと黒板のパスワードを 1 つの画面で読む）。
 *   - QR コード : 映すだけで自動で読む。出欠の QR なら「この授業の出席を送信」を出す（LMS を開かずに、FMS から送る）。
 *                 ほかの LMS のページなら「開く」を出す（ほかのサイトは開かない）
 *   - パスワード : 大きく映して「撮影」すると、画面に映っている範囲を文字認識（OCR）で読み、候補を出す。候補を押すとパスワードの欄に入る
 *                  （送信はしない。本人が確かめて「出席」を押す）
 * どちらも端末の中だけで読む（写真はどこにも送らない）。React.lazy で読み込み、Tesseract.js は撮ったときに初めて読み込む。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import { FiCamera, FiCheckCircle, FiExternalLink, FiRotateCcw, FiType, FiX } from 'react-icons/fi';
import { BsQrCodeScan } from 'react-icons/bs';
import { LMS_BASE } from '../lib/lms';
import { parseAttendanceQr, type AttendanceQr } from '../lib/attendanceMark';
import { useCameraZoom, visibleRegion } from '../hooks/useCameraZoom';
import ZoomButtons from './ZoomButtons';
import { pickCandidates, prepareImage, recognizeText } from '../lib/passwordOcr';

type Phase =
  | { kind: 'camera' }
  | { kind: 'qr'; text: string }
  | { kind: 'reading'; image: string }
  | { kind: 'result'; image: string; candidates: string[] };

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

const isLmsUrl = (text: string) => {
  try {
    const u = new URL(text);
    return u.protocol === 'https:' && u.host === new URL(LMS_BASE).host;
  } catch {
    return false;
  }
};

export default function TextScanner({ onPick, onAttendQr, onClose }: {
  onPick: (text: string) => void;
  /** 出欠の QR コードを読んで「この授業の出席を送信」を押したとき（なければ、出欠の QR も「開く」だけ） */
  onAttendQr?: (qr: AttendanceQr) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'camera' });
  const [manual, setManual] = useState('');
  // ズーム（1× / 2× / 3×）
  const zoom = useCameraZoom();
  const { attach, digitalRef } = zoom;

  /** カメラを起動する。isCancelled が true になった起動（画面を閉じた・やり直した）は、途中でも止めてエラーにしない */
  const startCamera = useCallback(async (isCancelled: () => boolean) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('このブラウザではカメラを使えません。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (isCancelled()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      attach(stream);
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();
    } catch (e) {
      // 起動のやり直しで前の再生が止められたとき（AbortError）は失敗ではない
      if (isCancelled() || (e instanceof DOMException && e.name === 'AbortError')) return;
      const name = e instanceof DOMException ? e.name : '';
      setError(name === 'NotAllowedError'
        ? 'カメラの使用が許可されていません。ブラウザ（または端末）の設定で、このサイトのカメラを許可してください。'
        : 'カメラを起動できませんでした。');
    }
  }, [attach]);
  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (phase.kind !== 'camera') return;
    let stopped = false;
    startCamera(() => stopped);
    // 映っている QR コードを、撮影を待たずに読み続ける（BarcodeDetector があればそれ、なければ jsQR）
    let raf = 0;
    let frame = 0;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    const detector = Ctor ? new Ctor({ formats: ['qr_code'] }) : null;
    const canvas = document.createElement('canvas');
    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      // 3 コマに 1 回だけ読む（撮影の操作を重くしないため）
      if (video && video.readyState >= 2 && video.videoWidth && frame++ % 3 === 0) {
        try {
          let text: string | null = null;
          // 映像を拡大しているときは、見えている範囲だけを読む（拡大した分、小さな QR も読める）
          const digital = digitalRef.current;
          if (detector && digital === 1) {
            text = (await detector.detect(video))[0]?.rawValue ?? null;
          } else {
            const r = digital === 1 ? { x: 0, y: 0, w: 1, h: 1 } : visibleRegion(video, digital);
            const sx = r.x * video.videoWidth, sy = r.y * video.videoHeight;
            const sw = r.w * video.videoWidth, sh = r.h * video.videoHeight;
            // 拡大した範囲は元の大きさまで引き伸ばす（QR の点が小さすぎて読めないのを防ぐ）
            canvas.width = Math.round(sw * digital);
            canvas.height = Math.round(sh * digital);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
              if (detector) {
                text = (await detector.detect(canvas))[0]?.rawValue ?? null;
              } else {
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                text = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
              }
            }
          }
          if (text && !stopped) {
            stopped = true;
            stopCamera();
            setPhase({ kind: 'qr', text });
            return;
          }
        } catch {
          /* 1 コマ読めなくても次のコマで続ける */
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stopCamera();
    };
  }, [phase.kind, startCamera, digitalRef]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shoot = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    // 画面に見えている範囲だけを読む（端が切れている分と、ズームで拡大した分を除く）
    const crop = visibleRegion(video, digitalRef.current);
    const canvas = prepareImage(video, crop);
    const image = canvas.toDataURL('image/png');
    stopCamera();
    setPhase({ kind: 'reading', image });
    try {
      const candidates = pickCandidates(await recognizeText(canvas));
      setPhase({ kind: 'result', image, candidates });
      setManual(candidates[0] ?? '');
    } catch {
      setError('文字の読み取りの準備ができませんでした（初回はインターネットへの接続が必要です）。');
    }
  };

  const pick = (text: string) => {
    if (!text.trim()) return;
    onPick(text.trim());
    onClose();
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="カメラで読み取る" className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl bg-surface overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-line">
          <p className="text-[15px] font-bold text-fg">カメラで読み取る</p>
          <button type="button" onClick={onClose} aria-label="閉じる" className="p-1.5 -mr-1.5 rounded-md text-fg-muted hover:text-fg hover:bg-surface-3">
            <FiX size={20} />
          </button>
        </div>

        {error ? (
          <p className="px-4 py-8 text-sm text-warn text-center">{error}</p>
        ) : phase.kind === 'camera' ? (
          <>
            {/* 枠は付けない（映っている範囲をそのまま読む） */}
            <div className="relative bg-black aspect-[4/3] overflow-hidden">
              <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" style={zoom.digital > 1 ? { transform: `scale(${zoom.digital})` } : undefined} />
              <ZoomButtons levels={zoom.levels} zoom={zoom.zoom} onChange={zoom.setZoom} />
            </div>
            <div className="px-4 pt-3 pb-4 space-y-3">
              {/* 読み方は 2 通り */}
              <dl className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-1.5 text-[13px] [word-break:auto-phrase]">
                <dt className="inline-flex items-center gap-1.5 font-semibold text-fg"><BsQrCodeScan size={14} aria-hidden="true" />QR コード</dt>
                <dd className="text-fg-muted">映すだけで読み取ります</dd>
                <dt className="inline-flex items-center gap-1.5 font-semibold text-fg"><FiType size={14} aria-hidden="true" />パスワード</dt>
                <dd className="text-fg-muted">大きく映して撮影します</dd>
              </dl>
              <button type="button" onClick={shoot} className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-accent-solid hover:bg-accent-solid-hover text-on-accent font-bold transition-colors">
                <FiCamera size={17} aria-hidden="true" />パスワードを撮影
              </button>
            </div>
          </>
        ) : phase.kind === 'qr' ? (
          // QR コード: LMS のページなら「開く」（自動で開くと iPhone でブロックされるため、押してもらう）
          <div className="px-4 py-5 space-y-3">
            {onAttendQr && parseAttendanceQr(phase.text) ? (
              // 出欠の QR: LMS を開かずに、FMS から出席を送る（ログイン・二段階認証が要らない）
              <>
                <p className="text-sm font-semibold text-fg">出欠の QR コードを読み取りました。</p>
                <button type="button" onClick={() => { onAttendQr(parseAttendanceQr(phase.text)!); onClose(); }} className="w-full flex items-center justify-center gap-1.5 h-11 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent transition-colors">
                  <FiCheckCircle size={15} aria-hidden="true" />
                  <span className="text-sm font-bold">この授業の出席を送信</span>
                </button>
                <a href={phase.text} target="_blank" rel="noopener noreferrer" onClick={onClose} className="inline-flex items-center gap-1 text-xs font-semibold text-link hover:underline">
                  LMS で開く<FiExternalLink size={12} aria-hidden="true" />
                </a>
              </>
            ) : isLmsUrl(phase.text) ? (
              <>
                <p className="text-sm font-semibold text-fg">LMS のページの QR コードを読み取りました。</p>
                <a href={phase.text} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex items-center justify-center gap-1.5 h-11 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent transition-colors">
                  <span className="text-sm font-bold">開く</span>
                  <FiExternalLink size={14} aria-hidden="true" />
                </a>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-fg">LMS の URL ではないため、開きませんでした。</p>
                <p className="text-xs text-fg-muted break-all bg-surface-2 rounded-md px-3 py-2">{phase.text}</p>
              </>
            )}
            <button type="button" onClick={() => setPhase({ kind: 'camera' })} className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-full border border-line-strong text-fg text-sm font-semibold hover:bg-surface-3 transition-colors">
              <FiRotateCcw size={14} aria-hidden="true" />もう一度読み取る
            </button>
          </div>
        ) : (
          <div className="px-4 py-4 space-y-3">
            {/* 読み取りに使った画像（白黒にしたもの） */}
            <img src={phase.image} alt="読み取った部分" className="w-full max-h-28 object-contain rounded-md bg-white border border-line" />
            {phase.kind === 'reading' ? (
              <p className="py-3 text-center text-sm text-fg-muted">読み取り中...（初回は準備に少し時間がかかります）</p>
            ) : (
              <>
                {phase.candidates.length > 0 ? (
                  <div>
                    <p className="text-xs text-fg-muted mb-1.5">押すとパスワードの欄に入ります。<span className="font-semibold text-warn">大文字・小文字（x と X、o と O など）は読み違えやすい</span>ので、黒板と見比べて、違えば下で直してください。</p>
                    <div className="flex flex-wrap gap-2">
                      {phase.candidates.map((c) => (
                        <button key={c} type="button" onClick={() => pick(c)} className="h-9 px-3.5 rounded-lg border border-accent text-accent font-bold font-mono text-base hover:bg-accent-soft transition-colors">
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-fg-muted">文字を読み取れませんでした。パスワードを画面に大きく映して、撮り直してください。</p>
                )}
                {/* 読み違えたときは、ここで直してから入れる */}
                <form onSubmit={(e) => { e.preventDefault(); pick(manual); }} className="flex gap-2">
                  <input
                    value={manual}
                    onChange={(e) => setManual(e.target.value)}
                    aria-label="読み取った文字を直す"
                    placeholder="直して入れる"
                    autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                    className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-line-strong bg-surface text-fg text-base font-mono focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                  <button type="submit" disabled={!manual.trim()} className="h-10 px-4 rounded-lg bg-accent-solid hover:bg-accent-solid-hover text-on-accent text-sm font-bold disabled:opacity-40">入れる</button>
                </form>
                <button type="button" onClick={() => setPhase({ kind: 'camera' })} className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-full border border-line-strong text-fg text-sm font-semibold hover:bg-surface-3 transition-colors">
                  <FiRotateCcw size={14} aria-hidden="true" />撮り直す
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
