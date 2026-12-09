/**
 * Stand-ins for what the audio layer meets in a browser: voices that write
 * down what they are told, MIDI ports and a MIDI access object that can be
 * plugged and unplugged by hand, and a clock with timers a test moves itself.
 */

import type { MidiNote } from '../../core/index.ts';
import type { MidiAccess, MidiInputPort, MidiMessage, MidiOutputPort } from '../midi/midi-ports.ts';
import type { Voices } from '../voice-sink.ts';

// ---------------------------------------------------------------------------
// A clock and its timers
// ---------------------------------------------------------------------------

/** A clock a test moves by hand, with timers that fire as it passes them. */
export interface ManualClock {
  /** The clock's reading in seconds, as an audio clock gives it. */
  now(): number;
  /** The same moment in milliseconds, as performance.now() gives it. */
  nowMs(): number;
  /** Moves the clock on and runs the timers that came due, earliest first. */
  advance(seconds: number): void;
  /** Runs fn after the given milliseconds; returns the function that calls it off. */
  after(ms: number, fn: () => void): () => void;
  /** How many timers wait. */
  readonly pendingTimers: number;
}

interface Timer {
  readonly dueMs: number;
  readonly run: () => void;
}

export function createManualClock(): ManualClock {
  let ms = 0;
  let timers: Timer[] = [];

  return {
    now: () => ms / 1000,
    nowMs: () => ms,

    advance(seconds: number): void {
      const target = ms + seconds * 1000;
      for (;;) {
        const next = timers
          .filter((timer) => timer.dueMs <= target)
          .sort((a, b) => a.dueMs - b.dueMs)[0];
        if (next === undefined) {
          break;
        }
        timers = timers.filter((timer) => timer !== next);
        ms = Math.max(ms, next.dueMs);
        next.run();
      }
      ms = target;
    },

    after(delayMs: number, fn: () => void): () => void {
      const timer: Timer = { dueMs: ms + delayMs, run: fn };
      timers.push(timer);
      return () => {
        timers = timers.filter((waiting) => waiting !== timer);
      };
    },

    get pendingTimers(): number {
      return timers.length;
    },
  };
}

// ---------------------------------------------------------------------------
// Voices
// ---------------------------------------------------------------------------

/** One thing a set of voices was told. `set` counts the sets a maker has made, from 1. */
export type VoiceEvent =
  | {
      readonly set: number;
      readonly type: 'attack' | 'release';
      readonly pitches: readonly MidiNote[];
      readonly audioTime: number;
    }
  | { readonly set: number; readonly type: 'retire' };

/** Makes sets of voices that write down what they are told. */
export interface VoiceMaker {
  readonly createVoices: () => Voices;
  /** Everything every set was told, in order. */
  readonly events: readonly VoiceEvent[];
  /** How many sets were made. */
  readonly setsMade: number;
  /** The pitches left sounding: attacked and neither released nor retired. */
  sounding(): readonly MidiNote[];
}

export function createVoiceMaker(): VoiceMaker {
  const events: VoiceEvent[] = [];
  let setsMade = 0;

  function sounding(): readonly MidiNote[] {
    const perSet = new Map<number, Set<MidiNote>>();
    for (const event of events) {
      const pitches = perSet.get(event.set) ?? new Set<MidiNote>();
      perSet.set(event.set, pitches);
      if (event.type === 'retire') {
        pitches.clear();
      } else {
        for (const pitch of event.pitches) {
          if (event.type === 'attack') {
            pitches.add(pitch);
          } else {
            pitches.delete(pitch);
          }
        }
      }
    }
    return [...perSet.values()].flatMap((pitches) => [...pitches]).sort((a, b) => a - b);
  }

  return {
    createVoices(): Voices {
      setsMade += 1;
      const set = setsMade;
      let retired = false;
      function mustBeInUse(): void {
        if (retired) {
          throw new Error(`voice set ${set} was used after it was retired`);
        }
      }
      return {
        attack(pitches, audioTime): void {
          mustBeInUse();
          events.push({ set, type: 'attack', pitches: [...pitches], audioTime });
        },
        release(pitches, audioTime): void {
          mustBeInUse();
          events.push({ set, type: 'release', pitches: [...pitches], audioTime });
        },
        retire(): void {
          mustBeInUse();
          retired = true;
          events.push({ set, type: 'retire' });
        },
      };
    },
    events,
    get setsMade(): number {
      return setsMade;
    },
    sounding,
  };
}

// ---------------------------------------------------------------------------
// MIDI
// ---------------------------------------------------------------------------

/** One message a port was handed. */
export interface SentMessage {
  readonly portId: string;
  readonly data: readonly number[];
  readonly timestamp: number | undefined;
}

/** A port a test can pull out, and can make refuse what it is sent. */
export interface FakeMidiPort extends MidiOutputPort {
  state: 'connected' | 'disconnected';
  /** While true, send() throws, as a real port does once its device is gone. */
  refuses: boolean;
}

