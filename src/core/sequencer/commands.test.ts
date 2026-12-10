import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TEMPO_BPM,
  duration,
  durationLadder,
  MAX_TEMPO_BPM,
  MIN_TEMPO_BPM,
} from '../time/duration.ts';
import {
  activeSequence,
  applyCommand,
  createInitialState,
  findStep,
  sequenceLabel,
} from './commands.ts';
import type {
  Command,
  CommandOutcome,
  SequencerConfig,
  SequencerState,
  Step,
  StepDraft,
  StepId,
  StepKind,
} from './types.ts';

// ---------------------------------------------------------------------------
// Fixtures: steps are single letters, so a sequence reads as a word ("ABCD").
// ---------------------------------------------------------------------------

type State = SequencerState<string>;
type Edit = Command<string>;

const letterKind: StepKind<string> = {
  id: 'letter',
  pitches: () => [],
  equals: (a, b) => a === b,
  label: (payload) => payload,
  defaultPayload: '-',
  textCodec: {
    parseEntry: () => ({ ok: false, message: 'letters have no text form' }),
    formatEntry: (step) => step.payload,
  },
};

const config: SequencerConfig<string> = {
  kind: letterKind,
  ladder: durationLadder(['1/8', '1/4', '1/2', '1']),
  defaultDuration: duration(1, 4),
  stickyDuration: false,
};

const stickyConfig: SequencerConfig<string> = { ...config, stickyDuration: true };

/** A kind that takes capital letters only, to see the store turn other payloads down. */
const capitalsConfig: SequencerConfig<string> = {
  ...config,
  kind: { ...letterKind, isValid: (payload) => payload === payload.toUpperCase() },
};

const INVALID_DURATIONS = [
  { num: 0, den: 4 },
  { num: -1, den: 4 },
  { num: 1, den: -4 },
  { num: 1, den: 0 },
  { num: 0.5, den: 4 },
  { num: 1, den: 2.5 },
  { num: Number.NaN, den: 4 },
  { num: 1, den: Number.POSITIVE_INFINITY },
  { num: 2 ** 53, den: 1 },
  // Not a whole number of ticks, and longer than the longest duration.
  { num: 1, den: 11 },
  { num: 1, den: 100_000_007 },
  { num: 257, den: 1 },
];

function append(payload: string, rest: Omit<StepDraft<string>, 'payload'> = {}): Edit {
  return { type: 'appendStep', draft: { payload, ...rest } };
}

/** Applies a command that must be accepted and must change the state. */
function accept(state: State, command: Edit, usedConfig = config): CommandOutcome<string> {
  const outcome = applyCommand(usedConfig, state, command);
  expect(outcome.error).toBeNull();
  expect(outcome.changed).toBe(true);
  expect(outcome.state).not.toBe(state);
  return outcome;
}

/** The state after a run of commands that must all be accepted. */
function stateAfter(start: State, commands: readonly Edit[], usedConfig = config): State {
  return commands.reduce((state, command) => accept(state, command, usedConfig).state, start);
}

/** A state whose active sequence holds one step per letter of the word. */
function stateWith(word: string, usedConfig = config): State {
  const appends = [...word].map((letter) => append(letter));
  return stateAfter(createInitialState(usedConfig), appends, usedConfig);
}

function expectRejected(state: State, command: Edit, usedConfig = config): string {
  const outcome = applyCommand(usedConfig, state, command);
  expect(outcome.state).toBe(state);
  expect(outcome.changed).toBe(false);
  expect(outcome.createdStepIds).toEqual([]);
  expect(outcome.error).toEqual(expect.any(String));
  return outcome.error ?? '';
}

function expectNoChange(state: State, command: Edit, usedConfig = config): void {
  const outcome = applyCommand(usedConfig, state, command);
  expect(outcome.state).toBe(state);
  expect(outcome).toEqual({ state, changed: false, error: null, createdStepIds: [] });
}

function word(state: State): string {
  return activeSequence(state)
    .steps.map((step) => step.payload)
    .join('');
}

function stepOf(state: State, letter: string): Step<string> {
  const step = activeSequence(state).steps.find((candidate) => candidate.payload === letter);
  if (step === undefined) {
    throw new Error(`The active sequence has no step "${letter}"`);
  }
  return step;
}

function idOf(state: State, letter: string): StepId {
  return stepOf(state, letter).id;
}

function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`There is no item ${index}`);
  }
  return item;
}

// ---------------------------------------------------------------------------

describe('createInitialState', () => {
  it('starts with one empty, active sequence without a name and nothing selected', () => {
    expect(createInitialState(config)).toEqual({
      sequences: [{ id: 'q1', name: null, steps: [] }],
      activeSequenceId: 'q1',
      selectedStepId: null,
      tempoBpm: DEFAULT_TEMPO_BPM,
      nextDuration: { num: 1, den: 4 },
      nextId: 2,
    });
  });

  it('takes the length of the next step from the configuration', () => {
    const halfNotes = { ...config, defaultDuration: duration(1, 2) };
    expect(createInitialState(halfNotes).nextDuration).toEqual({ num: 1, den: 2 });
  });

  it('takes the tempo it is given, clamped to the supported range', () => {
    expect(createInitialState(config, { tempoBpm: 92.5 }).tempoBpm).toBe(92.5);
    expect(createInitialState(config, { tempoBpm: 9000 }).tempoBpm).toBe(MAX_TEMPO_BPM);
    expect(createInitialState(config, { tempoBpm: 1 }).tempoBpm).toBe(MIN_TEMPO_BPM);
  });

  it('falls back to the default tempo when the given one is not a number', () => {
    expect(createInitialState(config, { tempoBpm: Number.NaN }).tempoBpm).toBe(DEFAULT_TEMPO_BPM);
  });
});

describe('activeSequence and findStep', () => {
  it('give the sequence that is active', () => {
    const state = stateAfter(stateWith('AB'), [{ type: 'addSequence', name: 'verse' }]);
    expect(activeSequence(state).name).toBe('verse');
  });

  it('find a step of the active sequence by id', () => {
    const state = stateWith('AB');
    expect(findStep(state, idOf(state, 'B'))).toBe(stepOf(state, 'B'));
  });

  it('find nothing for an unknown id', () => {
    expect(findStep(stateWith('AB'), 'nope')).toBeNull();
  });

  it('find nothing for a step of a sequence that is not active', () => {
    const first = stateWith('AB');
    const second = stateAfter(first, [{ type: 'addSequence' }]);
    expect(findStep(second, idOf(first, 'A'))).toBeNull();
  });

  it('throw a RangeError for a state whose active sequence does not exist', () => {
    const broken = { ...createInitialState(config), activeSequenceId: 'q99' };
    expect(() => activeSequence(broken)).toThrow(RangeError);
  });
});

