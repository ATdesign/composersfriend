import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

/**
 * The browser the widget tests run in. They drive a browser that is already
 * installed, so nothing has to be downloaded: Edge on Windows, Chrome
 * elsewhere. CF_BROWSER_CHANNEL names another one.
 */
const browserChannel =
  process.env.CF_BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome');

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
          name: 'ui',
          environment: 'node',
          include: ['src/ui/**/*.test.ts', 'src/app/**/*.test.ts', 'src/wind/**/*.test.ts'],
          exclude: ['src/**/*.browser.test.ts'],
        },
      },
      {
        test: {
          name: 'ui-browser',
          include: [
            'src/ui/**/*.browser.test.ts',
            'src/app/**/*.browser.test.ts',
            'src/wind/**/*.browser.test.ts',
          ],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { channel: browserChannel } }),
            instances: [{ browser: 'chromium' }],
            screenshotFailures: false,
          },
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
      include: [
        'src/core/**/*.ts',
        'src/audio/**/*.ts',
        'src/ui/**/*.ts',
        'src/app/**/*.ts',
        'src/wind/**/*.ts',
      ],
      // The last three need a browser or Tone.js: they are checked on the audio check page.
      exclude: [
        'src/**/*.test.ts',
        'src/core/testing/**',
        'src/audio/testing/**',
        'src/ui/testing/**',
        'src/app/testing/**',
        'src/app/main.ts',
        'src/wind/sax.ts',
        'src/wind/flute.ts',
        'src/audio/index.ts',
        'src/audio/browser.ts',
        'src/audio/tone/**',
      ],
      thresholds: {
        'src/core/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/audio/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/ui/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/app/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
        'src/wind/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
      },
    },
  },
});
