import { describe, expect, it } from 'vitest';
import {
  CHORD_QUALITY_IDS,
  type ChordQualityId,
  chordNotes,
  chordPitches,
  duration,
  type Fraction,
  parseSpelledNote,
  parseSpelledPitch,
  pitchClassOfSpelled,
  type SpelledNote,
  type SpelledPitch,
  spellPitchClass,
} from '../../core/index.ts';
import { BASS_CLEF, FLAT, SHARP, TREBLE_CLEF } from './glyphs.ts';
import {
  CHORD_STAFF_RIGHT,
  CHORD_X,
  chordLengthMarkPlace,
  chordStaffFrame,
  grandStaffBar,
  grandStaffClefs,
  grandStaffLineYs,
  grandStaffRests,
  type WrittenChord,
  writtenChord,
} from './staff-chord-geometry.ts';
import {
  GLYPH_SCALE,
  HEAD_RX,
  HEAD_RY,
  STAFF_LEFT,
  stepY,
  writtenRest,
} from './staff-note-geometry.ts';

const QUARTER = duration(1, 4);
/** How far a head that crosses the stem stands from the chord's column. */
const CROSSED = 2 * HEAD_RX - 0.4;

function rootNamed(name: string): SpelledPitch {
  const root = parseSpelledPitch(name);
  if (root === null) {
    throw new Error(`"${name}" is not a note name`);
  }
  return root;
}

/** A chord of the chord table, written: chord('C#', 'maj7') is C sharp major seven in octave 3. */
function chord(
  root: string,
  quality: ChordQualityId,
  octave: number = 3,
  length: Fraction = QUARTER,
): WrittenChord {
  return writtenChord(chordNotes(rootNamed(root), quality, octave), length);
}

/** Any notes, written as a chord: notes('C4 D4 E4'). */
function notes(names: string, length: Fraction = QUARTER): WrittenChord {
  const spelled = names.split(' ').map((name): SpelledNote => {
    const note = parseSpelledNote(name);
    if (note === null) {
      throw new Error(`"${name}" is not a note`);
    }
    return note;
  });
  return writtenChord(spelled, length);
}

/** The x of the sign that stands at the height of a note's place, for a sharp: its top is half its height above. */
function sharpAt(written: WrittenChord, step: number): number | undefined {
  const top = stepY(step) - (SHARP.height / 2) * GLYPH_SCALE;
  return written.accidentals.find((sign) => Math.abs(sign.y - top) < 1e-9)?.x;
}

describe('the grand staff', () => {
  it('has two staves of five lines, with room for middle C alone between them', () => {
    expect(grandStaffLineYs()).toEqual([22, 26, 30, 34, 38, 46, 50, 54, 58, 62]);
    // Middle C lies on a line of its own, halfway.
    expect(notes('C4').heads).toEqual([{ x: CHORD_X, y: 42 }]);
  });

  it('has the treble clef on the upper staff and the bass clef on the lower, one under the other', () => {
    const [treble, bass] = grandStaffClefs();

    expect([treble?.glyph, bass?.glyph]).toEqual([TREBLE_CLEF, BASS_CLEF]);
    expect(bass?.x).toBe(treble?.x);
    // The bass clef hangs from the top line of its staff; its two dots lie around the F line under it.
    expect(bass?.y).toBeCloseTo(46.05, 2);
    expect((bass?.y ?? 0) + BASS_CLEF.height * GLYPH_SCALE).toBeLessThan(62);
  });

  it('joins the two staves at the left, from the top line to the bottom line', () => {
    expect(grandStaffBar()).toEqual({ x1: STAFF_LEFT, y1: 22, x2: STAFF_LEFT, y2: 62 });
  });
});

