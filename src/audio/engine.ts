/**
 * Everything a page needs to be heard, wired together: a transport on the
 * audio clock, the page's own sound, and MIDI output. MIDI input comes with
 * it, since it is asked of the browser in the same way.
 *
 * The engine owns no browser object. What it needs from the browser and from
 * the audio library comes in as ports (see AudioEnginePorts), so it can be
 * built and tested without either; browser.ts hands in the real ones.
 *
 * Creating an engine starts nothing: no sound, no MIDI request, no timer of
 * its own. It keeps the transport and the sinks awake from the ticks it is
 * given, and the transport also from animation frames while something plays.
 */

import { createLookAheadTransport, type NoteSink, type TransportPort } from '../core/index.ts';
import { createMidiInput, type MidiInput } from './midi/midi-input.ts';
import { createMidiOutput, type MidiOutput, type MidiOutputOptions } from './midi/midi-output.ts';
import { createSoundOutput, type Instrument, type SoundOutput } from './sound-output.ts';

export interface AudioEnginePorts<Id extends string> {
  /** Reads the audio clock, in seconds. */
  readonly now: () => number;
  /** How far ahead of the clock notes are scheduled, in seconds. */
  readonly lookAheadSeconds: number;
  /** Starts the audio output. Browsers allow this only from a click or a key press. */
  readonly resume: () => Promise<void>;
  /**
   * Calls fn at short regular intervals, shorter than the look-ahead, also
   * while the page is hidden. Returns the function that ends it.
   */
  readonly onTick: (fn: () => void) => () => void;
  /** Calls fn once, before the page is next painted. */
  readonly requestFrame: (fn: () => void) => void;
  /** Calls fn when the page is being left or put away. Returns the function that ends it. */
  readonly onPageHide: (fn: () => void) => () => void;
  /** Is told an error that has nowhere else to go, so that it is seen and nothing else stops. */
  readonly reportError: (error: unknown) => void;
  readonly instruments: Readonly<Record<Id, Instrument>>;
  /** The instrument that plays first. It must need no fetching. */
  readonly initialInstrument: Id;
  readonly midi: Pick<
    MidiOutputOptions,
    | 'requestAccess'
    | 'toMidiTime'
    | 'nowMs'
    | 'after'
    | 'slowAfterMs'
    | 'channel'
    | 'velocity'
    | 'program'
  >;
}

export interface AudioEngine<Id extends string> {
  /** The transport to give a player. */
  readonly transport: TransportPort;
  /** The sinks to give a player: the page's own sound, then MIDI. */
  readonly sinks: readonly NoteSink[];
  readonly sound: SoundOutput<Id>;
  readonly midi: MidiOutput;
  /** The keys played on a MIDI device, for a page that takes notes in. Off until it is turned on. */
  readonly midiInput: MidiInput;
  /**
   * Starts the audio output. Call it from the click or key press that first
   * asks for sound; calling it again does no harm.
   */
  start(): Promise<void>;
  /** Silences everything and lets go of the browser. The engine cannot be used afterwards. */
  dispose(): void;
}

/**
 * How far beyond the look-ahead a sink hands calls on, in seconds. The margin
 * covers the transport's lead-in, so that everything playback sends is handed
 * on at once and only a preview's release waits in a sink.
 */
const REACH_BEYOND_LOOK_AHEAD_SECONDS = 0.05;

export function createAudioEngine<Id extends string>(ports: AudioEnginePorts<Id>): AudioEngine<Id> {
  const reachSeconds = ports.lookAheadSeconds + REACH_BEYOND_LOOK_AHEAD_SECONDS;
  const clocked = createLookAheadTransport({
    now: ports.now,
    lookAheadSeconds: ports.lookAheadSeconds,
  });
  const sound = createSoundOutput({
    instruments: ports.instruments,
    initial: ports.initialInstrument,
    now: ports.now,
    reachSeconds,
  });
  const midi = createMidiOutput({ ...ports.midi, reachMs: reachSeconds * 1000 });
  const midiInput = createMidiInput({
    requestAccess: ports.midi.requestAccess,
    after: ports.midi.after,
    nowMs: ports.midi.nowMs,
    ...(ports.midi.slowAfterMs === undefined ? {} : { slowAfterMs: ports.midi.slowAfterMs }),
  });

  let disposed = false;
  let framesRunning = false;

  /** Runs one piece of regular work. Its error is reported, so that the pieces after it still run. */
  function attempt(work: () => void): void {
    try {
      work();
    } catch (error) {
      ports.reportError(error);
    }
  }

  /**
   * While something plays, the transport is also woken on every frame, so that
   * the playhead on screen moves with the sound. The frames end with playback.
   */
  function onFrame(): void {
    if (disposed || !clocked.running) {
      framesRunning = false;
      return;
    }
    attempt(clocked.wake);
    ports.requestFrame(onFrame);
  }

  /**
   * The transport as the player gets it: starting it also starts the frames.
   * Once the engine is disposed of it does not start any more, since nothing
   * would keep it awake.
   */
  const transport: TransportPort = {
    setTempo: clocked.setTempo,
    setLoopLength: clocked.setLoopLength,
    seek: clocked.seek,
    position: clocked.position,
    now: clocked.now,
    schedule: clocked.schedule,
    clearSchedule: clocked.clearSchedule,
    stop: clocked.stop,
    atAudioTime: clocked.atAudioTime,
    start(): void {
      if (disposed) {
        return;
      }
      clocked.start();
      if (!framesRunning) {
        framesRunning = true;
        ports.requestFrame(onFrame);
      }
    },
  };

  function onTick(): void {
    attempt(clocked.wake);
    attempt(sound.wake);
    attempt(midi.wake);
  }

  const stopTicks = ports.onTick(onTick);
  // A device keeps a note until it is told to stop, and a page that is gone can tell it nothing.
  const stopWatchingPage = ports.onPageHide(midi.silence);

  return {
    transport,
    sinks: [sound.sink, midi.sink],
    sound,
    midi,
    midiInput,

    start(): Promise<void> {
      return ports.resume();
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      stopTicks();
      stopWatchingPage();
      clocked.stop();
      sound.dispose();
      midi.dispose();
      midiInput.dispose();
    },
  };
}
