/**
 * The store: the one place that holds the current sequencer state.
 *
 * Everything that edits goes through dispatch, and everything that shows or
 * plays the state subscribes, so views, the player and the recorder never talk
 * to each other directly.
 */

import { createSignal, type Unsubscribe } from '../bus/signal.ts';
import { applyCommand, createInitialState } from './commands.ts';
import type {
  Command,
  CommandOutcome,
  SequencerConfig,
  SequencerState,
  StateListener,
  Store,
} from './types.ts';

/** One step from a state to the state that replaced it. */
interface StateChange<P> {
  readonly state: SequencerState<P>;
  readonly previous: SequencerState<P>;
}

/**
 * Creates a store that starts from the given state, or from an empty document.
 *
 * Listeners hear about every change in the order the changes were made, one at
 * a time: a dispatch made from inside a listener is applied at once, but its
 * notification waits until the current one has reached every listener. If
 * listeners throw, the remaining notifications are still delivered and the
 * first error is rethrown from the dispatch that started the delivery; the
 * change itself is kept.
 */
export function createStore<P>(
  config: SequencerConfig<P>,
  initialState?: SequencerState<P>,
): Store<P> {
  let state = initialState ?? createInitialState(config);
  // The signal delivers in order and never nested, which is all the store promises.
  const changes = createSignal<StateChange<P>>();

  return {
    config,

    getState(): SequencerState<P> {
      return state;
    },

    dispatch(command: Command<P>): CommandOutcome<P> {
      const previous = state;
      const outcome = applyCommand(config, previous, command);
      if (outcome.changed) {
        state = outcome.state;
        changes.emit({ state, previous });
      }
      return outcome;
    },

    subscribe(listener: StateListener<P>): Unsubscribe {
      return changes.subscribe((change) => listener(change.state, change.previous));
    },
  };
}