describe('sequenceLabel', () => {
  function labelsOf(state: State): string[] {
    return state.sequences.map(sequenceLabel);
  }

  it('is the position of a part without a name, counted from 1', () => {
    const state = stateAfter(createInitialState(config), [
      { type: 'addSequence' },
      { type: 'addSequence' },
    ]);
    expect(labelsOf(state)).toEqual(['1', '2', '3']);
  });

  it('is the name of a part that has one', () => {
    const state = stateAfter(createInitialState(config), [
      { type: 'addSequence', name: 'verse' },
      { type: 'addSequence' },
    ]);
    expect(labelsOf(state)).toEqual(['1', 'verse', '3']);
  });

  it('never repeats a number after a part was removed and another added', () => {
    const three = stateAfter(createInitialState(config), [
      { type: 'addSequence' },
      { type: 'addSequence' },
    ]);
    const state = stateAfter(three, [
      { type: 'removeSequence', sequenceId: nth(three.sequences, 1).id },
      { type: 'addSequence' },
    ]);
    // With stored default names this read 1, 3, 3.
    expect(labelsOf(state)).toEqual(['1', '2', '3']);
  });

  it('goes back to the position when the name is taken away', () => {
    const named = stateAfter(createInitialState(config), [
      { type: 'renameSequence', sequenceId: 'q1', name: 'intro' },
    ]);
    const unnamed = stateAfter(named, [{ type: 'renameSequence', sequenceId: 'q1', name: '' }]);
    expect(labelsOf(named)).toEqual(['intro']);
    expect(labelsOf(unnamed)).toEqual(['1']);
  });
});

describe('ids', () => {
  it('number steps "s<n>" and sequences "q<n>" from one counter', () => {
    const state = stateAfter(createInitialState(config), [
      append('A'),
      { type: 'addSequence' },
      append('B'),
    ]);
    expect(state.sequences.map((sequence) => sequence.id)).toEqual(['q1', 'q3']);
    expect(state.sequences.flatMap((sequence) => sequence.steps.map((step) => step.id))).toEqual([
      's2',
      's4',
    ]);
  });

  it('advance the counter by one for every id handed out', () => {
    const state = stateWith('ABC');
    expect(state.nextId).toBe(5);
    const duplicated = accept(state, { type: 'duplicateSequence' }).state;
    expect(duplicated.nextId).toBe(9);
  });

  it('never reuse the id of a removed step', () => {
    const state = stateWith('AB');
    const removedId = idOf(state, 'B');
    const next = stateAfter(state, [{ type: 'removeStep', stepId: removedId }, append('C')]);
    expect(idOf(next, 'C')).not.toBe(removedId);
  });
});

describe('appendStep', () => {
  it('adds the step at the end and reports its id', () => {
    const state = stateWith('AB');
    const outcome = accept(state, append('C'));
    expect(word(outcome.state)).toBe('ABC');
    expect(outcome.createdStepIds).toEqual([idOf(outcome.state, 'C')]);
  });

  it('fills the gaps of the draft: the next length, no tie, no rest', () => {
    const state = accept(createInitialState(config), append('A')).state;
    expect(stepOf(state, 'A')).toEqual({
      id: 's2',
      payload: 'A',
      duration: { num: 1, den: 4 },
      tie: false,
      rest: false,
    });
  });

  it('keeps the length, tie and rest that the draft gives', () => {
    const draft = { duration: duration(1, 3), tie: true, rest: true };
    const state = accept(createInitialState(config), append('A', draft)).state;
    expect(stepOf(state, 'A')).toMatchObject(draft);
  });

  it('stores the length in lowest terms', () => {
    const state = accept(createInitialState(config), append('A', { duration: { num: 2, den: 8 } }));
    expect(stepOf(state.state, 'A').duration).toEqual({ num: 1, den: 4 });
  });

  it('rejects a draft whose length is not a positive fraction of safe integers', () => {
    const state = stateWith('A');
    for (const invalid of INVALID_DURATIONS) {
      expectRejected(state, append('B', { duration: invalid }));
    }
  });

  it('leaves the selection where it is', () => {
    const state = stateWith('AB');
    const selected = accept(state, { type: 'selectStep', stepId: idOf(state, 'A') }).state;
    expect(accept(selected, append('C')).state.selectedStepId).toBe(idOf(state, 'A'));
  });

  it('adds to the active sequence only', () => {
    const first = stateWith('AB');
    const second = stateAfter(first, [{ type: 'addSequence' }, append('C')]);
    expect(word(second)).toBe('C');
    expect(nth(second.sequences, 0)).toBe(nth(first.sequences, 0));
  });
});

describe('insertStep', () => {
  it('inserts right after the given step', () => {
    const state = stateWith('ABC');
    const outcome = accept(state, {
      type: 'insertStep',
      draft: { payload: 'X' },
      afterStepId: idOf(state, 'A'),
    });
    expect(word(outcome.state)).toBe('AXBC');
    expect(outcome.createdStepIds).toEqual([idOf(outcome.state, 'X')]);
  });

  it('inserts after the last step', () => {
    const state = stateWith('ABC');
    const command: Edit = {
      type: 'insertStep',
      draft: { payload: 'X' },
      afterStepId: idOf(state, 'C'),
    };
    expect(word(accept(state, command).state)).toBe('ABCX');
  });

  it('inserts at the very start when no step is given', () => {
    const state = stateWith('ABC');
    const command: Edit = { type: 'insertStep', draft: { payload: 'X' }, afterStepId: null };
    expect(word(accept(state, command).state)).toBe('XABC');
  });

  it('inserts into an empty sequence', () => {
    const command: Edit = { type: 'insertStep', draft: { payload: 'X' }, afterStepId: null };
    expect(word(accept(createInitialState(config), command).state)).toBe('X');
  });

  it('rejects an unknown step to insert after', () => {
    expectRejected(stateWith('ABC'), {
      type: 'insertStep',
      draft: { payload: 'X' },
      afterStepId: 'nope',
    });
  });

  it('rejects a draft with an invalid length', () => {
    const draft = { payload: 'X', duration: { num: 0, den: 1 } };
    expectRejected(stateWith('ABC'), { type: 'insertStep', draft, afterStepId: null });
  });
});

describe('removeStep', () => {
  it('removes the step and keeps the others in order', () => {
    const state = stateWith('ABC');
    const outcome = accept(state, { type: 'removeStep', stepId: idOf(state, 'B') });
    expect(word(outcome.state)).toBe('AC');
    expect(outcome.createdStepIds).toEqual([]);
  });

  it('clears the selection when the selected step is removed', () => {
    const state = stateWith('ABC');
    const stepId = idOf(state, 'B');
    const next = stateAfter(state, [
      { type: 'selectStep', stepId },
      { type: 'removeStep', stepId },
    ]);
    expect(next.selectedStepId).toBeNull();
  });

  it('keeps the selection when another step is removed', () => {
    const state = stateWith('ABC');
    const next = stateAfter(state, [
      { type: 'selectStep', stepId: idOf(state, 'A') },
      { type: 'removeStep', stepId: idOf(state, 'B') },
    ]);
    expect(next.selectedStepId).toBe(idOf(state, 'A'));
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('ABC'), { type: 'removeStep', stepId: 'nope' });
  });

  it('rejects a step of a sequence that is not active', () => {
    const first = stateWith('ABC');
    const second = stateAfter(first, [{ type: 'addSequence' }]);
    expectRejected(second, { type: 'removeStep', stepId: idOf(first, 'A') });
  });
});

