/**
 * The contract of the generic sequencer core.
 *
 * A sequence is an ordered list of steps. A step has a length, a tie flag, a
 * rest flag and a payload; what the payload is (a chord, a single note, later
 * something else) is described by a StepKind. Everything here is plain data
 * and interfaces: no DOM, no audio library, no MIDI.
 *
 * A document holds one or more sequences. The apps show them as "parts", and
 * the text format calls them that too; in this API the word is Sequence.
 *
 * What everything built on these types has in common:
 *  - A store, player, recorder or session changes its state first and tells
 *    its listeners afterwards, in the order of the changes and never nested
 *    (see createSignal). Every call of subscribe is a registration of its own.
 *  - Factories (createPlayer, createRecorder, createNoteKind ...) throw a
 *    RangeError for options that can never work. What happens while the app
 *    runs is reported through return values: a command by its outcome, text
 *    by its issues.
 *  - State objects are never modified. "Nothing changed" is the same object.
 */

import type { Unsubscribe } from '../bus/signal.ts';
import type { MidiNote } from '../pitch/types.ts';
import type { Duration, DurationLadder } from '../time/duration.ts';
import type { Fraction } from '../time/fraction.ts';

// ---------------------------------------------------------------------------
// Steps and sequences
// ---------------------------------------------------------------------------

export type StepId = string;
export type SequenceId = string;

export interface Step<P> {
  readonly id: StepId;
  readonly duration: Duration;
  /**
   * "Continue the previous step if it is the same thing" (the legacy "sus.").
   * This is only a wish: whether it takes effect is decided from the current
   * order each time the sequence is compiled. See compile().
   */
  readonly tie: boolean;
  /** A rest is silent for its length. Its payload is kept so the rest can be switched back. */
  readonly rest: boolean;
  readonly payload: P;
}

/** What a caller supplies for a new step. The store assigns the id and fills the gaps. */
export interface StepDraft<P> {
  readonly payload: P;
  /** Defaults to the state's nextDuration. */
  readonly duration?: Duration;
  /** Defaults to false. */
  readonly tie?: boolean;
  /** Defaults to false. */
  readonly rest?: boolean;
}

/** One part: an ordered list of steps that plays as a loop. */
export interface Sequence<P> {
  readonly id: SequenceId;
  /**
   * The name the user gave the part, or null. A part without a name is shown
   * by its position, which sequenceLabel() works out, so labels never repeat
   * and never go stale when a part is removed.
   */
  readonly name: string | null;
  readonly steps: readonly Step<P>[];
}

// ---------------------------------------------------------------------------
// Step kinds: what a payload means
// ---------------------------------------------------------------------------

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

/** Reads and writes one step in the text import/export format. */
export interface StepTextCodec<P> {
  /**
   * Parses the whitespace-separated tokens of one entry, e.g.
   * ["C", "maj", "1/2", "3", "sus"]. Comments and separators are already removed.
   */
  parseEntry(tokens: readonly string[]): Result<StepDraft<P>>;
  /** Writes one entry with single spaces and no separator, e.g. "C maj 1/2 3 sus". */
  formatEntry(step: Step<P>): string;
}

/** Everything the sequencer needs to know about one payload type. */
export interface StepKind<P> {
  /** Stable name of the kind, e.g. "chord" or "note". */
  readonly id: string;
  /** The pitches a step with this payload sounds, lowest first. */
  pitches(payload: P): readonly MidiNote[];
  /**
   * True when two payloads are the same thing, so a tie between them merges.
   * The store uses it too: setPayload with an equal payload changes nothing.
   * It therefore has to compare everything a payload holds.
   */
  equals(a: P, b: P): boolean;
  /** Short text for a card or a timeline block, e.g. "C maj" or "A#4". */
  label(payload: P): string;
  /** Payload given to rests that are created without one (recording). */
  readonly defaultPayload: P;
  /** Builds a payload from one played pitch, for MIDI input. Absent when that makes no sense. */
  readonly fromPitch?: (pitch: MidiNote) => P | null;
  /**
   * True for a payload the kind can sound, label and write as text. The store
   * rejects any other payload, in drafts and in setPayload. Absent when every
   * payload of the type is fine.
   */
  readonly isValid?: (payload: P) => boolean;
  readonly textCodec: StepTextCodec<P>;
}

