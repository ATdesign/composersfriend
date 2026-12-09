import { describe, expect, it } from 'vitest';
import { highlightOfChord, highlightOfScale } from '../instruments/display.ts';
import { activeSequence } from '../sequencer/commands.ts';
import { type ChordPayload, chordKind, chordSequencerConfig } from '../sequencer/kinds/chord.ts';
import { type NotePayload, noteKind, noteSequencerConfig } from '../sequencer/kinds/note.ts';
import { createPlayer } from '../sequencer/player.ts';
import { createStore } from '../sequencer/store.ts';
import { parseSequenceText } from '../sequencer/text.ts';
import type { Player, StepId, StepKind, Store } from '../sequencer/types.ts';
import { createFakeTransport, type FakeTransport } from '../testing/fake-transport.ts';
import { keyNamed } from '../testing/names.ts';
import { createRecordingSink } from '../testing/recording-sink.ts';
import { scaleOf } from '../theory/scales.ts';
import { createInstrumentBus, type InstrumentBus } from './instrument-bus.ts';
import { showPlayhead, showSelection } from './sequencer-highlights.ts';

interface Rig<P> {
  readonly store: Store<P>;
  readonly player: Player;
  readonly transport: FakeTransport;
  readonly bus: InstrumentBus;
  readonly stepIds: readonly StepId[];
}

function createRig<P>(store: Store<P>, kind: StepKind<P>, text: string): Rig<P> {
  store.dispatch({ type: 'replaceSteps', drafts: parseSequenceText(text, kind).drafts });
  const transport = createFakeTransport();
  const player = createPlayer({ store, transport, sinks: [createRecordingSink()] });
  const stepIds = activeSequence(store.getState()).steps.map((step) => step.id);
  return { store, player, transport, bus: createInstrumentBus(), stepIds };
}

/** A chord sequencer holding the given text, with a player and a bus. */
function chordRig(text: string): Rig<ChordPayload> {
  return createRig(createStore(chordSequencerConfig()), chordKind, text);
}

function noteRig(text: string): Rig<NotePayload> {
  return createRig(createStore(noteSequencerConfig()), noteKind, text);
}

function stepAt<P>(rig: Rig<P>, index: number): StepId {
  const stepId = rig.stepIds[index];
  if (stepId === undefined) {
    throw new Error(`The rig has no step ${index}`);
  }
  return stepId;
}

function shownRoot(bus: InstrumentBus): number | null {
  return bus.highlights.shown()?.highlight.root ?? null;
}

const C_MAJOR = highlightOfChord(0, 'maj');
const F_MAJOR = highlightOfChord(5, 'maj');
const G_MAJOR = highlightOfChord(7, 'maj');
const PROGRESSION = 'C maj 1/2 3; F maj 1/2 3; G maj 1/2 3';

