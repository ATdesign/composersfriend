import { defineConfig } from 'vite';

/**
 * The development server. It serves the repository as it is: the pages under
 * dev/ load the TypeScript sources directly, and the piano samples come from
 * sounds/. The build of the site and of the library is set up in phase P6.
 */
export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
  },
});
