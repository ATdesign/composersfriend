/**
 * The page of a wind instrument: what Sax Player's Friend and Flute Player's
 * Friend have in common, which is everything but the instrument.
 *
 * It is a sequencer of single notes with parts and recording, three fingering
 * charts for the note before, the note itself and the note after, each with
 * the note written on a staff, a keyboard and a guitar to enter notes on, the
 * circle of fifths, and the options for sound and MIDI. A subclass names the
 * instrument (see WindInstrument) and gets its tag.
 *
 * A wind instrument may be a transposing one, so the page lives in two keys.
 * What the player reads is written: the sequence, the charts, the staves and
 * the circle of fifths. What is heard is at concert pitch: the keyboard, the
 * guitar, the sound and MIDI. The element holds one bus for each side and
 * keeps the second in step with the first. For an instrument in C, such as
 * the flute, the two sides say the same and the headings do not tell them
 * apart.
 *
 * It holds no music logic. It creates the buses, one store and one audio
 * engine, hands them to the elements of the library, and passes on what they
 * announce:
 *
 *  - a note clicked on the keyboard or the guitar, or played on a MIDI
 *    keyboard, becomes a step when the instrument has it;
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
import { type AppName, appLinks, pageStyles, section } from '../app/page-frame.ts';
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
  activeSequence,
  compile,
  createInstrumentBus,
  createPlayer,
  createRecorder,
  createSession,
  createStore,
  duration,
  type FingeringChart,
  fingeringOf,
  fingeringRange,
  formatFraction,
  type InstrumentBus,
  isMidiNote,
  type MidiNote,
  type NotePayload,
  noteSequencerConfig,
  type PitchSpelling,
  type Recorder,
  type Session,
  type Step,
  type StepId,
  type StepKind,
  type Store,
  soundingPitch,
  type Unsubscribe,
} from '../core/index.ts';
import type { PickDetail, SequenceImportDetail } from '../ui/index.ts';
import {
  type ChartSlot,
  type ChartSlots,
  chartKind,
  noteLabeller,
  recordBlockedBy,
  slotsAround,
  slotsOfNote,
  soundingKey,
  writtenNoteText,
} from './wind-helpers.ts';

/** What the page of one wind instrument is made of, beside what all such pages share. */
export interface WindInstrument {
  /** Which of the site's apps the page is, for the links between them. */
  readonly app: AppName;
  /** The name of the page: "Sax Player's Friend". */
  readonly appName: string;
  /** The fingerings of the instrument, and how its written notes lie to the notes that sound. */
  readonly chart: FingeringChart;
  /** The instrument as a heading names it: "Alto Saxophone". */
  readonly name: string;
  /** The key the instrument is in, as a heading writes it: "E♭". Headings leave it out for an instrument in C. */
  readonly keyName: string;
  /** The sound a MIDI device is asked for: a program of General MIDI, counted from zero. */
  readonly midiProgram: number;
  /** The keys of the page's keyboard, lowest and highest, as the notes that sound: "C2-C6". */
  readonly keyboardRange: string;
  /**
   * How wide the fingering chart of the note itself is shown, in CSS pixels:
   * narrow for a drawing that stands upright, wide for one that lies on its
   * side. The charts of the note before and the note after are three quarters
   * of it.
   */
  readonly chartWidth: number;
  /**
   * How a card says whose note it holds, for an instrument whose notes are
   * not the notes that sound: "alto sax" gives "(alto sax) A♯4". Null for an
   * instrument in C, whose notes need no such word.
   */
  readonly writtenFor: string | null;
  /** What the About section says of the page. */
  readonly about: TemplateResult;
}

/** How the cards of the sequence name a note and draw it. */
interface CardParts {
  readonly spelling: PitchSpelling;
  readonly label: (payload: NotePayload) => string;
  readonly picture: (step: Step<NotePayload>) => TemplateResult;
}

/**
 * What the charts show while nothing plays: a step of the sequence, or a note
 * that is in none (a key held during a take, a note the instrument has not got).
 */
type Shown =
  | { readonly kind: 'step'; readonly stepId: StepId }
  | { readonly kind: 'note'; readonly pitch: MidiNote };

/** The grid a take is written down on: sixteenth notes. */
const RECORDING_GRID = duration(1, 16);
const GUITAR_AT_START = 'E2A2D3G3B3E4';
const CHART_TITLES = ['Previous', 'Now', 'Next'] as const;

export class WindApp extends LitElement {
  static override properties: PropertyDeclarations = {
    audio: { attribute: false },
    pianoSamples: { attribute: 'piano-samples' },
    home: {},
    tuning: { state: true },
    shown: { state: true },
  };

