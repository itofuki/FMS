/* src/components/TextScanner.tsx
 * 出席用のカメラ（QR コードと黒板のパスワードを 1 つの画面で読む）。
 *   - QR コード : 映すだけで自動で読む。出欠の QR なら「この授業の出席を送信」を出す（LMS を開かずに、FMS から送る）。
 *                 ほかの LMS のページなら「開く」を出す（ほかのサイトは開かない）
 *   - パスワード : 四角の内側の横長の枠に映して「撮影」すると、枠の中を読み、候補を出す。候補を押すとパスワードの欄に入る
 *                  （送信はしない。本人が確かめて「出席」を押す）。
 *                  手書きにも強い AI（サーバーの read-password → Gemini）と、端末の中の文字認識（Tesseract）を同時に始め、
 *                  AI で読めればその候補、だめなら（混雑・通信できないなど）端末の中の文字認識の候補を出す。
 *                  AI に送るのは枠の中の切り抜きだけで、どこにも保存しない。
 * QR は端末の中だけで読む。React.lazy で読み込み、Tesseract.js は撮ったときに初めて読み込む。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiCamera, FiCheckCircle, FiExternalLink, FiRotateCcw, FiType } from 'react-icons/fi';
import { BsQrCodeScan } from 'react-icons/bs';
import { LMS_BASE } from '../lib/lms';
import { parseAttendanceQr, type AttendanceQr } from '../lib/attendanceMark';
import { rectToRegion, useCameraZoom, visibleRegion } from '../hooks/useCameraZoom';
import { createQrReader, drawRegion } from '../lib/qrReader';
import CameraScreen from './CameraScreen';
import { pickCandidates, prepareImage, recognizeText } from '../lib/passwordOcr';
import { currentT, useT } from '../i18n';
import { cropForAi, readPasswordWithAi } from '../lib/passwordAi';

type Phase =
  | { kind: 'camera' }
  | { kind: 'qr'; text: string }
  | { kind: 'reading'; image: string }
  | { kind: 'result'; image: string; candidates: string[]; ai: boolean };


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
  const t = useT();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // 文字を合わせる横長の枠（パスワードは、この中だけを読む）
  const frameRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'camera' });
  const [manual, setManual] = useState('');
  // ズーム（1× / 2× / 3×）
  const zoom = useCameraZoom();
  const { attach, digitalRef } = zoom;

  /** カメラを起動する。isCancelled が true になった起動（画面を閉じた・やり直した）は、途中でも止めてエラーにしない */
  const startCamera = useCallback(async (isCancelled: () => boolean) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(currentT().scan.noCamera);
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
        ? currentT().scan.denied
        : currentT().scan.failed);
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
    // 映っている QR コードを、撮影を待たずに読み続ける（lib/qrReader.ts。BarcodeDetector があればそれ、なければ ZXing）
    let raf = 0;
    let frame = 0;
    const readQr = createQrReader();
    const canvas = document.createElement('canvas');
    const tick = async () => {
      if (stopped) return;
      const video = videoRef.current;
      // 3 コマに 1 回だけ読む（撮影の操作を重くしないため）
      if (video && video.readyState >= 2 && video.videoWidth && frame++ % 3 === 0) {
        try {
          // 映像を拡大しているときは、見えている範囲だけを読む（拡大した分、小さな QR も読める）
          const digital = digitalRef.current;
          drawRegion(video, canvas, digital === 1 ? { x: 0, y: 0, w: 1, h: 1 } : visibleRegion(video, digital), digital);
          const text = await readQr(canvas);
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
    // 横長の枠の中だけを読む（枠が見つからなければ、画面に見えている範囲。どちらもズームで拡大した分は除く）
    const frame = frameRef.current?.getBoundingClientRect();
    const crop = frame
      ? rectToRegion({ width: video.videoWidth, height: video.videoHeight }, video.getBoundingClientRect(), frame)
      : visibleRegion(video, digitalRef.current);
    const canvas = prepareImage(video, crop);
    const image = canvas.toDataURL('image/png');
    // AI（Gemini）に送る画像（カラーのまま）。カメラを止める前に切り出す
    const aiImage = cropForAi(video, crop);
    stopCamera();
    setPhase({ kind: 'reading', image });
    // AI と端末の中の文字認識を同時に始める。AI で読めればその候補、だめなら端末の中の文字認識の候補を出す
    const local = recognizeText(canvas).then(pickCandidates);
    local.catch(() => {});
    try {
      const ai = await readPasswordWithAi(aiImage);
      const usedAi = !!ai?.length;
      const candidates = usedAi ? ai! : await local;
      setPhase({ kind: 'result', image, candidates, ai: usedAi });
      setManual(candidates[0] ?? '');
    } catch {
      setError(t.scan.ocrNotReady);
    }
  };

  const pick = (text: string) => {
    if (!text.trim()) return;
    onPick(text.trim());
    onClose();
  };

  // 読み取ったあと・エラーのときに、下から出る面の中身（カメラのあいだは出さない）
  const sheet = error ? (
    <p className="px-4 py-8 text-sm text-warn text-center">{error}</p>
  ) : phase.kind === 'camera' ? null : phase.kind === 'qr' ? (
    // QR コード: LMS のページなら「開く」（自動で開くと iPhone でブロックされるため、押してもらう）
    <div className="px-4 py-5 space-y-3">
      {onAttendQr && parseAttendanceQr(phase.text) ? (
        // 出欠の QR: LMS を開かずに、FMS から出席を送る（ログイン・二段階認証が要らない）
        <>
          <p className="text-sm font-semibold text-fg">{t.scan.attendQr}</p>
          <button type="button" onClick={() => { onAttendQr(parseAttendanceQr(phase.text)!); onClose(); }} className="w-full flex items-center justify-center gap-1.5 h-11 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent transition-colors">
            <FiCheckCircle size={15} aria-hidden="true" />
            <span className="text-sm font-bold">{t.scan.sendForClass}</span>
          </button>
          <a href={phase.text} target="_blank" rel="noopener noreferrer" onClick={onClose} className="inline-flex items-center gap-1 text-xs font-semibold text-link hover:underline">
            {t.scan.openInLms}<FiExternalLink size={12} aria-hidden="true" />
          </a>
        </>
      ) : isLmsUrl(phase.text) ? (
        <>
          <p className="text-sm font-semibold text-fg">{t.scan.lmsPageQr}</p>
          <a href={phase.text} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex items-center justify-center gap-1.5 h-11 rounded-md bg-accent-solid hover:bg-accent-solid-hover text-on-accent transition-colors">
            <span className="text-sm font-bold">{t.scan.open}</span>
            <FiExternalLink size={14} aria-hidden="true" />
          </a>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold text-fg">{t.scan.notLms}</p>
          <p className="text-xs text-fg-muted break-all bg-surface-2 rounded-md px-3 py-2">{phase.text}</p>
        </>
      )}
      <button type="button" onClick={() => setPhase({ kind: 'camera' })} className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-full border border-line-strong text-fg text-sm font-semibold hover:bg-surface-3 transition-colors">
        <FiRotateCcw size={14} aria-hidden="true" />{t.scan.again}
      </button>
    </div>
  ) : (
    <div className="px-4 py-4 space-y-3">
      {/* 読み取りに使った画像（白黒にしたもの） */}
      <img src={phase.image} alt={t.scan.cropAlt} className="w-full max-h-28 object-contain rounded-md bg-white border border-line" />
      {phase.kind === 'reading' ? (
        <p className="py-3 text-center text-sm text-fg-muted">{t.scan.reading}</p>
      ) : (
        <>
          {phase.candidates.length > 0 ? (
            <div>
              <p className="text-xs text-fg-muted mb-1.5">{t.scan.pickLead}<span className="font-semibold text-warn">{t.scan.caseWarn}</span>{t.scan.caseWarnTail}</p>
              <div className="flex flex-wrap gap-2">
                {phase.candidates.map((c) => (
                  <button key={c} type="button" onClick={() => pick(c)} className="h-9 px-3.5 rounded-lg border border-accent text-accent font-bold font-mono text-base hover:bg-accent-soft transition-colors">
                    {c}
                  </button>
                ))}
              </div>
              {/* 写真を外に送ったことが分かるように */}
              {phase.ai && <p className="mt-1.5 text-[11px] text-fg-subtle">{t.scan.aiNote}</p>}
            </div>
          ) : (
            <p className="text-sm text-fg-muted">{t.scan.noText}</p>
          )}
          {/* 読み違えたときは、ここで直してから入れる */}
          <form onSubmit={(e) => { e.preventDefault(); pick(manual); }} className="flex gap-2">
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              aria-label={t.scan.fixLabel}
              placeholder={t.scan.fixPlaceholder}
              autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false}
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-line-strong bg-surface text-fg text-base font-mono focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button type="submit" disabled={!manual.trim()} className="h-10 px-4 rounded-lg bg-accent-solid hover:bg-accent-solid-hover text-on-accent text-sm font-bold disabled:opacity-40">{t.scan.use}</button>
          </form>
          <button type="button" onClick={() => setPhase({ kind: 'camera' })} className="w-full inline-flex items-center justify-center gap-1.5 h-10 rounded-full border border-line-strong text-fg text-sm font-semibold hover:bg-surface-3 transition-colors">
            <FiRotateCcw size={14} aria-hidden="true" />{t.scan.retake}
          </button>
        </>
      )}
    </div>
  );

  return (
    <CameraScreen
      title={t.scan.textTitle}
      onClose={onClose}
      videoRef={videoRef}
      zoom={zoom}
      frame
      band
      bandRef={frameRef}
      hint={
        // 読み方は 2 通り（パスワードは横長の枠の中を読む。QR は画面のどこに映っても読む）
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-1.5 [word-break:auto-phrase]">
          <dt className="inline-flex items-center gap-1.5 font-bold"><BsQrCodeScan size={14} aria-hidden="true" />{t.scan.qr}</dt>
          <dd className="text-white/85">{t.scan.qrHow}</dd>
          <dt className="inline-flex items-center gap-1.5 font-bold"><FiType size={14} aria-hidden="true" />{t.scan.password}</dt>
          <dd className="text-white/85">{t.scan.passwordHow}</dd>
        </dl>
      }
      actions={
        <button type="button" onClick={shoot} className="flex-1 inline-flex items-center justify-center gap-2 h-14 rounded-full bg-accent-solid hover:bg-accent-solid-hover text-on-accent font-bold transition-colors focus-visible:outline-2 focus-visible:outline-white">
          <FiCamera size={18} aria-hidden="true" />{t.scan.shoot}
        </button>
      }
      sheet={sheet}
    />
  );
}