describe('moveStep', () => {
  it('moves a step forwards so that it ends up at the given index', () => {
    const state = stateWith('ABCD');
    const moved = accept(state, { type: 'moveStep', stepId: idOf(state, 'A'), toIndex: 2 });
    expect(word(moved.state)).toBe('BCAD');
  });

  it('moves a step backwards so that it ends up at the given index', () => {
    const state = stateWith('ABCD');
    const moved = accept(state, { type: 'moveStep', stepId: idOf(state, 'D'), toIndex: 1 });
    expect(word(moved.state)).toBe('ADBC');
  });

  it('clamps an index before the start to the first place', () => {
    const state = stateWith('ABCD');
    const moved = accept(state, { type: 'moveStep', stepId: idOf(state, 'C'), toIndex: -7 });
    expect(word(moved.state)).toBe('CABD');
  });

  it('clamps an index past the end to the last place', () => {
    const state = stateWith('ABCD');
    const moved = accept(state, { type: 'moveStep', stepId: idOf(state, 'B'), toIndex: 99 });
    expect(word(moved.state)).toBe('ACDB');
  });

  it('changes nothing when the step already has that index', () => {
    const state = stateWith('ABCD');
    expectNoChange(state, { type: 'moveStep', stepId: idOf(state, 'B'), toIndex: 1 });
  });

  it('changes nothing when the clamped index is where the step already is', () => {
    const state = stateWith('ABCD');
    expectNoChange(state, { type: 'moveStep', stepId: idOf(state, 'D'), toIndex: 99 });
    expectNoChange(state, { type: 'moveStep', stepId: idOf(state, 'A'), toIndex: -1 });
  });

  it('rejects an index that is not an integer', () => {
    const state = stateWith('ABCD');
    for (const toIndex of [1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expectRejected(state, { type: 'moveStep', stepId: idOf(state, 'A'), toIndex });
    }
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('ABCD'), { type: 'moveStep', stepId: 'nope', toIndex: 0 });
  });

  it('moves the very same step objects, flags and selection included', () => {
    const start = stateWith('AB');
    const state = stateAfter(start, [
      { type: 'setTie', stepId: idOf(start, 'B'), tie: true },
      { type: 'selectStep', stepId: idOf(start, 'B') },
    ]);
    const moved = accept(state, { type: 'moveStep', stepId: idOf(state, 'B'), toIndex: 0 }).state;
    expect(activeSequence(moved).steps).toEqual([stepOf(state, 'B'), stepOf(state, 'A')]);
    expect(stepOf(moved, 'B')).toBe(stepOf(state, 'B'));
    expect(stepOf(moved, 'B').tie).toBe(true);
    expect(moved.selectedStepId).toBe(idOf(state, 'B'));
  });

  it('puts the step at the clamped index and keeps the order of all the others', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.nat(),
        fc.integer({ min: -12, max: 12 }),
        (count, choice, toIndex) => {
          const state = stateWith('ABCDEFGH'.slice(0, count));
          const before = activeSequence(state).steps;
          const moving = nth(before, choice % count);
          const outcome = applyCommand(config, state, {
            type: 'moveStep',
            stepId: moving.id,
            toIndex,
          });
          const after = activeSequence(outcome.state).steps;
          const target = Math.min(Math.max(toIndex, 0), count - 1);
          expect(after[target]).toBe(moving);
          expect(after.filter((step) => step !== moving)).toEqual(
            before.filter((step) => step !== moving),
          );
        },
      ),
    );
  });
});

describe('duplicateStep', () => {
  it('puts the copy right after its source by default', () => {
    const state = stateWith('ABC');
    const outcome = accept(state, { type: 'duplicateStep', stepId: idOf(state, 'B') });
    expect(word(outcome.state)).toBe('ABBC');
    expect(outcome.createdStepIds).toEqual([nth(activeSequence(outcome.state).steps, 2).id]);
  });

  it('puts the copy right after its source when asked for "after"', () => {
    const state = stateWith('ABC');
    const command: Edit = { type: 'duplicateStep', stepId: idOf(state, 'A'), placement: 'after' };
    expect(word(accept(state, command).state)).toBe('AABC');
  });

  it('appends the copy when asked for "end"', () => {
    const state = stateWith('ABC');
    const command: Edit = { type: 'duplicateStep', stepId: idOf(state, 'A'), placement: 'end' };
    const outcome = accept(state, command);
    expect(word(outcome.state)).toBe('ABCA');
    expect(outcome.createdStepIds).toEqual([nth(activeSequence(outcome.state).steps, 3).id]);
  });

  it('copies payload, length, tie and rest under a new id', () => {
    const draft = { duration: duration(1, 3), tie: true, rest: true };
    const state = stateAfter(createInitialState(config), [append('A', draft)]);
    const copied = accept(state, { type: 'duplicateStep', stepId: idOf(state, 'A') }).state;
    const [source, copy] = activeSequence(copied).steps;
    expect(copy).toEqual({ ...source, id: 's3' });
    expect(source).toBe(stepOf(state, 'A'));
  });

  it('leaves the selection on the step that was selected', () => {
    const start = stateWith('ABC');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'B') }).state;
    const copied = accept(state, { type: 'duplicateStep', stepId: idOf(state, 'B') }).state;
    expect(copied.selectedStepId).toBe(idOf(state, 'B'));
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('ABC'), { type: 'duplicateStep', stepId: 'nope' });
  });
});

describe('setPayload', () => {
  it('gives the step a new payload and keeps everything else', () => {
    const state = stateWith('ABC');
    const next = accept(state, { type: 'setPayload', stepId: idOf(state, 'B'), payload: 'X' });
    expect(word(next.state)).toBe('AXC');
    expect(stepOf(next.state, 'X')).toEqual({ ...stepOf(state, 'B'), payload: 'X' });
  });

  it('changes nothing when the kind calls the new payload the same thing', () => {
    const state = stateWith('ABC');
    expectNoChange(state, { type: 'setPayload', stepId: idOf(state, 'B'), payload: 'B' });
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('ABC'), { type: 'setPayload', stepId: 'nope', payload: 'X' });
  });

  it('rejects a payload the kind does not call valid, and names the kind', () => {
    const state = stateWith('ABC', capitalsConfig);
    const command: Edit = { type: 'setPayload', stepId: idOf(state, 'B'), payload: 'x' };

    expect(expectRejected(state, command, capitalsConfig)).toContain('letter');
    accept(state, { ...command, payload: 'X' }, capitalsConfig);
  });
});

