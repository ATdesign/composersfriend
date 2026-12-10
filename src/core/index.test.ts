import { describe, expect, it } from 'vitest';
import * as core from './index.ts';
import * as testing from './testing/index.ts';

describe('the public surface of the core', () => {
  it('offers exactly these functions and constants', () => {
    expect(Object.keys(core).sort()).toEqual(
      [
        // Bus signalling
        'INSTRUMENT_LAYERS',
        'createHighlightLayers',
        'createInstrumentBus',
        'createPickSet',
        'createSignal',
        'createValue',
        'showPlayhead',
        'showSelection',
        // Instruments
        'DEFAULT_BLACK_KEY_WIDTH',
        'DEFAULT_FRET_COUNT',
        'createFretboard',
        'fretInlay',
        'fretRange',
        'fretboardMarkers',
        'fullFretRange',
        'highlightOf',
        'highlightOfChord',
        'highlightOfPitches',
        'highlightOfScale',
        'isBlackKey',
        'keyboardLayout',
        'keyboardMarkers',
        'keyboardPitches',
        'noteMarker',
        'parseKeyboardRange',
        'pitchAt',
        'positionsOf',
        'sameHighlight',
        // Pitch
        'CHORD_QUALITIES',
        'CHORD_QUALITY_IDS',
        'MIDI_MAX',
        'MIDI_MIN',
        'NOTE_LETTERS',
        'chordPitchClasses',
        'chordPitches',
        'flat',
        'formatNoteName',
        'formatPitchClass',
        'formatSpelledNote',
        'formatSpelledPitch',
        'isMidiNote',
        'isPitchClass',
        'midiNote',
        'midiNoteOfSpelled',
        'natural',
        'octaveOf',
        'parseChordQuality',
        'parseNoteName',
        'parsePitchClass',
        'parseSpelledNote',
        'parseSpelledPitch',
        'pitchClassOf',
        'pitchClassOfSpelled',
        'sameSpelling',
        'semitonesOfSpelled',
        'sharp',
        'spellPitchClass',
        'transpose',
        'transposePitches',
        // Theory
        'CIRCLE_OF_FIFTHS',
        'TUNING_PRESETS',
        'chordNotes',
        'createKey',
        'diatonicChords',
        'findScaleType',
        'formatChordName',
        'formatKey',
        'formatTuning',
        'keyOnPitchClass',
        'keyScale',
        'keySignature',
        'keySpelling',
        'parseKey',
        'parseTuning',
        'relativeKey',
        'sameKey',
        'scaleOf',
        'scalePitchClasses',
        'scaleTypes',
        'spellNoteIn',
        'spellPitchClassIn',
        'styleSpelling',
        'transposeKey',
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
        // Fingering charts
        'ALTO_SAXOPHONE',
        'CONCERT_FLUTE',
        'FINGERING_CHARTS',
        'fingeringChartNamed',
        'fingeringOf',
        'fingeringRange',
        'soundingPitch',
        'writtenPitch',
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
        'createLookAheadTransport',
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

  it('wires a whole page without a view: key, sequencer, bus and two instruments', () => {
    const store = core.createStore(core.chordSequencerConfig());
    const transport = testing.createFakeTransport();
    const player = core.createPlayer({ store, transport, sinks: [testing.createRecordingSink()] });
    const bus = core.createInstrumentBus();
    core.showSelection(store, bus.highlights, 'selection');
    core.showPlayhead(store, player, bus.highlights, 'playhead');
    const tuning = core.parseTuning('E2A2D3G3B3E4');
    const range = core.parseKeyboardRange('C2-C4');
    if (!tuning.ok || !range.ok) {
      throw new Error('the tuning and the range of this test are readable');
    }
    const guitar = core.createFretboard(tuning.value, 3);
    const namesOnLowString = (): string =>
      core
        .fretboardMarkers(guitar, bus.display.get())
        .filter((marker) => marker.string === 0)
        .map((marker) => core.formatSpelledPitch(marker.name))
        .join(' ');

    bus.key.set(testing.keyNamed('Ab major'));
    store.dispatch({
      type: 'replaceSteps',
      drafts: core.parseSequenceText('Ab maj 1/2 3; Db maj 1/2 3', core.chordKind).drafts,
    });
    player.play();
    transport.advance(0.25);

    // The fretboard writes the key's flats, and both instruments light up the chord that plays.
    expect(namesOnLowString()).toBe('E F Gb G');
    const litKeys = core
      .keyboardMarkers(range.value, bus.display.get())
      .filter((marker) => marker.highlight !== null)
      .map((marker) => core.formatSpelledPitch(marker.name));
    expect([...new Set(litKeys)].sort()).toEqual(['Ab', 'C', 'Eb']);

    // Once nothing plays, the scale of the key shows again from beneath.
    player.stop();
    expect(bus.display.get().highlight).toEqual({
      pitchClasses: [8, 10, 0, 1, 3, 5, 7],
      root: 8,
    });
  });

  it('wires theory into the sequencer: the chords of a key, as the key writes them, are read as chords', () => {
    const key = core.parseKey('Bb major');
    const chords = key === null ? [] : core.diatonicChords(key);
    const text = chords
      .map((chord) => `${core.formatChordName(chord.root, chord.quality)} 1/2 3`)
      .join('; ');

    const parsed = core.parseSequenceText(text, core.chordKind);

    expect(text).toContain('Bb maj 1/2 3; C min 1/2 3; D min 1/2 3; Eb maj 1/2 3');
    expect(parsed.issues).toEqual([]);
    expect(parsed.drafts.map((draft) => draft.payload.root)).toEqual([10, 0, 2, 3, 5, 7, 9]);
    expect(parsed.drafts.map((draft) => draft.payload.quality)).toEqual(
      chords.map((chord) => chord.quality),
    );
  });
});

describe('the test helpers', () => {
  it('are the fake transport and the recording sink', () => {
    expect(Object.keys(testing).sort()).toEqual([
      'createFakeTransport',
      'createRecordingSink',
      'keyNamed',
      'pitchNamed',
    ]);
  });
});
