import { describe, expect, it } from 'vitest';
import {
  createSoundOutput,
  type Instrument,
  type SoundOutput,
  type SoundState,
} from './sound-output.ts';
import { createManualClock, createVoiceMaker, type VoiceMaker } from './testing/doubles.ts';

type Voice = 'synth' | 'piano';

/** A promise a test settles by hand, as a download that arrives or fails when the test says so. */
interface Download {
  readonly promise: Promise<void>;
  arrive(): void;
  fail(): void;
}

function createDownload(): Download {
  let arrive = (): void => {};
  let fail = (): void => {};
  const promise = new Promise<void>((resolve, reject) => {
    arrive = resolve;
    fail = () => reject(new Error('network down'));
  });
  return { promise, arrive, fail };
}

/** Lets the promise chains that are ready run to their end. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await Promise.resolve();
  }
}

interface Rig {
  readonly output: SoundOutput<Voice>;
  readonly synth: VoiceMaker;
  readonly piano: VoiceMaker;
  /** The piano's downloads, one per time it was asked for. */
  readonly downloads: Download[];
  readonly states: SoundState<Voice>[];
}

function createRig(): Rig {
  const clock = createManualClock();
  const synth = createVoiceMaker();
  const piano = createVoiceMaker();
  const downloads: Download[] = [];
  const instruments: Record<Voice, Instrument> = {
    synth: { createVoices: synth.createVoices },
    piano: {
      load(): Promise<void> {
        const download = createDownload();
        downloads.push(download);
        return download.promise;
      },
      createVoices: piano.createVoices,
    },
  };
  const output = createSoundOutput<Voice>({
    instruments,
    initial: 'synth',
    now: clock.now,
    reachSeconds: 0.15,
  });
  const states: SoundState<Voice>[] = [];
  output.state.subscribe((state) => states.push(state));
  return { output, synth, piano, downloads, states };
}

