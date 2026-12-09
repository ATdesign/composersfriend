import { describe, expect, it } from 'vitest';
import {
  createFakeMidiPort,
  createManualClock,
  describeMessages,
  type FakeMidiPort,
  type SentMessage,
} from '../testing/doubles.ts';
import type { MidiOutputPort } from './midi-ports.ts';
import { createMidiSink, type MidiSink, type MidiSinkOptions } from './midi-sink.ts';

const REACH_MS = 150;

interface Rig {
  readonly sink: MidiSink;
  readonly clock: ReturnType<typeof createManualClock>;
  readonly sent: SentMessage[];
  readonly a: FakeMidiPort;
  readonly b: FakeMidiPort;
  /** Chooses the port the sink plays on, or none. */
  use(port: MidiOutputPort | null): void;
  /** What was sent, one line per message, e.g. "a: on 60 ch0 v100 @0". */
  log(): string[];
}

/**
 * A sink on port "a". The audio clock and the MIDI clock are one clock here,
 * read in seconds and in milliseconds, so an audio time of 0.5 is stamped 500.
 */
function createRig(options: Partial<MidiSinkOptions> = {}): Rig {
  const clock = createManualClock();
  const sent: SentMessage[] = [];
  const a = createFakeMidiPort('a', sent);
  const b = createFakeMidiPort('b', sent);
  let current: MidiOutputPort | null = a;
  const sink = createMidiSink({
    port: () => current,
    toMidiTime: (audioTime) => audioTime * 1000,
    nowMs: clock.nowMs,
    reachMs: REACH_MS,
    ...options,
  });
  return {
    sink,
    clock,
    sent,
    a,
    b,
    use(port) {
      current = port;
    },
    log: () => describeMessages(sent),
  };
}

