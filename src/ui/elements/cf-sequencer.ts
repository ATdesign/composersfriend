/**
 * <cf-sequencer>: the view of a sequencer store. It shows the active sequence
 * as a timeline and as a row of cards, one per step, and has the controls to
 * play it, set the tempo, and move it in and out as text.
 *
 * Three things are there only when a page asks for them, since not every
 * sequence has a use for them: the controls for several parts (the "parts"
 * attribute), a switch on every card that turns the step into a rest
 * ("rests"), and a Record button (when the element is given a recorder).
 *
 * The element is given a store, and a session to play through. Everything it
 * shows is drawn from the two on every change, and everything the user does
 * is a command to the store, so the element holds no copy of a step, of the
 * selection or of the playhead. It works for any kind of step: what a step is
 * called comes from the kind, and a page can add fields for what is special
 * to its kind (the octave of a chord) and its own way of writing names.
 *
 * It looks things up only inside its own shadow root, so any number of
 * sequencers can live on one page.
 */

import {
  type CSSResultGroup,
  css,
  html,
  LitElement,
  nothing,
  type PropertyDeclarations,
  type PropertyValues,
  svg,
  type TemplateResult,
} from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import {
  activeSequence,
  type Command,
  compile,
  formatFraction,
  formatPartsText,
  formatSequenceText,
  type ParsedSequenceText,
  parseDuration,
  parsePartsText,
  parseSequenceText,
  parseTempo,
  type Recorder,
  type Session,
  type Step,
  type StepDraft,
  type StepId,
  type Store,
  sequenceLabel,
  type Unsubscribe,
} from '../../core/index.ts';
import {
  TIMELINE_BLOCK_HEIGHT,
  TIMELINE_RULER_HEIGHT,
  TIMELINE_WIDTH,
  timelineLayout,
} from '../geometry/timeline-geometry.ts';
import { themeStyles } from '../theme.ts';

/**
 * A field of a card for something only one kind of step has, such as the
 * octave of a chord: a value that can be stepped up and down and typed.
 */
export interface StepField<P> {
  /** What stands before the field on the card, e.g. "Octave". */
  readonly label: string;
  /** The value as it is shown and typed. */
  text(payload: P): string;
  /** The payload one step up (1) or down (-1), or null where the value ends. */
  stepped(payload: P, direction: 1 | -1): P | null;
  /** The payload with the value set from typed text, or null when the text is no value. */
  parsed(payload: P, text: string): P | null;
}

/** What a "cf-sequence-import" event carries: what was imported, for a page that reads more from it. */
export interface SequenceImportDetail {
  /** How many steps were imported, in all parts together. */
  readonly steps: number;
  /** How many parts the text held. Always 1 for a sequencer without parts. */
  readonly parts: number;
  /** The contents of the {* ... *} comments of the text. */
  readonly comments: readonly string[];
}

/** Which side of a card a dragged card would be dropped on. */
interface DropPlace {
  readonly stepId: StepId;
  readonly side: 'before' | 'after';
}

type TextDialog = { readonly mode: 'export' } | { readonly mode: 'import'; readonly text: string };

