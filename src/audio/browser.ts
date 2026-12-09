/**
 * The audio engine with the browser plugged in: Tone.js for the clock, the
 * ticker and the instruments; the browser for MIDI, frames and timers.
 *
 * This file and tone/tone-adapter.ts are the only parts of the audio layer
 * that need a browser. Like the adapter it is plain wiring without unit
 * tests, checked on the audio check page.
 */

import { type AudioEngine, createAudioEngine } from './engine.ts';
import type { MidiAccess } from './midi/midi-ports.ts';
import {
  audioLookAheadSeconds,
  audioNow,
  audioTimeToPerformanceMs,
  createPianoInstrument,
  createSynthInstrument,
  onAudioTick,
  startAudio,
} from './tone/tone-adapter.ts';

/** The instruments the page's own sound can use. */
export type SoundVoice = 'synth' | 'piano';

export interface BrowserAudioOptions {
  /**
   * The folder with the piano samples, ending in a slash; a relative address
   * is read against the page. Defaults to "sounds/salamander/".
   */
  readonly pianoSamplesUrl?: string;
  /** The MIDI channel to send on, from 0 to 15. Defaults to 0, which devices show as channel 1. */
  readonly midiChannel?: number;
  /** The velocity of every MIDI note, from 1 to 127. Defaults to 100. */
  readonly midiVelocity?: number;
  /**
   * The sound a MIDI device is asked for, as a program number from 0 to 127
   * (65 is the alto saxophone of General MIDI). Left out, it keeps its own.
   */
  readonly midiProgram?: number;
}

const DEFAULT_PIANO_SAMPLES_URL = 'sounds/salamander/';

/** The browser's way to ask for MIDI access, or null when it has no Web MIDI. */
function midiAccessRequest(): (() => Promise<MidiAccess>) | null {
  if (typeof navigator.requestMIDIAccess !== 'function') {
    return null;
  }
  return () => navigator.requestMIDIAccess();
}

function onPageHide(fn: () => void): () => void {
  window.addEventListener('pagehide', fn);
  return () => {
    window.removeEventListener('pagehide', fn);
  };
}

function after(ms: number, fn: () => void): () => void {
  const timer = window.setTimeout(fn, ms);
  return () => {
    window.clearTimeout(timer);
  };
}

/**
 * Creates the audio engine of a page. Nothing sounds and nothing is asked of
 * the user until the page calls start() (from a click or key press) or turns
 * MIDI on.
 */
export function createBrowserAudio(options: BrowserAudioOptions = {}): AudioEngine<SoundVoice> {
  return createAudioEngine<SoundVoice>({
    now: audioNow,
    lookAheadSeconds: audioLookAheadSeconds(),
    resume: startAudio,
    onTick: onAudioTick,
    requestFrame: (fn) => {
      window.requestAnimationFrame(fn);
    },
    onPageHide,
    reportError: (error) => {
      window.reportError(error);
    },
    instruments: {
      synth: createSynthInstrument(),
      piano: createPianoInstrument(options.pianoSamplesUrl ?? DEFAULT_PIANO_SAMPLES_URL),
    },
    initialInstrument: 'synth',
    midi: {
      requestAccess: midiAccessRequest(),
      toMidiTime: audioTimeToPerformanceMs,
      nowMs: () => performance.now(),
      after,
      ...(options.midiChannel === undefined ? {} : { channel: options.midiChannel }),
      ...(options.midiVelocity === undefined ? {} : { velocity: options.midiVelocity }),
      ...(options.midiProgram === undefined ? {} : { program: options.midiProgram }),
    },
  });
}
