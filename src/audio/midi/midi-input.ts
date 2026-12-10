/**
 * MIDI input as a page uses it: off until the user asks for it, then a list
 * of devices, one of them listened to, and every key pressed and released on
 * it passed on.
 *
 * How MIDI is turned on and how devices are followed is in midi-devices.ts,
 * shared with MIDI output.
 */

import {
  createSignal,
  isMidiNote,
  type Listener,
  type MidiNote,
  type ReadonlyValue,
  type Unsubscribe,
} from '../../core/index.ts';
import { createMidiDevices, type MidiAccessOptions, type MidiState } from './midi-devices.ts';
import { type MidiInputPort, type MidiMessage, readKeyChange } from './midi-ports.ts';

/** A key of a MIDI device going down or coming up. */
export interface MidiKeyEvent {
  readonly type: 'on' | 'off';
  /** The note of the key: the note that sounds, whatever instrument the page is for. */
  readonly pitch: MidiNote;
  /**
   * When it happened, in milliseconds on the clock of performance.now(): the
   * time a recorder wants.
   */
  readonly timeMs: number;
}

export interface MidiInputOptions extends MidiAccessOptions {
  /** Reads the clock of performance.now(), for a message that carries no time of its own. */
  readonly nowMs: () => number;
}

export interface MidiInput {
  readonly state: ReadonlyValue<MidiState>;
  /**
   * Calls the listener for every key pressed and released on the input in
   * use, on any channel. A release is passed on only for a key whose press
   * was, and every key still down when the input is turned off, or another is
   * chosen, is released then: what a listener hears always pairs up.
   */
  onKey(listener: Listener<MidiKeyEvent>): Unsubscribe;
  /**
   * Turns MIDI input on. The first time, this asks the browser for access.
   * Call it from the user's own action (ticking "Use MIDI input"), not on loading.
   */
  turnOn(): void;
  turnOff(): void;
  /**
   * Chooses the input to listen to. The choice is remembered: when that device
   * is pulled out the first other one is used, and when it comes back it is again.
   */
  chooseInput(id: string): void;
  /** Turns MIDI input off and stops listening for devices. */
  dispose(): void;
}

/** Creates the MIDI input, turned off. */
export function createMidiInput(options: MidiInputOptions): MidiInput {
  const { nowMs } = options;
  const keys = createSignal<MidiKeyEvent>();
  /** The keys that are down on the input in use. */
  const down = new Set<MidiNote>();

  function timeOf(message: MidiMessage): number {
    const stamp = message.timeStamp;
    return Number.isFinite(stamp) && stamp > 0 ? stamp : nowMs();
  }

  function onMessage(message: MidiMessage): void {
    const change = readKeyChange(message.data);
    if (change === null || !isMidiNote(change.pitch)) {
      return;
    }
    const { type, pitch } = change;
    if (type === 'on') {
      down.add(pitch);
    } else if (!down.delete(pitch)) {
      // The key went down before anybody listened.
      return;
    }
    keys.emit({ type, pitch, timeMs: timeOf(message) });
  }

  /** Releases every key that is down: no message will come for them any more. */
  function releaseAll(): void {
    const timeMs = nowMs();
    for (const pitch of [...down]) {
      down.delete(pitch);
      keys.emit({ type: 'off', pitch, timeMs });
    }
  }

  const devices = createMidiDevices<MidiInputPort>({
    requestAccess: options.requestAccess,
    after: options.after,
    ...(options.slowAfterMs === undefined ? {} : { slowAfterMs: options.slowAfterMs }),
    unnamed: 'MIDI input',
    portsOf: (access) => access.inputs,
    onSwitch(from, to): void {
      from?.removeEventListener('midimessage', onMessage);
      releaseAll();
      to?.addEventListener('midimessage', onMessage);
    },
  });

  return {
    state: devices.state,
    onKey: (listener: Listener<MidiKeyEvent>): Unsubscribe => keys.subscribe(listener),
    turnOn: devices.turnOn,
    turnOff: devices.turnOff,
    chooseInput: devices.choose,
    dispose: devices.dispose,
  };
}
