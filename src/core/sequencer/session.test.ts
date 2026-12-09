import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createSignal } from '../bus/signal.ts';
import { createSession } from './session.ts';
import type {
  Player,
  PlayerState,
  Recorder,
  RecorderState,
  Session,
  SessionState,
  StepId,
} from './types.ts';

// ---------------------------------------------------------------------------
// Hand-driven stand-ins for the player and the recorder
// ---------------------------------------------------------------------------

interface FakePlayer {
  readonly player: Player;
  /** When false, play() fails the way it does for an empty sequence. */
  hasSomethingToPlay: boolean;
  /** Every call the session made, in order. */
  readonly calls: string[];
  /** Moves the playhead, as playback does when it reaches a step. */
  reachStep(stepId: StepId, eventIndex: number): void;
  listenerCount(): number;
}

function createFakePlayer(): FakePlayer {
  const stateChanged = createSignal<PlayerState>();
  let state: PlayerState = { status: 'stopped' };

  function setState(next: PlayerState): void {
    state = next;
    stateChanged.emit(next);
  }

  const fake: FakePlayer = {
    player: {
      getState: () => state,
      subscribe: (listener) => stateChanged.subscribe(listener),
      play() {
        fake.calls.push('play');
        if (state.status === 'stopped' && fake.hasSomethingToPlay) {
          setState({ status: 'playing', sequenceId: 'q1', playheadStepId: null, eventIndex: null });
        }
        return state.status === 'playing';
      },
      stop() {
        fake.calls.push('stop');
        if (state.status === 'playing') {
          setState({ status: 'stopped' });
        }
      },
      toggle() {
        fake.calls.push('toggle');
      },
      previewStep(stepId) {
        fake.calls.push(`preview(${stepId})`);
        return state.status === 'stopped';
      },
      dispose() {
        fake.calls.push('dispose');
      },
    },
    hasSomethingToPlay: true,
    calls: [],
    reachStep(stepId, eventIndex) {
      setState({ status: 'playing', sequenceId: 'q1', playheadStepId: stepId, eventIndex });
    },
    listenerCount: () => stateChanged.listenerCount,
  };
  return fake;
}

interface FakeRecorder {
  readonly recorder: Recorder<unknown>;
  /** When false, start() fails the way it does for a kind without pitch input. */
  canRecord: boolean;
  /** Every call the session made, in order, with the time given to stop. */
  readonly calls: string[];
  /** Captures one more note and holds it, as an accepted noteOn does. */
  captureNote(): void;
  /** Lets one held key go, as a noteOff for it does. */
  releaseNote(): void;
  /** The step ids stop() reports as appended by the take. */
  appendedStepIds: readonly StepId[];
  listenerCount(): number;
}

function createFakeRecorder(): FakeRecorder {
  const stateChanged = createSignal<RecorderState>();
  let state: RecorderState = { status: 'idle' };

  function setState(next: RecorderState): void {
    state = next;
    stateChanged.emit(next);
  }

  function endTake(): void {
    if (state.status === 'recording') {
      setState({ status: 'idle' });
    }
  }

  const fake: FakeRecorder = {
    recorder: {
      getState: () => state,
      subscribe: (listener) => stateChanged.subscribe(listener),
      start() {
        fake.calls.push('start');
        if (state.status === 'recording' || !fake.canRecord) {
          return false;
        }
        setState({ status: 'recording', capturedNotes: 0, heldNotes: 0 });
        return true;
      },
      noteOn() {
        fake.captureNote();
      },
      noteOff() {},
      stop(timeMs) {
        fake.calls.push(`stop(${timeMs ?? ''})`);
        endTake();
        return fake.appendedStepIds;
      },
      cancel() {
        fake.calls.push('cancel');
        endTake();
      },
      takeSoFar: () => [],
    },
    canRecord: true,
    appendedStepIds: [],
    calls: [],
    captureNote() {
      if (state.status === 'recording') {
        setState({
          status: 'recording',
          capturedNotes: state.capturedNotes + 1,
          heldNotes: state.heldNotes + 1,
        });
      }
    },
    releaseNote() {
      if (state.status === 'recording' && state.heldNotes > 0) {
        setState({ ...state, heldNotes: state.heldNotes - 1 });
      }
    },
    listenerCount: () => stateChanged.listenerCount,
  };
  return fake;
}

