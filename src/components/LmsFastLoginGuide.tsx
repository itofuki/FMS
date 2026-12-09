/* src/components/LmsFastLoginGuide.tsx
 * 便利ガイドの「LMS の2段階認証を自動入力する」の本文（もとは PDF の「LMS爆速ログイン完全ガイド」）。
 *   - パソコン: Chrome 拡張機能「TOTP Autofill」で、2段階認証のコードを自動入力する（手順ごとに図）
 *   - スマホ（任意）: 同じキーを iPhone の「パスワード」アプリか Android の「Aegis」に入れる
 * 図はスクリーンショットではなく、画面のようすを簡単に描いたもの（ダークモードでも読めるよう、色はテーマの色を使う）。
 * 押すところは、アクセント色の枠で示す。
 */
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { MdOutlineExtension } from 'react-icons/md';
import { FiExternalLink, FiShield, FiChevronRight, FiCopy, FiArrowUp, FiCheck } from 'react-icons/fi';
import { useLang, useT, type Dict } from '../i18n';

const ICON = '/images/tips/totp-autofill-icon.png';
const STORE_URL = 'https://chromewebstore.google.com/detail/totp-autofill-2fa-code-fi/njoidnfajmpdanoolokbadcndbknhccc';
/** ストアの評価・レビューのページ */
const REVIEW_URL = 'https://chromewebstore.google.com/detail/totp-autofill-2fa-code-fi/njoidnfajmpdanoolokbadcndbknhccc/reviews';
/** LMS の2段階認証のコードを入力するページ（自動入力する URL） */
const MFA_URL = 'https://lms-tokyo.iput.ac.jp/admin/tool/mfa/auth.php';
/** LMS の「多要素認証プレファレンス」（オーセンティケータアプリを設定するページ。Moodle の tool_mfa） */
const MFA_PREFS_URL = 'https://lms-tokyo.iput.ac.jp/admin/tool/mfa/user_preferences.php';

// ---------------------------------------------------------------- 図の部品

/** 図の外枠 */
function Frame({ children, label }: { children: ReactNode; label: string }) {
  return (
    <figure aria-label={label} className="mt-2.5 max-w-sm rounded-lg border border-line bg-surface-2 p-3 text-xs text-fg select-none">
      {children}
    </figure>
  );
}

/** 押すところ（アクセント色の枠） */
function Target({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`rounded-md ring-2 ring-accent ring-offset-2 ring-offset-surface-2 ${className}`}>{children}</span>;
}

/** ブラウザのアドレスバーと、右端のアイコン */
function AddressBar({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 min-w-0 h-7 rounded-full bg-surface border border-line px-3 flex items-center text-fg-subtle"><span className="truncate">{text}</span></div>
      <Target className="flex-shrink-0">
        <span className="w-7 h-7 rounded-full flex items-center justify-center text-fg-muted">{children}</span>
      </Target>
    </div>
  );
}

/** 拡張機能のポップアップ */
function Popup({ children }: { children: ReactNode }) {
  return (
    <div className="mt-2 ml-auto w-56 rounded-md bg-surface border border-line shadow-sm">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-line">
        <img src={ICON} alt="" className="w-4 h-4" />
        <span className="font-bold">TOTP Autofill</span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

const BUTTON = 'flex items-center justify-center h-8 rounded-md bg-[#2c3e8c] text-white font-bold';
const FIELD = 'flex items-center h-7 px-2 rounded-md border border-line bg-surface-2 text-fg-muted';

function PinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0" aria-hidden="true">
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

// ---------------------------------------------------------------- パソコンの手順の図

function StoreFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.storeFigure}>
      <div className="flex items-center gap-3 rounded-md bg-surface border border-line p-3">
        <img src={ICON} alt="" className="w-9 h-9" />
        <div className="min-w-0 flex-1">
          <p className="font-bold truncate">{tr.guide.storeName}</p>
          <p className="text-fg-subtle truncate">chromewebstore.google.com</p>
        </div>
        <Target className="flex-shrink-0">
          <span className="inline-flex items-center h-7 px-3 rounded-full bg-[#1a73e8] text-white font-bold">{tr.guide.addToChrome}</span>
        </Target>
      </div>
    </Frame>
  );
}

/** 図の中の番号（押す順番） */
function Badge({ n }: { n: number }) {
  return <span aria-hidden="true" className="flex-shrink-0 w-4 h-4 rounded-full bg-accent-solid text-on-accent text-[10px] font-bold flex items-center justify-center tabular-nums">{n}</span>;
}

function PinFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.pinFigure}>
      {/* Chrome の右上（アドレスバーの右端に、☆・パズル・自分のアイコン・︙ が並ぶ） */}
      <div className="flex items-center gap-1.5">
        <div className="flex-1 min-w-0 h-7 rounded-full bg-surface border border-line px-3 flex items-center justify-between text-fg-subtle">
          <span className="truncate">lms-tokyo.iput.ac.jp</span>
          <span aria-hidden="true">☆</span>
        </div>
        <Badge n={1} />
        <Target className="flex-shrink-0">
          <span className="w-7 h-7 rounded-full flex items-center justify-center text-fg"><MdOutlineExtension size={18} /></span>
        </Target>
        <span aria-hidden="true" className="flex-shrink-0 w-5 h-5 rounded-full bg-line" />
        <span aria-hidden="true" className="flex-shrink-0 text-fg-muted font-bold">⋮</span>
      </div>
      <div className="mt-2 ml-auto mr-8 w-56 rounded-md bg-surface border border-line shadow-sm py-1">
        <p className="px-3 py-1 text-fg-subtle">{tr.guide.extensions}</p>
        <div className="flex items-center gap-2 px-3 py-1.5">
          <img src={ICON} alt="" className="w-4 h-4" />
          <span className="flex-1 truncate">TOTP Autofill</span>
          <Badge n={2} />
          <Target><span className="flex items-center justify-center w-6 h-6 text-fg-muted"><PinIcon /></span></Target>
        </div>
      </div>
    </Frame>
  );
}

function LmsKeyFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.lmsKeyFigure}>
      <div className="rounded-md bg-surface border border-line p-3">
        <p className="font-bold">{tr.guide.lmsSetupTitle}</p>
        {/* 実際の画面と同じ並び: 1. デバイス名 → 2. QR コード（の下のリンク）→ 3. 認証コード（手順 6 で使う） */}
        <p className="mt-2.5 font-semibold">{tr.guide.lmsStep1}</p>
        <div className="mt-1 flex items-center gap-2">
          <span className="w-16 flex-shrink-0 text-fg-muted">{tr.guide.deviceName}</span>
          <Badge n={1} />
          <Target className="flex-1 min-w-0"><span className={FIELD}>{tr.guide.deviceExample}</span></Target>
        </div>
        <p className="mt-3 font-semibold">{tr.guide.lmsStep2}</p>
        <div className="mt-1.5 flex items-center gap-3">
          {/* QR コードのかわりの模様 */}
          <span aria-hidden="true" className="flex-shrink-0 w-10 h-10 rounded-sm border-4 border-double border-fg-muted bg-[repeating-linear-gradient(45deg,var(--color-fg-subtle)_0_3px,transparent_3px_6px)]" />
          <Badge n={2} />
          <Target><span className="px-1 text-link font-semibold">{tr.guide.enterManually}</span></Target>
        </div>
        {/* リンクを押すと、下に表が出る（秘密鍵・アカウント・モード）。例の鍵は架空のもの */}
        <div className="mt-2 sm:ml-[3.25rem] rounded border border-line divide-y divide-line">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <span className="w-14 flex-shrink-0 text-fg-muted">{tr.guide.secretKey}</span>
            <Target><span className="inline-flex items-center h-6 px-1.5 rounded bg-accent-soft font-mono italic tracking-wider whitespace-nowrap">XXXX XXXX XXXX XXXX</span></Target>
          </div>
          {/* 秘密鍵をなぞって選び、コピーする */}
          <div className="flex items-center gap-1.5 px-2 py-1.5 bg-accent-soft/60">
            <Badge n={3} />
            <FiArrowUp size={13} className="text-accent" aria-hidden="true" />
            <span className="inline-flex items-center gap-1 font-bold text-accent"><FiCopy size={13} aria-hidden="true" />{tr.guide.selectCopy}</span>
          </div>
          <div className="flex items-center gap-2 px-2 py-1.5 text-fg-muted">
            <span className="w-14 flex-shrink-0">{tr.guide.mode}</span><span>{tr.guide.timeBased}</span>
          </div>
        </div>
      </div>
    </Frame>
  );
}

function AddFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.addFigure}>
      <AddressBar text="lms-tokyo.iput.ac.jp"><img src={ICON} alt="" className="w-4 h-4" /></AddressBar>
      <Popup>
        <Target className="block"><span className={BUTTON}>＋ {tr.guide.addAccount}</span></Target>
      </Popup>
    </Frame>
  );
}

function KeyFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.keyFigure}>
      <div className="rounded-md bg-surface border border-line">
        <div className="px-3 py-2 border-b border-line font-bold">{tr.guide.addAccount}</div>
        <div className="p-3 space-y-2.5">
          <div>
            <p className="font-semibold mb-1">{tr.guide.totpSecret}</p>
            <Target className="block"><span className={`${FIELD} font-mono tracking-wider`}>XXXX XXXX XXXX XXXX</span></Target>
          </div>
          <div>
            <p className="font-semibold mb-1">{tr.guide.autofillUrl}</p>
            {/* 入れる URL。図の中でも、右端のボタンで実際にコピーできる */}
            <Target className="block select-text"><CopyField value={MFA_URL} /></Target>
          </div>
          <Target className="block"><span className={BUTTON}>{tr.guide.save}</span></Target>
        </div>
      </div>
    </Frame>
  );
}

function CopyFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.copyFigure}>
      <Popup>
        <Target className="block">
          <span className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5">
            <span className="flex-1 min-w-0 truncate font-semibold">lms-tokyo.iput.ac.jp</span>
            <span className="text-base font-bold tabular-nums text-accent">139 592</span>
          </span>
        </Target>
      </Popup>
      <div className="mt-3 rounded-md bg-surface border border-line p-3">
        <p className="font-semibold mb-1">{tr.guide.verificationCode}</p>
        <span className="flex items-center h-7 px-2 rounded-md border border-line bg-surface-2 text-fg font-bold tracking-[0.2em] tabular-nums">139592</span>
        <Target className="block mt-2.5"><span className="flex items-center justify-center h-8 rounded-md bg-accent-solid text-on-accent font-bold">{tr.guide.saveChanges}</span></Target>
      </div>
    </Frame>
  );
}

function DoneFigure() {
  const tr = useT();
  return (
    <Frame label={tr.guide.doneFigure}>
      <div className="rounded-md bg-surface border border-line p-3">
        <p className="font-bold">{tr.guide.twoStep}</p>
        <p className="mt-2 font-semibold mb-1">{tr.guide.confirmCode}</p>
        <span className="flex items-center h-8 px-2 rounded-md border-2 border-accent text-base font-bold tracking-[0.3em] tabular-nums">139592</span>
        <p className="mt-1.5 text-accent font-semibold">{tr.guide.autoFilled}</p>
      </div>
    </Frame>
  );
}

// ---------------------------------------------------------------- 手順

/** 押す順番（ボタンの名前を矢印でつなぐ） */
function Path({ items }: { items: ReactNode[] }) {
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-x-1 gap-y-1.5">
      {items.map((item, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          {i > 0 && <FiChevronRight size={14} className="text-fg-subtle" aria-label="→" />}
          <span className="inline-flex items-center gap-1 min-h-6 py-0.5 px-2 rounded border border-line bg-surface-2 text-[13px] font-semibold text-fg">{item}</span>
        </span>
      ))}
    </span>
  );
}

/** 文字列と、それをコピーするボタン（拡張機能の画面に貼り付けるもの） */
function CopyField({ value }: { value: string }) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(tr.guide.copied);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(tr.guide.copyFailed);
    }
  };
  // よくある形: 読み取り専用の入力欄と、右端のコピーのアイコン（押すとチェックの印に変わる）。欄を押すと全体が選ばれる。
  // 図の中でここだけ実際に使えるので、アクセント色で目立たせる
  return (
    <span className="block relative">
      <input
        type="text"
        readOnly
        value={value}
        aria-label={tr.guide.mfaUrlLabel}
        onFocus={(e) => e.currentTarget.select()}
        className="block w-full h-7 pl-2 pr-8 rounded-md border border-accent bg-accent-soft text-xs font-semibold text-accent truncate focus:outline-none"
      />
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? tr.guide.copied : tr.guide.copyUrl}
        title={copied ? tr.guide.copied : tr.guide.copy}
        className="absolute right-0.5 top-0.5 w-6 h-6 rounded flex items-center justify-center text-accent hover:bg-surface transition-colors"
      >
        {copied ? <FiCheck size={14} aria-hidden="true" /> : <FiCopy size={14} aria-hidden="true" />}
      </button>
    </span>
  );
}

/** 手順の補足（小さく） */
function Note({ children }: { children: ReactNode }) {
  return <span className="block mt-1.5 text-[13px] text-fg-muted">{children}</span>;
}

/** ほかのサイトを開くリンク（ふつうのリンクと同じく、リンクの色＋下線。別のタブで開く印を付ける） */
function OpenLink({ href, children }: { href: string; children: ReactNode }) {
  // ストアのページは、画面と同じ言語で開く
  const lang = useLang();
  const url = href.startsWith('https://chromewebstore.google.com/') ? `${href}?hl=${lang}` : href;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer"
      className="mt-1 inline-flex items-center gap-1 text-[15px] font-semibold text-link underline underline-offset-4 decoration-1 hover:decoration-2">
      {children}
      <FiExternalLink size={14} aria-hidden="true" />
    </a>
  );
}

type Step = { title: ReactNode; action?: ReactNode; path?: ReactNode[]; note?: ReactNode; figure?: ReactNode };

