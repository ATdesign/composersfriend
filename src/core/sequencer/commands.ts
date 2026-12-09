/**
 * The edit commands of the sequencer, as one pure function over the state.
 *
 * applyCommand never changes the state it is given. It returns a new state that
 * shares every untouched sequence and step with the old one, or the very same
 * state object when the command changes nothing or is rejected. Ids are handed
 * out from a counter kept in the state, so the same commands always produce the
 * same ids.
 */

import { accepted, refused } from '../result.ts';
import {
  DEFAULT_TEMPO_BPM,
  type Duration,
  MAX_DURATION_WHOLE_NOTES,
  normalizeTempo,
  stepOnLadder,
  TICKS_PER_WHOLE_NOTE,
  toDuration,
} from '../time/duration.ts';
import { fractionsEqual } from '../time/fraction.ts';
import type {
  Command,
  CommandOutcome,
  Result,
  Sequence,
  SequenceDraft,
  SequenceId,
  SequencerConfig,
  SequencerState,
  Step,
  StepDraft,
  StepId,
  StepKind,
} from './types.ts';

/** What createInitialState may be told. */
export interface InitialStateOptions {
  /** Defaults to DEFAULT_TEMPO_BPM; clamped to the supported range. */
  readonly tempoBpm?: number;
}

const FIRST_ID_NUMBER = 1;

const NO_STEP_IDS: readonly StepId[] = Object.freeze([]);

/** What replaceSequences puts in place of an empty list: a document always has a part. */
const ONE_EMPTY_SEQUENCE: readonly SequenceDraft<never>[] = Object.freeze([{ drafts: [] }]);

// ---------------------------------------------------------------------------
// Ids and names
// ---------------------------------------------------------------------------

function stepIdFor(idNumber: number): StepId {
  return `s${idNumber}`;
}

function sequenceIdFor(idNumber: number): SequenceId {
  return `q${idNumber}`;
}

