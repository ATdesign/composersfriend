/**
 * Model-based test of applyCommand.
 *
 * A deliberately naive, mutable model of the document is edited side by side
 * with the real reducer through long random runs of commands, valid and
 * invalid, single and batched. After every command the real state must equal
 * the model, every invariant must hold, and a command that the model says
 * changes nothing or must be rejected has to return the very same state object.
 * That holds for batches too: commands that undo each other change nothing.
 */

import { isDeepStrictEqual } from 'node:util';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MIDI_MAX, MIDI_MIN } from '../pitch/pitch.ts';
import {
  type Duration,
  duration,
  MAX_DURATION_WHOLE_NOTES,
  MAX_TEMPO_BPM,
  MIN_TEMPO_BPM,
  stepOnLadder,
  TICKS_PER_WHOLE_NOTE,
} from '../time/duration.ts';
import { fraction } from '../time/fraction.ts';
import { activeSequence, applyCommand, createInitialState } from './commands.ts';
import { type NotePayload, noteSequencerConfig } from './kinds/note.ts';
import type { Command, SequencerConfig, SequencerState, StepDraft } from './types.ts';

type Config = SequencerConfig<NotePayload>;
type Edit = Command<NotePayload>;
type Draft = StepDraft<NotePayload>;

// ---------------------------------------------------------------------------
// The model: the same shape as the real state, but mutable and edited in place
// ---------------------------------------------------------------------------

interface ModelStep {
  id: string;
  duration: Duration;
  tie: boolean;
  rest: boolean;
  payload: NotePayload;
}

interface ModelSequence {
  id: string;
  name: string | null;
  steps: ModelStep[];
}

interface ModelState {
  sequences: ModelSequence[];
  activeSequenceId: string;
  selectedStepId: string | null;
  tempoBpm: number;
  nextDuration: Duration;
  nextId: number;
}

interface Model {
  readonly config: Config;
  readonly state: ModelState;
}

interface Real {
  state: SequencerState<NotePayload>;
}

/** What a command does to the model; returns the ids of the steps it creates. */
type Effect = () => readonly string[];

interface Plan {
  readonly command: Edit;
  /** Null when the reducer must reject the command. */
  readonly effect: Effect | null;
}

/** Decides which command to send for the model as it stands; null when it does not apply. */
type Scenario = (state: ModelState, config: Config) => Plan | null;

interface NamedScenario {
  readonly name: string;
  readonly plan: Scenario;
}

function named(label: string, inputs: unknown, plan: Scenario): NamedScenario {
  return { name: `${label} ${fc.stringify(inputs)}`, plan };
}

/** A model that reads the same as the given state and can be edited without touching it. */
function modelOf(state: SequencerState<NotePayload>): ModelState {
  const sequences = state.sequences.map((sequence) => ({
    ...sequence,
    steps: sequence.steps.map((step) => ({ ...step })),
  }));
  return { ...state, sequences };
}

function activeOf(state: ModelState): ModelSequence {
  const sequence = state.sequences.find((candidate) => candidate.id === state.activeSequenceId);
  if (sequence === undefined) {
    throw new Error('The model lost its active sequence');
  }
  return sequence;
}

/** Picks an item by a random number, whatever the length of the list; null when it is empty. */
function chosen<T>(items: readonly T[], choice: number): T | null {
  return items[choice % items.length] ?? null;
}

/** A duration, restated without the library: a positive whole number of ticks, not too long. */
function isUsableLength(value: Duration): boolean {
  const wholeNotes = value.num / value.den;
  return (
    Number.isSafeInteger(value.num) &&
    Number.isSafeInteger(value.den) &&
    wholeNotes > 0 &&
    wholeNotes <= MAX_DURATION_WHOLE_NOTES &&
    Number.isInteger((value.num * TICKS_PER_WHOLE_NOTE) / value.den)
  );
}