describe('a draft with a payload the kind does not call valid', () => {
  const state = stateWith('AB', capitalsConfig);
  const commands: readonly (readonly [string, Edit])[] = [
    ['appendStep', append('x')],
    ['insertStep', { type: 'insertStep', draft: { payload: 'x' }, afterStepId: null }],
    ['replaceSteps', { type: 'replaceSteps', drafts: [{ payload: 'X' }, { payload: 'x' }] }],
    ['addSequence', { type: 'addSequence', drafts: [{ payload: 'x' }] }],
    [
      'replaceSequences',
      { type: 'replaceSequences', sequences: [{ drafts: [{ payload: 'X' }, { payload: 'x' }] }] },
    ],
  ];

  it.each(commands)('rejects %s as a whole', (_name, command) => {
    expectRejected(state, command, capitalsConfig);
  });

  it('is accepted by a kind that has no say about payloads', () => {
    expect(word(accept(stateWith('AB'), append('x')).state)).toBe('ABx');
  });
});

describe('setDuration', () => {
  it('gives the step a new length', () => {
    const state = stateWith('AB');
    const next = accept(state, {
      type: 'setDuration',
      stepId: idOf(state, 'A'),
      duration: duration(1, 3),
    });
    expect(stepOf(next.state, 'A').duration).toEqual({ num: 1, den: 3 });
    expect(stepOf(next.state, 'B')).toBe(stepOf(state, 'B'));
  });

  it('stores the length in lowest terms', () => {
    const state = stateWith('A');
    const next = accept(state, {
      type: 'setDuration',
      stepId: idOf(state, 'A'),
      duration: { num: 4, den: 8 },
    });
    expect(stepOf(next.state, 'A').duration).toEqual({ num: 1, den: 2 });
  });

  it('changes nothing when the step already has that length', () => {
    const state = stateWith('A');
    const stepId = idOf(state, 'A');
    expectNoChange(state, { type: 'setDuration', stepId, duration: duration(1, 4) });
    expectNoChange(state, { type: 'setDuration', stepId, duration: { num: 2, den: 8 } });
  });

  it('rejects a length that is not a positive fraction of safe integers', () => {
    const state = stateWith('A');
    for (const invalid of INVALID_DURATIONS) {
      expectRejected(state, { type: 'setDuration', stepId: idOf(state, 'A'), duration: invalid });
    }
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('A'), {
      type: 'setDuration',
      stepId: 'nope',
      duration: duration(1, 2),
    });
  });

  it('leaves the length of the next new step alone when lengths are not sticky', () => {
    const state = stateWith('A');
    const next = accept(state, {
      type: 'setDuration',
      stepId: idOf(state, 'A'),
      duration: duration(1, 2),
    });
    expect(next.state.nextDuration).toEqual({ num: 1, den: 4 });
  });

  it('makes the new length the length of the next new step when lengths are sticky', () => {
    const state = stateWith('A', stickyConfig);
    const command: Edit = {
      type: 'setDuration',
      stepId: idOf(state, 'A'),
      duration: duration(1, 2),
    };
    const resized = accept(state, command, stickyConfig).state;
    expect(resized.nextDuration).toEqual({ num: 1, den: 2 });
    const appended = accept(resized, append('B'), stickyConfig).state;
    expect(stepOf(appended, 'B').duration).toEqual({ num: 1, den: 2 });
  });

  it('makes a sticky length the next length even when the step already has it', () => {
    const start = stateWith('AB', stickyConfig);
    const half = duration(1, 2);
    const state = stateAfter(
      start,
      [
        { type: 'setDuration', stepId: idOf(start, 'A'), duration: half },
        { type: 'setDuration', stepId: idOf(start, 'B'), duration: duration(1, 8) },
      ],
      stickyConfig,
    );
    const again = accept(
      state,
      { type: 'setDuration', stepId: idOf(state, 'A'), duration: half },
      stickyConfig,
    ).state;
    expect(again.nextDuration).toEqual(half);
    expect(again.sequences).toBe(state.sequences);
  });

  it('changes nothing when a sticky length is already both the step length and the next length', () => {
    const state = stateWith('A', stickyConfig);
    const command: Edit = {
      type: 'setDuration',
      stepId: idOf(state, 'A'),
      duration: duration(1, 4),
    };
    expectNoChange(state, command, stickyConfig);
  });
});

describe('stepDuration', () => {
  it('moves one rung up the ladder', () => {
    const state = stateWith('A');
    const next = accept(state, { type: 'stepDuration', stepId: idOf(state, 'A'), direction: 1 });
    expect(stepOf(next.state, 'A').duration).toEqual({ num: 1, den: 2 });
  });

  it('moves one rung down the ladder', () => {
    const state = stateWith('A');
    const next = accept(state, { type: 'stepDuration', stepId: idOf(state, 'A'), direction: -1 });
    expect(stepOf(next.state, 'A').duration).toEqual({ num: 1, den: 8 });
  });

  it('stops at the longest rung', () => {
    const state = stateAfter(createInitialState(config), [append('A', { duration: duration(1) })]);
    expectNoChange(state, { type: 'stepDuration', stepId: idOf(state, 'A'), direction: 1 });
  });

  it('stops at the shortest rung', () => {
    const state = stateAfter(createInitialState(config), [
      append('A', { duration: duration(1, 8) }),
    ]);
    expectNoChange(state, { type: 'stepDuration', stepId: idOf(state, 'A'), direction: -1 });
  });

  it('moves a length that is off the ladder to its neighbour in that direction', () => {
    const state = stateAfter(createInitialState(config), [
      append('A', { duration: duration(1, 3) }),
    ]);
    const stepId = idOf(state, 'A');
    const longer = accept(state, { type: 'stepDuration', stepId, direction: 1 }).state;
    const shorter = accept(state, { type: 'stepDuration', stepId, direction: -1 }).state;
    expect(stepOf(longer, 'A').duration).toEqual({ num: 1, den: 2 });
    expect(stepOf(shorter, 'A').duration).toEqual({ num: 1, den: 4 });
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('A'), { type: 'stepDuration', stepId: 'nope', direction: 1 });
  });

  it('leaves the length of the next new step alone when lengths are not sticky', () => {
    const state = stateWith('A');
    const next = accept(state, { type: 'stepDuration', stepId: idOf(state, 'A'), direction: 1 });
    expect(next.state.nextDuration).toEqual({ num: 1, den: 4 });
  });

  it('makes the new length the length of the next new step when lengths are sticky', () => {
    const state = stateWith('A', stickyConfig);
    const command: Edit = { type: 'stepDuration', stepId: idOf(state, 'A'), direction: -1 };
    expect(accept(state, command, stickyConfig).state.nextDuration).toEqual({ num: 1, den: 8 });
  });
});

