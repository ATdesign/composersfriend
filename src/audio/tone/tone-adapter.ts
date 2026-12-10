/**
 * The one place where the library talks to Tone.js.
 *
 * Tone supplies three things: the audio clock, a ticker that keeps running
 * while the page is hidden, and the instruments. The transport is the
 * library's own (core/sequencer/look-ahead-transport.ts); Tone's global
 * Transport is not used, so nothing here is shared with other code on the
 * page that plays through Tone.
 *
 * Importing this file creates Tone's audio context, which stays silent and
 * stopped until startAudio() is called from a click or a key press.
 *
 * Nothing here can run without a browser, so it has no unit tests. It is kept
 * to plain calls, and checked by ear and by measurement on the audio check
 * page (dev/audio-check.html).
 */

import * as Tone from 'tone';
import type { MidiNote } from '../../core/index.ts';
import { PIANO_SAMPLES } from '../piano-samples.ts';
import type { Instrument } from '../sound-output.ts';
import type { Voices } from '../voice-sink.ts';

/** How long retired voices take to fade out, in seconds: short, and long enough not to click. */
const RETIRE_FADE_SECONDS = 0.02;

/** How long after the fade retired voices are thrown away, in seconds. */
const RETIRE_DISPOSE_SECONDS = 0.1;

/**
 * Output levels. Measured on the audio check page, a seven-note chord peaks at
 * about 0.56 of full scale with the synth and 0.58 with the piano.
 */
const SYNTH_LEVEL = 0.25;
const PIANO_LEVEL = 0.5;

/** How long a piano note takes to die away after its key is released, in seconds. */
const PIANO_RELEASE_SECONDS = 1;

/** The audio clock: the time, in seconds, of what the audio output is producing right now. */
export function audioNow(): number {
  return Tone.getContext().currentTime;
}

/** How far ahead of the audio clock Tone itself schedules, in seconds. The transport uses the same. */
export function audioLookAheadSeconds(): number {
  return Tone.getContext().lookAhead;
}

/** Starts the audio output. Browsers allow this only from a click or a key press. */
export function startAudio(): Promise<void> {
  return Tone.start();
}

/** True once the audio output runs. */
export function isAudioRunning(): boolean {
  return Tone.getContext().state === 'running';
}

/**
 * Calls fn at Tone's update interval (half the look-ahead). The ticks come
 * from a worker, so they keep coming while the page is hidden. Returns the
 * function that ends them.
 */
export function onAudioTick(fn: () => void): () => void {
  const context = Tone.getContext();
  context.on('tick', fn);
  return () => {
    context.off('tick', fn);
  };
}

/**
 * The time on the clock of performance.now(), in milliseconds, at which what
 * is scheduled for the given audio time leaves the audio graph. MIDI messages
 * are stamped with it, so a device plays in step with the page's own sound.
 */
export function audioTimeToPerformanceMs(audioTime: number): number {
  const context = Tone.getContext();
  const raw = context.rawContext;
  const latencySeconds = 'baseLatency' in raw ? raw.baseLatency : 0;
  return performance.now() + (audioTime - context.currentTime + latencySeconds) * 1000;
}

type ToneInstrument = Tone.PolySynth | Tone.Sampler;

function toFrequencies(pitches: readonly MidiNote[]): number[] {
  return pitches.map((pitch) => Tone.mtof(pitch as Tone.Unit.MidiNote));
}

/**
 * Wraps a Tone instrument as a set of voices with its own output level.
 * Retiring fades that output out and then disposes of everything, which
 * silences whatever state the instrument is in.
 */
function voicesOf(instrument: ToneInstrument, level: number): Voices {
  const output = new Tone.Gain(level).toDestination();
  instrument.connect(output);

  return {
    attack(pitches: readonly MidiNote[], audioTime: number): void {
      instrument.triggerAttack(toFrequencies(pitches), audioTime);
    },

    release(pitches: readonly MidiNote[], audioTime: number): void {
      instrument.triggerRelease(toFrequencies(pitches), audioTime);
    },

    retire(): void {
      const context = Tone.getContext();
      // From the audio clock's own "now": Tone's default start time lies a look-ahead later.
      output.gain.linearRampTo(0, RETIRE_FADE_SECONDS, context.immediate());
      context.setTimeout(() => {
        instrument.dispose();
        output.dispose();
      }, RETIRE_FADE_SECONDS + RETIRE_DISPOSE_SECONDS);
    },
  };
}

/** The built-in synthesiser: Tone's plain synth voice, as the first version of the app used. */
export function createSynthInstrument(): Instrument {
  return {
    createVoices: () => voicesOf(new Tone.PolySynth(Tone.Synth), SYNTH_LEVEL),
  };
}

/**
 * The sampled piano. Its thirty files are fetched from the folder at baseUrl
 * (ending in a slash) the first time the piano is chosen, about 2 MB in all.
 */
export function createPianoInstrument(baseUrl: string): Instrument {
  let samples: Record<number, AudioBuffer> | null = null;

  async function fetchSample(pitch: MidiNote, file: string): Promise<[MidiNote, AudioBuffer]> {
    const buffer = (await Tone.ToneAudioBuffer.fromUrl(baseUrl + file)).get();
    if (buffer === undefined) {
      throw new Error(`The piano sample ${file} arrived empty`);
    }
    return [pitch, buffer];
  }

  return {
    async load(): Promise<void> {
      const fetched = await Promise.all(
        PIANO_SAMPLES.map((sample) => fetchSample(sample.pitch, sample.file)),
      );
      samples = Object.fromEntries(fetched);
    },

    createVoices(): Voices {
      if (samples === null) {
        throw new Error('The piano was asked to sound before its samples were fetched');
      }
      const sampler = new Tone.Sampler({ urls: samples, release: PIANO_RELEASE_SECONDS });
      return voicesOf(sampler, PIANO_LEVEL);
    },
  };
}