function isUsablePayload(payload: NotePayload): boolean {
  return Number.isInteger(payload.pitch) && payload.pitch >= MIDI_MIN && payload.pitch <= MIDI_MAX;
}

function isUsableDraft(draft: Draft): boolean {
  const hasUsableLength = draft.duration === undefined || isUsableLength(draft.duration);
  return hasUsableLength && isUsablePayload(draft.payload);
}

function lowestTerms(value: Duration): Duration {
  return fraction(value.num, value.den);
}

function mintStep(state: ModelState, draft: Draft): ModelStep {
  const step: ModelStep = {
    id: `s${state.nextId}`,
    duration: lowestTerms(draft.duration ?? state.nextDuration),
    tie: draft.tie ?? false,
    rest: draft.rest ?? false,
    payload: draft.payload,
  };
  state.nextId += 1;
  return step;
}

/** The model's own reading of the naming rule: blanks around a name go, and a blank name is none. */
function nameKept(name: string | null): string | null {
  return name === null || name.trim() === '' ? null : name.trim();
}

function mintSequence(state: ModelState, name: string | null): ModelSequence {
  const sequence: ModelSequence = { id: `q${state.nextId}`, name: nameKept(name), steps: [] };
  state.nextId += 1;
  state.sequences.push(sequence);
  state.activeSequenceId = sequence.id;
  state.selectedStepId = null;
  return sequence;
}

function idsOf(steps: readonly ModelStep[]): readonly string[] {
  return steps.map((step) => step.id);
}

// ---------------------------------------------------------------------------
// Scenarios on steps
// ---------------------------------------------------------------------------

/** Where a step command aims: at the active sequence, at another one, or at no step at all. */
interface StepAim {
  readonly origin: 'active' | 'inactive' | 'missing';
  readonly choice: number;
}

interface StepSite {
  readonly steps: ModelStep[];
  readonly index: number;
  readonly step: ModelStep;
}

function aimedStepId(state: ModelState, aim: StepAim): string | null {
  if (aim.origin === 'missing') {
    return 'missing';
  }
  const active = activeOf(state);
  const candidates =
    aim.origin === 'active'
      ? active.steps
      : state.sequences.filter((sequence) => sequence !== active).flatMap((other) => other.steps);
  return chosen(candidates, aim.choice)?.id ?? null;
}

function siteOf(state: ModelState, stepId: string): StepSite | null {
  const { steps } = activeOf(state);
  const index = steps.findIndex((candidate) => candidate.id === stepId);
  const step = steps[index];
  return step === undefined ? null : { steps, index, step };
}

/**
 * A command on one step. It must be rejected when the step is not in the
 * active sequence, or when no effect is given because the command is invalid
 * for another reason.
 */
function onStep(
  aim: StepAim,
  toCommand: (stepId: string) => Edit,
  effect: ((site: StepSite, state: ModelState, config: Config) => readonly string[]) | null,
): Scenario {
  return (state, config) => {
    const stepId = aimedStepId(state, aim);
    if (stepId === null) {
      return null;
    }
    const site = siteOf(state, stepId);
    const applies = site !== null && effect !== null;
    return {
      command: toCommand(stepId),
      effect: applies ? () => effect(site, state, config) : null,
    };
  };
}

function appendStep(draft: Draft): Scenario {
  return (state) => ({
    command: { type: 'appendStep', draft },
    effect: isUsableDraft(draft)
      ? () => {
          const step = mintStep(state, draft);
          activeOf(state).steps.push(step);
          return [step.id];
        }
      : null,
  });
}

function insertStepAtStart(draft: Draft): Scenario {
  return (state) => ({
    command: { type: 'insertStep', draft, afterStepId: null },
    effect: isUsableDraft(draft)
      ? () => {
          const step = mintStep(state, draft);
          activeOf(state).steps.unshift(step);
          return [step.id];
        }
      : null,
  });
}