describe('setTie and toggleTie', () => {
  it('set the tie flag', () => {
    const state = stateWith('AB');
    const stepId = idOf(state, 'B');
    const tied = accept(state, { type: 'setTie', stepId, tie: true }).state;
    expect(stepOf(tied, 'B').tie).toBe(true);
    expect(stepOf(accept(tied, { type: 'setTie', stepId, tie: false }).state, 'B').tie).toBe(false);
  });

  it('change nothing when the flag already has that value', () => {
    const state = stateWith('AB');
    expectNoChange(state, { type: 'setTie', stepId: idOf(state, 'B'), tie: false });
  });

  it('flip the tie flag', () => {
    const state = stateWith('AB');
    const stepId = idOf(state, 'B');
    const once = accept(state, { type: 'toggleTie', stepId }).state;
    const twice = accept(once, { type: 'toggleTie', stepId }).state;
    expect(stepOf(once, 'B').tie).toBe(true);
    expect(stepOf(twice, 'B').tie).toBe(false);
  });

  it('accept a tie on the first step, because whether it takes effect is decided at compile time', () => {
    const state = stateWith('AB');
    const tied = accept(state, { type: 'setTie', stepId: idOf(state, 'A'), tie: true }).state;
    expect(stepOf(tied, 'A').tie).toBe(true);
  });

  it('reject an unknown step', () => {
    expectRejected(stateWith('AB'), { type: 'setTie', stepId: 'nope', tie: true });
    expectRejected(stateWith('AB'), { type: 'toggleTie', stepId: 'nope' });
  });
});

describe('setRest and toggleRest', () => {
  it('set the rest flag and keep the payload', () => {
    const state = stateWith('AB');
    const stepId = idOf(state, 'B');
    const resting = accept(state, { type: 'setRest', stepId, rest: true }).state;
    expect(stepOf(resting, 'B')).toEqual({ ...stepOf(state, 'B'), rest: true });
    expect(stepOf(accept(resting, { type: 'setRest', stepId, rest: false }).state, 'B')).toEqual(
      stepOf(state, 'B'),
    );
  });

  it('change nothing when the flag already has that value', () => {
    const state = stateWith('AB');
    expectNoChange(state, { type: 'setRest', stepId: idOf(state, 'B'), rest: false });
  });

  it('flip the rest flag', () => {
    const state = stateWith('AB');
    const stepId = idOf(state, 'A');
    const once = accept(state, { type: 'toggleRest', stepId }).state;
    const twice = accept(once, { type: 'toggleRest', stepId }).state;
    expect(stepOf(once, 'A').rest).toBe(true);
    expect(stepOf(twice, 'A').rest).toBe(false);
  });

  it('reject an unknown step', () => {
    expectRejected(stateWith('AB'), { type: 'setRest', stepId: 'nope', rest: true });
    expectRejected(stateWith('AB'), { type: 'toggleRest', stepId: 'nope' });
  });
});

describe('clearSteps', () => {
  it('removes every step of the active sequence and clears the selection', () => {
    const start = stateWith('ABC');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'B') }).state;
    const cleared = accept(state, { type: 'clearSteps' }).state;
    expect(word(cleared)).toBe('');
    expect(cleared.selectedStepId).toBeNull();
  });

  it('keeps the id and the name of the sequence', () => {
    const state = stateAfter(stateWith('ABC'), [
      { type: 'renameSequence', sequenceId: 'q1', name: 'verse' },
    ]);
    const cleared = accept(state, { type: 'clearSteps' }).state;
    expect(activeSequence(cleared)).toEqual({ id: 'q1', name: 'verse', steps: [] });
  });

  it('changes nothing when the sequence is already empty', () => {
    expectNoChange(createInitialState(config), { type: 'clearSteps' });
  });

  it('leaves the other sequences alone', () => {
    const first = stateWith('AB');
    const second = stateAfter(first, [{ type: 'addSequence' }, append('C')]);
    const cleared = accept(second, { type: 'clearSteps' }).state;
    expect(nth(cleared.sequences, 0)).toBe(nth(first.sequences, 0));
  });
});

describe('replaceSteps', () => {
  it('replaces every step of the active sequence by new steps with new ids', () => {
    const state = stateWith('AB');
    const outcome = accept(state, {
      type: 'replaceSteps',
      drafts: [{ payload: 'X' }, { payload: 'Y', duration: duration(1, 2), tie: true }],
    });
    expect(activeSequence(outcome.state).steps).toEqual([
      { id: 's4', payload: 'X', duration: { num: 1, den: 4 }, tie: false, rest: false },
      { id: 's5', payload: 'Y', duration: { num: 1, den: 2 }, tie: true, rest: false },
    ]);
    expect(outcome.createdStepIds).toEqual(['s4', 's5']);
    expect(outcome.state.nextId).toBe(6);
  });

  it('clears the selection', () => {
    const start = stateWith('AB');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    const replaced = accept(state, { type: 'replaceSteps', drafts: [{ payload: 'X' }] }).state;
    expect(replaced.selectedStepId).toBeNull();
  });

  it('rejects the whole command when one draft is invalid', () => {
    const drafts = [{ payload: 'X' }, { payload: 'Y', duration: { num: 1, den: 0 } }];
    expectRejected(stateWith('AB'), { type: 'replaceSteps', drafts });
  });

  it('empties the sequence when there are no drafts', () => {
    const emptied = accept(stateWith('AB'), { type: 'replaceSteps', drafts: [] });
    expect(word(emptied.state)).toBe('');
    expect(emptied.createdStepIds).toEqual([]);
  });

  it('changes nothing when an empty sequence is replaced by no drafts', () => {
    expectNoChange(createInitialState(config), { type: 'replaceSteps', drafts: [] });
  });
});

describe('selectStep', () => {
  it('selects a step of the active sequence', () => {
    const state = stateWith('AB');
    const selected = accept(state, { type: 'selectStep', stepId: idOf(state, 'B') }).state;
    expect(selected.selectedStepId).toBe(idOf(state, 'B'));
    expect(selected.sequences).toBe(state.sequences);
  });

  it('clears the selection when given null', () => {
    const start = stateWith('AB');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'B') }).state;
    expect(accept(state, { type: 'selectStep', stepId: null }).state.selectedStepId).toBeNull();
  });

  it('changes nothing when the step is already selected', () => {
    const start = stateWith('AB');
    const stepId = idOf(start, 'B');
    const state = accept(start, { type: 'selectStep', stepId }).state;
    expectNoChange(state, { type: 'selectStep', stepId });
  });

  it('changes nothing when nothing is selected and the selection is cleared', () => {
    expectNoChange(stateWith('AB'), { type: 'selectStep', stepId: null });
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('AB'), { type: 'selectStep', stepId: 'nope' });
  });

  it('rejects a step of a sequence that is not active', () => {
    const first = stateWith('AB');
    const second = stateAfter(first, [{ type: 'addSequence' }]);
    expectRejected(second, { type: 'selectStep', stepId: idOf(first, 'A') });
  });
});

