import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyCommand, createInitialState } from './commands.ts';
import { type NotePayload, noteSequencerConfig } from './kinds/note.ts';
import { createStore } from './store.ts';
import type { Command, SequencerState, Store } from './types.ts';

type State = SequencerState<NotePayload>;
type Edit = Command<NotePayload>;

const config = noteSequencerConfig();

const appendC: Edit = { type: 'appendStep', draft: { payload: { pitch: 60 } } };
const appendD: Edit = { type: 'appendStep', draft: { payload: { pitch: 62 } } };
const rejectedEdit: Edit = { type: 'removeStep', stepId: 'nope' };
const idleEdit: Edit = { type: 'selectStep', stepId: null };

/** One notification as a listener saw it. */
interface Heard {
  readonly listener: string;
  readonly state: State;
  readonly previous: State;
}

/** Subscribes a listener that writes what it hears into the log under its name. */
function listen(store: Store<NotePayload>, log: Heard[], listener: string): () => void {
  return store.subscribe((state, previous) => {
    log.push({ listener, state, previous });
  });
}

function stepCount(state: State): number {
  return state.sequences.reduce((count, sequence) => count + sequence.steps.length, 0);
}

describe('createStore', () => {
  it('starts from an empty document when no state is given', () => {
    expect(createStore(config).getState()).toEqual(createInitialState(config));
  });

  it('starts from the state it is given', () => {
    const initial = applyCommand(config, createInitialState(config), appendC).state;
    expect(createStore(config, initial).getState()).toBe(initial);
  });

  it('exposes its configuration', () => {
    expect(createStore(config).config).toBe(config);
  });
});

describe('dispatch', () => {
  it('applies the command, keeps the new state and returns the outcome', () => {
    const store = createStore(config);
    const before = store.getState();
    const outcome = store.dispatch(appendC);
    expect(outcome).toEqual(applyCommand(config, before, appendC));
    expect(store.getState()).toBe(outcome.state);
    expect(outcome.createdStepIds).toEqual(['s2']);
  });

  it('keeps the same state object and reports the error when the command is rejected', () => {
    const store = createStore(config);
    const before = store.getState();
    const outcome = store.dispatch(rejectedEdit);
    expect(outcome.error).toEqual(expect.any(String));
    expect(store.getState()).toBe(before);
  });

  it('keeps the same state object when the command changes nothing', () => {
    const store = createStore(config);
    const before = store.getState();
    expect(store.dispatch(idleEdit).changed).toBe(false);
    expect(store.getState()).toBe(before);
  });
});

describe('subscribe', () => {
  it('tells a listener the new state and the one it replaced', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    listen(store, log, 'a');
    const before = store.getState();
    const after = store.dispatch(appendC).state;
    expect(log).toEqual([{ listener: 'a', state: after, previous: before }]);
    expect(log[0]?.state).toBe(after);
    expect(log[0]?.previous).toBe(before);
  });

  it('stays silent when a command is rejected or changes nothing', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    listen(store, log, 'a');
    store.dispatch(rejectedEdit);
    store.dispatch(idleEdit);
    expect(log).toEqual([]);
  });

  it('tells every listener, in the order they subscribed', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    listen(store, log, 'a');
    listen(store, log, 'b');
    listen(store, log, 'c');
    store.dispatch(appendC);
    expect(log.map((heard) => heard.listener)).toEqual(['a', 'b', 'c']);
  });

  it('notifies once for a batch, however many commands it holds', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    listen(store, log, 'a');
    const before = store.getState();
    store.dispatch({ type: 'batch', commands: [appendC, appendD, { type: 'setTempo', bpm: 90 }] });
    expect(log).toHaveLength(1);
    expect(log[0]?.previous).toBe(before);
    expect(stepCount(store.getState())).toBe(2);
  });

  it('stops telling a listener that unsubscribed', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    const unsubscribe = listen(store, log, 'a');
    listen(store, log, 'b');
    unsubscribe();
    store.dispatch(appendC);
    expect(log.map((heard) => heard.listener)).toEqual(['b']);
  });

  it('lets a listener unsubscribe twice without harm', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    const unsubscribe = listen(store, log, 'a');
    listen(store, log, 'b');
    unsubscribe();
    unsubscribe();
    store.dispatch(appendC);
    expect(log.map((heard) => heard.listener)).toEqual(['b']);
  });

  it('treats the same function subscribed twice as two subscriptions', () => {
    const store = createStore(config);
    let calls = 0;
    const listener = (): void => {
      calls += 1;
    };
    const unsubscribeFirst = store.subscribe(listener);
    store.subscribe(listener);
    store.dispatch(appendC);
    expect(calls).toBe(2);
    unsubscribeFirst();
    store.dispatch(appendD);
    expect(calls).toBe(3);
  });
});

