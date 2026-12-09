// vite.config.ts

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from 'vite-plugin-pwa';

// https://vite.dev/config/
// isSsrBuild: ビルドのときにログイン画面の HTML を作るための build（scripts/prerender.mjs）。そのときは PWA の仕組みを作らない
export default defineConfig(({ isSsrBuild }) => ({
  // ビルド時に HTML を作るときは、使う部品をすべて 1 つにまとめる（CommonJS の部品を Node から読めるように）
  ssr: { noExternal: true },
  plugins: [
    react(),
    tailwindcss(),
    !isSsrBuild && VitePWA({
      strategies: 'injectManifest', // 🌟 自作の src/sw.ts を使う
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      
      // 🌟 workbox ではなく injectManifest オプションに変更
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,pdf}'],
      },
      
      // 🌟 超重要：これがないと npm run dev (localhost) で動かない
      devOptions: {
        enabled: true,
        type: 'module',
      },

      manifest: {
        name: 'FMS',
        short_name: 'FMS',
        description: 'FMSアプリケーション',
        theme_color: '#1e293b',
        background_color: '#182438',
        display: 'standalone',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ]
}));
