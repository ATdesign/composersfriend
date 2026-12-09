import { describe, expect, it } from 'vitest';
import { highlightOfChord, highlightOfScale, type NoteDisplay } from '../instruments/display.ts';
import { createFretboard, fretboardMarkers } from '../instruments/fretboard.ts';
import { keyboardMarkers } from '../instruments/keyboard.ts';
import { formatSpelledPitch } from '../pitch/pitch.ts';
import { keyNamed } from '../testing/names.ts';
import { diatonicChords } from '../theory/diatonic.ts';
import type { Key } from '../theory/keys.ts';
import { scaleOf } from '../theory/scales.ts';
import { formatChordName, type PitchSpelling } from '../theory/spelling.ts';
import { createInstrumentBus, INSTRUMENT_LAYERS, type InstrumentBus } from './instrument-bus.ts';

function names(spelling: PitchSpelling): string {
  return spelling.map(formatSpelledPitch).join(' ');
}

const SHARPS = 'C C# D D# E F F# G G# A A# B';
const FLATS = 'C Db D Eb E F Gb G Ab A Bb B';

/** What a theory widget does when a key is clicked on the circle of fifths. */
function chooseKey(bus: InstrumentBus, key: Key): void {
  const scale = scaleOf(key.tonic, key.mode);
  bus.key.set(key);
  bus.highlights.set('scale', scale === null ? null : highlightOfScale(scale));
}

function listenTo(bus: InstrumentBus): NoteDisplay[] {
  const heard: NoteDisplay[] = [];
  bus.display.subscribe((display) => heard.push(display));
  return heard;
}

describe('createInstrumentBus', () => {
  it('starts with no key, no highlight and no picks, writing sharps', () => {
    const bus = createInstrumentBus();

    expect(bus.key.get()).toBeNull();
    expect(bus.highlights.shown()).toBeNull();
    expect(bus.picks.get().size).toBe(0);
    expect(bus.display.get().highlight).toBeNull();
    expect(names(bus.display.get().spelling)).toBe(SHARPS);
  });

  it('writes flats without a key when asked to', () => {
    const bus = createInstrumentBus({ accidentals: 'flats' });
    expect(names(bus.display.get().spelling)).toBe(FLATS);
  });

  it('stacks the layers of the apps from the scale up to what is playing', () => {
    expect(INSTRUMENT_LAYERS).toEqual(['scale', 'builder', 'selection', 'playhead']);
    expect(Object.isFrozen(INSTRUMENT_LAYERS)).toBe(true);
  });
});

