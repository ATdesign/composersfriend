import { defineConfig } from 'vite';

/**
 * The site: the application page with everything it loads.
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
