import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../dist-debug',
    emptyOutDir: true,
    minify: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 20000,
  },
});