function insertStepAfter(draft: Draft, aim: StepAim): Scenario {
  return onStep(
    aim,
    (afterStepId) => ({ type: 'insertStep', draft, afterStepId }),
    isUsableDraft(draft)
      ? ({ steps, index }, state) => {
          const step = mintStep(state, draft);
          steps.splice(index + 1, 0, step);
          return [step.id];
        }
      : null,
  );
}

function removeStep(aim: StepAim): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'removeStep', stepId }),
    ({ steps, index, step }, state) => {
      steps.splice(index, 1);
      if (state.selectedStepId === step.id) {
        state.selectedStepId = null;
      }
      return [];
    },
  );
}

function moveStep(aim: StepAim, toIndex: number): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'moveStep', stepId, toIndex }),
    Number.isInteger(toIndex)
      ? ({ steps, index, step }) => {
          steps.splice(index, 1);
          steps.splice(Math.min(Math.max(toIndex, 0), steps.length), 0, step);
          return [];
        }
      : null,
  );
}

function duplicateStep(aim: StepAim, placement: 'after' | 'end' | null): Scenario {
  return onStep(
    aim,
    (stepId) =>
      placement === null
        ? { type: 'duplicateStep', stepId }
        : { type: 'duplicateStep', stepId, placement },
    ({ steps, index, step }, state) => {
      const copy = mintStep(state, step);
      steps.splice(placement === 'end' ? steps.length : index + 1, 0, copy);
      return [copy.id];
    },
  );
}

function setPayload(aim: StepAim, payload: NotePayload): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'setPayload', stepId, payload }),
    isUsablePayload(payload)
      ? ({ step }) => {
          step.payload = payload;
          return [];
        }
      : null,
  );
}

function resize(site: StepSite, state: ModelState, config: Config, length: Duration): void {
  site.step.duration = length;
  if (config.stickyDuration) {
    state.nextDuration = length;
  }
}

function setDuration(aim: StepAim, length: Duration): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'setDuration', stepId, duration: length }),
    isUsableLength(length)
      ? (site, state, config) => {
          resize(site, state, config, lowestTerms(length));
          return [];
        }
      : null,
  );
}

function stepDuration(aim: StepAim, direction: 1 | -1): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'stepDuration', stepId, direction }),
    (site, state, config) => {
      resize(site, state, config, stepOnLadder(config.ladder, site.step.duration, direction));
      return [];
    },
  );
}

function setFlag(aim: StepAim, flag: 'tie' | 'rest', value: boolean): Scenario {
  return onStep(
    aim,
    (stepId) =>
      flag === 'tie'
        ? { type: 'setTie', stepId, tie: value }
        : { type: 'setRest', stepId, rest: value },
    ({ step }) => {
      step[flag] = value;
      return [];
    },
  );
}

function toggleFlag(aim: StepAim, flag: 'tie' | 'rest'): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: flag === 'tie' ? 'toggleTie' : 'toggleRest', stepId }),
    ({ step }) => {
      step[flag] = !step[flag];
      return [];
    },
  );
}

function replaceSteps(drafts: readonly Draft[]): Scenario {
  return (state) => ({
    command: { type: 'replaceSteps', drafts },
    effect: drafts.every(isUsableDraft)
      ? () => {
          const steps = drafts.map((draft) => mintStep(state, draft));
          activeOf(state).steps = steps;
          state.selectedStepId = null;
          return idsOf(steps);
        }
      : null,
  });
}

const clearSteps: Scenario = (state) => ({
  command: { type: 'clearSteps' },
  effect: () => {
    activeOf(state).steps = [];
    state.selectedStepId = null;
    return [];
  },
});

// ---------------------------------------------------------------------------
// Scenarios on the selection and the tempo
// ---------------------------------------------------------------------------

function selectStep(aim: StepAim): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'selectStep', stepId }),
    ({ step }, state) => {
      state.selectedStepId = step.id;
      return [];
    },
  );
}

const clearSelection: Scenario = (state) => ({
  command: { type: 'selectStep', stepId: null },
  effect: () => {
    state.selectedStepId = null;
    return [];
  },
});

