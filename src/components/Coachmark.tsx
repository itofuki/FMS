/* src/components/Coachmark.tsx
 * 新しい機能のボタンを囲んで、すぐ近くに吹き出しで説明を出す（「ここを押すと○○できます」）。
 * 吹き出しは body の直下に出し、画面に対する位置で置く（右の列の箱などの overflow: hidden で切れないように）。
 * ボタンが見えていないとき（スマホ用・PC 用のどちらかが隠れているとき、画面の外にあるとき）は出さない。
 * フォーカスは奪わない（パスワードの入力のじゃまをしないように）。Esc か「わかった」で閉じる。
 */
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

type Place = { ring: DOMRect; left: number; width: number; arrowX: number; below: boolean; y: number };

/** 吹き出しの幅（px）と、画面の端・ボタンとのすき間 */
const MAX_WIDTH = 288;
const EDGE = 8;
const GAP = 12;
/** 下に出せるかの目安にする吹き出しの高さ */
const EST_HEIGHT = 150;

function placeOf(el: HTMLElement): Place | null {
  // display: none の中（offsetParent がない）や、画面の外にあるときは出さない
  if (!el.offsetParent) return null;
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (r.width === 0 || r.bottom < 0 || r.top > vh) return null;
  const width = Math.min(MAX_WIDTH, vw - EDGE * 2);
  const cx = r.left + r.width / 2;
  const left = Math.min(Math.max(cx - width / 2, EDGE), vw - EDGE - width);
  const arrowX = Math.min(Math.max(cx - left, 16), width - 16);
  const below = r.bottom + GAP + EST_HEIGHT <= vh || r.top < EST_HEIGHT + GAP;
  return { ring: r, left, width, arrowX, below, y: below ? r.bottom + GAP : vh - r.top + GAP };
}

export default function Coachmark({ anchor, id, label, title, body, closeLabel, onClose }: {
  /** 囲むボタン */
  anchor: HTMLElement | null;
  /** 吹き出しの id（ボタンの aria-describedby に使う） */
  id: string;
  /** 読み上げ用の名前（「新しい機能」） */
  label: string;
  title: string;
  body: string;
  closeLabel: string;
  onClose: () => void;
}) {
  const [place, setPlace] = useState<Place | null>(null);

  // スクロール・画面の大きさ・ボタンの大きさが変わったら置き直す（描く前に 1 回）
  useLayoutEffect(() => {
    if (!anchor) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPlace(placeOf(anchor)));
    };
    setPlace(placeOf(anchor));
    window.addEventListener('resize', update);
    document.addEventListener('scroll', update, { capture: true, passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(anchor);
    ro.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      document.removeEventListener('scroll', update, { capture: true });
      ro.disconnect();
    };
  }, [anchor]);

  useEffect(() => {
    if (!place) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [place, onClose]);

  if (!place) return null;
  const { ring } = place;
  return createPortal(
    <>
      {/* ボタンを囲む枠（押すのはボタン自体なので、枠は押せない） */}
      <span
        aria-hidden="true"
        className="fixed z-40 pointer-events-none rounded-lg ring-2 ring-accent"
        style={{ left: ring.left - 3, top: ring.top - 3, width: ring.width + 6, height: ring.height + 6 }}
      />
      <div
        id={id}
        role="note"
        aria-label={label}
        className="fixed z-40 rounded-xl bg-accent-solid text-on-accent shadow-lg px-4 pt-3 pb-3 text-sm"
        style={{ left: place.left, width: place.width, ...(place.below ? { top: place.y } : { bottom: place.y }) }}
      >
        {/* ボタンを指す三角 */}
        <span
          aria-hidden="true"
          className={`absolute w-3 h-3 rotate-45 bg-accent-solid ${place.below ? '-top-1.5' : '-bottom-1.5'}`}
          style={{ left: place.arrowX - 6 }}
        />
        <p className="text-[15px] font-bold [word-break:auto-phrase]">{title}</p>
        <p className="mt-0.5 opacity-95">{body}</p>
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-full bg-surface text-fg text-[13px] font-bold hover:bg-surface-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-on-accent"
          >
            {closeLabel}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
