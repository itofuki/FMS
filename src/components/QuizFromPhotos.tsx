/* src/components/QuizFromPhotos.tsx
 * テスト対策（管理者モード）: 授業の資料・板書・ノートの写真から、AI が問題の下書きを作る。
 *   1. 科目・問題セット・形式・問題数を選んで、作り方を選ぶ
 *      FMS で作る   : 写真を入れて「問題を作る」。写真は端末で縮めてから Edge Function generate-quiz に送り、
 *                     無料の Gemini キーで作る（写真はどこにも保存しない）
 *      AI アプリで作る: 頼む文をコピーして、写真と一緒に AI アプリ（Gemini・ChatGPT・Claude など）に送り、
 *                     返ってきた答えを貼り付けて取り込む（API を使わないので完全に無料）
 *   2. 下書きを 1 問ずつ確かめ、直したり外したりする
 *   3. 「n問を保存」で、テスト対策の問題（quiz_questions）に追加する（全員に出る）
 */
import { useRef, useState } from 'react';
import { Select, SegmentedControl, Textarea, TextInput, NumberInput, Radio, Button, Checkbox } from '@mantine/core';
import { FiCamera, FiClipboard, FiCopy, FiPlus, FiTrash2, FiX, FiZap } from 'react-icons/fi';
import { toast } from 'sonner';
import { supabase } from '../lib/supabaseClient';
import { dbErrorText } from '../lib/dbError';
import { useT, type Dict } from '../i18n';
import { buildQuizPrompt, normalizeQuizDraft, normalizeQuizDrafts, parsePastedQuiz, QUIZ_MAX_COUNT, type QuizCount, type QuizDraft, type QuizDraftType } from '../../supabase/functions/_shared/quizDraft';

type QuestionSet = 'past_exam' | 'predicted';
type Kind = 'mixed' | 'multiple_choice' | 'fill_blank' | 'free_response';

const MAX_PHOTOS = 6;
// 送る前に縮める大きさ（長い辺）。文字が読める程度に保つ
const MAX_SIDE = 1600;

/** 写真を縮めて JPEG の base64 にする（大きな写真をそのまま送らないため） */
async function toJpegBase64(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

/** 下書き（画面で直すための形。4択は選択肢 4 つと正解の番号で持つ） */
type Draft = {
  key: string;
  include: boolean;
  question: string;
  type: QuizDraftType;
  choices: string[];
  correct: number | null;
  answer: string;
  explanation: string;
};
const toDraft = (q: QuizDraft): Draft => ({
  key: crypto.randomUUID(),
  include: true,
  question: q.question,
  type: q.question_type,
  choices: q.choices ?? ['', '', '', ''],
  correct: q.choices ? q.choices.indexOf(q.answer) : null,
  answer: q.question_type === 'multiple_choice' ? '' : q.answer,
  explanation: q.explanation ?? '',
});
/** 保存できる形に戻す（足りないところがあれば null） */
const fromDraft = (d: Draft): QuizDraft | null => normalizeQuizDraft({
  question: d.question,
  question_type: d.type,
  choices: d.type === 'multiple_choice' ? d.choices : null,
  answer: d.type === 'multiple_choice' ? (d.correct !== null ? d.choices[d.correct] : '') : d.answer,
  explanation: d.explanation,
});

/** Edge Function のエラーから、表示する文と種類（NOT_CONFIGURED・QUOTA など）を取り出す */
async function errorOf(error: unknown, tr: Dict): Promise<{ message: string; code: string | null; detail: string | null }> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await ctx.json();
      if (body?.error) return { message: String(body.error), code: body.code ?? null, detail: body.detail ?? null };
    } catch { /* 下の文にする */ }
  }
  const status = ctx?.status ? `HTTP ${ctx.status}` : null;
  return { message: tr.quizAdmin.genFailed, code: null, detail: status ?? (error instanceof Error ? error.message : null) };
}

