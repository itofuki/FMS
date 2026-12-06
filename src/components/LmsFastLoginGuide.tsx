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

const ICON = '/images/tips/totp-autofill-icon.png';
const STORE_URL = 'https://chromewebstore.google.com/detail/totp-autofill-2fa-code-fi/njoidnfajmpdanoolokbadcndbknhccc?hl=ja';
/** ストアの評価・レビューのページ */
const REVIEW_URL = 'https://chromewebstore.google.com/detail/totp-autofill-2fa-code-fi/njoidnfajmpdanoolokbadcndbknhccc/reviews?hl=ja';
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
  return (
    <Frame label="Chrome ウェブストアのページ">
      <div className="flex items-center gap-3 rounded-md bg-surface border border-line p-3">
        <img src={ICON} alt="" className="w-9 h-9" />
        <div className="min-w-0 flex-1">
          <p className="font-bold truncate">TOTP Autofill - 2段階認証コードを…</p>
          <p className="text-fg-subtle truncate">chromewebstore.google.com</p>
        </div>
        <Target className="flex-shrink-0">
          <span className="inline-flex items-center h-7 px-3 rounded-full bg-[#1a73e8] text-white font-bold">Chrome に追加</span>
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
  return (
    <Frame label="Chrome の右上のパズルのアイコンと、拡張機能のメニューのピン">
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
        <p className="px-3 py-1 text-fg-subtle">拡張機能</p>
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
  return (
    <Frame label="LMS のオーセンティケータアプリのセットアップ画面">
      <div className="rounded-md bg-surface border border-line p-3">
        <p className="font-bold">オーセンティケータアプリをセットアップする</p>
        {/* 実際の画面と同じ並び: 1. デバイス名 → 2. QR コード（の下のリンク）→ 3. 認証コード（手順 6 で使う） */}
        <p className="mt-2.5 font-semibold">1. デバイスにデバイス名を付けます。</p>
        <div className="mt-1 flex items-center gap-2">
          <span className="w-16 flex-shrink-0 text-fg-muted">デバイス名</span>
          <Badge n={1} />
          <Target className="flex-1 min-w-0"><span className={FIELD}>パソコン</span></Target>
        </div>
        <p className="mt-3 font-semibold">2. 認証アプリでQRコードをスキャンします。</p>
        <div className="mt-1.5 flex items-center gap-3">
          {/* QR コードのかわりの模様 */}
          <span aria-hidden="true" className="flex-shrink-0 w-10 h-10 rounded-sm border-4 border-double border-fg-muted bg-[repeating-linear-gradient(45deg,var(--color-fg-subtle)_0_3px,transparent_3px_6px)]" />
          <Badge n={2} />
          <Target><span className="px-1 text-link font-semibold">または手動で詳細を入力する</span></Target>
        </div>
        {/* リンクを押すと、下に表が出る（秘密鍵・アカウント・モード）。例の鍵は架空のもの */}
        <div className="mt-2 sm:ml-[3.25rem] rounded border border-line divide-y divide-line">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <span className="w-14 flex-shrink-0 text-fg-muted">秘密鍵:</span>
            <Target><span className="inline-flex items-center h-6 px-1.5 rounded bg-accent-soft font-mono italic tracking-wider whitespace-nowrap">XXXX XXXX XXXX XXXX</span></Target>
          </div>
          {/* 秘密鍵をなぞって選び、コピーする */}
          <div className="flex items-center gap-1.5 px-2 py-1.5 bg-accent-soft/60">
            <Badge n={3} />
            <FiArrowUp size={13} className="text-accent" aria-hidden="true" />
            <span className="inline-flex items-center gap-1 font-bold text-accent"><FiCopy size={13} aria-hidden="true" />なぞって選び、コピー（Ctrl + C）</span>
          </div>
          <div className="flex items-center gap-2 px-2 py-1.5 text-fg-muted">
            <span className="w-14 flex-shrink-0">モード:</span><span>時間ベース</span>
          </div>
        </div>
      </div>
    </Frame>
  );
}

function AddFigure() {
  return (
    <Frame label="拡張機能を開いて「アカウントを追加」を押すところ">
      <AddressBar text="lms-tokyo.iput.ac.jp"><img src={ICON} alt="" className="w-4 h-4" /></AddressBar>
      <Popup>
        <Target className="block"><span className={BUTTON}>＋ アカウントを追加</span></Target>
      </Popup>
    </Frame>
  );
}

function KeyFigure() {
  return (
    <Frame label="アカウントを追加する画面（URL の欄の右端のボタンで、入れる URL をコピーできる）">
      <div className="rounded-md bg-surface border border-line">
        <div className="px-3 py-2 border-b border-line font-bold">アカウントを追加</div>
        <div className="p-3 space-y-2.5">
          <div>
            <p className="font-semibold mb-1">TOTPシークレットキー</p>
            <Target className="block"><span className={`${FIELD} font-mono tracking-wider`}>XXXX XXXX XXXX XXXX</span></Target>
          </div>
          <div>
            <p className="font-semibold mb-1">自動入力するページのURL</p>
            {/* 入れる URL。図の中でも、右端のボタンで実際にコピーできる */}
            <Target className="block select-text"><CopyField value={MFA_URL} /></Target>
          </div>
          <Target className="block"><span className={BUTTON}>保存</span></Target>
        </div>
      </div>
    </Frame>
  );
}

function CopyFigure() {
  return (
    <Frame label="拡張機能のコードを押してコピーし、LMS の認証コードに貼り付けるところ">
      <Popup>
        <Target className="block">
          <span className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5">
            <span className="flex-1 min-w-0 truncate font-semibold">lms-tokyo.iput.ac.jp</span>
            <span className="text-base font-bold tabular-nums text-accent">139 592</span>
          </span>
        </Target>
      </Popup>
      <div className="mt-3 rounded-md bg-surface border border-line p-3">
        <p className="font-semibold mb-1">認証コード</p>
        <span className="flex items-center h-7 px-2 rounded-md border border-line bg-surface-2 text-fg font-bold tracking-[0.2em] tabular-nums">139592</span>
        <Target className="block mt-2.5"><span className="flex items-center justify-center h-8 rounded-md bg-accent-solid text-on-accent font-bold">変更を保存する</span></Target>
      </div>
    </Frame>
  );
}

function DoneFigure() {
  return (
    <Frame label="コードが自動で入った2段階認証の画面">
      <div className="rounded-md bg-surface border border-line p-3">
        <p className="font-bold">2段階認証</p>
        <p className="mt-2 font-semibold mb-1">確認コード</p>
        <span className="flex items-center h-8 px-2 rounded-md border-2 border-accent text-base font-bold tracking-[0.3em] tabular-nums">139592</span>
        <p className="mt-1.5 text-accent font-semibold">自動で入ります。あとは送信するだけ</p>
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
          <span className="inline-flex items-center gap-1 h-6 px-2 rounded border border-line bg-surface-2 text-[13px] font-semibold text-fg whitespace-nowrap">{item}</span>
        </span>
      ))}
    </span>
  );
}

