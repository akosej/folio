import { defineConfig } from 'vite';
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Bundle PDF.js resources locally, including fonts and image decoders; no CDN.
for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const destination = fileURLToPath(new URL('./public/pdfjs/' + directory, import.meta.url));
  mkdirSync(destination, { recursive: true });
  cpSync(fileURLToPath(new URL('./node_modules/pdfjs-dist/' + directory, import.meta.url)), destination, { recursive: true });
}
export default defineConfig({});
