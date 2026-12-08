import { describe, it, expect } from 'vitest';
import { clampZoom, pinchZoom, rectToRegion, visibleRegion } from './useCameraZoom';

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

describe('rectToRegion（画面の四角が、元の映像のどこか）', () => {
  // 1920×1080 の映像を、400×300 の箱に object-cover で出す（拡大 300/1080、左右が切れる）
  const size = { width: 1920, height: 1080 };
  const box = { left: 0, top: 0, width: 400, height: 300 };
  it('箱の真ん中の 100×100 は、映像の真ん中', () => {
    const r = rectToRegion(size, box, { left: 150, top: 100, width: 100, height: 100 });
    expect(r.x + r.w / 2).toBeCloseTo(0.5);
    expect(r.y + r.h / 2).toBeCloseTo(0.5);
    expect(r.h).toBeCloseTo(1 / 3);
    expect(r.w * 1920).toBeCloseTo(r.h * 1080);
  });
  it('2 倍に拡大した箱（transform 込みの位置）でも、見えている四角の位置になる', () => {
    const zoomed = { left: -200, top: -150, width: 800, height: 600 };
    const r = rectToRegion(size, zoomed, { left: 150, top: 100, width: 100, height: 100 });
    expect(r.h).toBeCloseTo(1 / 6);
    expect(r.x + r.w / 2).toBeCloseTo(0.5);
  });
  it('映像の外にはみ出す分は切る', () => {
    // 映像は箱より左右に約 67px ずつ広い。それより外へ出た分を切る
    const r = rectToRegion(size, box, { left: -150, top: -50, width: 200, height: 100 });
    expect(r.x).toBe(0);
    expect(r.y).toBe(0);
  });
});
