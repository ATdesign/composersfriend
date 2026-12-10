import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  flat,
  formatNoteName,
  formatPitchClass,
  formatSpelledNote,
  formatSpelledPitch,
  isMidiNote,
  isPitchClass,
  MIDI_MAX,
  MIDI_MIN,
  midiNote,
  midiNoteOfSpelled,
  NOTE_LETTERS,
  natural,
  noteNumber,
  octaveOf,
  parseNoteName,
  parsePitchClass,
  parseSpelledNote,
  parseSpelledPitch,
  pitchClassOf,
  pitchClassOfSpelled,
  sameSpelling,
  semitonesOfSpelled,
  sharp,
  spellPitchClass,
  transpose,
  transposePitches,
} from './pitch.ts';
import type { AccidentalStyle, NoteLetter, SpelledPitch } from './types.ts';

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const LETTER_PITCH_CLASSES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, H: 11 };

const anyMidiNote = fc.integer({ min: MIDI_MIN, max: MIDI_MAX });
const anyPitchClass = fc.integer({ min: 0, max: 11 });
const anyStyle = fc.constantFrom<AccidentalStyle>('sharps', 'flats');
const anyLetter = fc.constantFrom(...Object.keys(LETTER_PITCH_CLASSES));
const anyAccidentals = fc.array(fc.constantFrom('#', 'b', '♯', '♭'), { maxLength: 4 });

function semitonesOf(accidentals: readonly string[]): number {
  return accidentals.reduce(
    (sum, accidental) => sum + (accidental === '#' || accidental === '♯' ? 1 : -1),
    0,
  );
}