/** A name as it is stored: without the blanks around it, and null when nothing is left. */
function storedName(name: string | null | undefined): string | null {
  const trimmed = name?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

function idsOf<P>(steps: readonly Step<P>[]): readonly StepId[] {
  return steps.map((step) => step.id);
}

// ---------------------------------------------------------------------------
// Reading the state
// ---------------------------------------------------------------------------

/** The document a new sequencer starts with: one empty part and nothing selected. */
export function createInitialState<P>(
  config: SequencerConfig<P>,
  options: InitialStateOptions = {},
): SequencerState<P> {
  const noSteps = { made: [], nextId: firstStepIdIn(FIRST_ID_NUMBER) };
  const first = sequenceOf<P>(FIRST_ID_NUMBER, null, noSteps);
  return {
    sequences: [first.made],
    activeSequenceId: first.made.id,
    selectedStepId: null,
    tempoBpm: normalizeTempo(options.tempoBpm ?? DEFAULT_TEMPO_BPM) ?? DEFAULT_TEMPO_BPM,
    nextDuration: config.defaultDuration,
    nextId: first.nextId,
  };
}

/**
 * The part that is shown, edited and played.
 * @throws RangeError when the state names an active sequence it does not hold.
 */
export function activeSequence<P>(state: SequencerState<P>): Sequence<P> {
  const sequence = state.sequences.find((candidate) => candidate.id === state.activeSequenceId);
  if (sequence === undefined) {
    throw new RangeError(`The active sequence "${state.activeSequenceId}" does not exist`);
  }
  return sequence;
}

/** A step of the active sequence, or null when that sequence has no such step. */
export function findStep<P>(state: SequencerState<P>, stepId: StepId): Step<P> | null {
  return activeSequence(state).steps.find((step) => step.id === stepId) ?? null;
}

/**
 * What a part is called on screen: the name the user gave it, otherwise its
 * position among the parts, counted from 1.
 * @param index Where the part stands in state.sequences, counted from 0.
 */
export function sequenceLabel(sequence: Sequence<unknown>, index: number): string {
  return sequence.name ?? `${index + 1}`;
}

// ---------------------------------------------------------------------------
// Outcomes
// ---------------------------------------------------------------------------

function rejected<P>(state: SequencerState<P>, error: string): CommandOutcome<P> {
  return { state, changed: false, error, createdStepIds: NO_STEP_IDS };
}

/** The outcome of an accepted command; handing back the previous state reports "no change". */
function settled<P>(
  previous: SequencerState<P>,
  next: SequencerState<P>,
  createdStepIds: readonly StepId[] = NO_STEP_IDS,
): CommandOutcome<P> {
  return { state: next, changed: next !== previous, error: null, createdStepIds };
}

// ---------------------------------------------------------------------------
// Building states and steps. A builder whose result would equal its input
// returns that input, which is how a command that changes nothing ends up
// returning the same state object.
// ---------------------------------------------------------------------------

/** The state with a sequence swapped for a newer version of itself. */
function withSequence<P>(state: SequencerState<P>, sequence: Sequence<P>): SequencerState<P> {
  if (state.sequences.includes(sequence)) {
    return state;
  }
  const sequences = state.sequences.map((current) =>
    current.id === sequence.id ? sequence : current,
  );
  return { ...state, sequences };
}

function withActiveSteps<P>(
  state: SequencerState<P>,
  steps: readonly Step<P>[],
): SequencerState<P> {
  const active = activeSequence(state);
  return steps === active.steps ? state : withSequence(state, { ...active, steps });
}

function withSelection<P>(
  state: SequencerState<P>,
  selectedStepId: StepId | null,
): SequencerState<P> {
  return state.selectedStepId === selectedStepId ? state : { ...state, selectedStepId };
}

function withNextDuration<P>(state: SequencerState<P>, nextDuration: Duration): SequencerState<P> {
  return fractionsEqual(state.nextDuration, nextDuration) ? state : { ...state, nextDuration };
}

function withTempo<P>(state: SequencerState<P>, tempoBpm: number): SequencerState<P> {
  return state.tempoBpm === tempoBpm ? state : { ...state, tempoBpm };
}

/** Switching to another part drops the selection, because a selection lives in the active part. */
function withActiveSequence<P>(
  state: SequencerState<P>,
  activeSequenceId: SequenceId,
): SequencerState<P> {
  return state.activeSequenceId === activeSequenceId
    ? state
    : { ...state, activeSequenceId, selectedStepId: null };
}

/** Appends a newly created part and makes it active. */
function withAddedSequence<P>(
  state: SequencerState<P>,
  { made, nextId }: Created<Sequence<P>>,
): SequencerState<P> {
  return {
    ...state,
    sequences: [...state.sequences, made],
    activeSequenceId: made.id,
    selectedStepId: null,
    nextId,
  };
}

/** Removes every step of the active part, and the selection with them. */
function withActiveSequenceEmptied<P>(state: SequencerState<P>): SequencerState<P> {
  if (activeSequence(state).steps.length === 0) {
    return state;
  }
  return withSelection(withActiveSteps(state, []), null);
}

function withName<P>(sequence: Sequence<P>, name: string | null): Sequence<P> {
  return sequence.name === name ? sequence : { ...sequence, name };
}

function withDuration<P>(step: Step<P>, duration: Duration): Step<P> {
  return fractionsEqual(step.duration, duration) ? step : { ...step, duration };
}

function withTie<P>(step: Step<P>, tie: boolean): Step<P> {
  return step.tie === tie ? step : { ...step, tie };
}

function withRest<P>(step: Step<P>, rest: boolean): Step<P> {
  return step.rest === rest ? step : { ...step, rest };
}

function withPayload<P>(kind: StepKind<P>, step: Step<P>, payload: P): Step<P> {
  return kind.equals(step.payload, payload) ? step : { ...step, payload };
}

// ---------------------------------------------------------------------------
// What the store accepts
// ---------------------------------------------------------------------------

function invalidDurationMessage(value: Duration): string {
  return `A step length is a positive number of 1/${TICKS_PER_WHOLE_NOTE} notes, at most ${MAX_DURATION_WHOLE_NOTES} whole notes long; got ${value.num}/${value.den}`;
}

function isValidPayload<P>(kind: StepKind<P>, payload: P): boolean {
  return kind.isValid === undefined || kind.isValid(payload);
}

function invalidPayloadMessage<P>(kind: StepKind<P>): string {
  return `The payload is not a valid ${kind.id}`;
}

// ---------------------------------------------------------------------------
// Creating steps and sequences. Ids are counted from state.nextId: every
// function here is told the next free number and reports the one after its own.
// ---------------------------------------------------------------------------

/** What was made, and the next free id number after it. */
interface Created<T> {
  readonly made: T;
  readonly nextId: number;
}

function durationOfDraft<P>(draft: StepDraft<P>, fallback: Duration): Result<Duration> {
  if (draft.duration === undefined) {
    return accepted(fallback);
  }
  const duration = toDuration(draft.duration);
  return duration === null ? refused(invalidDurationMessage(draft.duration)) : accepted(duration);
}

function stepFromDraft<P>(
  kind: StepKind<P>,
  draft: StepDraft<P>,
  id: StepId,
  fallbackDuration: Duration,
): Result<Step<P>> {
  const checkedDuration = durationOfDraft(draft, fallbackDuration);
  if (!checkedDuration.ok) {
    return checkedDuration;
  }
  if (!isValidPayload(kind, draft.payload)) {
    return refused(invalidPayloadMessage(kind));
  }
  return accepted({
    id,
    duration: checkedDuration.value,
    tie: draft.tie ?? false,
    rest: draft.rest ?? false,
    payload: draft.payload,
  });
}

/** Turns drafts into steps. One invalid draft fails them all. */
function createSteps<P>(
  kind: StepKind<P>,
  drafts: readonly StepDraft<P>[],
  nextId: number,
  fallbackDuration: Duration,
): Result<Created<readonly Step<P>[]>> {
  const steps: Step<P>[] = [];
  for (const draft of drafts) {
    const created = stepFromDraft(kind, draft, stepIdFor(nextId + steps.length), fallbackDuration);
    if (!created.ok) {
      return created;
    }
    steps.push(created.value);
  }
  return accepted({ made: steps, nextId: nextId + steps.length });
}

/** Copies of the steps with everything but the id kept. */
function copySteps<P>(steps: readonly Step<P>[], nextId: number): Created<readonly Step<P>[]> {
  const copies = steps.map((step, offset) => ({ ...step, id: stepIdFor(nextId + offset) }));
  return { made: copies, nextId: nextId + copies.length };
}

/** A new part takes the next free id for itself, so its steps are numbered from the one after it. */
function firstStepIdIn(newSequenceIdNumber: number): number {
  return newSequenceIdNumber + 1;
}

function sequenceOf<P>(
  idNumber: number,
  name: string | null,
  steps: Created<readonly Step<P>[]>,
): Created<Sequence<P>> {
  return { made: { id: sequenceIdFor(idNumber), name, steps: steps.made }, nextId: steps.nextId };
}

/** Makes a part from drafts. One invalid draft fails it. */
function createSequence<P>(
  kind: StepKind<P>,
  name: string | null,
  drafts: readonly StepDraft<P>[],
  nextId: number,
  fallbackDuration: Duration,
): Result<Created<Sequence<P>>> {
  const steps = createSteps(kind, drafts, firstStepIdIn(nextId), fallbackDuration);
  return steps.ok ? accepted(sequenceOf(nextId, name, steps.value)) : steps;
}

/** A copy of a part under a new id, with new ids for its steps and the same name. */
function copySequence<P>(source: Sequence<P>, nextId: number): Created<Sequence<P>> {
  return sequenceOf(nextId, source.name, copySteps(source.steps, firstStepIdIn(nextId)));
}

// ---------------------------------------------------------------------------
// Finding what a command refers to
// ---------------------------------------------------------------------------

/** A step of the active sequence together with where it sits. */
interface StepPosition<P> {
  readonly steps: readonly Step<P>[];
  readonly index: number;
  readonly step: Step<P>;
}

/** The state with the step at a position swapped for a newer version of itself. */
function withStepReplaced<P>(
  state: SequencerState<P>,
  { steps, index, step }: StepPosition<P>,
  replacement: Step<P>,
): SequencerState<P> {
  return withActiveSteps(state, replacement === step ? steps : steps.with(index, replacement));
}

function atStep<P>(
  state: SequencerState<P>,
  stepId: StepId,
  apply: (position: StepPosition<P>) => CommandOutcome<P>,
): CommandOutcome<P> {
  const { steps } = activeSequence(state);
  const index = steps.findIndex((candidate) => candidate.id === stepId);
  const step = steps[index];
  if (step === undefined) {
    return rejected(state, `The active sequence has no step "${stepId}"`);
  }
  return apply({ steps, index, step });
}

function atSequence<P>(
  state: SequencerState<P>,
  sequenceId: SequenceId,
  apply: (sequence: Sequence<P>, index: number) => CommandOutcome<P>,
): CommandOutcome<P> {
  const index = state.sequences.findIndex((candidate) => candidate.id === sequenceId);
  const sequence = state.sequences[index];
  if (sequence === undefined) {
    return rejected(state, `There is no sequence "${sequenceId}"`);
  }
  return apply(sequence, index);
}

// ---------------------------------------------------------------------------
// Commands on the steps of the active sequence
// ---------------------------------------------------------------------------

/** Puts newly created steps into the active sequence at the given index. */
function insertSteps<P>(
  state: SequencerState<P>,
  { made, nextId }: Created<readonly Step<P>[]>,
  index: number,
): CommandOutcome<P> {
  const steps = activeSequence(state).steps.toSpliced(index, 0, ...made);
  return settled(state, { ...withActiveSteps(state, steps), nextId }, idsOf(made));
}

function insertDraft<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  draft: StepDraft<P>,
  index: number,
): CommandOutcome<P> {
  const created = createSteps(kind, [draft], state.nextId, state.nextDuration);
  return created.ok ? insertSteps(state, created.value, index) : rejected(state, created.message);
}