/** 図の中の太字（手順の題名のうち強調するところ） */
const bold = ([pre, b, post]: readonly string[]) => <>{pre}<b>{b}</b>{post}</>;

const pcSteps = (tr: Dict): Step[] => [
  {
    title: bold(tr.guide.s1Title),
    action: <OpenLink href={STORE_URL}>{tr.guide.s1Link}</OpenLink>,
    figure: <StoreFigure />,
  },
  {
    title: tr.guide.s2Title,
    path: [
      <><MdOutlineExtension size={15} aria-hidden="true" />{tr.guide.s2Path[0]}</>,
      <><PinIcon />{tr.guide.s2Path[1]}</>,
    ],
    note: tr.guide.s2Note,
    figure: <PinFigure />,
  },
  {
    title: tr.guide.s3Title,
    action: <OpenLink href={MFA_PREFS_URL}>{tr.guide.s3Link}</OpenLink>,
    path: [...tr.guide.s3Path],
    note: tr.guide.s3Note,
    figure: <LmsKeyFigure />,
  },
  { title: tr.guide.s4Title, path: [...tr.guide.s4Path], figure: <AddFigure /> },
  {
    title: tr.guide.s5Title,
    path: [...tr.guide.s5Path],
    note: tr.guide.s5Note,
    figure: <KeyFigure />,
  },
  { title: tr.guide.s6Title, path: [...tr.guide.s6Path], figure: <CopyFigure /> },
  { title: bold(tr.guide.s7Title), figure: <DoneFigure /> },
  // 役に立ったら、ストアでの評価をお願いする（星の数を指定したり、お礼を付けたりはしない。ストアのポリシーで禁止されている）
  {
    title: tr.guide.s8Title,
    action: <OpenLink href={REVIEW_URL}>{tr.guide.s8Link}</OpenLink>,
  },
];

const qrStep = (tr: Dict): Step => ({ title: tr.guide.qrTitle, path: [...tr.guide.qrPath] });

const iphoneSteps = (tr: Dict): Step[] => [
  qrStep(tr),
  {
    title: tr.guide.i2Title,
    path: [...tr.guide.i2Path],
    note: <>{tr.guide.i2NotePre}<code className="font-mono whitespace-nowrap">lms-tokyo.iput.ac.jp</code>{tr.guide.i2NotePost}</>,
  },
  { title: tr.guide.i3Title, path: [...tr.guide.i3Path] },
];

const androidSteps = (tr: Dict): Step[] => [
  qrStep(tr),
  { title: tr.guide.a2Title, path: [...tr.guide.a2Path] },
  {
    title: tr.guide.a3Title,
    path: [...tr.guide.a3Path],
    note: tr.guide.a3Note,
  },
  { title: tr.guide.i3Title, path: [...tr.guide.a4Path] },
];

function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="mt-3 space-y-5 text-[15px] leading-relaxed text-fg">
      {steps.map((step, i) => (
        <li key={i} className="flex gap-3">
          <span className="flex-shrink-0 mt-0.5 w-6 h-6 rounded-full bg-accent-solid text-on-accent text-sm font-bold flex items-center justify-center tabular-nums">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{step.title}</p>
            {step.action && <div>{step.action}</div>}
            {step.path && <Path items={step.path} />}
            {step.note && <Note>{step.note}</Note>}
            {step.figure}
          </div>
        </li>
      ))}
    </ol>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h4 className="mt-6 pb-1.5 border-b border-line text-base font-bold text-fg">{children}</h4>;
}

/** ガイドの本文 */
export default function LmsFastLoginGuide() {
  const tr = useT();
  const [phone, setPhone] = useState<'iphone' | 'android'>('iphone');
  return (
    <div>
      <SectionTitle>{tr.guide.pc}</SectionTitle>
      <StepList steps={pcSteps(tr)} />

      <SectionTitle>{tr.guide.phone}</SectionTitle>
      <div role="tablist" aria-label={tr.guide.phoneKind} className="mt-3 inline-flex rounded-md border border-line p-0.5 bg-surface-2">
        {([['iphone', 'iPhone'], ['android', 'Android']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={phone === id} onClick={() => setPhone(id)}
            className={`h-8 px-4 rounded text-sm font-bold transition-colors ${phone === id ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg'}`}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        <StepList steps={phone === 'iphone' ? iphoneSteps(tr) : androidSteps(tr)} />
      </div>

      <p className="mt-6 flex gap-2 text-sm leading-relaxed text-fg-muted">
        <FiShield size={16} className="flex-shrink-0 mt-0.5 text-accent" aria-hidden="true" />
        <span>{tr.guide.safety}</span>
      </p>
    </div>
  );
}
