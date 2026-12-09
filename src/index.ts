/**
 * Everything the library has, in one entry: the headless core, sound and
 * MIDI, the elements, and the application element built from them.
 *
 * A bundler user takes the layer they need (core, audio or ui). This entry is
 * what the script-tag bundle is made from: one file that puts the whole
 * library under the global name ComposersFriend and registers the elements.
 */

export * from './app/cf-app.ts';
export * from './audio/index.ts';
export * from './core/index.ts';
export * from './ui/index.ts';

import './app/main.ts';