describe('createSoundOutput', () => {
  it('starts switched on, with the first instrument, and fetches nothing', () => {
    const { output, downloads } = createRig();

    expect(output.state.get()).toEqual({
      enabled: true,
      chosen: 'synth',
      sounding: 'synth',
      fetching: 'no',
    });
    expect(downloads).toEqual([]);
  });

  it('plays through the first instrument', () => {
    const { output, synth } = createRig();

    output.sink.noteOn([60], 0);
    output.sink.noteOff([60], 0.1);

    expect(synth.events).toEqual([
      { set: 1, type: 'attack', pitches: [60], audioTime: 0 },
      { set: 1, type: 'release', pitches: [60], audioTime: 0.1 },
    ]);
  });

  it('rejects a first instrument that needs fetching', () => {
    const maker = createVoiceMaker();
    const needsFetching: Instrument = {
      load: () => Promise.resolve(),
      createVoices: maker.createVoices,
    };

    expect(() =>
      createSoundOutput({
        instruments: { piano: needsFetching },
        initial: 'piano',
        now: () => 0,
        reachSeconds: 0.1,
      }),
    ).toThrow(RangeError);
  });

  describe('the switch', () => {
    it('silences what sounds when switched off, and plays nothing while off', () => {
      const { output, synth } = createRig();
      output.sink.noteOn([60], 0);

      output.setEnabled(false);
      output.sink.noteOn([62], 0.05);
      output.sink.noteOff([62], 0.1);

      expect(synth.events).toEqual([
        { set: 1, type: 'attack', pitches: [60], audioTime: 0 },
        { set: 1, type: 'retire' },
      ]);
      expect(output.state.get().enabled).toBe(false);
    });

    it('plays again from the next note when switched back on', () => {
      const { output, synth } = createRig();
      output.setEnabled(false);
      output.sink.noteOn([60], 0);

      output.setEnabled(true);
      // The note that began while the sound was off is not caught up with; its release finds nothing.
      output.sink.noteOff([60], 0.05);
      output.sink.noteOn([62], 0.05);

      expect(synth.events).toEqual([{ set: 1, type: 'attack', pitches: [62], audioTime: 0.05 }]);
    });

    it('passes "all notes off" on also while switched off', () => {
      const { output, synth } = createRig();
      output.sink.noteOn([60], 0);
      output.setEnabled(false);
      const before = synth.events.length;

      expect(() => output.sink.allNotesOff()).not.toThrow();
      expect(synth.events).toHaveLength(before);
    });

    it('tells its listeners once per change, and not at all when nothing changes', () => {
      const { output, states } = createRig();

      output.setEnabled(true);
      output.setEnabled(false);
      output.setEnabled(false);
      output.choose('synth');

      expect(states.map((state) => state.enabled)).toEqual([false]);
    });
  });

  describe('an instrument that needs fetching', () => {
    it('is fetched when it is first chosen, and the instrument before it keeps playing meanwhile', () => {
      const { output, synth, piano, downloads } = createRig();

      output.choose('piano');
      output.sink.noteOn([60], 0);

      expect(downloads).toHaveLength(1);
      expect(output.state.get()).toEqual({
        enabled: true,
        chosen: 'piano',
        sounding: 'synth',
        fetching: 'yes',
      });
      expect(synth.events).toEqual([{ set: 1, type: 'attack', pitches: [60], audioTime: 0 }]);
      expect(piano.setsMade).toBe(0);
    });

    it('takes over when it has arrived: the old voices fall silent and the next note is its own', async () => {
      const { output, synth, piano, downloads } = createRig();
      output.choose('piano');
      output.sink.noteOn([60], 0);

      downloads[0]?.arrive();
      await settle();
      output.sink.noteOn([62], 0.05);

      expect(output.state.get()).toEqual({
        enabled: true,
        chosen: 'piano',
        sounding: 'piano',
        fetching: 'no',
      });
      expect(synth.events.at(-1)).toEqual({ set: 1, type: 'retire' });
      expect(piano.events).toEqual([{ set: 1, type: 'attack', pitches: [62], audioTime: 0.05 }]);
    });

    it('is fetched once, however often it is chosen while on its way or afterwards', async () => {
      const { output, downloads } = createRig();

      output.choose('piano');
      output.choose('piano');
      downloads[0]?.arrive();
      await settle();
      output.choose('synth');
      output.choose('piano');

      expect(downloads).toHaveLength(1);
      expect(output.state.get().sounding).toBe('piano');
    });

    it('does not take over when another instrument was chosen before it arrived', async () => {
      const { output, piano, downloads } = createRig();
      output.choose('piano');

      output.choose('synth');
      downloads[0]?.arrive();
      await settle();

      expect(output.state.get()).toEqual({
        enabled: true,
        chosen: 'synth',
        sounding: 'synth',
        fetching: 'no',
      });
      expect(piano.setsMade).toBe(0);
    });

    it('plays at once when it is chosen again after it arrived unused', async () => {
      const { output, downloads } = createRig();
      output.choose('piano');
      output.choose('synth');
      downloads[0]?.arrive();
      await settle();

      output.choose('piano');

      expect(downloads).toHaveLength(1);
      expect(output.state.get().sounding).toBe('piano');
    });

    it('says so when fetching fails, keeps the old instrument, and tries again when chosen again', async () => {
      const { output, synth, downloads } = createRig();
      output.choose('piano');

      downloads[0]?.fail();
      await settle();

      expect(output.state.get()).toEqual({
        enabled: true,
        chosen: 'piano',
        sounding: 'synth',
        fetching: 'failed',
      });
      output.sink.noteOn([60], 0);
      expect(synth.events).toHaveLength(1);

      output.choose('piano');
      expect(downloads).toHaveLength(2);
      expect(output.state.get().fetching).toBe('yes');

      downloads[1]?.arrive();
      await settle();
      expect(output.state.get().sounding).toBe('piano');
    });

    it('keeps quiet about a failure when another instrument was chosen meanwhile', async () => {
      const { output, downloads } = createRig();
      output.choose('piano');
      output.choose('synth');

      downloads[0]?.fail();
      await settle();

      expect(output.state.get().fetching).toBe('no');
    });

    it('treats a load that throws as a failed fetch', async () => {
      const maker = createVoiceMaker();
      const output = createSoundOutput<Voice>({
        instruments: {
          synth: { createVoices: maker.createVoices },
          piano: {
            load: () => {
              throw new Error('no network at all');
            },
            createVoices: maker.createVoices,
          },
        },
        initial: 'synth',
        now: () => 0,
        reachSeconds: 0.1,
      });

      expect(() => output.choose('piano')).not.toThrow();
      await settle();

      expect(output.state.get().fetching).toBe('failed');
    });
  });

  it('falls silent for good when disposed of: later notes are not played', () => {
    const { output, synth } = createRig();
    output.sink.noteOn([60], 0);

    output.dispose();
    output.sink.noteOn([62], 0.05);
    output.sink.noteOff([62], 0.1);

    expect(synth.events).toEqual([
      { set: 1, type: 'attack', pitches: [60], audioTime: 0 },
      { set: 1, type: 'retire' },
    ]);
  });

  it('hands on what waits when woken', () => {
    const clock = createManualClock();
    const maker = createVoiceMaker();
    const output = createSoundOutput({
      instruments: { synth: { createVoices: maker.createVoices } },
      initial: 'synth',
      now: clock.now,
      reachSeconds: 0.1,
    });
    output.sink.noteOn([60], 1);
    expect(maker.events).toEqual([]);

    clock.advance(1);
    output.wake();

    expect(maker.events).toEqual([{ set: 1, type: 'attack', pitches: [60], audioTime: 1 }]);
  });
});