describe('writtenChord: heads and stem', () => {
  it('puts each head on the place of its note, the lowest first, one above the other', () => {
    // C3, E3 and G3: spaces of the bass staff.
    expect(chord('C', 'maj').heads).toEqual([
      { x: CHORD_X, y: 56 },
      { x: CHORD_X, y: 52 },
      { x: CHORD_X, y: 48 },
    ]);
  });

  it('takes the notes in any order', () => {
    expect(notes('G3 C3 E3')).toEqual(notes('C3 E3 G3'));
  });

  it('points the stem away from the note that is farthest from the middle line of the chord’s staff', () => {
    // In the bass staff the middle line is D3.
    expect(chord('C', 'maj', 3).stemDirection).toBe(1);
    expect(chord('C', 'maj', 2).stemDirection).toBe(-1);
    // In the treble staff it is B4.
    expect(chord('C', 'maj', 4).stemDirection).toBe(-1);
    expect(chord('C', 'maj', 5).stemDirection).toBe(1);
  });

  it('points the stem down when the top and the bottom note are as far from the middle line', () => {
    expect(notes('G4 D5').stemDirection).toBe(1);
    expect(notes('B2 F3').stemDirection).toBe(1);
  });

  it('draws one stem from the head it starts at to an octave past the last head', () => {
    // Down: on the left of the heads, from the top note to an octave under the bottom one.
    expect(chord('C', 'maj', 3).stem).toEqual({ x1: 63.6, y1: 48, x2: 63.6, y2: 70 });
    // Up: on the right, from the bottom note to an octave over the top one.
    expect(chord('C', 'maj', 4).stem).toEqual({ x1: 68.4, y1: 42, x2: 68.4, y2: 20 });
  });

  it('runs one stem through a chord that reaches across both staves', () => {
    const thirteenth = chord('G', 'dom13');

    expect(thirteenth.heads).toHaveLength(7);
    expect(thirteenth.heads[0]?.y).toBe(48);
    expect(thirteenth.heads[6]?.y).toBe(24);
    expect(thirteenth.stem).toEqual({ x1: 68.4, y1: 48, x2: 68.4, y2: 10 });
  });

  it('draws whole notes hollow without a stem, half notes hollow with one, shorter notes filled', () => {
    expect(chord('C', 'maj', 3, duration(1, 1))).toMatchObject({
      hollow: true,
      stem: null,
      flags: [],
    });
    expect(chord('C', 'maj', 3, duration(1, 2)).hollow).toBe(true);
    expect(chord('C', 'maj', 3, duration(1, 2)).stem).not.toBeNull();
    expect(chord('C', 'maj', 3, QUARTER).hollow).toBe(false);
  });

  it('hangs the flags on the end of the stem: one for an eighth, two for a sixteenth', () => {
    const eighth = chord('C', 'maj', 4, duration(1, 8));
    const sixteenth = chord('C', 'maj', 3, duration(1, 16));

    expect(eighth.flags).toEqual([{ x: 68.4, y: 20 }]);
    // With the stem down the second flag lies above the first, nearer to the heads.
    expect(sixteenth.flags).toEqual([
      { x: 63.6, y: 70 },
      { x: 63.6, y: 67 },
    ]);
  });

  it('writes a length that is no note value as quarter notes', () => {
    expect(chord('C', 'maj', 3, duration(5, 16))).toMatchObject({
      hollow: false,
      flags: [],
      dots: [],
    });
  });

  it('draws nothing for no notes', () => {
    expect(writtenChord([], QUARTER)).toMatchObject({
      heads: [],
      ledgers: [],
      stem: null,
      flags: [],
      accidentals: [],
      dots: [],
    });
    expect(writtenChord([], duration(3, 16)).flags).toEqual([]);
  });
});

describe('writtenChord: notes a second apart', () => {
  it('moves the upper note of the pair to the right of an up stem', () => {
    // C4, D4 and G4: the stem points up, and D cannot stand on C.
    const sus = chord('C', 'sus2', 4);

    expect(sus.stemDirection).toBe(-1);
    expect(sus.heads.map((head) => head.x)).toEqual([CHORD_X, CHORD_X + CROSSED, CHORD_X]);
  });

  it('moves the lower note of the pair to the left of a down stem', () => {
    // D3, F sharp 3, A3 and B3: the stem points down, and A cannot stand under B.
    const sixth = chord('D', 'maj6');

    expect(sixth.stemDirection).toBe(1);
    expect(sixth.heads.map((head) => head.x)).toEqual([
      CHORD_X,
      CHORD_X,
      CHORD_X - CROSSED,
      CHORD_X,
    ]);
  });

  it('moves every other note of a run of seconds', () => {
    expect(notes('C4 D4 E4').heads.map((head) => head.x)).toEqual([
      CHORD_X,
      CHORD_X + CROSSED,
      CHORD_X,
    ]);
    expect(notes('A4 B4 C5').heads.map((head) => head.x)).toEqual([
      CHORD_X,
      CHORD_X - CROSSED,
      CHORD_X,
    ]);
    expect(notes('C4 D4 E4 F4').heads.map((head) => head.x)).toEqual([
      CHORD_X,
      CHORD_X + CROSSED,
      CHORD_X,
      CHORD_X + CROSSED,
    ]);
  });

  it('leaves notes a third apart in one column', () => {
    expect(new Set(chord('C', 'dom13').heads.map((head) => head.x))).toEqual(new Set([CHORD_X]));
  });

  it('keeps crossed heads clear of the heads beside them', () => {
    // Two head widths less the bit by which a head overlaps the stem.
    expect(CROSSED).toBeGreaterThan(2 * HEAD_RX - 1);
    expect(CROSSED).toBeLessThanOrEqual(2 * HEAD_RX);
  });
});