function toggleSelectStep(aim: StepAim): Scenario {
  return onStep(
    aim,
    (stepId) => ({ type: 'toggleSelectStep', stepId }),
    ({ step }, state) => {
      state.selectedStepId = state.selectedStepId === step.id ? null : step.id;
      return [];
    },
  );
}

function setTempo(bpm: number): Scenario {
  return (state) => ({
    command: { type: 'setTempo', bpm },
    effect: Number.isFinite(bpm)
      ? () => {
          state.tempoBpm = Math.min(MAX_TEMPO_BPM, Math.max(MIN_TEMPO_BPM, bpm));
          return [];
        }
      : null,
  });
}

// ---------------------------------------------------------------------------
// Scenarios on sequences
// ---------------------------------------------------------------------------

/** Which sequence a command names: an existing one, or one that does not exist. */
interface SequenceAim {
  readonly known: boolean;
  readonly choice: number;
}

type SequenceEffect = (sequence: ModelSequence, state: ModelState) => readonly string[];

function aimedSequenceId(state: ModelState, aim: SequenceAim): string {
  const sequence = aim.known ? chosen(state.sequences, aim.choice) : null;
  return sequence?.id ?? 'missing';
}

/** A command that names a sequence. It must be rejected when there is no such sequence. */
function onSequence(
  aim: SequenceAim,
  toCommand: (sequenceId: string) => Edit,
  effect: SequenceEffect,
): Scenario {
  return (state) => {
    const sequenceId = aimedSequenceId(state, aim);
    const sequence = state.sequences.find((candidate) => candidate.id === sequenceId);
    return {
      command: toCommand(sequenceId),
      effect: sequence === undefined ? null : () => effect(sequence, state),
    };
  };
}

/** A command that names no sequence and therefore means the active one. */
function onActiveSequence(command: Edit, effect: SequenceEffect): Scenario {
  return (state) => ({ command, effect: () => effect(activeOf(state), state) });
}

function addSequence(name: string | null, drafts: readonly Draft[] | null): Scenario {
  return (state) => ({
    // Fields the scenario leaves out must be absent from the command, not undefined.
    command: {
      type: 'addSequence',
      ...(name === null ? {} : { name }),
      ...(drafts === null ? {} : { drafts }),
    },
    effect: (drafts ?? []).every(isUsableDraft)
      ? () => {
          const sequence = mintSequence(state, name);
          sequence.steps = (drafts ?? []).map((draft) => mintStep(state, draft));
          return idsOf(sequence.steps);
        }
      : null,
  });
}

const copySequence: SequenceEffect = (source, state) => {
  const copy = mintSequence(state, source.name);
  copy.steps = source.steps.map((step) => mintStep(state, step));
  return idsOf(copy.steps);
};

function duplicateSequence(aim: SequenceAim | null): Scenario {
  return aim === null
    ? onActiveSequence({ type: 'duplicateSequence' }, copySequence)
    : onSequence(aim, (sequenceId) => ({ type: 'duplicateSequence', sequenceId }), copySequence);
}

function sequenceAt(state: ModelState, index: number): ModelSequence {
  const sequence = state.sequences[index];
  if (sequence === undefined) {
    throw new Error(`The model has no sequence at index ${index}`);
  }
  return sequence;
}

const dropSequence: SequenceEffect = (sequence, state) => {
  if (state.sequences.length === 1) {
    sequence.steps = [];
    state.selectedStepId = null;
    return [];
  }
  const index = state.sequences.indexOf(sequence);
  state.sequences.splice(index, 1);
  if (state.activeSequenceId === sequence.id) {
    state.activeSequenceId = sequenceAt(state, Math.min(index, state.sequences.length - 1)).id;
    state.selectedStepId = null;
  }
  return [];
};

