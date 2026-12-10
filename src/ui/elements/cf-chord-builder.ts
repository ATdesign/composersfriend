/**
 * <cf-chord-builder>: twelve buttons for a root, a button for each chord type
 * and one to add the chord that is put together.
 *
 * The root and the chord type are properties of the element; a click sets one
 * of them or, on the one that is set, clears it. While both are set the chord
 * is shown on every instrument of the bus. The button in the middle of the
 * wheel announces the chord, so that a page can add it to a sequence.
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
  formatSpelledPitch,
  highlightOfChord,
  type InstrumentBus,
  isPitchClass,
  type PitchClass,
  parseChordQuality,
  parsePitchClass,
  spellPitchClassIn,
} from '../../core/index.ts';
import { BusElement, onPress } from '../bus-element.ts';
import {
  CHORD_BUILDER_HEIGHT,
  chordBuilderWidth,
  qualityButtons,
  ROOT_BUTTON_RADIUS,
  rootButtons,
  WHEEL_CENTRE,
} from '../geometry/chord-builder-geometry.ts';
import { noteText } from '../note-text.ts';
import { themeStyles } from '../theme.ts';

/** What a "cf-chord-change" event carries: what is set now. Either part may be null. */
export interface ChordChangeDetail {
  readonly root: PitchClass | null;
  readonly quality: ChordQualityId | null;
}

/** What a "cf-chord-add" event carries: the chord to add. */
export interface ChordAddDetail {
  readonly root: PitchClass;
  readonly quality: ChordQualityId;
  /** The chord in the text format of the sequencer, without a length, written as the bus writes notes: "Bb maj". */
  readonly text: string;
}

export class CfChordBuilder extends BusElement {
  static override properties: PropertyDeclarations = {
    ...BusElement.properties,
    root: {
      converter: {
        fromAttribute: (text: string | null): PitchClass | null =>
          text === null ? null : parsePitchClass(text),
      },
    },
    quality: {
      converter: {
        fromAttribute: (text: string | null): ChordQualityId | null =>
          text === null ? null : parseChordQuality(text),
      },
    },
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      text {
        font-family: var(--_font);
        fill: var(--_ink);
        text-anchor: middle;
        dominant-baseline: central;
      }
      .root circle,
      .add circle,
      .quality rect {
        fill: var(--_paper);
        stroke: var(--_muted);
        stroke-width: 3px;
      }
      .chosen circle,
      .chosen rect {
        stroke: var(--_accent);
      }
      .root text,
      .quality text {
        font-size: 14px;
      }
      .add text {
        font-size: 30px;
      }
      .add.idle {
        cursor: default;
        opacity: 0.45;
      }
    `,
  ];

  /** The root that is set, as a pitch class from 0 (C) to 11 (B), or null. As an attribute: a note name. */
  declare root: PitchClass | null;
  /** The chord type that is set, e.g. "min7", or null. */
  declare quality: ChordQualityId | null;

  constructor() {
    super();
    this.root = null;
    this.quality = null;
  }

  /** The root and the type when both are set and valid. */
  #chord(): { root: PitchClass; quality: ChordQualityId } | null {
    const { root, quality } = this;
    return root !== null && quality !== null && isPitchClass(root) ? { root, quality } : null;
  }

  /** The bus the chord was last put on, so that it can be taken off there when the bus changes. */
  #shownOn: InstrumentBus | null = null;

  /** Puts the chord on the instruments of the bus, or takes it off while a part is missing. */
  #show(): void {
    const bus = this.activeBus;
    const chord = this.#chord();
    if (this.#shownOn !== null && this.#shownOn !== bus) {
      this.#shownOn.highlights.set('builder', null);
    }
    this.#shownOn = bus;
    bus.highlights.set(
      'builder',
      chord === null ? null : highlightOfChord(chord.root, chord.quality),
    );
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has('root') || changed.has('quality') || changed.has('bus')) {
      this.#show();
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Back on the page, perhaps in another place: the chord it holds is shown again.
    this.#show();
  }

  override disconnectedCallback(): void {
    // An element that is gone shows nothing on the instruments any more.
    this.#shownOn?.highlights.set('builder', null);
    this.#shownOn = null;
    super.disconnectedCallback();
  }

  #announceChange(): void {
    this.announce<ChordChangeDetail>('cf-chord-change', { root: this.root, quality: this.quality });
  }

  #chooseRoot(pitchClass: PitchClass): void {
    this.root = this.root === pitchClass ? null : pitchClass;
    this.#announceChange();
  }

  #chooseQuality(quality: ChordQualityId): void {
    this.quality = this.quality === quality ? null : quality;
    this.#announceChange();
  }

  #add(): void {
    const chord = this.#chord();
    if (chord === null) {
      return;
    }
    const written = spellPitchClassIn(this.activeBus.display.get().spelling, chord.root);
    this.announce<ChordAddDetail>('cf-chord-add', {
      ...chord,
      text: `${formatSpelledPitch(written)} ${chord.quality}`,
    });
  }

  protected override render(): TemplateResult {
    const spelling = this.activeBus.display.get().spelling;
    const roots = rootButtons().map(({ pitchClass, centre }) => {
      const choose = (): void => this.#chooseRoot(pitchClass);
      const name = noteText(spellPitchClassIn(spelling, pitchClass));
      const chosen = this.root === pitchClass;
      return svg`
        <g
          class="root ${chosen ? 'chosen' : ''}"
          data-root=${pitchClass}
          role="button"
          tabindex="0"
          aria-pressed=${chosen}
          aria-label="Root ${name}"
          @click=${choose}
          @keydown=${onPress(choose)}
        >
          <circle cx=${centre.x} cy=${centre.y} r=${ROOT_BUTTON_RADIUS} />
          <text x=${centre.x} y=${centre.y}>${name}</text>
        </g>`;
    });
    const qualities = qualityButtons().map(({ quality, box }) => {
      const choose = (): void => this.#chooseQuality(quality);
      const chosen = this.quality === quality;
      return svg`
        <g
          class="quality ${chosen ? 'chosen' : ''}"
          data-quality=${quality}
          role="button"
          tabindex="0"
          aria-pressed=${chosen}
          aria-label="Chord type ${quality}"
          @click=${choose}
          @keydown=${onPress(choose)}
        >
          <rect x=${box.x} y=${box.y} width=${box.width} height=${box.height} />
          <text x=${box.x + box.width / 2} y=${box.y + box.height / 2}>${quality}</text>
        </g>`;
    });
    const add = (): void => this.#add();
    const ready = this.#chord() !== null;

    return html`
      <svg
        viewBox="0 0 ${chordBuilderWidth()} ${CHORD_BUILDER_HEIGHT}"
        role="group"
        aria-label="Chord builder"
      >
        ${roots}
        <g
          class="add ${ready ? '' : 'idle'}"
          role="button"
          tabindex="0"
          aria-disabled=${!ready}
          aria-label="Add the chord"
          @click=${add}
          @keydown=${onPress(add)}
        >
          <circle cx=${WHEEL_CENTRE.x} cy=${WHEEL_CENTRE.y} r=${ROOT_BUTTON_RADIUS} />
          <text x=${WHEEL_CENTRE.x} y=${WHEEL_CENTRE.y}>+</text>
        </g>
        ${qualities}
      </svg>
    `;
  }
}