describe('writtenChord: ledger lines', () => {
  it('gives middle C its line when the chord has that note, and only then', () => {
    expect(chord('C', 'maj', 4).ledgers).toEqual([{ x1: 61.4, y1: 42, x2: 70.6, y2: 42 }]);
    // B3 and D4 lie against the staves and need none.
    expect(notes('B3 D4').ledgers).toEqual([]);
    expect(chord('C', 'maj', 3).ledgers).toEqual([]);
  });

  it('draws the lines above the upper staff up to the highest note', () => {
    expect(notes('F5 A5 C6').ledgers.map((line) => line.y1)).toEqual([18, 14]);
    // A note in the space over a ledger line needs that line and no more.
    expect(notes('B5').ledgers.map((line) => line.y1)).toEqual([18]);
  });

  it('draws the lines below the lower staff down to the lowest note', () => {
    // C2, E2 and G2: G2 is the bottom line itself.
    expect(chord('C', 'maj', 2).ledgers.map((line) => line.y1)).toEqual([66, 70]);
  });

  it('makes a line long enough for a head that crossed the stem', () => {
    // A5 and B5 with the stem down: A crossed to the left, and the line of A serves both.
    const pair = notes('A5 B5');

    expect(pair.heads.map((head) => head.x)).toEqual([CHORD_X - CROSSED, CHORD_X]);
    expect(pair.ledgers).toEqual([
      { x1: CHORD_X - CROSSED - HEAD_RX - 2, y1: 18, x2: CHORD_X + HEAD_RX + 2, y2: 18 },
    ]);
  });
});