function removeSequence(aim: SequenceAim | null): Scenario {
  return aim === null
    ? onActiveSequence({ type: 'removeSequence' }, dropSequence)
    : onSequence(aim, (sequenceId) => ({ type: 'removeSequence', sequenceId }), dropSequence);
}

function selectSequence(aim: SequenceAim): Scenario {
  return onSequence(
    aim,
    (sequenceId) => ({ type: 'selectSequence', sequenceId }),
    (sequence, state) => {
      if (state.activeSequenceId !== sequence.id) {
        state.activeSequenceId = sequence.id;
        state.selectedStepId = null;
      }
      return [];
    },
  );
}

function renameSequence(aim: SequenceAim, name: string | null): Scenario {
  return onSequence(
    aim,
    (sequenceId) => ({ type: 'renameSequence', sequenceId, name }),
    (sequence) => {
      sequence.name = nameKept(name);
      return [];
    },
  );
}

// ---------------------------------------------------------------------------
// Batches
// ---------------------------------------------------------------------------

/** What a replaceSequences scenario asks for: a part with or without a name of its own. */
interface WantedSequence {
  readonly name: string | null;
  readonly drafts: readonly Draft[];
}

function replaceSequences(wanted: readonly WantedSequence[]): Scenario {
  return (state) => ({
    command: {
      type: 'replaceSequences',
      // A name the scenario leaves out must be absent from the command, not undefined.
      sequences: wanted.map(({ name, drafts }) => ({ ...(name === null ? {} : { name }), drafts })),
    },
    effect: wanted.every(({ drafts }) => drafts.every(isUsableDraft))
      ? () => {
          const created: string[] = [];
          state.sequences = [];
          const parts = wanted.length === 0 ? [{ name: null, drafts: [] }] : wanted;
          for (const { name, drafts } of parts) {
            const sequence = mintSequence(state, name);
            sequence.steps = drafts.map((draft) => mintStep(state, draft));
            created.push(...idsOf(sequence.steps));
          }
          state.activeSequenceId = sequenceAt(state, 0).id;
          return created;
        }
      : null,
  });
}

/**
 * A batch of scenarios, planned one after the other against a scratch copy of
 * the model. One rejected part rejects the batch; otherwise the scratch copy
 * becomes the model.
 */
