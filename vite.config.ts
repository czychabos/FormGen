import { cpSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

for (const part of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) cpSync(`node_modules/pdfjs-dist/${part}`, `public/pdfjs/${part}`, { recursive: true });
for (const file of ['tesseract.js/dist/worker.min.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract.js-core/LICENSE', '@tesseract.js-data/pol/4.0.0_best_int/pol.traineddata.gz'])
  cpSync(`node_modules/${file}`, `public/ocr/${file.split('/').pop()}`);

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { target: 'chrome130', chunkSizeWarningLimit: 3000 },
});
