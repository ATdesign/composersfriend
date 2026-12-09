/**
 * <cf-circle-of-fifths>: the circle of fifths with its 24 keys, the two staves
 * with the signature of the chosen key, and a row that shows how the notes of
 * the scale lead to one another.
 *
 * A click on a key chooses it for everything on the bus; a click on the
 * chosen key lets go of it. The button in the middle switches between the
 * seven-note scale of the key and its pentatonic scale.
 */

import {
  type CSSResultGroup,
  css,
  html,
  type PropertyDeclarations,
  type PropertyValues,
  svg,
  type TemplateResult,
} from 'lit';
import { formatKey, type Key, parseKey, sameKey } from '../../core/index.ts';
import { BusElement, onPress } from '../bus-element.ts';
import {
  CIRCLE_CENTRE,
  CIRCLE_DRAWING_HEIGHT,
  CIRCLE_DRAWING_WIDTH,
  CIRCLE_RADIUS,
  type Clef,
  circleKeys,
  clefSign,
  KEY_MARKER_RADIUS,
  PENTATONIC_MARKER_RADIUS,
  type PlacedGlyph,
  RELATION_BOX_SIZE,
  RELATION_HEAD_HALF_HEIGHT,
  RELATION_HEAD_LENGTH,
  RELATION_LABEL_BASELINE,
  RELATION_TITLE,
  RING_INNER_RADIUS,
  RING_OUTER_RADIUS,
  relationArrows,
  relationBoxes,
  relationNotes,
  STAFF_LEFT,
  STAFF_LINE_WIDTH,
  STAFF_RIGHT,
  signatureCounts,
  signatureSigns,
  staffLetters,
  staffLines,
} from '../geometry/circle-geometry.ts';
import { NATURAL } from '../geometry/glyphs.ts';
import { noteText, signsText } from '../note-text.ts';
import { themeStyles } from '../theme.ts';

/** What a "cf-key-change" event carries: the key that is chosen now, or null. */
export interface KeyChangeDetail {
  readonly key: Key | null;
}

/** What a "cf-pentatonic-change" event carries. */
export interface PentatonicChangeDetail {
  readonly pentatonic: boolean;
}

function glyph(placed: PlacedGlyph, name: string): TemplateResult {
  const [a, b, c, d, e, f] = placed.glyph.matrix;
  return svg`<path class=${name} d=${placed.glyph.d} transform="matrix(${a} ${b} ${c} ${d} ${e + placed.x} ${f + placed.y})" />`;
}

/** How many dashes the ring of the keyboard focus has, whatever its size. */
const FOCUS_RING_DASHES = 8;

/** The ring that shows the keyboard focus. Its length is counted in dashes and gaps, so they always come out even. */
function focusRing(centre: { x: number; y: number }, radius: number): TemplateResult {
  return svg`<circle class="focus-ring" cx=${centre.x} cy=${centre.y} r=${radius} pathLength=${2 * FOCUS_RING_DASHES} />`;
}