describe('the MIDI range', () => {
  it('runs from 0 to 127', () => {
    expect(MIDI_MIN).toBe(0);
    expect(MIDI_MAX).toBe(127);
  });

  it('accepts every integer from 0 to 127 as a MIDI note', () => {
    expect([0, 1, 60, 126, 127].every(isMidiNote)).toBe(true);
  });

  it('rejects numbers outside the range, fractions and non-numbers as MIDI notes', () => {
    for (const value of [-1, 128, 60.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(isMidiNote(value)).toBe(false);
    }
  });

  it('accepts exactly the integers 0 to 11 as pitch classes', () => {
    expect([0, 5, 11].every(isPitchClass)).toBe(true);
    for (const value of [-1, 12, 0.5, Number.NaN]) {
      expect(isPitchClass(value)).toBe(false);
    }
  });
});

describe('pitchClassOf and octaveOf', () => {
  it('places middle C (60) in octave 4', () => {
    expect(pitchClassOf(60)).toBe(0);
    expect(octaveOf(60)).toBe(4);
  });

  it('places note 0 in octave -1', () => {
    expect(pitchClassOf(0)).toBe(0);
    expect(octaveOf(0)).toBe(-1);
  });

  it('places the highest note, G9, in octave 9', () => {
    expect(pitchClassOf(127)).toBe(7);
    expect(octaveOf(127)).toBe(9);
  });

  it('keeps the octave from C up to B', () => {
    expect(octaveOf(59)).toBe(3);
    expect(pitchClassOf(59)).toBe(11);
    expect(octaveOf(71)).toBe(4);
  });

  it('gives a pitch class within 0..11 below note 0 too, for arithmetic on offsets', () => {
    expect(pitchClassOf(-1)).toBe(11);
    expect(pitchClassOf(-12)).toBe(0);
  });

  it('splits every MIDI note into a pitch class and an octave that rebuild it', () => {
    fc.assert(
      fc.property(anyMidiNote, (note) => {
        expect(isPitchClass(pitchClassOf(note))).toBe(true);
        expect(midiNote(pitchClassOf(note), octaveOf(note))).toBe(note);
      }),
    );
  });
});

describe('midiNote', () => {
  it('builds a note from a pitch class and an octave', () => {
    expect(midiNote(0, 4)).toBe(60);
    expect(midiNote(9, 4)).toBe(69);
    expect(midiNote(0, -1)).toBe(0);
    expect(midiNote(7, 9)).toBe(127);
  });

  it('gives null when the note lies outside 0..127', () => {
    expect(midiNote(8, 9)).toBeNull();
    expect(midiNote(11, -2)).toBeNull();
  });

  it('gives null for an octave that is not an integer', () => {
    expect(midiNote(0, 3.5)).toBeNull();
    expect(midiNote(0, Number.NaN)).toBeNull();
  });

  it('gives null for a pitch class outside 0..11 or not an integer', () => {
    expect(midiNote(12, 3)).toBeNull();
    expect(midiNote(-1, 3)).toBeNull();
    expect(midiNote(1.5, 3)).toBeNull();
  });
});

describe('noteNumber', () => {
  it('agrees with midiNote inside the MIDI range', () => {
    expect(noteNumber(0, 4)).toBe(60);
    expect(noteNumber(7, 9)).toBe(127);
  });

  it('keeps counting outside the MIDI range instead of giving up', () => {
    expect(noteNumber(0, -2)).toBe(-12);
    expect(noteNumber(8, 9)).toBe(128);
  });
});

describe('parsePitchClass', () => {
  it('reads the seven letters and H in either case', () => {
    for (const [letter, pitchClass] of Object.entries(LETTER_PITCH_CLASSES)) {
      expect(parsePitchClass(letter)).toBe(pitchClass);
      expect(parsePitchClass(letter.toLowerCase())).toBe(pitchClass);
    }
  });

  it('reads H as B natural', () => {
    expect(parsePitchClass('H')).toBe(11);
    expect(parsePitchClass('h')).toBe(11);
  });

  it('reads a lone "b" as the note B and a following "b" as a flat', () => {
    expect(parsePitchClass('b')).toBe(11);
    expect(parsePitchClass('bb')).toBe(10);
    expect(parsePitchClass('Bb')).toBe(10);
  });

  it('wraps accidentals around the octave', () => {
    expect(parsePitchClass('Cb')).toBe(11);
    expect(parsePitchClass('E#')).toBe(5);
    expect(parsePitchClass('B#')).toBe(0);
  });

  it('reads the musical sharp and flat signs like "#" and "b"', () => {
    expect(parsePitchClass('F♯')).toBe(6);
    expect(parsePitchClass('E♭')).toBe(3);
  });

  it('adds up several accidentals', () => {
    expect(parsePitchClass('C##')).toBe(2);
    expect(parsePitchClass('Dbb')).toBe(0);
    expect(parsePitchClass('C#b')).toBe(0);
  });

  it('ignores surrounding whitespace', () => {
    expect(parsePitchClass('  F#\t')).toBe(6);
  });

  it('gives null for anything that is not a letter with accidentals', () => {
    for (const text of ['', '  ', 'X', 'I', 'C4', 'CB', 'C b', '#C', 'Cx', 'C#m', 'do']) {
      expect(parsePitchClass(text)).toBeNull();
    }
  });

  it('reads every name it writes, in both styles', () => {
    fc.assert(
      fc.property(anyPitchClass, anyStyle, (pitchClass, style) => {
        expect(parsePitchClass(formatPitchClass(pitchClass, style))).toBe(pitchClass);
      }),
    );
  });

  it('moves one semitone per accidental from the letter', () => {
    fc.assert(
      fc.property(anyLetter, anyAccidentals, (letter, accidentals) => {
        const natural = parsePitchClass(letter);
        const expected = pitchClassOf((natural ?? Number.NaN) + semitonesOf(accidentals));
        expect(parsePitchClass(letter + accidentals.join(''))).toBe(expected);
      }),
    );
  });

  it('never throws, whatever the text', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const parsed = parsePitchClass(text);
        expect(parsed === null || isPitchClass(parsed)).toBe(true);
      }),
    );
  });
});

