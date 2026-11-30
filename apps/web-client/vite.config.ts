import { fileURLToPath, URL } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // Solo se carga el .env de este workspace, nunca el .env raíz con secretos.
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), '');
  const proxy = { '/api': { target: env.API_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true }, '/staff/socket.io':{target:env.STAFF_PROXY_TARGET||'http://127.0.0.1:3005',ws:true}, '/cashier/socket.io':{target:env.CASHIER_PROXY_TARGET||'http://127.0.0.1:3006',ws:true,changeOrigin:false}, '/kitchen/socket.io':{target:env.KITCHEN_PROXY_TARGET||'http://127.0.0.1:3004',ws:true,changeOrigin:false} };
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }, dedupe: ['react', 'react-dom'] },
    server: { host: env.DEV_HOST || '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      restoreMocks: true,
    },
  };
});
