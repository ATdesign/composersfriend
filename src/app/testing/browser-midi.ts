/**
 * Stand-in MIDI devices for a test that lets an app make its own audio
 * engine: the browser's own way of asking for MIDI is replaced for the length
 * of the test, so that what the app sends can be read.
 */

import { createFakeMidiAccess, type FakeMidiAccess } from '../../audio/testing/doubles.ts';

export interface BrowserMidi {
  readonly devices: FakeMidiAccess;
  /** Gives the browser its own MIDI back. Call it when the test is over. */
  restore(): void;
}

/** Puts stand-in devices behind navigator.requestMIDIAccess. */
export function replaceBrowserMidi(): BrowserMidi {
  const devices = createFakeMidiAccess();
  Object.defineProperty(navigator, 'requestMIDIAccess', {
    configurable: true,
    value: () => Promise.resolve(devices.access),
  });
  return {
    devices,
    restore(): void {
      // The stand-in lies on the navigator itself; without it the browser's own, on its prototype, shows again.
      Reflect.deleteProperty(navigator, 'requestMIDIAccess');
    },
  };
}