describe('parseNoteName', () => {
  it('reads a letter with its octave', () => {
    expect(parseNoteName('C4')).toBe(60);
    expect(parseNoteName('A4')).toBe(69);
    expect(parseNoteName('h3')).toBe(59);
    expect(parseNoteName('b3')).toBe(59);
  });

  it('reads accidentals between the letter and the octave', () => {
    expect(parseNoteName('Bb3')).toBe(58);
    expect(parseNoteName('bb3')).toBe(58);
    expect(parseNoteName('F#2')).toBe(42);
    expect(parseNoteName('A♭4')).toBe(68);
  });

  it('counts the octave from the letter, so Cb4 lies below C4 and B#3 is C4', () => {
    expect(parseNoteName('Cb4')).toBe(59);
    expect(parseNoteName('B#3')).toBe(60);
  });

  it('reads negative octaves down to note 0', () => {
    expect(parseNoteName('C-1')).toBe(0);
    expect(parseNoteName('B#-2')).toBe(0);
  });

  it('reads up to G9, the highest note, and gives null above it', () => {
    expect(parseNoteName('G9')).toBe(127);
    expect(parseNoteName('G#9')).toBeNull();
    expect(parseNoteName('C10')).toBeNull();
  });

  it('gives null below note 0', () => {
    expect(parseNoteName('Cb-1')).toBeNull();
    expect(parseNoteName('C-10')).toBeNull();
  });

  it('ignores surrounding whitespace', () => {
    expect(parseNoteName(' C4\n')).toBe(60);
  });

  it('gives null when the octave is missing or is not an integer', () => {
    for (const text of ['C', 'C#', 'C4.5', 'C+4', 'C--1', 'C-', 'C4x', 'C 4', 'C4 5']) {
      expect(parseNoteName(text)).toBeNull();
    }
  });

  it('gives null when the text does not start with a note letter', () => {
    for (const text of ['', '4', 'X4', '#C4', '-1']) {
      expect(parseNoteName(text)).toBeNull();
    }
  });

  it('gives null for an octave too long to be a number of notes', () => {
    expect(parseNoteName(`C${'9'.repeat(400)}`)).toBeNull();
  });

  it('reads every name it writes, in both styles', () => {
    fc.assert(
      fc.property(anyMidiNote, anyStyle, (note, style) => {
        expect(parseNoteName(formatNoteName(note, style))).toBe(note);
      }),
    );
  });

  it('places letter, accidentals and octave like noteNumber, or gives null outside the range', () => {
    fc.assert(
      fc.property(
        anyLetter,
        anyAccidentals,
        fc.integer({ min: -3, max: 11 }),
        (letter, accidentals, octave) => {
          const natural = parsePitchClass(letter) ?? Number.NaN;
          const expected = noteNumber(natural, octave) + semitonesOf(accidentals);
          const parsed = parseNoteName(`${letter}${accidentals.join('')}${octave}`);
          expect(parsed).toBe(isMidiNote(expected) ? expected : null);
        },
      ),
    );
  });

  it('never throws, whatever the text', () => {
    fc.assert(
      fc.property(fc.string(), (text) => {
        const parsed = parseNoteName(text);
        expect(parsed === null || isMidiNote(parsed)).toBe(true);
      }),
    );
  });
});

describe('formatPitchClass', () => {
  it('writes sharps by default', () => {
    expect(SHARP_NAMES.map((_, pitchClass) => formatPitchClass(pitchClass))).toEqual(SHARP_NAMES);
  });

  it('writes sharps when asked for sharps', () => {
    expect(formatPitchClass(1, 'sharps')).toBe('C#');
    expect(formatPitchClass(10, 'sharps')).toBe('A#');
  });

  it('writes flats when asked for flats', () => {
    expect(FLAT_NAMES.map((_, pitchClass) => formatPitchClass(pitchClass, 'flats'))).toEqual(
      FLAT_NAMES,
    );
  });

  it('throws a RangeError for a value that is not a pitch class', () => {
    for (const value of [12, -1, 1.5, Number.NaN]) {
      expect(() => formatPitchClass(value)).toThrow(RangeError);
    }
  });
});

describe('formatNoteName', () => {
  it('writes the pitch class followed by the octave', () => {
    expect(formatNoteName(60)).toBe('C4');
    expect(formatNoteName(61)).toBe('C#4');
    expect(formatNoteName(71)).toBe('B4');
  });

  it('writes flats when asked for flats', () => {
    expect(formatNoteName(61, 'flats')).toBe('Db4');
    expect(formatNoteName(58, 'flats')).toBe('Bb3');
  });

  it('writes the ends of the MIDI range', () => {
    expect(formatNoteName(0)).toBe('C-1');
    expect(formatNoteName(127)).toBe('G9');
  });

  it('throws a RangeError for a note that is not an integer', () => {
    expect(() => formatNoteName(60.5)).toThrow(RangeError);
  });
});