// ---------------------------------------------------------------------------
// Store: state and edit commands
// ---------------------------------------------------------------------------

export interface SequencerConfig<P> {
  readonly kind: StepKind<P>;
  /** Lengths offered by the "longer" and "shorter" controls. */
  readonly ladder: DurationLadder;
  /** Length of a new step when the caller gives none. */
  readonly defaultDuration: Duration;
  /**
   * When true, the length last chosen with setDuration or stepDuration becomes
   * the length of the next new step (the note sequencer's behaviour). Steps
   * that arrive with a length of their own (an import, a recorded take) do not
   * change it. When false, new steps always start at defaultDuration (the
   * chord sequencer's behaviour).
   */
  readonly stickyDuration: boolean;
}

/**
 * The whole document. Immutable: every command returns a new state object, and
 * parts that did not change keep their identity, so `a !== b` means "changed".
 */
export interface SequencerState<P> {
  /** The parts. There is always at least one. */
  readonly sequences: readonly Sequence<P>[];
  readonly activeSequenceId: SequenceId;
  /**
   * The step the user picked in the active sequence: where playback starts and
   * what an editor changes. Playback never writes this.
   */
  readonly selectedStepId: StepId | null;
  /** Quarter-note beats per minute, always within the supported range. */
  readonly tempoBpm: number;
  /** Length given to the next step that is added without one. */
  readonly nextDuration: Duration;
  /**
   * Source of ids; makes id assignment deterministic. Steps ("s<n>") and
   * sequences ("q<n>") draw from this one counter, so the first sequence is
   * "q1" and the first step "s2".
   */
  readonly nextId: number;
}

/** What a caller supplies for a new sequence. The store assigns the ids. */
export interface SequenceDraft<P> {
  /** Left out, or blank, for a part without a name. */
  readonly name?: string;
  readonly drafts: readonly StepDraft<P>[];
}

export type Command<P> =
  // Steps of the active sequence
  | { readonly type: 'appendStep'; readonly draft: StepDraft<P> }
  /** Inserts after the given step, or at the very start when afterStepId is null. */
  | {
      readonly type: 'insertStep';
      readonly draft: StepDraft<P>;
      readonly afterStepId: StepId | null;
    }
  | { readonly type: 'removeStep'; readonly stepId: StepId }
  /** Moves a step so that it ends up at toIndex (clamped to the list). This is drag-to-reorder. */
  | { readonly type: 'moveStep'; readonly stepId: StepId; readonly toIndex: number }
  /** Copies a step including its tie and rest flags. Placement defaults to 'after'. */
  | {
      readonly type: 'duplicateStep';
      readonly stepId: StepId;
      readonly placement?: 'after' | 'end';
    }
  | { readonly type: 'setPayload'; readonly stepId: StepId; readonly payload: P }
  | { readonly type: 'setDuration'; readonly stepId: StepId; readonly duration: Duration }
  /**
   * One rung longer (1) or shorter (-1) on the configured ladder, stopping at
   * the ends. A length off the ladder moves to the nearest rung in that
   * direction and stays as it is when there is none.
   */
  | { readonly type: 'stepDuration'; readonly stepId: StepId; readonly direction: 1 | -1 }
  | { readonly type: 'setTie'; readonly stepId: StepId; readonly tie: boolean }
  | { readonly type: 'toggleTie'; readonly stepId: StepId }
  | { readonly type: 'setRest'; readonly stepId: StepId; readonly rest: boolean }
  | { readonly type: 'toggleRest'; readonly stepId: StepId }
  | { readonly type: 'clearSteps' }
  /** Replaces every step of the active sequence (import). Clears the selection. */
  | { readonly type: 'replaceSteps'; readonly drafts: readonly StepDraft<P>[] }
  // Selection
  | { readonly type: 'selectStep'; readonly stepId: StepId | null }
  /** Selects the step, or clears the selection when it is already selected. */
  | { readonly type: 'toggleSelectStep'; readonly stepId: StepId }
  // Tempo
  | { readonly type: 'setTempo'; readonly bpm: number }
  // Sequences (parts)
  /** Adds a part and makes it active. It has no name when none is given, or a blank one. */
  | {
      readonly type: 'addSequence';
      readonly name?: string;
      readonly drafts?: readonly StepDraft<P>[];
    }
  /** Copies a part (the active one by default) and makes the copy active. */
  | { readonly type: 'duplicateSequence'; readonly sequenceId?: SequenceId }
  /** Removes a part (the active one by default). The last remaining part is emptied instead. */
  | { readonly type: 'removeSequence'; readonly sequenceId?: SequenceId }
  | { readonly type: 'selectSequence'; readonly sequenceId: SequenceId }
  /** Names a part. Blanks around the name are dropped; null or a blank name takes the name away. */
  | {
      readonly type: 'renameSequence';
      readonly sequenceId: SequenceId;
      readonly name: string | null;
    }
  /**
   * Replaces the whole document with the given sequences (import of several
   * parts). Every sequence and step gets a new id, the first sequence becomes
   * active and the selection is cleared. An empty list leaves one empty sequence.
   */
  | { readonly type: 'replaceSequences'; readonly sequences: readonly SequenceDraft<P>[] }
  /** Applies several commands as one change: all of them, or none if one fails. */
  | { readonly type: 'batch'; readonly commands: readonly Command<P>[] };

