/**
 * The public surface of the headless core. Import from here; anything not
 * listed is internal and may change without notice. The test helpers (fake
 * transport, recording sink, notes and keys by name) have their own entry:
 * ./testing/index.ts.
 */

// Bus signalling: signals, watchable values, highlights in layers, picks
export type { HighlightLayers, ShownHighlight } from './bus/highlight-layers.ts';
export { createHighlightLayers } from './bus/highlight-layers.ts';
export type {
  InstrumentBus,
  InstrumentBusOptions,
  InstrumentLayer,
} from './bus/instrument-bus.ts';
export { createInstrumentBus, INSTRUMENT_LAYERS } from './bus/instrument-bus.ts';
export type { PickSet } from './bus/picks.ts';
export { createPickSet } from './bus/picks.ts';
export { showPlayhead, showSelection } from './bus/sequencer-highlights.ts';
export type { Listener, Signal, Unsubscribe } from './bus/signal.ts';
export { createSignal } from './bus/signal.ts';
export type { ReadonlyValue, Value } from './bus/value.ts';
export { createValue } from './bus/value.ts';

// Instruments: what lies where, and how each note is to be drawn
export { ALTO_SAXOPHONE } from './instruments/alto-saxophone.ts';
export { CONCERT_FLUTE } from './instruments/concert-flute.ts';
export type { Highlight, NoteDisplay, NoteMarker } from './instruments/display.ts';
export {
  highlightOf,
  highlightOfChord,
  highlightOfPitches,
  highlightOfScale,
  noteMarker,
  sameHighlight,
} from './instruments/display.ts';
export type { Fingering, FingeringChart } from './instruments/fingering.ts';
export {
  fingeringOf,
  fingeringRange,
  soundingPitch,
  writtenPitch,
} from './instruments/fingering.ts';
export { FINGERING_CHARTS, fingeringChartNamed } from './instruments/fingering-charts.ts';
export type {
  Fretboard,
  FretInlay,
  FretMarker,
  FretPosition,
  FretRange,
} from './instruments/fretboard.ts';
export {
  createFretboard,
  DEFAULT_FRET_COUNT,
  fretboardMarkers,
  fretInlay,
  fretRange,
  fullFretRange,
  pitchAt,
  positionsOf,
} from './instruments/fretboard.ts';
export type {
  KeyboardKey,
  KeyboardLayout,
  KeyboardRange,
  KeyMarker,
} from './instruments/keyboard.ts';
export {
  DEFAULT_BLACK_KEY_WIDTH,
  isBlackKey,
  keyboardLayout,
  keyboardMarkers,
  keyboardPitches,
  parseKeyboardRange,
} from './instruments/keyboard.ts';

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
  flat,
  formatNoteName,
  formatPitchClass,
  formatSpelledNote,
  formatSpelledPitch,
  isMidiNote,
  isPitchClass,
  MIDI_MAX,
  MIDI_MIN,
  midiNote,
  midiNoteOfSpelled,
  NOTE_LETTERS,
  natural,
  octaveOf,
  parseNoteName,
  parsePitchClass,
  parseSpelledNote,
  parseSpelledPitch,
  pitchClassOf,
  pitchClassOfSpelled,
  sameSpelling,
  semitonesOfSpelled,
  sharp,
  spellPitchClass,
  transpose,
  transposePitches,
} from './pitch/pitch.ts';
export type {
  AccidentalStyle,
  MidiNote,
  NoteLetter,
  PitchClass,
  SpelledNote,
  SpelledPitch,
} from './pitch/types.ts';

// Results: a value, or the reason why there is none
export type { Result } from './result.ts';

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
export type {
  LookAheadTransport,
  LookAheadTransportOptions,
} from './sequencer/look-ahead-transport.ts';
export { createLookAheadTransport } from './sequencer/look-ahead-transport.ts';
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

// Theory: keys, scales, how notes are written, the chords of a key, tunings
export { chordNotes } from './theory/chord-notes.ts';
export type { DiatonicChord, DiatonicChordSize } from './theory/diatonic.ts';
export { diatonicChords } from './theory/diatonic.ts';
export type { KeyMode } from './theory/key-degrees.ts';
export type { CirclePosition, Key, KeySignature } from './theory/keys.ts';
export {
  CIRCLE_OF_FIFTHS,
  createKey,
  formatKey,
  keyOnPitchClass,
  keyScale,
  keySignature,
  parseKey,
  relativeKey,
  sameKey,
  transposeKey,
} from './theory/keys.ts';
export type { Scale, ScaleType } from './theory/scales.ts';
export { findScaleType, scaleOf, scalePitchClasses, scaleTypes } from './theory/scales.ts';
export type { PitchSpelling } from './theory/spelling.ts';
export {
  formatChordName,
  keySpelling,
  spellNoteIn,
  spellPitchClassIn,
  styleSpelling,
} from './theory/spelling.ts';
export type { Tuning, TuningPreset } from './theory/tunings.ts';
export { formatTuning, parseTuning, TUNING_PRESETS } from './theory/tunings.ts';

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
