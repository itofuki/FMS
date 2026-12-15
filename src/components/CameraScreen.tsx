/* src/components/CameraScreen.tsx
 * 出席のカメラの画面（QrScanner・TextScanner で共通）。カメラを画面いっぱいに出す。
 *   - 上：題名（真ん中）と閉じるボタン（右）
 *   - 真ん中：frame のときは、読み取る場所の目印（四隅の線。外側を少し暗くする）と、その下に説明。
 *     band のときは、目印の内側に薄い横長の枠も重ねる（黒板などに書かれた 1 行の文字を合わせる場所）
 *   - 下：ライト（使える端末だけ）、actions（「パスワードを撮影」など）
 * 2 本指のピンチで拡大・縮小する（倍率の表示やボタンは出さない）。
 * 読み取ったあとやエラーのときは、カメラの代わりに下から出る面（sheet）に中身を出す。
 * 映像は、最初のコマが画面いっぱいに描かれてから出す（iPhone の Safari では、映像が小さな四角で
 * 出ることがあるため。それまでは黒い画面のまま）。映像の縦横が途中で変わったときも、置き直させる。
 */
import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { FiX } from 'react-icons/fi';
import { MdFlashlightOff, MdFlashlightOn } from 'react-icons/md';
import type { useCameraZoom } from '../hooks/useCameraZoom';
import { useDialog } from '../hooks/useDialog';
import { useT } from '../i18n';

/** 読み取る場所の目印の大きさ（画面の幅の 72%・高さの 40%・300px のうち小さいもの） */
const FRAME = 'min(72vw, 40vh, 300px)';
/** 目印の真ん中の高さ（下のボタンと説明が重ならないよう、真ん中より少し上） */
const FRAME_CENTER = '42%';

/** 四隅の線（1 つ分）。pos で向きを決める */
const Corner = ({ pos }: { pos: string }) => (
  <span className={`absolute w-7 h-7 border-white ${pos}`} aria-hidden="true" />
);

