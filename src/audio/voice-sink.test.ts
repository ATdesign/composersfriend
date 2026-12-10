import { describe, expect, it } from 'vitest';
import { createManualClock, createVoiceMaker } from './testing/doubles.ts';
import { createVoiceSink, type VoiceSink } from './voice-sink.ts';

const REACH_SECONDS = 0.15;

function createRig() {
  const clock = createManualClock();
  const maker = createVoiceMaker();
  const sink: VoiceSink = createVoiceSink({
    createVoices: maker.createVoices,
    now: clock.now,
    reachSeconds: REACH_SECONDS,
  });
  return { clock, maker, sink };
}

describe('createVoiceSink', () => {
  it('makes no voices until a note is due', () => {
    const { maker, sink } = createRig();

    sink.wake();
    sink.noteOff([60], 0);
    sink.allNotesOff();

    expect(maker.setsMade).toBe(0);
    expect(maker.events).toEqual([]);
  });

  it('hands a call within reach to the voices at once, with its exact time', () => {
    const { maker, sink } = createRig();

    sink.noteOn([60, 64, 67], 0.1);
    sink.noteOff([60, 64, 67], 0.15);

    expect(maker.events).toEqual([
      { set: 1, type: 'attack', pitches: [60, 64, 67], audioTime: 0.1 },
      { set: 1, type: 'release', pitches: [60, 64, 67], audioTime: 0.15 },
    ]);
  });

  it('keeps a call for a later time until a wake finds it within reach', () => {
    const { clock, maker, sink } = createRig();
    sink.noteOn([60], 0);
    sink.noteOff([60], 2);
    expect(maker.events).toHaveLength(1);

    clock.advance(1.8);
    sink.wake();
    expect(maker.events).toHaveLength(1);

    clock.advance(0.05);
    sink.wake();
    expect(maker.events.at(-1)).toEqual({ set: 1, type: 'release', pitches: [60], audioTime: 2 });
  });

  it('hands on what waits when the next call arrives, earliest first', () => {
    const { clock, maker, sink } = createRig();
    sink.noteOn([60], 0);
    sink.noteOff([60], 1);
    clock.advance(1);

    sink.noteOn([64], 1.05);

    expect(maker.events.map((event) => event.type)).toEqual(['attack', 'release', 'attack']);
  });

  it('ignores a call without pitches', () => {
    const { maker, sink } = createRig();

    sink.noteOn([], 0);
    sink.noteOff([], 0);

    expect(maker.setsMade).toBe(0);
  });

  it('is not affected when the caller changes the array it passed', () => {
    const { clock, maker, sink } = createRig();
    const pitches = [60, 64];
    sink.noteOn(pitches, 1);

    pitches.push(67);
    clock.advance(1);
    sink.wake();

    expect(maker.events).toEqual([{ set: 1, type: 'attack', pitches: [60, 64], audioTime: 1 }]);
  });

  describe('allNotesOff', () => {
    it('retires the voices, so that whatever they were doing falls silent', () => {
      const { maker, sink } = createRig();
      sink.noteOn([60, 64], 0);

      sink.allNotesOff();

      expect(maker.events.at(-1)).toEqual({ set: 1, type: 'retire' });
      expect(maker.sounding()).toEqual([]);
    });

    it('drops the calls that wait: a queued release never reaches the next voices', () => {
      const { clock, maker, sink } = createRig();
      sink.noteOn([60], 0);
      sink.noteOff([60], 2);

      sink.allNotesOff();
      clock.advance(5);
      sink.wake();

      expect(maker.events).toEqual([
        { set: 1, type: 'attack', pitches: [60], audioTime: 0 },
        { set: 1, type: 'retire' },
      ]);
    });

    it('drops a queued attack too, so nothing starts after the silence', () => {
      const { clock, maker, sink } = createRig();
      sink.noteOn([60], 1);

      sink.allNotesOff();
      clock.advance(5);
      sink.wake();

      expect(maker.setsMade).toBe(0);
    });

    it('plays the next note on a fresh set of voices and never touches the retired one', () => {
      const { maker, sink } = createRig();
      sink.noteOn([60], 0);
      sink.allNotesOff();

      sink.noteOn([62], 0.01);
      sink.noteOff([62], 0.05);

      expect(maker.setsMade).toBe(2);
      expect(maker.events.slice(2)).toEqual([
        { set: 2, type: 'attack', pitches: [62], audioTime: 0.01 },
        { set: 2, type: 'release', pitches: [62], audioTime: 0.05 },
      ]);
    });

    it('does nothing when nothing sounds and nothing waits', () => {
      const { maker, sink } = createRig();

      sink.allNotesOff();
      sink.allNotesOff();

      expect(maker.events).toEqual([]);
    });

    it('leaves the sink usable when retiring throws', () => {
      const clock = createManualClock();
      let made = 0;
      const sink = createVoiceSink({
        createVoices: () => {
          made += 1;
          return {
            attack(): void {},
            release(): void {},
            retire(): void {
              throw new Error('could not retire');
            },
          };
        },
        now: clock.now,
        reachSeconds: REACH_SECONDS,
      });
      sink.noteOn([60], 0);

      expect(() => sink.allNotesOff()).toThrow('could not retire');
      sink.noteOn([62], 0);

      expect(made).toBe(2);
    });
  });

  describe('useVoices', () => {
    it('silences what sounds and plays the next note with voices from the new maker', () => {
      const { maker, sink } = createRig();
      const other = createVoiceMaker();
      sink.noteOn([60], 0);

      sink.useVoices(other.createVoices);
      sink.noteOn([62], 0.01);

      expect(maker.events.at(-1)).toEqual({ set: 1, type: 'retire' });
      expect(other.events).toEqual([{ set: 1, type: 'attack', pitches: [62], audioTime: 0.01 }]);
    });

    it('keeps the calls that wait: a queued attack is played by the new voices', () => {
      const { clock, maker, sink } = createRig();
      const other = createVoiceMaker();
      sink.noteOn([60], 1);

      sink.useVoices(other.createVoices);
      clock.advance(1);
      sink.wake();

      expect(maker.setsMade).toBe(0);
      expect(other.events).toEqual([{ set: 1, type: 'attack', pitches: [60], audioTime: 1 }]);
    });

    it('drops a release that waits for a note of the old voices instead of making new ones for it', () => {
      const { clock, sink } = createRig();
      const other = createVoiceMaker();
      sink.noteOn([60], 0);
      sink.noteOff([60], 1);

      sink.useVoices(other.createVoices);
      clock.advance(1);
      sink.wake();

      expect(other.setsMade).toBe(0);
    });
  });

  it('rejects a reach that is negative or not a number', () => {
    const maker = createVoiceMaker();
    const now = (): number => 0;

    for (const reachSeconds of [-0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        createVoiceSink({ createVoices: maker.createVoices, now, reachSeconds }),
      ).toThrow(RangeError);
    }
  });
});