function appendStep<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  draft: StepDraft<P>,
): CommandOutcome<P> {
  return insertDraft(kind, state, draft, activeSequence(state).steps.length);
}

function insertStep<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  draft: StepDraft<P>,
  afterStepId: StepId | null,
): CommandOutcome<P> {
  if (afterStepId === null) {
    return insertDraft(kind, state, draft, 0);
  }
  return atStep(state, afterStepId, ({ index }) => insertDraft(kind, state, draft, index + 1));
}

function removeStep<P>(state: SequencerState<P>, stepId: StepId): CommandOutcome<P> {
  return atStep(state, stepId, ({ steps, index }) => {
    const remaining = withActiveSteps(state, steps.toSpliced(index, 1));
    const next = state.selectedStepId === stepId ? withSelection(remaining, null) : remaining;
    return settled(state, next);
  });
}

function moveStep<P>(state: SequencerState<P>, stepId: StepId, toIndex: number): CommandOutcome<P> {
  if (!Number.isInteger(toIndex)) {
    return rejected(state, `A step can only move to a whole-numbered position, got ${toIndex}`);
  }
  return atStep(state, stepId, ({ steps, index, step }) => {
    const target = Math.min(Math.max(toIndex, 0), steps.length - 1);
    const reordered =
      target === index ? steps : steps.toSpliced(index, 1).toSpliced(target, 0, step);
    return settled(state, withActiveSteps(state, reordered));
  });
}

