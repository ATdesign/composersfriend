/**
 * <cf-fretboard tuning="E2A2D3G3B3E4">: the fretboard of a guitar, a bass or
 * any other fretted instrument.
 *
 * It marks the notes the bus shows and the notes picked by hand, each with
 * its name; a click on a place picks its note. Under the board a slider with
 * two handles chooses the stretch of frets a hand covers: notes outside it
 * are faded. The stretch is two properties of the element, and both the
 * slider and the fading are drawn from them.
 */

import {
  type CSSResultGroup,
  css,
  html,
  type PropertyDeclarations,
  svg,
  type TemplateResult,
} from 'lit';
import {
  createFretboard,
  DEFAULT_FRET_COUNT,
  type Fretboard,
  type FretMarker,
  type FretRange,
  fretboardMarkers,
  fretRange,
  parseTuning,
} from '../../core/index.ts';
import {
  type FretboardDrawing,
  fretboardDrawing,
  fretCentre,
  fretNearest,
  type MarkerPlace,
  markerPlaces,
  SLIDER_HANDLE_HEIGHT,
  SLIDER_HANDLE_WIDTH,
} from '../geometry/fretboard-geometry.ts';
import { noteText } from '../note-text.ts';
import { themeStyles } from '../theme.ts';
import { InstrumentElement, markerClasses } from './instrument-element.ts';

/** What a "cf-range-change" event carries: the first and the last fret of the chosen stretch. */
export type RangeDetail = FretRange;

type Handle = 'from' | 'to';

