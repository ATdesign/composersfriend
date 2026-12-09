/**
 * Plays the store's active sequence as a loop.
 *
 * The player compiles the active sequence, gives the transport one callback
 * per step and turns the compiled events into note-on and note-off calls on
 * the sinks. It reads the store and listens to it but never dispatches: the
 * playhead it reports is not the selection.
 *
 * Two rules complete the tie rules of compile.ts:
 *
 *  5. When playback starts strictly inside an event (the selected step is a
 *     tied continuation), the remainder of that note sounds at once.
 *  6. When the sequence is edited while it plays, what is sounding is
 *     re-timed: it keeps ringing when the event under the playhead still has
 *     those pitches, otherwise it is released and that event takes over.
 *
 * A transport's position and its callbacks need not agree to the last digit,
 * and a look-ahead transport calls back before the sound is due. The player
 * therefore keeps its own books: which step's callback ran last and for which
 * audio time, and when the sound last changed. From these it knows whether
 * the step under the transport has been struck yet, never strikes a step twice
 * for one instant, and never sends the sinks a call timed before an earlier one.
 *
 * While stopped the player can also sound a single step once, so that a click
 * on a step is heard. Such a preview is handed to the sinks whole, its release
 * queued behind its attack, because the player owns no timer. Whatever would
 * collide with a preview that still rings (the next preview, playback, Stop)
 * silences the sinks first.
 */

import { createSignal, type Unsubscribe } from '../bus/signal.ts';
import { transposePitches } from '../pitch/pitch.ts';
import type { MidiNote } from '../pitch/types.ts';
import { durationToSeconds } from '../time/duration.ts';
import { fractionToNumber } from '../time/fraction.ts';
import { activeSequence, findStep } from './commands.ts';
import { compile, spanAt, spanOf } from './compile.ts';
import type {
  CompiledTimeline,
  NoteSink,
  Player,
  PlayerOptions,
  PlayerState,
  Sequence,
  SequenceId,
  Step,
  StepId,
  StepSpan,
} from './types.ts';

/**
 * Where the playhead lands in a step that was shortened to less than the time
 * already played in it, as a share of the step's new length: just before its
 * end, so that the step is still the one playing and the next follows at once.
 */
const SHORTENED_STEP_LANDING = 0.999;

const STOPPED: PlayerState = Object.freeze({ status: 'stopped' });
const SILENCE: readonly MidiNote[] = Object.freeze([]);

/** What is being played: the sequence the timeline was compiled from, that timeline, and the tempo. */
interface Playback<P> {
  readonly sequence: Sequence<P>;
  readonly timeline: CompiledTimeline<P>;
  readonly tempoBpm: number;
}

/** A point of a timeline: a step, and how far into it in whole notes. */
interface Landing {
  readonly span: StepSpan;
  readonly offset: number;
}

/** The step whose scheduled callback ran last, and the audio time that callback was for. */
interface Arrival {
  readonly stepId: StepId;
  readonly audioTime: number;
}

type SinkCall = (sink: NoteSink) => void;

function samePitches(a: readonly MidiNote[], b: readonly MidiNote[]): boolean {
  return a.length === b.length && a.every((pitch, index) => pitch === b[index]);
}

function playingAt(sequenceId: SequenceId, span: StepSpan | null): PlayerState {
  return {
    status: 'playing',
    sequenceId,
    playheadStepId: span?.stepId ?? null,
    eventIndex: span?.eventIndex ?? null,
  };
}

function atStartOf(span: StepSpan): Landing {
  return { span, offset: 0 };
}

function positionOf(landing: Landing): number {
  return fractionToNumber(landing.span.start) + landing.offset;
}

/**
 * Where playback starts: at the selected step when the timeline has it,
 * otherwise at the first step. Null when there is no step to start at.
 */
function startOf<P>(timeline: CompiledTimeline<P>, selectedStepId: StepId | null): Landing | null {
  const selected = selectedStepId === null ? null : spanOf(timeline, selectedStepId);
  const span = selected ?? timeline.spans[0];
  return span === undefined ? null : atStartOf(span);
}

function keepInsideStep(offset: number, stepLength: number): number {
  return offset < stepLength ? offset : stepLength * SHORTENED_STEP_LANDING;
}