function duplicateStep<P>(
  state: SequencerState<P>,
  stepId: StepId,
  placement: 'after' | 'end' = 'after',
): CommandOutcome<P> {
  return atStep(state, stepId, ({ steps, index, step }) => {
    const copy = copySteps([step], state.nextId);
    return insertSteps(state, copy, placement === 'end' ? steps.length : index + 1);
  });
}

function editStep<P>(
  state: SequencerState<P>,
  stepId: StepId,
  edit: (step: Step<P>) => Step<P>,
): CommandOutcome<P> {
  return atStep(state, stepId, (position) =>
    settled(state, withStepReplaced(state, position, edit(position.step))),
  );
}

/**
 * Gives a step the length that lengthFor chooses. With a sticky duration that
 * length also becomes the length of the next new step, even when the step
 * already had it: the user has just asked for this length.
 */
function resizeStep<P>(
  config: SequencerConfig<P>,
  state: SequencerState<P>,
  stepId: StepId,
  lengthFor: (step: Step<P>) => Duration,
): CommandOutcome<P> {
  return atStep(state, stepId, (position) => {
    const duration = lengthFor(position.step);
    const resized = withStepReplaced(state, position, withDuration(position.step, duration));
    return settled(state, config.stickyDuration ? withNextDuration(resized, duration) : resized);
  });
}

