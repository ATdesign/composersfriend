/**
 * A note sink that plays through voices: a synthesiser, a sampler.
 *
 * Two rules keep a note from ever being left hanging:
 *
 *  - The voices are only handed what has come within reach of the clock. A
 *    call for a later time waits in the sink, where "all notes off" drops it.
 *  - "All notes off" does not ask the voices to release. It retires them: they
 *    fall silent whatever state they are in, also a note they were told to
 *    start a moment from now, and are thrown away. The next note is played by
 *    a fresh set.
 *
 * What a set of voices is, the sink does not know: see Voices.
 */

import type { MidiNote, NoteSink } from '../core/index.ts';
import { createTimedQueue } from './timed-queue.ts';

/** A set of voices: what plays the notes of one instrument until it is retired. */
export interface Voices {
  /** Starts the pitches at the audio time. */
  attack(pitches: readonly MidiNote[], audioTime: number): void;
  /** Releases the pitches at the audio time. Pitches that do not sound are ignored. */
  release(pitches: readonly MidiNote[], audioTime: number): void;
  /**
   * Falls silent at once, including anything it was told to start later, and
   * frees what it holds. It is not used again.
   */
  retire(): void;
}

export interface VoiceSinkOptions {
  /** Makes a fresh set of voices. Called when a note is due and no set is at hand. */
  readonly createVoices: () => Voices;
  /** Reads the audio clock, in seconds. */
  readonly now: () => number;
  /**
   * How far ahead of the clock a call is handed to the voices, in seconds. At
   * least the transport's look-ahead, so that playback is handed on at once.
   */
  readonly reachSeconds: number;
}

export interface VoiceSink extends NoteSink {
  /** Hands the voices the calls that have come within reach. Call it regularly, as the transport is woken. */
  wake(): void;
  /**
   * Changes the instrument. What sounds is silenced; calls that wait keep
   * waiting and are played by voices from the new maker.
   */
  useVoices(createVoices: () => Voices): void;
}

interface Call {
  readonly type: 'attack' | 'release';
  readonly pitches: readonly MidiNote[];
  readonly audioTime: number;
}

/** @throws RangeError when the reach is negative or not a number. */
export function createVoiceSink(options: VoiceSinkOptions): VoiceSink {
  const { now, reachSeconds } = options;
  if (!Number.isFinite(reachSeconds) || reachSeconds < 0) {
    throw new RangeError(`The reach is a number of seconds, zero or more, got ${reachSeconds}`);
  }
  const waiting = createTimedQueue<Call>();
  let createVoices = options.createVoices;
  let voices: Voices | null = null;

  function perform(call: Call): void {
    if (call.type === 'attack') {
      voices ??= createVoices();
      voices.attack(call.pitches, call.audioTime);
    } else {
      // With no voices at hand nothing sounds, so there is nothing to release.
      voices?.release(call.pitches, call.audioTime);
    }
  }

  function handOver(): void {
    for (const call of waiting.takeUntil(now() + reachSeconds)) {
      perform(call);
    }
  }

  function take(type: Call['type'], pitches: readonly MidiNote[], audioTime: number): void {
    if (pitches.length === 0) {
      return;
    }
    waiting.add(audioTime, { type, pitches: [...pitches], audioTime });
    handOver();
  }

  function retireVoices(): void {
    const retired = voices;
    voices = null;
    retired?.retire();
  }

  return {
    noteOn(pitches: readonly MidiNote[], audioTime: number): void {
      take('attack', pitches, audioTime);
    },

    noteOff(pitches: readonly MidiNote[], audioTime: number): void {
      take('release', pitches, audioTime);
    },

    allNotesOff(): void {
      waiting.clear();
      retireVoices();
    },

    wake: handOver,

    useVoices(next: () => Voices): void {
      createVoices = next;
      retireVoices();
    },
  };
}