/** 文字列と、それをコピーするボタン（拡張機能の画面に貼り付けるもの） */
function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success('コピーしました');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('コピーできませんでした。URL をなぞって選び、コピーしてください。');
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
        aria-label="LMS の2段階認証のページの URL"
        onFocus={(e) => e.currentTarget.select()}
        className="block w-full h-7 pl-2 pr-8 rounded-md border border-accent bg-accent-soft text-xs font-semibold text-accent truncate focus:outline-none"
      />
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? 'コピーしました' : 'URL をコピー'}
        title={copied ? 'コピーしました' : 'コピー'}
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
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="mt-1 inline-flex items-center gap-1 text-[15px] font-semibold text-link underline underline-offset-4 decoration-1 hover:decoration-2">
      {children}
      <FiExternalLink size={14} aria-hidden="true" />
    </a>
  );
}

type Step = { title: ReactNode; action?: ReactNode; path?: ReactNode[]; note?: ReactNode; figure?: ReactNode };

const PC_STEPS: Step[] = [
  {
    title: <>ストアを開いて「<b>Chrome に追加</b>」を押す</>,
    action: <OpenLink href={STORE_URL}>Chrome ウェブストアを開く</OpenLink>,
    figure: <StoreFigure />,
  },
  {
    title: 'ツールバーに出す',
    path: [
      <><MdOutlineExtension size={15} aria-hidden="true" />Chrome の右上のパズルのアイコン</>,
      <><PinIcon />TOTP Autofill の横のピン</>,
    ],
    note: 'パズルのアイコンの隣に TOTP Autofill のアイコンが出れば OK です。',
    figure: <PinFigure />,
  },
  {
    title: 'LMS で秘密鍵を出す',
    action: <OpenLink href={MFA_PREFS_URL}>LMS の多要素認証プレファレンスを開く</OpenLink>,
    path: ['オーセンティケータアプリの「管理」', 'セットアップ', 'デバイス名を入れる（例: パソコン）', 'または手動で詳細を入力する'],
    note: (
      <>
        表の「秘密鍵」の英数字をコピー。登録済みのデバイスがあれば先に削除。この画面は開いたままにします（いちばん下の「認証コード」は手順 6 で使います）。
        <span className="block mt-1">リンクで開けないときは、LMS の右上のメニュー › プレファレンス › 多要素認証プレファレンス から開けます。</span>
      </>
    ),
    figure: <LmsKeyFigure />,
  },
  { title: '拡張機能に登録する', path: ['拡張機能のアイコン', 'アカウントを追加'], figure: <AddFigure /> },
  {
    title: '秘密鍵と URL を入れて保存',
    path: ['シークレットキーに貼り付け（Ctrl + V）', '図の URL の欄の右端のボタンでコピー', '拡張機能のアイコンを押して URL の欄に貼り付け', '保存'],
    note: 'URL をコピーしに来ると拡張機能の画面は閉じますが、アイコンを押せば入力の続きから開きます。',
    figure: <KeyFigure />,
  },
  { title: 'LMS にコードを入れて保存', path: ['拡張機能のコードを押す（コピー）', '認証コードに貼り付け', '変更を保存する'], figure: <CopyFigure /> },
  { title: <>完了。次からは<b>コードが自動で入ります</b></>, figure: <DoneFigure /> },
  // 役に立ったら、ストアでの評価をお願いする（星の数を指定したり、お礼を付けたりはしない。ストアのポリシーで禁止されている）
  {
    title: '役に立ったら、ストアで評価をお願いします',
    action: <OpenLink href={REVIEW_URL}>ストアで評価する</OpenLink>,
  },
];