function batchOf(parts: readonly NamedScenario[]): NamedScenario {
  const plan: Scenario = (state, config) => {
    const scratch = structuredClone(state);
    const commands: Edit[] = [];
    const created: string[] = [];
    let rejected = false;
    for (const part of parts) {
      const planned = part.plan(scratch, config);
      if (planned !== null) {
        commands.push(planned.command);
        if (planned.effect === null) {
          rejected = true;
        } else {
          created.push(...planned.effect());
        }
      }
    }
    const adopt: Effect = () => {
      Object.assign(state, scratch);
      return created;
    };
    return { command: { type: 'batch', commands }, effect: rejected ? null : adopt };
  };
  return { name: `batch [${parts.map((part) => part.name).join('; ')}]`, plan };
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

function idNumber(id: string): number {
  return Number(id.slice(1));
}

function expectInvariants(state: SequencerState<NotePayload>): void {
  expect(state.sequences.length).toBeGreaterThanOrEqual(1);

  const sequenceIds = state.sequences.map((sequence) => sequence.id);
  expect(new Set(sequenceIds).size).toBe(sequenceIds.length);
  expect(sequenceIds).toContain(state.activeSequenceId);

  const activeStepIds = activeSequence(state).steps.map((step) => step.id);
  expect([null, ...activeStepIds]).toContain(state.selectedStepId);

  const steps = state.sequences.flatMap((sequence) => sequence.steps);
  const stepIds = steps.map((step) => step.id);
  expect(new Set(stepIds).size).toBe(stepIds.length);

  // duration() throws unless the value is a duration and returns it in lowest terms,
  // so one comparison checks both.
  for (const length of [state.nextDuration, ...steps.map((step) => step.duration)]) {
    expect(length).toEqual(duration(length.num, length.den));
  }
  expect(steps.every((step) => isUsablePayload(step.payload))).toBe(true);

  expect(state.tempoBpm).toBeGreaterThanOrEqual(MIN_TEMPO_BPM);
  expect(state.tempoBpm).toBeLessThanOrEqual(MAX_TEMPO_BPM);

  expect(sequenceIds.every((id) => /^q\d+$/.test(id))).toBe(true);
  expect(stepIds.every((id) => /^s\d+$/.test(id))).toBe(true);
  const idNumbers = [...sequenceIds, ...stepIds].map(idNumber);
  expect(new Set(idNumbers).size).toBe(idNumbers.length);
  expect(Math.max(...idNumbers)).toBeLessThan(state.nextId);
}

/** Every sequence and step that reads the same after the command must be the same object. */
function expectUntouchedPartsShared(
  before: SequencerState<NotePayload>,
  after: SequencerState<NotePayload>,
): void {
  const partsOf = (state: SequencerState<NotePayload>) => [
    ...state.sequences,
    ...state.sequences.flatMap((sequence) => sequence.steps),
  ];
  const partsBefore = new Map(partsOf(before).map((part) => [part.id, part]));
  for (const part of partsOf(after)) {
    const earlier = partsBefore.get(part.id);
    if (earlier !== undefined && isDeepStrictEqual(earlier, part)) {
      expect(part).toBe(earlier);
    }
  }
}

function execute(model: Model, real: Real, plan: Plan): void {
  const before = deepFreeze(real.state);
  const modelBefore = structuredClone(model.state);
  const isBatch = plan.command.type === 'batch';

  const outcome = applyCommand(model.config, before, plan.command);

  expect(outcome.changed).toBe(outcome.state !== before);
  if (plan.effect === null) {
    expect(outcome.error).toEqual(expect.any(String));
    expect(outcome.state).toBe(before);
    expect(outcome.createdStepIds).toEqual([]);
  } else {
    const expectedCreatedStepIds = plan.effect();
    expect(outcome.error).toBeNull();
    expect(outcome.state).toEqual(model.state);
    expect(outcome.createdStepIds).toEqual(expectedCreatedStepIds);
    // A command that leaves the document as it was returns the state it was given,
    // also a batch whose commands undo each other.
    expect(outcome.changed).toBe(!isDeepStrictEqual(model.state, modelBefore));
  }
  if (!isBatch) {
    expectUntouchedPartsShared(before, outcome.state);
  }
  expectInvariants(outcome.state);

  real.state = outcome.state;
}

function toModelCommand(scenario: NamedScenario): fc.Command<Model, Real> {
  return {
    check: (model) => scenario.plan(model.state, model.config) !== null,
    run: (model, real) => {
      const plan = scenario.plan(model.state, model.config);
      if (plan !== null) {
        execute(model, real, plan);
      }
    },
    toString: () => scenario.name,
  };
}

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const anyChoice = fc.nat({ max: 50 });

const anyStepAim: fc.Arbitrary<StepAim> = fc.record({
  origin: fc.oneof(
    { weight: 8, arbitrary: fc.constant<StepAim['origin']>('active') },
    { weight: 1, arbitrary: fc.constant<StepAim['origin']>('inactive') },
    { weight: 1, arbitrary: fc.constant<StepAim['origin']>('missing') },
  ),
  choice: anyChoice,
});

const anySequenceAim: fc.Arbitrary<SequenceAim> = fc.record({
  known: fc.oneof(
    { weight: 9, arbitrary: fc.constant(true) },
    { weight: 1, arbitrary: fc.constant(false) },
  ),
  choice: anyChoice,
});

// The model is compared with deep strict equality after cloning, which tells a plain
// object from one without a prototype, so the generated objects are kept plain.
const anyPayload: fc.Arbitrary<NotePayload> = fc.record(
  // Mostly three notes, so that payloads repeat; the last two are no MIDI notes at all.
  { pitch: fc.constantFrom(60, 62, 64, 60, 62, 64, 60, 62, 64, 128, 60.5) },
  { noNullPrototype: true },
);

const anyUsableLength: fc.Arbitrary<Duration> = fc.constantFrom(
  { num: 1, den: 32 },
  { num: 1, den: 8 },
  { num: 1, den: 4 },
  { num: 1, den: 3 },
  { num: 1, den: 2 },
  { num: 3, den: 4 },
  { num: 1, den: 1 },
  { num: 2, den: 8 },
  { num: -1, den: -2 },
);

const anyUnusableLength: fc.Arbitrary<Duration> = fc.constantFrom(
  { num: 0, den: 1 },
  { num: -1, den: 4 },
  { num: 1, den: 0 },
  { num: 0.5, den: 1 },
  { num: Number.NaN, den: 4 },
  { num: 1, den: 11 },
  { num: MAX_DURATION_WHOLE_NOTES + 1, den: 1 },
);

const anyLength = fc.oneof(
  { weight: 9, arbitrary: anyUsableLength },
  { weight: 1, arbitrary: anyUnusableLength },
);

const anyDraft: fc.Arbitrary<Draft> = fc.record(
  { payload: anyPayload, duration: anyLength, tie: fc.boolean(), rest: fc.boolean() },
  { requiredKeys: ['payload'], noNullPrototype: true },
);

const anyDrafts = fc.array(anyDraft, { maxLength: 3 });
// Names as a text field delivers them: some padded with blanks, some blank.
const anyName = fc.constantFrom('intro', 'verse', 'chorus', ' bridge ', '', '  ');
const anyOptionalName = fc.option(anyName, { nil: null });
const anyFlag = fc.constantFrom<'tie' | 'rest'>('tie', 'rest');
const anyDirection = fc.constantFrom<1 | -1>(1, -1);
const anyPlacement = fc.constantFrom<'after' | 'end' | null>('after', 'end', null);
const anyToIndex = fc.oneof(
  { weight: 9, arbitrary: fc.integer({ min: -3, max: 12 }) },
  { weight: 1, arbitrary: fc.constantFrom(1.5, Number.NaN) },
);
const anyTempo = fc.oneof(
  fc.double({ min: -50, max: 600, noNaN: true }),
  fc.constantFrom(120, Number.NaN, Number.POSITIVE_INFINITY),
);
const anyOptionalSequenceAim = fc.option(anySequenceAim, { nil: null });
const anyWantedSequences: fc.Arbitrary<WantedSequence[]> = fc.array(
  fc.record({ name: anyOptionalName, drafts: anyDrafts }),
  { maxLength: 3 },
);

/**
 * Every single command with how often it is tried. Commands that add steps
 * and parts weigh most, so that the runs spend their time in documents with
 * something in them.
 */
const weightedScenarios: readonly (readonly [number, fc.Arbitrary<NamedScenario>])[] = [
  [12, anyDraft.map((draft) => named('appendStep', draft, appendStep(draft)))],
  [1, anyDraft.map((draft) => named('insertStep at the start', draft, insertStepAtStart(draft)))],
  [
    2,
    fc
      .tuple(anyDraft, anyStepAim)
      .map(([draft, aim]) => named('insertStep', [draft, aim], insertStepAfter(draft, aim))),
  ],
  [2, anyStepAim.map((aim) => named('removeStep', aim, removeStep(aim)))],
  [
    4,
    fc
      .tuple(anyStepAim, anyToIndex)
      .map(([aim, toIndex]) => named('moveStep', [aim, toIndex], moveStep(aim, toIndex))),
  ],
  [
    2,
    fc
      .tuple(anyStepAim, anyPlacement)
      .map(([aim, placement]) =>
        named('duplicateStep', [aim, placement], duplicateStep(aim, placement)),
      ),
  ],
  [
    2,
    fc
      .tuple(anyStepAim, anyPayload)
      .map(([aim, payload]) => named('setPayload', [aim, payload], setPayload(aim, payload))),
  ],
  [
    3,
    fc
      .tuple(anyStepAim, anyLength)
      .map(([aim, length]) => named('setDuration', [aim, length], setDuration(aim, length))),
  ],
  [
    3,
    fc
      .tuple(anyStepAim, anyDirection)
      .map(([aim, direction]) =>
        named('stepDuration', [aim, direction], stepDuration(aim, direction)),
      ),
  ],
  [
    2,
    fc
      .tuple(anyStepAim, anyFlag, fc.boolean())
      .map(([aim, flag, value]) => named('set', [aim, flag, value], setFlag(aim, flag, value))),
  ],
  [
    2,
    fc
      .tuple(anyStepAim, anyFlag)
      .map(([aim, flag]) => named('toggle', [aim, flag], toggleFlag(aim, flag))),
  ],
  [1, anyDrafts.map((drafts) => named('replaceSteps', drafts, replaceSteps(drafts)))],
  [1, fc.constant(named('clearSteps', [], clearSteps))],
  [4, anyStepAim.map((aim) => named('selectStep', aim, selectStep(aim)))],
  [1, fc.constant(named('selectStep', null, clearSelection))],
  [2, anyStepAim.map((aim) => named('toggleSelectStep', aim, toggleSelectStep(aim)))],
  [1, anyTempo.map((bpm) => named('setTempo', bpm, setTempo(bpm)))],
  [
    2,
    fc
      .tuple(anyOptionalName, fc.option(anyDrafts, { nil: null }))
      .map(([name, drafts]) => named('addSequence', [name, drafts], addSequence(name, drafts))),
  ],
  [2, anyOptionalSequenceAim.map((aim) => named('duplicateSequence', aim, duplicateSequence(aim)))],
  [2, anyOptionalSequenceAim.map((aim) => named('removeSequence', aim, removeSequence(aim)))],
  [4, anySequenceAim.map((aim) => named('selectSequence', aim, selectSequence(aim)))],
  [
    1,
    fc
      .tuple(anySequenceAim, anyOptionalName)
      .map(([aim, name]) => named('renameSequence', [aim, name], renameSequence(aim, name))),
  ],
  [
    1,
    anyWantedSequences.map((wanted) => named('replaceSequences', wanted, replaceSequences(wanted))),
  ],
];

const anySingleScenario = fc.oneof(
  ...weightedScenarios.map(([weight, arbitrary]) => ({ weight, arbitrary })),
);
const anyInnerBatch = fc.array(anySingleScenario, { maxLength: 3 }).map(batchOf);
const anyBatchPart = fc.oneof(
  { weight: 4, arbitrary: anySingleScenario },
  { weight: 1, arbitrary: anyInnerBatch },
);
const anyBatch = fc.array(anyBatchPart, { maxLength: 5 }).map(batchOf);
const anyScenario = fc.oneof(
  { weight: 9, arbitrary: anySingleScenario },
  { weight: 1, arbitrary: anyBatch },
);

const anyRun = fc.commands([anyScenario.map(toModelCommand)], { maxCommands: 80, size: 'max' });

function configWith(stickyDuration: boolean): Config {
  return { ...noteSequencerConfig(), stickyDuration };
}

// ---------------------------------------------------------------------------

describe('applyCommand against a model', () => {
  it('matches the model, keeps every invariant and returns the same state when nothing changes', () => {
    fc.assert(
      fc.property(anyRun, fc.boolean(), (commands, stickyDuration) => {
        const config = configWith(stickyDuration);
        const state = createInitialState(config);
        fc.modelRun(
          () => ({ model: { config, state: modelOf(state) }, real: { state } }),
          commands,
        );
      }),
      { numRuns: 200 },
    );
    // Two hundred runs of up to fifty commands each: seconds, and more with coverage switched on.
  }, 30_000);
});
