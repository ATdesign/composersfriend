/**
 * The widgets page: every element of the view layer, wired by attributes
 * alone. The script only loads the library and writes down the events the
 * elements send, so that a person, or a script, can see them.
 */

import '../src/ui/index.ts';

const log = document.getElementById('log');
const lines: string[] = [];

for (const type of [
  'cf-key-change',
  'cf-pentatonic-change',
  'cf-chord-pick',
  'cf-chord-change',
  'cf-chord-add',
  'cf-pick',
  'cf-range-change',
]) {
  document.addEventListener(type, (event) => {
    const source = (event.target as Element).tagName.toLowerCase();
    lines.unshift(`${type} from <${source}>: ${JSON.stringify((event as CustomEvent).detail)}`);
    if (log !== null) {
      log.textContent = lines.slice(0, 8).join('\n');
    }
  });
}