describe('toggleSelectStep', () => {
  it('selects a step that is not selected', () => {
    const state = stateWith('AB');
    const toggled = accept(state, { type: 'toggleSelectStep', stepId: idOf(state, 'A') }).state;
    expect(toggled.selectedStepId).toBe(idOf(state, 'A'));
  });

  it('moves the selection from another step', () => {
    const start = stateWith('AB');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    const toggled = accept(state, { type: 'toggleSelectStep', stepId: idOf(state, 'B') }).state;
    expect(toggled.selectedStepId).toBe(idOf(state, 'B'));
  });

  it('clears the selection when the step is already selected', () => {
    const start = stateWith('AB');
    const stepId = idOf(start, 'A');
    const state = accept(start, { type: 'selectStep', stepId }).state;
    expect(accept(state, { type: 'toggleSelectStep', stepId }).state.selectedStepId).toBeNull();
  });

  it('rejects an unknown step', () => {
    expectRejected(stateWith('AB'), { type: 'toggleSelectStep', stepId: 'nope' });
  });
});

describe('setTempo', () => {
  it('stores the tempo', () => {
    const state = accept(createInitialState(config), { type: 'setTempo', bpm: 92.5 }).state;
    expect(state.tempoBpm).toBe(92.5);
  });

  it('clamps the tempo to the supported range', () => {
    const start = createInitialState(config);
    expect(accept(start, { type: 'setTempo', bpm: 100000 }).state.tempoBpm).toBe(MAX_TEMPO_BPM);
    expect(accept(start, { type: 'setTempo', bpm: -5 }).state.tempoBpm).toBe(MIN_TEMPO_BPM);
  });

  it('changes nothing when the tempo is the current one', () => {
    expectNoChange(createInitialState(config), { type: 'setTempo', bpm: DEFAULT_TEMPO_BPM });
  });

  it('changes nothing when the clamped tempo is the current one', () => {
    const fastest = createInitialState(config, { tempoBpm: MAX_TEMPO_BPM });
    expectNoChange(fastest, { type: 'setTempo', bpm: MAX_TEMPO_BPM + 50 });
  });

  it('rejects a tempo that is not a finite number', () => {
    const state = createInitialState(config);
    for (const bpm of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expectRejected(state, { type: 'setTempo', bpm });
    }
  });
});

describe('addSequence', () => {
  it('appends an empty sequence, makes it active and clears the selection', () => {
    const start = stateWith('AB');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    const outcome = accept(state, { type: 'addSequence' });
    expect(outcome.state.sequences).toEqual([
      nth(state.sequences, 0),
      activeSequence(outcome.state),
    ]);
    expect(activeSequence(outcome.state).steps).toEqual([]);
    expect(outcome.state.selectedStepId).toBeNull();
    expect(outcome.createdStepIds).toEqual([]);
  });

  it('gives the sequence no name when none is given, or a blank one', () => {
    const second = accept(createInitialState(config), { type: 'addSequence' }).state;
    const third = accept(second, { type: 'addSequence', name: '  ' }).state;
    expect(third.sequences.map((sequence) => sequence.name)).toEqual([null, null, null]);
  });

  it('uses the name it is given, without the blanks around it', () => {
    const state = accept(createInitialState(config), { type: 'addSequence', name: ' chorus ' });
    expect(activeSequence(state.state).name).toBe('chorus');
  });

  it('fills the sequence from drafts and reports the ids of the new steps', () => {
    const outcome = accept(stateWith('A'), {
      type: 'addSequence',
      drafts: [{ payload: 'X' }, { payload: 'Y', rest: true }],
    });
    expect(activeSequence(outcome.state)).toEqual({
      id: 'q3',
      name: null,
      steps: [
        { id: 's4', payload: 'X', duration: { num: 1, den: 4 }, tie: false, rest: false },
        { id: 's5', payload: 'Y', duration: { num: 1, den: 4 }, tie: false, rest: true },
      ],
    });
    expect(outcome.createdStepIds).toEqual(['s4', 's5']);
    expect(outcome.state.nextId).toBe(6);
  });

  it('rejects the whole command when one draft is invalid', () => {
    const drafts = [{ payload: 'X' }, { payload: 'Y', duration: { num: -1, den: 2 } }];
    expectRejected(stateWith('A'), { type: 'addSequence', drafts });
  });
});

describe('duplicateSequence', () => {
  it('appends a copy of the active sequence, makes it active and clears the selection', () => {
    const start = stateWith('AB');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    const copied = accept(state, { type: 'duplicateSequence' }).state;
    expect(copied.sequences).toHaveLength(2);
    expect(nth(copied.sequences, 0)).toBe(nth(state.sequences, 0));
    expect(copied.activeSequenceId).toBe(nth(copied.sequences, 1).id);
    expect(copied.selectedStepId).toBeNull();
  });

  it('gives the copy a new id, new step ids and the same name', () => {
    const start = stateAfter(createInitialState(config), [
      append('A', { tie: true }),
      append('B', { duration: duration(1, 2), rest: true }),
      { type: 'renameSequence', sequenceId: 'q1', name: 'verse' },
    ]);
    const outcome = accept(start, { type: 'duplicateSequence' });
    expect(activeSequence(outcome.state)).toEqual({
      id: 'q4',
      name: 'verse',
      steps: [
        { ...stepOf(start, 'A'), id: 's5' },
        { ...stepOf(start, 'B'), id: 's6' },
      ],
    });
    expect(outcome.createdStepIds).toEqual(['s5', 's6']);
  });

  it('copies the sequence it is told to copy', () => {
    const first = stateWith('AB');
    const second = stateAfter(first, [{ type: 'addSequence', name: 'bridge' }, append('C')]);
    const copied = accept(second, { type: 'duplicateSequence', sequenceId: 'q1' }).state;
    expect(copied.sequences.map((sequence) => sequence.name)).toEqual([null, 'bridge', null]);
    expect(word(copied)).toBe('AB');
  });

  it('rejects an unknown sequence', () => {
    expectRejected(stateWith('AB'), { type: 'duplicateSequence', sequenceId: 'nope' });
  });
});

