import { describe, expect, it } from 'vitest';
import {
  ALTO_SAXOPHONE,
  activeSequence,
  CONCERT_FLUTE,
  compile,
  createStore,
  duration,
  type FingeringChart,
  formatKey,
  type Key,
  keySpelling,
  noteSequencerConfig,
  parseKey,
  parseNoteName,
  parseSequenceText,
  type StepId,
  styleSpelling,
} from '../core/index.ts';
import {
  ALTO_SAXOPHONE_PROGRAM,
  chartKind,
  FLUTE_PROGRAM,
  noteLabeller,
  recordBlockedBy,
  slotsAround,
  slotsOfNote,
  soundingKey,
  writtenNoteText,
} from './wind-helpers.ts';

const KIND = chartKind();

function pitch(name: string): number {
  const found = parseNoteName(name);
  if (found === null) {
    throw new Error(`"${name}" is not a note`);
  }
  return found;
}

function key(text: string): Key {
  const found = parseKey(text);
  if (found === null) {
    throw new Error(`"${text}" is not a key`);
  }
  return found;
}

/** The timeline of a sequence given as text, and the ids of its steps. */
function timelineOf(text: string) {
  const store = createStore(noteSequencerConfig(KIND));
  store.dispatch({ type: 'replaceSteps', drafts: parseSequenceText(text, KIND).drafts });
  const sequence = activeSequence(store.getState());
  const ids: StepId[] = sequence.steps.map((step) => step.id);
  return { timeline: compile(sequence, KIND), ids };
}

/** Slots as short text: "D4 1/4", or "rest 1/8". */
function read(slots: ReturnType<typeof slotsAround>): string[] | null {
  return (
    slots?.map(
      (slot) =>
        `${slot.rest ? 'rest' : writtenNoteText(styleSpelling('sharps'), slot.pitch)} ${slot.length}`,
    ) ?? null
  );
}

describe('chartKind', () => {
  it('takes the notes the alto saxophone has a fingering for, and no others', () => {
    expect(KIND.isValid?.({ pitch: pitch('A#3') })).toBe(true);
    expect(KIND.isValid?.({ pitch: pitch('F#6') })).toBe(true);
    expect(KIND.isValid?.({ pitch: pitch('A3') })).toBe(false);
    expect(KIND.isValid?.({ pitch: pitch('G6') })).toBe(false);
  });

  it('follows the chart it is given', () => {
    const whistle: FingeringChart = {
      id: 'whistle',
      instrument: 'Whistle',
      transposeSemitones: 0,
      fingerings: new Map([
        [70, { left: [], right: [] }],
        [72, { left: [1], right: [] }],
      ]),
    };

    const kind = chartKind(whistle);

    expect(kind.isValid?.({ pitch: 71 })).toBe(true);
    expect(kind.isValid?.({ pitch: 73 })).toBe(false);
  });

  it('knows the alto saxophone of General MIDI', () => {
    expect(ALTO_SAXOPHONE_PROGRAM).toBe(65);
  });

  it('knows the flute of General MIDI, which lists that count from one print as 74', () => {
    expect(FLUTE_PROGRAM).toBe(73);
  });

  it('takes the three octaves of the flute for its chart', () => {
    const kind = chartKind(CONCERT_FLUTE);

    expect(kind.isValid?.({ pitch: pitch('C4') })).toBe(true);
    expect(kind.isValid?.({ pitch: pitch('C7') })).toBe(true);
    expect(kind.isValid?.({ pitch: pitch('B3') })).toBe(false);
    expect(kind.isValid?.({ pitch: pitch('C#7') })).toBe(false);
  });
});

