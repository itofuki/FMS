/* src/lib/shortcuts.ts
 * キーボードのショートカットの判定（dev 共通ルール 9 章）。React を使わないので、テストしやすい。
 */

/** 文字を入力している場所か（そこでは 1 文字のショートカットを効かせない） */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(target.type);
  }
  return false;
}

/** Mac か（キーの表示を ⌘ にするか Ctrl にするか） */
export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
    navigator.platform ??
    '';
  return /mac|iphone|ipad/i.test(platform);
}

/** Ctrl/⌘ の表示 */
export const modKey = (): string => (isMac() ? '⌘' : 'Ctrl');

/** Ctrl/⌘ + K（コマンドパレット）か。入力欄の中でも効かせる */
export function isPaletteKey(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>, mac = isMac()): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
}

/**
 * 1 文字のショートカットとして受け取ってよいキー操作か。
 * 変換中・入力欄の中・Ctrl/⌘/Alt を押しているとき・ほかで処理済みのときは受け取らない
 * （ブラウザや OS、スクリーンリーダーのショートカットと重ねないため）。
 */
export function isPlainKey(e: KeyboardEvent): boolean {
  return !e.isComposing && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey && !isTypingTarget(e.target);
}

/** Ctrl/⌘ + Enter（複数行の入力欄で送信する）か。変換中は送らない */
export function isSubmitKey(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'>, mac = isMac()): boolean {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey && !e.shiftKey && !e.isComposing && e.key === 'Enter';
}

/** 画面に見えている、いちばん上の検索欄（なければ null） */
export function findSearchInput(root: ParentNode = document): HTMLInputElement | null {
  const inputs = Array.from(root.querySelectorAll<HTMLInputElement>('input[type="search"]'));
  return inputs.find((el) => !el.disabled && el.getClientRects().length > 0) ?? null;
}

/** 入力された文字を、全角の英数字・記号を半角にして、前後の空白を除く（出席パスワードなど） */
export function normalizeTyped(value: string): string {
  return value.normalize('NFKC').trim();
}

/** 細かく指せる道具（マウスなど）で使っている端末か。スマホで開いたときに、勝手にキーボードを出さないために使う */
export function hasFinePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
}

export type Command = {
  id: string;
  label: string;
  /** 名前のほかに、探すときに当てる言葉（英語名など） */
  keywords?: string[];
  run: () => void;
};

/** 入れた言葉で絞り込む（大文字・小文字・前後の空白を区別しない。空なら全部） */
export function filterCommands(commands: Command[], query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  const words = q.split(/\s+/);
  return commands.filter((c) => {
    const text = [c.label, ...(c.keywords ?? [])].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