export class CfFretboard extends InstrumentElement {
  static override properties: PropertyDeclarations = {
    ...InstrumentElement.properties,
    tuning: {},
    frets: { type: Number },
    fromFret: { type: Number, attribute: 'from-fret' },
    toFret: { type: Number, attribute: 'to-fret' },
    stringSpacing: { type: Number, attribute: 'string-spacing' },
    variant: { reflect: true },
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      :host {
        --_board: var(--cf-fretboard, #3e2119);
        --_fret-line: var(--cf-fret-line, #eee);
        --_nut: var(--cf-nut, #7c5b53);
        --_inlay: var(--cf-inlay, #fff);
        --_string: var(--cf-string, #ffe);
        --_string-shadow: var(--cf-string-shadow, #2d130c);
        --_range: var(--cf-range, #0b5a9d);
      }
      :host([variant='bass']) {
        --_board: var(--cf-fretboard, #111);
        --_nut: var(--cf-nut, #ddd);
        --_string-shadow: var(--cf-string-shadow, #000);
      }
      .fret {
        fill: var(--_board);
        stroke: var(--_fret-line);
      }
      .nut {
        fill: var(--_nut);
        stroke: var(--_fret-line);
      }
      .inlay {
        fill: var(--_inlay);
      }
      .string {
        stroke: var(--_string);
      }
      .string.wound {
        stroke-dasharray: 1 1;
      }
      .shadow {
        stroke: var(--_string-shadow);
      }
      .marker {
        cursor: pointer;
        opacity: 0;
      }
      .marker rect {
        fill: var(--_marker);
        stroke: var(--_marker-line);
      }
      .marker text {
        fill: var(--_marker-line);
        font: 10px var(--_font);
        text-anchor: middle;
      }
      .marker.tone,
      .marker.root,
      .marker.picked {
        opacity: 0.25;
      }
      .marker.in-range.tone,
      .marker.in-range.root,
      .marker.in-range.picked {
        opacity: 1;
      }
      .marker.in-range.tone rect {
        fill: var(--_tone);
      }
      .marker.in-range.root rect {
        fill: var(--_root);
      }
      .marker.tone text,
      .marker.root text {
        fill: var(--_ink);
      }
      .marker.picked rect {
        stroke: var(--_pick);
        stroke-width: 2px;
      }
      .track {
        stroke: var(--_muted);
        stroke-width: 4px;
        stroke-linecap: round;
      }
      .chosen {
        stroke: var(--_range);
        stroke-width: 4px;
        stroke-linecap: round;
      }
      .handle {
        fill: var(--_paper);
        stroke: var(--_marker-line);
        touch-action: none;
      }
    `,
  ];

  /** The open strings from the lowest to the highest, as note names with octaves: "E2A2D3G3B3E4". */
  declare tuning: string;
  /** The number of the highest fret. */
  declare frets: number;
  /** The first and the last fret of the stretch a hand covers; null for the end of the neck on that side. */
  declare fromFret: number | null;
  declare toFret: number | null;
  /** The distance between two strings, in units of the drawing. Null for the usual one. */
  declare stringSpacing: number | null;
  /** "bass" for the dark board of a bass; anything else for the board of a guitar. */
  declare variant: string | null;

  /** The handle that is being dragged, if any. */
  #dragged: Handle | null = null;

  constructor() {
    super();
    this.tuning = 'E2A2D3G3B3E4';
    this.frets = DEFAULT_FRET_COUNT;
    this.fromFret = null;
    this.toFret = null;
    this.stringSpacing = null;
    this.variant = null;
  }

  /** The fretboard the attributes describe, or the reason why there is none. */
  #model(): { fretboard: Fretboard } | { problem: string } {
    const tuning = parseTuning(this.tuning);
    if (!tuning.ok) {
      return { problem: tuning.message };
    }
    try {
      return { fretboard: createFretboard(tuning.value, this.frets) };
    } catch (error) {
      return { problem: error instanceof Error ? error.message : String(error) };
    }
  }

  #range(fretboard: Fretboard): FretRange {
    return fretRange(fretboard, this.fromFret ?? 0, this.toFret ?? fretboard.fretCount);
  }

  #drawing(fretboard: Fretboard): FretboardDrawing {
    return fretboardDrawing(
      fretboard,
      this.stringSpacing === null ? {} : { stringSpacing: this.stringSpacing },
    );
  }

  /** Moves one end of the chosen stretch to a fret. The other end stops it: the ends do not cross. */
  #moveHandle(fretboard: Fretboard, handle: Handle, fret: number): void {
    const current = this.#range(fretboard);
    const wanted =
      handle === 'from'
        ? fretRange(fretboard, Math.min(fret, current.to), current.to)
        : fretRange(fretboard, current.from, Math.max(fret, current.from));
    if (wanted.from === current.from && wanted.to === current.to) {
      return;
    }
    this.fromFret = wanted.from;
    this.toFret = wanted.to;
    this.announce<RangeDetail>('cf-range-change', wanted);
  }

  #onHandleKey(fretboard: Fretboard, handle: Handle, event: KeyboardEvent): void {
    const current = this.#range(fretboard)[handle];
    const targets: Readonly<Record<string, number>> = {
      ArrowLeft: current - 1,
      ArrowDown: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current + 1,
      Home: 0,
      End: fretboard.fretCount,
    };
    const target = targets[event.key];
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    this.#moveHandle(fretboard, handle, target);
  }

  #onHandleDown(handle: Handle, event: PointerEvent): void {
    this.#dragged = handle;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  }

  #onHandleMove(fretboard: Fretboard, drawing: FretboardDrawing, event: PointerEvent): void {
    const toDrawing = (event.currentTarget as SVGGraphicsElement).getScreenCTM()?.inverse();
    if (this.#dragged === null || toDrawing === undefined) {
      return;
    }
    const x = new DOMPoint(event.clientX, event.clientY).matrixTransform(toDrawing).x;
    this.#moveHandle(fretboard, this.#dragged, fretNearest(drawing, x));
  }

  #onHandleUp(): void {
    this.#dragged = null;
  }

  #marker(place: MarkerPlace, marker: FretMarker): TemplateResult {
    const { box } = place;
    return svg`
      <g
        class="marker ${markerClasses(marker)} ${marker.inRange ? 'in-range' : ''}"
        data-pitch=${marker.pitch}
        data-string=${marker.string}
        data-fret=${marker.fret}
        @click=${() => this.togglePick(marker.pitch)}
      >
        <rect x=${box.x} y=${box.y} width=${box.width} height=${box.height} />
        <text x=${box.x + box.width / 2} y=${box.y + box.height / 2 + 3.5}>${noteText(marker.name)}</text>
      </g>`;
  }

  #handle(
    fretboard: Fretboard,
    drawing: FretboardDrawing,
    handle: Handle,
    range: FretRange,
  ): TemplateResult {
    const fret = range[handle];
    const x = fretCentre(drawing, fret);
    const top = drawing.sliderY;
    const half = SLIDER_HANDLE_WIDTH / 2;
    return svg`
      <path
        class="handle"
        data-handle=${handle}
        d="M ${x} ${top} L ${x + half} ${top + SLIDER_HANDLE_HEIGHT} L ${x - half} ${top + SLIDER_HANDLE_HEIGHT} Z"
        role="slider"
        tabindex="0"
        aria-label=${handle === 'from' ? 'First fret shown' : 'Last fret shown'}
        aria-valuemin="0"
        aria-valuemax=${fretboard.fretCount}
        aria-valuenow=${fret}
        @keydown=${(event: KeyboardEvent) => this.#onHandleKey(fretboard, handle, event)}
        @pointerdown=${(event: PointerEvent) => this.#onHandleDown(handle, event)}
        @pointermove=${(event: PointerEvent) => this.#onHandleMove(fretboard, drawing, event)}
        @pointerup=${() => this.#onHandleUp()}
        @pointercancel=${() => this.#onHandleUp()}
      />`;
  }

  protected override render(): TemplateResult {
    const model = this.#model();
    if ('problem' in model) {
      return html`<p class="problem" role="alert">${model.problem}</p>`;
    }
    const { fretboard } = model;
    const drawing = this.#drawing(fretboard);
    const range = this.#range(fretboard);
    // A place whose note would lie above the highest MIDI note has no marker.
    const markers = new Map(
      fretboardMarkers(fretboard, this.activeBus.display.get(), range).map((marker) => [
        `${marker.string}:${marker.fret}`,
        marker,
      ]),
    );
    const box = (name: string, shape: { x: number; y: number; width: number; height: number }) =>
      svg`<rect class=${name} x=${shape.x} y=${shape.y} width=${shape.width} height=${shape.height} />`;
    const line = (name: string, y: number, width: number) =>
      svg`<line class=${name} x1=${drawing.stringsFrom} y1=${y} x2=${drawing.stringsTo} y2=${y} stroke-width=${width} />`;
    const sliderEnds = [fretCentre(drawing, 0), fretCentre(drawing, fretboard.fretCount)];
    const chosenEnds = [fretCentre(drawing, range.from), fretCentre(drawing, range.to)];

    return html`
      <svg viewBox="0 0 ${drawing.width} ${drawing.height}" role="group" aria-label="Fretboard">
        ${box('nut', drawing.nut)} ${drawing.frets.map((fret) => box('fret', fret))}
        ${drawing.inlays.map(
          (dot) => svg`<circle class="inlay" cx=${dot.x} cy=${dot.y} r=${dot.radius} />`,
        )}
        ${drawing.strings.map(
          (string) => svg`
            ${line('shadow', string.y + 1, string.width)}
            ${line(string.wound ? 'string wound' : 'string', string.y, string.width)}`,
        )}
        ${markerPlaces(drawing).map((place) => {
          const marker = markers.get(`${place.string}:${place.fret}`);
          return marker === undefined ? null : this.#marker(place, marker);
        })}
        <line class="track" x1=${sliderEnds[0]} y1=${drawing.sliderY} x2=${sliderEnds[1]} y2=${drawing.sliderY} />
        <line class="chosen" x1=${chosenEnds[0]} y1=${drawing.sliderY} x2=${chosenEnds[1]} y2=${drawing.sliderY} />
        ${this.#handle(fretboard, drawing, 'from', range)}
        ${this.#handle(fretboard, drawing, 'to', range)}
      </svg>
    `;
  }
}