describe('slotsAround', () => {
  it('gives the note of a step with the note before it and the note after it', () => {
    const { timeline, ids } = timelineOf('C4 1/4; D4 1/8; E4 1/2');

    expect(read(slotsAround(timeline, ids[1] ?? '', KIND))).toEqual(['C4 1/4', 'D4 1/8', 'E4 1/2']);
  });

  it('goes round the loop at both ends', () => {
    const { timeline, ids } = timelineOf('C4 1/4; D4 1/8; E4 1/2');

    expect(read(slotsAround(timeline, ids[0] ?? '', KIND))).toEqual(['E4 1/2', 'C4 1/4', 'D4 1/8']);
    expect(read(slotsAround(timeline, ids[2] ?? '', KIND))).toEqual(['D4 1/8', 'E4 1/2', 'C4 1/4']);
  });

  it('counts tied steps as the one note they sound as, with its whole length', () => {
    const { timeline, ids } = timelineOf('C4 1/4; D4 1/4; D4 1/16 sus; E4 1/2');

    expect(read(slotsAround(timeline, ids[2] ?? '', KIND))).toEqual([
      'C4 1/4',
      'D4 5/16',
      'E4 1/2',
    ]);
  });

  it('skips over a repeat of the same note to find a different one', () => {
    const { timeline, ids } = timelineOf('C4 1/4; D4 1/4; D4 1/4; E4 1/2');

    expect(read(slotsAround(timeline, ids[1] ?? '', KIND))).toEqual(['C4 1/4', 'D4 1/4', 'E4 1/2']);
  });

  it('shows a rest as a rest, between the notes around it', () => {
    const { timeline, ids } = timelineOf('C4 1/4; B4 1/8 rest; E4 1/2');

    expect(read(slotsAround(timeline, ids[1] ?? '', KIND))).toEqual([
      'C4 1/4',
      'rest 1/8',
      'E4 1/2',
    ]);
    expect(read(slotsAround(timeline, ids[0] ?? '', KIND))?.[2]).toBe('rest 1/8');
  });

  it('shows a note that is alone three times', () => {
    const { timeline, ids } = timelineOf('G4 1/4');

    expect(read(slotsAround(timeline, ids[0] ?? '', KIND))).toEqual(['G4 1/4', 'G4 1/4', 'G4 1/4']);
  });

  it('has nothing to show for a step the sequence does not hold', () => {
    const { timeline } = timelineOf('G4 1/4');

    expect(slotsAround(timeline, 'gone', KIND)).toBeNull();
    expect(slotsAround(timelineOf('').timeline, 's1', KIND)).toBeNull();
  });
});

describe('slotsOfNote', () => {
  it('shows one note in all three places, with the length it is given', () => {
    expect(slotsOfNote(72, duration(1, 8))).toEqual([
      { pitch: 72, rest: false, length: '1/8' },
      { pitch: 72, rest: false, length: '1/8' },
      { pitch: 72, rest: false, length: '1/8' },
    ]);
  });
});

describe('names of written notes', () => {
  it('writes a note with the sign of music and its octave, as the spelling asks', () => {
    expect(writtenNoteText(styleSpelling('sharps'), pitch('A#3'))).toBe('A♯3');
    expect(writtenNoteText(styleSpelling('flats'), pitch('A#3'))).toBe('B♭3');
    expect(writtenNoteText(styleSpelling('sharps'), pitch('C5'))).toBe('C5');
  });

  it('names the notes on cards as the written key spells them', () => {
    const inFlats = noteLabeller(keySpelling(key('F major')));

    expect(inFlats({ pitch: pitch('A#4') })).toBe('B♭4');
  });

  it('says whose note it is for an instrument whose notes are not the notes that sound', () => {
    const forSax = noteLabeller(styleSpelling('sharps'), 'alto sax');

    expect(forSax({ pitch: pitch('A#4') })).toBe('(alto sax) A♯4');
    expect(noteLabeller(styleSpelling('sharps'), null)({ pitch: pitch('A#4') })).toBe('A♯4');
  });
});

describe('soundingKey', () => {
  it('finds the key that sounds for a written key of the alto saxophone', () => {
    const sounding = (written: string): string | null => {
      const found = soundingKey(key(written));
      return found === null ? null : formatKey(found);
    };

    expect(sounding('C major')).toBe('Eb major');
    expect(sounding('A major')).toBe('C major');
    expect(sounding('A minor')).toBe('C minor');
  });

  it('is the written key itself for an instrument in C, spelled as it was given', () => {
    const dMajor = key('D major');

    expect(soundingKey(dMajor, CONCERT_FLUTE)).toBe(dMajor);
    // G flat major is not on the circle, which has F sharp major there; imported text can name it.
    expect(soundingKey(key('Gb major'), CONCERT_FLUTE)).toEqual(key('Gb major'));
    // A transposing instrument's key is found on the circle, in the circle's spelling.
    expect(soundingKey(key('Eb major'))).toEqual(key('F# major'));
  });

  it('has no sounding key while no written key is chosen', () => {
    expect(soundingKey(null)).toBeNull();
  });

  it('follows the instrument it is given', () => {
    const tenor: FingeringChart = { ...ALTO_SAXOPHONE, transposeSemitones: -14 };

    expect(soundingKey(key('C major'), tenor)).toEqual(key('Bb major'));
  });
});

describe('recordBlockedBy', () => {
  it('lets a take start once MIDI input is on with a keyboard in use', () => {
    expect(
      recordBlockedBy({ status: 'on', ports: [{ id: 'k', name: 'Keys' }], portId: 'k' }),
    ).toBeNull();
  });

  it('asks for MIDI input to be turned on while it is anything but on', () => {
    for (const state of [
      { status: 'off' } as const,
      { status: 'unsupported' } as const,
      { status: 'connecting', slow: false } as const,
      { status: 'refused', message: 'no' } as const,
    ]) {
      expect(recordBlockedBy(state)).toContain('Turn on “Use MIDI input”');
    }
  });

  it('says so when MIDI input is on and no keyboard is connected', () => {
    expect(recordBlockedBy({ status: 'on', ports: [], portId: null })).toContain(
      'none is connected',
    );
  });
});