export default function CameraScreen({
  title, onClose, closeRef, videoRef, zoom, frame = false, frameRef, band = false, bandRef, hint, actions, sheet,
}: {
  title: string;
  onClose: () => void;
  closeRef?: Ref<HTMLButtonElement>;
  videoRef: Ref<HTMLVideoElement>;
  zoom: ReturnType<typeof useCameraZoom>;
  /** 読み取る場所の目印を出すか（QR 専用の画面） */
  frame?: boolean;
  /** 目印の四角（中だけを読むときに、画面での位置を知るため） */
  frameRef?: Ref<HTMLDivElement>;
  /** 目印の内側に、薄い横長の枠（文字を合わせる場所）を重ねるか */
  band?: boolean;
  /** 横長の枠（中だけを読むときに、画面での位置を知るため） */
  bandRef?: Ref<HTMLDivElement>;
  /** 説明（frame のときは目印の下、そうでなければ下のボタンの上） */
  hint: ReactNode;
  actions?: ReactNode;
  /** 読み取ったあと・エラーのときの中身。あればカメラの代わりに出す */
  sheet?: ReactNode;
}) {
  const camera = !sheet;
  const t = useT();
  // Esc で閉じる・Tab を中で回す・閉じたら開いたボタンへフォーカスを戻す
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  // 映像の最初のコマが描かれたか（カメラの画面に戻るたびに、もう一度待つ）
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!camera) { setReady(false); return; }
    // 知らせが来ない端末でも、黒い画面のままにならないように、少したったら出す
    const timer = window.setTimeout(() => setReady(true), 1500);
    return () => window.clearTimeout(timer);
  }, [camera]);
  // iPhone の Safari は、映像の縦横が途中で変わると（横向き → 縦向きなど）、画面いっぱいに広げ直さず、
  // 小さな四角のまま出し続けることがある。縦横が変わるたびに、いったん外して置き直させる
  const refit = (video: HTMLVideoElement) => {
    video.style.display = 'none';
    void video.offsetHeight; // ここで並べ直させる
    video.style.display = '';
  };
  const markReady = (video: HTMLVideoElement) => {
    if (ready || video.videoWidth === 0) return;
    refit(video);
    // 最初のコマが描かれたあと、もう 1 回画面を描き直してから出す（大きさが決まってから出すため）
    const show = () => requestAnimationFrame(() => setReady(true));
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(show);
    else show();
  };
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      ref={(el) => {
        dialogRef.current = el;
        if (camera) zoom.pinchRef(el);
      }}
      tabIndex={-1}
      className={`fixed inset-0 z-[100] overflow-hidden text-white ${camera ? 'bg-black touch-none' : 'bg-black/80'}`}
    >
      {camera && (
        <>
          <video
            ref={videoRef}
            playsInline
            muted
            onLoadedData={(e) => markReady(e.currentTarget)}
            onPlaying={(e) => markReady(e.currentTarget)}
            onResize={(e) => { refit(e.currentTarget); markReady(e.currentTarget); }}
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-150 ${ready ? 'opacity-100' : 'opacity-0'}`}
            style={zoom.digital > 1 ? { transform: `scale(${zoom.digital})` } : undefined}
          />
          {frame && (
            // 読み取る場所の目印。外側を少し暗くする（目印の中は暗くしない）
            <div className="absolute inset-x-0 flex justify-center pointer-events-none" style={{ top: `calc(${FRAME_CENTER} - ${FRAME} / 2)` }}>
              <div ref={frameRef} className="relative aspect-square shadow-[0_0_0_200vmax_rgba(0,0,0,0.45)]" style={{ width: FRAME }}>
                <Corner pos="-top-1.5 -left-1.5 border-t-4 border-l-4" />
                <Corner pos="-top-1.5 -right-1.5 border-t-4 border-r-4" />
                <Corner pos="-bottom-1.5 -left-1.5 border-b-4 border-l-4" />
                <Corner pos="-bottom-1.5 -right-1.5 border-b-4 border-r-4" />
                {band && (
                  // 文字を合わせる横長の枠（幅：高さ = 3：1）。QR の目印より目立たないよう、細く薄い線にする
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div ref={bandRef} className="w-[88%] aspect-[3/1] rounded-md border-2 border-white/50" />
                  </div>
                )}
              </div>
            </div>
          )}
          {frame && (
            <div className="absolute inset-x-0 px-6 flex justify-center pointer-events-none" style={{ top: `calc(${FRAME_CENTER} + ${FRAME} / 2 + 24px)` }}>
              <div className="w-full max-w-sm text-[15px] font-bold leading-relaxed [word-break:auto-phrase] [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">{hint}</div>
            </div>
          )}
        </>
      )}

      {/* 上：題名と閉じるボタン */}
      <div className="absolute inset-x-0 top-0 pt-[env(safe-area-inset-top)] bg-gradient-to-b from-black/50 to-transparent">
        <div className="relative h-14 flex items-center justify-center">
          <p className="text-[17px] font-bold">{title}</p>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={t.common.close}
            className="absolute right-2 w-11 h-11 rounded-full flex items-center justify-center hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          >
            <FiX size={28} aria-hidden="true" />
          </button>
        </div>
      </div>

      {camera ? (!frame || zoom.torchSupported || actions) && (
        // 下：説明（目印がないとき）・ライト・操作
        <div className="absolute inset-x-0 bottom-0 px-4 pt-10 pb-[max(env(safe-area-inset-bottom),24px)] bg-gradient-to-t from-black/60 to-transparent flex flex-col items-center gap-4">
          {!frame && <div className="w-full max-w-sm text-[13px] [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]">{hint}</div>}
          {(zoom.torchSupported || actions) && (
            <div className="w-full max-w-sm flex items-center justify-center gap-3">
              {zoom.torchSupported && (
                <button
                  type="button"
                  onClick={zoom.toggleTorch}
                  aria-pressed={zoom.torch}
                  aria-label={zoom.torch ? t.camera.torchOff : t.camera.torchOn}
                  className={`flex-shrink-0 w-14 h-14 rounded-full flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-white ${zoom.torch ? 'bg-white text-black' : 'bg-black/60 text-white hover:bg-black/75'}`}
                >
                  {zoom.torch ? <MdFlashlightOn size={26} aria-hidden="true" /> : <MdFlashlightOff size={26} aria-hidden="true" />}
                </button>
              )}
              {actions}
            </div>
          )}
        </div>
      ) : (
        // 読み取ったあと・エラー：下から出る面
        <div className="absolute inset-x-0 bottom-0 flex justify-center">
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-t-2xl bg-surface text-fg shadow-xl pb-[env(safe-area-inset-bottom)]">
            {sheet}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