function setDuration<P>(
  config: SequencerConfig<P>,
  state: SequencerState<P>,
  stepId: StepId,
  requested: Duration,
): CommandOutcome<P> {
  const duration = toDuration(requested);
  if (duration === null) {
    return rejected(state, invalidDurationMessage(requested));
  }
  return resizeStep(config, state, stepId, () => duration);
}

function setPayload<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  stepId: StepId,
  payload: P,
): CommandOutcome<P> {
  if (!isValidPayload(kind, payload)) {
    return rejected(state, invalidPayloadMessage(kind));
  }
  return editStep(state, stepId, (step) => withPayload(kind, step, payload));
}

function clearSteps<P>(state: SequencerState<P>): CommandOutcome<P> {
  return settled(state, withActiveSequenceEmptied(state));
}

function replaceSteps<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  drafts: readonly StepDraft<P>[],
): CommandOutcome<P> {
  if (drafts.length === 0) {
    return clearSteps(state);
  }
  const created = createSteps(kind, drafts, state.nextId, state.nextDuration);
  if (!created.ok) {
    return rejected(state, created.message);
  }
  const { made, nextId } = created.value;
  const replaced = withSelection(withActiveSteps(state, made), null);
  return settled(state, { ...replaced, nextId }, idsOf(made));
}

// ---------------------------------------------------------------------------
// Selection and tempo
// ---------------------------------------------------------------------------

function selectStep<P>(state: SequencerState<P>, stepId: StepId | null): CommandOutcome<P> {
  if (stepId === null) {
    return settled(state, withSelection(state, null));
  }
  return atStep(state, stepId, () => settled(state, withSelection(state, stepId)));
}

function toggleSelectStep<P>(state: SequencerState<P>, stepId: StepId): CommandOutcome<P> {
  return selectStep(state, state.selectedStepId === stepId ? null : stepId);
}

function setTempo<P>(state: SequencerState<P>, bpm: number): CommandOutcome<P> {
  const tempoBpm = normalizeTempo(bpm);
  if (tempoBpm === null) {
    return rejected(state, `A tempo must be a finite number, got ${bpm}`);
  }
  return settled(state, withTempo(state, tempoBpm));
}

// ---------------------------------------------------------------------------
// Commands on sequences (parts)
// ---------------------------------------------------------------------------

function addSequence<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  name: string | undefined,
  drafts: readonly StepDraft<P>[],
): CommandOutcome<P> {
  const created = createSequence(kind, storedName(name), drafts, state.nextId, state.nextDuration);
  if (!created.ok) {
    return rejected(state, created.message);
  }
  return settled(state, withAddedSequence(state, created.value), idsOf(created.value.made.steps));
}

