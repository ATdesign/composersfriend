/**
 * An audio engine for the tests of the apps: it makes no sound. Stand-ins
 * take the place of the audio library, the clock and the MIDI devices, and a
 * test moves the clock itself.
 */

import { type AudioEngine, createAudioEngine } from '../../audio/engine.ts';
import type { MidiAccess } from '../../audio/midi/midi-ports.ts';
import {
  createFakeMidiAccess,
  createManualClock,
  createVoiceMaker,
} from '../../audio/testing/doubles.ts';
import type { AppVoice } from '../audio-options.ts';

/** How the stand-ins of a test behave where a test wants something other than the usual. */
export interface QuietAudioOptions {
  /** What the browser does when asked for MIDI access. It grants it unless told otherwise. */
  readonly midi?: 'granted' | 'refused' | 'unanswered' | 'unsupported';
  /** What fetching the piano does. It arrives at once unless told otherwise. */
  readonly piano?: 'arrives' | 'never arrives' | 'fails';
}

/** An audio engine that is silent, with the means to look at what it was asked to do. */
export function createQuietAudio(options: QuietAudioOptions = {}) {
  const clock = createManualClock();
  const synth = createVoiceMaker();
  const piano = createVoiceMaker();
  const devices = createFakeMidiAccess();
  const ticks = new Set<() => void>();
  let midiRequests = 0;
  let starts = 0;
  const engine: AudioEngine<AppVoice> = createAudioEngine<AppVoice>({
    now: clock.now,
    lookAheadSeconds: 0.1,
    resume: () => {
      starts += 1;
      return Promise.resolve();
    },
    onTick: (fn) => {
      ticks.add(fn);
      return () => ticks.delete(fn);
    },
    requestFrame: () => {},
    onPageHide: () => () => {},
    reportError: (error) => {
      throw error;
    },
    instruments: {
      synth: { createVoices: synth.createVoices },
      piano: {
        load: () => {
          if (options.piano === 'never arrives') {
            return new Promise<void>(() => {});
          }
          return options.piano === 'fails'
            ? Promise.reject(new Error('offline'))
            : Promise.resolve();
        },
        createVoices: piano.createVoices,
      },
    },
    initialInstrument: 'synth',
    midi: {
      requestAccess:
        options.midi === 'unsupported'
          ? null
          : () => {
              midiRequests += 1;
              if (options.midi === 'unanswered') {
                return new Promise<MidiAccess>(() => {});
              }
              return options.midi === 'refused'
                ? Promise.reject(new Error('Permission denied.'))
                : Promise.resolve<MidiAccess>(devices.access);
            },
      toMidiTime: (audioTime) => audioTime * 1000,
      nowMs: clock.nowMs,
      after: clock.after,
    },
  });
  return {
    engine,
    synth,
    piano,
    devices,
    midiRequests: () => midiRequests,
    starts: () => starts,
    clock,
    /** Lets the given seconds pass, with a tick every 25 ms. */
    run(seconds: number): void {
      for (let passed = 0; passed < seconds - 1e-9; passed += 0.025) {
        clock.advance(0.025);
        for (const tick of [...ticks]) {
          tick();
        }
      }
    },
  };
}

export type QuietAudio = ReturnType<typeof createQuietAudio>;
