/**
 * The parts of the browser's Web MIDI objects that the library uses.
 *
 * They are written out here, narrow, so that the MIDI code needs no browser to
 * be compiled or tested: a browser's MIDIAccess, MIDIOutput and MIDIInput fit
 * these shapes, and so does a hand-made double in a test.
 */

/** What an output port and an input port have in common. */
export interface MidiPort {
  readonly id: string;
  readonly name: string | null;
  readonly state: 'connected' | 'disconnected';
}

/** An output port. A browser's MIDIOutput fits. */
export interface MidiOutputPort extends MidiPort {
  /**
   * Sends the bytes of one MIDI message at the given time, in milliseconds on
   * the clock of performance.now(), or as soon as possible when the time is
   * left out or has passed.
   */
  send(data: number[], timestamp?: number): void;
}

/** One message as an input port hands it over. A browser's MIDIMessageEvent fits. */
export interface MidiMessage {
  /** The bytes of the message. */
  readonly data: ArrayLike<number> | null;
  /** When the message came in, in milliseconds on the clock of performance.now(). */
  readonly timeStamp: number;
}

/**
 * An input port. A browser's MIDIInput fits. A browser opens the port when
 * the first listener for its messages is added.
 */
export interface MidiInputPort extends MidiPort {
  addEventListener(type: 'midimessage', listener: (message: MidiMessage) => void): void;
  removeEventListener(type: 'midimessage', listener: (message: MidiMessage) => void): void;
}

/** The access object the browser grants. A browser's MIDIAccess fits. */
export interface MidiAccess {
  readonly inputs: {
    forEach(callback: (port: MidiInputPort) => void): void;
  };
  readonly outputs: {
    forEach(callback: (port: MidiOutputPort) => void): void;
  };
  /** The browser tells with "statechange" that a port was plugged in or pulled out. */
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

/** The lowest and highest MIDI channel, counted from zero as the messages carry it. */
export const MIDI_CHANNEL_MIN = 0;
export const MIDI_CHANNEL_MAX = 15;

/** The softest and loudest velocity a note-on may carry. Zero would mean note-off. */
export const MIDI_VELOCITY_MIN = 1;
export const MIDI_VELOCITY_MAX = 127;

/** The first and last sound a device can be asked for, counted from zero as the message carries it. */
export const MIDI_PROGRAM_MIN = 0;
export const MIDI_PROGRAM_MAX = 127;

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const PROGRAM_CHANGE = 0xc0;
const STATUS_MASK = 0xf0;

/** The bytes of a note-on message. */
export function noteOnMessage(channel: number, pitch: number, velocity: number): number[] {
  return [NOTE_ON | channel, pitch, velocity];
}

/** The bytes of a note-off message. */
export function noteOffMessage(channel: number, pitch: number): number[] {
  return [NOTE_OFF | channel, pitch, 0];
}

/**
 * The bytes of a program change: it asks a device for one of its sounds. In
 * General MIDI the alto saxophone is program 65, counted from zero.
 */
export function programChangeMessage(channel: number, program: number): number[] {
  return [PROGRAM_CHANGE | channel, program];
}

/** A key going down or coming up, as read from a message. */
export interface MidiKeyChange {
  readonly type: 'on' | 'off';
  readonly pitch: number;
}

/**
 * Reads a message as a key going down or coming up, on any channel. Null for
 * every other message. A note-on with velocity zero is a note-off: many
 * keyboards send their releases that way.
 */
export function readKeyChange(data: ArrayLike<number> | null): MidiKeyChange | null {
  if (data === null || data.length < 3) {
    return null;
  }
  const [status = 0, pitch = 0, velocity = 0] = [data[0], data[1], data[2]];
  const kind = status & STATUS_MASK;
  if (kind === NOTE_ON && velocity > 0) {
    return { type: 'on', pitch };
  }
  return kind === NOTE_ON || kind === NOTE_OFF ? { type: 'off', pitch } : null;
}
