/**
 * What MIDI output and MIDI input have in common as a page uses them: off
 * until the user asks for it, then a list of devices, one of them in use.
 *
 * The browser is asked for MIDI access only when MIDI is turned on, never on
 * loading: asking can put a question to the user, and on some systems it makes
 * the browser search for devices for a long while. If the answer takes long
 * the state says so, and the answer is still accepted when it comes.
 *
 * Devices may come and go. The list follows them. The port the user chose is
 * used whenever it is there; when it is not, the first one in the list is.
 */

import { createValue, type ReadonlyValue } from '../../core/index.ts';
import type { MidiAccess, MidiPort } from './midi-ports.ts';

/** A port as a page lists it. */
export interface MidiPortInfo {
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
  /** MIDI is on. `portId` is the port in use, or null when no device is connected. */
  | {
      readonly status: 'on';
      readonly ports: readonly MidiPortInfo[];
      readonly portId: string | null;
    };

/** What asking the browser needs. Output and input take the same. */
export interface MidiAccessOptions {
  /** Asks the browser for MIDI access. Null when the browser has no Web MIDI. */
  readonly requestAccess: (() => Promise<MidiAccess>) | null;
  /** Runs fn after the given milliseconds and returns a function that calls it off. */
  readonly after: (ms: number, fn: () => void) => () => void;
  /** How long the browser may take to answer before the state says it is slow. Defaults to 5000. */
  readonly slowAfterMs?: number;
}

export interface MidiDevicesOptions<Port extends MidiPort> extends MidiAccessOptions {
  /** What a device without a name is called, before its id: "MIDI output". */
  readonly unnamed: string;
  /** The ports of the wanted kind among those the browser grants. */
  readonly portsOf: (access: MidiAccess) => { forEach(callback: (port: Port) => void): void };
  /** Is told each time the devices were looked at afresh, before any change of port. */
  readonly onLook?: () => void;
  /**
   * Is told that another port is in use from now on, or none (null). While it
   * runs, current() still gives the port that was in use.
   */
  readonly onSwitch: (from: Port | null, to: Port | null) => void;
}

export interface MidiDevices<Port extends MidiPort> {
  readonly state: ReadonlyValue<MidiState>;
  /** The port in use, or null. */
  current(): Port | null;
  /** Turns MIDI on. The first time, this asks the browser for access. */
  turnOn(): void;
  turnOff(): void;
  /**
   * Chooses the port to use. The choice is remembered: when that device is
   * pulled out the first other one is used, and when it comes back it is again.
   */
  choose(id: string): void;
  /** Turns MIDI off and stops listening for devices. */
  dispose(): void;
}

const DEFAULT_SLOW_AFTER_MS = 5000;

const OFF: MidiState = Object.freeze({ status: 'off' });

/** States are small and built in one place, so two are the same when they read the same. */
function sameState(a: MidiState, b: MidiState): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Creates the devices of one kind, turned off. */
export function createMidiDevices<Port extends MidiPort>(
  options: MidiDevicesOptions<Port>,
): MidiDevices<Port> {
  const { requestAccess, after, unnamed, portsOf, onLook, onSwitch } = options;
  const slowAfterMs = options.slowAfterMs ?? DEFAULT_SLOW_AFTER_MS;
  const state = createValue<MidiState>(OFF, sameState);

  /** True from turnOn to turnOff: the user wants MIDI. */
  let wanted = false;
  /** True while the browser has been asked and has not answered. */
  let asking = false;
  let access: MidiAccess | null = null;
  /** The port the user chose, also while it is not connected. */
  let preferredId: string | null = null;
  /** The port in use. */
  let current: Port | null = null;
  let disposed = false;

  function infoOf(port: Port): MidiPortInfo {
    return { id: port.id, name: port.name ?? `${unnamed} ${port.id}` };
  }

  function connectedPorts(granted: MidiAccess): Port[] {
    const ports: Port[] = [];
    portsOf(granted).forEach((port) => {
      if (port.state === 'connected') {
        ports.push(port);
      }
    });
    return ports;
  }

  function use(next: Port | null): void {
    if (next !== current) {
      onSwitch(current, next);
      current = next;
    }
  }

  /** Brings the list, the port in use and the state in line with the devices that are there now. */
  function followDevices(granted: MidiAccess): void {
    const ports = connectedPorts(granted);
    const next = ports.find((port) => port.id === preferredId) ?? ports[0] ?? null;
    onLook?.();
    use(next);
    state.set({ status: 'on', ports: ports.map(infoOf), portId: next?.id ?? null });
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

  function turnOff(): void {
    wanted = false;
    use(null);
    state.set(OFF);
  }

  return {
    state,

    current: (): Port | null => current,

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

    choose(id: string): void {
      preferredId = id;
      onDevicesChanged();
    },

    dispose(): void {
      turnOff();
      disposed = true;
      access?.removeEventListener('statechange', onDevicesChanged);
      access = null;
    },
  };
}
