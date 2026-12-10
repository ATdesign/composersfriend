import { defineConfig } from 'vite';

/**
 * The library as ES modules, one file per layer and one for everything, for
 * pages that are built with a bundler or import modules directly. Written to
 * dist/lib/ beside the site.
 */
export default defineConfig({
  build: {
    outDir: 'dist/lib',
    emptyOutDir: false,
    lib: {
      entry: {
        'composers-friend': 'src/index.ts',
        core: 'src/core/index.ts',
        audio: 'src/audio/index.ts',
        ui: 'src/ui/index.ts',
      },
      formats: ['es'],
    },
  },
});