const QR_STEP: Step = { title: 'パソコンで QR コードを出す', path: ['拡張機能の歯車', 'LMS のアカウント', 'QRコードを表示（スマホに移す）'] };

const IPHONE_STEPS: Step[] = [
  QR_STEP,
  {
    title: '「パスワード」アプリで読み取る',
    path: ['LMS のログイン情報', '編集', 'コードを設定', 'カメラでQRコードをスキャン', '✓'],
    note: <>LMS のログイン情報がなければ、「＋」で作ります（Web サイトは <code className="font-mono whitespace-nowrap">lms-tokyo.iput.ac.jp</code>）。</>,
  },
  { title: '完了。入力欄を押すと、キーボードの上にコードが出ます', path: ['入力欄', '「確認コード」'] },
];

const ANDROID_STEPS: Step[] = [
  QR_STEP,
  { title: '「Aegis Authenticator」を入れて読み取る', path: ['＋', 'QRコードをスキャン'] },
  {
    title: '自動入力を Aegis にする',
    path: ['設定', 'パスワードとアカウント', '自動入力サービス', 'Aegis'],
    note: '名前は機種によって違います。Aegis の設定でも「自動入力」をオンにします。',
  },
  { title: '完了。入力欄を押すと、キーボードの上にコードが出ます', path: ['入力欄', '出てきたコード'] },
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
  const [phone, setPhone] = useState<'iphone' | 'android'>('iphone');
  return (
    <div>
      <SectionTitle>パソコン（Chrome）</SectionTitle>
      <StepList steps={PC_STEPS} />

      <SectionTitle>スマホにも入れる（任意）</SectionTitle>
      <div role="tablist" aria-label="スマホの種類" className="mt-3 inline-flex rounded-md border border-line p-0.5 bg-surface-2">
        {([['iphone', 'iPhone'], ['android', 'Android']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={phone === id} onClick={() => setPhone(id)}
            className={`h-8 px-4 rounded text-sm font-bold transition-colors ${phone === id ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg'}`}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        <StepList steps={phone === 'iphone' ? IPHONE_STEPS : ANDROID_STEPS} />
      </div>

      <p className="mt-6 flex gap-2 text-sm leading-relaxed text-fg-muted">
        <FiShield size={16} className="flex-shrink-0 mt-0.5 text-accent" aria-hidden="true" />
        <span>秘密鍵は自分の端末の中にだけ保存され、外には送られません。人には見せないでください。</span>
      </p>
    </div>
  );
}
