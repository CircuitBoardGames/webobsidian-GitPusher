import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One-off build config for producing a standalone single-file HTML build of
// the WebObsidian frontend (no server). Does not touch vite.config.ts.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  build: {
    outDir: '../dist-singlefile',
    emptyOutDir: true,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 20000,
    assetsInlineLimit: 100000000,
  },
});