export interface CommandOutcome<P> {
  /** The resulting state; the very same object as before when nothing changed. */
  readonly state: SequencerState<P>;
  readonly changed: boolean;
  /** Why the command was rejected, or null. A rejected command changes nothing. */
  readonly error: string | null;
  /**
   * Ids of the steps this command created, in order. For a batch: of every
   * command in it, so it can name a step that a later command of the same
   * batch removed again.
   */
  readonly createdStepIds: readonly StepId[];
}

export type StateListener<P> = (state: SequencerState<P>, previous: SequencerState<P>) => void;

export interface Store<P> {
  readonly config: SequencerConfig<P>;
  getState(): SequencerState<P>;
  /** Applies a command and notifies listeners when the state changed. */
  dispatch(command: Command<P>): CommandOutcome<P>;
  subscribe(listener: StateListener<P>): Unsubscribe;
}

// ---------------------------------------------------------------------------
// Compiled timeline: what actually sounds, and when
// ---------------------------------------------------------------------------

/** A run of one step plus the tied steps that extend it. Events tile the loop without gaps. */
export interface CompiledEvent<P> {
  readonly index: number;
  /** The head step first, then every step tied onto it. */
  readonly stepIds: readonly StepId[];
  /** Start, in whole notes from the beginning of the sequence. */
  readonly start: Fraction;
  /** Total length, in whole notes: the head plus its tied steps. */
  readonly length: Fraction;
  readonly rest: boolean;
  /** Payload of the head step. */
  readonly payload: P;
  /** What sounds, as written: a player's transposition is not applied. Empty for a rest. */
  readonly pitches: readonly MidiNote[];
}

/** Where one step sits on the timeline. */
export interface StepSpan {
  readonly stepId: StepId;
  /** Position of the step in the sequence. */
  readonly stepIndex: number;
  readonly start: Fraction;
  readonly length: Fraction;
  /** The event this step belongs to. */
  readonly eventIndex: number;
  /** True when the step continues the previous one (its tie took effect). */
  readonly tied: boolean;
  /** True when the step asks for a tie that cannot take effect where it stands. */
  readonly tieIgnored: boolean;
}

export interface CompiledTimeline<P> {
  readonly events: readonly CompiledEvent<P>[];
  /** One span per step, in sequence order. */
  readonly spans: readonly StepSpan[];
  /** Length of the whole loop in whole notes. */
  readonly total: Fraction;
}

// ---------------------------------------------------------------------------
// Ports: the outside world as the player sees it
// ---------------------------------------------------------------------------

/**
 * A looping musical clock. Positions are in whole notes; the transport owns the
 * tempo, so changing it never requires rescheduling. Audio times are in seconds
 * on the clock that now() reads.
 *
 * A transport may run its schedule ahead of the sound, as look-ahead
 * schedulers do: a callback then arrives before the audio time it is handed.
 * Callbacks are delivered in the order their positions are reached.
 */