describe('the scale of the bus', () => {
  function scaleNames(bus: InstrumentBus): string | null {
    const scale = bus.scale.get();
    return scale === null ? null : scale.notes.map(formatSpelledPitch).join(' ');
  }

  it('is null until a key is chosen, and the pentatonic switch starts off', () => {
    const bus = createInstrumentBus();

    expect(bus.scale.get()).toBeNull();
    expect(bus.pentatonic.get()).toBe(false);
    expect(bus.highlights.get('scale')).toBeNull();
  });

  it('is the major or natural minor scale of the chosen key', () => {
    const bus = createInstrumentBus();

    bus.key.set(keyNamed('D major'));
    expect(scaleNames(bus)).toBe('D E F# G A B C#');

    bus.key.set(keyNamed('B minor'));
    expect(scaleNames(bus)).toBe('B C# D E F# G A');
  });

  it('is the pentatonic scale of the key while the switch is on', () => {
    const bus = createInstrumentBus();
    bus.key.set(keyNamed('D major'));

    bus.pentatonic.set(true);
    expect(scaleNames(bus)).toBe('D E F# A B');
    expect(bus.scale.get()?.type.degrees).toEqual([1, 2, 3, 5, 6]);

    bus.key.set(keyNamed('B minor'));
    expect(scaleNames(bus)).toBe('B D E F# A');

    bus.pentatonic.set(false);
    expect(scaleNames(bus)).toBe('B C# D E F# G A');
  });

  it('puts the scale on the scale layer, the tonic as its root, and takes it off with the key', () => {
    const bus = createInstrumentBus();

    bus.key.set(keyNamed('Eb major'));
    expect(bus.highlights.get('scale')).toEqual({
      pitchClasses: [3, 5, 7, 8, 10, 0, 2],
      root: 3,
    });

    bus.pentatonic.set(true);
    expect(bus.highlights.get('scale')).toEqual({ pitchClasses: [3, 5, 7, 10, 0], root: 3 });

    bus.key.set(null);
    expect(bus.scale.get()).toBeNull();
    expect(bus.highlights.get('scale')).toBeNull();
  });

  it('leaves the key and the way notes are written alone when the switch changes', () => {
    const bus = createInstrumentBus();
    bus.key.set(keyNamed('F major'));
    const keysHeard: (Key | null)[] = [];
    bus.key.subscribe((key) => keysHeard.push(key));
    const spelling = bus.display.get().spelling;

    bus.pentatonic.set(true);

    expect(keysHeard).toEqual([]);
    expect(bus.display.get().spelling).toBe(spelling);
  });

  it('tells its listeners once per change, and not when the same scale is chosen again', () => {
    const bus = createInstrumentBus();
    const heard: (string | null)[] = [];
    bus.scale.subscribe((scale) => heard.push(scale === null ? null : scale.type.name));

    bus.pentatonic.set(true);
    bus.key.set(keyNamed('A minor'));
    bus.key.set(keyNamed('A minor'));
    bus.pentatonic.set(false);
    bus.key.set(null);

    expect(heard).toEqual(['minor pentatonic', 'minor', null]);
  });

  it('changes the display once when a key is chosen, although spelling and highlight both change', () => {
    const bus = createInstrumentBus();
    const heard = listenTo(bus);

    bus.key.set(keyNamed('Bb major'));

    expect(heard).toHaveLength(1);
    expect(names(heard[0]?.spelling ?? [])).toBe('C Db D Eb E F Gb G Ab A Bb B');
    expect(heard[0]?.highlight?.root).toBe(10);
  });

  it('lets a page put a scale of its own on the layer while no key is chosen', () => {
    const bus = createInstrumentBus();
    const dorian = scaleOf(keyNamed('D minor').tonic, 'dorian');

    bus.highlights.set('scale', dorian === null ? null : highlightOfScale(dorian));
    bus.pentatonic.set(true);

    expect(bus.highlights.get('scale')?.pitchClasses).toEqual([2, 4, 5, 7, 9, 11, 0]);
  });
});

describe('the display of the bus', () => {
  it('follows the highlight that is shown', () => {
    const bus = createInstrumentBus();
    const heard = listenTo(bus);

    bus.highlights.set('builder', highlightOfChord(0, 'maj'));

    expect(bus.display.get().highlight).toEqual({ pitchClasses: [0, 4, 7], root: 0 });
    expect(heard).toHaveLength(1);
  });

  it('follows the picks', () => {
    const bus = createInstrumentBus();
    const heard = listenTo(bus);

    bus.picks.toggle(62);

    expect([...bus.display.get().picks]).toEqual([62]);
    expect(heard).toHaveLength(1);
  });

  it('writes notes as the chosen key writes them, and as before once the key is gone', () => {
    const bus = createInstrumentBus();

    bus.key.set(keyNamed('F major'));
    expect(names(bus.display.get().spelling)).toBe(FLATS);

    bus.key.set(keyNamed('F# major'));
    expect(names(bus.display.get().spelling)).toBe('C C# D D# E E# F# G G# A A# B');

    bus.key.set(null);
    expect(names(bus.display.get().spelling)).toBe(SHARPS);
  });

  it('is a new object whenever something in it changes, and the same object until then', () => {
    const bus = createInstrumentBus();
    const first = bus.display.get();

    bus.highlights.set('scale', null);
    bus.picks.setPicked(60, false);
    bus.key.set(null);
    expect(bus.display.get()).toBe(first);

    bus.picks.toggle(60);
    expect(bus.display.get()).not.toBe(first);
    expect(first.picks.size).toBe(0);
  });

  it('says nothing when a change is hidden beneath another layer', () => {
    const bus = createInstrumentBus();
    bus.highlights.set('playhead', highlightOfChord(7, 'maj'));
    const heard = listenTo(bus);

    bus.highlights.set('builder', highlightOfChord(0, 'maj'));

    expect(heard).toEqual([]);
  });

  it('says nothing when the same key is chosen again', () => {
    const bus = createInstrumentBus();
    bus.key.set(keyNamed('Eb major'));
    const heard = listenTo(bus);

    bus.key.set(keyNamed('eb maj'));

    expect(heard).toEqual([]);
  });

  it('cannot be set from outside: it only follows its parts', () => {
    const bus = createInstrumentBus();
    expect(Object.keys(bus.display).sort()).toEqual(['get', 'subscribe']);
  });
});

