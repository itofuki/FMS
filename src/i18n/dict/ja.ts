/* src/i18n/dict/ja.ts
 * 画面の固定の文言（日本語）。英語の辞書（en.ts）はこの形（Dict 型）に合わせるので、訳し忘れは型エラーになる。
 * 値が関数のものは、名前などを埋め込む文言。
 */
export const ja = {
  /** 言語の切り替え（今と違う言語の名前を出す） */
  langSwitch: {
    label: 'English',
    aria: 'English に切り替える',
  },
  theme: {
    label: 'テーマ',
    toDark: 'ダークモードにする',
    toLight: 'ライトモードにする',
    light: 'ライト',
    dark: 'ダーク',
  },
  layout: {
    links: 'リンク',
    newFeature: '（新しい機能があります）',
    accountSettings: (name: string) => `${name}（アカウントの設定）`,
    openMenu: 'メニューを開く',
    settings: '設定',
    debugTime: 'デバッグ時刻',
    debugAttend: '出席テスト（送信なし）',
    reset: '元に戻す',
    openMore: 'その他のメニューを開く',
    moreShowing: (label: string) => `その他（${label}を表示中）`,
  },
  login: {
    title: 'FMS にログイン',
    lead: 'LMS の ID とパスワードを使います',
    reloginLead: 'LMS のログインの有効期限が切れました。もう一度パスワードを入れてください。',
    id: 'LMS の ID',
    password: 'パスワード',
    showPassword: 'パスワードを表示',
    hidePassword: 'パスワードを隠す',
    site: 'LMS のサイト',
    server: '接続先:',
    change: '変更',
    submit: 'ログイン',
    submitting: 'ログイン中...',
    notStored: 'パスワードは FMS に保存されません。',
    failed: 'ログインに失敗しました',
    success: 'ログインしました',
    oldEmail: '以前のメールアドレスが入力されたため消しました。LMS の ID とパスワードを入れてください。',
  },
};

/** 文字列は string、関数は同じ引数の関数として扱う（英語の辞書で別の文言を入れられるように） */
type Widen<T> = {
  [K in keyof T]: T[K] extends string ? string : T[K] extends (...args: infer A) => string ? (...args: A) => string : Widen<T[K]>;
};
export type Dict = Widen<typeof ja>;
