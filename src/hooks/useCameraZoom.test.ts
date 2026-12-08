import { describe, it, expect } from 'vitest';
import { clampZoom, pinchZoom, visibleRegion } from './useCameraZoom';

// 横 1920×縦 1080 の映像を、横 400×縦 300 の枠に object-cover で出す（左右が切れる）
const video = { videoWidth: 1920, videoHeight: 1080, clientWidth: 400, clientHeight: 300 } as HTMLVideoElement;

describe('visibleRegion（画面に見えている範囲）', () => {
  it('1×: 左右の切れた分を除いた、真ん中の 4:3', () => {
    const r = visibleRegion(video, 1);
    expect(r.h).toBeCloseTo(1);
    expect(r.w).toBeCloseTo(0.75);
    expect(r.x).toBeCloseTo(0.125);
    expect(r.y).toBeCloseTo(0);
  });
  it('2×: その真ん中の半分（縦横とも）', () => {
    const r = visibleRegion(video, 2);
    expect(r.w).toBeCloseTo(0.375);
    expect(r.h).toBeCloseTo(0.5);
    expect(r.x).toBeCloseTo(0.3125);
    expect(r.y).toBeCloseTo(0.25);
  });
});

describe('ピンチの倍率', () => {
  const r = { min: 1, max: 5 };
  it('指の間隔が 2 倍になれば倍率も 2 倍。範囲の外には出ない', () => {
    expect(pinchZoom(1.5, 100, 200, r)).toBe(3);
    expect(pinchZoom(2, 100, 50, r)).toBe(1);
    expect(pinchZoom(3, 100, 400, r)).toBe(5);
    expect(pinchZoom(1, 100, 10, r)).toBe(1);
  });
  it('0.01 刻みにそろえる', () => {
    expect(clampZoom(1.23456, r)).toBe(1.23);
  });
});
