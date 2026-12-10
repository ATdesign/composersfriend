/**
 * <cf-staff-note pitch="C#5" length="1/8">: one note, or one rest, written on
 * a treble staff with its length.
 *
 * It is the picture of a single step, as the cards of a note sequencer and the
 * fingering charts show it. The shapes are drawn by rule and are plain: they
 * say which note and how long, and make no claim to be engraving.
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
  type Fraction,
  type MidiNote,
  type PitchSpelling,
  parseDuration,
  styleSpelling,
} from '../../core/index.ts';
import {
  LENGTH_MARK_PLACE,
  lengthMark,
  STAFF_LEFT,
  STAFF_NOTE_WIDTH,
  STAFF_RIGHT,
  staffClef,
  staffFrame,
  staffLineYs,
  type WrittenNote,
  writtenNote,
  writtenRest,
} from '../geometry/staff-note-geometry.ts';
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
/** How much longer the lines of a wide staff are, in the units of the drawing. */
const WIDE_STAFF_ADDS = 40;
const SHARPS: PitchSpelling = styleSpelling('sharps');

function note(written: WrittenNote): TemplateResult {
  const { stem } = written;
  return svg`
    ${written.ledgers.map((line) => lineShape(line, 'ledger'))}
    ${written.accidentals.map((sign) => glyphShape(sign, 'accidental'))}
    ${headShape(written.head, written.hollow)}
    ${stem === null ? nothing : lineShape(stem, 'stem')}
    ${written.flags.map((at) => flagShape(at, written.stemDirection))}
    ${written.dot === null ? nothing : dotShape(written.dot)}`;
}

export class CfStaffNote extends LitElement {
  static override properties: PropertyDeclarations = {
    pitch: { converter: { fromAttribute: pitchFromAttribute } },
    length: {},
    rest: { type: Boolean },
    wide: { type: Boolean },
    lowest: { converter: { fromAttribute: pitchFromAttribute } },
    highest: { converter: { fromAttribute: pitchFromAttribute } },
    spelling: { attribute: false },
  };

  static override styles: CSSResultGroup = [themeStyles, staffStyles];

  /** The written note, as a MIDI note; null for an empty staff. As an attribute: a name or a number. */
  declare pitch: MidiNote | null;
  /** The length in whole notes, as text: "1/4", "3/8", "1/6". A quarter note when it cannot be read. */
  declare length: string;
  /** True to write a rest of that length in place of the note. */
  declare rest: boolean;
  /**
   * True for a staff that runs on to the right: a wider drawing of the same
   * height, with the note in the middle of the lines. It suits a place that
   * is wider than it is high, such as the card of a step.
   */
  declare wide: boolean;
  /**
   * The lowest and the highest note the staff has to have room for, as MIDI
   * notes (as attributes: names or numbers). Staves that stand side by side
   * are given the range of their instrument, so that all are the same size.
   * Without them the staff has room for the notes around it.
   */
  declare lowest: MidiNote | null;
  declare highest: MidiNote | null;
  /** How the note is written: with which accidental. Sharps unless a spelling is given. */
  declare spelling: PitchSpelling | null;

  constructor() {
    super();
    this.pitch = null;
    this.length = '1/4';
    this.rest = false;
    this.wide = false;
    this.lowest = null;
    this.highest = null;
    this.spelling = null;
  }

  protected override render(): TemplateResult {
    const length = parseDuration(this.length) ?? QUARTER;
    const shown = this.rest || this.pitch !== null;
    const frame = staffFrame(this.lowest, this.highest);
    // A wide staff has longer lines; what is written on it moves right by half of what was added.
    const added = this.wide ? WIDE_STAFF_ADDS : 0;
    return html`
      <svg
        viewBox="0 ${frame.top} ${STAFF_NOTE_WIDTH + added} ${frame.height}"
        role="img"
        aria-label="Notation"
      >
        ${staffLineYs().map(
          (y) =>
            svg`<line class="staff-line" x1=${STAFF_LEFT} y1=${y} x2=${STAFF_RIGHT + added} y2=${y} />`,
        )}
        ${glyphShape(staffClef(), 'clef')}
        <g class="written" transform="translate(${added / 2} 0)">
          ${this.rest ? restShape(writtenRest(length)) : nothing}
          ${
            !this.rest && this.pitch !== null
              ? note(writtenNote(this.pitch, length, this.spelling ?? SHARPS))
              : nothing
          }
          ${
            shown
              ? svg`<text class="mark" x=${LENGTH_MARK_PLACE.x} y=${LENGTH_MARK_PLACE.y}>${lengthMark(length)}</text>`
              : nothing
          }
        </g>
      </svg>
    `;
  }
}
