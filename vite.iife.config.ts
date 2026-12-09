import { defineConfig } from 'vite';

/**
 * The library as one script: everything, Tone.js included, under the global
 * name ComposersFriend. A page needs a single <script> tag and can use the
 * elements at once. Written to dist/lib/.
 */
export default defineConfig({
  build: {
    outDir: 'dist/lib',
    emptyOutDir: false,
    lib: {
      entry: 'src/index.ts',
      name: 'ComposersFriend',
      formats: ['iife'],
      fileName: () => 'composers-friend.iife.js',
    },
  },
});
