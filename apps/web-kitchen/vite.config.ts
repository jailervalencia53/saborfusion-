import { fileURLToPath,URL } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig(({mode})=>{
 const env=loadEnv(mode,fileURLToPath(new URL('.',import.meta.url)),'');
 const proxy={'/api':{target:env.API_PROXY_TARGET||'http://127.0.0.1:3000',changeOrigin:true},'/kitchen/socket.io':{target:env.KITCHEN_PROXY_TARGET||'http://127.0.0.1:3004',ws:true,changeOrigin:false}};
 return {plugins:[react(),tailwindcss()],resolve:{alias:{'@':fileURLToPath(new URL('./src',import.meta.url))},dedupe:['react','react-dom']},server:{host:'127.0.0.1',port:5174,strictPort:true,proxy},preview:{host:'127.0.0.1',port:4174,strictPort:true,proxy},test:{environment:'jsdom',globals:true,setupFiles:['./src/test/setup.ts'],include:['src/**/*.test.{ts,tsx}'],restoreMocks:true}};
});
