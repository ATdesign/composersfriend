import { describe, expect, it } from 'vitest';
import {
  duration,
  type Fraction,
  type Key,
  keySpelling,
  parseKey,
  parseNoteName,
  styleSpelling,
} from '../../core/index.ts';
import { DOUBLE_SHARP, FLAT, SHARP } from './glyphs.ts';
import {
  flagCount,
  ledgerSteps,
  lengthMark,
  noteValueOf,
  staffFrame,
  staffLineYs,
  staffStep,
  stepY,
  writtenNote,
  writtenRest,
} from './staff-note-geometry.ts';

const SHARPS = styleSpelling('sharps');
const FLATS = styleSpelling('flats');

function pitch(name: string): number {
  const found = parseNoteName(name);
  if (found === null) {
    throw new Error(`"${name}" is not a note`);
  }
  return found;
}

function keyNamed(text: string): Key {
  const found = parseKey(text);
  if (found === null) {
    throw new Error(`"${text}" is not a key`);
  }
  return found;
}

function written(name: string, length: Fraction = duration(1, 4), spelling = SHARPS) {
  return writtenNote(pitch(name), length, spelling);
}

describe('places on the staff', () => {
  it('counts steps down from the top line, the F of the fifth octave', () => {
    const step = (letter: 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B', octave: number): number =>
      staffStep({ letter, alteration: 0, octave });

    expect(step('F', 5)).toBe(0);
    expect(step('E', 5)).toBe(1);
    expect(step('B', 4)).toBe(4);
    expect(step('E', 4)).toBe(8);
    expect(step('C', 4)).toBe(10);
    expect(step('A', 5)).toBe(-2);
  });

  it('puts a sharp or a flat on the place of its letter', () => {
    expect(staffStep({ letter: 'F', alteration: 1, octave: 5 })).toBe(0);
    expect(staffStep({ letter: 'B', alteration: -1, octave: 4 })).toBe(4);
  });

  it('draws five lines, evenly apart, the top one first', () => {
    const lines = staffLineYs();

    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe(stepY(0));
    lines.slice(1).forEach((y, index) => {
      expect(y - (lines[index] ?? Number.NaN)).toBe(4);
    });
  });

  it('needs no ledger line inside the staff, nor in the spaces just outside it', () => {
    for (const step of [-1, 0, 4, 8, 9]) {
      expect(ledgerSteps(step)).toEqual([]);
    }
  });

  it('needs a ledger line for middle C, and two for the A under it', () => {
    expect(ledgerSteps(10)).toEqual([10]);
    expect(ledgerSteps(11)).toEqual([10]);
    expect(ledgerSteps(12)).toEqual([10, 12]);
  });

  it('needs ledger lines above the staff from the A up', () => {
    expect(ledgerSteps(-2)).toEqual([-2]);
    expect(ledgerSteps(-3)).toEqual([-2]);
    expect(ledgerSteps(-7)).toEqual([-2, -4, -6]);
  });
});

describe('staffFrame', () => {
  it('is the usual frame when no note is named', () => {
    expect(staffFrame(null, null)).toEqual({ top: 0, height: 60 });
  });

  it('stays the usual frame for notes that lie around the staff', () => {
    expect(staffFrame(pitch('C4'), pitch('G5'))).toEqual({ top: 0, height: 60 });
  });

  it('grows upward for the flute, whose high C lies five ledger lines above the staff', () => {
    const frame = staffFrame(pitch('C4'), pitch('C7'));

    expect(frame).toEqual({ top: -9, height: 69 });
    // The head of that C, and the room a flat before a note up there needs.
    expect(written('C7').head.y).toBe(0);
    expect(written('C7').ledgers).toHaveLength(5);
  });

  it('leaves room for the highest note written as a flat, which stands one place higher', () => {
    // F sharp 6, the top of the alto saxophone, is G flat 6 in flat keys.
    const frame = staffFrame(pitch('A#3'), pitch('F#6'));

    expect(written('F#6', duration(1, 4), FLATS).head.y).toBe(6);
    expect(frame).toEqual({ top: -3, height: 63 });
  });

  it('grows downward for notes far under the staff', () => {
    expect(staffFrame(pitch('E2'), null)).toEqual({ top: 0, height: 80 });
    expect(staffFrame(pitch('E2'), pitch('C7'))).toEqual({ top: -9, height: 89 });
  });

  it('takes one end without the other', () => {
    expect(staffFrame(null, pitch('C7'))).toEqual({ top: -9, height: 69 });
  });

  it('leaves room for a top B or E that a key writes as C flat or F flat, one place higher', () => {
    // B6 lies at y 2; as C flat 7 it lies at 0, like the C above it.
    expect(written('B6').head.y).toBe(2);
    expect(staffFrame(null, pitch('B6'))).toEqual(staffFrame(null, pitch('C7')));
    // E6 lies at y 10, F flat 6 at 8.
    expect(staffFrame(null, pitch('E6'))).toEqual({ top: -1, height: 61 });
  });

  it('leaves room for a bottom note that a key writes one place lower: a B sharp, or a double sharp', () => {
    // C3 lies at y 56; as B sharp 2 it lies at 58.
    expect(written('C3').head.y).toBe(56);
    expect(staffFrame(pitch('C3'), null)).toEqual({ top: 0, height: 72 });
    // G3 lies at y 48; as the F double sharp of G sharp minor it lies at 50.
    expect(staffFrame(pitch('G3'), null)).toEqual({ top: 0, height: 64 });
    expect(written('G3', duration(1, 4), keySpelling(keyNamed('G# minor'))).head.y).toBe(50);
  });
});

describe('noteValueOf', () => {
  it('reads the plain note values from a whole note to a thirty-second', () => {
    expect([1, 2, 4, 8, 16, 32].map((base) => noteValueOf(duration(1, base)))).toEqual(
      [1, 2, 4, 8, 16, 32].map((base) => ({ base, dotted: false, triplet: false })),
    );
  });

  it('reads a length one and a half times a note value as that value with a dot', () => {
    expect(noteValueOf(duration(3, 8))).toEqual({ base: 4, dotted: true, triplet: false });
    expect(noteValueOf(duration(3, 4))).toEqual({ base: 2, dotted: true, triplet: false });
    expect(noteValueOf(duration(3, 2))).toEqual({ base: 1, dotted: true, triplet: false });
  });

  it('reads two thirds of a note value as one of a triplet, as the first version wrote them', () => {
    expect(noteValueOf(duration(1, 6))).toEqual({ base: 4, dotted: false, triplet: true });
    expect(noteValueOf(duration(1, 12))).toEqual({ base: 8, dotted: false, triplet: true });
    expect(noteValueOf(duration(1, 24))).toEqual({ base: 16, dotted: false, triplet: true });
    expect(noteValueOf(duration(1, 3))).toEqual({ base: 2, dotted: false, triplet: true });
    expect(noteValueOf(duration(2, 3))).toEqual({ base: 1, dotted: false, triplet: true });
  });

  it('reads no note value from any other length', () => {
    expect(noteValueOf(duration(5, 16))).toBeNull();
    expect(noteValueOf(duration(2, 1))).toBeNull();
    expect(noteValueOf(duration(1, 5))).toBeNull();
  });

  it('gives an eighth one flag and each halving one more', () => {
    expect([1, 2, 4, 8, 16, 32].map((base) => flagCount(base as 1 | 2 | 4 | 8 | 16 | 32))).toEqual([
      0, 0, 0, 1, 2, 3,
    ]);
  });
});

describe('writtenNote', () => {
  it('puts the head on the place of the note', () => {
    expect(written('B4').head.y).toBe(stepY(4));
    expect(written('F5').head.y).toBe(stepY(0));
    expect(written('C4').head.y).toBe(stepY(10));
  });

  it('points the stem down from the middle line up, and up below it', () => {
    expect(written('B4').stemDirection).toBe(1);
    expect(written('F5').stemDirection).toBe(1);
    expect(written('A4').stemDirection).toBe(-1);
    const low = written('E4');
    expect(low.stem?.y2).toBeLessThan(low.head.y);
    expect(low.stem?.x1).toBeGreaterThan(low.head.x);
    const high = written('E5');
    expect(high.stem?.y2).toBeGreaterThan(high.head.y);
    expect(high.stem?.x1).toBeLessThan(high.head.x);
  });

  it('draws a whole note hollow and without a stem, a half note hollow with one, a quarter filled', () => {
    expect(written('G4', duration(1, 1))).toMatchObject({ hollow: true, stem: null, flags: [] });
    expect(written('G4', duration(1, 2)).hollow).toBe(true);
    expect(written('G4', duration(1, 2)).stem).not.toBeNull();
    expect(written('G4', duration(1, 4)).hollow).toBe(false);
  });

  it('hangs the flags on the end of the stem, one for an eighth and three for a thirty-second', () => {
    const eighth = written('G4', duration(1, 8));
    const short = written('G4', duration(1, 32));

    expect(eighth.flags).toEqual([{ x: eighth.stem?.x2, y: eighth.stem?.y2 }]);
    expect(short.flags).toHaveLength(3);
    // Each further flag lies nearer to the head.
    expect(short.flags[1]?.y).toBeGreaterThan(short.flags[0]?.y ?? Number.NaN);
  });

  it('writes a sharp before a note of a black key, or a flat when the spelling asks for flats', () => {
    const signs = (note: ReturnType<typeof written>) => note.accidentals.map((sign) => sign.glyph);

    expect(signs(written('F#4'))).toEqual([SHARP]);
    expect(signs(written('F#4', duration(1, 4), FLATS))).toEqual([FLAT]);
    expect(written('F#4', duration(1, 4), FLATS).head.y).toBe(stepY(6));
    expect(written('F4').accidentals).toEqual([]);
    const [sharp] = written('F#4').accidentals;
    expect((sharp?.x ?? Number.NaN) + SHARP.width * (sharp?.scale ?? 1)).toBeLessThan(
      written('F#4').head.x,
    );
  });

  it('writes the raised seventh of G sharp minor as an F with a double sharp, which is what it is', () => {
    const inGSharpMinor = keySpelling(keyNamed('G# minor'));

    const note = written('G4', duration(1, 4), inGSharpMinor);
    const [sign] = note.accidentals;

    // On the place of F, the bottom space, with one sign: neither a plain G nor an F sharp.
    expect(note.head.y).toBe(stepY(7));
    expect(note.accidentals.map((each) => each.glyph)).toEqual([DOUBLE_SHARP]);
    // The cross sits with its middle on the place of the note, clear of the head.
    expect((sign?.y ?? Number.NaN) + (DOUBLE_SHARP.height * (sign?.scale ?? 1)) / 2).toBeCloseTo(
      note.head.y,
      6,
    );
    expect((sign?.x ?? Number.NaN) + DOUBLE_SHARP.width * (sign?.scale ?? 1)).toBeLessThan(
      note.head.x,
    );
    // The other notes of the key keep their single sharps.
    expect(
      written('G#4', duration(1, 4), inGSharpMinor).accidentals.map((each) => each.glyph),
    ).toEqual([SHARP]);
  });

  it('writes two flats side by side for a note two semitones under its letter', () => {
    // No key of the circle asks for it, but a spelling may: A written as B double flat.
    const withDoubleFlat = FLATS.map((spelled, pitchClass) =>
      pitchClass === 9 ? { letter: 'B' as const, alteration: -2 } : spelled,
    );

    const note = written('A4', duration(1, 4), withDoubleFlat);
    const [nearer, farther] = note.accidentals;

    expect(note.head.y).toBe(stepY(4));
    expect(note.accidentals.map((each) => each.glyph)).toEqual([FLAT, FLAT]);
    expect(farther?.x).toBeLessThan(nearer?.x ?? Number.NaN);
    expect((farther?.x ?? Number.NaN) + FLAT.width * (farther?.scale ?? 1)).toBeLessThan(
      nearer?.x ?? Number.NaN,
    );
  });

  it('gives the notes outside the staff their ledger lines, through the head', () => {
    const low = written('A#3');
    expect(low.ledgers).toHaveLength(2);
    expect(low.ledgers[1]?.y1).toBe(low.head.y);
    expect(written('F#6').ledgers).toHaveLength(3);
    expect(written('G4').ledgers).toEqual([]);
  });

  it('puts the dot of a dotted note behind the head, in a space', () => {
    const onLine = written('B4', duration(3, 8));
    const inSpace = written('A4', duration(3, 8));

    expect(onLine.dot?.y).toBe(stepY(3));
    expect(inSpace.dot?.y).toBe(inSpace.head.y);
    expect(onLine.dot?.x).toBeGreaterThan(onLine.head.x);
    expect(written('B4').dot).toBeNull();
  });

  it('writes a length that is no note value as a quarter note', () => {
    expect(written('G4', duration(5, 16))).toMatchObject({ hollow: false, flags: [], dot: null });
  });
});

describe('writtenRest', () => {
  it('hangs a whole rest under the second line and sets a half rest on the middle line', () => {
    const whole = writtenRest(duration(1, 1));
    const half = writtenRest(duration(1, 2));

    expect(whole).toMatchObject({ kind: 'bar', box: { y: stepY(2) } });
    expect(half.kind === 'bar' && half.box.y + half.box.height).toBe(stepY(4));
  });

  it('writes a quarter rest as a squiggle and shorter rests with one hook per flag', () => {
    expect(writtenRest(duration(1, 4)).kind).toBe('quarter');
    expect(writtenRest(duration(1, 8))).toMatchObject({ kind: 'hooks', count: 1 });
    expect(writtenRest(duration(1, 32))).toMatchObject({ kind: 'hooks', count: 3 });
    expect(writtenRest(duration(1, 12))).toMatchObject({ kind: 'hooks', count: 1 });
  });

  it('writes a length that is no note value as a quarter rest', () => {
    expect(writtenRest(duration(5, 16)).kind).toBe('quarter');
  });
});

describe('lengthMark', () => {
  it('marks one of a triplet with a 3, a plain or dotted value with nothing', () => {
    expect(lengthMark(duration(1, 6))).toBe('3');
    expect(lengthMark(duration(1, 4))).toBe('');
    expect(lengthMark(duration(3, 8))).toBe('');
  });

  it('writes out a length that is no note value', () => {
    expect(lengthMark(duration(5, 16))).toBe('5/16');
  });
});
