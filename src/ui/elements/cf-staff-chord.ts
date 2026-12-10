/**
 * <cf-staff-chord root="Bb" quality="maj7" octave="3" length="1/2">: one
 * chord, or one rest, written on a grand staff with its length.
 *
 * It is the picture of a single step of a chord sequence, as its card shows
 * it. Every tone is written on the letter its place in the chord gives it,
 * counted from the root as the root is given: the third of C sharp major is
 * an E sharp. The notes stand on one stem; two notes a second apart stand on
 * both sides of it; sharps and flats stand in columns before the heads.
 *
 * The shapes are drawn by rule and are plain: they say which notes and how
 * long, and make no claim to be engraving.
 */

import {
  type CSSResultGroup,
  html,
  LitElement,
  nothing,
  type PropertyDeclarations,
  svg,
  type TemplateResult,
} from 'lit';
import {
  type ChordQualityId,
  chordNotes,
  type Fraction,
  formatChordName,
  type MidiNote,
  parseChordQuality,
  parseDuration,
  parseSpelledPitch,
  type SpelledNote,
  type SpelledPitch,
} from '../../core/index.ts';
import {
  CHORD_STAFF_RIGHT,
  CHORD_STAFF_WIDTH,
  chordLengthMarkPlace,
  chordStaffFrame,
  grandStaffBar,
  grandStaffClefs,
  grandStaffLineYs,
  grandStaffRests,
  type WrittenChord,
  writtenChord,
} from '../geometry/staff-chord-geometry.ts';
import { lengthMark, STAFF_LEFT } from '../geometry/staff-note-geometry.ts';
import { themeStyles } from '../theme.ts';
import { pitchFromAttribute } from './cf-fingering-chart.ts';
import {
  dotShape,
  flagShape,
  glyphShape,
  headShape,
  lineShape,
  restShape,
  staffStyles,
} from './staff-drawing.ts';

const QUARTER: Fraction = Object.freeze({ num: 1, den: 4 });

/** Reads a root attribute: a note name as it is to be written, "C", "F#", "Bb". */
function rootFromAttribute(text: string | null): SpelledPitch | null {
  return text === null ? null : parseSpelledPitch(text.trim());
}

/** Reads a quality attribute: a name of the chord table, "maj7", "min7b5". */
function qualityFromAttribute(text: string | null): ChordQualityId | null {
  return text === null ? null : parseChordQuality(text);
}

function chord(written: WrittenChord): TemplateResult {
  const { stem } = written;
  return svg`
    ${written.ledgers.map((line) => lineShape(line, 'ledger'))}
    ${written.accidentals.map((sign) => glyphShape(sign, 'accidental'))}
    ${written.heads.map((head) => headShape(head, written.hollow))}
    ${stem === null ? nothing : lineShape(stem, 'stem')}
    ${written.flags.map((at) => flagShape(at, written.stemDirection))}
    ${written.dots.map(dotShape)}`;
}

export class CfStaffChord extends LitElement {
  static override properties: PropertyDeclarations = {
    root: { converter: { fromAttribute: rootFromAttribute } },
    quality: { converter: { fromAttribute: qualityFromAttribute } },
    octave: { type: Number },
    length: {},
    rest: { type: Boolean },
    lowest: { converter: { fromAttribute: pitchFromAttribute } },
    highest: { converter: { fromAttribute: pitchFromAttribute } },
  };

  static override styles: CSSResultGroup = [themeStyles, staffStyles];

  /**
   * The root of the chord as it is to be written: B flat and A sharp are the
   * same key of a piano and two different chords on paper. As an attribute: a
   * note name. Null, like a name that is none, leaves the staff empty.
   */
  declare root: SpelledPitch | null;
  /** The quality of the chord, by its name in the chord table. Null leaves the staff empty. */
  declare quality: ChordQualityId | null;
  /** The octave the root sounds in. Middle C is the C of octave 4. */
  declare octave: number;
  /** The length in whole notes, as text: "1/4", "3/8", "1/6". A quarter note when it cannot be read. */
  declare length: string;
  /** True to write a rest of that length in place of the chord. */
  declare rest: boolean;
  /**
   * The lowest and the highest note the staff has to have room for, as MIDI
   * notes (as attributes: names or numbers). Staves that stand side by side
   * are given the lowest and highest note of all their chords, so that all
   * are the same size. Without them the staff has room for its two staves and
   * a ledger line beyond each.
   */
  declare lowest: MidiNote | null;
  declare highest: MidiNote | null;

  constructor() {
    super();
    this.root = null;
    this.quality = null;
    this.octave = 3;
    this.length = '1/4';
    this.rest = false;
    this.lowest = null;
    this.highest = null;
  }

  /** The chord that is named, with its notes as they are written; null while it is not fully named. */
  #named(): { readonly name: string; readonly notes: readonly SpelledNote[] } | null {
    const { root, quality, octave } = this;
    return root === null || quality === null || !Number.isInteger(octave)
      ? null
      : { name: formatChordName(root, quality), notes: chordNotes(root, quality, octave) };
  }

  protected override render(): TemplateResult {
    const length = parseDuration(this.length) ?? QUARTER;
    const named = this.rest ? null : this.#named();
    const notes = named?.notes ?? [];
    const shown = this.rest || notes.length > 0;
    // The label says what is drawn: a chord, a rest, or an empty staff.
    const label = this.rest
      ? 'Notation of a rest'
      : named === null
        ? 'Notation'
        : `Notation of ${named.name}`;
    const written = writtenChord(notes, length);
    const frame = chordStaffFrame(this.lowest, this.highest, written);
    const mark = chordLengthMarkPlace(frame);
    return html`
      <svg
        viewBox="0 ${frame.top} ${CHORD_STAFF_WIDTH} ${frame.height}"
        role="img"
        aria-label=${label}
      >
        ${grandStaffLineYs().map(
          (y) =>
            svg`<line class="staff-line" x1=${STAFF_LEFT} y1=${y} x2=${CHORD_STAFF_RIGHT} y2=${y} />`,
        )}
        ${lineShape(grandStaffBar(), 'bar-line')}
        ${grandStaffClefs().map((clef) => glyphShape(clef, 'clef'))}
        ${
          this.rest
            ? grandStaffRests(length).map(
                (placed) =>
                  svg`<g transform="translate(${placed.dx} ${placed.dy})">${restShape(placed.rest)}</g>`,
              )
            : chord(written)
        }
        ${shown ? svg`<text class="mark" x=${mark.x} y=${mark.y}>${lengthMark(length)}</text>` : nothing}
      </svg>
    `;
  }
}