describe('transpose', () => {
  it('moves a note up and down by semitones', () => {
    expect(transpose(60, 7)).toBe(67);
    expect(transpose(60, -12)).toBe(48);
    expect(transpose(60, 0)).toBe(60);
  });

  it('reaches the ends of the MIDI range', () => {
    expect(transpose(120, 7)).toBe(127);
    expect(transpose(5, -5)).toBe(0);
  });

  it('gives null when the note would leave the MIDI range', () => {
    expect(transpose(120, 8)).toBeNull();
    expect(transpose(5, -6)).toBeNull();
  });

  it('gives null for a step that is not a whole number of semitones', () => {
    expect(transpose(60, 0.5)).toBeNull();
  });

  it('is undone by the opposite step whenever it stays in range', () => {
    fc.assert(
      fc.property(anyMidiNote, fc.integer({ min: -130, max: 130 }), (note, semitones) => {
        const transposed = transpose(note, semitones);
        if (transposed === null) {
          expect(isMidiNote(note + semitones)).toBe(false);
        } else {
          expect(transpose(transposed, -semitones)).toBe(note);
        }
      }),
    );
  });
});

describe('transposePitches', () => {
  it('moves every note by the semitones, keeping their order', () => {
    expect(transposePitches([60, 64, 67], -9)).toEqual([51, 55, 58]);
    expect(transposePitches([60, 64, 67], 0)).toEqual([60, 64, 67]);
  });

  it('leaves out the notes that leave the MIDI range', () => {
    expect(transposePitches([0, 5, 120, 127], 5)).toEqual([5, 10, 125]);
    expect(transposePitches([0, 5, 120, 127], -5)).toEqual([0, 115, 122]);
    expect(transposePitches([60], 100)).toEqual([]);
  });

  it('gives nothing for no notes', () => {
    expect(transposePitches([], 7)).toEqual([]);
  });

  it('gives exactly the notes transpose gives, one by one', () => {
    fc.assert(
      fc.property(
        fc.array(anyMidiNote, { maxLength: 6 }),
        fc.integer({ min: -140, max: 140 }),
        (notes, semitones) => {
          const expected = notes
            .map((note) => transpose(note, semitones))
            .filter((note) => note !== null);
          expect(transposePitches(notes, semitones)).toEqual(expected);
        },
      ),
    );
  });
});

describe('pitch names at the edges of the grammar, as the specification lists them', () => {
  it.each([
    ['H', 11],
    ['h', 11],
    ['b', 11],
    ['bb', 10],
    ['Bb', 10],
    ['Cb', 11],
    ['E#', 5],
    ['B#', 0],
    ['C♯', 1],
    ['D♭', 1],
    ['  f#  ', 6],
  ])('reads the pitch class %j as %i', (text, pitchClass) => {
    expect(parsePitchClass(text)).toBe(pitchClass);
  });

  it.each(['', '   ', 'I', 'BB', 'C4', 'C b', '#', '4'])(
    'turns down the pitch class %j',
    (text) => {
      expect(parsePitchClass(text)).toBeNull();
    },
  );

  it.each([
    ['C4', 60],
    ['Bb3', 58],
    ['bb3', 58],
    ['Cb4', 59],
    ['B#3', 60],
    ['C-1', 0],
    ['G9', 127],
    ['H4', 71],
    ['c♯4', 61],
    ['d♭4', 61],
  ])('reads the note %j as %i, the octave belonging to the letter', (text, note) => {
    expect(parseNoteName(text)).toBe(note);
  });

  it.each(['', 'C', '4', 'G#9', 'Cb-1', 'C 4', 'C+4', 'C4.0', 'C--1', 'C4a', 'C1e1'])(
    'turns down the note %j',
    (text) => {
      expect(parseNoteName(text)).toBeNull();
    },
  );
});

// ---------------------------------------------------------------------------
// Spelled pitches
// ---------------------------------------------------------------------------

const anyNoteLetter = fc.constantFrom<NoteLetter>(...NOTE_LETTERS);
const anySpelledPitch: fc.Arbitrary<SpelledPitch> = fc.record({
  letter: anyNoteLetter,
  alteration: fc.integer({ min: -3, max: 3 }),
});

