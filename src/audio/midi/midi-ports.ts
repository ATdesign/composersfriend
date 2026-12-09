/**
 * The parts of the browser's Web MIDI objects that the library uses.
 *
 * They are written out here, narrow, so that the MIDI code needs no browser to
 * be compiled or tested: a browser's MIDIAccess and MIDIOutput fit these
 * shapes, and so does a hand-made double in a test.
 */

/** An output port. A browser's MIDIOutput fits. */
export interface MidiOutputPort {
  readonly id: string;
  readonly name: string | null;
  readonly state: 'connected' | 'disconnected';
  /**
   * Sends the bytes of one MIDI message at the given time, in milliseconds on
   * the clock of performance.now(), or as soon as possible when the time is
   * left out or has passed.
   */
  send(data: number[], timestamp?: number): void;
}

/** The access object the browser grants. A browser's MIDIAccess fits. */
export interface MidiAccess {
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

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;

/** The bytes of a note-on message. */
export function noteOnMessage(channel: number, pitch: number, velocity: number): number[] {
  return [NOTE_ON | channel, pitch, velocity];
}

/** The bytes of a note-off message. */
export function noteOffMessage(channel: number, pitch: number): number[] {
  return [NOTE_OFF | channel, pitch, 0];
}