  static override styles: CSSResultGroup = [
    pageStyles,
    tuningStyles,
    optionStyles,
    css`
      /*
       * The chart of the note itself is the large one, in a frame; the charts
       * of the note before and the note after are smaller and paler, as in the
       * first version. The staves under them stand in one row.
       */
      .charts {
        align-items: flex-end;
        display: flex;
        flex-wrap: wrap;
        gap: 24px 40px;
        justify-content: center;
      }
      .charts figure {
        --chart-width: calc(var(--now-width) * 0.75);
        --figure-width: max(var(--staff-width), var(--chart-width));
        /* A figure gives way to three quarters of its width before the row breaks. */
        flex: 1 1 calc(var(--figure-width) * 0.75);
        margin: 0;
        max-width: var(--figure-width);
        /* Without this a figure would hold out for the full width of its chart, and the row would break at once. */
        min-width: 0;
        text-align: center;
      }
      .charts figure.now {
        --chart-width: var(--now-width);
      }
      .charts .previous cf-fingering-chart,
      .charts .next cf-fingering-chart {
        opacity: 0.7;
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
        box-sizing: border-box;
        margin: 0 auto;
        max-width: 100%;
        width: var(--chart-width);
      }
      .charts .now cf-fingering-chart {
        border: 1px solid var(--cf-accent, #d20050);
        padding: 6px;
      }
      .charts cf-staff-note {
        margin: 8px auto 0;
        max-width: 100%;
        width: var(--staff-width);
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
   * page: "../sounds/salamander/" for a page that lives one folder down, which
   * is the usual.
   */
  declare pianoSamples: string;
  /**
   * The address of the site's start page as seen from this page, ending in a
   * slash: "../" for a page that lives one folder down, which is the usual.
   * The links to the other apps start from it.
   */
  declare home: string;
  /** The tuning of the guitar. */
  declare tuning: TuningState;
  /** What the charts show while nothing plays. */
  declare shown: Shown | null;

  /** The side of the written notes: the circle of fifths, and how notes are named on cards and staves. */
  readonly written: InstrumentBus = createInstrumentBus();
  /** The side of what sounds: the keyboard and the guitar. */
  readonly concert: InstrumentBus = createInstrumentBus();
  /** The instrument the page is for. */
  readonly instrument: WindInstrument;
  /** The sequence, in written notes. */
  readonly store: Store<NotePayload>;
  /** What plays and records the sequence. Both exist once the element is on the page and has its audio engine. */
  session: Session | null = null;
  recorder: Recorder<NotePayload> | null = null;

  /** Single notes, and only those the instrument has a fingering for. */
  readonly #kind: StepKind<NotePayload>;
  #stopListening: Unsubscribe[] = [];
  /** The way cards are named and drawn at the moment, and the spelling it was made for. */
  #cards: CardParts | null = null;

  constructor(instrument: WindInstrument) {
    super();
    this.instrument = instrument;
    this.#kind = chartKind(instrument.chart);
    this.store = createStore(noteSequencerConfig(this.#kind));
    this.audio = null;
    this.pianoSamples = '../sounds/salamander/';
    this.home = '../';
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
        midiProgram: this.instrument.midiProgram,
      });
    if (!this.isConnected || this.session !== null) {
      return;
    }
    this.audio = audio;
    const chart = this.instrument.chart;
    const { transposeSemitones } = chart;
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
        this.concert.key.set(soundingKey(key, chart));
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
    // What was chosen before the engine came, or while the page was away: the listeners above
    // only hear what changes from here on.
    this.concert.key.set(soundingKey(this.written.key.get(), chart));
    this.concert.pentatonic.set(this.written.pentatonic.get());
    this.#refresh();
  }

  // -------------------------------------------------------------------------
  // Notes coming in
  // -------------------------------------------------------------------------

  /**
   * Takes a note that was clicked or played, at concert pitch. A note the
   * instrument has becomes a step and is heard; one it has not got is only
   * shown, with its chart drawn faint.
   */
  #addSounding(sounding: MidiNote): void {
    const chart = this.instrument.chart;
    const written = sounding - chart.transposeSemitones;
    if (!isMidiNote(written)) {
      return;
    }
    if (fingeringOf(chart, written) === null) {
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
    const written = key.pitch - this.instrument.chart.transposeSemitones;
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
    const kind = this.#kind;
    return stepId === null ? null : slotsAround(compile(activeSequence(state), kind), stepId, kind);
  }

  /** Draws the page again and marks the note of the middle chart on the keyboard and the guitar, where it sounds. */
  #refresh(): void {
    this.requestUpdate();
    const now = this.#slots()?.[1];
    const sounding =
      now === undefined || now.rest ? null : soundingPitch(this.instrument.chart, now.pitch);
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
   * How a card names its note and draws it on a staff: as the written key
   * spells it. The two functions are new ones only when the spelling is, so
   * the sequencer is not handed a change on every drawing.
   */
  #cardParts(): CardParts {
    const spelling = this.written.display.get().spelling;
    if (this.#cards?.spelling !== spelling) {
      const { chart, writtenFor } = this.instrument;
      const range = fingeringRange(chart);
      this.#cards = {
        spelling,
        label: noteLabeller(spelling, writtenFor),
        picture: (step) => html`
          <cf-staff-note
            wide
            .pitch=${step.payload.pitch}
            .length=${formatFraction(step.duration)}
            .rest=${step.rest}
            .lowest=${range.lowest}
            .highest=${range.highest}
            .spelling=${spelling}
          ></cf-staff-note>
        `,
      };
    }
    return this.#cards;
  }

  #chart(title: string, slot: ChartSlot | null, spelling: PitchSpelling): TemplateResult {
    const text = slot === null ? '' : slot.rest ? 'rest' : writtenNoteText(spelling, slot.pitch);
    const chart = this.instrument.chart;
    // Every staff has room for all the notes of the instrument, so the three are alike.
    const range = fingeringRange(chart);
    // A note the instrument has not got is named under its chart, which is grey. The staff is
    // made for the instrument's notes and stays empty: far outside them a note would fall off it.
    const onStaff =
      slot !== null && slot.pitch >= range.lowest && slot.pitch <= range.highest
        ? slot.pitch
        : null;
    return html`
      <figure class=${title.toLowerCase()}>
        <figcaption>${title}</figcaption>
        <cf-fingering-chart
          .chart=${chart}
          .pitch=${slot === null || slot.rest ? null : slot.pitch}
        ></cf-fingering-chart>
        <cf-staff-note
          .pitch=${onStaff}
          .length=${slot?.length ?? '1/4'}
          .rest=${slot?.rest ?? false}
          .lowest=${range.lowest}
          .highest=${range.highest}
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

  /**
   * The headings of the sections. Those of a transposing instrument say on
   * which side each section is, written or sounding; an instrument in C has
   * one side only.
   */
  #headings(): Readonly<
    Record<'circle' | 'keyboard' | 'guitar' | 'composition' | 'chart', string>
  > {
    const { name, keyName, chart } = this.instrument;
    const transposing = chart.transposeSemitones !== 0;
    const written = transposing ? `: ${name} Key (${keyName})` : '';
    const sounding = transposing ? ': Concert Key (C)' : '';
    return {
      circle: `Circle of Fifths${written}`,
      keyboard: `Keyboard Entry${sounding}`,
      guitar: `Guitar Entry${sounding}`,
      composition: `Composition${written}`,
      chart: `${name} Fingering Chart`,
    };
  }

  protected override render(): TemplateResult {
    const { written, concert, store, audio, instrument } = this;
    const headings = this.#headings();
    const cards = this.#cardParts();
    const spelling = written.display.get().spelling;
    const slots = this.#slots();
    const onPick = (event: CustomEvent<PickDetail>): void => this.#addSounding(event.detail.pitch);
    return html`
      <h1>${instrument.appName}</h1>
      ${appLinks(instrument.app, this.home)}
      ${section(
        headings.circle,
        html`<cf-circle-of-fifths class="centred" style="max-width: 596px" .bus=${written}></cf-circle-of-fifths>`,
        false,
      )}
      ${section(
        headings.keyboard,
        html`<cf-keyboard
          class="centred"
          style="max-width: 727px"
          .bus=${concert}
          range=${instrument.keyboardRange}
          @cf-pick=${onPick}
        ></cf-keyboard>`,
      )}
      ${section(
        headings.guitar,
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
        headings.composition,
        html`<cf-sequencer
          style="--cf-card-picture-width: 208px"
          parts
          rests
          .store=${store}
          .session=${this.session}
          .recorder=${this.recorder}
          .recordBlocked=${audio === null ? null : recordBlockedBy(audio.midiInput.state.get())}
          .labelOf=${cards.label}
          .cardPicture=${cards.picture}
          .comment=${commentForKey(written.key.get())}
          @cf-sequence-import=${(event: CustomEvent<SequenceImportDetail>) => this.#onImport(event)}
        ></cf-sequencer>`,
      )}
      ${section(
        headings.chart,
        html`<div class="charts" style="--now-width: ${instrument.chartWidth}px; --staff-width: 150px">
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
          ${instrument.about}
          <p>
            &copy; 2017-2026 Aleksei Tepljakov. It is built from the library of
            <a href=${this.home}>Composer's Friend</a>.
          </p>
        `,
        false,
      )}
    `;
  }
}
