/**
 * MIDI output as a page uses it: off until the user asks for it, then a list
 * of devices, one of them chosen, and a note sink that plays on it.
 *
 * How MIDI is turned on and how devices are followed is in midi-devices.ts,
 * shared with MIDI input.
 */

import type { NoteSink, ReadonlyValue } from '../../core/index.ts';
import { createMidiDevices, type MidiAccessOptions, type MidiState } from './midi-devices.ts';
import {
  MIDI_PROGRAM_MAX,
  MIDI_PROGRAM_MIN,
  type MidiOutputPort,
  programChangeMessage,
} from './midi-ports.ts';
import { createMidiSink, type MidiSinkOptions } from './midi-sink.ts';

export interface MidiOutputOptions
  extends MidiAccessOptions,
    Pick<MidiSinkOptions, 'toMidiTime' | 'nowMs' | 'reachMs' | 'channel' | 'velocity'> {
  /**
   * The sound a device is asked for when it comes into use, as a program
   * number from 0 to 127 (65 is the alto saxophone of General MIDI). Left
   * out, a device plays with the sound it has.
   */
  readonly program?: number;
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

/**
 * Creates the MIDI output, turned off.
 * @throws RangeError as createMidiSink does, and for a program that is no whole number from 0 to 127.
 */
export function createMidiOutput(options: MidiOutputOptions): MidiOutput {
  const { program } = options;
  if (
    program !== undefined &&
    !(Number.isInteger(program) && program >= MIDI_PROGRAM_MIN && program <= MIDI_PROGRAM_MAX)
  ) {
    throw new RangeError(
      `A MIDI program is a whole number from ${MIDI_PROGRAM_MIN} to ${MIDI_PROGRAM_MAX}, got ${program}`,
    );
  }

  const midiSink = createMidiSink({
    port: () => devices.current(),
    toMidiTime: options.toMidiTime,
    nowMs: options.nowMs,
    reachMs: options.reachMs,
    ...(options.channel === undefined ? {} : { channel: options.channel }),
    ...(options.velocity === undefined ? {} : { velocity: options.velocity }),
  });

  /** Asks a device that comes into use for the sound the page wants. */
  function chooseSound(port: MidiOutputPort): void {
    if (program === undefined) {
      return;
    }
    try {
      port.send(programChangeMessage(options.channel ?? 0, program));
    } catch {
      // A device that will not take the message plays with the sound it has.
    }
  }

  const devices = createMidiDevices<MidiOutputPort>({
    requestAccess: options.requestAccess,
    after: options.after,
    ...(options.slowAfterMs === undefined ? {} : { slowAfterMs: options.slowAfterMs }),
    unnamed: 'MIDI output',
    portsOf: (access) => access.outputs,
    onLook: () => midiSink.forgetDisconnected(),
    onSwitch(_from, to): void {
      // What still sounds on the old device ends there; the music carries on on the new one.
      midiSink.releaseHeld();
      if (to !== null) {
        chooseSound(to);
      }
    },
  });

  function silence(): void {
    midiSink.allNotesOff();
  }

  return {
    sink: midiSink,

    state: devices.state,

    turnOn: devices.turnOn,

    turnOff(): void {
      silence();
      devices.turnOff();
    },

    chooseOutput: devices.choose,

    wake(): void {
      midiSink.wake();
    },

    silence,

    dispose(): void {
      silence();
      devices.dispose();
    },
  };
}
