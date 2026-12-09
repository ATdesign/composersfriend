/**
 * <cf-fingering-chart pitch="C#5">: the keys of a wind instrument, with the
 * ones pressed for a note filled in.
 *
 * The note is a written pitch, the one the player reads. For a note the
 * instrument does not have, the whole chart is drawn faint.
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
  fingeringOf,
  type MidiNote,
  parseNoteName,
} from '../../core/index.ts';
import {
  SAX_CHART_HEIGHT,
  SAX_CHART_KEYS,
  SAX_CHART_LINES,
  SAX_CHART_WIDTH,
} from '../geometry/sax-chart-keys.ts';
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
    chart: { attribute: false },
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      :host {
        --_pressed: var(--cf-pressed, var(--cf-ink, #000));
      }
      .key,
      .line {
        fill: var(--_paper);
        stroke: var(--_ink);
      }
      .key.pressed {
        fill: var(--_pressed);
      }
      .out-of-range .key,
      .out-of-range .line {
        opacity: 0.25;
      }
    `,
  ];

  /** The written note whose fingering is shown, as a MIDI note; null for none. As an attribute: a name or a number. */
  declare pitch: MidiNote | null;
  /** The chart of the instrument. The alto saxophone's unless another is given. */
  declare chart: FingeringChart;

  constructor() {
    super();
    this.pitch = null;
    this.chart = ALTO_SAXOPHONE;
  }

  protected override render(): TemplateResult {
    const fingering = this.pitch === null ? null : fingeringOf(this.chart, this.pitch);
    const pressed = new Set([
      ...(fingering?.left ?? []).map((key) => `left ${key}`),
      ...(fingering?.right ?? []).map((key) => `right ${key}`),
    ]);
    const outOfRange = this.pitch !== null && fingering === null;
    return html`
      <svg
        class=${outOfRange ? 'out-of-range' : ''}
        viewBox="0 0 ${SAX_CHART_WIDTH} ${SAX_CHART_HEIGHT}"
        role="img"
        aria-label="Fingering chart of the ${this.chart.instrument.toLowerCase()}"
      >
        ${SAX_CHART_LINES.map(
          (line) =>
            svg`<path class="line" d=${line.d} transform="matrix(${line.matrix.join(' ')})" stroke-width=${line.strokeWidth} />`,
        )}
        ${SAX_CHART_KEYS.map(
          (key) => svg`
            <path
              class="key ${pressed.has(`${key.hand} ${key.number}`) ? 'pressed' : ''}"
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
