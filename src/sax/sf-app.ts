/**
 * <sf-app>: Sax Player's Friend, the application.
 *
 * It is the page of the first version rebuilt from the library that
 * Composer's Friend is built from: a sequencer of single notes with parts and
 * recording, three fingering charts for the note before, the note itself and
 * the note after, each with the note written on a staff, a keyboard and a
 * guitar to enter notes on, the circle of fifths, and the options for sound
 * and MIDI.
 *
 * The saxophone is a transposing instrument, so the page lives in two keys.
 * What the player reads is written: the sequence, the charts, the staves and
 * the circle of fifths. What is heard is at concert pitch: the keyboard, the
 * guitar, the sound and MIDI. The element holds one bus for each side and
 * keeps the second in step with the first.
 *
 * It holds no music logic. It creates the buses, one store and one audio
 * engine, hands them to the elements of the library, and passes on what they
 * announce:
 *
 *  - a note clicked on the keyboard or the guitar, or played on a MIDI
 *    keyboard, becomes a step when the saxophone has it;
 *  - while a take runs, the keys of the MIDI keyboard go to the recorder;
 *  - the step that plays, or else the step that was clicked or added last, is
 *    what the charts show, and its note is marked on keyboard and guitar;
 *  - the space bar starts and stops playback.
 */

import {
  type CSSResultGroup,
  css,
  html,
  LitElement,
  type PropertyDeclarations,
  type TemplateResult,
} from 'lit';
import { commentForKey, keyInComments } from '../app/app-helpers.ts';
import {
  type AppVoice,
  midiOptions,
  midiOutputOption,
  optionStyles,
  soundOptions,
} from '../app/audio-options.ts';
import { pageStyles, section } from '../app/page-frame.ts';
import { takesSpaceBar } from '../app/space-bar.ts';
import {
  type TuningState,
  tuningAtStart,
  tuningControls,
  tuningStyles,
} from '../app/tuning-controls.ts';
import type { AudioEngine } from '../audio/engine.ts';
import type { MidiKeyEvent } from '../audio/midi/midi-input.ts';
import {
  ALTO_SAXOPHONE,
  activeSequence,
  compile,
  createInstrumentBus,
  createPlayer,
  createRecorder,
  createSession,
  createStore,
  duration,
  fingeringOf,
  type InstrumentBus,
  isMidiNote,
  type MidiNote,
  type NotePayload,
  noteSequencerConfig,
  type PitchSpelling,
  type Recorder,
  type Session,
  type StepId,
  type Store,
  soundingPitch,
  type Unsubscribe,
} from '../core/index.ts';
import type { PickDetail, SequenceImportDetail } from '../ui/index.ts';
import {
  ALTO_SAXOPHONE_PROGRAM,
  type ChartSlot,
  type ChartSlots,
  chartKind,
  noteLabeller,
  recordBlockedBy,
  slotsAround,
  slotsOfNote,
  soundingKey,
  writtenNoteText,
} from './sax-helpers.ts';

/**
 * What the charts show while nothing plays: a step of the sequence, or a note
 * that is in none (a key held during a take, a note the saxophone has not got).
 */
type Shown =
  | { readonly kind: 'step'; readonly stepId: StepId }
  | { readonly kind: 'note'; readonly pitch: MidiNote };

const CHART = ALTO_SAXOPHONE;
const KIND = chartKind(CHART);
/** The grid a take is written down on: sixteenth notes. */
const RECORDING_GRID = duration(1, 16);
const GUITAR_AT_START = 'E2A2D3G3B3E4';
const CHART_TITLES = ['Previous', 'Now', 'Next'] as const;

export class SfApp extends LitElement {
  static override properties: PropertyDeclarations = {
    audio: { attribute: false },
    pianoSamples: { attribute: 'piano-samples' },
    tuning: { state: true },
    shown: { state: true },
  };

  static override styles: CSSResultGroup = [
    pageStyles,
    tuningStyles,
    optionStyles,
    css`
      .charts {
        display: flex;
        gap: 24px;
        justify-content: center;
      }
      .charts figure {
        margin: 0;
        text-align: center;
        width: 150px;
      }
      .charts figcaption {
        color: #666;
        font-size: 0.9em;
        margin-bottom: 6px;
      }
      .charts .now figcaption {
        color: inherit;
        font-weight: bold;
      }
      .charts cf-fingering-chart {
        margin: 0 auto;
        width: 110px;
      }
      .charts cf-staff-note {
        margin-top: 8px;
      }
      .chart-note {
        display: block;
        min-height: 1.3em;
      }
    `,
  ];