describe('natural, sharp and flat', () => {
  it('make the pitch on a letter with no accidental, one sharp or one flat', () => {
    expect(natural('C')).toEqual({ letter: 'C', alteration: 0 });
    expect(sharp('F')).toEqual({ letter: 'F', alteration: 1 });
    expect(flat('B')).toEqual({ letter: 'B', alteration: -1 });
  });

  it('list the seven letters from C', () => {
    expect(NOTE_LETTERS).toEqual(['C', 'D', 'E', 'F', 'G', 'A', 'B']);
  });
});

describe('parseSpelledPitch', () => {
  it.each([
    ['C', natural('C')],
    ['F#', sharp('F')],
    ['Bb', flat('B')],
    ['Cb', flat('C')],
    ['Fb', flat('F')],
    ['E#', sharp('E')],
    ['B#', sharp('B')],
    ['F##', { letter: 'F', alteration: 2 }],
    ['Bbb', { letter: 'B', alteration: -2 }],
    ['F♯', sharp('F')],
    ['B♭', flat('B')],
    ['C#b', natural('C')],
  ])('reads %s as it is written', (text, expected) => {
    expect(parseSpelledPitch(text)).toEqual(expected);
  });

  it('reads either case, and keeps the note B apart from the flat sign', () => {
    expect(parseSpelledPitch('b')).toEqual(natural('B'));
    expect(parseSpelledPitch('bb')).toEqual(flat('B'));
    expect(parseSpelledPitch('eb')).toEqual(flat('E'));
    expect(parseSpelledPitch('c#')).toEqual(sharp('C'));
  });

  it('reads the German H as B', () => {
    expect(parseSpelledPitch('H')).toEqual(natural('B'));
    expect(parseSpelledPitch('h')).toEqual(natural('B'));
  });

  it('ignores blanks around the name', () => {
    expect(parseSpelledPitch('  Eb ')).toEqual(flat('E'));
  });

  it.each(['', ' ', 'X', 'I', 'C4', 'C #', 'Cx', 'CB', '#C', 'Do'])('gives null for %j', (text) => {
    expect(parseSpelledPitch(text)).toBeNull();
  });
});

describe('parseSpelledNote', () => {
  it('reads the name and the octave, keeping the spelling', () => {
    expect(parseSpelledNote('Cb4')).toEqual({ letter: 'C', alteration: -1, octave: 4 });
    expect(parseSpelledNote('B#3')).toEqual({ letter: 'B', alteration: 1, octave: 3 });
    expect(parseSpelledNote('eb2')).toEqual({ letter: 'E', alteration: -1, octave: 2 });
  });

  it('reads negative octaves and octaves of more than one digit in full', () => {
    expect(parseSpelledNote('B-1')).toEqual({ letter: 'B', alteration: 0, octave: -1 });
    expect(parseSpelledNote('E10')).toEqual({ letter: 'E', alteration: 0, octave: 10 });
  });

  it.each(['', 'C', 'C#', '4', 'C4.5', 'C 4', 'C--1', 'C4a', 'X4'])('gives null for %j', (text) => {
    expect(parseSpelledNote(text)).toBeNull();
  });
});

describe('formatSpelledPitch and formatSpelledNote', () => {
  it('write sharps as "#" and flats as "b", as many as there are', () => {
    expect(formatSpelledPitch(natural('C'))).toBe('C');
    expect(formatSpelledPitch(sharp('E'))).toBe('E#');
    expect(formatSpelledPitch(flat('C'))).toBe('Cb');
    expect(formatSpelledPitch({ letter: 'F', alteration: 2 })).toBe('F##');
    expect(formatSpelledPitch({ letter: 'B', alteration: -2 })).toBe('Bbb');
  });

  it('write the octave after the name', () => {
    expect(formatSpelledNote({ letter: 'C', alteration: -1, octave: 4 })).toBe('Cb4');
    expect(formatSpelledNote({ letter: 'B', alteration: 0, octave: -1 })).toBe('B-1');
  });

  it('is read back as the same pitch', () => {
    fc.assert(
      fc.property(anySpelledPitch, (pitch) => {
        expect(parseSpelledPitch(formatSpelledPitch(pitch))).toEqual(pitch);
      }),
    );
  });

  it('is read back as the same note', () => {
    fc.assert(
      fc.property(anySpelledPitch, fc.integer({ min: -2, max: 12 }), (pitch, octave) => {
        const note = { ...pitch, octave };
        expect(parseSpelledNote(formatSpelledNote(note))).toEqual(note);
      }),
    );
  });
});

