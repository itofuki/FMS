import { describe, it, expect } from 'vitest';
import { visibleRegion } from './useCameraZoom';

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