export class CfCircleOfFifths extends BusElement {
  static override properties: PropertyDeclarations = {
    ...BusElement.properties,
    key: {},
    pentatonic: { type: Boolean },
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      :host {
        --_ring: var(--cf-ring, #333);
        --_ring-ink: var(--cf-ring-ink, #fff);
        --_faint: var(--cf-muted, #b3b3b3);
        --_box-line: var(--cf-muted, #888);
      }
      text {
        font-family: var(--_font-serif);
        text-anchor: middle;
        fill: var(--_ink);
      }
      .disc {
        fill: var(--_paper);
        stroke: var(--_ink);
        stroke-width: 0.18px;
      }
      .ring {
        fill: var(--_ring);
      }
      .hole {
        fill: var(--_paper);
      }
      .key text,
      .pentatonic text {
        font-size: 3.8px;
        dominant-baseline: central;
      }
      .key.minor text {
        fill: var(--_ring-ink);
      }
      .chosen-ring {
        fill: none;
        stroke: var(--_accent);
        stroke-width: 0.53px;
        opacity: 0;
      }
      .chosen .chosen-ring {
        opacity: 1;
      }
      /*
       * The keyboard focus is a dashed ring where the ring of the chosen key
       * lies. An outline would be measured in the units of this drawing,
       * which is shown several times their size, and would bury the keys
       * beside it.
       */
      [role='button']:focus-visible {
        outline: none;
      }
      .focus-ring {
        fill: none;
        stroke: var(--_accent);
        stroke-width: 1.1px;
        stroke-dasharray: 1 1;
        opacity: 0;
      }
      :focus-visible > .focus-ring {
        opacity: 1;
      }
      .count {
        font-size: 3.6px;
        dominant-baseline: central;
        fill: var(--_faint);
      }
      path.count {
        fill: var(--_faint);
      }
      .staff-line {
        stroke: var(--_ink);
        stroke-width: ${STAFF_LINE_WIDTH}px;
      }
      .clef,
      .sign {
        fill: var(--_ink);
      }
      .staff-letter {
        font-size: 3px;
        dominant-baseline: central;
      }
      .title {
        font-size: 4.6px;
        font-style: italic;
      }
      .relation-box {
        fill: none;
        stroke: var(--_box-line);
        stroke-width: 0.17px;
      }
      .relation-note {
        font-family: var(--_font);
        font-size: 4.6px;
        dominant-baseline: central;
      }
      .relation-label {
        font-size: 3.8px;
      }
      .relation-arrow {
        fill: none;
        stroke: var(--_ink);
        stroke-width: 0.2px;
      }
    `,
  ];

  /** The key to choose, as text: "D major", "F# minor". Setting it chooses that key on the bus. */
  declare key: string | null;
  /** Whether the pentatonic scale is shown. Setting it sets the switch on the bus. */
  declare pentatonic: boolean | null;

  constructor() {
    super();
    this.key = null;
    this.pentatonic = null;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has('key') && this.key !== null) {
      this.activeBus.key.set(parseKey(this.key));
    }
    if (changed.has('pentatonic') && this.pentatonic !== null) {
      this.activeBus.pentatonic.set(this.pentatonic);
    }
  }

  #chooseKey(key: Key): void {
    const bus = this.activeBus;
    const chosen = bus.key.get();
    const next = chosen !== null && sameKey(chosen, key) ? null : key;
    bus.key.set(next);
    this.announce<KeyChangeDetail>('cf-key-change', { key: next });
  }

  #togglePentatonic(): void {
    const bus = this.activeBus;
    const pentatonic = !bus.pentatonic.get();
    bus.pentatonic.set(pentatonic);
    this.announce<PentatonicChangeDetail>('cf-pentatonic-change', { pentatonic });
  }

  #circle(chosen: Key | null, pentatonic: boolean): TemplateResult {
    const centre = CIRCLE_CENTRE;
    const keys = circleKeys().map(({ key, centre: at }) => {
      const isChosen = chosen !== null && sameKey(chosen, key);
      const choose = (): void => this.#chooseKey(key);
      return svg`
        <g
          class="key ${key.mode} ${isChosen ? 'chosen' : ''}"
          data-key=${formatKey(key)}
          role="button"
          tabindex="0"
          aria-pressed=${isChosen}
          aria-label=${formatKey(key)}
          @click=${choose}
          @keydown=${onPress(choose)}
        >
          <circle class="chosen-ring" cx=${at.x} cy=${at.y} r=${KEY_MARKER_RADIUS} />
          ${focusRing(at, KEY_MARKER_RADIUS)}
          <text x=${at.x} y=${at.y}>${noteText(key.tonic)}</text>
        </g>`;
    });
    const counts = signatureCounts().map((entry) =>
      entry.signs === 'none'
        ? glyph(
            {
              glyph: NATURAL,
              x: entry.centre.x - NATURAL.width / 2,
              y: entry.centre.y - NATURAL.height / 2,
            },
            'count',
          )
        : svg`<text class="count" x=${entry.centre.x} y=${entry.centre.y}>${signsText(entry.count, entry.signs)}</text>`,
    );
    const toggle = (): void => this.#togglePentatonic();

    return svg`
      <circle class="disc" cx=${centre.x} cy=${centre.y} r=${CIRCLE_RADIUS} />
      <circle class="ring" cx=${centre.x} cy=${centre.y} r=${RING_OUTER_RADIUS} />
      <circle class="hole" cx=${centre.x} cy=${centre.y} r=${RING_INNER_RADIUS} />
      ${counts} ${keys}
      <g
        class="pentatonic ${pentatonic ? 'chosen' : ''}"
        role="button"
        tabindex="0"
        aria-pressed=${pentatonic}
        aria-label="Pentatonic scale"
        @click=${toggle}
        @keydown=${onPress(toggle)}
      >
        <circle class="hole" cx=${centre.x} cy=${centre.y} r=${PENTATONIC_MARKER_RADIUS} />
        <circle class="chosen-ring" cx=${centre.x} cy=${centre.y} r=${PENTATONIC_MARKER_RADIUS} />
        ${focusRing(centre, PENTATONIC_MARKER_RADIUS)}
        <text x=${centre.x} y=${centre.y}>P-t</text>
      </g>`;
  }

  #staff(clef: Clef, chosen: Key | null): TemplateResult {
    return svg`
      <g class="staff ${clef}">
        ${staffLines(clef).map(
          (y) =>
            svg`<line class="staff-line" x1=${STAFF_LEFT} y1=${y} x2=${STAFF_RIGHT} y2=${y} />`,
        )}
        ${glyph(clefSign(clef), 'clef')}
        ${staffLetters(clef).map(
          (letter) =>
            svg`<text class="staff-letter" x=${letter.centre.x} y=${letter.centre.y}>${letter.text}</text>`,
        )}
        ${signatureSigns(chosen, clef).map((sign) => glyph(sign, 'sign'))}
      </g>`;
  }

  #relations(): TemplateResult {
    const notes = relationNotes(this.activeBus.scale.get());
    const boxes = relationBoxes().map((box, index) => {
      const note = notes[index] ?? null;
      const middle = box.x + RELATION_BOX_SIZE / 2;
      return svg`
        <rect class="relation-box" x=${box.x} y=${box.y} width=${RELATION_BOX_SIZE} height=${RELATION_BOX_SIZE} />
        <text class="relation-note" data-place=${box.place} x=${middle} y=${box.y + RELATION_BOX_SIZE / 2}>${note === null ? '' : noteText(note)}</text>
        <text class="relation-label" x=${middle} y=${RELATION_LABEL_BASELINE}>${box.label}</text>`;
    });
    const arrows = relationArrows().map((arrow) => {
      const back = arrow.to.x > arrow.from.x ? -RELATION_HEAD_LENGTH : RELATION_HEAD_LENGTH;
      const { x, y } = arrow.to;
      return svg`<path class="relation-arrow" d="M ${arrow.from.x} ${y} L ${x} ${y} M ${x + back} ${y - RELATION_HEAD_HALF_HEIGHT} L ${x} ${y} L ${x + back} ${y + RELATION_HEAD_HALF_HEIGHT}" />`;
    });
    return svg`
      <text class="title" x=${RELATION_TITLE.x} y=${RELATION_TITLE.y}>Note relationships</text>
      ${boxes} ${arrows}`;
  }

  protected override render(): TemplateResult {
    const bus = this.activeBus;
    const chosen = bus.key.get();
    return html`
      <svg
        viewBox="0 0 ${CIRCLE_DRAWING_WIDTH} ${CIRCLE_DRAWING_HEIGHT}"
        role="group"
        aria-label="Circle of fifths"
      >
        ${this.#circle(chosen, bus.pentatonic.get())} ${this.#staff('treble', chosen)}
        ${this.#staff('bass', chosen)} ${this.#relations()}
      </svg>
    `;
  }
}