describe('createMidiSink', () => {
  it('sends nothing until it is given a note', () => {
    const { sink, sent } = createRig();

    sink.wake();
    sink.allNotesOff();
    sink.releaseHeld();

    expect(sent).toEqual([]);
  });

  it('sends one note-on message per pitch, stamped with the time the note is due (INT-10)', () => {
    const { sink, log } = createRig();

    sink.noteOn([60, 64, 67], 0.1);

    expect(log()).toEqual([
      'a: on 60 ch0 v100 @100',
      'a: on 64 ch0 v100 @100',
      'a: on 67 ch0 v100 @100',
    ]);
  });

  it('stamps a note-off a millisecond ahead of its time, so that it precedes a note-on for that time', () => {
    const { sink, log } = createRig();

    sink.noteOn([60], 0);
    sink.noteOff([60], 0.1);
    sink.noteOn([60], 0.1);

    expect(log()).toEqual([
      'a: on 60 ch0 v100 @0',
      'a: off 60 ch0 v0 @99',
      'a: on 60 ch0 v100 @100',
    ]);
  });

  it('converts audio time with the function it was given', () => {
    // The audio clock reads 0 where the MIDI clock reads 5000.
    const { sink, log } = createRig({
      toMidiTime: (audioTime) => 5000 + audioTime * 1000,
      nowMs: () => 5000,
    });

    sink.noteOn([60], 0.02);

    expect(log()).toEqual(['a: on 60 ch0 v100 @5020']);
  });

  it('sends on the channel and with the velocity it was given', () => {
    const { sink, log } = createRig({ channel: 9, velocity: 64 });

    sink.noteOn([36], 0);
    sink.noteOff([36], 0.05);

    expect(log()).toEqual(['a: on 36 ch9 v64 @0', 'a: off 36 ch9 v0 @49']);
  });

  it('never sends an empty message, and nothing for a call without pitches (INT-13)', () => {
    const { sink, sent } = createRig();

    sink.noteOn([], 0);
    sink.noteOff([], 0);
    sink.allNotesOff();

    expect(sent).toEqual([]);
  });

  it('leaves out values that are not MIDI notes', () => {
    const { sink, log } = createRig();

    sink.noteOn([-1, 60, 128, 60.5], 0);

    expect(log()).toEqual(['a: on 60 ch0 v100 @0']);
  });

  it('sends no note-off for a pitch it never started', () => {
    const { sink, sent } = createRig();

    sink.noteOff([60], 0);

    expect(sent).toEqual([]);
  });

  it('ends a pitch that still sounds before it starts it again', () => {
    const { sink, log } = createRig();

    sink.noteOn([60], 0);
    sink.noteOn([60], 0.1);
    sink.noteOff([60], 0.15);

    expect(log()).toEqual([
      'a: on 60 ch0 v100 @0',
      'a: off 60 ch0 v0 @99',
      'a: on 60 ch0 v100 @100',
      'a: off 60 ch0 v0 @149',
    ]);
  });

  describe('calls for a later time', () => {
    it('wait in the sink until a wake finds them within reach', () => {
      const { sink, clock, log } = createRig();
      sink.noteOn([60], 0);
      sink.noteOff([60], 2);
      expect(log()).toEqual(['a: on 60 ch0 v100 @0']);

      clock.advance(1.8);
      sink.wake();
      expect(log()).toHaveLength(1);

      clock.advance(0.05);
      sink.wake();
      expect(log()).toEqual(['a: on 60 ch0 v100 @0', 'a: off 60 ch0 v0 @1999']);
    });

    it('are dropped by allNotesOff: a preview does not cut short the note that follows it (INT-11)', () => {
      const { sink, clock, log } = createRig();
      // A two-second preview, clicked again after half a second.
      sink.noteOn([60], 0);
      sink.noteOff([60], 2);
      clock.advance(0.5);
      sink.allNotesOff();
      sink.noteOn([60], 0.5);
      sink.noteOff([60], 2.5);

      // Two seconds after the first click, where its release was queued, nothing is sent.
      clock.advance(1.7);
      sink.wake();
      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'a: off 60 ch0 v0 @499',
        'a: on 60 ch0 v100 @500',
      ]);

      clock.advance(0.2);
      sink.wake();
      expect(log().at(-1)).toBe('a: off 60 ch0 v0 @2499');
    });
  });

  describe('allNotesOff', () => {
    it('releases at once every note that sounds, and then holds none', () => {
      const { sink, clock, log, sent } = createRig();
      sink.noteOn([60, 64], 0);
      clock.advance(0.5);

      sink.allNotesOff();
      const afterFirst = sent.length;
      sink.allNotesOff();

      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'a: on 64 ch0 v100 @0',
        'a: off 60 ch0 v0 @499',
        'a: off 64 ch0 v0 @499',
      ]);
      expect(sent).toHaveLength(afterFirst);
    });

    it('releases a note whose note-on is still on its way right behind it, so it cannot hang', () => {
      const { sink, clock, log } = createRig();
      clock.advance(1);
      // Playback hands a note over a tenth of a second early; Stop comes before it sounds.
      sink.noteOn([60], 1.1);

      sink.allNotesOff();

      expect(log()).toEqual(['a: on 60 ch0 v100 @1100', 'a: off 60 ch0 v0 @1101']);
    });

    it('leaves the sink ready for the next note', () => {
      const { sink, log } = createRig();
      sink.noteOn([60], 0);
      sink.allNotesOff();

      sink.noteOn([62], 0.01);

      expect(log().at(-1)).toBe('a: on 62 ch0 v100 @10');
    });
  });

  describe('more than one port', () => {
    it('sends a note-off to the port that got the note-on, also after another was chosen (INT-03)', () => {
      const { sink, use, b, log } = createRig();
      sink.noteOn([60], 0);

      use(b);
      sink.noteOff([60], 0.1);
      sink.noteOn([62], 0.1);

      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'a: off 60 ch0 v0 @99',
        'b: on 62 ch0 v100 @100',
      ]);
    });

    it('releases what sounds on the old port with releaseHeld, and keeps what waits for the new one', () => {
      const { sink, use, b, clock, log } = createRig();
      sink.noteOn([60], 0);
      sink.noteOn([64], 1);
      clock.advance(0.5);

      sink.releaseHeld();
      use(b);
      clock.advance(0.5);
      sink.wake();

      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'a: off 60 ch0 v0 @499',
        'b: on 64 ch0 v100 @1000',
      ]);
    });

    it('drops calls while there is no port, and keeps nothing for a device that may come later', () => {
      const { sink, use, a, clock, sent } = createRig();
      use(null);

      sink.noteOn([60], 0);
      sink.noteOn([62], 5);
      use(a);
      clock.advance(5);
      sink.wake();

      expect(sent).toEqual([]);
    });

    it('drops a note that comes due after the port was taken away', () => {
      const { sink, use, clock, log } = createRig();
      sink.noteOn([60], 0);
      sink.noteOn([64], 1);

      use(null);
      clock.advance(1);
      sink.wake();
      sink.noteOn([67], 1);

      expect(log()).toEqual(['a: on 60 ch0 v100 @0']);
    });

    it('still releases a held note when the port is taken away', () => {
      const { sink, use, log } = createRig();
      sink.noteOn([60], 0);

      use(null);
      sink.noteOff([60], 0.1);
      sink.noteOn([62], 0.1);

      expect(log()).toEqual(['a: on 60 ch0 v100 @0', 'a: off 60 ch0 v0 @99']);
    });
  });

  describe('a port that went away', () => {
    it('does not make a send throw: later calls simply do nothing (INT-12)', () => {
      const { sink, a, sent } = createRig();
      sink.noteOn([60], 0);
      a.refuses = true;
      a.state = 'disconnected';

      expect(() => {
        sink.noteOff([60], 0.1);
        sink.noteOn([62], 0.1);
        sink.allNotesOff();
        sink.wake();
      }).not.toThrow();
      expect(sent).toHaveLength(1);
    });

    it('is forgotten by forgetDisconnected: its notes are not released later', () => {
      const { sink, a, use, b, clock, log } = createRig();
      sink.noteOn([60], 0);
      use(b);
      sink.noteOn([62], 0);
      a.state = 'disconnected';

      sink.forgetDisconnected();
      a.state = 'connected';
      clock.advance(1);
      sink.allNotesOff();

      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'b: on 62 ch0 v100 @0',
        'b: off 62 ch0 v0 @999',
      ]);
    });
  });

  it('rejects a channel, a velocity or a reach that is out of range', () => {
    for (const options of [
      { channel: -1 },
      { channel: 16 },
      { channel: 1.5 },
      { velocity: 0 },
      { velocity: 128 },
      { velocity: 63.5 },
      { reachMs: -1 },
      { reachMs: Number.NaN },
    ]) {
      expect(() => createRig(options)).toThrow(RangeError);
    }
  });
});
