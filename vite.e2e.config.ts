// vite.e2e.config.ts
// キー操作のテスト（npm run test:e2e）で使う開発サーバー。
// Supabase を仮のもの（e2e/fakeSupabase.ts）に差し替え、PWA の仕組みは入れない。
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'e2e-fakes',
      enforce: 'pre',
      resolveId(id) {
        if (/(^|\/)supabaseClient$/.test(id)) return fileURLToPath(new URL('./e2e/fakeSupabase.ts', import.meta.url));
        if (id === 'virtual:pwa-register') return '\0e2e-pwa';
        return null;
      },
      load(id) {
        return id === '\0e2e-pwa' ? 'export const registerSW = () => {};' : null;
      },
    },
  ],
  server: { port: 5188, strictPort: true },
});
