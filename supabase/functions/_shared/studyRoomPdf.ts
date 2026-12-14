/**
 * 自習室・談話室の開放時間割 PDF を読んで、日ごとの部屋の割り当てにする。
 *
 * 時間割の PDF は Excel から書き出したもので、中に「文字と位置」と「線の位置」がそのまま入っている。
 * AI に画像として見せるのではなく、座標から表を組み立てる。
 *   1. 「1限」〜「6限～」の見出しの位置から、6 つの列の範囲を決める
 *   2. 「談話室」「自習室」の文字の位置から、行を決める
 *   3. 行を通る黒い縦線を探す。線がない時限の境目は、セルがつながっている（結合されている）
 *   4. 部屋番号の文字が入っているブロックの時限すべてに、その部屋を入れる
 *   5. その日に「談話室」「自習室」の行がない日（終日閉館など）は、すべて "-"
 * 形がいつもと違うときは、間違った値を返さずに StudyRoomPdfError を投げる。
 *
 * 画面（vitest）とサーバー（Deno）の両方で使うので、ここでは何も import しない。
 * PDF を読む pdfjs は、呼ぶ側から渡す（extractPdfPage）。
 */

export const PERIODS = 6;

/** ページの左上を原点にした文字（y は文字の基準線） */
export type PdfText = { s: string; x: number; y: number; w: number; h: number };
/** ページの左上を原点にした、塗りつぶした図形の外枠。色は "r,g,b"（0〜255） */
export type PdfShape = { x: number; y: number; w: number; h: number; color: string };
export type PdfPage = { texts: PdfText[]; shapes: PdfShape[] };

export type StudyRoomDay = { target_date: string; talk_rooms: string[]; study_rooms: string[] };
export type StudyRoomTable = { start_date: string; end_date: string; schedules: StudyRoomDay[] };

export class StudyRoomPdfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StudyRoomPdfError';
  }
}

// ---- 年度 ----

/** 年度（4 月〜翌年 3 月）。1〜3 月は前の年の年度 */
export function fiscalYearOf(year: number, month: number): number {
  return month >= 4 ? year : year - 1;
}

/** ファイル名の「26年度」から年度を読む。なければ null */
export function fiscalYearFromFileName(name: string): number | null {
  const m = name.match(/(\d{2}|\d{4})年度/);
  if (!m) return null;
  const n = Number(m[1]);
  return n < 100 ? 2000 + n : n;
}

const ymd = (fiscalYear: number, month: number, day: number) => {
  const year = month >= 4 ? fiscalYear : fiscalYear + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

// ---- PDF から文字と図形を取り出す ----

/** extractPdfPage が使う pdfjs の部分（pdfjs-dist の legacy ビルドをそのまま渡せる） */
export type PdfjsLike = {
  getDocument(src: Record<string, unknown>): { promise: Promise<unknown> };
  OPS: Record<string, number>;
};
type Matrix = [number, number, number, number, number, number];

const mul = (m: Matrix, n: number[]): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** PDF の 1 ページ目から、文字と塗りつぶした図形を取り出す */
export async function extractPdfPage(pdfjs: PdfjsLike, data: Uint8Array): Promise<PdfPage> {
  const { OPS } = pdfjs;
  // pdfjs の型には頼らず、使う形だけを書く
  type Viewport = { convertToViewportPoint(x: number, y: number): number[] };
  type Page = {
    getViewport(o: { scale: number }): Viewport;
    getTextContent(): Promise<{ items: { str?: string; transform?: number[]; width?: number; height?: number }[] }>;
    getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[] }>;
  };
  type Doc = { getPage(n: number): Promise<Page>; destroy?: () => Promise<void> };

  const doc = (await pdfjs.getDocument({
    // pdfjs は渡したデータを使い終わると空にする（呼ぶ側があとで保存できるよう、写しを渡す）
    data: data.slice(), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
  }).promise) as Doc;
  try {
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale: 1 });
    const toPage = (x: number, y: number) => vp.convertToViewportPoint(x, y) as [number, number];

    const texts: PdfText[] = [];
    for (const it of (await page.getTextContent()).items) {
      const s = it.str?.trim();
      if (!s || !it.transform) continue;
      const [x0, y0] = toPage(it.transform[4], it.transform[5]);
      const [x1] = toPage(it.transform[4] + (it.width ?? 0), it.transform[5]);
      texts.push({ s, x: Math.min(x0, x1), y: y0, w: Math.abs(x1 - x0), h: it.height ?? 0 });
    }

    const ol = await page.getOperatorList();
    const shapes: PdfShape[] = [];
    let ctm: Matrix = [1, 0, 0, 1, 0, 0];
    let color = '0,0,0';
    const stack: [Matrix, string][] = [];
    let pending: { x: number; y: number; w: number; h: number }[] = [];
    const outline = (pts: number[][]) => {
      const ps = pts.map(([x, y]) => toPage(ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]));
      const xs = ps.map(p => p[0]), ys = ps.map(p => p[1]);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    };

    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i];
      const args = ol.argsArray[i] as unknown[];
      if (fn === OPS.save) stack.push([ctm, color]);
      else if (fn === OPS.restore) [ctm, color] = stack.pop() ?? [ctm, color];
      else if (fn === OPS.transform) ctm = mul(ctm, args as number[]);
      else if (fn === OPS.setFillRGBColor) color = Array.from(ol.argsArray[i] as ArrayLike<number>).join(',');
      else if (fn === OPS.constructPath) {
        const [ops, c] = args as [number[], number[]];
        let k = 0;
        let cur: number[][] = [];
        const flush = () => { if (cur.length) pending.push(outline(cur)); cur = []; };
        for (const op of ops) {
          if (op === OPS.rectangle) {
            flush();
            const [x, y, w, h] = c.slice(k, k + 4); k += 4;
            pending.push(outline([[x, y], [x + w, y + h]]));
          } else if (op === OPS.moveTo) { flush(); cur.push([c[k], c[k + 1]]); k += 2; }
          else if (op === OPS.lineTo) { cur.push([c[k], c[k + 1]]); k += 2; }
          else if (op === OPS.curveTo) { cur.push([c[k + 4], c[k + 5]]); k += 6; }
          else if (op === OPS.curveTo2 || op === OPS.curveTo3) { cur.push([c[k + 2], c[k + 3]]); k += 4; }
        }
        flush();
      } else if (fn === OPS.fill || fn === OPS.eoFill) {
        for (const b of pending) shapes.push({ ...b, color });
        pending = [];
      } else if (fn === OPS.endPath || fn === OPS.stroke) {
        // 枠だけの線（stroke）は、この時間割では使われていない。切り抜き（clip）も図形ではない
        pending = [];
      }
    }
    return { texts, shapes };
  } finally {
    await doc.destroy?.();
  }
}

