/* src/hooks/useCameraZoom.ts
 * 出席のカメラのズーム。2 本指のピンチ（パソコンはトラックパッドのピンチ）で拡大・縮小する（倍率の表示やボタンは出さない）。
 *   - 端末のカメラがズームに対応していれば（Android の Chrome など）、カメラのズームを使う（画質がよい）
 *   - 対応していなければ（iPhone の Safari など）、映像を拡大して見せる（digital）。読み取るときは、見えている範囲だけを読む
 * どちらでも、画面に見えている範囲と、読む範囲がそろう（visibleRegion）。
 * ライト（torch）も、端末のカメラが対応していれば点けられる（Android の Chrome など。iPhone の Safari は対応していない）。
 */
import { useCallback, useRef, useState } from 'react';

/** 映像を拡大するときの上限（これより大きくすると、粗くて読めない） */
const DIGITAL_MAX = 5;
/** カメラのズームを使うときの上限 */
const HW_MAX = 10;

/** カメラのズームの範囲（TypeScript の型にはまだない） */
type ZoomCaps = { min: number; max: number };
export type ZoomRange = { min: number; max: number };

/** 映像のうち、画面に見えている範囲（元の映像に対する割合）。object-cover で端が切れている分と、拡大した分を除く */
export function visibleRegion(video: HTMLVideoElement, digital: number) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const scale = Math.max(video.clientWidth / vw, video.clientHeight / vh) || 1;
  const w = Math.min(1, video.clientWidth / scale / vw) / digital;
  const h = Math.min(1, video.clientHeight / scale / vh) / digital;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

type Box = { left: number; top: number; width: number; height: number };

/**
 * 画面の上の四角（目印など）が、元の映像のどこにあたるか（元の映像に対する割合。映像の外にはみ出す分は切る）。
 * box は video の画面での位置（getBoundingClientRect。拡大の transform も入る）。映像は box いっぱいに object-cover で出ている
 */
export function rectToRegion(videoSize: { width: number; height: number }, box: Box, rect: Box) {
  const s = Math.max(box.width / videoSize.width, box.height / videoSize.height);
  const offX = (box.width - videoSize.width * s) / 2, offY = (box.height - videoSize.height * s) / 2;
  const toX = (px: number) => Math.min(1, Math.max(0, (px - box.left - offX) / s / videoSize.width));
  const toY = (py: number) => Math.min(1, Math.max(0, (py - box.top - offY) / s / videoSize.height));
  const x0 = toX(rect.left), x1 = toX(rect.left + rect.width);
  const y0 = toY(rect.top), y1 = toY(rect.top + rect.height);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** 倍率を範囲に収め、0.01 刻みにする */
export const clampZoom = (z: number, r: ZoomRange) => Math.round(Math.min(r.max, Math.max(r.min, z)) * 100) / 100;

/** ピンチの倍率: 指を置いたときの倍率 × 指の間隔の伸び */
export const pinchZoom = (startZoom: number, startDist: number, dist: number, r: ZoomRange) =>
  clampZoom(startZoom * (dist / Math.max(1, startDist)), r);

const distance = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

export function useCameraZoom() {
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const zoomRef = useRef(1);
  // カメラのズームが使えるか（使えなければ映像を拡大する）
  const [hw, setHw] = useState(false);
  const hwRef = useRef(false);
  const [zoom, setZoomState] = useState(1);
  const rangeRef = useRef<ZoomRange>({ min: 1, max: DIGITAL_MAX });
  /** 映像を拡大している倍率（カメラのズームを使っているときは 1）。読み取りの繰り返しの中から見る */
  const digitalRef = useRef(1);
  // カメラのズームは、前の切り替えが終わってから次を入れる（ピンチで続けて変えても詰まらないように）
  const applying = useRef(false);
  const pending = useRef<number | null>(null);
  // ライト
  const [torchSupported, setTorchSupported] = useState(false);
  const [torch, setTorch] = useState(false);
  const torchRef = useRef(false);

  const applyHw = useCallback((z: number) => {
    const track = trackRef.current;
    if (!track) return;
    if (applying.current) { pending.current = z; return; }
    applying.current = true;
    track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] })
      .catch(() => { /* 合わせられなくても映像は出る */ })
      .finally(() => {
        applying.current = false;
        const next = pending.current;
        pending.current = null;
        if (next !== null && next !== z) applyHw(next);
      });
  }, []);

  /** カメラを起動したら呼ぶ。ズームに対応していればカメラのズームを使い、いまの倍率に合わせる */
  const attach = useCallback((stream: MediaStream) => {
    const track = stream.getVideoTracks()[0] ?? null;
    trackRef.current = track;
    const allCaps = track?.getCapabilities?.() as { zoom?: ZoomCaps; torch?: boolean } | undefined;
    const caps = allCaps?.zoom;
    setTorchSupported(allCaps?.torch === true);
    // 撮り直しなどでカメラを起動し直したときも、点けていたライトは点けたままにする
    if (allCaps?.torch === true && torchRef.current) {
      track!.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] }).catch(() => {});
    }
    const useHw = !!caps && caps.max >= 2;
    hwRef.current = useHw;
    setHw(useHw);
    rangeRef.current = useHw ? { min: Math.max(1, caps.min), max: Math.min(HW_MAX, caps.max) } : { min: 1, max: DIGITAL_MAX };
    const z = clampZoom(zoomRef.current, rangeRef.current);
    zoomRef.current = z;
    setZoomState(z);
    digitalRef.current = useHw ? 1 : z;
    if (useHw && z !== 1) applyHw(z);
  }, [applyHw]);

  const setZoom = useCallback((value: number) => {
    const z = clampZoom(value, rangeRef.current);
    if (z === zoomRef.current) return;
    zoomRef.current = z;
    setZoomState(z);
    digitalRef.current = hwRef.current ? 1 : z;
    if (hwRef.current) applyHw(z);
  }, [applyHw]);

  /**
   * ピンチを受け付ける要素に付ける ref。2 本指の間隔に合わせて倍率を変える。
   * パソコンのトラックパッドのピンチ（ctrl を押したホイール）でも変える。ページ全体は拡大しない
   */
  const pinchRef = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    let start: { zoom: number; dist: number } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) start = { zoom: zoomRef.current, dist: distance(e.touches) };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !start) return;
      e.preventDefault();
      setZoom(pinchZoom(start.zoom, start.dist, distance(e.touches), rangeRef.current));
    };
    const onTouchEnd = (e: TouchEvent) => { if (e.touches.length < 2) start = null; };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(zoomRef.current * Math.exp(-e.deltaY / 100));
    };
    // iPhone の Safari が、ページ全体を拡大しようとするのを止める
    const onGesture = (e: Event) => e.preventDefault();
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGesture);
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGesture);
    };
  }, [setZoom]);

  /** ライトを点ける・消す */
  const toggleTorch = useCallback(() => {
    const on = !torchRef.current;
    torchRef.current = on;
    setTorch(on);
    trackRef.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).catch(() => {
      torchRef.current = false;
      setTorch(false);
    });
  }, []);

  return { zoom, setZoom, attach, pinchRef, digital: hw ? 1 : zoom, digitalRef, torchSupported, torch, toggleTorch };
}
