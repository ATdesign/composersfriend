/**
 * The sound of the page itself: one note sink, a switch, and a choice of
 * instruments.
 *
 * An instrument may need fetching before it can sound (a sampled piano). It is
 * fetched the first time it is chosen, and until it has arrived the instrument
 * chosen before keeps sounding, so choosing never causes a silence.
 */

import { createValue, type MidiNote, type NoteSink, type ReadonlyValue } from '../core/index.ts';
import { createVoiceSink, type Voices } from './voice-sink.ts';

/** Something that can make voices, perhaps after fetching what it needs. */
export interface Instrument {
  /**
   * Fetches what the instrument needs and resolves once it can sound. Called
   * the first time the instrument is chosen, and again when it is chosen after
   * a failure. Absent for an instrument that needs nothing.
   */
  readonly load?: () => Promise<void>;
  /** Makes a fresh set of voices. Only called once load() has resolved. */
  createVoices(): Voices;
}

export interface SoundState<Id extends string> {
  /** False when the page's own sound is switched off. */
  readonly enabled: boolean;
  /** The instrument the user chose. */
  readonly chosen: Id;
  /** The instrument that plays: the chosen one once it has arrived, until then the one before it. */
  readonly sounding: Id;
  /** Whether the chosen instrument is still being fetched, or could not be. */
  readonly fetching: 'no' | 'yes' | 'failed';
}

export interface SoundOutputOptions<Id extends string> {
  readonly instruments: Readonly<Record<Id, Instrument>>;
  /** The instrument that plays first. It must need no fetching. */
  readonly initial: Id;
  /** Reads the audio clock, in seconds. */
  readonly now: () => number;
  /** How far ahead of the clock a call is handed to the voices, in seconds (see VoiceSinkOptions). */
  readonly reachSeconds: number;
}

export interface SoundOutput<Id extends string> {
  /** The sink to give a player. */
  readonly sink: NoteSink;
  readonly state: ReadonlyValue<SoundState<Id>>;
  /** Switches the sound on or off. Switching it off silences what sounds. */
  setEnabled(enabled: boolean): void;
  /** Chooses the instrument, fetching it first when it needs that. */
  choose(instrument: Id): void;
  /** Hands on the calls that have come due. Call it regularly, as the transport is woken. */
  wake(): void;
  /** Silences what sounds, for good: the sink takes no more notes afterwards. */
  dispose(): void;
}

/** @throws RangeError when the initial instrument needs fetching, or the reach is not valid. */
export function createSoundOutput<Id extends string>(
  options: SoundOutputOptions<Id>,
): SoundOutput<Id> {
  const { instruments, initial } = options;
  if (instruments[initial].load !== undefined) {
    throw new RangeError(
      `The first instrument must sound at once, but "${initial}" needs fetching`,
    );
  }
  const voiceSink = createVoiceSink({
    createVoices: () => instruments[initial].createVoices(),
    now: options.now,
    reachSeconds: options.reachSeconds,
  });
  const state = createValue<SoundState<Id>>(
    { enabled: true, chosen: initial, sounding: initial, fetching: 'no' },
    (a, b) =>
      a.enabled === b.enabled &&
      a.chosen === b.chosen &&
      a.sounding === b.sounding &&
      a.fetching === b.fetching,
  );
  /** The instruments that were fetched and can sound now. */
  const arrived = new Set<Id>();
  /** The instruments being fetched right now. */
  const onTheirWay = new Set<Id>();
  let disposed = false;

  /** True while a note that arrives is to be played. */
  function isPlaying(): boolean {
    return state.get().enabled && !disposed;
  }

  function update(change: Partial<SoundState<Id>>): void {
    state.set({ ...state.get(), ...change });
  }

  /** Makes the instrument the one that plays. It is the chosen one, and it can sound. */
  function play(id: Id): void {
    if (state.get().sounding !== id) {
      voiceSink.useVoices(() => instruments[id].createVoices());
    }
    update({ chosen: id, sounding: id, fetching: 'no' });
  }

  function fetch(id: Id, load: () => Promise<void>): void {
    onTheirWay.add(id);
    // Started at once, and inside a promise, so that a load that throws is a failed fetch like any other.
    new Promise<void>((resolve) => {
      resolve(load());
    }).then(
      () => {
        onTheirWay.delete(id);
        arrived.add(id);
        if (state.get().chosen === id) {
          play(id);
        }
      },
      () => {
        onTheirWay.delete(id);
        if (state.get().chosen === id) {
          update({ fetching: 'failed' });
        }
      },
    );
  }

  return {
    sink: {
      noteOn(pitches: readonly MidiNote[], audioTime: number): void {
        if (isPlaying()) {
          voiceSink.noteOn(pitches, audioTime);
        }
      },
      noteOff(pitches: readonly MidiNote[], audioTime: number): void {
        if (isPlaying()) {
          voiceSink.noteOff(pitches, audioTime);
        }
      },
      allNotesOff(): void {
        voiceSink.allNotesOff();
      },
    },

    state,

    setEnabled(enabled: boolean): void {
      if (enabled === state.get().enabled) {
        return;
      }
      if (!enabled) {
        voiceSink.allNotesOff();
      }
      update({ enabled });
    },

    choose(id: Id): void {
      const { load } = instruments[id];
      if (load === undefined || arrived.has(id)) {
        play(id);
        return;
      }
      update({ chosen: id, fetching: 'yes' });
      if (!onTheirWay.has(id)) {
        fetch(id, load);
      }
    },

    wake(): void {
      voiceSink.wake();
    },

    dispose(): void {
      disposed = true;
      voiceSink.allNotesOff();
    },
  };
}