export interface TransportPort {
  setTempo(bpm: number): void;
  /** Loops over the positions from 0 up to (not including) the given length. */
  setLoopLength(wholeNotes: number): void;
  /**
   * Jumps to a position inside the loop. A callback scheduled at exactly that
   * position fires once playback continues from there, also when it had
   * already fired before the jump.
   */
  seek(wholeNotes: number): void;
  /** The current position inside the loop. */
  position(): number;
  /** "Right now" on the audio clock, in seconds: the clock scheduled callbacks are timed on. */
  now(): number;
  /**
   * Calls back each time playback reaches the position, on every pass of the
   * loop, with the audio-clock time at which the position is reached. A
   * callback scheduled exactly at the current position fires when playback
   * starts.
   */
  schedule(wholeNotes: number, callback: (audioTime: number) => void): void;
  /** Forgets every scheduled callback. */
  clearSchedule(): void;
  start(): void;
  stop(): void;
  /** Runs fn when the given audio time is reached on screen, to keep views in step with sound. */
  atAudioTime(audioTime: number, fn: () => void): void;
}

/**
 * Something that makes sound: a synth, a sampler, a MIDI output. An audio time
 * (seconds on the transport's clock) may lie ahead of "now", and the sink then
 * waits for it. A player sends its calls in time order: no call is timed
 * earlier than one it sent before, counted afresh after every allNotesOff.
 */