export default function QuizFromPhotos({ subjects, userId, onSaved }: {
  subjects: { id: number; name: string }[];
  userId: string | null;
  onSaved: () => void;
}) {
  const tr = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [questionSet, setQuestionSet] = useState<QuestionSet>('predicted');
  const [kind, setKind] = useState<Kind>('mixed');
  // 問題数（1〜20）。「写真の問題の数に合わせる」なら、写真の練習問題と同じ数だけ作る
  const [count, setCount] = useState(10);
  const [countAuto, setCountAuto] = useState(false);
  const requestCount: QuizCount = countAuto ? 'auto' : count;
  const [note, setNote] = useState('');
  // 作り方: FMS で作る（無料の Gemini キー） / AI アプリで作って貼り付ける
  const [mode, setMode] = useState<'fms' | 'app'>('fms');
  const [pasted, setPasted] = useState('');
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [generating, setGenerating] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [saving, setSaving] = useState(false);

  const subjectName = subjects.find((s) => String(s.id) === subjectId)?.name ?? '';
  const addPhotos = (list: FileList | null) => {
    if (!list) return;
    const next = [...photos, ...Array.from(list).filter((f) => f.type.startsWith('image/')).map((file) => ({ file, url: URL.createObjectURL(file) }))];
    if (next.length > MAX_PHOTOS) toast.error(tr.quizAdmin.maxPhotos(MAX_PHOTOS));
    next.slice(MAX_PHOTOS).forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos(next.slice(0, MAX_PHOTOS));
  };
  const removePhoto = (i: number) => {
    URL.revokeObjectURL(photos[i].url);
    setPhotos(photos.filter((_, j) => j !== i));
  };

  const generate = async () => {
    if (!subjectId) { toast.error(tr.quizAdmin.pickSubjectFirst); return; }
    if (photos.length === 0) { toast.error(tr.quizAdmin.addPhotos); return; }
    setGenerating(true);
    try {
      const images = await Promise.all(photos.map(async (p) => ({ data: await toJpegBase64(p.file), mimeType: 'image/jpeg' })));
      const { data, error } = await supabase.functions.invoke('generate-quiz', {
        body: { images, subjectName, count: requestCount, type: kind, note },
      });
      if (error) {
        const { message, code, detail } = await errorOf(error, tr);
        // 原因（AI からのエラーの文など）も出す。長いので消えないようにして、閉じるまで読めるように
        toast.error(message, detail ? { description: tr.quizAdmin.cause(detail), duration: Infinity, closeButton: true } : undefined);
        // FMS で作れない（設定がまだ・無料の上限）ときは、AI アプリで作る方法に切り替える
        if (code === 'NOT_CONFIGURED' || code === 'QUOTA') setMode('app');
        return;
      }
      const questions = (data?.questions ?? []) as QuizDraft[];
      setDrafts((prev) => [...prev, ...questions.map(toDraft)]);
      toast.success(tr.quizAdmin.drafted(questions.length));
    } catch (e) {
      console.error('generate-quiz:', e);
      toast.error(tr.quizAdmin.photoFailed);
    } finally {
      setGenerating(false);
    }
  };

  // AI アプリに送る文（科目・形式・問題数・希望を入れたもの）
  const chatPrompt = () => buildQuizPrompt({
    subjectName, count: requestCount, kind, note, forChat: true,
  });
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(chatPrompt());
      toast.success(tr.quizAdmin.promptCopied);
    } catch {
      toast.error(tr.quizAdmin.copyFailed);
    }
  };
  // 貼り付けた答えを取り込む
  const importPasted = () => {
    const questions = normalizeQuizDrafts(parsePastedQuiz(pasted));
    if (questions.length === 0) {
      toast.error(tr.quizAdmin.parseFailed);
      return;
    }
    setDrafts((prev) => [...prev, ...questions.map(toDraft)]);
    setPasted('');
    toast.success(tr.quizAdmin.imported(questions.length));
  };

  const update = (key: string, patch: Partial<Draft>) => setDrafts((ds) => ds.map((d) => {
    if (d.key !== key) return d;
    const next = { ...d, ...patch };
    // 4択以外は、問題文に空欄（＿＿＿）があれば穴埋め、なければ自由記述
    if (next.type !== 'multiple_choice') next.type = /[_＿]{3,}|（\s*）|\(\s*\)/.test(next.question) ? 'fill_blank' : 'free_response';
    return next;
  }));
  const included = drafts.filter((d) => d.include);
  const invalid = included.filter((d) => !fromDraft(d));

  const save = async () => {
    if (!subjectId || included.length === 0 || invalid.length > 0) return;
    setSaving(true);
    const rows = included.map((d) => {
      const q = fromDraft(d)!;
      return {
        subject_id: Number(subjectId), question_set: questionSet, question: q.question, question_type: q.question_type,
        choices: q.choices, answer: q.answer, explanation: q.explanation, image_urls: null, created_by: userId,
      };
    });
    const { error } = await supabase.from('quiz_questions').insert(rows);
    setSaving(false);
    if (error) { toast.error(tr.quizAdmin.saveFailedShort(dbErrorText(error))); return; }
    toast.success(tr.quizAdmin.savedTo(rows.length, subjectName, tr.quiz.setLabels[questionSet]));
    setDrafts([]);
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    onSaved();
  };

  return (
    <div className="bg-surface-2/50 p-5 rounded-xl border border-line space-y-3">
      <h3 className="font-bold text-md text-fg flex items-center gap-2"><FiCamera className="text-fg-muted" /> {tr.quizAdmin.photosTitle}</h3>
      <p className="text-sm text-fg-muted">{tr.quizAdmin.photosLead}</p>

      <Select label={tr.quizAdmin.subject} placeholder={tr.quizAdmin.pickSubject} data={subjects.map((s) => ({ value: String(s.id), label: s.name }))}
        value={subjectId} onChange={setSubjectId} searchable nothingFoundMessage={tr.quizAdmin.noSubject} required />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.saveTo}</label>
          <SegmentedControl fullWidth color="brand" value={questionSet} onChange={(v) => setQuestionSet(v as QuestionSet)}
            data={[{ label: tr.quiz.setLabels.predicted, value: 'predicted' }, { label: tr.quiz.setLabels.past_exam, value: 'past_exam' }]} />
        </div>
        <div>
          <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.kind}</label>
          <SegmentedControl fullWidth color="brand" value={kind} onChange={(v) => setKind(v as Kind)}
            data={[{ label: tr.quizAdmin.auto, value: 'mixed' }, { label: tr.quizAdmin.kindChoice, value: 'multiple_choice' }, { label: tr.quizAdmin.kindBlank, value: 'fill_blank' }, { label: tr.quizAdmin.written, value: 'free_response' }]} />
        </div>
        <div>
          <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.countLabel}</label>
          <div className="flex items-center gap-3 min-h-9">
            <NumberInput aria-label={tr.quizAdmin.countLabel} w={96} min={1} max={QUIZ_MAX_COUNT} clampBehavior="strict" allowDecimal={false} allowNegative={false}
              suffix={tr.quizAdmin.countSuffix} value={count} disabled={countAuto}
              onChange={(v) => setCount(Math.min(QUIZ_MAX_COUNT, Math.max(1, Math.round(Number(v) || 1))))} />
            <Checkbox label={tr.quizAdmin.matchPhotos} checked={countAuto} onChange={(e) => setCountAuto(e.currentTarget.checked)} />
          </div>
        </div>
        <TextInput label={tr.quizAdmin.wish} placeholder={tr.quizAdmin.wishPlaceholder} value={note} onChange={(e) => setNote(e.currentTarget.value)} maxLength={300} />
      </div>

      {/* 作り方 */}
      <div>
        <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.method}</label>
        <SegmentedControl fullWidth color="brand" value={mode} onChange={(v) => setMode(v as 'fms' | 'app')}
          data={[{ label: tr.quizAdmin.byFms, value: 'fms' }, { label: tr.quizAdmin.byApp, value: 'app' }]} />
      </div>

      {mode === 'fms' ? (
        <>
        {/* 写真（最大 6 枚）。押すと、カメラ・写真・ファイルから選べる */}
        <div>
          <label className="block text-sm font-medium text-fg-muted mb-1">{tr.quizAdmin.photos(photos.length, MAX_PHOTOS)}</label>
          <div className="flex flex-wrap gap-2">
            {photos.map((p, i) => (
              <div key={p.url} className="relative">
                <img src={p.url} alt={tr.quizAdmin.photoN(i + 1)} className="w-20 h-20 rounded-lg border border-line object-cover" />
                <button type="button" onClick={() => removePhoto(i)} aria-label={tr.quizAdmin.removePhoto(i + 1)}
                  className="absolute -top-2 -right-2 bg-surface border border-line rounded-full p-1 text-fg-muted hover:text-down hover:border-down">
                  <FiX size={12} />
                </button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS && (
              <button type="button" onClick={() => fileInput.current?.click()}
                className="w-20 h-20 flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong text-fg-muted hover:text-accent hover:border-accent">
                <FiPlus size={18} />
                <span className="text-xs font-semibold">{tr.quizAdmin.addPhoto}</span>
              </button>
            )}
          </div>
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden"
            onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
          <p className="mt-1 text-xs text-fg-subtle">{tr.quizAdmin.photoNote}</p>
        </div>

        <Button fullWidth color="brand" onClick={generate} loading={generating} disabled={!subjectId || photos.length === 0} leftSection={<FiZap size={16} />}>
          {drafts.length ? tr.quizAdmin.genMore : tr.quizAdmin.gen}
        </Button>
        {generating && <p className="text-center text-xs text-fg-muted">{tr.quizAdmin.generating}</p>}
        </>
      ) : (
        // AI アプリで作って貼り付ける（API を使わないので無料。使う AI は自由）
        <ol className="space-y-3 text-sm text-fg">
          <li className="space-y-1.5">
            <p><span className="font-bold">1.</span> {tr.quizAdmin.step1}</p>
            <Button variant="default" onClick={copyPrompt} disabled={!subjectId} leftSection={<FiCopy size={15} />}>{tr.quizAdmin.copyPrompt}</Button>
          </li>
          <li>
            <p><span className="font-bold">2.</span> {tr.quizAdmin.step2Pre}<span className="font-semibold">{tr.quizAdmin.step2Bold}</span>{tr.quizAdmin.step2Post}</p>
          </li>
          <li className="space-y-1.5">
            <p><span className="font-bold">3.</span> {tr.quizAdmin.step3}</p>
            <Textarea aria-label={tr.quizAdmin.aiAnswer} placeholder={tr.quizAdmin.pasteHere} value={pasted} onChange={(e) => setPasted(e.currentTarget.value)} autosize minRows={3} maxRows={8} />
            <Button fullWidth color="brand" onClick={importPasted} disabled={!subjectId || !pasted.trim()} leftSection={<FiClipboard size={15} />}>{tr.quizAdmin.importBtn}</Button>
          </li>
          <p className="text-xs text-fg-subtle">{tr.quizAdmin.appNote}</p>
        </ol>
      )}

      {/* 下書き */}
      {drafts.length > 0 && (
        <div className="pt-2 space-y-3">
          <div className="flex items-baseline justify-between">
            <h4 className="font-bold text-fg">{tr.quizAdmin.drafts(drafts.length)}</h4>
            <span className="text-sm text-fg-muted">{tr.quizAdmin.toSave(included.length)}</span>
          </div>
          {drafts.map((d, n) => {
            const bad = d.include && !fromDraft(d);
            return (
              <div key={d.key} className={`rounded-lg border bg-surface p-3 space-y-2 ${bad ? 'border-down/60' : 'border-line'} ${d.include ? '' : 'opacity-50'}`}>
                <div className="flex items-center gap-2">
                  <Checkbox checked={d.include} onChange={(e) => update(d.key, { include: e.currentTarget.checked })} aria-label={tr.quizAdmin.saveQ(n + 1)} />
                  <span className="font-bold text-sm text-fg">{tr.quizAdmin.qN(n + 1)}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded border ${d.type === 'multiple_choice' ? 'bg-link/10 text-link border-link/30' : 'bg-accent-soft text-accent border-accent/30'}`}>
                    {tr.quizAdmin.types[d.type]}
                  </span>
                  <button type="button" onClick={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))} aria-label={tr.quizAdmin.discardQ(n + 1)}
                    className="ml-auto p-1.5 rounded-md text-fg-muted hover:text-down hover:bg-down-soft"><FiTrash2 size={15} /></button>
                </div>
                <Textarea aria-label={tr.quizAdmin.question} value={d.question} onChange={(e) => update(d.key, { question: e.currentTarget.value })} autosize minRows={2} />
                {d.type === 'multiple_choice' ? (
                  <Radio.Group value={d.correct !== null ? String(d.correct) : ''} onChange={(v) => update(d.key, { correct: Number(v) })} color="brand">
                    <div className="flex flex-col gap-1.5">
                      {d.choices.map((c, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <Radio value={String(i)} aria-label={tr.quizAdmin.markCorrect(i + 1)} />
                          <TextInput className="flex-1" size="xs" value={c} placeholder={tr.quizAdmin.choiceN(i + 1)}
                            onChange={(e) => { const v = e.currentTarget.value; update(d.key, { choices: d.choices.map((x, j) => (j === i ? v : x)) }); }} />
                        </div>
                      ))}
                    </div>
                  </Radio.Group>
                ) : (
                  <Textarea label={d.type === 'fill_blank' ? tr.quizAdmin.blankAnswerShort : tr.quizAdmin.answer} size="xs" value={d.answer} onChange={(e) => update(d.key, { answer: e.currentTarget.value })} autosize minRows={1} />
                )}
                <Textarea label={tr.quizAdmin.explanation} size="xs" value={d.explanation} onChange={(e) => update(d.key, { explanation: e.currentTarget.value })} autosize minRows={1} />
                {bad && <p className="text-xs font-semibold text-down">{tr.quizAdmin.needFields}</p>}
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button color="brand" onClick={save} loading={saving} disabled={!subjectId || included.length === 0 || invalid.length > 0}>
              {tr.quizAdmin.saveN(included.length)}
            </Button>
            <Button variant="subtle" color="gray" onClick={() => setDrafts([])} disabled={saving}>{tr.quizAdmin.discardDrafts}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
