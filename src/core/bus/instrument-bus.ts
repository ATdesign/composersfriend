/**
 * The bus the instruments and the theory widgets talk over.
 *
 * No widget holds a reference to another. Whoever knows something puts it on
 * the bus: the circle of fifths the key, the chord builder its chord, a
 * clicked key or fret a pick. Whoever needs something watches the bus. A page
 * with a single fretboard and nothing else works the same way as the full app,
 * because nothing waits for a partner that may not be there.
 */

import type { NoteDisplay } from '../instruments/display.ts';
import type { AccidentalStyle } from '../pitch/types.ts';
import { type Key, sameKey } from '../theory/keys.ts';
import { keySpelling, type PitchSpelling, styleSpelling } from '../theory/spelling.ts';
import { createHighlightLayers, type HighlightLayers } from './highlight-layers.ts';
import { createPickSet, type PickSet } from './picks.ts';
import { createValue, type ReadonlyValue, type Value } from './value.ts';

/** One of the highlight layers of the apps. */
export type InstrumentLayer = 'scale' | 'builder' | 'selection' | 'playhead';

/**
 * The highlight layers of the apps, from the bottom one to the top one: the
 * chosen scale, the chord in the chord builder, the selected step, and what
 * is playing.
 */
export const INSTRUMENT_LAYERS: readonly InstrumentLayer[] = Object.freeze([
  'scale',
  'builder',
  'selection',
  'playhead',
]);

/** What the instruments and the theory widgets share. */
export interface InstrumentBus {
  /**
   * The key that is chosen, or null. It decides how notes are written
   * everywhere, and anything that shows the key itself (the staff, the map of
   * chord progressions) watches it here.
   */
  readonly key: Value<Key | null>;
  /** The highlights, in layers. */
  readonly highlights: HighlightLayers<InstrumentLayer>;
  /** The notes picked one by one, on any instrument. */
  readonly picks: PickSet;
  /**
   * What every instrument draws its notes from: the highlight that is shown,
   * the picks and the spelling, as one value that changes when any of them does.
   */
  readonly display: ReadonlyValue<NoteDisplay>;
}

export interface InstrumentBusOptions {
  /** How the black keys are written while no key is chosen. Sharps by default. */
  readonly accidentals?: AccidentalStyle;
}

function sameKeyOrNone(a: Key | null, b: Key | null): boolean {
  return a === null || b === null ? a === b : sameKey(a, b);
}

/** Creates a bus with no key, no highlights and no picks. */
export function createInstrumentBus(options: InstrumentBusOptions = {}): InstrumentBus {
  const spellingWithoutKey = styleSpelling(options.accidentals ?? 'sharps');
  const key = createValue<Key | null>(null, sameKeyOrNone);
  const highlights = createHighlightLayers(INSTRUMENT_LAYERS);
  const picks = createPickSet();
  // Worked out once per key, so that the display only changes when something in it does.
  let spelling: PitchSpelling = spellingWithoutKey;

  function currentDisplay(): NoteDisplay {
    return { highlight: highlights.shown()?.highlight ?? null, picks: picks.get(), spelling };
  }

  const display = createValue<NoteDisplay>(currentDisplay());
  const refreshDisplay = (): void => display.set(currentDisplay());

  key.subscribe((chosen) => {
    spelling = chosen === null ? spellingWithoutKey : keySpelling(chosen);
    refreshDisplay();
  });
  highlights.subscribe(refreshDisplay);
  picks.subscribe(refreshDisplay);

  return { key, highlights, picks, display: { get: display.get, subscribe: display.subscribe } };
}
