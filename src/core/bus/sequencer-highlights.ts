/**
 * Puts what the sequencer has selected, and what it is playing, on highlight
 * layers.
 *
 * The sequencer knows nothing of instruments, and the instruments nothing of
 * the sequencer. These two functions stand between them: each watches one
 * side and keeps one layer up to date.
 */

import { type Highlight, highlightOfPitches } from '../instruments/display.ts';
import { findStep } from '../sequencer/commands.ts';
import type { Player, SequencerState, Step, StepId, Store } from '../sequencer/types.ts';
import type { HighlightLayers } from './highlight-layers.ts';
import type { Unsubscribe } from './signal.ts';

/** What a step lights up: its notes, or nothing for a rest and for no step at all. */
function highlightOfStep<P>(store: Store<P>, step: Step<P> | null): Highlight | null {
  return step === null || step.rest
    ? null
    : highlightOfPitches(store.config.kind.pitches(step.payload));
}

/** A step of any sequence, wherever it is; null when no sequence holds it. */
function stepAnywhere<P>(state: SequencerState<P>, stepId: StepId): Step<P> | null {
  return (
    state.sequences.flatMap((sequence) => sequence.steps).find((step) => step.id === stepId) ?? null
  );
}

/**
 * Keeps a layer showing the step that is selected in the store: the chord or
 * note the user clicked. Returns the function that stops this and empties the
 * layer.
 */
export function showSelection<P, Layer extends string>(
  store: Store<P>,
  layers: HighlightLayers<Layer>,
  layer: Layer,
): Unsubscribe {
  function refresh(): void {
    const state = store.getState();
    const selected = state.selectedStepId === null ? null : findStep(state, state.selectedStepId);
    layers.set(layer, highlightOfStep(store, selected));
  }

  refresh();
  const stopWatching = store.subscribe(refresh);
  return () => {
    stopWatching();
    layers.set(layer, null);
  };
}

/**
 * Keeps a layer showing the step under the playhead while the player plays,
 * and empty while it is stopped or on a rest. The step alone is shown, as its
 * card is highlighted: a step tied to the one before shows the same notes.
 * Returns the function that stops this and empties the layer.
 */
export function showPlayhead<P, Layer extends string>(
  store: Store<P>,
  player: Player,
  layers: HighlightLayers<Layer>,
  layer: Layer,
): Unsubscribe {
  function refresh(): void {
    const playing = player.getState();
    const stepId = playing.status === 'playing' ? playing.playheadStepId : null;
    const step = stepId === null ? null : stepAnywhere(store.getState(), stepId);
    layers.set(layer, highlightOfStep(store, step));
  }

  refresh();
  const stopWatching = player.subscribe(refresh);
  return () => {
    stopWatching();
    layers.set(layer, null);
  };
}
