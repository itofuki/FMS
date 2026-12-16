/* src/lib/push.ts
 * Web Push の購読管理（この端末を通知先として登録 / 解除）
 */
import { supabase } from './supabaseClient';
import { langFromPath, localePath } from '../i18n/lang';
import { dictOf } from '../i18n/dicts';

/** 今開いている画面の言語（通知の文言の言語。端末ごとにサーバーへ登録する） */
const pageLang = () => langFromPath(window.location.pathname);

export type PushState =
  | 'unsupported'      // ブラウザが非対応
  | 'needs-install'    // iOS: ホーム画面に追加したPWAでのみ利用可能
  | 'denied'           // ユーザーが通知をブロックしている
  | 'disabled'         // 未登録
  | 'enabled';         // この端末は登録済み

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const urlB64ToUint8Array = (base64: string) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const getRegistration = () => navigator.serviceWorker.ready;

// Service Worker が未登録だと serviceWorker.ready は永遠に解決しないため、状態確認には期限を付ける
const getRegistrationWithTimeout = (ms = 5000) =>
  Promise.race([
    getRegistration(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);

export async function getPushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  const registration = await getRegistrationWithTimeout();
  if (!registration) return 'unsupported';
  const sub = await registration.pushManager.getSubscription();
  return sub ? 'enabled' : 'disabled';
}

/** 通知の許可を求め、この端末を購読してサーバーに登録する */
export async function enablePush(): Promise<PushState> {
  const vapidPublicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
  if (!vapidPublicKey) throw new Error('VITE_VAPID_PUBLIC_KEY が設定されていません');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'disabled';

  const registration = await getRegistration();
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlB64ToUint8Array(vapidPublicKey),
    }));

  const { error } = await supabase.rpc('register_push_subscription', {
    p_subscription: subscription.toJSON(),
    p_user_agent: navigator.userAgent.slice(0, 300),
    p_lang: pageLang(),
  });
  if (error) throw error;
  return 'enabled';
}

/**
 * この端末がすでに通知の購読をしていれば、今ログインしているアカウントの通知先としてサーバーに登録し直す。
 * アカウントを作り直した（古いアカウントを消した）ときや、同じ端末で別のアカウントに切り替えたときに、
 * 端末では通知がオンなのにサーバーに登録がなく、通知が届かない（テスト通知も失敗する）のを防ぐ。
 * 何度呼んでも同じ（同じ端末の登録は上書きされる）。失敗しても画面は止めない
 */
export async function syncPushSubscription(): Promise<void> {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return;
    const registration = await getRegistrationWithTimeout();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    await supabase.rpc('register_push_subscription', {
      p_subscription: subscription.toJSON(),
      p_user_agent: navigator.userAgent.slice(0, 300),
      p_lang: pageLang(),
    });
  } catch {
    // 通知の登録し直しに失敗しても、ほかの機能には関係ない
  }
}

/**
 * 通知を送る関数（send-push）のエラーを、画面に出せる文にする。
 * サーバーに通知先の登録がないとき（404）は、どうすればよいかを伝える
 */
export async function pushErrorText(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response })?.context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await ctx.clone().json() as { error?: string };
      if (ctx.status === 404) return dictOf(pageLang()).push.notRegistered;
      if (body?.error) return body.error;
    } catch { /* 本文が JSON でないときは下へ */ }
  }
  return error instanceof Error ? error.message : String(error);
}

/** この端末の購読を解除し、サーバーからも削除する */
export async function disablePush(): Promise<PushState> {
  const subscription = await (await getRegistration()).pushManager.getSubscription();
  if (subscription) {
    const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
    if (error) throw error;
    await subscription.unsubscribe();
  }
  return 'disabled';
}

/** 自分あてにテスト通知を送る */
export async function sendTestPush(userId: string) {
  const lang = pageLang();
  const t = dictOf(lang).push;
  const { data, error } = await supabase.functions.invoke('send-push', {
    body: { user_id: userId, title: t.testTitle, body: t.testBody, url: localePath(lang, '/mypage?tab=setting') },
  });
  if (error) throw error;
  return data as { sent: number; failed: number };
}

/**
 * 授業の出席の受付が始まったときの通知を、今すぐ試しに送る（本物と同じ見た目・ボタン・開く場所）。
 * 自分の時間割から、出席ページのある授業（なければ最初の授業）を選んで使う。
 */
export async function sendClassTestPush(userId: string) {
  const { data: rows } = await supabase.rpc('get_effective_timetable', { p_user_id: userId });
  const list = (rows ?? []) as { id: number; name: string; period: number; classroom: string | null; attendance_id: number | null }[];
  const s = list.find((r) => r.attendance_id) ?? list[0];
  const lms = 'https://lms-tokyo.iput.ac.jp';
  const attendUrl = s
    ? (s.attendance_id ? `${lms}/mod/attendance/view.php?id=${s.attendance_id}` : `${lms}/course/view.php?id=${s.id}`)
    : `${lms}/my/`;
  const lang = pageLang();
  const t = dictOf(lang).push;
  const name = s?.name ?? t.classClass;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  // 本文を押したとき（iPhone はこちら）: FMS の時間割を開き、その授業の行（パスワード欄）へ移る
  const fmsUrl = localePath(lang, '/mypage?' + new URLSearchParams({
    tab: 'timetable', attend: '1', name, period: String(s?.period ?? 1),
    start: '', room: s?.classroom ?? '', link: attendUrl,
  }).toString());
  const { data, error } = await supabase.functions.invoke('send-push', {
    body: {
      user_id: userId,
      title: t.classTitle(s?.period ?? 1, name),
      body: t.classBody(s?.classroom ?? null),
      url: fmsUrl,
      tag: 'class:test',
      // ボタンは本物の通知と同じ: スマホは「QR を読み取る」「出席ページ」、PC は「FMS で出席」「LMS の出席ページ」
      actions: mobile
        ? [{ action: 'qr', title: t.scanQr }, { action: 'attend', title: t.attendPage }]
        : [{ action: 'fms', title: t.attendFms }, { action: 'attend', title: t.attendLms }],
      actionUrls: mobile
        ? { qr: localePath(lang, '/mypage?tab=timetable&scan=1'), attend: attendUrl }
        : { fms: fmsUrl, attend: attendUrl },
    },
  });
  if (error) throw error;
  return data as { sent: number; failed: number };
}