function duplicateSequence<P>(state: SequencerState<P>, sequenceId: SequenceId): CommandOutcome<P> {
  return atSequence(state, sequenceId, (source) => {
    const copy = copySequence(source, state.nextId);
    return settled(state, withAddedSequence(state, copy), idsOf(copy.made.steps));
  });
}

function removeSequence<P>(state: SequencerState<P>, sequenceId: SequenceId): CommandOutcome<P> {
  return atSequence(state, sequenceId, (sequence, index) => {
    // The part that takes over: the one sliding into the freed place, else the new last one.
    const successor = state.sequences[index + 1] ?? state.sequences[index - 1];
    if (successor === undefined) {
      // There must always be a part, so the only one (which is the active one) is emptied instead.
      return settled(state, withActiveSequenceEmptied(state));
    }
    const remaining = { ...state, sequences: state.sequences.toSpliced(index, 1) };
    const wasActive = sequence.id === state.activeSequenceId;
    return settled(state, wasActive ? withActiveSequence(remaining, successor.id) : remaining);
  });
}

function selectSequence<P>(state: SequencerState<P>, sequenceId: SequenceId): CommandOutcome<P> {
  return atSequence(state, sequenceId, () => settled(state, withActiveSequence(state, sequenceId)));
}

function renameSequence<P>(
  state: SequencerState<P>,
  sequenceId: SequenceId,
  name: string | null,
): CommandOutcome<P> {
  return atSequence(state, sequenceId, (sequence) =>
    settled(state, withSequence(state, withName(sequence, storedName(name)))),
  );
}

/**
 * Puts new parts in place of all the old ones, the first of them active. One
 * invalid draft rejects the whole command.
 */
function replaceSequences<P>(
  kind: StepKind<P>,
  state: SequencerState<P>,
  drafts: readonly SequenceDraft<P>[],
): CommandOutcome<P> {
  let document: SequencerState<P> = { ...state, sequences: [], selectedStepId: null };
  const createdStepIds: StepId[] = [];
  for (const draft of drafts.length === 0 ? ONE_EMPTY_SEQUENCE : drafts) {
    const position = document.sequences.length + 1;
    const created = createSequence(
      kind,
      storedName(draft.name),
      draft.drafts,
      document.nextId,
      state.nextDuration,
    );
    if (!created.ok) {
      return rejected(state, created.message);
    }
    const added = withAddedSequence(document, created.value);
    // Adding makes a part active; of the new parts the first one stays so.
    document = position === 1 ? added : { ...added, activeSequenceId: document.activeSequenceId };
    createdStepIds.push(...idsOf(created.value.made.steps));
  }
  return settled(state, document, createdStepIds);
}

// ---------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------

function sameItems<T extends object>(
  a: readonly T[],
  b: readonly T[],
  same: (a: T, b: T) => boolean,
): boolean {
  return (
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index];
      return other !== undefined && same(item, other);
    })
  );
}

function sameStep<P>(kind: StepKind<P>, a: Step<P>, b: Step<P>): boolean {
  if (a === b) {
    return true;
  }
  return (
    a.id === b.id &&
    a.tie === b.tie &&
    a.rest === b.rest &&
    fractionsEqual(a.duration, b.duration) &&
    kind.equals(a.payload, b.payload)
  );
}

function sameSequence<P>(kind: StepKind<P>, a: Sequence<P>, b: Sequence<P>): boolean {
  if (a === b) {
    return true;
  }
  return (
    a.id === b.id &&
    a.name === b.name &&
    sameItems(a.steps, b.steps, (stepA, stepB) => sameStep(kind, stepA, stepB))
  );
}

