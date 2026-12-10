import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * The site: the three application pages with everything they load. Composer's
 * Friend is the page at the root, Sax Player's Friend the one under sax/ and
 * Flute Player's Friend the one under flute/.
 *
 * `npm run dev` serves the repository as it is, so the pages under dev/ and
 * the old page under legacy/ work from the same server. `npm run build:site`
 * writes the application to dist/; scripts/assemble-site.mjs then adds what
 * the build does not know about (the old page, the old script, the samples).
 *
 * Addresses are relative, so the site works at the root of a domain and in a
 * folder, as on GitHub Pages.
 */
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        sax: fileURLToPath(new URL('./sax/index.html', import.meta.url)),
        flute: fileURLToPath(new URL('./flute/index.html', import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