interface Setup {
  readonly session: Session;
  readonly player: FakePlayer;
  readonly recorder: FakeRecorder;
  /** Every state the session told its subscribers, in order. */
  readonly heard: SessionState[];
}

function createSetup(): Setup {
  const player = createFakePlayer();
  const recorder = createFakeRecorder();
  const session = createSession(player.player, recorder.recorder);
  const heard: SessionState[] = [];
  session.subscribe((state) => heard.push(state));
  return { session, player, recorder, heard };
}

// ---------------------------------------------------------------------------

describe('createSession', () => {
  it('is stopped while neither side runs', () => {
    const { session } = createSetup();

    expect(session.getState()).toEqual({ status: 'stopped' });
  });

  it('takes over what already runs when it is created', () => {
    const player = createFakePlayer();
    const recorder = createFakeRecorder();
    player.player.play();

    const session = createSession(player.player, recorder.recorder);

    expect(session.getState()).toEqual({ status: 'playing', playheadStepId: null });
  });

  describe('play', () => {
    it('starts the player and reports playing', () => {
      const { session, player, heard } = createSetup();

      expect(session.play()).toBe(true);

      expect(player.calls).toEqual(['play']);
      expect(session.getState()).toEqual({ status: 'playing', playheadStepId: null });
      expect(heard).toEqual([{ status: 'playing', playheadStepId: null }]);
    });

    it('returns false and stays stopped when the player has nothing to play', () => {
      const { session, player, heard } = createSetup();
      player.hasSomethingToPlay = false;

      expect(session.play()).toBe(false);

      expect(session.getState()).toEqual({ status: 'stopped' });
      expect(heard).toEqual([]);
    });

    it('is refused while recording, without asking the player', () => {
      const { session, player } = createSetup();
      session.record();
      player.calls.length = 0;

      expect(session.play()).toBe(false);

      expect(player.calls).toEqual([]);
      expect(session.getState()).toEqual({ status: 'recording', capturedNotes: 0, heldNotes: 0 });
    });

    it('returns what the player returns while already playing', () => {
      const { session } = createSetup();
      session.play();

      expect(session.play()).toBe(true);
    });
  });

  describe('record', () => {
    it('starts a take and reports recording', () => {
      const { session, recorder, heard } = createSetup();

      expect(session.record()).toBe(true);

      expect(recorder.calls).toEqual(['start']);
      expect(session.getState()).toEqual({ status: 'recording', capturedNotes: 0, heldNotes: 0 });
      expect(heard).toEqual([{ status: 'recording', capturedNotes: 0, heldNotes: 0 }]);
    });

    it('has the stopped player cut a preview, so that none rings into the take', () => {
      const { session, player } = createSetup();

      session.record();

      expect(player.calls).toEqual(['stop']);
    });

    it('returns false and stays stopped when the recorder cannot start', () => {
      const { session, recorder, heard } = createSetup();
      recorder.canRecord = false;

      expect(session.record()).toBe(false);

      expect(session.getState()).toEqual({ status: 'stopped' });
      expect(heard).toEqual([]);
    });

    it('is refused while playing, without asking the recorder', () => {
      const { session, recorder } = createSetup();
      session.play();

      expect(session.record()).toBe(false);

      expect(recorder.calls).toEqual([]);
      expect(session.getState()).toEqual({ status: 'playing', playheadStepId: null });
    });

    it('returns false while a take is already running', () => {
      const { session, recorder } = createSetup();
      session.record();
      recorder.captureNote();

      expect(session.record()).toBe(false);

      expect(session.getState()).toEqual({ status: 'recording', capturedNotes: 1, heldNotes: 1 });
    });
  });

  describe('stop', () => {
    it('stops playback and leaves the recorder alone', () => {
      const { session, player, recorder } = createSetup();
      session.play();

      session.stop();

      expect(player.calls).toEqual(['play', 'stop']);
      expect(recorder.calls).toEqual([]);
      expect(session.getState()).toEqual({ status: 'stopped' });
    });

    it('ends the take at the given time and leaves the player alone', () => {
      const { session, player, recorder } = createSetup();
      session.record();
      player.calls.length = 0;

      session.stop(1_500);

      expect(recorder.calls).toEqual(['start', 'stop(1500)']);
      expect(player.calls).toEqual([]);
      expect(session.getState()).toEqual({ status: 'stopped' });
    });

    it('ends the take without a time when none is given', () => {
      const { session, recorder } = createSetup();
      session.record();

      session.stop();

      expect(recorder.calls).toEqual(['start', 'stop()']);
    });

    it('only has the player cut a preview while stopped', () => {
      const { session, player, recorder, heard } = createSetup();

      session.stop(1_000);

      expect(player.calls).toEqual(['stop']);
      expect(recorder.calls).toEqual([]);
      expect(heard).toEqual([]);
    });

    it('allows the other side to start afterwards', () => {
      const { session } = createSetup();
      session.play();
      session.stop();

      expect(session.record()).toBe(true);
      session.stop();
      expect(session.play()).toBe(true);
    });

    it('returns the ids of the steps the take appended', () => {
      const { session, recorder } = createSetup();
      recorder.appendedStepIds = ['s7', 's8'];
      session.record();

      expect(session.stop(1_000)).toEqual(['s7', 's8']);
    });

    it('returns no ids when it stops playback, or nothing at all', () => {
      const { session, recorder } = createSetup();
      recorder.appendedStepIds = ['s7'];

      expect(session.stop()).toEqual([]);
      session.play();
      expect(session.stop()).toEqual([]);
    });

    it('leaves playback alone that a subscriber starts when the take has ended', () => {
      const { session, player } = createSetup();
      let wasRecording = false;
      session.subscribe((state) => {
        if (wasRecording && state.status === 'stopped') {
          session.play();
        }
        wasRecording = state.status === 'recording';
      });
      session.record();
      player.calls.length = 0;

      session.stop(1_000);

      expect(player.calls).toEqual(['play']);
      expect(session.getState().status).toBe('playing');
    });
  });

  describe('previewStep', () => {
    it('has the player sound the step while stopped', () => {
      const { session, player, heard } = createSetup();

      expect(session.previewStep('s3')).toBe(true);

      expect(player.calls).toEqual(['preview(s3)']);
      expect(heard).toEqual([]);
    });

    it('returns false when the player sounds nothing, as it does while playing', () => {
      const { session } = createSetup();
      session.play();

      expect(session.previewStep('s3')).toBe(false);
    });

    it('is refused while recording, without asking the player', () => {
      const { session, player } = createSetup();
      session.record();
      player.calls.length = 0;

      expect(session.previewStep('s3')).toBe(false);

      expect(player.calls).toEqual([]);
    });

    it('works without a recorder', () => {
      const player = createFakePlayer();
      const session = createSession(player.player, null);

      expect(session.previewStep('s3')).toBe(true);
    });
  });

  describe('togglePlay', () => {
    it('starts playback when stopped and stops it when playing', () => {
      const { session, player } = createSetup();

      session.togglePlay();
      expect(session.getState().status).toBe('playing');

      session.togglePlay();
      expect(session.getState()).toEqual({ status: 'stopped' });
      expect(player.calls).toEqual(['play', 'stop']);
    });

    it('does nothing while recording', () => {
      const { session, player } = createSetup();
      session.record();
      player.calls.length = 0;

      session.togglePlay();

      expect(player.calls).toEqual([]);
      expect(session.getState().status).toBe('recording');
    });
  });

  describe('toggleRecord', () => {
    it('starts a take when stopped and ends it at the given time when recording', () => {
      const { session, recorder } = createSetup();

      session.toggleRecord();
      expect(session.getState().status).toBe('recording');

      session.toggleRecord(2_000);
      expect(session.getState()).toEqual({ status: 'stopped' });
      expect(recorder.calls).toEqual(['start', 'stop(2000)']);
    });

    it('does nothing while playing', () => {
      const { session, recorder } = createSetup();
      session.play();

      session.toggleRecord();

      expect(recorder.calls).toEqual([]);
      expect(session.getState().status).toBe('playing');
    });
  });

  describe('without a recorder', () => {
    it('plays and stops, and never records', () => {
      const player = createFakePlayer();
      const session = createSession(player.player, null);

      expect(session.record()).toBe(false);
      session.toggleRecord();
      expect(session.getState()).toEqual({ status: 'stopped' });

      expect(session.play()).toBe(true);
      expect(session.stop()).toEqual([]);
      session.dispose();
      expect(player.listenerCount()).toBe(0);
    });
  });

  describe('subscribers', () => {
    it('hear the playhead move', () => {
      const { session, player, heard } = createSetup();
      session.play();

      player.reachStep('s1', 0);
      player.reachStep('s2', 1);

      expect(heard).toEqual([
        { status: 'playing', playheadStepId: null },
        { status: 'playing', playheadStepId: 's1' },
        { status: 'playing', playheadStepId: 's2' },
      ]);
    });

    it('hear the number of captured notes grow', () => {
      const { session, recorder, heard } = createSetup();
      session.record();

      recorder.captureNote();
      recorder.captureNote();

      expect(heard).toEqual([
        { status: 'recording', capturedNotes: 0, heldNotes: 0 },
        { status: 'recording', capturedNotes: 1, heldNotes: 1 },
        { status: 'recording', capturedNotes: 2, heldNotes: 2 },
      ]);
    });

    it('hear a key come up, so that a view of the take knows a note has its length', () => {
      const { session, recorder, heard } = createSetup();
      session.record();
      recorder.captureNote();

      recorder.releaseNote();

      expect(heard.at(-1)).toEqual({ status: 'recording', capturedNotes: 1, heldNotes: 0 });
      expect(heard).toHaveLength(3);
    });

    it('hear playback that ends by itself', () => {
      const { session, player, heard } = createSetup();
      session.play();

      player.player.stop();

      expect(heard.at(-1)).toEqual({ status: 'stopped' });
      expect(session.getState()).toEqual({ status: 'stopped' });
    });

    it('hear nothing when a change on one side leaves the combined state as it was', () => {
      const { session, player, heard } = createSetup();
      session.play();
      player.reachStep('s1', 0);
      const before = session.getState();

      // The same step again with another event index: nothing the transport state shows.
      player.reachStep('s1', 1);

      expect(heard).toHaveLength(2);
      expect(session.getState()).toBe(before);
    });

    it('hear nothing more after unsubscribing', () => {
      const { session, player } = createSetup();
      const heard: SessionState[] = [];
      const unsubscribe = session.subscribe((state) => heard.push(state));
      session.play();

      unsubscribe();
      player.reachStep('s1', 0);

      expect(heard).toEqual([{ status: 'playing', playheadStepId: null }]);
    });
  });

  describe('when both sides run because one was started outside the session', () => {
    it('reports recording', () => {
      const { session, player, recorder } = createSetup();
      session.record();
      recorder.captureNote();

      player.player.play();

      expect(session.getState()).toEqual({ status: 'recording', capturedNotes: 1, heldNotes: 1 });
    });

    it('stops both', () => {
      const { session, player, recorder } = createSetup();
      session.record();
      player.player.play();

      session.stop(2_000);

      expect(recorder.recorder.getState()).toEqual({ status: 'idle' });
      expect(player.player.getState()).toEqual({ status: 'stopped' });
      expect(session.getState()).toEqual({ status: 'stopped' });
    });

    it('reports playing once the take has ended and playback goes on', () => {
      const { session, player, recorder } = createSetup();
      session.record();
      player.player.play();

      recorder.recorder.cancel();

      expect(session.getState()).toEqual({ status: 'playing', playheadStepId: null });
    });
  });

  describe('dispose', () => {
    it('stops playback and tells the subscribers one last time', () => {
      const { session, player, heard } = createSetup();
      session.play();

      session.dispose();

      expect(player.player.getState()).toEqual({ status: 'stopped' });
      expect(heard.at(-1)).toEqual({ status: 'stopped' });
      expect(session.getState()).toEqual({ status: 'stopped' });
    });

    it('discards a running take instead of appending it', () => {
      const { session, recorder } = createSetup();
      session.record();
      recorder.captureNote();

      session.dispose();

      expect(recorder.calls).toEqual(['start', 'cancel']);
      expect(session.getState()).toEqual({ status: 'stopped' });
    });

    it('lets go of the player and the recorder without disposing them', () => {
      const { session, player, recorder } = createSetup();

      session.dispose();

      expect(player.listenerCount()).toBe(0);
      expect(recorder.listenerCount()).toBe(0);
      expect(player.calls).toEqual([]);
      expect(recorder.calls).toEqual([]);
    });

    it('refuses to play, record or preview afterwards', () => {
      const { session, player, recorder } = createSetup();
      session.dispose();

      expect(session.play()).toBe(false);
      expect(session.record()).toBe(false);
      expect(session.previewStep('s3')).toBe(false);

      expect(player.calls).toEqual([]);
      expect(recorder.calls).toEqual([]);
    });

    it('no longer stops or reports what is started elsewhere afterwards', () => {
      const { session, player, heard } = createSetup();
      session.dispose();

      player.player.play();
      session.stop();

      expect(player.player.getState().status).toBe('playing');
      expect(session.getState()).toEqual({ status: 'stopped' });
      expect(heard).toEqual([]);
    });

    it('may be called twice', () => {
      const { session, player } = createSetup();
      session.play();

      session.dispose();
      session.dispose();

      expect(player.calls).toEqual(['play', 'stop']);
    });
  });

  describe('any order of button presses and events', () => {
    type Running = 'nothing' | 'player' | 'recorder';

    interface Model {
      running: Running;
    }

    type SessionCommand = fc.Command<Model, Setup>;

    const STATUS_WHEN_RUNNING: Record<Running, SessionState['status']> = {
      nothing: 'stopped',
      player: 'playing',
      recorder: 'recording',
    };

    function expectRealToMatch(model: Model, real: Setup): void {
      const playing = real.player.player.getState().status === 'playing';
      const recording = real.recorder.recorder.getState().status === 'recording';

      expect(real.session.getState().status).toBe(STATUS_WHEN_RUNNING[model.running]);
      expect(playing).toBe(model.running === 'player');
      expect(recording).toBe(model.running === 'recorder');
      // Every change was announced, and nothing was announced twice in a row.
      expect(real.heard.at(-1) ?? { status: 'stopped' }).toEqual(real.session.getState());
      for (const [index, state] of real.heard.entries()) {
        expect(state).not.toEqual(real.heard[index - 1] ?? { status: 'stopped' });
      }
    }

    function sessionCommand(
      name: string,
      act: (model: Model, real: Setup) => void,
    ): SessionCommand {
      return {
        check: () => true,
        run(model, real) {
          act(model, real);
          expectRealToMatch(model, real);
        },
        toString: () => name,
      };
    }

    const commands: SessionCommand[] = [
      sessionCommand('play', (model, real) => {
        const expected = model.running !== 'recorder';
        expect(real.session.play()).toBe(expected);
        model.running = expected ? 'player' : model.running;
      }),
      sessionCommand('record', (model, real) => {
        const expected = model.running === 'nothing';
        expect(real.session.record()).toBe(expected);
        model.running = expected ? 'recorder' : model.running;
      }),
      sessionCommand('stop', (model, real) => {
        real.session.stop(1_000);
        model.running = 'nothing';
      }),
      sessionCommand('a note is captured', (_model, real) => {
        real.recorder.captureNote();
      }),
      sessionCommand('playback ends by itself', (model, real) => {
        real.player.player.stop();
        model.running = model.running === 'player' ? 'nothing' : model.running;
      }),
    ];

    function reachStepCommand(stepNumber: number): SessionCommand {
      return sessionCommand(`playback reaches step ${stepNumber}`, (model, real) => {
        if (model.running === 'player') {
          real.player.reachStep(`s${stepNumber}`, stepNumber);
        }
      });
    }

    it('never lets both run, and always reports the one that does', () => {
      const arbitraryCommands = fc.commands(
        [
          ...commands.map((command) => fc.constant(command)),
          fc.integer({ min: 1, max: 3 }).map(reachStepCommand),
        ],
        { maxCommands: 40 },
      );

      fc.assert(
        fc.property(arbitraryCommands, (generated) => {
          const setup = (): { model: Model; real: Setup } => ({
            model: { running: 'nothing' },
            real: createSetup(),
          });
          fc.modelRun(setup, generated);
        }),
      );
    });
  });
});
