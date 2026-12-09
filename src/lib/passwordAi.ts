/* src/lib/passwordAi.ts
 * 出席のカメラ: 黒板などの写真から、サーバー（read-password）の AI（Gemini）でパスワードを読む。
 * 手書きの字は端末の中の文字認識（passwordOcr の Tesseract）では読みにくいため、まずこちらで読む。
 *   - cropForAi        : 読む範囲をカラーのまま切り出し、横 1024px までに縮めて JPEG にする（AI は色や濃淡があるほうが読める）
 *   - readPasswordWithAi: サーバーに送って候補を受け取る。混み合っている（429）ときは少し待って 1 回だけ読み直す。
 *                         読めない・時間がかかりすぎる・通信できないときは null（画面は端末の中の文字認識の候補を出す）
 * 写真はサーバーで AI に渡すだけで、どこにも保存しない。
 */
import { supabase } from './supabaseClient';

const MAX_WIDTH = 1024;
/** 待つ時間の上限（これを過ぎたら端末の中の文字認識の候補を出す） */
const TIMEOUT_MS = 12_000;
const RETRY_WAIT_MS = 3_000;

/** 読む範囲（0〜1 の割合）をカラーのまま切り出して、JPEG の base64 にする */
export function cropForAi(
  source: CanvasImageSource & { videoWidth?: number; videoHeight?: number; width?: number; height?: number },
  crop: { x: number; y: number; w: number; h: number },
): string {
  const srcW = source.videoWidth || (source.width as number);
  const srcH = source.videoHeight || (source.height as number);
  const sx = Math.round(crop.x * srcW), sy = Math.round(crop.y * srcH);
  const sw = Math.max(1, Math.round(crop.w * srcW)), sh = Math.max(1, Math.round(crop.h * srcH));
  const scale = Math.min(1, MAX_WIDTH / sw);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext('2d')!.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
}

type Reply = { candidates?: string[] } | null;

async function callOnce(image: string): Promise<{ candidates: string[] | null; limited: boolean }> {
  const { data, error } = await supabase.functions.invoke<Reply>('read-password', { body: { image, mimeType: 'image/jpeg' } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    return { candidates: null, limited: status === 429 };
  }
  return { candidates: Array.isArray(data?.candidates) ? data!.candidates : [], limited: false };
}

/** AI で読んだ候補（確からしい順）。読めなければ空、使えなければ null */
export async function readPasswordWithAi(image: string): Promise<string[] | null> {
  const attempt = async () => {
    try {
      const first = await callOnce(image);
      if (!first.limited) return first.candidates;
      await new Promise((r) => setTimeout(r, RETRY_WAIT_MS));
      return (await callOnce(image)).candidates;
    } catch {
      return null;
    }
  };
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), TIMEOUT_MS));
  return Promise.race([attempt(), timeout]);
}