describe('removeSequence', () => {
  /** Three sequences "q1", "q3" and "q5" holding A, B and C; the last one is active. */
  function threeSequences(): State {
    return stateAfter(createInitialState(config), [
      append('A'),
      { type: 'addSequence' },
      append('B'),
      { type: 'addSequence' },
      append('C'),
    ]);
  }

  function sequenceIds(state: State): readonly string[] {
    return state.sequences.map((sequence) => sequence.id);
  }

  it('empties the only sequence instead of removing it, keeping its id and name', () => {
    const start = stateAfter(stateWith('AB'), [
      { type: 'renameSequence', sequenceId: 'q1', name: 'verse' },
    ]);
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    const emptied = accept(state, { type: 'removeSequence' }).state;
    expect(emptied.sequences).toEqual([{ id: 'q1', name: 'verse', steps: [] }]);
    expect(emptied.activeSequenceId).toBe('q1');
    expect(emptied.selectedStepId).toBeNull();
  });

  it('changes nothing when the only sequence is already empty', () => {
    expectNoChange(createInitialState(config), { type: 'removeSequence' });
  });

  it('removes the active sequence by default and activates the one now at its index', () => {
    const state = accept(threeSequences(), { type: 'selectSequence', sequenceId: 'q3' }).state;
    const removed = accept(state, { type: 'removeSequence' }).state;
    expect(sequenceIds(removed)).toEqual(['q1', 'q5']);
    expect(removed.activeSequenceId).toBe('q5');
  });

  it('activates the new last sequence when the last one is removed', () => {
    const removed = accept(threeSequences(), { type: 'removeSequence' }).state;
    expect(sequenceIds(removed)).toEqual(['q1', 'q3']);
    expect(removed.activeSequenceId).toBe('q3');
  });

  it('clears the selection when the active sequence is removed', () => {
    const start = threeSequences();
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'C') }).state;
    expect(accept(state, { type: 'removeSequence' }).state.selectedStepId).toBeNull();
  });

  it('keeps the active sequence and the selection when another sequence is removed', () => {
    const start = threeSequences();
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'C') }).state;
    const removed = accept(state, { type: 'removeSequence', sequenceId: 'q1' }).state;
    expect(sequenceIds(removed)).toEqual(['q3', 'q5']);
    expect(removed.activeSequenceId).toBe('q5');
    expect(removed.selectedStepId).toBe(idOf(start, 'C'));
    expect(activeSequence(removed)).toBe(activeSequence(state));
  });

  it('rejects an unknown sequence', () => {
    expectRejected(threeSequences(), { type: 'removeSequence', sequenceId: 'nope' });
  });
});

describe('selectSequence', () => {
  it('makes another sequence active and clears the selection', () => {
    const start = stateAfter(createInitialState(config), [{ type: 'addSequence' }, append('A')]);
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    const switched = accept(state, { type: 'selectSequence', sequenceId: 'q1' }).state;
    expect(switched.activeSequenceId).toBe('q1');
    expect(switched.selectedStepId).toBeNull();
    expect(switched.sequences).toBe(state.sequences);
  });

  it('changes nothing, the selection included, when the sequence is already active', () => {
    const start = stateWith('A');
    const state = accept(start, { type: 'selectStep', stepId: idOf(start, 'A') }).state;
    expectNoChange(state, { type: 'selectSequence', sequenceId: 'q1' });
  });

  it('rejects an unknown sequence', () => {
    expectRejected(stateWith('A'), { type: 'selectSequence', sequenceId: 'nope' });
  });
});

describe('renameSequence', () => {
  it('renames a sequence, active or not', () => {
    const state = stateAfter(createInitialState(config), [{ type: 'addSequence' }]);
    const renamed = stateAfter(state, [
      { type: 'renameSequence', sequenceId: 'q1', name: 'intro' },
      { type: 'renameSequence', sequenceId: 'q2', name: 'verse' },
    ]);
    expect(renamed.sequences.map((sequence) => sequence.name)).toEqual(['intro', 'verse']);
    expect(renamed.activeSequenceId).toBe('q2');
  });

  it('keeps the steps of the renamed sequence', () => {
    const state = stateWith('AB');
    const renamed = accept(state, { type: 'renameSequence', sequenceId: 'q1', name: 'intro' });
    expect(activeSequence(renamed.state).steps).toBe(activeSequence(state).steps);
  });

  it('drops the blanks around a name', () => {
    const renamed = accept(stateWith('A'), {
      type: 'renameSequence',
      sequenceId: 'q1',
      name: '  second verse ',
    });
    expect(activeSequence(renamed.state).name).toBe('second verse');
  });

  it.each([null, '', '   '])('takes the name away when it is given %j', (noName) => {
    const named = stateAfter(stateWith('A'), [
      { type: 'renameSequence', sequenceId: 'q1', name: 'intro' },
    ]);
    const renamed = accept(named, { type: 'renameSequence', sequenceId: 'q1', name: noName });
    expect(activeSequence(renamed.state).name).toBeNull();
  });

  it('changes nothing when the sequence already has that name, or already has none', () => {
    const named = stateAfter(stateWith('A'), [
      { type: 'renameSequence', sequenceId: 'q1', name: 'intro' },
    ]);
    expectNoChange(named, { type: 'renameSequence', sequenceId: 'q1', name: ' intro ' });
    expectNoChange(stateWith('A'), { type: 'renameSequence', sequenceId: 'q1', name: null });
    expectNoChange(stateWith('A'), { type: 'renameSequence', sequenceId: 'q1', name: ' ' });
  });

  it('rejects an unknown sequence', () => {
    expectRejected(stateWith('A'), { type: 'renameSequence', sequenceId: 'nope', name: 'x' });
  });
});

describe('replaceSequences', () => {
  const twoParts: Edit = {
    type: 'replaceSequences',
    sequences: [
      { name: 'verse', drafts: [{ payload: 'X' }, { payload: 'Y', duration: duration(1, 8) }] },
      { drafts: [{ payload: 'Z', tie: true, rest: true }] },
    ],
  };

  it('puts the new parts in place of all the old ones', () => {
    const state = stateAfter(stateWith('AB'), [{ type: 'addSequence' }, append('C')]);

    const next = accept(state, twoParts).state;

    expect(next.sequences.map((sequence) => sequence.steps.map((step) => step.payload))).toEqual([
      ['X', 'Y'],
      ['Z'],
    ]);
  });

  it('makes the first new part active and clears the selection', () => {
    const state = stateWith('AB');
    const selected = accept(state, { type: 'selectStep', stepId: idOf(state, 'A') }).state;

    const next = accept(selected, twoParts).state;

    expect(next.activeSequenceId).toBe(nth(next.sequences, 0).id);
    expect(next.selectedStepId).toBeNull();
  });

  it('gives every part and step a new id: a part takes one, its steps take the ones after it', () => {
    const state = stateWith('AB');
    const firstFreeId = state.nextId;

    const outcome = accept(state, twoParts);

    const [first, second] = outcome.state.sequences;
    expect(first?.id).toBe(`q${firstFreeId}`);
    expect(first?.steps.map((step) => step.id)).toEqual([
      `s${firstFreeId + 1}`,
      `s${firstFreeId + 2}`,
    ]);
    expect(second?.id).toBe(`q${firstFreeId + 3}`);
    expect(second?.steps.map((step) => step.id)).toEqual([`s${firstFreeId + 4}`]);
    expect(outcome.state.nextId).toBe(firstFreeId + 5);
    expect(outcome.createdStepIds).toEqual([
      `s${firstFreeId + 1}`,
      `s${firstFreeId + 2}`,
      `s${firstFreeId + 4}`,
    ]);
  });

  it('leaves a part that comes without a name without one', () => {
    const next = accept(stateWith('A'), twoParts).state;

    expect(next.sequences.map((sequence) => sequence.name)).toEqual(['verse', null]);
  });

  it('fills the gaps of a draft as appendStep does', () => {
    const next = accept(stateWith('A'), twoParts).state;

    expect(nth(next.sequences, 0).steps.map((step) => step.duration)).toEqual([
      config.defaultDuration,
      duration(1, 8),
    ]);
    expect(nth(nth(next.sequences, 1).steps, 0)).toMatchObject({ tie: true, rest: true });
  });

  it('leaves one empty part when the list is empty', () => {
    const state = stateAfter(stateWith('AB'), [{ type: 'addSequence' }]);

    const next = accept(state, { type: 'replaceSequences', sequences: [] }).state;

    expect(next.sequences).toEqual([{ id: `q${state.nextId}`, name: null, steps: [] }]);
    expect(next.activeSequenceId).toBe(`q${state.nextId}`);
  });

  it.each(INVALID_DURATIONS)('rejects the whole document for a draft of length %o', (length) => {
    expectRejected(stateWith('AB'), {
      type: 'replaceSequences',
      sequences: [{ drafts: [{ payload: 'X' }] }, { drafts: [{ payload: 'Y', duration: length }] }],
    });
  });
});

