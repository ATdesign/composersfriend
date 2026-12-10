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
  css,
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
  HEAD_RX,
  HEAD_RY,
  LENGTH_MARK_PLACE,
  lengthMark,
  type ScaledGlyph,
  STAFF_LEFT,
  STAFF_NOTE_WIDTH,
  STAFF_RIGHT,
  staffClef,
  staffFrame,
  staffLineYs,
  type WrittenNote,
  type WrittenRest,
  writtenNote,
  writtenRest,
} from '../geometry/staff-note-geometry.ts';
import { themeStyles } from '../theme.ts';
import { pitchFromAttribute } from './cf-fingering-chart.ts';

const QUARTER: Fraction = Object.freeze({ num: 1, den: 4 });
/** How much longer the lines of a wide staff are, in the units of the drawing. */
const WIDE_STAFF_ADDS = 40;
const SHARPS: PitchSpelling = styleSpelling('sharps');

function glyph(placed: ScaledGlyph, name: string): TemplateResult {
  const [a, b, c, d, e, f] = placed.glyph.matrix;
  return svg`<path class=${name} d=${placed.glyph.d} transform="translate(${placed.x} ${placed.y}) scale(${placed.scale}) matrix(${a} ${b} ${c} ${d} ${e} ${f})" />`;
}

function note(written: WrittenNote): TemplateResult {
  const { head, stem, stemDirection } = written;
  // A flag leaves the end of the stem to the right and curls back towards the head.
  const flag = (at: { x: number; y: number }): string =>
    `M ${at.x} ${at.y} q 0.4 ${-stemDirection * 3.2} 4.2 ${-stemDirection * 5.6} q -1.6 ${stemDirection * 1.6} -4.2 ${stemDirection * 2.2}`;
  return svg`
    ${written.ledgers.map(
      (line) =>
        svg`<line class="ledger" x1=${line.x1} y1=${line.y1} x2=${line.x2} y2=${line.y2} />`,
    )}
    ${written.accidentals.map((sign) => glyph(sign, 'accidental'))}
    <ellipse
      class="head ${written.hollow ? 'hollow' : ''}"
      cx=${head.x}
      cy=${head.y}
      rx=${HEAD_RX}
      ry=${HEAD_RY}
      transform="rotate(-20 ${head.x} ${head.y})"
    />
    ${stem === null ? nothing : svg`<line class="stem" x1=${stem.x1} y1=${stem.y1} x2=${stem.x2} y2=${stem.y2} />`}
    ${written.flags.map((at) => svg`<path class="flag" d=${flag(at)} />`)}
    ${written.dot === null ? nothing : svg`<circle class="dot" cx=${written.dot.x} cy=${written.dot.y} r="0.8" />`}`;
}

function rest(written: WrittenRest): TemplateResult {
  if (written.kind === 'bar') {
    const { box } = written;
    return svg`<rect class="rest bar" x=${box.x} y=${box.y} width=${box.width} height=${box.height} />`;
  }
  const { x, y } = written;
  if (written.kind === 'quarter') {
    return svg`<path class="rest squiggle" d="M ${x - 1.4} ${y - 6} L ${x + 1.6} ${y - 2.2} L ${x - 1.2} ${y + 0.8} L ${x + 1.4} ${y + 3.6} C ${x - 1.8} ${y + 2.4} ${x - 2.8} ${y + 5} ${x - 0.4} ${y + 6.6}" />`;
  }
  // One hook for an eighth rest, one more for each halving; a slanted stem joins them.
  const hooks = Array.from({ length: written.count }, (_, index) => y + index * 4);
  const last = y + (written.count - 1) * 4;
  return svg`
    <line class="rest stroke" x1=${x + 2.2} y1=${y - 1} x2=${x - 0.6} y2=${last + 7} />
    ${hooks.map(
      (hookY) => svg`
        <circle class="rest blob" cx=${x - 1.8} cy=${hookY} r="1" />
        <path class="rest stroke" d="M ${x - 1.8} ${hookY + 0.8} Q ${x + 0.4} ${hookY + 1} ${x + 1.9} ${hookY - 0.6}" />`,
    )}`;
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

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      .staff-line,
      .ledger,
      .stem {
        stroke: var(--_ink);
        stroke-width: 0.5px;
      }
      .clef,
      .accidental,
      .head,
      .dot,
      .flag,
      .rest.bar,
      .rest.blob {
        fill: var(--_ink);
      }
      .head.hollow {
        fill: var(--_paper);
        stroke: var(--_ink);
        stroke-width: 0.9px;
      }
      .rest.squiggle,
      .rest.stroke {
        fill: none;
        stroke: var(--_ink);
        stroke-linecap: round;
        stroke-linejoin: round;
        stroke-width: 1.1px;
      }
      .rest.stroke {
        stroke-width: 0.8px;
      }
      .mark {
        fill: var(--_ink);
        font: bold 7px var(--_font);
        text-anchor: end;
      }
    `,
  ];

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
        ${glyph(staffClef(), 'clef')}
        <g class="written" transform="translate(${added / 2} 0)">
          ${this.rest ? rest(writtenRest(length)) : nothing}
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
