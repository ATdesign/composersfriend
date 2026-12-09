import { describe, expect, it } from 'vitest';
import * as core from './index.ts';
import * as testing from './testing/index.ts';

describe('the public surface of the core', () => {
  it('offers exactly these functions and constants', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        // Signals
        'createSignal',
        // Pitch
        'CHORD_QUALITIES',
        'CHORD_QUALITY_IDS',
        'MIDI_MAX',
        'MIDI_MIN',
        'chordPitchClasses',
        'chordPitches',
        'formatNoteName',
        'formatPitchClass',
        'isMidiNote',
        'isPitchClass',
        'midiNote',
        'octaveOf',
        'parseChordQuality',
        'parseNoteName',
        'parsePitchClass',
        'pitchClassOf',
        'transpose',
        'transposePitches',
        // Time
        'CHORD_DURATION_LADDER',
        'DEFAULT_TEMPO_BPM',
        'MAX_DURATION_WHOLE_NOTES',
        'MAX_TEMPO_BPM',
        'MIN_TEMPO_BPM',
        'NOTE_DURATION_LADDER',
        'ONE',
        'TICKS_PER_WHOLE_NOTE',
        'ZERO',
        'addFractions',
        'compareFractions',
        'divideFractions',
        'duration',
        'durationLadder',
        'durationToSeconds',
        'formatFraction',
        'fraction',
        'fractionToNumber',
        'fractionsEqual',
        'isOnLadder',
        'multiplyFractions',
        'normalizeTempo',
        'parseDuration',
        'parseFraction',
        'parseTempo',
        'stepOnLadder',
        'subtractFractions',
        'sumFractions',
        'toDuration',
        'wholeNotesToSeconds',
        // Sequencer
        'CHORD_DEFAULT_OCTAVE',
        'CHORD_OCTAVE_MAX',
        'CHORD_OCTAVE_MIN',
        'MAX_TAKE_SLOTS',
        'activeSequence',
        'applyCommand',
        'chordKind',
        'chordSequencerConfig',
        'compile',
        'createInitialState',
        'createNoteKind',
        'createPlayer',
        'createRecorder',
        'createSession',
        'createStore',
        'eventAt',
        'findStep',
        'formatPartsText',
        'formatSequenceText',
        'neighbouringEvents',
        'noteKind',
        'noteSequencerConfig',
        'parsePartsText',
        'parseSequenceText',
        'quantizeNotes',
        'sequenceLabel',
        'spanAt',
        'spanOf',
      ].sort(),
    );
  });

  it('wires up into a sequencer that imports, plays and exports', () => {
    const store = core.createStore(core.chordSequencerConfig());
    const transport = testing.createFakeTransport();
    const sink = testing.createRecordingSink();
    const player = core.createPlayer({ store, transport, sinks: [sink] });
    const text = 'C maj 1/2 3; F maj 1/2 3 sus';

    store.dispatch({
      type: 'replaceSteps',
      drafts: core.parseSequenceText(text, core.chordKind).drafts,
    });
    player.play();
    transport.advance(0.25);

    expect(sink.sounding()).toEqual([48, 52, 55]);
    expect(
      core.formatSequenceText(core.activeSequence(store.getState()).steps, core.chordKind),
    ).toBe(text);
  });
});

describe('the test helpers', () => {
  it('are the fake transport and the recording sink', () => {
    expect(Object.keys(testing).sort()).toEqual(['createFakeTransport', 'createRecordingSink']);
  });
});