describe('batch', () => {
  it('applies its commands in order as one change', () => {
    const state = stateWith('A');
    const outcome = accept(state, {
      type: 'batch',
      commands: [append('B'), append('C'), { type: 'setTempo', bpm: 90 }],
    });
    expect(word(outcome.state)).toBe('ABC');
    expect(outcome.state.tempoBpm).toBe(90);
  });

  it('reports the ids of every step its commands created, in order', () => {
    const outcome = accept(stateWith('A'), {
      type: 'batch',
      commands: [append('B'), { type: 'setTempo', bpm: 90 }, append('C')],
    });
    expect(outcome.createdStepIds).toEqual([idOf(outcome.state, 'B'), idOf(outcome.state, 'C')]);
  });

  it('lets a later command use what an earlier one created', () => {
    const outcome = accept(createInitialState(config), {
      type: 'batch',
      commands: [append('A'), { type: 'selectStep', stepId: 's2' }],
    });
    expect(outcome.state.selectedStepId).toBe('s2');
  });

  it('is rejected as a whole, with that error, when one of its commands is rejected', () => {
    const state = stateWith('A');
    const failing: Edit = { type: 'removeStep', stepId: 'nope' };
    const error = expectRejected(state, {
      type: 'batch',
      commands: [append('B'), failing, append('C')],
    });
    expect(error).toBe(expectRejected(state, failing));
  });

  it('may contain batches', () => {
    const outcome = accept(stateWith('A'), {
      type: 'batch',
      commands: [append('B'), { type: 'batch', commands: [append('C'), append('D')] }],
    });
    expect(word(outcome.state)).toBe('ABCD');
    expect(outcome.createdStepIds).toHaveLength(3);
  });

  it('is rejected as a whole when a nested batch is rejected', () => {
    const inner: Edit = { type: 'batch', commands: [{ type: 'setTempo', bpm: Number.NaN }] };
    expectRejected(stateWith('A'), { type: 'batch', commands: [append('B'), inner] });
  });

  it('changes nothing when it is empty', () => {
    expectNoChange(stateWith('A'), { type: 'batch', commands: [] });
  });

  it('changes nothing when none of its commands changes anything', () => {
    const state = stateWith('A');
    expectNoChange(state, {
      type: 'batch',
      commands: [
        { type: 'setTempo', bpm: state.tempoBpm },
        { type: 'selectStep', stepId: null },
      ],
    });
  });

  it('changes nothing when its commands undo each other', () => {
    const state = stateWith('ABC');
    const stepId = idOf(state, 'B');
    expectNoChange(state, {
      type: 'batch',
      commands: [
        { type: 'toggleTie', stepId },
        { type: 'setPayload', stepId, payload: 'X' },
        { type: 'moveStep', stepId, toIndex: 0 },
        { type: 'selectStep', stepId },
        { type: 'setTempo', bpm: 77 },
        { type: 'setTempo', bpm: state.tempoBpm },
        { type: 'selectStep', stepId: null },
        { type: 'moveStep', stepId, toIndex: 1 },
        { type: 'setPayload', stepId, payload: 'B' },
        { type: 'toggleTie', stepId },
      ],
    });
  });

  it('is a change when it puts a new step where it removed one, however alike', () => {
    const state = stateWith('AB');
    const outcome = accept(state, {
      type: 'batch',
      commands: [{ type: 'removeStep', stepId: idOf(state, 'B') }, append('B')],
    });
    expect(word(outcome.state)).toBe('AB');
    expect(idOf(outcome.state, 'B')).not.toBe(idOf(state, 'B'));
  });
});

describe('a command that changes nothing', () => {
  it('returns the state it was given, also when a part is renamed to the name it has', () => {
    const state = stateAfter(stateWith('AB'), [{ type: 'addSequence', name: 'verse' }]);
    expectNoChange(state, { type: 'renameSequence', sequenceId: 'q1', name: null });
    expectNoChange(state, {
      type: 'renameSequence',
      sequenceId: nth(state.sequences, 1).id,
      name: 'verse',
    });
  });

  it('returns the state it was given when a step is moved to where it stands', () => {
    const state = stateWith('ABC');
    expectNoChange(state, { type: 'moveStep', stepId: idOf(state, 'B'), toIndex: 1 });
  });
});

describe('immutability', () => {
  it('shares every untouched sequence and step with the previous state', () => {
    const first = stateWith('AB');
    const state = stateAfter(first, [{ type: 'addSequence' }, append('C'), append('D')]);
    const edited = accept(state, { type: 'toggleRest', stepId: idOf(state, 'C') }).state;
    expect(nth(edited.sequences, 0)).toBe(nth(state.sequences, 0));
    expect(stepOf(edited, 'D')).toBe(stepOf(state, 'D'));
    expect(stepOf(edited, 'C')).not.toBe(stepOf(state, 'C'));
  });

  it('leaves the state it was given untouched', () => {
    const state = stateWith('ABC');
    const snapshot = structuredClone(state);
    stateAfter(state, [
      { type: 'moveStep', stepId: idOf(state, 'A'), toIndex: 2 },
      { type: 'removeStep', stepId: idOf(state, 'B') },
      { type: 'duplicateSequence' },
      { type: 'setTempo', bpm: 77 },
    ]);
    expect(state).toEqual(snapshot);
  });
});