export function createFakeMidiPort(
  id: string,
  sent: SentMessage[],
  name: string | null = `Device ${id}`,
): FakeMidiPort {
  return {
    id,
    name,
    state: 'connected',
    refuses: false,
    send(data: number[], timestamp?: number): void {
      if (this.refuses) {
        throw new Error(`port ${id} is not open`);
      }
      if (data.length === 0) {
        throw new TypeError('an empty MIDI message');
      }
      sent.push({ portId: id, data: [...data], timestamp });
    },
  };
}

/** An input port a test plays on. */
export interface FakeMidiInput extends MidiInputPort {
  state: 'connected' | 'disconnected';
  /** Hands the bytes of a message to whoever listens, stamped with the given time. */
  play(data: readonly number[] | null, timeStamp?: number): void;
  /** How many listeners for messages the port has. */
  readonly listenerCount: number;
}

export function createFakeMidiInput(id: string, name: string | null = `Keys ${id}`): FakeMidiInput {
  const listeners = new Set<(message: MidiMessage) => void>();
  return {
    id,
    name,
    state: 'connected',
    addEventListener(_type, listener): void {
      listeners.add(listener);
    },
    removeEventListener(_type, listener): void {
      listeners.delete(listener);
    },
    play(data: readonly number[] | null, timeStamp: number = 0): void {
      for (const listener of [...listeners]) {
        listener({ data, timeStamp });
      }
    },
    get listenerCount(): number {
      return listeners.size;
    },
  };
}

/** A MIDI access object with devices a test plugs in and pulls out. */
export interface FakeMidiAccess {
  readonly access: MidiAccess;
  /** Every message every port was handed, in order. */
  readonly sent: SentMessage[];
  /** Plugs a device in (or back in) and tells the listeners. */
  plugIn(id: string, name?: string | null): FakeMidiPort;
  /** Pulls a device out and tells the listeners. Its port object stays, marked disconnected. */
  pullOut(id: string): void;
  port(id: string): FakeMidiPort;
  /** Plugs an input device in (or back in) and tells the listeners. */
  plugInInput(id: string, name?: string | null): FakeMidiInput;
  /** Pulls an input device out and tells the listeners. Its port object stays, marked disconnected. */
  pullOutInput(id: string): void;
  /** How many "statechange" listeners are registered. */
  readonly listenerCount: number;
}

export function createFakeMidiAccess(): FakeMidiAccess {
  const sent: SentMessage[] = [];
  const ports = new Map<string, FakeMidiPort>();
  const inputs = new Map<string, FakeMidiInput>();
  const listeners = new Set<() => void>();

  function tellListeners(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function port(id: string): FakeMidiPort {
    const found = ports.get(id);
    if (found === undefined) {
      throw new Error(`the test has no MIDI port "${id}"`);
    }
    return found;
  }

  return {
    access: {
      inputs: {
        forEach(callback: (port: MidiInputPort) => void): void {
          for (const each of inputs.values()) {
            callback(each);
          }
        },
      },
      outputs: {
        forEach(callback: (port: MidiOutputPort) => void): void {
          for (const each of ports.values()) {
            callback(each);
          }
        },
      },
      addEventListener(_type, listener): void {
        listeners.add(listener);
      },
      removeEventListener(_type, listener): void {
        listeners.delete(listener);
      },
    },
    sent,
    plugIn(id: string, name?: string | null): FakeMidiPort {
      const existing = ports.get(id);
      const plugged = existing ?? createFakeMidiPort(id, sent, name);
      plugged.state = 'connected';
      plugged.refuses = false;
      ports.set(id, plugged);
      tellListeners();
      return plugged;
    },
    pullOut(id: string): void {
      const gone = port(id);
      gone.state = 'disconnected';
      gone.refuses = true;
      tellListeners();
    },
    port,
    plugInInput(id: string, name?: string | null): FakeMidiInput {
      const plugged = inputs.get(id) ?? createFakeMidiInput(id, name);
      plugged.state = 'connected';
      inputs.set(id, plugged);
      tellListeners();
      return plugged;
    },
    pullOutInput(id: string): void {
      const gone = inputs.get(id);
      if (gone === undefined) {
        throw new Error(`the test has no MIDI input "${id}"`);
      }
      gone.state = 'disconnected';
      tellListeners();
    },
    get listenerCount(): number {
      return listeners.size;
    },
  };
}

/** The note-ons and note-offs among sent messages, in a form that reads well in an assertion. */
export function describeMessages(sent: readonly SentMessage[]): string[] {
  return sent.map((message) => {
    const [status = 0, pitch, velocity] = message.data;
    const type = (status & 0xf0) === 0x90 ? 'on' : 'off';
    const channel = status & 0x0f;
    const stamp = message.timestamp === undefined ? 'now' : `${message.timestamp}`;
    return `${message.portId}: ${type} ${pitch} ch${channel} v${velocity} @${stamp}`;
  });
}
