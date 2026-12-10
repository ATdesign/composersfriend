/**
 * <cf-fingering-chart instrument="concert-flute" pitch="C#5">: the keys of a
 * wind instrument, with the ones pressed for a note filled in.
 *
 * The note is a written pitch, the one the player reads. A pressed key is
 * filled in the colour of the hand that presses it, one colour for the left
 * hand and another for the right, as the first version of Sax Player's Friend
 * did: the eye then has each hand's share of a fingering at a glance. For a
 * note the instrument does not have, every key is filled grey.
 *
 * The instrument is one of the library's charts, named by its id, or a chart
 * of the page's own handed over as an object. A chart of the library brings
 * its drawing of the keys; a chart of the page's own needs one given with it.
 */

import {
  type CSSResultGroup,
  css,
  html,
  LitElement,
  type PropertyDeclarations,
  svg,
  type TemplateResult,
} from 'lit';
import {
  ALTO_SAXOPHONE,
  type FingeringChart,
  fingeringChartNamed,
  fingeringOf,
  type MidiNote,
  parseNoteName,
} from '../../core/index.ts';
import type { ChartDrawing } from '../geometry/chart-drawing.ts';
import { drawingOf } from '../geometry/chart-drawings.ts';
import { themeStyles } from '../theme.ts';

/** Reads a pitch attribute: a note name such as "C#5", or a MIDI note number. */
export function pitchFromAttribute(text: string | null): MidiNote | null {
  if (text === null || text.trim() === '') {
    return null;
  }
  return /^\s*\d+\s*$/.test(text) ? Number(text) : parseNoteName(text.trim());
}

export class CfFingeringChart extends LitElement {
  static override properties: PropertyDeclarations = {
    pitch: { converter: { fromAttribute: pitchFromAttribute } },
    instrument: {},
    chart: { attribute: false },
    drawing: { attribute: false },
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      :host {
        --_left-hand: var(--cf-left-hand, #ea3c85);
        --_right-hand: var(--cf-right-hand, #37d873);
        --_out-of-range: var(--cf-out-of-range, #777);
      }
      .key,
      .line {
        fill: var(--_paper);
        stroke: var(--_ink);
      }
      .key.left.pressed {
        fill: var(--_left-hand);
      }
      .key.right.pressed {
        fill: var(--_right-hand);
      }
      .out-of-range .key {
        fill: var(--_out-of-range);
      }
    `,
  ];

  /** The written note whose fingering is shown, as a MIDI note; null for none. As an attribute: a name or a number. */
  declare pitch: MidiNote | null;
  /**
   * The id of one of the library's charts: "alto-saxophone", "concert-flute".
   * When it is given it decides the instrument, whatever chart is set.
   */
  declare instrument: string | null;
  /** The chart of the instrument, where no id is given. The alto saxophone's unless another is set. */
  declare chart: FingeringChart;
  /**
   * The drawing of the keys. The library's own for the chart unless one is
   * given, which a chart from outside the library needs.
   */
  declare drawing: ChartDrawing | null;

  constructor() {
    super();
    this.pitch = null;
    this.instrument = null;
    this.chart = ALTO_SAXOPHONE;
    this.drawing = null;
  }

  protected override render(): TemplateResult {
    const chart = this.instrument === null ? this.chart : fingeringChartNamed(this.instrument);
    if (chart === null) {
      return html`<p class="problem" role="alert">
        No fingering chart is known by the name “${this.instrument}”.
      </p>`;
    }
    const drawing = this.drawing ?? drawingOf(chart);
    if (drawing === null) {
      return html`<p class="problem" role="alert">
        There is no drawing of the keys of this instrument: ${chart.instrument}.
      </p>`;
    }
    const fingering = this.pitch === null ? null : fingeringOf(chart, this.pitch);
    const pressed = new Set([
      ...(fingering?.left ?? []).map((key) => `left ${key}`),
      ...(fingering?.right ?? []).map((key) => `right ${key}`),
    ]);
    const outOfRange = this.pitch !== null && fingering === null;
    return html`
      <svg
        class=${outOfRange ? 'out-of-range' : ''}
        viewBox="0 0 ${drawing.width} ${drawing.height}"
        role="img"
        aria-label="Fingering chart of the ${chart.instrument.toLowerCase()}"
      >
        ${drawing.lines.map(
          (line) =>
            svg`<path class="line" d=${line.d} transform="matrix(${line.matrix.join(' ')})" stroke-width=${line.strokeWidth} />`,
        )}
        ${drawing.keys.map(
          (key) => svg`
            <path
              class="key ${key.hand} ${pressed.has(`${key.hand} ${key.number}`) ? 'pressed' : ''}"
              data-key="${key.hand} ${key.number}"
              d=${key.d}
              transform="matrix(${key.matrix.join(' ')})"
              stroke-width=${key.strokeWidth}
            />`,
        )}
      </svg>
    `;
  }
}