  /**
   * The audio engine to play through. A page leaves it alone and gets the
   * real one; a test puts in one that makes no sound, before the element is
   * put on the page.
   */
  declare audio: AudioEngine<AppVoice> | null;
  /**
   * The folder with the piano samples, ending in a slash and read against the
   * page: "../sounds/salamander/" for a page that lives one folder down.
   */
  declare pianoSamples: string;
  /** The tuning of the guitar. */
  declare tuning: TuningState;
  /** What the charts show while nothing plays. */
  declare shown: Shown | null;

  /** The side of the written notes: the circle of fifths, and how notes are named on cards and staves. */
  readonly written: InstrumentBus = createInstrumentBus();
  /** The side of what sounds: the keyboard and the guitar. */
  readonly concert: InstrumentBus = createInstrumentBus();
  /** The sequence, in written notes. */
  readonly store: Store<NotePayload> = createStore(noteSequencerConfig(KIND));
  /** What plays and records the sequence. Both exist once the element is on the page and has its audio engine. */
  session: Session | null = null;
  recorder: Recorder<NotePayload> | null = null;

  #stopListening: Unsubscribe[] = [];
  /** The way cards are named at the moment, and the spelling it was made for. */
  #labels: {
    readonly spelling: PitchSpelling;
    readonly of: (payload: NotePayload) => string;
  } | null = null;

  constructor() {
    super();
    this.audio = null;
    this.pianoSamples = 'sounds/salamander/';
    this.tuning = tuningAtStart(GUITAR_AT_START);
    this.shown = null;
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
    this.recorder = null;
  }

  /** Builds the playing side of the app around the audio engine, fetching the real engine when none was given. */
  async #start(): Promise<void> {
    // The engine brings the audio library with it, so it is loaded apart from the page.
    const audio =
      this.audio ??
      (await import('../audio/index.ts')).createBrowserAudio({
        pianoSamplesUrl: this.pianoSamples,
        midiProgram: ALTO_SAXOPHONE_PROGRAM,
      });
    if (!this.isConnected || this.session !== null) {
      return;
    }
    this.audio = audio;
    const { transposeSemitones } = CHART;
    const player = createPlayer({
      store: this.store,
      transport: audio.transport,
      sinks: audio.sinks,
      transposeSemitones,
    });
    const recorder = createRecorder({
      store: this.store,
      grid: RECORDING_GRID,
      transposeSemitones,
    });
    const session = createSession(player, recorder);
    this.recorder = recorder;
    this.session = session;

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
    let recording = false;
    this.#stopListening = [
      this.store.subscribe((state) => {
        if (state.selectedStepId !== selected) {
          selected = state.selectedStepId;
          if (selected !== null) {
            this.shown = { kind: 'step', stepId: selected };
          }
        }
        this.#refresh();
      }),
      session.subscribe((state) => {
        const wasRecording = recording;
        recording = state.status === 'recording';
        if (wasRecording && !recording) {
          this.#onTakeEnded(audio);
        }
        this.#refresh();
      }),
      this.written.key.subscribe((key) => {
        this.concert.key.set(soundingKey(key, CHART));
        redraw();
      }),
      this.written.pentatonic.subscribe((pentatonic) => this.concert.pentatonic.set(pentatonic)),
      this.written.display.subscribe(redraw),
      audio.sound.state.subscribe(redraw),
      audio.midi.state.subscribe(redraw),
      audio.midiInput.state.subscribe(redraw),
      audio.midiInput.onKey((key) => this.#onMidiKey(key, audio, recorder)),
      () => document.removeEventListener('keydown', onKeyDown),
      () => this.removeEventListener('pointerdown', startAudio),
      () => this.removeEventListener('keydown', startAudio),
      () => window.removeEventListener('pageshow', redraw),
      () => session.dispose(),
      () => player.dispose(),
    ];
    this.#refresh();
  }

  // -------------------------------------------------------------------------
  // Notes coming in
  // -------------------------------------------------------------------------

  /**
   * Takes a note that was clicked or played, at concert pitch. A note the
   * saxophone has becomes a step and is heard; one it has not got is only
   * shown, with its chart drawn faint.
   */
  #addSounding(sounding: MidiNote): void {
    const written = sounding - CHART.transposeSemitones;
    if (!isMidiNote(written)) {
      return;
    }
    if (fingeringOf(CHART, written) === null) {
      this.shown = { kind: 'note', pitch: written };
      this.#refresh();
      return;
    }
    const outcome = this.store.dispatch({
      type: 'appendStep',
      draft: { payload: { pitch: written } },
    });
    // The one step that was made: it is what the charts show now, and it is heard.
    for (const added of outcome.createdStepIds) {
      this.shown = { kind: 'step', stepId: added };
      this.session?.previewStep(added);
    }
    this.#refresh();
  }

  /**
   * A key of the MIDI keyboard. During a take it goes to the recorder, and is
   * heard through the page's own sound so that a keyboard without a sound of
   * its own can be played by ear. Outside a take every key pressed is a note
   * for the sequence.
   */
  #onMidiKey(
    key: MidiKeyEvent,
    audio: AudioEngine<AppVoice>,
    recorder: Recorder<NotePayload>,
  ): void {
    if (this.session?.getState().status !== 'recording') {
      if (key.type === 'on') {
        this.#addSounding(key.pitch);
      }
      return;
    }
    const written = key.pitch - CHART.transposeSemitones;
    if (key.type === 'on') {
      recorder.noteOn(key.pitch, key.timeMs);
      audio.sound.sink.noteOn([key.pitch], audio.transport.now());
      if (isMidiNote(written)) {
        this.shown = { kind: 'note', pitch: written };
      }
    } else {
      recorder.noteOff(key.pitch, key.timeMs);
      audio.sound.sink.noteOff([key.pitch], audio.transport.now());
    }
    this.#refresh();
  }

  /** A take has ended: what was still heard of it stops, and the charts turn to the last step of the part. */
  #onTakeEnded(audio: AudioEngine<AppVoice>): void {
    audio.sound.sink.allNotesOff();
    const last = activeSequence(this.store.getState()).steps.at(-1);
    this.shown = last === undefined ? null : { kind: 'step', stepId: last.id };
  }

  #onImport(event: CustomEvent<SequenceImportDetail>): void {
    const key = keyInComments(event.detail.comments);
    if (key !== null) {
      this.written.key.set(key);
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
  // What is shown
  // -------------------------------------------------------------------------

  /** The three notes of the charts: around the step that plays, or else around what was clicked or played last. */
  #slots(): ChartSlots | null {
    const state = this.store.getState();
    const session = this.session?.getState();
    const shown = this.shown;
    let stepId: StepId | null;
    if (session?.status === 'playing') {
      stepId = session.playheadStepId;
    } else if (shown?.kind === 'note') {
      return slotsOfNote(shown.pitch, state.nextDuration);
    } else {
      stepId = shown?.stepId ?? null;
    }
    return stepId === null ? null : slotsAround(compile(activeSequence(state), KIND), stepId, KIND);
  }

  /** Draws the page again and marks the note of the middle chart on the keyboard and the guitar, where it sounds. */
  #refresh(): void {
    this.requestUpdate();
    const now = this.#slots()?.[1];
    const sounding = now === undefined || now.rest ? null : soundingPitch(CHART, now.pitch);
    const picks = this.concert.picks;
    const marked = picks.get();
    if (sounding === null ? marked.size === 0 : marked.size === 1 && marked.has(sounding)) {
      return;
    }
    picks.clear();
    if (sounding !== null) {
      picks.setPicked(sounding, true);
    }
  }

  /**
   * How notes are named on the cards: as the written key spells them. The
   * function is a new one only when the spelling is, so the sequencer is not
   * handed a change on every drawing.
   */
  #cardLabels(): (payload: NotePayload) => string {
    const spelling = this.written.display.get().spelling;
    if (this.#labels?.spelling !== spelling) {
      this.#labels = { spelling, of: noteLabeller(spelling) };
    }
    return this.#labels.of;
  }

  #chart(title: string, slot: ChartSlot | null, spelling: PitchSpelling): TemplateResult {
    const text = slot === null ? '' : slot.rest ? 'rest' : writtenNoteText(spelling, slot.pitch);
    return html`
      <figure class=${title.toLowerCase()}>
        <figcaption>${title}</figcaption>
        <cf-fingering-chart .pitch=${slot === null || slot.rest ? null : slot.pitch}></cf-fingering-chart>
        <cf-staff-note
          .pitch=${slot?.pitch ?? null}
          .length=${slot?.length ?? '1/4'}
          .rest=${slot?.rest ?? false}
          .spelling=${spelling}
        ></cf-staff-note>
        <span class="chart-note">${text}</span>
      </figure>
    `;
  }

  #options(audio: AudioEngine<AppVoice>): TemplateResult {
    const input = audio.midiInput;
    return html`
      <div class="options">
        ${soundOptions(audio.sound)} ${midiOptions(midiOutputOption(audio.midi))}
        ${midiOptions({
          label: 'Use MIDI input',
          menuLabel: 'MIDI input',
          classes: { use: 'use-midi-input', menu: 'midi-input', note: 'midi-input-note' },
          state: input.state.get(),
          turnOn: input.turnOn,
          turnOff: input.turnOff,
          choose: input.chooseInput,
        })}
        <p class="note">
          With MIDI input on, every key you play becomes a note of the sequence. To play a passage in
          time, press Record, play, and press it again.
        </p>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // The page
  // -------------------------------------------------------------------------

  protected override render(): TemplateResult {
    const { written, concert, store, audio } = this;
    const spelling = written.display.get().spelling;
    const slots = this.#slots();
    const onPick = (event: CustomEvent<PickDetail>): void => this.#addSounding(event.detail.pitch);
    return html`
      <h1>Sax Player's Friend</h1>
      ${section(
        'Circle of Fifths: Alto Saxophone Key (E♭)',
        html`<cf-circle-of-fifths class="centred" style="max-width: 596px" .bus=${written}></cf-circle-of-fifths>`,
        false,
      )}
      ${section(
        'Keyboard Entry: Concert Key (C)',
        html`<cf-keyboard
          class="centred"
          style="max-width: 727px"
          .bus=${concert}
          range="C2-C6"
          @cf-pick=${onPick}
        ></cf-keyboard>`,
      )}
      ${section(
        'Guitar Entry: Concert Key (C)',
        html`<cf-fretboard
            class="centred guitar"
            style="max-width: 711px"
            .bus=${concert}
            tuning=${this.tuning.tuning}
            @cf-pick=${onPick}
          ></cf-fretboard>
          ${tuningControls('guitar', this.tuning, (next) => {
            this.tuning = next;
          })}`,
        false,
      )}
      ${section(
        'Composition: Alto Saxophone Key (E♭)',
        html`<cf-sequencer
          class="centred"
          style="max-width: 720px"
          parts
          rests
          .store=${store}
          .session=${this.session}
          .recorder=${this.recorder}
          .recordBlocked=${audio === null ? null : recordBlockedBy(audio.midiInput.state.get())}
          .labelOf=${this.#cardLabels()}
          .comment=${commentForKey(written.key.get())}
          @cf-sequence-import=${(event: CustomEvent<SequenceImportDetail>) => this.#onImport(event)}
        ></cf-sequencer>`,
      )}
      ${section(
        'Alto Saxophone Fingering Chart',
        html`<div class="charts">
          ${CHART_TITLES.map((title, index) => this.#chart(title, slots?.[index] ?? null, spelling))}
        </div>`,
      )}
      ${section(
        'Options',
        audio === null ? html`<p class="note">Loading the sound…</p>` : this.#options(audio),
        false,
      )}
      ${section(
        'About',
        html`
          <p>
            <strong>Sax Player's Friend</strong> helps you practise the alto saxophone: enter a melody
            on the keyboard, on the guitar or from a MIDI keyboard, and see the fingering of every
            note with the one before it and the one after. The melody is written for the saxophone;
            the keyboard and the guitar show the notes that sound.
          </p>
          <p>
            &copy; 2017-2026 Aleksei Tepljakov. It is built from the library of
            <a href="../">Composer's Friend</a>.
          </p>
        `,
        false,
      )}
    `;
  }
}
