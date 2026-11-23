import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxy = {
    '/api': {target: env.API_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true},
    '/staff/socket.io': {target: env.STAFF_PROXY_TARGET || 'http://127.0.0.1:3005', ws: true},
  };
  return {
    plugins: [react()],
    server: {host: '127.0.0.1', port: 5175, strictPort: true, proxy},
    preview: {host: '127.0.0.1', port: 4175, strictPort: true, proxy},
  };
});
