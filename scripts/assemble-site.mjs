/**
 * Adds to dist/ what the build of the application does not produce:
 *
 *  - the first version of the page, under legacy/, with the script, the
 *    styles and the drawings it loads at the addresses they always had;
 *  - js/composer-tools.js in particular, which pages outside this site load;
 *  - the piano samples and their README, which carries the licence;
 *  - the example pages.
 *
 * Run after the builds (see "build" in package.json).
 */

import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const site = join(root, 'dist');

/** Folders and files that are served as they are, at the address they have in the repository. */
const SERVED_AS_IS = [
  'js',
  'css',
  'svg',
  'images',
  'fonts',
  'sounds',
  'legacy',
  'examples',
  'favicon.ico',
];

if (!existsSync(site)) {
  throw new Error('dist/ does not exist: build the site first (npm run build:site)');
}

for (const name of SERVED_AS_IS) {
  const from = join(root, name);
  if (!existsSync(from)) {
    continue;
  }
  mkdirSync(dirname(join(site, name)), { recursive: true });
  cpSync(from, join(site, name), { recursive: true });
  console.log(`copied ${name}`);
}