describe('showSelection', () => {
  it('shows nothing while no step is selected', () => {
    const rig = chordRig(PROGRESSION);

    showSelection(rig.store, rig.bus.highlights, 'selection');

    expect(rig.bus.highlights.get('selection')).toBeNull();
  });

  it('shows the chord of the step that is selected', () => {
    const rig = chordRig(PROGRESSION);
    showSelection(rig.store, rig.bus.highlights, 'selection');

    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 1) });

    expect(rig.bus.highlights.get('selection')).toEqual(F_MAJOR);
  });

  it('takes over a selection that is there when it starts', () => {
    const rig = chordRig(PROGRESSION);
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 2) });

    showSelection(rig.store, rig.bus.highlights, 'selection');

    expect(rig.bus.highlights.get('selection')).toEqual(G_MAJOR);
  });

  it('follows the selection from step to step and to nothing', () => {
    const rig = chordRig(PROGRESSION);
    showSelection(rig.store, rig.bus.highlights, 'selection');

    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 0) });
    expect(shownRoot(rig.bus)).toBe(0);
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 2) });
    expect(shownRoot(rig.bus)).toBe(7);
    rig.store.dispatch({ type: 'selectStep', stepId: null });
    expect(shownRoot(rig.bus)).toBeNull();
  });

  it('follows the chord builder changing the selected step', () => {
    const rig = chordRig(PROGRESSION);
    showSelection(rig.store, rig.bus.highlights, 'selection');
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 0) });

    rig.store.dispatch({
      type: 'setPayload',
      stepId: stepAt(rig, 0),
      payload: { root: 9, quality: 'min', octave: 3 },
    });

    expect(rig.bus.highlights.get('selection')).toEqual(highlightOfChord(9, 'min'));
  });

  it('shows nothing for a rest, and nothing once the selected step is removed', () => {
    const rig = chordRig(PROGRESSION);
    showSelection(rig.store, rig.bus.highlights, 'selection');
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 0) });

    rig.store.dispatch({ type: 'setRest', stepId: stepAt(rig, 0), rest: true });
    expect(rig.bus.highlights.get('selection')).toBeNull();

    rig.store.dispatch({ type: 'setRest', stepId: stepAt(rig, 0), rest: false });
    expect(rig.bus.highlights.get('selection')).toEqual(C_MAJOR);

    rig.store.dispatch({ type: 'selectStep', stepId: null });
    expect(rig.bus.highlights.get('selection')).toBeNull();
  });

  it('shows whatever the store has selected after the selected step is removed', () => {
    const rig = chordRig(PROGRESSION);
    showSelection(rig.store, rig.bus.highlights, 'selection');
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 0) });

    rig.store.dispatch({ type: 'removeStep', stepId: stepAt(rig, 0) });

    const { selectedStepId } = rig.store.getState();
    const selected = activeSequence(rig.store.getState()).steps.find(
      (step) => step.id === selectedStepId,
    );
    expect(rig.bus.highlights.get('selection')?.root ?? null).toBe(selected?.payload.root ?? null);
    expect(rig.bus.highlights.get('selection')).not.toEqual(C_MAJOR);
  });

  it('shows a single note as a highlight of one pitch class', () => {
    const rig = noteRig('A4 1/4; C5 1/4');
    showSelection(rig.store, rig.bus.highlights, 'selection');

    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 0) });

    expect(rig.bus.highlights.get('selection')).toEqual({ pitchClasses: [9], root: 9 });
  });

  it('stops following and empties its layer when it is told to stop', () => {
    const rig = chordRig(PROGRESSION);
    const stop = showSelection(rig.store, rig.bus.highlights, 'selection');
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 1) });

    stop();
    expect(rig.bus.highlights.get('selection')).toBeNull();

    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 2) });
    expect(rig.bus.highlights.get('selection')).toBeNull();
  });
});

describe('showPlayhead', () => {
  it('shows nothing while stopped', () => {
    const rig = chordRig(PROGRESSION);

    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');

    expect(rig.bus.highlights.get('playhead')).toBeNull();
  });

  it('shows each chord as the playhead reaches it', () => {
    const rig = chordRig(PROGRESSION);
    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');
    const roots: (number | null)[] = [];

    rig.player.play();
    for (let step = 0; step < 4; step += 1) {
      rig.transport.advance(0.25);
      roots.push(rig.bus.highlights.get('playhead')?.root ?? null);
      rig.transport.advance(0.25);
    }

    // Round the loop and back to the first chord.
    expect(roots).toEqual([0, 5, 7, 0]);
  });

  it('shows nothing once playback stops', () => {
    const rig = chordRig(PROGRESSION);
    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');
    rig.player.play();
    rig.transport.advance(0.25);

    rig.player.stop();

    expect(rig.bus.highlights.get('playhead')).toBeNull();
  });

  it('takes over playback that is running when it starts', () => {
    const rig = chordRig(PROGRESSION);
    rig.player.play();
    rig.transport.advance(0.75);

    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');

    expect(rig.bus.highlights.get('playhead')).toEqual(F_MAJOR);
  });

  it('shows nothing during a rest, and the notes of a tied step while it lasts', () => {
    const rig = chordRig('C maj 1/2 3; C maj 1/2 3 sus; F maj 1/2 3 rest');
    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');
    rig.player.play();

    rig.transport.advance(0.25);
    expect(rig.bus.highlights.get('playhead')).toEqual(C_MAJOR);
    rig.transport.advance(0.5);
    expect(rig.bus.highlights.get('playhead')).toEqual(C_MAJOR);
    rig.transport.advance(0.5);
    expect(rig.bus.highlights.get('playhead')).toBeNull();
  });

  it('follows an edit of the chord that is playing', () => {
    const rig = chordRig(PROGRESSION);
    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');
    rig.player.play();
    rig.transport.advance(0.25);

    rig.store.dispatch({
      type: 'setPayload',
      stepId: stepAt(rig, 0),
      payload: { root: 9, quality: 'min', octave: 3 },
    });

    expect(rig.bus.highlights.get('playhead')).toEqual(highlightOfChord(9, 'min'));
  });

  it('shows nothing for a playhead on a step the store does not hold', () => {
    const rig = chordRig(PROGRESSION);
    // A player of another make, reporting a step that was removed a moment ago.
    const elsewhere: Player = {
      ...rig.player,
      getState: () => ({
        status: 'playing',
        sequenceId: 'q1',
        playheadStepId: 'gone',
        eventIndex: 0,
      }),
    };

    showPlayhead(rig.store, elsewhere, rig.bus.highlights, 'playhead');

    expect(rig.bus.highlights.get('playhead')).toBeNull();
  });

  it('shows nothing between the start of playback and the first step', () => {
    const rig = chordRig(PROGRESSION);
    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');

    rig.player.play();

    expect(rig.player.getState()).toMatchObject({ status: 'playing', playheadStepId: null });
    expect(rig.bus.highlights.get('playhead')).toBeNull();
  });

  it('stops following and empties its layer when it is told to stop', () => {
    const rig = chordRig(PROGRESSION);
    const stop = showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');
    rig.player.play();
    rig.transport.advance(0.25);

    stop();
    expect(rig.bus.highlights.get('playhead')).toBeNull();

    rig.transport.advance(0.5);
    expect(rig.bus.highlights.get('playhead')).toBeNull();
  });
});

