/**
 * <cf-app>: Composer's Friend, the application.
 *
 * It is the whole page of the first version rebuilt from the library: the
 * circle of fifths, the map of chord progressions, the chord builder, the
 * chord sequencer, a keyboard, a guitar and a bass, and the options for sound
 * and MIDI. The element holds no music logic. It creates one bus, one store
 * and one audio engine, hands them to the elements of the library, and passes
 * on what they announce:
 *
 *  - a chord picked on the map or added in the builder becomes a step;
 *  - the selected step is shown in the builder, and the builder edits it;
 *  - the space bar starts and stops playback;
 *  - the tuning menus and the options show what is in use, and nothing else.
 */

import {
  type CSSResultGroup,
  css,
  html,
  LitElement,
  nothing,
  type PropertyDeclarations,
  type TemplateResult,
} from 'lit';
import { live } from 'lit/directives/live.js';
import type { AudioEngine } from '../audio/engine.ts';
import { PIANO_CREDIT } from '../audio/piano-samples.ts';
import {
  CHORD_DEFAULT_OCTAVE,
  type ChordPayload,
  type ChordQualityId,
  chordSequencerConfig,
  createInstrumentBus,
  createPlayer,
  createSession,
  createStore,
  findStep,
  type InstrumentBus,
  type PitchClass,
  type PitchSpelling,
  parseTuning,
  pitchClassOfSpelled,
  type Session,
  type Store,
  showPlayhead,
  showSelection,
  type Unsubscribe,
} from '../core/index.ts';
import {
  CHORD_OCTAVE_FIELD,
  type ChordAddDetail,
  type ChordChangeDetail,
  type ChordPickDetail,
  type SequenceImportDetail,
} from '../ui/index.ts';
import {
  chordLabeller,
  commentForKey,
  keyInComments,
  presetFor,
  type StringInstrument,
  tuningOptions,
} from './app-helpers.ts';

/** The instruments the app's own sound offers. */
export type AppVoice = 'synth' | 'piano';

/** The value of the menu entry that opens the field for a tuning of the user's own. */
const CUSTOM = 'custom';

/** What the app knows about the tuning of one stringed instrument. */
interface TuningState {
  /** The tuning the fretboard uses. It is always one that can be read. */
  readonly tuning: string;
  /** What stands in the field for a custom tuning while that field is open; null while it is closed. */
  readonly draft: string | null;
  /** Why the last custom tuning was turned down, or null. */
  readonly problem: string | null;
}

const TUNING_AT_START: Readonly<Record<StringInstrument, string>> = {
  guitar: 'E2A2D3G3B3E4',
  bass: 'E1A1D2G2',
};

/** True for a place where the space bar types or presses something, so that it must not start playback. */
function takesSpaceBar(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement || target instanceof SVGElement)) {
    return false;
  }
  return (
    target.matches('input, textarea, select, button, summary, [contenteditable]') ||
    target.closest('[role="button"], [role="slider"]') !== null
  );
}

export class CfApp extends LitElement {
  static override properties: PropertyDeclarations = {
    audio: { attribute: false },
    tunings: { state: true },
  };

  static override styles: CSSResultGroup = css`
    :host {
      color: #222;
      display: block;
      font: 15px var(--cf-font, 'Fira Sans', system-ui, sans-serif);
      margin: 0 auto;
      max-width: 900px;
      padding: 20px 10px;
    }
    h1 {
      font-size: 1.7em;
      font-weight: normal;
      margin: 0 0 0.6em;
    }
    details {
      margin-bottom: 14px;
    }
    summary {
      background: #eee;
      cursor: pointer;
      font-size: 1.05em;
      padding: 5px;
    }
    .content {
      padding-top: 12px;
    }
    .centred {
      margin: 0 auto;
    }
    .tuning {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      justify-content: center;
      margin-top: 10px;
    }
    select,
    input,
    button {
      font: inherit;
    }
    .tuning select {
      max-width: 100%;
      width: 711px;
    }
    .problem {
      color: #c00;
      flex-basis: 100%;
      margin: 0;
      text-align: center;
    }
    .options label,
    .options p {
      display: block;
      margin: 0 0 10px;
    }
    .note {
      color: #666;
      font-size: 0.9em;
    }
  `;