/**
 * True when a landing lies strictly inside its event, so that no callback of
 * the schedule will strike that event before its next pass: it is past the
 * start of its step, or the step is a tied continuation of an earlier one.
 * Decided from the offset and the tie, never by comparing rounded positions.
 */
function isUnderWay(landing: Landing): boolean {
  return landing.offset > 0 || landing.span.tied;
}

/**
 * Creates a stopped player for the store's active sequence.
 * @throws RangeError when transposeSemitones is not a whole number.
 */
export function createPlayer<P>(options: PlayerOptions<P>): Player {
  const { store, transport, sinks } = options;
  const kind = store.config.kind;
  const transposeSemitones = options.transposeSemitones ?? 0;
  if (!Number.isInteger(transposeSemitones)) {
    throw new RangeError(
      `A transposition is a whole number of semitones, got ${transposeSemitones}`,
    );
  }
  const stateChanged = createSignal<PlayerState>();

  let state: PlayerState = STOPPED;
  let playback: Playback<P> | null = null;
  /** The pitches the sinks were told to sound and have not yet been told to release. */
  let sounding: readonly MidiNote[] = SILENCE;
  /** The audio time of the last change of `sounding`. Later than now while that change is still queued. */
  let soundChangedAt = Number.NEGATIVE_INFINITY;
  /** Null until the first callback of a playback runs, and after a jump to a step that is still due. */
  let reached: Arrival | null = null;
  /** Grows whenever the schedule is replaced or dropped; older callbacks then do nothing. */
  let generation = 0;
  /** The audio time at which the last preview is released. Not later than now when none rings. */
  let previewEndsAt = Number.NEGATIVE_INFINITY;
  let disposed = false;

  function setState(next: PlayerState): void {
    state = next;
    stateChanged.emit(next);
  }

  /**
   * Hands the calls to every sink, one call after the other. A sink that throws
   * does not keep the others from being told; the first error is rethrown
   * afterwards. A sink that ends or restarts playback from inside a call ends
   * the round: whatever followed belongs to a schedule that is gone.
   */
  function tellEverySink(calls: readonly SinkCall[]): void {
    const toldIn = generation;
    const errors: unknown[] = [];
    const round = calls.flatMap((call) => sinks.map((sink) => (): void => call(sink)));
    for (const tell of round) {
      if (generation !== toldIn) {
        break;
      }
      try {
        tell();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw errors[0];
    }
  }

  /**
   * Releases whatever is sounding and sounds the given pitches instead. The
   * books are updated before the sinks are told, so that a sink that throws or
   * stops playback cannot leave them describing a sound that never was.
   */
  function switchSoundTo(pitches: readonly MidiNote[], audioTime: number): void {
    const released = sounding;
    // Never earlier than the change before: the sinks get their calls in time order.
    const time = Math.max(audioTime, soundChangedAt);
    sounding = pitches;
    soundChangedAt = time;
    const calls: SinkCall[] = [];
    if (released.length > 0) {
      calls.push((sink) => sink.noteOff(released, time));
    }
    if (pitches.length > 0) {
      calls.push((sink) => sink.noteOn(pitches, time));
    }
    tellEverySink(calls);
  }

  /** The pitches of the event a step belongs to, as the sinks hear them; none for a rest. */
  function pitchesToSound(timeline: CompiledTimeline<P>, span: StepSpan): readonly MidiNote[] {
    const written = timeline.events[span.eventIndex]?.pitches ?? SILENCE;
    return transposePitches(written, transposeSemitones);
  }

  /** True while the schedule has run ahead of the audio clock: the last arrival is not audible yet. */
  function scheduleRunsAhead(): boolean {
    return reached !== null && reached.audioTime > transport.now();
  }

  /**
   * True when the callback of the step has run, so that the transport's
   * position inside the step can be taken at its word. False for a step the
   * transport already reports although its callback is still due (a position
   * on a step boundary, or a rounding error past it).
   */
  function hasArrivedAt(span: StepSpan): boolean {
    return reached !== null && (reached.stepId === span.stepId || scheduleRunsAhead());
  }

  /**
   * Brings the sound in line with a point the transport was just moved to
   * (rules 5 and 6). What rings is left alone when the event there has the
   * same pitches: the schedule releases it at the next event. An event that
   * starts exactly there is left to its scheduled callback.
   */
  function retimeSoundAt(timeline: CompiledTimeline<P>, landing: Landing): void {
    if (soundChangedAt > transport.now()) {
      // The last change is still queued in the sinks, so nothing audible is wrong yet.
      // The callbacks of the new schedule settle what follows.
      return;
    }
    const pitches = pitchesToSound(timeline, landing.span);
    if (!samePitches(pitches, sounding)) {
      switchSoundTo(isUnderWay(landing) ? pitches : SILENCE, transport.now());
    }
  }

  /**
   * What a scheduled callback does to the sound. A step that starts an event
   * strikes it; a step whose tie took effect leaves the sound alone.
   */
  function arriveAt(timeline: CompiledTimeline<P>, span: StepSpan, audioTime: number): void {
    // After an edit made the instant a step starts, the new schedule delivers that step
    // again for the same audio time. That is the same arrival, not a second attack.
    const isRepeat =
      reached !== null && reached.stepId === span.stepId && audioTime <= reached.audioTime;
    if (!isRepeat) {
      reached = { stepId: span.stepId, audioTime };
    }
    if (span.tied) {
      return;
    }
    const pitches = pitchesToSound(timeline, span);
    if (!(isRepeat && samePitches(pitches, sounding))) {
      switchSoundTo(pitches, audioTime);
    }
  }

  /** Gives the transport one callback per step: it changes the sound, then moves the playhead. */
  function scheduleSteps(current: Playback<P>): void {
    const scheduledIn = generation;
    const isCurrent = (): boolean => scheduledIn === generation;
    for (const span of current.timeline.spans) {
      transport.schedule(fractionToNumber(span.start), (audioTime) => {
        if (!isCurrent()) {
          return;
        }
        arriveAt(current.timeline, span, audioTime);
        transport.atAudioTime(audioTime, () => {
          if (isCurrent()) {
            setState(playingAt(current.sequence.id, span));
          }
        });
      });
    }
  }

  /** Points the transport at a timeline and a point in it, replacing the schedule. */
  function follow(next: Playback<P>, landing: Landing): void {
    generation += 1;
    playback = next;
    transport.clearSchedule();
    transport.setTempo(next.tempoBpm);
    transport.setLoopLength(fractionToNumber(next.timeline.total));
    transport.seek(positionOf(landing));
    scheduleSteps(next);
  }

  /**
   * Silences a preview that still rings or whose release is still queued, so
   * that it can neither sound into what comes next nor release a note of it.
   */
  function cutPreview(): void {
    if (previewEndsAt <= transport.now()) {
      return;
    }
    previewEndsAt = Number.NEGATIVE_INFINITY;
    tellEverySink([(sink) => sink.allNotesOff()]);
  }

  /** The pitches a step sounds on its own, as the sinks hear them; none for a rest. */
  function pitchesOfStep(step: Step<P>): readonly MidiNote[] {
    return step.rest ? SILENCE : transposePitches(kind.pitches(step.payload), transposeSemitones);
  }

  function previewStep(stepId: StepId): boolean {
    if (disposed || playback !== null) {
      return false;
    }
    const storeState = store.getState();
    const step = findStep(storeState, stepId);
    if (step === null) {
      return false;
    }
    // A rest is heard too: it ends the preview before it.
    cutPreview();
    const pitches = pitchesOfStep(step);
    if (pitches.length === 0) {
      return false;
    }
    const from = transport.now();
    const until = from + durationToSeconds(step.duration, storeState.tempoBpm);
    // On the books before the sinks are told, so that a sink that throws leaves a preview that can be cut.
    previewEndsAt = until;
    tellEverySink([(sink) => sink.noteOn(pitches, from), (sink) => sink.noteOff(pitches, until)]);
    return true;
  }

  function stop(): void {
    if (playback === null) {
      cutPreview();
      return;
    }
    generation += 1;
    playback = null;
    reached = null;
    sounding = SILENCE;
    soundChangedAt = Number.NEGATIVE_INFINITY;
    transport.stop();
    transport.clearSchedule();
    try {
      tellEverySink([(sink) => sink.allNotesOff()]);
    } finally {
      setState(STOPPED);
    }
  }

  function play(): boolean {
    if (disposed) {
      return false;
    }
    if (playback !== null) {
      return true;
    }
    const storeState = store.getState();
    const sequence = activeSequence(storeState);
    const timeline = compile(sequence, kind);
    const start = startOf(timeline, storeState.selectedStepId);
    if (start === null) {
      return false;
    }
    cutPreview();
    follow({ sequence, timeline, tempoBpm: storeState.tempoBpm }, start);
    // The state is in place before the transport starts, in case it calls back at once.
    state = playingAt(sequence.id, null);
    retimeSoundAt(timeline, start);
    transport.start();
    // Announced last: a listener that answers with stop() finds a transport it can stop.
    stateChanged.emit(state);
    return true;
  }

  /**
   * Where the playhead goes when the playing sequence was edited: the same
   * point of the same step while that step exists, otherwise the start of the
   * step that took its place. Null when there is neither.
   */
  function landingAfterEdit(
    before: CompiledTimeline<P>,
    after: CompiledTimeline<P>,
  ): Landing | null {
    const position = transport.position();
    const played = spanAt(before, position);
    if (played === null) {
      return null;
    }
    const kept = spanOf(after, played.stepId);
    if (kept === null) {
      const replacement = after.spans[played.stepIndex];
      return replacement === undefined ? null : atStartOf(replacement);
    }
    if (!hasArrivedAt(played)) {
      // Its callback is still due, so the transport is put exactly where that callback fires.
      return atStartOf(kept);
    }
    const offset = position - fractionToNumber(played.start);
    return { span: kept, offset: keepInsideStep(offset, fractionToNumber(kept.length)) };
  }

  /** Keeps playing through an edit of the active sequence, or a switch to another one. */
  function resynchronise(before: Playback<P>, sequence: Sequence<P>, tempoBpm: number): void {
    const timeline = compile(sequence, kind);
    const first = timeline.spans[0];
    if (first === undefined) {
      stop();
      return;
    }
    const isSameSequence = sequence.id === before.sequence.id;
    const carried = isSameSequence ? landingAfterEdit(before.timeline, timeline) : null;
    const landing = carried ?? atStartOf(first);
    if (!isSameSequence || !hasArrivedAt(landing.span)) {
      reached = null;
    }
    follow({ sequence, timeline, tempoBpm }, landing);
    retimeSoundAt(timeline, landing);
    setState(playingAt(sequence.id, landing.span));
  }

  /**
   * Follows the store while playing. It looks at the state the store has now,
   * not at the one the notification is about: a listener that ran earlier may
   * have dispatched again, or started playback from the newer state.
   */
  function onStoreChanged(): void {
    const playing = playback;
    if (playing === null) {
      return;
    }
    const storeState = store.getState();
    const sequence = activeSequence(storeState);
    // A rename gives the sequence a new object but the same steps: nothing that plays changed.
    const playsOtherSteps =
      sequence.id !== playing.sequence.id || sequence.steps !== playing.sequence.steps;
    if (playsOtherSteps) {
      resynchronise(playing, sequence, storeState.tempoBpm);
    } else if (storeState.tempoBpm !== playing.tempoBpm) {
      transport.setTempo(storeState.tempoBpm);
      playback = { ...playing, tempoBpm: storeState.tempoBpm };
    }
  }

  const unsubscribeFromStore: Unsubscribe = store.subscribe(onStoreChanged);

  return {
    getState(): PlayerState {
      return state;
    },

    subscribe(listener: (state: PlayerState) => void): Unsubscribe {
      return stateChanged.subscribe(listener);
    },

    play,

    stop,

    toggle(): void {
      if (playback === null) {
        play();
      } else {
        stop();
      }
    },

    previewStep,

    dispose(): void {
      // Final before anything is announced: a listener that throws on the last
      // "stopped", or answers it with play(), finds a player that is already gone.
      disposed = true;
      unsubscribeFromStore();
      stop();
    },
  };
}