describe('scale, selection and playback together, where the old page blanked the instruments', () => {
  function fullRig(): Rig<ChordPayload> {
    const rig = chordRig(PROGRESSION);
    const key = keyNamed('C major');
    const scale = scaleOf(key.tonic, key.mode);
    rig.bus.key.set(key);
    rig.bus.highlights.set('scale', scale === null ? null : highlightOfScale(scale));
    showSelection(rig.store, rig.bus.highlights, 'selection');
    showPlayhead(rig.store, rig.player, rig.bus.highlights, 'playhead');
    return rig;
  }

  it('shows the scale until something lies above it', () => {
    const rig = fullRig();
    expect(rig.bus.highlights.shown()?.layer).toBe('scale');
    expect(rig.bus.display.get().highlight?.pitchClasses).toEqual([0, 2, 4, 5, 7, 9, 11]);
  });

  it('brings the scale back when a chord card is deselected', () => {
    const rig = fullRig();
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 1) });
    expect(rig.bus.highlights.shown()).toEqual({ layer: 'selection', highlight: F_MAJOR });

    rig.store.dispatch({ type: 'selectStep', stepId: null });

    expect(rig.bus.highlights.shown()?.layer).toBe('scale');
  });

  it('brings the scale back when playback stops', () => {
    const rig = fullRig();
    rig.player.play();
    rig.transport.advance(0.25);
    expect(rig.bus.highlights.shown()).toEqual({ layer: 'playhead', highlight: C_MAJOR });

    rig.player.stop();

    expect(rig.bus.highlights.shown()?.layer).toBe('scale');
  });

  it('shows what is playing above the selected card, and the card again after the stop', () => {
    const rig = fullRig();
    rig.store.dispatch({ type: 'selectStep', stepId: stepAt(rig, 2) });

    rig.player.play();
    rig.transport.advance(0.25);
    // Playback starts at the selected step and never moves the selection.
    expect(rig.bus.highlights.shown()?.layer).toBe('playhead');
    rig.transport.advance(0.5);
    expect(rig.bus.highlights.shown()).toEqual({ layer: 'playhead', highlight: C_MAJOR });

    rig.player.stop();
    expect(rig.bus.highlights.shown()).toEqual({ layer: 'selection', highlight: G_MAJOR });
  });

  it('leaves the chord builder showing when the scale is switched off', () => {
    const rig = fullRig();
    rig.bus.highlights.set('builder', highlightOfChord(2, 'min'));

    rig.bus.key.set(null);
    rig.bus.highlights.set('scale', null);

    expect(rig.bus.highlights.shown()?.layer).toBe('builder');
  });
});
