import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'core',
          environment: 'node',
          include: ['src/core/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'audio',
          environment: 'node',
          include: ['src/audio/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'legacy',
          environment: 'node',
          include: ['tests/legacy/**/*.test.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts', 'src/audio/**/*.ts'],
      // The last three need a browser or Tone.js: they are checked on the audio check page.
      exclude: [
        'src/**/*.test.ts',
        'src/core/testing/**',
        'src/audio/testing/**',
        'src/audio/index.ts',
        'src/audio/browser.ts',
        'src/audio/tone/**',
      ],
      thresholds: {
        'src/core/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/audio/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
      },
    },
  },
});