  /**
   * The audio engine to play through. A page leaves it alone and gets the
   * real one; a test puts in one that makes no sound, before the element is
   * put on the page.
   */
  declare audio: AudioEngine<AppVoice> | null;
  /** The tuning of the guitar and of the bass. */
  declare tunings: Readonly<Record<StringInstrument, TuningState>>;

  readonly bus: InstrumentBus = createInstrumentBus();
  readonly store: Store<ChordPayload> = createStore(chordSequencerConfig());
  /** What plays the sequence. It exists once the element is on the page and has its audio engine. */
  session: Session | null = null;

  #stopListening: Unsubscribe[] = [];
  /** The way cards are named at the moment, and the spelling it was made for. */
  #labels: {
    readonly spelling: PitchSpelling;
    readonly of: (payload: ChordPayload) => string;
  } | null = null;

  constructor() {
    super();
    this.audio = null;
    this.tunings = {
      guitar: { tuning: TUNING_AT_START.guitar, draft: null, problem: null },
      bass: { tuning: TUNING_AT_START.bass, draft: null, problem: null },
    };
  }

  // -------------------------------------------------------------------------
  // Coming onto the page and leaving it
  // -------------------------------------------------------------------------

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#start();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.#stopListening) {
      stop();
    }
    this.#stopListening = [];
    this.session = null;
  }

  /** Builds the playing side of the app around the audio engine, fetching the real engine when none was given. */
  async #start(): Promise<void> {
    // The engine brings the audio library with it, so it is loaded apart from the page.
    const audio = this.audio ?? (await import('../audio/index.ts')).createBrowserAudio();
    if (!this.isConnected || this.session !== null) {
      return;
    }
    this.audio = audio;
    const player = createPlayer({
      store: this.store,
      transport: audio.transport,
      sinks: audio.sinks,
    });
    this.session = createSession(player, null);
    const redraw = (): void => this.requestUpdate();
    const onKeyDown = (event: KeyboardEvent): void => this.#onKeyDown(event);
    const startAudio = (): void => {
      void audio.start();
    };
    document.addEventListener('keydown', onKeyDown);
    this.addEventListener('pointerdown', startAudio);
    this.addEventListener('keydown', startAudio);
    window.addEventListener('pageshow', redraw);
    let selected = this.store.getState().selectedStepId;
    this.#stopListening = [
      showSelection(this.store, this.bus.highlights, 'selection'),
      showPlayhead(this.store, player, this.bus.highlights, 'playhead'),
      this.store.subscribe((state) => {
        if (state.selectedStepId !== selected) {
          selected = state.selectedStepId;
          this.#showSelectedInBuilder();
        }
      }),
      this.bus.key.subscribe(redraw),
      this.bus.display.subscribe(redraw),
      audio.sound.state.subscribe(redraw),
      audio.midi.state.subscribe(redraw),
      () => document.removeEventListener('keydown', onKeyDown),
      () => this.removeEventListener('pointerdown', startAudio),
      () => this.removeEventListener('keydown', startAudio),
      () => window.removeEventListener('pageshow', redraw),
      () => player.dispose(),
    ];
    this.requestUpdate();
  }

  // -------------------------------------------------------------------------
  // What the elements announce
  // -------------------------------------------------------------------------

  /** Appends a chord to the sequence and lets it be heard. */
  #addChord(root: PitchClass, quality: ChordQualityId): void {
    const outcome = this.store.dispatch({
      type: 'appendStep',
      draft: { payload: { root, quality, octave: CHORD_DEFAULT_OCTAVE } },
    });
    const added = outcome.createdStepIds[0];
    if (added !== undefined) {
      this.session?.previewStep(added);
    }
  }

  /** Shows the chord of the selected step in the chord builder. */
  #showSelectedInBuilder(): void {
    const state = this.store.getState();
    const step = state.selectedStepId === null ? null : findStep(state, state.selectedStepId);
    const builder = this.renderRoot.querySelector('cf-chord-builder');
    if (step !== null && builder !== null) {
      builder.root = step.payload.root;
      builder.quality = step.payload.quality;
    }
  }

  /** A chord put together in the builder replaces the chord of the selected step. */
  #onChordChange(event: CustomEvent<ChordChangeDetail>): void {
    const { root, quality } = event.detail;
    const state = this.store.getState();
    const step = state.selectedStepId === null ? null : findStep(state, state.selectedStepId);
    if (step === null || root === null || quality === null) {
      return;
    }
    const outcome = this.store.dispatch({
      type: 'setPayload',
      stepId: step.id,
      payload: { ...step.payload, root, quality },
    });
    if (outcome.changed) {
      this.session?.previewStep(step.id);
    }
  }

  #onImport(event: CustomEvent<SequenceImportDetail>): void {
    const key = keyInComments(event.detail.comments);
    if (key !== null) {
      this.bus.key.set(key);
    }
  }

  /** The space bar starts and stops playback, once per press, unless it is typing or pressing something. */
  #onKeyDown(event: KeyboardEvent): void {
    if (event.code !== 'Space' || takesSpaceBar(event.composedPath()[0])) {
      return;
    }
    // Also for a key that is held down: the page must not scroll under the app.
    event.preventDefault();
    if (!event.repeat) {
      void this.audio?.start();
      this.session?.togglePlay();
    }
  }

  // -------------------------------------------------------------------------
  // Tunings
  // -------------------------------------------------------------------------

  #setTuning(instrument: StringInstrument, change: Partial<TuningState>): void {
    this.tunings = { ...this.tunings, [instrument]: { ...this.tunings[instrument], ...change } };
  }

  #onTuningChosen(instrument: StringInstrument, value: string): void {
    if (value === CUSTOM) {
      // The field opens with the tuning in use, ready to be changed.
      this.#setTuning(instrument, { draft: this.tunings[instrument].tuning, problem: null });
    } else {
      this.#setTuning(instrument, { tuning: value, draft: null, problem: null });
    }
  }

  #applyCustomTuning(instrument: StringInstrument): void {
    const draft = (this.tunings[instrument].draft ?? '').trim();
    const read = parseTuning(draft);
    if (read.ok) {
      this.#setTuning(instrument, { tuning: draft, draft, problem: null });
    } else {
      // The fretboard keeps the tuning it has; the field keeps what was typed, to be put right.
      this.#setTuning(instrument, { problem: read.message });
    }
  }

  #tuningControls(instrument: StringInstrument): TemplateResult {
    const state = this.tunings[instrument];
    const preset = presetFor(instrument, state.tuning);
    const isCustom = state.draft !== null || preset === null;
    const draft = state.draft ?? state.tuning;
    return html`
      <div class="tuning" data-instrument=${instrument}>
        <select
          aria-label="Tuning of the ${instrument}"
          .value=${live(preset === null || state.draft !== null ? CUSTOM : preset)}
          @change=${(event: Event) =>
            this.#onTuningChosen(instrument, (event.target as HTMLSelectElement).value)}
        >
          ${tuningOptions(instrument).map(
            (option) =>
              html`<option value=${option.value} ?selected=${!isCustom && option.value === preset}>
                ${option.label}
              </option>`,
          )}
          <option value=${CUSTOM} ?selected=${isCustom}>&gt; Custom tuning</option>
        </select>
        ${
          isCustom
            ? html`
                <input
                  class="custom"
                  aria-label="Custom tuning of the ${instrument}, lowest string first"
                  .value=${live(draft)}
                  @input=${(event: Event) =>
                    this.#setTuning(instrument, {
                      draft: (event.target as HTMLInputElement).value,
                    })}
                  @keydown=${(event: KeyboardEvent) => {
                    if (event.key === 'Enter') {
                      this.#applyCustomTuning(instrument);
                    }
                  }}
                />
                <button class="apply" type="button" @click=${() => this.#applyCustomTuning(instrument)}>
                  Use
                </button>
                <button
                  class="cancel"
                  type="button"
                  @click=${() => this.#setTuning(instrument, { draft: null, problem: null })}
                >
                  Cancel
                </button>
              `
            : nothing
        }
        ${state.problem === null ? nothing : html`<p class="problem" role="alert">${state.problem}</p>`}
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // Options
  // -------------------------------------------------------------------------

  #options(audio: AudioEngine<AppVoice>): TemplateResult {
    const sound = audio.sound.state.get();
    const midi = audio.midi.state.get();
    const outputs = midi.status === 'on' ? midi.outputs : [];
    const fetching = {
      no: '',
      yes: 'Fetching the piano…',
      failed: 'The piano could not be fetched.',
    };
    const midiNotes: Readonly<Record<typeof midi.status, string>> = {
      off: '',
      unsupported: 'This browser has no MIDI.',
      connecting:
        midi.status === 'connecting' && midi.slow
          ? 'The browser is taking long to answer. It may be asking you for permission, or looking for devices.'
          : 'Asking the browser…',
      refused: midi.status === 'refused' ? `The browser refused: ${midi.message}` : '',
      on: outputs.length === 0 ? 'No MIDI device is connected.' : '',
    };
    return html`
      <div class="options">
        <label>
          <input
            class="use-sound"
            type="checkbox"
            .checked=${live(sound.enabled)}
            @change=${(event: Event) => audio.sound.setEnabled((event.target as HTMLInputElement).checked)}
          />
          Play sound
        </label>
        <label>
          Instrument
          <select
            class="voice"
            .value=${live(sound.chosen)}
            @change=${(event: Event) =>
              audio.sound.choose(
                (event.target as HTMLSelectElement).value === 'piano' ? 'piano' : 'synth',
              )}
          >
            <option value="synth" ?selected=${sound.chosen === 'synth'}>Synth</option>
            <option value="piano" ?selected=${sound.chosen === 'piano'}>Piano</option>
          </select>
          <span class="note voice-note">${fetching[sound.fetching]}</span>
        </label>
        ${sound.chosen === 'piano' ? html`<p class="note credit">${PIANO_CREDIT}</p>` : nothing}
        <label>
          <input
            class="use-midi"
            type="checkbox"
            .checked=${live(midi.status === 'on' || midi.status === 'connecting')}
            @change=${(event: Event) => {
              if ((event.target as HTMLInputElement).checked) {
                audio.midi.turnOn();
              } else {
                audio.midi.turnOff();
              }
            }}
          />
          Use MIDI output
        </label>
        <label>
          <select
            class="midi-output"
            aria-label="MIDI output"
            ?disabled=${outputs.length === 0}
            @change=${(event: Event) => audio.midi.chooseOutput((event.target as HTMLSelectElement).value)}
          >
            ${outputs.map(
              (output) =>
                html`<option value=${output.id} ?selected=${midi.status === 'on' && midi.outputId === output.id}>
                  ${output.name}
                </option>`,
            )}
          </select>
        </label>
        <p class="note midi-note" role="status">${midiNotes[midi.status]}</p>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // The page
  // -------------------------------------------------------------------------

  /**
   * How chords are named on the cards: as the key on the bus writes them. The
   * function is a new one only when the spelling is, so the sequencer is not
   * handed a change on every drawing.
   */
  #cardLabels(): (payload: ChordPayload) => string {
    const spelling = this.bus.display.get().spelling;
    if (this.#labels?.spelling !== spelling) {
      this.#labels = { spelling, of: chordLabeller(spelling) };
    }
    return this.#labels.of;
  }

  #section(title: string, content: TemplateResult, open: boolean = true): TemplateResult {
    return html`
      <details ?open=${open}>
        <summary>${title}</summary>
        <div class="content">${content}</div>
      </details>
    `;
  }

  protected override render(): TemplateResult {
    const { bus, store } = this;
    return html`
      <h1>Composer's Friend</h1>
      ${this.#section(
        'Circle of Fifths',
        html`<cf-circle-of-fifths class="centred" style="max-width: 596px" .bus=${bus}></cf-circle-of-fifths>`,
      )}
      ${this.#section(
        'Chord Progressions',
        html`<cf-progression-map
          class="centred"
          style="max-width: ${bus.key.get()?.mode === 'minor' ? 750 : 600}px"
          .bus=${bus}
          @cf-chord-pick=${(event: CustomEvent<ChordPickDetail>) =>
            this.#addChord(pitchClassOfSpelled(event.detail.root), event.detail.quality)}
        ></cf-progression-map>`,
      )}
      ${this.#section(
        'Chord Builder',
        html`<cf-chord-builder
          class="centred"
          style="max-width: 784px"
          .bus=${bus}
          @cf-chord-change=${(event: CustomEvent<ChordChangeDetail>) => this.#onChordChange(event)}
          @cf-chord-add=${(event: CustomEvent<ChordAddDetail>) =>
            this.#addChord(event.detail.root, event.detail.quality)}
        ></cf-chord-builder>`,
      )}
      ${this.#section(
        'Chord Player',
        html`<cf-sequencer
          class="centred"
          style="max-width: 720px"
          .store=${store}
          .session=${this.session}
          .fields=${[CHORD_OCTAVE_FIELD]}
          .labelOf=${this.#cardLabels()}
          .comment=${commentForKey(bus.key.get())}
          @cf-sequence-import=${(event: CustomEvent<SequenceImportDetail>) => this.#onImport(event)}
        ></cf-sequencer>`,
      )}
      ${this.#section(
        'Keyboard',
        html`<cf-keyboard class="centred" style="max-width: 727px" .bus=${bus} range="C2-B5"></cf-keyboard>`,
      )}
      ${this.#section(
        'Guitar',
        html`<cf-fretboard
            class="centred guitar"
            style="max-width: 711px"
            .bus=${bus}
            tuning=${this.tunings.guitar.tuning}
          ></cf-fretboard>
          ${this.#tuningControls('guitar')}`,
      )}
      ${this.#section(
        'Bass',
        html`<cf-fretboard
            class="centred bass"
            style="max-width: 711px"
            variant="bass"
            frets="16"
            string-spacing="27"
            .bus=${bus}
            tuning=${this.tunings.bass.tuning}
          ></cf-fretboard>
          ${this.#tuningControls('bass')}`,
        false,
      )}
      ${this.#section(
        'Options',
        this.audio === null
          ? html`<p class="note">Loading the sound…</p>`
          : this.#options(this.audio),
      )}
      ${this.#section(
        'About',
        html`
          <p>
            <strong>Composer's Friend</strong> is a JavaScript library for helping you practice playing
            guitar and piano and composing chord progressions. The library can be tailored to other
            fretboard and keyboard note visualization applications and has advanced features, such as
            MIDI connectivity. This is an example application created by using all of the library's
            functions.
          </p>
          <p>
            &copy; 2017-2026 Aleksei Tepljakov. Some documentation can be found in the
            <a href="https://atdesign.ee/about-music/composing-tool/">blog post</a>. The first version
            of this page is <a href="legacy/">still here</a>.
          </p>
        `,
      )}
    `;
  }
}
