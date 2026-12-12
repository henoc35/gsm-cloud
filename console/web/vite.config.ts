import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { mockApi } from './mock/server.ts';

/**
 * `npm run dev`  → proxies /api to the real console API (CONSOLE_API, default http://localhost:3100).
 * `npm run mock` → serves /api from an in-memory mock (dev only; never part of the production build).
 * `npm run build` → static files that call /api on the same origin.
 */
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), ...(mode === 'mock' ? [mockApi()] : [])],
  server: {
    port: 5180,
    proxy: mode === 'mock' ? undefined : { '/api': { target: process.env.CONSOLE_API ?? 'http://localhost:3100', changeOrigin: false } },
  },
  // Two pages: the staff console (index.html) and the customer portal (portal.html, served for /signup, /login, /app/*).
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 400, rollupOptions: { input: { console: 'index.html', portal: 'portal.html' } } },
}));
