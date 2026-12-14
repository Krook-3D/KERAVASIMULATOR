/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The game server (server/, port 8787) behind the same origin, so the session cookie just works.
  server: {
    proxy: {
      '/api': { target: 'http://localhost:8787' },
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
  test: {
    // server/ has its own runner and config (one database, files run in turn): `cd server && npm test`
    exclude: ['**/node_modules/**', '**/dist/**', 'server/**'],
  },
  build: {
    // three.js is large; keep it in its own cacheable chunk.
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: { manualChunks: { three: ['three', '@react-three/fiber', '@react-three/drei'] } },
    },
  },
});
