/**
 * The public surface of the headless core. Import from here; anything not
 * listed is internal and may change without notice. The test helpers (fake
 * transport, recording sink) have their own entry: ./testing/index.ts.
 */

// Signals: change notification
export type { Listener, Signal, Unsubscribe } from './bus/signal.ts';
export { createSignal } from './bus/signal.ts';

// Pitch: MIDI notes, names, chords
export type { ChordQualityId } from './pitch/chords.ts';
export {
  CHORD_QUALITIES,
  CHORD_QUALITY_IDS,
  chordPitchClasses,
  chordPitches,
  parseChordQuality,
} from './pitch/chords.ts';
export {
  formatNoteName,
  formatPitchClass,
  isMidiNote,
  isPitchClass,
  MIDI_MAX,
  MIDI_MIN,
  midiNote,
  octaveOf,
  parseNoteName,
  parsePitchClass,
  pitchClassOf,
  transpose,
  transposePitches,
} from './pitch/pitch.ts';
export type { AccidentalStyle, MidiNote, PitchClass } from './pitch/types.ts';

// Sequencer: document, commands, store
export type { InitialStateOptions } from './sequencer/commands.ts';
export {
  activeSequence,
  applyCommand,
  createInitialState,
  findStep,
  sequenceLabel,
} from './sequencer/commands.ts';

// Sequencer: compiled timeline
export type { EventNeighbours } from './sequencer/compile.ts';
export { compile, eventAt, neighbouringEvents, spanAt, spanOf } from './sequencer/compile.ts';

// Sequencer: step kinds
export type { ChordPayload } from './sequencer/kinds/chord.ts';
export {
  CHORD_DEFAULT_OCTAVE,
  CHORD_OCTAVE_MAX,
  CHORD_OCTAVE_MIN,
  chordKind,
  chordSequencerConfig,
} from './sequencer/kinds/chord.ts';
export type { NoteKindOptions, NotePayload } from './sequencer/kinds/note.ts';
export { createNoteKind, noteKind, noteSequencerConfig } from './sequencer/kinds/note.ts';

// Sequencer: playback
export { createPlayer } from './sequencer/player.ts';

// Sequencer: recording and the combined play / record control
export { MAX_TAKE_SLOTS, quantizeNotes } from './sequencer/quantize.ts';
export { createRecorder } from './sequencer/recorder.ts';
export { createSession } from './sequencer/session.ts';
export { createStore } from './sequencer/store.ts';

// Sequencer: text import and export
export type { FormatTextOptions } from './sequencer/text.ts';
export {
  formatPartsText,
  formatSequenceText,
  parsePartsText,
  parseSequenceText,
} from './sequencer/text.ts';

// Sequencer: the shared types
export type {
  Command,
  CommandOutcome,
  CompiledEvent,
  CompiledTimeline,
  NoteSink,
  ParsedSequenceText,
  Player,
  PlayerOptions,
  PlayerState,
  QuantizedStep,
  QuantizeOptions,
  RecordedNote,
  Recorder,
  RecorderOptions,
  RecorderState,
  Result,
  Sequence,
  SequenceDraft,
  SequenceId,
  SequencerConfig,
  SequencerState,
  Session,
  SessionState,
  StateListener,
  Step,
  StepDraft,
  StepId,
  StepKind,
  StepSpan,
  StepTextCodec,
  Store,
  TextIssue,
  TransportPort,
} from './sequencer/types.ts';

// Time: exact fractions, durations, ladders, tempo
export type { Duration, DurationLadder } from './time/duration.ts';
export {
  CHORD_DURATION_LADDER,
  DEFAULT_TEMPO_BPM,
  duration,
  durationLadder,
  durationToSeconds,
  isOnLadder,
  MAX_DURATION_WHOLE_NOTES,
  MAX_TEMPO_BPM,
  MIN_TEMPO_BPM,
  NOTE_DURATION_LADDER,
  normalizeTempo,
  parseDuration,
  parseTempo,
  stepOnLadder,
  TICKS_PER_WHOLE_NOTE,
  toDuration,
  wholeNotesToSeconds,
} from './time/duration.ts';
export type { Fraction } from './time/fraction.ts';
export {
  addFractions,
  compareFractions,
  divideFractions,
  formatFraction,
  fraction,
  fractionsEqual,
  fractionToNumber,
  multiplyFractions,
  ONE,
  parseFraction,
  subtractFractions,
  sumFractions,
  ZERO,
} from './time/fraction.ts';
