/* src/lib/passwordOcr.ts
 * 黒板・スライドに書かれた出席のパスワードを、写真から文字認識（OCR）で読み取る。端末の中だけで動く（Tesseract.js）。
 *   - prepareImage    : 写真の読む範囲を切り出し、字を黒・それ以外を白にする（binarize。明るさはその点のまわりと比べる）。
 *                       黒板（暗い地に明るい字）も「白い地に黒い字」にそろえる（OCR はこの形がいちばん読める）
 *   - recognizeText   : 英数字だけに絞って読む。Tesseract.js は使うときに初めて読み込む（初回は認識用のデータも取りに行く）
 *   - pickCandidates  : 読めた語から、パスワードらしいもの（英数字 3〜16 文字）を、確からしい順に並べる
 * 読み取った文字は欄に入れるだけで、送信は本人が「出席」を押したときだけ。
 */

/** 認識の結果の 1 語（確からしさは 0〜100） */
export type OcrWord = { text: string; confidence: number };

/** 読む範囲を切り出して、字を黒・それ以外を白にした canvas を返す */
export function prepareImage(
  source: CanvasImageSource & { videoWidth?: number; videoHeight?: number; width?: number; height?: number },
  crop: { x: number; y: number; w: number; h: number },
): HTMLCanvasElement {
  const srcW = source.videoWidth || (source.width as number);
  const srcH = source.videoHeight || (source.height as number);
  const sx = Math.round(crop.x * srcW), sy = Math.round(crop.y * srcH);
  const sw = Math.round(crop.w * srcW), sh = Math.round(crop.h * srcH);
  // 小さい字が読めるよう、横 1200px までは拡大する。映っている範囲全体を読むので、1920px までは縮めない（字が小さくならないように）
  const scale = Math.min(3, 2400 / sw);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const gray = new Float32Array(d.length / 4);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  const ink = binarize(gray, canvas.width, canvas.height);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) d[i] = d[i + 1] = d[i + 2] = ink[j] ? 0 : 255;
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * 字（インク）の点を 1 にする。画面全体を読むので、明るさは画面全体ではなく、その点のまわりと比べて決める
 * （窓・照明などの明るいところや、黒板の端の暗いところがあっても、字のまわりのコントラストで読める）。
 *   - 地が暗い（黒板）なら、まわりより明るい点が字。地が明るい（白板・スライド）なら、まわりより暗い点が字
 *   - まわりとの差が小さい点（地のむら・ノイズ）は字にしない
 */
export function binarize(gray: Float32Array, w: number, h: number): Uint8Array {
  // 地の明るさ: 真ん中あたりの明るさの中央値（端に写り込んだものに左右されないように）
  const sample: number[] = [];
  for (let y = Math.floor(h * 0.25); y < h * 0.75; y += 4) {
    for (let x = Math.floor(w * 0.1); x < w * 0.9; x += 4) sample.push(gray[y * w + x]);
  }
  sample.sort((a, b) => a - b);
  const darkBoard = (sample[Math.floor(sample.length / 2)] ?? 255) < 128;
  // まわりの平均（積分画像で求める）。窓は字の大きさより少し大きいくらい
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.min(w, h) / 16));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const g = gray[y * w + x];
      // まわりとの差が、明るさの 15% か 12 段階のどちらか大きいほうを超えたら字
      const margin = Math.max(12, mean * 0.15);
      out[y * w + x] = darkBoard ? (g > mean + margin ? 1 : 0) : (g < mean - margin ? 1 : 0);
    }
  }
  return out;
}

type TesseractWorker = Awaited<ReturnType<typeof import('tesseract.js').createWorker>>;
let workerPromise: Promise<TesseractWorker> | null = null;

/** 認識の準備（初回だけ Tesseract.js と英字の認識データを読み込む。2 回目からは端末に残ったものを使う） */
function getWorker(): Promise<TesseractWorker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker, PSM } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        // パスワードは英数字だけ。まばらに書かれた字も拾えるよう、ページ全体ではなく語ごとに探す
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      });
      return worker;
    })().catch((e) => {
      workerPromise = null;
      throw e;
    });
  }
  return workerPromise;
}

/** 画像から語を読む */
export async function recognizeText(canvas: HTMLCanvasElement): Promise<OcrWord[]> {
  const worker = await getWorker();
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
  const words = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
  return words.map((w) => ({ text: w.text, confidence: w.confidence }));
}

/**
 * 読めた語から、パスワードの候補（英数字 3〜16 文字）を確からしい順に最大 6 個。
 * 同じ文字列は 1 つにまとめる（確からしさは高いほう）。数字と英字が混じったものを少し優先する（パスワードらしいため）
 */
export function pickCandidates(words: OcrWord[], max = 6): string[] {
  const best = new Map<string, number>();
  for (const w of words) {
    const text = w.text.replace(/[^A-Za-z0-9]/g, '');
    if (text.length < 3 || text.length > 16) continue;
    const mixed = /[0-9]/.test(text) && /[A-Za-z]/.test(text);
    const score = w.confidence + (mixed ? 10 : 0);
    if (score > (best.get(text) ?? -1)) best.set(text, score);
  }
  return [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([t]) => t);
}
