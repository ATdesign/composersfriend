/**
 * One transport for playing and recording.
 *
 * A player and a recorder know nothing of each other. The session puts them
 * behind a single play / record / stop control, refuses to start one while the
 * other runs, and reports one combined state for the transport buttons.
 */

import { createSignal, type Unsubscribe } from '../bus/signal.ts';
import type {
  Player,
  PlayerState,
  Recorder,
  RecorderState,
  Session,
  SessionState,
  StepId,
} from './types.ts';

const STOPPED: SessionState = Object.freeze({ status: 'stopped' });
const IDLE: RecorderState = Object.freeze({ status: 'idle' });
const NO_STEPS: readonly StepId[] = Object.freeze([]);

/**
 * Creates a session over a player and a recorder. Both stay owned by the caller:
 * disposing the session stops them and lets go of them, but does not dispose
 * them. An app that only plays passes null for the recorder; record() then
 * always returns false.
 */
export function createSession(player: Player, recorder: Recorder<unknown> | null): Session {
  const stateChanged = createSignal<SessionState>();
  let state = currentState();
  let disposed = false;

  function recorderState(): RecorderState {
    return recorder === null ? IDLE : recorder.getState();
  }

  function currentState(): SessionState {
    return combineStates(player.getState(), recorderState());
  }

  function isPlaying(): boolean {
    return player.getState().status === 'playing';
  }

  function isRecording(): boolean {
    return recorderState().status === 'recording';
  }

  /** Runs after every change of either side; tells the listeners only when the combined state moved. */
  function refresh(): void {
    const next = currentState();
    if (!sameSessionState(state, next)) {
      state = next;
      stateChanged.emit(next);
    }
  }

  function play(): boolean {
    if (disposed || isRecording()) {
      return false;
    }
    return player.play();
  }

  function record(): boolean {
    if (disposed || isPlaying() || recorder === null) {
      return false;
    }
    // Stopping a stopped player cuts a preview that still rings, so it does not sound into the take.
    player.stop();
    return recorder.start();
  }

  function stop(timeMs?: number): readonly StepId[] {
    if (disposed) {
      return NO_STEPS;
    }
    // Decided before anything is stopped: a subscriber may answer the end of
    // the take by starting playback, and that playback is not ours to stop.
    const wasPlaying = isPlaying();
    const wasRecording = isRecording();
    const recorded = recorder !== null && wasRecording ? recorder.stop(timeMs) : NO_STEPS;
    // With nothing running, stopping the player still cuts a preview that rings.
    if (wasPlaying || !wasRecording) {
      player.stop();
    }
    return recorded;
  }

  function previewStep(stepId: StepId): boolean {
    if (disposed || isRecording()) {
      return false;
    }
    return player.previewStep(stepId);
  }

  const detachFromPlayer = player.subscribe(refresh);
  const detachFromRecorder = recorder?.subscribe(refresh);

  return {
    getState(): SessionState {
      return state;
    },

    subscribe(listener: (state: SessionState) => void): Unsubscribe {
      return stateChanged.subscribe(listener);
    },

    play,

    record,

    stop,

    previewStep,

    togglePlay(): void {
      if (isPlaying()) {
        stop();
      } else {
        play();
      }
    },

    toggleRecord(timeMs?: number): void {
      if (isRecording()) {
        stop(timeMs);
      } else {
        record();
      }
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      // A take that nobody ended is discarded: tearing down must not edit the sequence.
      if (isRecording()) {
        recorder?.cancel();
      }
      if (isPlaying()) {
        player.stop();
      }
      detachFromPlayer();
      detachFromRecorder?.();
    },
  };
}

/** Recording wins: the recorder's state is shown whenever a take runs. */
function combineStates(playerState: PlayerState, recorderState: RecorderState): SessionState {
  if (recorderState.status === 'recording') {
    return {
      status: 'recording',
      capturedNotes: recorderState.capturedNotes,
      heldNotes: recorderState.heldNotes,
    };
  }
  if (playerState.status === 'playing') {
    return { status: 'playing', playheadStepId: playerState.playheadStepId };
  }
  return STOPPED;
}

function sameSessionState(a: SessionState, b: SessionState): boolean {
  if (a.status === 'recording' && b.status === 'recording') {
    return a.capturedNotes === b.capturedNotes && a.heldNotes === b.heldNotes;
  }
  if (a.status === 'playing' && b.status === 'playing') {
    return a.playheadStepId === b.playheadStepId;
  }
  return a.status === b.status;
}