describe('what the old page got wrong, on the bus', () => {
  it('brings the scale back when the chord above it is taken away', () => {
    const bus = createInstrumentBus();
    chooseKey(bus, keyNamed('C major'));
    const scale = bus.display.get().highlight;

    bus.highlights.set('builder', highlightOfChord(9, 'min'));
    expect(bus.display.get().highlight?.root).toBe(9);

    bus.highlights.set('builder', null);
    expect(bus.display.get().highlight).toEqual(scale);
  });

  it('keeps showing the chord when the scale beneath it is switched off', () => {
    const bus = createInstrumentBus();
    chooseKey(bus, keyNamed('C major'));
    bus.highlights.set('builder', highlightOfChord(9, 'min'));

    bus.key.set(null);
    bus.highlights.set('scale', null);

    expect(bus.display.get().highlight?.root).toBe(9);
  });

  it('tells whoever shows the key exactly once per change, with or without instruments listening', () => {
    const withInstruments = createInstrumentBus();
    const alone = createInstrumentBus();
    for (let instrument = 0; instrument < 3; instrument += 1) {
      withInstruments.display.subscribe(() => {});
    }
    const heardWithInstruments: (Key | null)[] = [];
    const heardAlone: (Key | null)[] = [];
    withInstruments.key.subscribe((key) => heardWithInstruments.push(key));
    alone.key.subscribe((key) => heardAlone.push(key));

    for (const bus of [withInstruments, alone]) {
      chooseKey(bus, keyNamed('Bb major'));
      bus.key.set(null);
    }

    expect(heardWithInstruments).toEqual([keyNamed('Bb major'), null]);
    expect(heardAlone).toEqual(heardWithInstruments);
  });

  it('gives the progression map the chords of the key as the key writes them', () => {
    const bus = createInstrumentBus();
    const shown: string[][] = [];
    bus.key.subscribe((key) => {
      const chords = key === null ? [] : diatonicChords(key);
      shown.push(chords.map((chord) => formatChordName(chord.root, chord.quality)));
    });

    chooseKey(bus, keyNamed('F major'));

    expect(shown).toEqual([['F maj', 'G min', 'A min', 'Bb maj', 'C maj', 'D min', 'E dim']]);
  });

  it('lets a page with one instrument and no other widget work: nothing waits for a partner', () => {
    const bus = createInstrumentBus();
    const guitar = createFretboard({ strings: [40, 45, 50, 55, 59, 64] }, 5);

    bus.picks.toggle(45);

    const picked = fretboardMarkers(guitar, bus.display.get()).filter((marker) => marker.picked);
    expect(picked.map(({ string, fret }) => [string, fret])).toEqual([
      [0, 5],
      [1, 0],
    ]);
  });

  it('shows one pick on every instrument, also on one that is drawn afresh after a retune', () => {
    const bus = createInstrumentBus();
    const keyboard = { lowest: 36, highest: 48 };
    const standard = createFretboard({ strings: [40, 45, 50, 55, 59, 64] });
    const dropD = createFretboard({ strings: [38, 45, 50, 55, 59, 64] });
    const pickedOn = (pitches: readonly { pitch: number; picked: boolean }[]): number[] =>
      pitches.filter((marker) => marker.picked).map((marker) => marker.pitch);

    // D2 is picked on the keyboard, then the guitar is switched to drop D.
    bus.picks.toggle(38);
    expect(pickedOn(keyboardMarkers(keyboard, bus.display.get()))).toEqual([38]);
    expect(pickedOn(fretboardMarkers(standard, bus.display.get()))).toEqual([]);
    expect(pickedOn(fretboardMarkers(dropD, bus.display.get()))).toEqual([38]);

    // One click on the guitar's new open D lets the note go everywhere.
    bus.picks.toggle(38);
    expect(pickedOn(keyboardMarkers(keyboard, bus.display.get()))).toEqual([]);
    expect(pickedOn(fretboardMarkers(dropD, bus.display.get()))).toEqual([]);
  });
});