// ---- 表を組み立てる ----

const PERIOD_TITLE = /^(\d{1,2})\.(\d{1,2})\s*[～〜~]\s*(\d{1,2})\.(\d{1,2})$/;
const DATE = /^(\d{1,2})\/(\d{1,2})$/;
const DASH = /^[-ー－―—‐]$/;
/** 部屋の欄に入ってよい形：「341」「30MR」「341・342」 */
const ROOMS = /^[0-9A-Za-z]+(・[0-9A-Za-z]+)*$/;

const isBlack = (color: string) => color.split(',').every(v => Number(v) < 80);
const center = (t: PdfText) => t.x + t.w / 2;

/**
 * PDF から取り出した文字と図形を、日ごとの部屋の割り当てにする。
 * fiscalYear は年度（PDF には年が書かれていないため、呼ぶ側が決める）。
 */
export function parseStudyRoomPage(page: PdfPage, fiscalYear: number): StudyRoomTable {
  const { texts } = page;
  const fail = (msg: string): never => { throw new StudyRoomPdfError(msg); };

  // 期間（例：「12.14～12.31」）
  const title = texts.map(t => t.s.replace(/\s/g, '').match(PERIOD_TITLE)).find(Boolean)
    ?? fail('期間（例：12.1～12.12）が見つかりません');
  const start_date = ymd(fiscalYear, +title[1], +title[2]);
  const end_date = ymd(fiscalYear, +title[3], +title[4]);
  if (start_date > end_date) fail(`期間の始まりが終わりより後です（${start_date}〜${end_date}）`);

  // 時限の列：いちばん上の見出し行の「1限」〜「6限～」の中心
  const heads = texts.filter(t => /^[1-6]限/.test(t.s));
  const top = heads.filter(t => t.s.startsWith('1限')).sort((a, b) => a.y - b.y)[0]
    ?? fail('「1限」の見出しが見つかりません');
  const headRow = heads.filter(t => Math.abs(t.y - top.y) < 2).sort((a, b) => a.x - b.x);
  if (headRow.length !== PERIODS || headRow.some((t, i) => !t.s.startsWith(`${i + 1}限`))) {
    fail('「1限」〜「6限～」の見出しが 6 つ並んでいません');
  }
  const cols = headRow.map(center);
  const step = (cols[PERIODS - 1] - cols[0]) / (PERIODS - 1);
  if (cols.some((c, i) => Math.abs(c - (cols[0] + step * i)) > step * 0.2)) fail('時限の列の幅がそろっていません');
  /** bounds[i] は i 限と i+1 限の境目（bounds[0] は 1 限の左、bounds[6] は 6 限の右） */
  const bounds = Array.from({ length: PERIODS + 1 }, (_, i) => cols[0] + step * (i - 0.5));
  const near = (x: number, b: number) => Math.abs(x - b) < step * 0.08;

  // 縦の黒い実線
  const vlines = page.shapes
    .filter(r => r.w <= 1.5 && r.h > 3 && isBlack(r.color))
    .map(r => ({ x: r.x + r.w / 2, y0: r.y, y1: r.y + r.h }));

  // 行：「談話室」「自習室」の見出し
  const labels = texts.filter(t => t.s === '談話室' || t.s === '自習室').sort((a, b) => a.y - b.y);
  if (labels.length === 0) fail('「談話室」「自習室」の行が見つかりません');
  const gaps = labels.slice(1).map((l, i) => l.y - labels[i].y);
  const rowGap = gaps.length ? Math.min(...gaps) : step / 3;

  function readRow(label: PdfText, day: string): string[] {
    const cy = label.y - label.h * 0.35; // 基準線から少し上が、行の中ほど
    const cuts = new Set<number>();
    for (const v of vlines) {
      if (v.y0 >= cy || v.y1 <= cy || v.x <= bounds[0] + 1 || v.x >= bounds[PERIODS] - 1) continue;
      const i = bounds.findIndex(b => near(v.x, b));
      if (i <= 0 || i >= PERIODS) fail(`${day} ${label.s}：時限の境目でないところに縦線があります`);
      cuts.add(i);
    }
    const blocks: [number, number][] = [];
    for (let s = 0, i = 1; i <= PERIODS; i++) if (i === PERIODS || cuts.has(i)) { blocks.push([s, i]); s = i; }

    const inBlock = new Map<[number, number], PdfText[]>();
    for (const t of texts) {
      const cx = center(t);
      if (cx <= bounds[0] || cx >= bounds[PERIODS] || Math.abs(t.y - label.y) > rowGap * 0.5) continue;
      if (/限/.test(t.s)) continue;
      const b = blocks.find(([a, z]) => cx > bounds[a] && cx < bounds[z]) ?? fail(`${day} ${label.s}：「${t.s}」がどの時限か決められません`);
      // 文字の中心が境目のすぐそばにあるときは、どちらのブロックか言い切れない
      if (near(cx, bounds[b[0]]) || near(cx, bounds[b[1]])) fail(`${day} ${label.s}：「${t.s}」が時限の境目の上にあります`);
      inBlock.set(b, [...(inBlock.get(b) ?? []), t]);
    }

    const out: string[] = Array(PERIODS).fill('-');
    for (const [[a, z], ts] of inBlock) {
      const v = ts.sort((p, q) => p.y - q.y || p.x - q.x).map(t => t.s).join('').replace(/\s/g, '');
      const value = DASH.test(v) ? '-' : v;
      if (value !== '-' && !ROOMS.test(value)) fail(`${day} ${label.s}：部屋の欄が読めません（「${v}」）`);
      for (let p = a; p < z; p++) out[p] = value;
    }
    return out;
  }

  // 日付（例：「12/14」）。談話室の行は日付の少し上、自習室の行は少し下にある
  const dates = texts.filter(t => DATE.test(t.s)).sort((a, b) => a.y - b.y);
  if (dates.length === 0) fail('日付が見つかりません');
  const used = new Set<PdfText>();
  const schedules = dates.map(d => {
    const [, m, dd] = d.s.match(DATE)!;
    const target_date = ymd(fiscalYear, +m, +dd);
    if (target_date < start_date || target_date > end_date) fail(`${d.s} が期間（${start_date}〜${end_date}）の外です`);
    const close = (l: PdfText) => Math.abs(l.y - d.y) < rowGap * 0.8;
    const talk = labels.find(l => l.s === '談話室' && l.y < d.y && close(l));
    const study = labels.find(l => l.s === '自習室' && l.y > d.y && close(l));
    if (!talk !== !study) fail(`${d.s}：談話室と自習室の行がそろっていません`);
    if (!talk || !study) {
      // 終日閉館・使えない日：行がないので、すべて "-"
      return { target_date, talk_rooms: Array(PERIODS).fill('-'), study_rooms: Array(PERIODS).fill('-') };
    }
    used.add(talk).add(study);
    return { target_date, talk_rooms: readRow(talk, d.s), study_rooms: readRow(study, d.s) };
  });

  if (used.size !== labels.length) fail('日付のない「談話室」「自習室」の行があります');
  const seen = new Set<string>();
  for (const s of schedules) {
    if (seen.has(s.target_date)) fail(`${s.target_date} が 2 回あります`);
    seen.add(s.target_date);
  }
  schedules.sort((a, b) => a.target_date.localeCompare(b.target_date));
  return { start_date, end_date, schedules };
}
