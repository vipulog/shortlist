import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiPort = process.env['API_PORT']?.trim() || '3000';

const apiProxy = {
  '/api': {
    target: `http://127.0.0.1:${apiPort}`,
    changeOrigin: false,
  },
};

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  const proxy = demo ? {} : apiProxy;
  return {
    plugins: [react(), tailwindcss()],
    base: demo ? './' : '/',
    build: { outDir: demo ? 'demo/dist' : 'dist' },
    server: {
      fs: { allow: ['../..'] },
      proxy,
    },
    preview: { proxy },
  };
});