export interface NoteSink {
  noteOn(pitches: readonly MidiNote[], audioTime: number): void;
  noteOff(pitches: readonly MidiNote[], audioTime: number): void;
  /** Silences everything immediately and drops anything still queued. */
  allNotesOff(): void;
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

/**
 * What the player is doing. The player follows the store through its own
 * subscription, so a store listener that runs before it can still see the
 * playhead on a step the latest command removed. Views that draw the playhead
 * should subscribe to the player.
 */
export type PlayerState =
  | { readonly status: 'stopped' }
  | {
      readonly status: 'playing';
      readonly sequenceId: SequenceId;
      /** The step under the playhead, for highlighting. Null before the first step is reached. */
      readonly playheadStepId: StepId | null;
      /** Index of the event that step belongs to in compile() of the playing sequence, or null. */
      readonly eventIndex: number | null;
    };

export interface PlayerOptions<P> {
  readonly store: Store<P>;
  readonly transport: TransportPort;
  readonly sinks: readonly NoteSink[];
  /**
   * Semitones added to every pitch on its way to the sinks, for transposing
   * instruments (an alto saxophone part sounds nine semitones below written).
   * A whole number; defaults to 0.
   */
  readonly transposeSemitones?: number;
}

export interface Player {
  getState(): PlayerState;
  subscribe(listener: (state: PlayerState) => void): Unsubscribe;
  /** Starts playback. Returns false, and stays stopped, when there is nothing to play. */
  play(): boolean;
  /** Stops playback and silences every sink. While stopped it cuts a preview that still rings. */
  stop(): void;
  toggle(): void;
  /**
   * Sounds one step of the active sequence once, outside playback: its own
   * pitches for its own length at the store's tempo, whatever its tie says.
   * This is what a click on a step, or adding one, lets the user hear. A
   * preview still ringing is cut first, and starting playback cuts it too.
   * Returns whether anything was sounded: false while playing, for a rest and
   * for a step the active sequence does not hold.
   */
  previewStep(stepId: StepId): boolean;
  /** Stops and detaches from the store. The player cannot be used afterwards. */
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------

/**
 * One note as it was played: a pitch with press and release times in
 * milliseconds. All times of a take are finite and come from one clock.
 */
export interface RecordedNote {
  readonly pitch: MidiNote;
  readonly onMs: number;
  /** Null when the key was still down when recording ended. */
  readonly offMs: number | null;
}

export interface QuantizeOptions {
  /** A positive finite number. */
  readonly tempoBpm: number;
  /** Onsets and lengths snap to multiples of this length. It must be on the ladder. */
  readonly grid: Duration;
  /** Lengths a step may have. Only rungs that are whole multiples of the grid are used. */
  readonly ladder: DurationLadder;
  /** Time at which recording ended, used to close notes that were never released. */
  readonly endMs?: number;
}

/** One step produced by the quantiser. A null pitch is a rest. */
export interface QuantizedStep {
  readonly pitch: MidiNote | null;
  readonly duration: Duration;
  readonly tie: boolean;
}

export type RecorderState =
  | { readonly status: 'idle' }
  | {
      readonly status: 'recording';
      /** Notes struck in this take so far. */
      readonly capturedNotes: number;
      /**
       * Keys that are down right now. With capturedNotes it makes every press
       * and release a change of state, so a listener knows when takeSoFar()
       * has something new.
       */
      readonly heldNotes: number;
    };

export interface RecorderOptions<P> {
  readonly store: Store<P>;
  /** Onsets and lengths snap to multiples of this length. It must be on the store's ladder. */
  readonly grid: Duration;
  /**
   * The same number the player is given: the semitones from written to
   * sounding pitch. Played pitches are sounding ones, so the recorder takes
   * this off again before it asks the kind for a payload. A whole number;
   * defaults to 0.
   */
  readonly transposeSemitones?: number;
}

export interface Recorder<P> {
  getState(): RecorderState;
  subscribe(listener: (state: RecorderState) => void): Unsubscribe;
  /**
   * Begins a take. Returns false when the store's kind cannot build payloads
   * from pitches, or while a take is already running.
   */
  start(): boolean;
  /** A key went down. Every time of one take must come from the same clock. */
  noteOn(pitch: MidiNote, timeMs: number): void;
  noteOff(pitch: MidiNote, timeMs: number): void;
  /**
   * Ends the take and appends the quantised steps to the active sequence as one
   * change. Notes still held are closed at timeMs, or at the time of the last
   * note event when it is omitted. Returns the ids of the appended steps;
   * subscribers hear "idle" once the steps are in the store.
   * @throws RangeError when the take is longer than the quantiser writes out
   * (see MAX_TAKE_SLOTS), which is what times from two different clocks look
   * like. The take is discarded.
   */
  stop(timeMs?: number): readonly StepId[];
  /** Ends the take and discards it. */
  cancel(): void;
  /**
   * The running take as the steps stop(timeMs) would append at this moment,
   * for a view that draws the take while it is played. Nothing is changed: the
   * sequence gets the take only when it stops. Empty while idle and before the
   * first note. Call it after a change of state, or on every frame with the
   * current time to watch a held note grow.
   * @throws RangeError as stop() does, for a take too long to write out.
   */
  takeSoFar(timeMs?: number): readonly StepDraft<P>[];
}

// ---------------------------------------------------------------------------
// Session: play and record are mutually exclusive
// ---------------------------------------------------------------------------

/** What the play / record / stop buttons show: the player and the recorder seen as one. */
export type SessionState =
  | { readonly status: 'stopped' }
  | { readonly status: 'playing'; readonly playheadStepId: StepId | null }
  | {
      readonly status: 'recording';
      readonly capturedNotes: number;
      readonly heldNotes: number;
    };

export interface Session {
  getState(): SessionState;
  subscribe(listener: (state: SessionState) => void): Unsubscribe;
  /** Starts playback unless recording. Returns whether playback started. */
  play(): boolean;
  /** Starts a take unless playing, cutting a preview that still rings. Returns whether recording started. */
  record(): boolean;
  /**
   * Stops whichever of the two is running; with neither running it cuts a
   * preview that still rings. timeMs closes the take when recording. Returns
   * the ids of the steps a take appended, as Recorder.stop does (and throws as
   * it does).
   */
  stop(timeMs?: number): readonly StepId[];
  /**
   * Lets the user hear a step that was clicked or just added, as
   * Player.previewStep does, but only while stopped: during playback and
   * during a take it does nothing. Returns whether anything was sounded.
   */
  previewStep(stepId: StepId): boolean;
  /** Stops playback when playing; otherwise starts it, unless recording. */
  togglePlay(): void;
  /** Ends the take when recording (timeMs closes it); otherwise starts one, unless playing. */
  toggleRecord(timeMs?: number): void;
  /**
   * Stops playback, discards a running take without appending it, and stops
   * listening to the player and the recorder. Those two are not disposed: they
   * belong to whoever created them. Afterwards play() and record() return
   * false and stop() does nothing.
   */
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Text import and export
// ---------------------------------------------------------------------------

/** Something in imported text that could not be used. */
export interface TextIssue {
  /** Zero-based index of the part (always 0 when the text holds a single part). */
  readonly partIndex: number;
  /** Zero-based index of the entry within its part. */
  readonly entryIndex: number;
  /** The offending entry, without comments and with single spaces between its words. */
  readonly text: string;
  readonly message: string;
}

export interface ParsedSequenceText<P> {
  /** The entries that parsed, in order. Entries with issues are left out. */
  readonly drafts: readonly StepDraft<P>[];
  /** The contents of every {* ... *} comment, in order. */
  readonly comments: readonly string[];
  readonly issues: readonly TextIssue[];
}
