/**
 * A note sink that plays on a MIDI device.
 *
 * A device keeps a note sounding until it is told to stop, so the sink keeps
 * books on every note it has started and on the port that note went to:
 *
 *  - A note-off always goes to the port that got the note-on, also after the
 *    user chose another output.
 *  - A call for a time well ahead waits in the sink. A browser cannot be
 *    relied on to take back a message it was handed, so the sink hands over
 *    only what has come within reach and "all notes off" drops the rest.
 *  - A note-on that was handed over but lies a moment ahead is released right
 *    behind itself when everything is silenced, so it cannot be left hanging.
 *  - Sending never throws. A port that went away simply gets nothing.
 *
 * Every message is stamped with the time its note is due, so a device plays in
 * step with the page's own sound. A note-off is stamped a millisecond early:
 * when the same pitch is struck again at the very time it ends, the device is
 * sure to get the note-off first, whatever the browser does with two messages
 * for one instant.
 */

import { isMidiNote, type MidiNote, type NoteSink } from '../../core/index.ts';
import { createTimedQueue } from '../timed-queue.ts';
import {
  MIDI_CHANNEL_MAX,
  MIDI_CHANNEL_MIN,
  MIDI_VELOCITY_MAX,
  MIDI_VELOCITY_MIN,
  type MidiOutputPort,
  noteOffMessage,
  noteOnMessage,
} from './midi-ports.ts';

export interface MidiSinkOptions {
  /** The port to play on right now, or null when there is none: then calls are dropped. */
  readonly port: () => MidiOutputPort | null;
  /**
   * Turns an audio time into the time a MIDI message is stamped with:
   * milliseconds on the clock of performance.now().
   */
  readonly toMidiTime: (audioTime: number) => number;
  /** Reads that clock. */
  readonly nowMs: () => number;
  /**
   * How far ahead of the clock a message is handed to the port, in
   * milliseconds. At least the transport's look-ahead, so that playback is
   * handed on at once and the port does the exact timing.
   */
  readonly reachMs: number;
  /** The channel to send on, from 0 to 15. Defaults to 0, which devices show as channel 1. */
  readonly channel?: number;
  /** The velocity of every note-on, from 1 to 127. Defaults to 100. */
  readonly velocity?: number;
}

export interface MidiSink extends NoteSink {
  /** Hands the port the messages that have come within reach. Call it regularly, as the transport is woken. */
  wake(): void;
  /**
   * Releases every note that sounds on a device, each on the port it was
   * started on. Calls that wait keep waiting. This is what changing the output
   * needs: the old device falls silent and the music carries on on the new one.
   */
  releaseHeld(): void;
  /** Forgets the notes started on ports that were pulled out since: such a port cannot be told anything. */
  forgetDisconnected(): void;
}

export const DEFAULT_MIDI_VELOCITY = 100;

/** How much ahead of its time a note-off is stamped, and how far behind its own note-on at least. */
const RELEASE_MARGIN_MS = 1;

interface Call {
  readonly type: 'on' | 'off';
  readonly pitches: readonly MidiNote[];
  readonly atMs: number;
}

/** A note a device is sounding, or will be once its note-on is due. */
interface HeldNote {
  readonly port: MidiOutputPort;
  /** The time the note-on was stamped with. Later than now while it is still on its way. */
  readonly startsAtMs: number;
}

function isWholeNumberWithin(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max;
}

/** @throws RangeError when the channel, the velocity or the reach is out of range. */
export function createMidiSink(options: MidiSinkOptions): MidiSink {
  const { port, toMidiTime, nowMs, reachMs } = options;
  const channel = options.channel ?? MIDI_CHANNEL_MIN;
  const velocity = options.velocity ?? DEFAULT_MIDI_VELOCITY;
  if (!isWholeNumberWithin(channel, MIDI_CHANNEL_MIN, MIDI_CHANNEL_MAX)) {
    throw new RangeError(`A MIDI channel is a whole number from 0 to 15, got ${channel}`);
  }
  if (!isWholeNumberWithin(velocity, MIDI_VELOCITY_MIN, MIDI_VELOCITY_MAX)) {
    throw new RangeError(`A MIDI velocity is a whole number from 1 to 127, got ${velocity}`);
  }
  if (!Number.isFinite(reachMs) || reachMs < 0) {
    throw new RangeError(`The reach is a number of milliseconds, zero or more, got ${reachMs}`);
  }
  const waiting = createTimedQueue<Call>();
  const held = new Map<MidiNote, HeldNote>();

  /** Sends one message. A port that refuses it (it was pulled out, or closed) is left alone. */
  function send(target: MidiOutputPort, message: number[], atMs: number): void {
    try {
      target.send(message, atMs);
    } catch {
      // Nothing to do: the device is gone, and the music must carry on without it.
    }
  }

  /** Ends a held note on the port it was started on: just ahead of the given time, but behind its own start. */
  function release(pitch: MidiNote, atMs: number): void {
    const note = held.get(pitch);
    if (note === undefined) {
      return;
    }
    held.delete(pitch);
    const stamp = Math.max(atMs - RELEASE_MARGIN_MS, note.startsAtMs + RELEASE_MARGIN_MS);
    send(note.port, noteOffMessage(channel, pitch), stamp);
  }

  function start(pitch: MidiNote, atMs: number): void {
    const target = port();
    if (target === null) {
      return;
    }
    // A pitch that still sounds is ended first, so the device hears a new note and not a longer one.
    release(pitch, atMs);
    send(target, noteOnMessage(channel, pitch, velocity), atMs);
    held.set(pitch, { port: target, startsAtMs: atMs });
  }

  function perform(call: Call): void {
    for (const pitch of call.pitches) {
      if (call.type === 'on') {
        start(pitch, call.atMs);
      } else {
        release(pitch, call.atMs);
      }
    }
  }

  function handOver(): void {
    for (const call of waiting.takeUntil(nowMs() + reachMs)) {
      perform(call);
    }
  }

  function take(type: Call['type'], pitches: readonly MidiNote[], audioTime: number): void {
    const playable = pitches.filter(isMidiNote);
    // With no port there is nobody to play for. Nothing is kept for a device that may come later.
    if (playable.length === 0 || (port() === null && held.size === 0)) {
      return;
    }
    const atMs = toMidiTime(audioTime);
    waiting.add(atMs, { type, pitches: playable, atMs });
    handOver();
  }

  function releaseHeld(): void {
    const now = nowMs();
    for (const pitch of [...held.keys()]) {
      release(pitch, now);
    }
  }

  return {
    noteOn(pitches: readonly MidiNote[], audioTime: number): void {
      take('on', pitches, audioTime);
    },

    noteOff(pitches: readonly MidiNote[], audioTime: number): void {
      take('off', pitches, audioTime);
    },

    allNotesOff(): void {
      waiting.clear();
      releaseHeld();
    },

    wake: handOver,

    releaseHeld,

    forgetDisconnected(): void {
      for (const [pitch, note] of held) {
        if (note.port.state === 'disconnected') {
          held.delete(pitch);
        }
      }
    },
  };
}