/** True when two states hold the same document, whatever objects they are made of. */
function sameDocument<P>(kind: StepKind<P>, a: SequencerState<P>, b: SequencerState<P>): boolean {
  return (
    a.activeSequenceId === b.activeSequenceId &&
    a.selectedStepId === b.selectedStepId &&
    a.tempoBpm === b.tempoBpm &&
    a.nextId === b.nextId &&
    fractionsEqual(a.nextDuration, b.nextDuration) &&
    sameItems(a.sequences, b.sequences, (sequenceA, sequenceB) =>
      sameSequence(kind, sequenceA, sequenceB),
    )
  );
}

/**
 * All of the commands or none: the first rejection discards what the earlier
 * ones did. Commands that undo each other add up to no change, and the batch
 * then returns the state it was given, like any command that changes nothing.
 */
function applyBatch<P>(
  config: SequencerConfig<P>,
  state: SequencerState<P>,
  commands: readonly Command<P>[],
): CommandOutcome<P> {
  let working = state;
  const createdStepIds: StepId[] = [];
  for (const command of commands) {
    const outcome = applyCommand(config, working, command);
    if (outcome.error !== null) {
      return rejected(state, outcome.error);
    }
    working = outcome.state;
    createdStepIds.push(...outcome.createdStepIds);
  }
  if (sameDocument(config.kind, state, working)) {
    return settled(state, state);
  }
  return settled(state, working, createdStepIds);
}

// ---------------------------------------------------------------------------
// The reducer
// ---------------------------------------------------------------------------

/**
 * Applies one edit command to a state and reports what happened. Pure: the
 * given state is never modified, and a rejected command or one that changes
 * nothing returns that same state object.
 */
export function applyCommand<P>(
  config: SequencerConfig<P>,
  state: SequencerState<P>,
  command: Command<P>,
): CommandOutcome<P> {
  switch (command.type) {
    case 'appendStep':
      return appendStep(config.kind, state, command.draft);
    case 'insertStep':
      return insertStep(config.kind, state, command.draft, command.afterStepId);
    case 'removeStep':
      return removeStep(state, command.stepId);
    case 'moveStep':
      return moveStep(state, command.stepId, command.toIndex);
    case 'duplicateStep':
      return duplicateStep(state, command.stepId, command.placement);
    case 'setPayload':
      return setPayload(config.kind, state, command.stepId, command.payload);
    case 'setDuration':
      return setDuration(config, state, command.stepId, command.duration);
    case 'stepDuration':
      return resizeStep(config, state, command.stepId, (step) =>
        stepOnLadder(config.ladder, step.duration, command.direction),
      );
    case 'setTie':
      return editStep(state, command.stepId, (step) => withTie(step, command.tie));
    case 'toggleTie':
      return editStep(state, command.stepId, (step) => withTie(step, !step.tie));
    case 'setRest':
      return editStep(state, command.stepId, (step) => withRest(step, command.rest));
    case 'toggleRest':
      return editStep(state, command.stepId, (step) => withRest(step, !step.rest));
    case 'clearSteps':
      return clearSteps(state);
    case 'replaceSteps':
      return replaceSteps(config.kind, state, command.drafts);
    case 'selectStep':
      return selectStep(state, command.stepId);
    case 'toggleSelectStep':
      return toggleSelectStep(state, command.stepId);
    case 'setTempo':
      return setTempo(state, command.bpm);
    case 'addSequence':
      return addSequence(config.kind, state, command.name, command.drafts ?? []);
    case 'duplicateSequence':
      return duplicateSequence(state, command.sequenceId ?? state.activeSequenceId);
    case 'removeSequence':
      return removeSequence(state, command.sequenceId ?? state.activeSequenceId);
    case 'selectSequence':
      return selectSequence(state, command.sequenceId);
    case 'renameSequence':
      return renameSequence(state, command.sequenceId, command.name);
    case 'replaceSequences':
      return replaceSequences(config.kind, state, command.sequences);
    case 'batch':
      return applyBatch(config, state, command.commands);
  }
}
