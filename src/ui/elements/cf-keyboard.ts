/**
 * <cf-keyboard range="C2-C6">: a piano keyboard.
 *
 * It marks the notes the bus shows and the notes picked by hand; a click on a
 * key picks its note. The element holds no state about notes: every key is
 * drawn from the bus each time.
 */

import {
  type CSSResultGroup,
  css,
  html,
  type PropertyDeclarations,
  svg,
  type TemplateResult,
} from 'lit';
import { keyboardMarkers, parseKeyboardRange } from '../../core/index.ts';
import { type KeyShape, keyboardDrawing } from '../geometry/keyboard-geometry.ts';
import { themeStyles } from '../theme.ts';
import { InstrumentElement, markerClasses } from './instrument-element.ts';

export class CfKeyboard extends InstrumentElement {
  static override properties: PropertyDeclarations = {
    ...InstrumentElement.properties,
    range: {},
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      :host {
        --_white-key: var(--cf-white-key, #fff);
        --_black-key: var(--cf-black-key, #000);
        --_key-line: var(--cf-key-line, #000);
      }
      .key {
        cursor: pointer;
      }
      .white .body {
        fill: var(--_white-key);
        stroke: var(--_key-line);
      }
      .black .body {
        fill: var(--_black-key);
        stroke: var(--_key-line);
      }
      .marker {
        fill: var(--_marker);
        stroke: var(--_marker-line);
        stroke-width: 1px;
        opacity: 0;
      }
      .tone .marker,
      .root .marker,
      .picked .marker {
        opacity: 1;
      }
      .root .marker {
        fill: var(--_root);
      }
      .picked .marker {
        stroke: var(--_pick);
        stroke-width: 2px;
      }
      .octave {
        fill: var(--_ink);
        font: bold 16px var(--_font);
      }
    `,
  ];

  /** The lowest and the highest key, both drawn: "C2-C6", "A0 - C8". */
  declare range: string;

  constructor() {
    super();
    this.range = 'C2-C6';
  }

  protected override render(): TemplateResult {
    const range = parseKeyboardRange(this.range);
    if (!range.ok) {
      return html`<p class="problem" role="alert">${range.message}</p>`;
    }
    const drawing = keyboardDrawing(range.value);
    const markers = new Map(
      keyboardMarkers(range.value, this.activeBus.display.get()).map((marker) => [
        marker.pitch,
        marker,
      ]),
    );
    const key = (shape: KeyShape): TemplateResult => svg`
      <g
        class="key ${shape.color} ${markerClasses(markers.get(shape.pitch))}"
        data-pitch=${shape.pitch}
        @click=${() => this.togglePick(shape.pitch)}
      >
        <rect class="body" x=${shape.key.x} y=${shape.key.y} width=${shape.key.width} height=${shape.key.height} />
        <rect class="marker" x=${shape.marker.x} y=${shape.marker.y} width=${shape.marker.width} height=${shape.marker.height} />
      </g>`;

    return html`
      <svg viewBox="0 0 ${drawing.width} ${drawing.height}" role="img" aria-label="Piano keyboard">
        ${drawing.keys.map(key)}
        ${drawing.octaveNames.map(
          (name) => svg`<text class="octave" x=${name.x} y=${name.y}>${name.text}</text>`,
        )}
      </svg>
    `;
  }
}
