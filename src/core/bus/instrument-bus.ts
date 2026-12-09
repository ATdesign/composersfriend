/**
 * The bus the instruments and the theory widgets talk over.
 *
 * No widget holds a reference to another. Whoever knows something puts it on
 * the bus: the circle of fifths the key, the chord builder its chord, a
 * clicked key or fret a pick. Whoever needs something watches the bus. A page
 * with a single fretboard and nothing else works the same way as the full app,
 * because nothing waits for a partner that may not be there.
 */

import { highlightOfScale, type NoteDisplay } from '../instruments/display.ts';
import { sameSpelling } from '../pitch/pitch.ts';
import type { AccidentalStyle } from '../pitch/types.ts';
import type { KeyMode } from '../theory/key-degrees.ts';
import { type Key, sameKey } from '../theory/keys.ts';
import { type Scale, scaleOf } from '../theory/scales.ts';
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
  /**
   * Whether the pentatonic scale of the key is shown in place of its
   * seven-note scale. It changes the scale, never the key or how notes are
   * written.
   */
  readonly pentatonic: Value<boolean>;
  /**
   * The scale that is shown: the major or natural minor scale of the chosen
   * key, or its pentatonic scale; null while no key is chosen. The bus keeps
   * the "scale" layer of the highlights on it.
   */
  readonly scale: ReadonlyValue<Scale | null>;
  /**
   * The highlights, in layers. The "scale" layer follows the key and the
   * pentatonic switch; a page that wants another scale there sets the layer
   * itself and leaves the key alone.
   */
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

function sameScaleOrNone(a: Scale | null, b: Scale | null): boolean {
  return a === null || b === null
    ? a === b
    : a.type.name === b.type.name && sameSpelling(a.tonic, b.tonic);
}

/** Two displays are the same when each of their parts is the very same object. */
function sameDisplay(a: NoteDisplay, b: NoteDisplay): boolean {
  return a.highlight === b.highlight && a.picks === b.picks && a.spelling === b.spelling;
}

/** The names of the scales the circle of fifths offers for a key. */
const SCALE_NAMES: Readonly<
  Record<KeyMode, { readonly full: string; readonly pentatonic: string }>
> = Object.freeze({
  major: { full: 'major', pentatonic: 'major pentatonic' },
  minor: { full: 'minor', pentatonic: 'minor pentatonic' },
});

/** Creates a bus with no key, no highlights and no picks. */
export function createInstrumentBus(options: InstrumentBusOptions = {}): InstrumentBus {
  const spellingWithoutKey = styleSpelling(options.accidentals ?? 'sharps');
  const key = createValue<Key | null>(null, sameKeyOrNone);
  const pentatonic = createValue(false);
  const scale = createValue<Scale | null>(null, sameScaleOrNone);
  const highlights = createHighlightLayers(INSTRUMENT_LAYERS);
  const picks = createPickSet();
  // Worked out once per key, so that the display only changes when something in it does.
  let spelling: PitchSpelling = spellingWithoutKey;

  function currentDisplay(): NoteDisplay {
    return { highlight: highlights.shown()?.highlight ?? null, picks: picks.get(), spelling };
  }

  const display = createValue<NoteDisplay>(currentDisplay(), sameDisplay);
  const refreshDisplay = (): void => display.set(currentDisplay());

  function scaleOfKey(chosen: Key | null): Scale | null {
    if (chosen === null) {
      return null;
    }
    const names = SCALE_NAMES[chosen.mode];
    return scaleOf(chosen.tonic, pentatonic.get() ? names.pentatonic : names.full);
  }

  /** Brings the scale in line with the key and the pentatonic switch. */
  function followKey(): void {
    scale.set(scaleOfKey(key.get()));
  }

  key.subscribe((chosen) => {
    spelling = chosen === null ? spellingWithoutKey : keySpelling(chosen);
    followKey();
    refreshDisplay();
  });
  pentatonic.subscribe(followKey);
  // Only a change of the scale touches the layer, so a scale a page put there itself stays.
  scale.subscribe((shown) => {
    highlights.set('scale', shown === null ? null : highlightOfScale(shown));
  });
  highlights.subscribe(refreshDisplay);
  picks.subscribe(refreshDisplay);

  return {
    key,
    pentatonic,
    scale: { get: scale.get, subscribe: scale.subscribe },
    highlights,
    picks,
    display: { get: display.get, subscribe: display.subscribe },
  };
}