describe('a dispatch made from inside a listener', () => {
  it('is applied at once', () => {
    const store = createStore(config);
    let stateRightAfterInnerDispatch: State | null = null;
    let innerCreatedStepIds: readonly string[] = [];
    const unsubscribe = store.subscribe(() => {
      unsubscribe();
      const inner = store.dispatch(appendD);
      innerCreatedStepIds = inner.createdStepIds;
      stateRightAfterInnerDispatch = store.getState();
    });
    store.dispatch(appendC);
    expect(innerCreatedStepIds).toEqual(['s3']);
    expect(stateRightAfterInnerDispatch).toBe(store.getState());
    expect(stepCount(store.getState())).toBe(2);
  });

  it('is announced only after every listener has heard the current change', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    let reacted = false;
    store.subscribe((state, previous) => {
      log.push({ listener: 'a', state, previous });
      if (!reacted) {
        reacted = true;
        store.dispatch(appendD);
      }
    });
    listen(store, log, 'b');
    const initial = store.getState();
    const first = store.dispatch(appendC).state;
    const second = store.getState();
    expect(log).toEqual([
      { listener: 'a', state: first, previous: initial },
      { listener: 'b', state: first, previous: initial },
      { listener: 'a', state: second, previous: first },
      { listener: 'b', state: second, previous: first },
    ]);
  });

  it('is never announced while another announcement is still running', () => {
    const store = createStore(config);
    let running = 0;
    let deepest = 0;
    let remaining = 5;
    store.subscribe(() => {
      running += 1;
      deepest = Math.max(deepest, running);
      if (remaining > 0) {
        remaining -= 1;
        store.dispatch(appendD);
        store.dispatch({ type: 'setTempo', bpm: 60 + remaining });
      }
      running -= 1;
    });
    store.dispatch(appendC);
    expect(deepest).toBe(1);
    expect(stepCount(store.getState())).toBe(6);
  });

  it('is announced in the order the changes were made, each with the state it replaced', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    let remaining = 3;
    store.subscribe((state, previous) => {
      log.push({ listener: 'a', state, previous });
      if (remaining > 0) {
        remaining -= 1;
        store.dispatch(appendD);
      }
    });
    const initial = store.getState();
    store.dispatch(appendC);
    expect(log.map((heard) => stepCount(heard.state))).toEqual([1, 2, 3, 4]);
    expect(log[0]?.previous).toBe(initial);
    for (const [index, heard] of log.entries()) {
      expect(heard.state).toBe(log[index + 1]?.previous ?? store.getState());
    }
  });
});

describe('a listener that throws', () => {
  function failing(): never {
    throw new Error('listener failed');
  }

  it('does not keep the other listeners from hearing the change', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    store.subscribe(failing);
    listen(store, log, 'b');
    expect(() => store.dispatch(appendC)).toThrow('listener failed');
    expect(log.map((heard) => heard.listener)).toEqual(['b']);
  });

  it('does not undo the change', () => {
    const store = createStore(config);
    store.subscribe(failing);
    expect(() => store.dispatch(appendC)).toThrow('listener failed');
    expect(stepCount(store.getState())).toBe(1);
  });

  it('does not stop later changes from being announced', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    const unsubscribe = store.subscribe(failing);
    listen(store, log, 'b');
    expect(() => store.dispatch(appendC)).toThrow('listener failed');
    unsubscribe();
    store.dispatch(appendD);
    expect(log.map((heard) => stepCount(heard.state))).toEqual([1, 2]);
  });

  it('does not swallow the announcement of a change made by another listener', () => {
    const store = createStore(config);
    const log: Heard[] = [];
    let reacted = false;
    store.subscribe(() => {
      if (!reacted) {
        reacted = true;
        store.dispatch(appendD);
        failing();
      }
    });
    listen(store, log, 'b');
    expect(() => store.dispatch(appendC)).toThrow('listener failed');
    expect(log.map((heard) => stepCount(heard.state))).toEqual([1, 2]);
  });
});

describe('the notifications of a run of commands', () => {
  const anyEdit: fc.Arbitrary<Edit> = fc.oneof(
    fc.constantFrom(appendC, appendD, rejectedEdit, idleEdit),
    fc.constantFrom<Edit>({ type: 'clearSteps' }, { type: 'addSequence' }),
    fc.integer({ min: 2, max: 9 }).map((id): Edit => ({ type: 'toggleTie', stepId: `s${id}` })),
    fc.constantFrom(90, 120, Number.NaN).map((bpm): Edit => ({ type: 'setTempo', bpm })),
  );

  it('lead from the first state to the last, one per command that changed something', () => {
    fc.assert(
      fc.property(fc.array(anyEdit, { maxLength: 30 }), (edits) => {
        const store = createStore(config);
        const log: Heard[] = [];
        listen(store, log, 'a');
        const initial = store.getState();

        const outcomes = edits.map((edit) => store.dispatch(edit));

        const changes = outcomes.filter((outcome) => outcome.changed);
        expect(log.map((heard) => heard.state)).toEqual(changes.map((outcome) => outcome.state));
        const visited = [initial, ...log.map((heard) => heard.state)];
        for (const [index, heard] of log.entries()) {
          expect(heard.previous).toBe(visited[index]);
        }
        expect(store.getState()).toBe(visited[visited.length - 1]);
      }),
    );
  });
});