const TAKE_TOO_LONG = 'The take was too long to be written down, and was dropped.';

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export class CfSequencer<P = unknown> extends LitElement {
  static override properties: PropertyDeclarations = {
    store: { attribute: false },
    session: { attribute: false },
    fields: { attribute: false },
    labelOf: { attribute: false },
    cardPicture: { attribute: false },
    comment: {},
    parts: { type: Boolean },
    rests: { type: Boolean },
    recorder: { attribute: false },
    recordBlocked: { attribute: 'record-blocked' },
    clock: { attribute: false },
    dropPlace: { state: true },
    textDialog: { state: true },
    notice: { state: true },
  };

  static override styles: CSSResultGroup = [
    themeStyles,
    css`
      :host {
        --_playing: var(--cf-range, #0b5a9d);
        --_card-line: var(--cf-card-line, #ddd);
        font: 14px var(--_font);
        color: var(--_ink);
      }
      button,
      input,
      textarea {
        font: inherit;
        color: inherit;
      }
      button.plain {
        background: none;
        border: 1px solid transparent;
        cursor: pointer;
        padding: 3px 5px;
      }
      button.plain:disabled {
        cursor: default;
        opacity: 0.45;
      }
      button:focus-visible,
      input:focus-visible,
      .handle:focus-visible {
        outline: 2px solid var(--_accent);
        outline-offset: 1px;
      }
      .controls {
        align-items: center;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        justify-content: center;
        margin-bottom: 8px;
      }
      .play[aria-pressed='true'] {
        border-color: var(--_accent);
      }
      .record[aria-pressed='true'] {
        border-color: var(--cf-danger, #c00);
        color: var(--cf-danger, #c00);
      }
      .notice,
      .recording {
        margin: 0 0 8px;
        text-align: center;
      }
      .notice {
        color: var(--cf-danger, #c00);
      }
      .take {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        justify-content: center;
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
      }
      .take li {
        border: 1px dashed var(--_marker-line);
        font-size: 0.85em;
        padding: 2px 6px;
      }
      .take li.rest {
        color: var(--_muted);
      }
      .tempo {
        width: 50px;
      }
      .track {
        fill: var(--_marker);
      }
      .block {
        cursor: pointer;
        fill: var(--_paper);
        stroke: var(--_ink);
        stroke-width: 1px;
        vector-effect: non-scaling-stroke;
      }
      .block.rest {
        fill: var(--_marker);
      }
      .block.selected {
        fill: var(--_accent);
      }
      .block.playing {
        fill: var(--_playing);
      }
      .tick {
        stroke: var(--_marker-line);
        stroke-width: 2px;
      }
      .cards {
        display: grid;
        gap: 8px;
        grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
        list-style: none;
        margin: 12px 0 0;
        padding: 0;
      }
      /* A card with a picture needs the room of one: four to a row on a full page, as in the first version. */
      .cards.pictured {
        grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      }
      .card {
        border: 1px solid var(--_card-line);
        box-shadow: 0 2px 6px rgb(0 0 0 / 8%);
        padding: 5px;
        position: relative;
      }
      .card.selected {
        border-color: var(--_accent);
      }
      .card.playing {
        box-shadow: inset 0 0 0 2px var(--_playing);
      }
      .card.drop-before::before,
      .card.drop-after::after {
        background: var(--_accent);
        bottom: -1px;
        content: '';
        position: absolute;
        top: -1px;
        width: 3px;
      }
      .card.drop-before::before {
        left: -6px;
      }
      .card.drop-after::after {
        right: -6px;
      }
      .head {
        align-items: center;
        display: flex;
        gap: 4px;
        margin-bottom: 0.6em;
      }
      .handle {
        cursor: grab;
        padding: 0 3px;
      }
      .name {
        font-size: 0.9em;
      }
      .tie,
      .rest-switch {
        font-size: 0.8em;
      }
      .tie[aria-pressed='true'],
      .rest-switch[aria-pressed='true'] {
        border-color: var(--_marker-line);
      }
      .card.rest .name {
        opacity: 0.45;
      }
      .tie.ignored {
        text-decoration: line-through;
      }
      /*
       * The picture of a step is a small one in the middle of its card, of
       * one size whatever the width of the card: a card is for the step, and
       * a drawing that grew with it would leave the card mostly empty.
       */
      .picture {
        margin: 0 auto 2px;
        max-width: var(--cf-card-picture-width, 130px);
      }
      .field {
        align-items: center;
        display: flex;
        font-size: 0.85em;
        gap: 4px;
        margin: 4px 0;
      }
      .field-label {
        width: 50px;
      }
      .field input {
        width: 40px;
      }
      .actions {
        font-size: 0.85em;
        margin-top: 6px;
      }
      .delete {
        color: var(--cf-danger, #c00);
      }
      .empty {
        color: var(--_muted);
        text-align: center;
      }
      dialog {
        background: var(--_paper);
        border: 1px solid var(--_marker-line);
        color: var(--_ink);
        max-width: 90vw;
        width: 34rem;
      }
      dialog h2 {
        font-size: 1.1em;
        margin: 0 0 0.5em;
      }
      dialog textarea {
        box-sizing: border-box;
        height: 8em;
        width: 100%;
      }
      .issues {
        color: var(--cf-danger, #c00);
        margin: 0.4em 0;
        padding-left: 1.2em;
      }
      .dialog-actions {
        display: flex;
        gap: 8px;
        justify-content: flex-end;
        margin-top: 0.6em;
      }
    `,
  ];

  /** The store whose active sequence is shown and edited. */
  declare store: Store<P> | null;
  /** What plays the sequence. Without one the sequence can be edited but not heard. */
  declare session: Session | null;
  /** Fields of a card for what is special to this kind of step. */
  declare fields: readonly StepField<P>[];
  /** How a step is named on its card. The kind's own label when null. */
  declare labelOf: ((payload: P) => string) | null;
  /**
   * A picture of a step for its card, drawn under the name: for a sequence of
   * notes, the note written on a staff. Null for cards without a picture.
   */
  declare cardPicture: ((step: Step<P>) => TemplateResult) | null;
  /** A comment written at the start of exported text, e.g. "Scale: D major". */
  declare comment: string | null;
  /**
   * True to show the controls for parts: which one is shown, and adding,
   * copying and removing one. Text then moves in and out with all the parts.
   */
  declare parts: boolean;
  /** True to give every card a switch that turns its step into a rest. */
  declare rests: boolean;
  /**
   * The recorder of the session. With one, the controls have a Record button,
   * and a take is shown while it is played. It must be the recorder the
   * session was created with.
   */
  declare recorder: Recorder<P> | null;
  /**
   * Why no take can be started just now, e.g. "Turn MIDI input on first". The
   * Record button then shows this in place of starting one. Null when
   * recording can start.
   */
  declare recordBlocked: string | null;
  /**
   * Reads the clock a take is timed on, in milliseconds. It has to be the
   * clock of whatever feeds the recorder; that of performance.now() unless
   * another is given, which is the clock of MIDI messages in a browser.
   */
  declare clock: () => number;
  /** Where a card that is being dragged would land. */
  declare dropPlace: DropPlace | null;
  /** The dialog for moving text in or out, while it is open. */
  declare textDialog: TextDialog | null;
  /** Something the user has to be told about recording, or null. */
  declare notice: string | null;

  /** The step that is being dragged. */
  #dragged: StepId | null = null;
  #stopListening: Unsubscribe[] = [];

  constructor() {
    super();
    this.store = null;
    this.session = null;
    this.fields = [];
    this.labelOf = null;
    this.cardPicture = null;
    this.comment = null;
    this.parts = false;
    this.rests = false;
    this.recorder = null;
    this.recordBlocked = null;
    this.clock = () => performance.now();
    this.dropPlace = null;
    this.textDialog = null;
    this.notice = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#forget();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('store') || changed.has('session')) {
      this.#listen();
    }
    if (changed.has('recordBlocked') && this.recordBlocked === null) {
      // What stood in the way is gone, and so is the reason to say so.
      this.notice = null;
    }
  }

  protected override updated(): void {
    // A dialog opens and closes by a call, not by an attribute.
    const dialog = this.renderRoot.querySelector('dialog');
    if (dialog !== null && this.textDialog !== null && !dialog.open) {
      dialog.showModal();
    }
  }

  #listen(): void {
    this.#forget();
    const redraw = (): void => this.requestUpdate();
    this.#stopListening = [
      ...(this.store === null ? [] : [this.store.subscribe(redraw)]),
      ...(this.session === null ? [] : [this.session.subscribe(redraw)]),
    ];
  }

  #forget(): void {
    for (const stop of this.#stopListening) {
      stop();
    }
    this.#stopListening = [];
  }

  /** Sends a command to the store. Returns whether it was accepted. */
  #dispatch(store: Store<P>, command: Command<P>): boolean {
    return store.dispatch(command).error === null;
  }

  #label(store: Store<P>, step: Step<P> | StepDraft<P>): string {
    return (this.labelOf ?? store.config.kind.label)(step.payload);
  }

  // -------------------------------------------------------------------------
  // What the controls do
  // -------------------------------------------------------------------------

  #onTempoTyped(store: Store<P>, event: Event): void {
    const bpm = parseTempo((event.target as HTMLInputElement).value);
    if (bpm !== null) {
      this.#dispatch(store, { type: 'setTempo', bpm });
    }
    // Drawn again in every case: text that is no tempo gives way to the tempo that is set.
    this.requestUpdate();
  }

  /**
   * Starts a take, or ends the one that runs and keeps it. Where something
   * stands in the way of a take, the user is told what.
   */
  #toggleRecord(session: Session): void {
    if (this.recordBlocked !== null && session.getState().status !== 'recording') {
      this.notice = this.recordBlocked;
      return;
    }
    this.notice = null;
    try {
      session.toggleRecord(this.clock());
    } catch {
      // A take throws for one thing only: it is too long to be written down. It is gone then.
      this.notice = TAKE_TOO_LONG;
    }
  }

  #select(store: Store<P>, stepId: StepId): void {
    this.#dispatch(store, { type: 'toggleSelectStep', stepId });
    if (store.getState().selectedStepId === stepId) {
      this.session?.previewStep(stepId);
    }
  }

  #onLengthTyped(store: Store<P>, step: Step<P>, event: Event): void {
    const typed = parseDuration((event.target as HTMLInputElement).value);
    if (typed !== null) {
      this.#dispatch(store, { type: 'setDuration', stepId: step.id, duration: typed });
    }
    this.requestUpdate();
  }

  #setPayload(store: Store<P>, step: Step<P>, payload: P | null): void {
    if (payload !== null) {
      this.#dispatch(store, { type: 'setPayload', stepId: step.id, payload });
    }
    this.requestUpdate();
  }

  // -------------------------------------------------------------------------
  // Moving a card
  // -------------------------------------------------------------------------

  /** Moves a step so that it stands before or after another one. */
  #moveBeside(store: Store<P>, stepId: StepId, place: DropPlace): void {
    const steps = activeSequence(store.getState()).steps;
    const from = steps.findIndex((step) => step.id === stepId);
    const target = steps.findIndex((step) => step.id === place.stepId);
    if (from === -1 || target === -1 || stepId === place.stepId) {
      return;
    }
    const slot = place.side === 'before' ? target : target + 1;
    // Taking the step out moves everything behind it one place forward.
    this.#dispatch(store, { type: 'moveStep', stepId, toIndex: from < slot ? slot - 1 : slot });
  }

  #onHandleKey(store: Store<P>, index: number, stepId: StepId, event: KeyboardEvent): void {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (by === undefined) {
      return;
    }
    event.preventDefault();
    this.#dispatch(store, { type: 'moveStep', stepId, toIndex: index + by });
    // A browser takes the focus off an element that is moved in the page: give it back, so
    // that the next arrow key moves the same step again.
    void this.updateComplete.then(() => {
      const cards = [...this.renderRoot.querySelectorAll<HTMLElement>('.card')];
      const moved = cards.find((card) => card.dataset.step === stepId);
      moved?.querySelector<HTMLElement>('.handle')?.focus();
    });
  }

  #onDragStart(stepId: StepId, event: DragEvent): void {
    this.#dragged = stepId;
    const card = (event.currentTarget as Element).closest('.card');
    if (event.dataTransfer !== null) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', stepId);
      if (card !== null) {
        event.dataTransfer.setDragImage(card, 12, 12);
      }
    }
  }

  #onDragOver(stepId: StepId, event: DragEvent): void {
    if (this.#dragged === null) {
      return;
    }
    // Saying so allows the drop.
    event.preventDefault();
    const card = (event.currentTarget as Element).getBoundingClientRect();
    const side = event.clientX < card.left + card.width / 2 ? 'before' : 'after';
    if (this.dropPlace?.stepId !== stepId || this.dropPlace.side !== side) {
      this.dropPlace = { stepId, side };
    }
  }

  #onDrop(store: Store<P>, event: DragEvent): void {
    event.preventDefault();
    if (this.#dragged !== null && this.dropPlace !== null) {
      this.#moveBeside(store, this.#dragged, this.dropPlace);
    }
    this.#endDrag();
  }

  #endDrag(): void {
    this.#dragged = null;
    this.dropPlace = null;
  }

  // -------------------------------------------------------------------------
  // Text in and out
  // -------------------------------------------------------------------------

  #closeDialog(): void {
    this.renderRoot.querySelector('dialog')?.close();
    this.textDialog = null;
  }

  /** Reads text as this sequencer takes it in: as one sequence, or as parts when it has them. */
  #read(store: Store<P>, text: string): readonly ParsedSequenceText<P>[] {
    const kind = store.config.kind;
    return this.parts ? parsePartsText(text, kind) : [parseSequenceText(text, kind)];
  }

  #import(store: Store<P>, read: readonly ParsedSequenceText<P>[]): void {
    const steps = read.reduce((sum, part) => sum + part.drafts.length, 0);
    if (steps === 0) {
      return;
    }
    this.#dispatch(
      store,
      this.parts
        ? { type: 'replaceSequences', sequences: read.map((part) => ({ drafts: part.drafts })) }
        : { type: 'replaceSteps', drafts: read.flatMap((part) => part.drafts) },
    );
    this.dispatchEvent(
      new CustomEvent<SequenceImportDetail>('cf-sequence-import', {
        detail: { steps, parts: read.length, comments: read.flatMap((part) => part.comments) },
        bubbles: true,
        composed: true,
      }),
    );
    this.#closeDialog();
  }

  #copy(text: string): void {
    // Where the page may not write to the clipboard, the text stays selected for the user to copy.
    this.renderRoot.querySelector('textarea')?.select();
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  #recordButton(session: Session | null, status: string | undefined): TemplateResult {
    const recording = status === 'recording';
    return html`
      <button
        class="plain record"
        type="button"
        aria-pressed=${recording}
        ?disabled=${session === null || status === 'playing'}
        @click=${() => session !== null && this.#toggleRecord(session)}
      >
        ${recording ? 'Stop recording' : 'Record'}
      </button>
    `;
  }

  #partControls(store: Store<P>): TemplateResult {
    const state = store.getState();
    return html`
      <label>
        Part:
        <select
          class="part"
          .value=${live(state.activeSequenceId)}
          @change=${(event: Event) =>
            this.#dispatch(store, {
              type: 'selectSequence',
              sequenceId: (event.target as HTMLSelectElement).value,
            })}
        >
          ${state.sequences.map(
            (sequence, index) =>
              html`<option value=${sequence.id} ?selected=${sequence.id === state.activeSequenceId}>
                ${sequenceLabel(sequence, index)}
              </option>`,
          )}
        </select>
      </label>
      <button class="plain add-part" type="button" @click=${() => this.#dispatch(store, { type: 'addSequence' })}>
        Add
      </button>
      <button
        class="plain duplicate-part"
        type="button"
        @click=${() => this.#dispatch(store, { type: 'duplicateSequence' })}
      >
        Duplicate
      </button>
      <button
        class="plain remove-part"
        type="button"
        @click=${() => this.#dispatch(store, { type: 'removeSequence' })}
      >
        Remove
      </button>
    `;
  }

  #controls(store: Store<P>): TemplateResult {
    const session = this.session;
    const status = session?.getState().status;
    const playing = status === 'playing';
    return html`
      <div class="controls">
        <button
          class="plain play"
          type="button"
          aria-pressed=${playing}
          ?disabled=${session === null || status === 'recording'}
          @click=${() => session?.togglePlay()}
        >
          ${playing ? 'Stop' : 'Play'}
        </button>
        ${this.recorder === null ? nothing : this.#recordButton(session, status)}
        <label>
          @
          <input
            class="tempo"
            inputmode="decimal"
            aria-label="Tempo in beats per minute"
            .value=${live(String(store.getState().tempoBpm))}
            @change=${(event: Event) => this.#onTempoTyped(store, event)}
          />
          bpm
        </label>
        ${this.parts ? this.#partControls(store) : nothing}
        <button class="plain import" type="button" @click=${() => {
          this.textDialog = { mode: 'import', text: '' };
        }}>Import</button>
        <button class="plain export" type="button" @click=${() => {
          this.textDialog = { mode: 'export' };
        }}>Export</button>
      </div>
      ${this.notice === null ? nothing : html`<p class="notice" role="alert">${this.notice}</p>`}
    `;
  }

  /** The take that is being played, as the steps it would be written as if it ended now. */
  #take(store: Store<P>): TemplateResult | typeof nothing {
    const recorder = this.recorder;
    const state = recorder?.getState();
    if (recorder === null || state?.status !== 'recording') {
      return nothing;
    }
    let drafts: readonly StepDraft<P>[] = [];
    try {
      drafts = recorder.takeSoFar(this.clock());
    } catch {
      // Too long to be written down: Stop will say so. Until then there is nothing to show.
    }
    return html`
      <p class="recording" role="status">
        Recording: ${counted(state.capturedNotes, 'note', 'notes')} so far.
      </p>
      <ol class="take" aria-label="The take so far">
        ${drafts.map(
          (draft) =>
            html`<li class=${draft.rest === true ? 'rest' : ''}>
              ${draft.rest === true ? 'rest' : this.#label(store, draft)}
              ${draft.duration === undefined ? '' : formatFraction(draft.duration)}${draft.tie === true ? ' sus.' : ''}
            </li>`,
        )}
      </ol>
    `;
  }

  #timeline(store: Store<P>, playhead: StepId | null): TemplateResult {
    const state = store.getState();
    const layout = timelineLayout(compile(activeSequence(state), store.config.kind));
    const rulerTop = TIMELINE_BLOCK_HEIGHT + 4;
    const bottom = rulerTop + TIMELINE_RULER_HEIGHT;
    const holds = (stepIds: readonly StepId[], stepId: StepId | null): boolean =>
      stepId !== null && stepIds.includes(stepId);
    return html`
      <svg
        class="timeline"
        viewBox="0 0 ${TIMELINE_WIDTH} ${bottom + 1}"
        role="img"
        aria-label="Timeline of the sequence"
      >
        <rect class="track" x="0" y="0" width=${TIMELINE_WIDTH} height=${TIMELINE_BLOCK_HEIGHT + 2} />
        ${layout.blocks.map((block) => {
          const head = block.stepIds[0];
          const classes = [
            block.rest ? 'rest' : '',
            holds(block.stepIds, state.selectedStepId) ? 'selected' : '',
            holds(block.stepIds, playhead) ? 'playing' : '',
          ].join(' ');
          return svg`
            <rect
              class="block ${classes}"
              data-event=${block.eventIndex}
              x=${block.x}
              y="1"
              width=${block.width}
              height=${TIMELINE_BLOCK_HEIGHT}
              @click=${() => head !== undefined && this.#select(store, head)}
            />`;
        })}
        ${layout.ticks.map(
          (tick) =>
            svg`<line class="tick" x1=${tick.x} x2=${tick.x} y1=${bottom} y2=${bottom - (tick.bar ? 8 : 4)} />`,
        )}
        <line class="tick" x1="0" x2=${TIMELINE_WIDTH} y1=${bottom} y2=${bottom} />
      </svg>
    `;
  }

  #stepper(
    name: string,
    label: string,
    text: string,
    onStep: (direction: 1 | -1) => void,
    onTyped: (event: Event) => void,
  ): TemplateResult {
    return html`
      <div class="field" data-field=${name}>
        <span class="field-label">${name}:</span>
        <button class="plain less" type="button" aria-label="${name} of ${label}: less" @click=${() => onStep(-1)}>
          −
        </button>
        <input aria-label="${name} of ${label}" .value=${live(text)} @change=${onTyped} />
        <button class="plain more" type="button" aria-label="${name} of ${label}: more" @click=${() => onStep(1)}>
          +
        </button>
      </div>
    `;
  }

  #card(
    store: Store<P>,
    step: Step<P>,
    index: number,
    marks: { selected: boolean; playing: boolean; tieIgnored: boolean },
  ): TemplateResult {
    const label = this.#label(store, step);
    const drop = this.dropPlace?.stepId === step.id ? `drop-${this.dropPlace.side}` : '';
    const select = (): void => this.#select(store, step.id);
    return html`
      <li
        class="card ${marks.selected ? 'selected' : ''} ${marks.playing ? 'playing' : ''} ${
          step.rest ? 'rest' : ''
        } ${drop}"
        data-step=${step.id}
        @dragover=${(event: DragEvent) => this.#onDragOver(step.id, event)}
        @drop=${(event: DragEvent) => this.#onDrop(store, event)}
      >
        <div class="head">
          <span
            class="handle"
            draggable="true"
            role="button"
            tabindex="0"
            aria-label="Move ${label}: drag it, or use the arrow keys"
            @dragstart=${(event: DragEvent) => this.#onDragStart(step.id, event)}
            @dragend=${() => this.#endDrag()}
            @keydown=${(event: KeyboardEvent) => this.#onHandleKey(store, index, step.id, event)}
            >⠿</span
          >
          <button class="plain name" type="button" aria-pressed=${marks.selected} @click=${select}>
            ${label}
          </button>
          <button
            class="plain tie ${marks.tieIgnored ? 'ignored' : ''}"
            type="button"
            aria-pressed=${step.tie}
            title="Carry on the step before, when it is the same"
            @click=${() => this.#dispatch(store, { type: 'toggleTie', stepId: step.id })}
          >
            sus.
          </button>
          ${
            this.rests
              ? html`<button
                  class="plain rest-switch"
                  type="button"
                  aria-pressed=${step.rest}
                  title="Stay silent for the length of the step"
                  @click=${() => this.#dispatch(store, { type: 'toggleRest', stepId: step.id })}
                >
                  rest
                </button>`
              : nothing
          }
        </div>
        ${this.cardPicture === null ? nothing : html`<div class="picture">${this.cardPicture(step)}</div>`}
        ${this.#stepper(
          'Length',
          label,
          formatFraction(step.duration),
          (direction) =>
            this.#dispatch(store, { type: 'stepDuration', stepId: step.id, direction }),
          (event) => this.#onLengthTyped(store, step, event),
        )}
        ${this.fields.map((field) =>
          this.#stepper(
            field.label,
            label,
            field.text(step.payload),
            (direction) => this.#setPayload(store, step, field.stepped(step.payload, direction)),
            (event) =>
              this.#setPayload(
                store,
                step,
                field.parsed(step.payload, (event.target as HTMLInputElement).value),
              ),
          ),
        )}
        <div class="actions">
          <button
            class="plain duplicate"
            type="button"
            @click=${() => this.#dispatch(store, { type: 'duplicateStep', stepId: step.id })}
          >
            duplicate
          </button>
          |
          <button
            class="plain delete"
            type="button"
            @click=${() => this.#dispatch(store, { type: 'removeStep', stepId: step.id })}
          >
            delete
          </button>
        </div>
      </li>
    `;
  }

  #dialog(store: Store<P>): TemplateResult | typeof nothing {
    const open = this.textDialog;
    if (open === null) {
      return nothing;
    }
    const close = (): void => this.#closeDialog();
    if (open.mode === 'export') {
      const state = store.getState();
      const kind = store.config.kind;
      const written = this.comment === null ? undefined : { comment: this.comment };
      const text = this.parts
        ? formatPartsText(state.sequences, kind, written)
        : formatSequenceText(activeSequence(state).steps, kind, written);
      return html`
        <dialog class="export-dialog" @close=${close}>
          <h2>Copy and save this text</h2>
          <textarea readonly aria-label="The sequence as text" .value=${text}></textarea>
          <div class="dialog-actions">
            <button class="copy" type="button" @click=${() => this.#copy(text)}>Copy</button>
            <button class="close" type="button" @click=${close}>Close</button>
          </div>
        </dialog>
      `;
    }
    const read = this.#read(store, open.text);
    const count = read.reduce((sum, part) => sum + part.drafts.length, 0);
    const issues = read.flatMap((part) => part.issues);
    const inParts = read.length > 1 ? ` in ${read.length} parts` : '';
    return html`
      <dialog class="import-dialog" @close=${close}>
        <h2>Paste the text of a sequence here</h2>
        <textarea
          aria-label="The sequence as text"
          .value=${live(open.text)}
          @input=${(event: Event) => {
            this.textDialog = { mode: 'import', text: (event.target as HTMLTextAreaElement).value };
          }}
        ></textarea>
        ${
          issues.length === 0
            ? nothing
            : html`<ul class="issues">
                ${issues.map(
                  (issue) =>
                    html`<li>
                      ${read.length > 1 ? `Part ${issue.partIndex + 1}, ` : ''}“${issue.text}”: ${issue.message}
                    </li>`,
                )}
              </ul>`
        }
        <div class="dialog-actions">
          <button class="apply" type="button" ?disabled=${count === 0} @click=${() => this.#import(store, read)}>
            ${count === 0 ? 'Nothing to import' : `Import ${counted(count, 'step', 'steps')}${inParts}`}
          </button>
          <button class="close" type="button" @click=${close}>Cancel</button>
        </div>
      </dialog>
    `;
  }

  protected override render(): TemplateResult {
    const store = this.store;
    if (store === null) {
      return html`<p class="problem" role="alert">This sequencer has not been given a store.</p>`;
    }
    const state = store.getState();
    const sequence = activeSequence(state);
    const sessionState = this.session?.getState();
    const playhead = sessionState?.status === 'playing' ? sessionState.playheadStepId : null;
    const ignoredTies = new Set(
      compile(sequence, store.config.kind)
        .spans.filter((span) => span.tieIgnored)
        .map((span) => span.stepId),
    );
    return html`
      ${this.#controls(store)} ${this.#timeline(store, playhead)}
      ${
        sequence.steps.length === 0
          ? html`<p class="empty">No steps yet.</p>`
          : html`<ol class="cards ${this.cardPicture === null ? '' : 'pictured'}">
              ${repeat(
                sequence.steps,
                (step) => step.id,
                (step, index) =>
                  this.#card(store, step, index, {
                    selected: step.id === state.selectedStepId,
                    playing: step.id === playhead,
                    tieIgnored: ignoredTies.has(step.id),
                  }),
              )}
            </ol>`
      }
      ${this.#take(store)} ${this.#dialog(store)}
    `;
  }
}
