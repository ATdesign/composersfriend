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
          name: 'legacy',
          environment: 'node',
          include: ['tests/legacy/**/*.test.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/core/testing/**'],
      thresholds: {
        'src/core/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
      },
    },
  },
});
