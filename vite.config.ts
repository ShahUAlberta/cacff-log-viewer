import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Everything (scripts, styles, the background worker) is put into one HTML file.
// scripts/check-build.mjs then adds a strict Content Security Policy to it.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: 'es2022',
    modulePreload: false,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    sourcemap: false,
    reportCompressedSize: false,
  },
  // A classic (not module) worker. Browsers refuse to start a module worker when the page
  // is opened straight from disk, and the offline copy must work that way.
  worker: { format: 'iife' },
});
