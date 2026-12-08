/* src/hooks/useCameraZoom.ts
 * 出席のカメラのズーム（1× / 2× / 3×）。切り替えのボタンは components/ZoomButtons.tsx。
 *   - 端末のカメラがズームに対応していれば（Android の Chrome など）、カメラのズームを使う（画質がよい）
 *   - 対応していなければ（iPhone の Safari など）、映像を拡大して見せる（digital）。読み取るときは、見えている範囲だけを読む
 * どちらでも、画面に見えている範囲と、読む範囲がそろう（visibleRegion）。
 */
import { useCallback, useRef, useState } from 'react';

const LEVELS = [1, 2, 3];

/** カメラのズームの範囲（TypeScript の型にはまだない） */
type ZoomCaps = { min: number; max: number };

/** 映像のうち、画面に見えている範囲（元の映像に対する割合）。object-cover で端が切れている分と、拡大した分を除く */
export function visibleRegion(video: HTMLVideoElement, digital: number) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const scale = Math.max(video.clientWidth / vw, video.clientHeight / vh) || 1;
  const w = Math.min(1, video.clientWidth / scale / vw) / digital;
  const h = Math.min(1, video.clientHeight / scale / vh) / digital;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const applyZoom = (track: MediaStreamTrack, z: number) =>
  track.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }).catch(() => { /* 合わせられなくても映像は出る */ });

export function useCameraZoom() {
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const zoomRef = useRef(1);
  // カメラのズームが使えるか（使えなければ映像を拡大する）
  const [hw, setHw] = useState(false);
  const hwRef = useRef(false);
  const [zoom, setZoomState] = useState(1);
  const [levels, setLevels] = useState<number[]>(LEVELS);
  /** 映像を拡大している倍率（カメラのズームを使っているときは 1）。読み取りの繰り返しの中から見る */
  const digitalRef = useRef(1);

  /** カメラを起動したら呼ぶ。ズームに対応していればカメラのズームを使い、いまの倍率に合わせる */
  const attach = useCallback((stream: MediaStream) => {
    const track = stream.getVideoTracks()[0] ?? null;
    trackRef.current = track;
    const caps = (track?.getCapabilities?.() as { zoom?: ZoomCaps } | undefined)?.zoom;
    const useHw = !!caps && caps.max >= 2;
    hwRef.current = useHw;
    setHw(useHw);
    setLevels(useHw ? LEVELS.filter((z) => z >= caps.min && z <= caps.max) : LEVELS);
    digitalRef.current = useHw ? 1 : zoomRef.current;
    if (useHw && track && zoomRef.current !== 1) applyZoom(track, zoomRef.current);
  }, []);

  const setZoom = useCallback((z: number) => {
    zoomRef.current = z;
    setZoomState(z);
    digitalRef.current = hwRef.current ? 1 : z;
    if (hwRef.current && trackRef.current) applyZoom(trackRef.current, z);
  }, []);

  return { zoom, levels, setZoom, attach, digital: hw ? 1 : zoom, digitalRef };
}
