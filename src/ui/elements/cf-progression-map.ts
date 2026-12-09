/**
 * <cf-progression-map>: the chords of the chosen key, laid out as a map of
 * which chord tends to follow which.
 *
 * There is one map for major keys and one for minor keys. A heavy arrow is a
 * strong step, a dashed one a weak step. A click on a chord announces it, so
 * that a page can add it to a sequence. Without a key the boxes show the
 * degrees of a major key as roman numerals.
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
import {
  type ChordQualityId,
  type DiatonicChord,
  diatonicChords,
  formatSpelledPitch,
  type Key,
  parseKey,
  type SpelledPitch,
} from '../../core/index.ts';
import { BusElement, onPress } from '../bus-element.ts';
import {
  CHART_BOX_HEIGHT,
  CHART_BOX_WIDTH,
  type ChartArrow,
  type ChartBox,
} from '../geometry/progression-charts.ts';
import {
  arrowHead,
  arrowLineWidth,
  boxTextPlace,
  chartOf,
} from '../geometry/progression-geometry.ts';
import { noteText } from '../note-text.ts';
import { themeStyles } from '../theme.ts';

/** What a "cf-chord-pick" event carries: the chord of the box that was clicked. */
export interface ChordPickDetail {
  /** The root as the key writes it. */
  readonly root: SpelledPitch;
  readonly quality: ChordQualityId;
  /** The chord in the text format of the sequencer, without a length: "Bb maj". */
  readonly text: string;
}

/** The key whose numerals label the boxes while no key is chosen. */
const KEY_FOR_NUMERALS: Key = { tonic: { letter: 'C', alteration: 0 }, mode: 'major' };

export class CfProgressionMap extends BusElement {
  static override properties: PropertyDeclarations = {
    ...BusElement.properties,
    key: {},
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      text {
        font-family: var(--_font);
        fill: var(--_ink);
      }
      .box rect {
        fill: var(--_paper);
        stroke: var(--_ink);
        stroke-width: 1px;
      }
      .box.home rect {
        stroke: var(--_accent);
        stroke-width: 2px;
      }
      .box text {
        font-size: 16px;
        text-anchor: middle;
      }
      .box.empty text {
        fill: var(--_muted);
      }
      .line {
        fill: none;
        stroke: var(--_ink);
      }
      .line.weak {
        stroke-dasharray: 6 2;
      }
      .head {
        fill: var(--_ink);
      }
      .caption {
        font-family: var(--_font-serif);
        font-size: 18.9px;
      }
    `,
  ];

  /** The key to choose, as text: "D major", "F# minor". Setting it chooses that key on the bus. */
  declare key: string | null;

  constructor() {
    super();
    this.key = null;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has('key') && this.key !== null) {
      this.activeBus.key.set(parseKey(this.key));
    }
  }

  #pick(chord: DiatonicChord): void {
    this.announce<ChordPickDetail>('cf-chord-pick', {
      root: chord.root,
      quality: chord.quality,
      text: `${formatSpelledPitch(chord.root)} ${chord.quality}`,
    });
  }

  #box(box: ChartBox, chord: DiatonicChord | undefined, hasKey: boolean): TemplateResult {
    const place = boxTextPlace(box);
    const frame = svg`<rect x=${box.x} y=${box.y} width=${CHART_BOX_WIDTH} height=${CHART_BOX_HEIGHT} />`;
    const home = box.home ? 'home' : '';
    if (chord === undefined || !hasKey) {
      return svg`
        <g class="box empty ${home}" data-degree=${box.degree}>
          ${frame}
          <text x=${place.x} y=${place.y}>${chord?.numeral ?? ''}</text>
        </g>`;
    }
    const pick = (): void => this.#pick(chord);
    const name = `${noteText(chord.root)} ${chord.quality}`;
    return svg`
      <g
        class="box ${home}"
        data-degree=${box.degree}
        role="button"
        tabindex="0"
        aria-label=${name}
        @click=${pick}
        @keydown=${onPress(pick)}
      >
        ${frame}
        <text x=${place.x} y=${place.y}>${name}</text>
      </g>`;
  }

  #arrow(arrow: ChartArrow): TemplateResult {
    const line = arrow.points.map(([x, y]) => `${x},${y}`).join(' ');
    const head = arrowHead(arrow)
      .map((corner) => `${corner.x},${corner.y}`)
      .join(' ');
    return svg`
      <polyline class="line ${arrow.weight}" points=${line} stroke-width=${arrowLineWidth(arrow.weight)} />
      <polygon class="head" points=${head} />`;
  }

  protected override render(): TemplateResult {
    const key = this.activeBus.key.get();
    const chart = chartOf(key?.mode ?? 'major');
    const chords = diatonicChords(key ?? KEY_FOR_NUMERALS);
    return html`
      <svg viewBox="0 0 ${chart.width} ${chart.height}" role="group" aria-label="Chord progressions">
        ${chart.arrows.map((arrow) => this.#arrow(arrow))}
        ${chart.boxes.map((box) =>
          this.#box(
            box,
            chords.find((chord) => chord.degree === box.degree),
            key !== null,
          ),
        )}
        <text class="caption" x=${chart.caption.x} y=${chart.caption.y}>To any chord</text>
      </svg>
    `;
  }
}
