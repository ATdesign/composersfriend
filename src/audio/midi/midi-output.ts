/**
 * MIDI output as a page uses it: off until the user asks for it, then a list
 * of devices, one of them chosen, and a note sink that plays on it.
 *
 * The browser is asked for MIDI access only when MIDI is turned on, never on
 * loading: asking can put a question to the user, and on some systems it makes
 * the browser search for devices for a long while. If the answer takes long
 * the state says so, and the answer is still accepted when it comes.
 *
 * Devices may come and go. The list follows them. The output the user chose is
 * used whenever it is there; when it is not, the first one in the list is.
 */

import { createValue, type NoteSink, type ReadonlyValue } from '../../core/index.ts';
import type { MidiAccess, MidiOutputPort } from './midi-ports.ts';
import { createMidiSink, type MidiSinkOptions } from './midi-sink.ts';

/** An output as a page lists it. */
export interface MidiOutputInfo {
  readonly id: string;
  /** The device's own name, or a stand-in when it gives none. */
  readonly name: string;
}

export type MidiState =
  /** Not asked for, or turned off again. */
  | { readonly status: 'off' }
  /** This browser has no Web MIDI. */
  | { readonly status: 'unsupported' }
  /**
   * The browser was asked and has not answered: it may be asking the user, or
   * searching for devices. `slow` once that has taken longer than it should.
   */
  | { readonly status: 'connecting'; readonly slow: boolean }
  /** The browser, or the user, said no. */
  | { readonly status: 'refused'; readonly message: string }
  /** MIDI is on. `outputId` is the output that plays, or null when no device is connected. */
  | {
      readonly status: 'on';
      readonly outputs: readonly MidiOutputInfo[];
      readonly outputId: string | null;
    };

export interface MidiOutputOptions
  extends Pick<MidiSinkOptions, 'toMidiTime' | 'nowMs' | 'reachMs' | 'channel' | 'velocity'> {
  /** Asks the browser for MIDI access. Null when the browser has no Web MIDI. */
  readonly requestAccess: (() => Promise<MidiAccess>) | null;
  /** Runs fn after the given milliseconds and returns a function that calls it off. */
  readonly after: (ms: number, fn: () => void) => () => void;
  /** How long the browser may take to answer before the state says it is slow. Defaults to 5000. */
  readonly slowAfterMs?: number;
}

export interface MidiOutput {
  /** The sink to give a player. It does nothing while MIDI is off or no device is connected. */
  readonly sink: NoteSink;
  readonly state: ReadonlyValue<MidiState>;
  /**
   * Turns MIDI on. The first time, this asks the browser for access. Call it
   * from the user's own action (ticking "Use MIDI output"), not on loading.
   */
  turnOn(): void;
  /** Turns MIDI off and releases every note that sounds on a device. */
  turnOff(): void;
  /**
   * Chooses the output to play on. The choice is remembered: when that device
   * is pulled out the first other one plays, and when it comes back it plays again.
   */
  chooseOutput(id: string): void;
  /** Hands on the messages that have come due. Call it regularly, as the transport is woken. */
  wake(): void;
  /** Releases at once every note that sounds on a device and drops what waits: for when the page goes away. */
  silence(): void;
  /** Turns MIDI off and stops listening for devices. */
  dispose(): void;
}

const DEFAULT_SLOW_AFTER_MS = 5000;

const OFF: MidiState = Object.freeze({ status: 'off' });

/** States are small and built in one place, so two are the same when they read the same. */
function sameState(a: MidiState, b: MidiState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function infoOf(port: MidiOutputPort): MidiOutputInfo {
  return { id: port.id, name: port.name ?? `MIDI output ${port.id}` };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Creates the MIDI output, turned off. @throws RangeError as createMidiSink does. */
export function createMidiOutput(options: MidiOutputOptions): MidiOutput {
  const { requestAccess, after } = options;
  const slowAfterMs = options.slowAfterMs ?? DEFAULT_SLOW_AFTER_MS;
  const state = createValue<MidiState>(OFF, sameState);

  /** True from turnOn to turnOff: the user wants MIDI. */
  let wanted = false;
  /** True while the browser has been asked and has not answered. */
  let asking = false;
  let access: MidiAccess | null = null;
  /** The output the user chose, also while it is not connected. */
  let preferredId: string | null = null;
  /** The output that plays. */
  let current: MidiOutputPort | null = null;
  let disposed = false;

  const midiSink = createMidiSink({
    port: () => current,
    toMidiTime: options.toMidiTime,
    nowMs: options.nowMs,
    reachMs: options.reachMs,
    ...(options.channel === undefined ? {} : { channel: options.channel }),
    ...(options.velocity === undefined ? {} : { velocity: options.velocity }),
  });

  function connectedOutputs(granted: MidiAccess): MidiOutputPort[] {
    const ports: MidiOutputPort[] = [];
    granted.outputs.forEach((port) => {
      if (port.state === 'connected') {
        ports.push(port);
      }
    });
    return ports;
  }

  /** Brings the list, the playing output and the state in line with the devices that are there now. */
  function followDevices(granted: MidiAccess): void {
    const ports = connectedOutputs(granted);
    const next = ports.find((port) => port.id === preferredId) ?? ports[0] ?? null;
    midiSink.forgetDisconnected();
    if (next !== current) {
      // What still sounds on the old device ends there; the music carries on on the new one.
      midiSink.releaseHeld();
      current = next;
    }
    state.set({ status: 'on', outputs: ports.map(infoOf), outputId: next?.id ?? null });
  }

  function onDevicesChanged(): void {
    if (wanted && access !== null) {
      followDevices(access);
    }
  }

  function onGranted(granted: MidiAccess): void {
    asking = false;
    if (disposed) {
      return;
    }
    access = granted;
    granted.addEventListener('statechange', onDevicesChanged);
    // Kept also when MIDI was turned off meanwhile: turning it on again then needs no second asking.
    if (wanted) {
      followDevices(granted);
    }
  }

  function onRefused(error: unknown): void {
    asking = false;
    if (wanted) {
      wanted = false;
      state.set({ status: 'refused', message: messageOf(error) });
    }
  }

  function ask(request: () => Promise<MidiAccess>): void {
    asking = true;
    const cancelSlowNotice = after(slowAfterMs, () => {
      if (asking && wanted) {
        state.set({ status: 'connecting', slow: true });
      }
    });
    // Asked at once, and inside a promise, so that a request that throws is a refusal like any other.
    new Promise<MidiAccess>((resolve) => {
      resolve(request());
    })
      .then(onGranted, onRefused)
      .finally(cancelSlowNotice);
  }

  function silence(): void {
    midiSink.allNotesOff();
  }

  function turnOff(): void {
    wanted = false;
    silence();
    current = null;
    state.set(OFF);
  }

  return {
    sink: midiSink,

    state,

    turnOn(): void {
      if (wanted || disposed) {
        return;
      }
      if (requestAccess === null) {
        state.set({ status: 'unsupported' });
        return;
      }
      wanted = true;
      if (access !== null) {
        followDevices(access);
        return;
      }
      state.set({ status: 'connecting', slow: false });
      if (!asking) {
        ask(requestAccess);
      }
    },

    turnOff,

    chooseOutput(id: string): void {
      preferredId = id;
      onDevicesChanged();
    },

    wake(): void {
      midiSink.wake();
    },

    silence,

    dispose(): void {
      turnOff();
      disposed = true;
      access?.removeEventListener('statechange', onDevicesChanged);
      access = null;
    },
  };
}
