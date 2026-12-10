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
  html,
  LitElement,
  type PropertyDeclarations,
  type TemplateResult,
} from 'lit';
import type { AudioEngine } from '../audio/engine.ts';
import {
  activeSequence,
  CHORD_DEFAULT_OCTAVE,
  type ChordPayload,
  type ChordQualityId,
  chordSequencerConfig,
  createInstrumentBus,
  createPlayer,
  createSession,
  createStore,
  findStep,
  formatFraction,
  type InstrumentBus,
  type PitchClass,
  type PitchSpelling,
  pitchClassOfSpelled,
  type Session,
  type Step,
  type Store,
  showPlayhead,
  showSelection,
  spellPitchClassIn,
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
  type NoteRange,
  rangeOfChords,
  type StringInstrument,
} from './app-helpers.ts';
import {
  type AppVoice,
  midiOptions,
  midiOutputOption,
  optionStyles,
  soundOptions,
} from './audio-options.ts';
import { appLinks, pageStyles, section } from './page-frame.ts';
import { takesSpaceBar } from './space-bar.ts';
import {
  type TuningState,
  tuningAtStart,
  tuningControls,
  tuningStyles,
} from './tuning-controls.ts';

export type { AppVoice };

const TUNING_AT_START: Readonly<Record<StringInstrument, string>> = {
  guitar: 'E2A2D3G3B3E4',
  bass: 'E1A1D2G2',
};

/** How the cards of the sequence name a chord and draw it, and what that was worked out for. */
interface CardParts {
  readonly spelling: PitchSpelling;
  readonly range: NoteRange;
  readonly label: (payload: ChordPayload) => string;
  readonly picture: (step: Step<ChordPayload>) => TemplateResult;
}

function sameRange(a: NoteRange, b: NoteRange): boolean {
  return a.lowest === b.lowest && a.highest === b.highest;
}

export class CfApp extends LitElement {
  static override properties: PropertyDeclarations = {
    audio: { attribute: false },
    tunings: { state: true },
  };

  static override styles: CSSResultGroup = [pageStyles, tuningStyles, optionStyles];

  /**
   * The audio engine to play through.  `;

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
  #cards: CardParts | null = null;

  constructor() {
    super();
    this.audio = null;
    this.tunings = {
      guitar: tuningAtStart(TUNING_AT_START.guitar),
      bass: tuningAtStart(TUNING_AT_START.bass),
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
        // The staves of the cards make room for the notes of the whole sequence, which may have changed.
        redraw();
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

  #tuningControls(instrument: StringInstrument): TemplateResult {
    return tuningControls(instrument, this.tunings[instrument], (next) => {
      this.tunings = { ...this.tunings, [instrument]: next };
    });
  }

  // -------------------------------------------------------------------------
  // The page
  // -------------------------------------------------------------------------

  /**
   * How a card names its chord and writes it on a staff. Chords are named and
   * written as the key on the bus spells their roots, and every staff makes
   * room for the lowest and the highest note of the whole sequence, so that
   * all cards are alike. The two functions are new ones only when the
   * spelling or that range is, so the sequencer is not handed a change on
   * every drawing.
   */
  #cardParts(): CardParts {
    const spelling = this.bus.display.get().spelling;
    const range = rangeOfChords(activeSequence(this.store.getState()).steps);
    if (this.#cards?.spelling !== spelling || !sameRange(this.#cards.range, range)) {
      this.#cards = {
        spelling,
        range,
        label: chordLabeller(spelling),
        picture: (step) => html`
          <cf-staff-chord
            .root=${spellPitchClassIn(spelling, step.payload.root)}
            .quality=${step.payload.quality}
            .octave=${step.payload.octave}
            .length=${formatFraction(step.duration)}
            .rest=${step.rest}
            .lowest=${range.lowest}
            .highest=${range.highest}
          ></cf-staff-chord>
        `,
      };
    }
    return this.#cards;
  }

  protected override render(): TemplateResult {
    const { bus, store } = this;
    const cards = this.#cardParts();
    return html`
      <h1>Composer's Friend</h1>
      ${appLinks('composer', './')}
      ${section(
        'Circle of Fifths',
        html`<cf-circle-of-fifths class="centred" style="max-width: 596px" .bus=${bus}></cf-circle-of-fifths>`,
      )}
      ${section(
        'Chord Progressions',
        html`<cf-progression-map
          class="centred"
          style="max-width: ${bus.key.get()?.mode === 'minor' ? 750 : 600}px"
          .bus=${bus}
          @cf-chord-pick=${(event: CustomEvent<ChordPickDetail>) =>
            this.#addChord(pitchClassOfSpelled(event.detail.root), event.detail.quality)}
        ></cf-progression-map>`,
      )}
      ${section(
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
      ${section(
        'Chord Player',
        html`<cf-sequencer
          style="--cf-card-picture-width: 208px"
          .store=${store}
          .session=${this.session}
          .fields=${[CHORD_OCTAVE_FIELD]}
          .labelOf=${cards.label}
          .cardPicture=${cards.picture}
          .comment=${commentForKey(bus.key.get())}
          @cf-sequence-import=${(event: CustomEvent<SequenceImportDetail>) => this.#onImport(event)}
        ></cf-sequencer>`,
      )}
      ${section(
        'Keyboard',
        html`<cf-keyboard class="centred" style="max-width: 727px" .bus=${bus} range="C2-B5"></cf-keyboard>`,
      )}
      ${section(
        'Guitar',
        html`<cf-fretboard
            class="centred guitar"
            style="max-width: 711px"
            .bus=${bus}
            tuning=${this.tunings.guitar.tuning}
          ></cf-fretboard>
          ${this.#tuningControls('guitar')}`,
      )}
      ${section(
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
      ${section(
        'Options',
        this.audio === null
          ? html`<p class="note">Loading the sound…</p>`
          : html`<div class="options">
              ${soundOptions(this.audio.sound)} ${midiOptions(midiOutputOption(this.audio.midi))}
            </div>`,
      )}
      ${section(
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
