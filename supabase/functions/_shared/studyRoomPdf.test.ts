import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  extractPdfPage, fiscalYearFromFileName, fiscalYearOf, parseStudyRoomPage, StudyRoomPdfError,
  type PdfjsLike, type PdfPage, type PdfShape, type PdfText, type StudyRoomTable,
} from './studyRoomPdf';

// 2026 年 4 月〜12 月に配られた時間割 PDF（15 枚）と、正しい答え。
// 答えは、PDF を画像にしたものと見比べて確かめた（Gemini の結果とも照合し、違った行はすべて画像で確かめた）
const dir = new URL('./__fixtures__/studyroom/', import.meta.url);
const expected: Record<string, StudyRoomTable> = JSON.parse(readFileSync(new URL('expected.json', dir), 'utf8'));
const files = readdirSync(dir).filter(f => f.endsWith('.pdf')).sort();

const read = async (file: string) =>
  parseStudyRoomPage(await extractPdfPage(pdfjs as unknown as PdfjsLike, new Uint8Array(readFileSync(new URL(file, dir)))), 2026);

describe('時間割 PDF を読む（実物の 15 枚）', () => {
  it('見本の PDF と答えがそろっている', () => {
    expect(files).toHaveLength(15);
    expect(Object.keys(expected).sort()).toEqual(files);
  });

  it.each(files)('%s', async file => {
    const t = await read(file);
    expect(t).toEqual(expected[file]);
    // ファイル名は「開始日_終了日」
    expect(`${t.start_date}_${t.end_date}.pdf`).toBe(file);
  });

  it('Gemini が読み違えていた、つながったセルの端の時限を正しく読む', async () => {
    const day = async (file: string, date: string) => (await read(file)).schedules.find(s => s.target_date === date)!;
    // 5〜6 限がつながっている（Gemini は 6 限を "-" にしていた）
    expect((await day('2026-12-01_2026-12-12.pdf', '2026-12-02')).study_rooms[5]).toBe('341・342・351・352');
    // 3〜6 限がつながっている（Gemini は 3 限を左隣の「371・373」にしていた）
    expect((await day('2026-11-16_2026-11-30.pdf', '2026-11-24')).study_rooms[2]).toBe('341・342');
    // 1〜6 限がすべてつながっている（Gemini は 1〜2 限を "-" にしていた）
    expect((await day('2026-08-01_2026-08-15.pdf', '2026-08-03')).talk_rooms).toEqual(Array(6).fill('371・373'));
  });

  it('終日閉館の日は、部屋の欄をすべて "-" にする（「終日閉館」という部屋にしない）', async () => {
    const d = (await read('2026-04-20_2026-04-30.pdf')).schedules.find(s => s.target_date === '2026-04-29')!;
    expect(d.talk_rooms).toEqual(Array(6).fill('-'));
    expect(d.study_rooms).toEqual(Array(6).fill('-'));
  });

  it('読んだあとも、渡した PDF のデータはそのまま残る（あとで Storage に保存するため）', async () => {
    const data = new Uint8Array(readFileSync(new URL('2026-12-14_2026-12-31.pdf', dir)));
    const before = data.byteLength;
    await extractPdfPage(pdfjs as unknown as PdfjsLike, data);
    expect(data.byteLength).toBe(before);
    expect(Array.from(data.subarray(0, 5))).toEqual([...'%PDF-'].map(c => c.charCodeAt(0)));
  });
});

describe('年度', () => {
  it('ファイル名の「26年度」から年度を読む', () => {
    expect(fiscalYearFromFileName('26年度_自習室案内_12月後半.pdf')).toBe(2026);
    expect(fiscalYearFromFileName('2027年度_自習室案内.pdf')).toBe(2027);
    expect(fiscalYearFromFileName('自習室案内.pdf')).toBeNull();
  });

  it('1〜3 月は前の年の年度', () => {
    expect(fiscalYearOf(2027, 1)).toBe(2026);
    expect(fiscalYearOf(2027, 3)).toBe(2026);
    expect(fiscalYearOf(2027, 4)).toBe(2027);
  });
});

// ---- 作った PDF の中身で、まれな形を確かめる ----

const text = (s: string, x: number, y: number, w = 20): PdfText => ({ s, x, y, w, h: 10 });
const vline = (x: number, y0: number, y1: number, color = '0,0,0'): PdfShape => ({ x, y: y0, w: 0.5, h: y1 - y0, color });

/** 列の中心は 1 限 = 200、2 限 = 250 …（境目は 175, 225, 275 …）。行は談話室 = y 110、自習室 = y 128 */
function page({ title = '12.28～1.9', date = '1/5', talk = [text('311', 290, 110)], study = [text('341', 290, 128)], lines = [] as PdfShape[] } = {}): PdfPage {
  const heads = ['1限', '2限', '3限', '4限', '5限', '6限～'].map((s, i) => text(s, 190 + 50 * i, 90));
  return {
    texts: [text(title, 250, 50, 80), ...heads, text(date, 40, 119), text('談話室', 120, 110), text('自習室', 120, 128), ...talk, ...study],
    shapes: lines,
  };
}

describe('まれな形', () => {
  it('年度をまたぐ期間（12 月〜1 月）は、1 月を次の年にする', () => {
    const t = parseStudyRoomPage(page(), 2026);
    expect(t.start_date).toBe('2026-12-28');
    expect(t.end_date).toBe('2027-01-09');
    expect(t.schedules[0].target_date).toBe('2027-01-05');
  });

  it('縦線がない行は 1〜6 限がつながり、線のあるところで分かれる', () => {
    const t = parseStudyRoomPage(page({ lines: [vline(225, 120, 135)] }), 2026);
    expect(t.schedules[0].talk_rooms).toEqual(Array(6).fill('311'));
    // 自習室だけ 1 限と 2 限の間に線がある：1 限は空き、2〜6 限が 341
    expect(t.schedules[0].study_rooms).toEqual(['-', '341', '341', '341', '341', '341']);
  });

  it('「ー」は空き（"-"）にする', () => {
    const t = parseStudyRoomPage(page({ talk: [text('ー', 290, 110)] }), 2026);
    expect(t.schedules[0].talk_rooms).toEqual(Array(6).fill('-'));
  });

  it('黒でない線は区切りにしない', () => {
    const t = parseStudyRoomPage(page({ lines: [vline(225, 100, 135, '255,255,255')] }), 2026);
    expect(t.schedules[0].study_rooms).toEqual(Array(6).fill('341'));
  });

  it.each([
    ['期間がない', page({ title: '開放時間' }), '期間'],
    ['日付が期間の外', page({ date: '2/1' }), '期間（'],
    ['部屋の欄が読めない', page({ talk: [text('工事中', 290, 110)] }), '部屋の欄が読めません'],
    ['文字が境目の上にある', page({ lines: [vline(225, 100, 135)], talk: [text('311', 217, 110)] }), '境目の上'],
    ['境目でないところに縦線がある', page({ lines: [vline(240, 100, 135)] }), '境目でないところ'],
  ])('%s ときは、値を返さずにエラーにする', (_, p, msg) => {
    expect(() => parseStudyRoomPage(p, 2026)).toThrow(StudyRoomPdfError);
    expect(() => parseStudyRoomPage(p, 2026)).toThrow(msg);
  });

  it('見出しが 6 つ並んでいないときはエラーにする', () => {
    const p = page();
    p.texts = p.texts.filter(t => t.s !== '6限～');
    expect(() => parseStudyRoomPage(p, 2026)).toThrow('6 つ並んでいません');
  });
});