describe('writtenChord: sharps and flats', () => {
  it('writes none for a chord of white keys', () => {
    expect(chord('C', 'maj7').accidentals).toEqual([]);
  });

  it('puts the signs of notes that lie close in columns, stepping out to the left', () => {
    // C sharp, E sharp, G sharp and B sharp, thirds apart: steps 17, 15, 13 and 11.
    const sharps = chord('C#', 'maj7');
    const [bSharp, gSharp, eSharp, cSharp] = [11, 13, 15, 17].map((step) => sharpAt(sharps, step));

    expect(sharps.accidentals).toHaveLength(4);
    expect(sharps.accidentals.every((sign) => sign.glyph === SHARP)).toBe(true);
    // The top note's sign stands nearest the heads; the next two step out one column each.
    expect(gSharp).toBeLessThan(bSharp ?? Number.NaN);
    expect(eSharp).toBeLessThan(gSharp ?? Number.NaN);
    // The bottom note is a seventh under the top one: far enough to share its column.
    expect(cSharp).toBe(bSharp);
    // A column is one sign wide and a little more.
    expect((bSharp ?? 0) - (gSharp ?? 0)).toBeCloseTo(SHARP.width * GLYPH_SCALE + 0.8, 6);
  });

  it('places three signs a third apart as engravers do: the top one nearest, then the bottom one, the middle one furthest left', () => {
    // C sharp major: C sharp, E sharp and G sharp, at steps 17, 15 and 13.
    const triad = chord('C#', 'maj');
    const [top, middle, bottom] = [13, 15, 17].map((step) => sharpAt(triad, step));

    expect(triad.accidentals).toHaveLength(3);
    expect(bottom).toBeLessThan(top ?? Number.NaN);
    expect(middle).toBeLessThan(bottom ?? Number.NaN);
  });

  it('works inward from both ends for longer chords too', () => {
    // G sharp minor nine: G sharp, B, D sharp, F sharp and A sharp. Signs on steps 13, 9, 7 and 5.
    const ninth = chord('G#', 'min9');
    const [aSharp, fSharp, dSharp, gSharp] = [5, 7, 9, 13].map((step) => sharpAt(ninth, step));

    expect(ninth.accidentals).toHaveLength(4);
    // The top and the bottom sign are more than a seventh apart and share the nearest column.
    expect(gSharp).toBe(aSharp);
    // Then the second from the top steps out, and the last one further.
    expect(fSharp).toBeLessThan(aSharp ?? Number.NaN);
    expect(dSharp).toBeLessThan(fSharp ?? Number.NaN);
  });

  it('stands the nearest column just clear of the heads', () => {
    const [sign] = chord('F#', 'maj').accidentals;

    expect((sign?.x ?? 0) + SHARP.width * GLYPH_SCALE).toBeCloseTo(CHORD_X - HEAD_RX - 1.5, 6);
  });

  it('keeps every sign clear of every other, whatever the chord', () => {
    for (const quality of CHORD_QUALITY_IDS) {
      for (let pitchClass = 0; pitchClass < 12; pitchClass += 1) {
        for (const style of ['sharps', 'flats'] as const) {
          const root = spellPitchClass(pitchClass, style);
          const signs = writtenChord(chordNotes(root, quality, 3), QUARTER).accidentals.map(
            (sign) => ({
              left: sign.x,
              right: sign.x + sign.glyph.width * sign.scale,
              top: sign.y,
              bottom: sign.y + sign.glyph.height * sign.scale,
            }),
          );

          for (const [index, a] of signs.entries()) {
            for (const b of signs.slice(index + 1)) {
              const overlap =
                a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
              expect(overlap, `${root.letter}${root.alteration} ${quality}`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('writes a double flat as two flats side by side, on the place of its note', () => {
    // The seventh of C diminished seven is B double flat.
    const flats = chord('C', 'dim7').accidentals.filter(
      (sign) => Math.abs(sign.y + 6.55 * GLYPH_SCALE - stepY(11)) < 1e-9,
    );

    expect(flats.map((sign) => sign.glyph)).toEqual([FLAT, FLAT]);
    expect((flats[1]?.x ?? 0) + FLAT.width * GLYPH_SCALE).toBeLessThan(flats[0]?.x ?? 0);
  });

  it('moves the signs further left when a head has crossed to the left of the stem', () => {
    // D major six: the A stands left of the stem, and the sharp of F sharp left of that.
    const [sharp] = chord('D', 'maj6').accidentals;

    expect((sharp?.x ?? 0) + SHARP.width * GLYPH_SCALE).toBeCloseTo(
      CHORD_X - CROSSED - HEAD_RX - 1.5,
      6,
    );
  });
});

describe('writtenChord: dots', () => {
  it('has none unless the length is dotted', () => {
    expect(chord('A', 'maj9', 4).dots).toEqual([]);
  });

  it('gives every note of a dotted chord a dot to the right of the heads, in its own space', () => {
    // A4, C sharp 5, E5, G sharp 5 and B5 all lie in spaces.
    const dotted = chord('A', 'maj9', 4, duration(3, 8));

    expect(dotted.dots).toHaveLength(5);
    expect(new Set(dotted.dots.map((dot) => dot.x))).toEqual(new Set([CHORD_X + HEAD_RX + 2.5]));
    expect(dotted.dots.map((dot) => dot.y).sort((a, b) => a - b)).toEqual(
      dotted.heads.map((head) => head.y).sort((a, b) => a - b),
    );
  });

  it('lifts the dot of a note on a line into the space above it', () => {
    // C4, E4 and G4 lie on lines.
    expect(chord('C', 'maj', 4, duration(3, 8)).dots.map((dot) => dot.y)).toEqual([32, 36, 40]);
  });

  it('puts the dot below when the space above belongs to the note above, and right of a crossed head', () => {
    // D4 lies in the space over the line of C4, and crossed to the right of the up stem.
    const pair = notes('C4 D4', duration(3, 8));

    expect(pair.dots.map((dot) => dot.y)).toEqual([40, 44]);
    expect(new Set(pair.dots.map((dot) => dot.x))).toEqual(
      new Set([CHORD_X + CROSSED + HEAD_RX + 2.5]),
    );
  });

  it('leaves a note without a dot rather than share a space, when a cluster has no space left', () => {
    // C4 on its line between B3 and D4 in their spaces: both spaces beside the line are taken.
    expect(notes('B3 C4 D4', duration(3, 8)).dots).toHaveLength(2);
  });
});

describe('chordStaffFrame', () => {
  it('holds the two staves and a ledger line beyond each when it is told nothing', () => {
    expect(chordStaffFrame(null, null)).toEqual({ top: 8, height: 66 });
  });

  it('stays as it is for notes around the two staves', () => {
    expect(chordStaffFrame(48, 72)).toEqual({ top: 8, height: 66 });
  });

  it('grows upward and downward for a range that goes further, with room for a stem', () => {
    // B5 may be written as C flat 6, at y 14; C2 as B sharp 1, at y 72.
    expect(chordStaffFrame(null, 83)).toEqual({ top: -1, height: 75 });
    expect(chordStaffFrame(36, null)).toEqual({ top: 8, height: 79 });
    expect(chordStaffFrame(36, 83)).toEqual({ top: -1, height: 88 });
  });

  it('makes room for the chord it is shown, whatever range it was told', () => {
    // B dominant thirteen in octave 3: the stem points up and ends well above the staff.
    const tall = chord('B', 'dom13');

    expect(tall.stem?.y2).toBe(6);
    expect(chordStaffFrame(null, null, tall)).toEqual({ top: 4, height: 70 });
    // A chord inside the usual frame changes nothing.
    expect(chordStaffFrame(null, null, chord('C', 'maj'))).toEqual({ top: 8, height: 66 });
    expect(chordStaffFrame(null, null, writtenChord([], QUARTER))).toEqual({ top: 8, height: 66 });
  });

  it('holds every chord of a range it is told, stems and signs and all, so that staves side by side are alike', () => {
    for (const quality of CHORD_QUALITY_IDS) {
      for (let pitchClass = 0; pitchClass < 12; pitchClass += 1) {
        for (const octave of [1, 2, 3, 4, 5]) {
          for (const style of ['sharps', 'flats'] as const) {
            const root = spellPitchClass(pitchClass, style);
            const sounded = chordPitches(pitchClassOfSpelled(root), quality, octave);
            const frame = chordStaffFrame(Math.min(...sounded), Math.max(...sounded));
            const drawn = writtenChord(chordNotes(root, quality, octave), duration(1, 16));
            const ys = [
              ...drawn.heads.flatMap((head) => [head.y - HEAD_RY, head.y + HEAD_RY]),
              drawn.stem?.y1 ?? drawn.heads[0]?.y ?? 0,
              drawn.stem?.y2 ?? drawn.heads[0]?.y ?? 0,
              ...drawn.accidentals.flatMap((sign) => [
                sign.y,
                sign.y + sign.glyph.height * sign.scale,
              ]),
            ];
            const name = `${root.letter}${root.alteration} ${quality} ${octave}`;

            expect(Math.min(...ys), name).toBeGreaterThanOrEqual(frame.top);
            expect(Math.max(...ys), name).toBeLessThanOrEqual(frame.top + frame.height);
          }
        }
      }
    }
  });
});

describe('rests and the mark of the length', () => {
  it('writes a rest on each staff, where the chord would stand', () => {
    const rests = grandStaffRests(QUARTER);

    expect(rests).toEqual([
      { rest: writtenRest(QUARTER), dx: CHORD_X - 44, dy: 0 },
      { rest: writtenRest(QUARTER), dx: CHORD_X - 44, dy: 24 },
    ]);
  });

  it('puts the mark of the length in the bottom right corner of the frame', () => {
    expect(chordLengthMarkPlace({ top: 8, height: 66 })).toEqual({ x: CHORD_STAFF_RIGHT, y: 71 });
    expect(chordLengthMarkPlace({ top: -1, height: 88 })).toEqual({ x: CHORD_STAFF_RIGHT, y: 84 });
  });
});
