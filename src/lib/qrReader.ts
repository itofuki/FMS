/* src/lib/qrReader.ts
 * カメラの映像（を描いた canvas）から QR コードを読む。出席のカメラ（QrScanner・TextScanner）で使う。
 *   - ブラウザに QR の読み取り（BarcodeDetector）があれば、それを使う（Android の Chrome など）
 *   - なければ ZXing（zxing-wasm）で読む（iPhone の Safari など）。まわりにタブ・アイコン・人などが写っていても読める
 *     （前に使っていた jsQR は、そうした写真で読めないことがあった）
 * ZXing は、初めて必要になったときに読み込む。読み取りに使う .wasm は、外部のサイトではなく FMS から配る。
 */
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/** ZXing で読むときの、canvas の長い辺の上限（大きすぎると 1 回の読み取りに時間がかかる） */
export const ZXING_MAX_SIDE = 1600;

type ReadBarcodes = typeof import('zxing-wasm/reader').readBarcodes;
let zxing: Promise<ReadBarcodes> | null = null;

function loadZxing(): Promise<ReadBarcodes> {
  if (!zxing) {
    zxing = import('zxing-wasm/reader').then(({ prepareZXingModule, readBarcodes }) => {
      prepareZXingModule({
        overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
      });
      return readBarcodes;
    }).catch((e) => {
      zxing = null;
      throw e;
    });
  }
  return zxing;
}

/** QR の読み取りを用意する（画面を開いたときに 1 回）。返す関数に canvas を渡すと、読めた文字（なければ null）を返す */
export function createQrReader(): (canvas: HTMLCanvasElement) => Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
  if (Ctor) {
    const detector = new Ctor({ formats: ['qr_code'] });
    return async (canvas) => (await detector.detect(canvas))[0]?.rawValue ?? null;
  }
  // 先に読み込みを始めておく（最初のコマから待たずに読めるように）
  loadZxing().catch(() => { /* 読み込めなければ、読むときにもう一度試す */ });
  return async (canvas) => {
    const readBarcodes = await loadZxing();
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found = await readBarcodes(image, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
    return found[0]?.text || null;
  };
}

/**
 * 映像の一部（region。元の映像に対する割合）を canvas に描く。拡大しているときは元の大きさまで引き伸ばす
 * （QR の点が小さすぎて読めないのを防ぐ）。ただし長い辺は ZXING_MAX_SIDE まで
 */
export function drawRegion(
  video: HTMLVideoElement, canvas: HTMLCanvasElement,
  region: { x: number; y: number; w: number; h: number }, stretch: number,
) {
  const sx = region.x * video.videoWidth, sy = region.y * video.videoHeight;
  const sw = region.w * video.videoWidth, sh = region.h * video.videoHeight;
  const scale = Math.min(stretch, ZXING_MAX_SIDE / Math.max(sw, sh));
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  canvas.getContext('2d', { willReadFrequently: true })?.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
}
