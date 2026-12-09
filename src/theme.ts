/* src/theme.ts
 * Mantine のテーマ（ブラウザの main.tsx と、ビルド時に HTML を作る entry-prerender.tsx の両方で使う）。
 */
import { createTheme, type MantineColorsTuple } from '@mantine/core';

// アクセント（シアン）。Tailwind の cyan-50〜900。index.css の --accent-solid と揃える
const brand: MantineColorsTuple = [
  '#ecfeff', '#cffafe', '#a5f3fc', '#67e8f9', '#22d3ee',
  '#06b6d4', '#0891b2', '#0e7490', '#155e75', '#164e63',
];

// ダークモードの中間色。index.css のダーク用トークン（--bg / --surface など）と揃える
const dark: MantineColorsTuple = [
  '#e2e8f0', '#cbd5e1', '#94a3b8', '#64748b', '#475569',
  '#334155', '#1e293b', '#0f172a', '#020617', '#01040f',
];

export const theme = createTheme({
  fontFamily: '"Noto Sans JP", sans-serif',
  primaryColor: 'brand',
  primaryShade: { light: 7, dark: 6 },
  colors: { brand, dark },
  defaultRadius: 'md',
});