describe('what a spelled pitch sounds', () => {
  it('counts semitones from the C of the letter, also below it and past its octave', () => {
    expect(semitonesOfSpelled(natural('C'))).toBe(0);
    expect(semitonesOfSpelled(flat('C'))).toBe(-1);
    expect(semitonesOfSpelled(sharp('B'))).toBe(12);
    expect(semitonesOfSpelled(natural('A'))).toBe(9);
  });

  it('names one pitch class for every spelling of it', () => {
    expect(pitchClassOfSpelled(sharp('E'))).toBe(5);
    expect(pitchClassOfSpelled(natural('F'))).toBe(5);
    expect(pitchClassOfSpelled(flat('C'))).toBe(11);
    expect(pitchClassOfSpelled(sharp('B'))).toBe(0);
    expect(pitchClassOfSpelled({ letter: 'F', alteration: 2 })).toBe(7);
  });

  it('gives the MIDI note with the octave of the letter', () => {
    expect(midiNoteOfSpelled({ ...natural('C'), octave: 4 })).toBe(60);
    expect(midiNoteOfSpelled({ ...flat('C'), octave: 4 })).toBe(59);
    expect(midiNoteOfSpelled({ ...sharp('B'), octave: 3 })).toBe(60);
    expect(midiNoteOfSpelled({ ...flat('B'), octave: 3 })).toBe(58);
    expect(midiNoteOfSpelled({ ...natural('C'), octave: -1 })).toBe(0);
    expect(midiNoteOfSpelled({ ...natural('G'), octave: 9 })).toBe(127);
  });

  it('gives null for a note outside 0..127', () => {
    expect(midiNoteOfSpelled({ ...flat('C'), octave: -1 })).toBeNull();
    expect(midiNoteOfSpelled({ ...sharp('G'), octave: 9 })).toBeNull();
    expect(midiNoteOfSpelled({ ...natural('E'), octave: 10 })).toBeNull();
  });

  it('agrees with parsePitchClass and parseNoteName, which read the same names', () => {
    fc.assert(
      fc.property(anySpelledPitch, fc.integer({ min: -2, max: 10 }), (pitch, octave) => {
        const note = { ...pitch, octave };
        expect(parsePitchClass(formatSpelledPitch(pitch))).toBe(pitchClassOfSpelled(pitch));
        expect(parseNoteName(formatSpelledNote(note))).toBe(midiNoteOfSpelled(note));
      }),
    );
  });
});

describe('sameSpelling', () => {
  it('is true for the same letter and accidentals only', () => {
    expect(sameSpelling(sharp('E'), sharp('E'))).toBe(true);
    expect(sameSpelling(sharp('E'), natural('F'))).toBe(false);
    expect(sameSpelling(sharp('E'), natural('E'))).toBe(false);
  });
});

describe('spellPitchClass', () => {
  it('writes the black keys as sharps or as flats, and the white keys plainly', () => {
    expect(spellPitchClass(1, 'sharps')).toEqual(sharp('C'));
    expect(spellPitchClass(1, 'flats')).toEqual(flat('D'));
    expect(spellPitchClass(4, 'sharps')).toEqual(natural('E'));
    expect(spellPitchClass(4, 'flats')).toEqual(natural('E'));
  });

  it('names the pitch class it was asked for, in both styles', () => {
    fc.assert(
      fc.property(anyPitchClass, anyStyle, (pitchClass, style) => {
        expect(pitchClassOfSpelled(spellPitchClass(pitchClass, style))).toBe(pitchClass);
      }),
    );
  });

  it.each([-1, 12, 1.5, Number.NaN])('throws a RangeError for %d', (value) => {
    expect(() => spellPitchClass(value, 'sharps')).toThrow(RangeError);
  });
});
