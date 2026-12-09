import { describe, expect, it } from 'vitest';
import {
  createFakeMidiAccess,
  createManualClock,
  describeMessages,
  type FakeMidiAccess,
} from '../testing/doubles.ts';
import type { MidiState } from './midi-devices.ts';
import { createMidiOutput, type MidiOutput, type MidiOutputOptions } from './midi-output.ts';
import type { MidiAccess } from './midi-ports.ts';

/** One time the browser was asked for access, with the means to answer. */
interface Asking {
  grant(): void;
  refuse(error: unknown): void;
}

interface Rig {
  readonly output: MidiOutput;
  readonly devices: FakeMidiAccess;
  readonly clock: ReturnType<typeof createManualClock>;
  /** Every time the browser was asked for access, oldest first. */
  readonly askings: Asking[];
  readonly states: MidiState[];
  log(): string[];
}

/** Lets the promise chains that are ready run to their end. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await Promise.resolve();
  }
}

function createRig(options: Partial<MidiOutputOptions> = {}): Rig {
  const clock = createManualClock();
  const devices = createFakeMidiAccess();
  const askings: Asking[] = [];
  const output = createMidiOutput({
    requestAccess: () =>
      new Promise<MidiAccess>((resolve, reject) => {
        askings.push({ grant: () => resolve(devices.access), refuse: reject });
      }),
    toMidiTime: (audioTime) => audioTime * 1000,
    nowMs: clock.nowMs,
    reachMs: 150,
    after: clock.after,
    ...options,
  });
  const states: MidiState[] = [];
  output.state.subscribe((state) => states.push(state));
  return { output, devices, clock, askings, states, log: () => describeMessages(devices.sent) };
}

/** A rig with MIDI turned on and access granted, with the given devices plugged in. */
async function turnedOn(...deviceIds: string[]): Promise<Rig> {
  const rig = createRig();
  for (const id of deviceIds) {
    rig.devices.plugIn(id);
  }
  rig.output.turnOn();
  rig.askings[0]?.grant();
  await settle();
  return rig;
}

describe('createMidiOutput', () => {
  describe('asking the browser', () => {
    it('asks for nothing when it is created (INT-02)', () => {
      const { output, askings, clock } = createRig();

      output.sink.noteOn([60], 0);
      output.wake();
      output.chooseOutput('a');
      output.silence();

      expect(askings).toEqual([]);
      expect(output.state.get()).toEqual({ status: 'off' });
      expect(clock.pendingTimers).toBe(0);
    });

    it('asks once when MIDI is turned on, and says it is connecting', () => {
      const { output, askings } = createRig();

      output.turnOn();
      output.turnOn();

      expect(askings).toHaveLength(1);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: false });
    });

    it('lists the connected outputs and plays on the first once access is granted', async () => {
      const { output, devices, askings } = createRig();
      devices.plugIn('a', 'Synth A');
      devices.plugIn('b', 'Synth B');
      output.turnOn();

      askings[0]?.grant();
      await settle();

      expect(output.state.get()).toEqual({
        status: 'on',
        ports: [
          { id: 'a', name: 'Synth A' },
          { id: 'b', name: 'Synth B' },
        ],
        portId: 'a',
      });
    });

    it('is on with an empty list when no device is connected, and plays nothing', async () => {
      const { output, devices } = await turnedOn();

      output.sink.noteOn([60], 0);

      expect(output.state.get()).toEqual({ status: 'on', ports: [], portId: null });
      expect(devices.sent).toEqual([]);
    });

    it('gives a device without a name a stand-in', async () => {
      const rig = createRig();
      rig.devices.plugIn('x7', null);
      rig.output.turnOn();
      rig.askings[0]?.grant();
      await settle();

      expect(rig.output.state.get()).toMatchObject({
        ports: [{ id: 'x7', name: 'MIDI output x7' }],
      });
    });

    it('says the browser is slow when it has not answered in time, and still takes the answer', async () => {
      const { output, devices, askings, clock } = createRig({ slowAfterMs: 3000 });
      devices.plugIn('a');
      output.turnOn();

      clock.advance(2.9);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: false });

      clock.advance(0.2);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: true });

      askings[0]?.grant();
      await settle();
      expect(output.state.get()).toMatchObject({ status: 'on', portId: 'a' });
    });

    it('waits five seconds before it calls the browser slow, unless told otherwise', () => {
      const { output, clock } = createRig();
      output.turnOn();

      clock.advance(4.9);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: false });

      clock.advance(0.2);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: true });
    });

    it('calls the slow notice off once the browser has answered', async () => {
      const { output, askings, clock } = createRig();
      output.turnOn();

      askings[0]?.grant();
      await settle();

      expect(clock.pendingTimers).toBe(0);
      clock.advance(60);
      expect(output.state.get().status).toBe('on');
    });

    it('says the request was refused, with the browser’s reason, and asks again when turned on again', async () => {
      const { output, askings } = createRig();
      output.turnOn();

      askings[0]?.refuse(new Error('Permission denied.'));
      await settle();
      expect(output.state.get()).toEqual({ status: 'refused', message: 'Permission denied.' });

      output.turnOn();
      expect(askings).toHaveLength(2);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: false });
    });

    it('gives a refusal that is not an error object as text', async () => {
      const { output, askings } = createRig();
      output.turnOn();

      askings[0]?.refuse('blocked by policy');
      await settle();

      expect(output.state.get()).toEqual({ status: 'refused', message: 'blocked by policy' });
    });

    it('treats a request that throws as a refusal', async () => {
      const { output } = createRig({
        requestAccess: () => {
          throw new Error('not in a secure context');
        },
      });

      expect(() => output.turnOn()).not.toThrow();
      await settle();

      expect(output.state.get()).toEqual({
        status: 'refused',
        message: 'not in a secure context',
      });
    });

    it('says MIDI is unsupported in a browser without it, and stays usable', () => {
      const { output } = createRig({ requestAccess: null });

      output.turnOn();
      expect(output.state.get()).toEqual({ status: 'unsupported' });

      output.sink.noteOn([60], 0);
      output.turnOff();
      expect(output.state.get()).toEqual({ status: 'off' });
    });
  });

  describe('turning off and on again', () => {
    it('stays off when the browser answers after MIDI was turned off, and keeps the answer', async () => {
      const { output, devices, askings } = createRig();
      devices.plugIn('a');
      output.turnOn();
      output.turnOff();

      askings[0]?.grant();
      await settle();
      expect(output.state.get()).toEqual({ status: 'off' });

      output.turnOn();
      expect(askings).toHaveLength(1);
      expect(output.state.get()).toMatchObject({ status: 'on', portId: 'a' });
    });

    it('does not say "slow" or "refused" about a request the user no longer waits for', async () => {
      const { output, askings, clock } = createRig();
      output.turnOn();
      output.turnOff();

      clock.advance(10);
      askings[0]?.refuse(new Error('denied'));
      await settle();

      expect(output.state.get()).toEqual({ status: 'off' });
    });

    it('does not ask a second time while the first request is still open', () => {
      const { output, askings } = createRig();
      output.turnOn();
      output.turnOff();

      output.turnOn();

      expect(askings).toHaveLength(1);
      expect(output.state.get()).toEqual({ status: 'connecting', slow: false });
    });

    it('releases every sounding note on its device when MIDI is turned off (INT-03)', async () => {
      const { output, clock, log } = await turnedOn('a');
      output.sink.noteOn([60, 64], 0);
      output.sink.noteOff([60, 64], 4);
      clock.advance(1);

      output.turnOff();
      clock.advance(5);
      output.wake();

      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'a: on 64 ch0 v100 @0',
        'a: off 60 ch0 v0 @999',
        'a: off 64 ch0 v0 @999',
      ]);
    });

    it('plays nothing while off', async () => {
      const { output, devices } = await turnedOn('a');
      output.turnOff();

      output.sink.noteOn([60], 0);
      output.wake();

      expect(devices.sent).toEqual([]);
    });
  });

  describe('devices that come and go', () => {
    it('lists a device that is plugged in later, and plays on it when it is the first (INT-02)', async () => {
      const { output, devices, log } = await turnedOn();

      devices.plugIn('a', 'Late Synth');
      output.sink.noteOn([60], 0);

      expect(output.state.get()).toEqual({
        status: 'on',
        ports: [{ id: 'a', name: 'Late Synth' }],
        portId: 'a',
      });
      expect(log()).toEqual(['a: on 60 ch0 v100 @0']);
    });

    it('moves to the next device when the playing one is pulled out, and never throws (INT-12)', async () => {
      const { output, devices, clock, log } = await turnedOn('a', 'b');
      output.sink.noteOn([60], 0);

      devices.pullOut('a');
      clock.advance(0.5);
      expect(() => {
        output.sink.noteOff([60], 0.5);
        output.sink.noteOn([62], 0.5);
      }).not.toThrow();

      expect(output.state.get()).toEqual({
        status: 'on',
        ports: [{ id: 'b', name: 'Device b' }],
        portId: 'b',
      });
      expect(log()).toEqual(['a: on 60 ch0 v100 @0', 'b: on 62 ch0 v100 @500']);
    });

    it('has no output left when the only device is pulled out, and plays nothing', async () => {
      const { output, devices } = await turnedOn('a');

      devices.pullOut('a');
      output.sink.noteOn([60], 0);
      output.sink.allNotesOff();

      expect(output.state.get()).toEqual({ status: 'on', ports: [], portId: null });
      expect(devices.sent).toEqual([]);
    });

    it('does not follow devices while MIDI is off', async () => {
      const { output, devices, states } = await turnedOn('a');
      output.turnOff();
      const before = states.length;

      devices.plugIn('b');
      devices.pullOut('a');

      expect(states).toHaveLength(before);
      expect(output.state.get()).toEqual({ status: 'off' });
    });

    it('tells its listeners only when the list or the playing output really changed', async () => {
      const { devices, states } = await turnedOn('a');
      const before = states.length;

      // A browser reports "statechange" for many reasons; most leave the list as it was.
      devices.plugIn('a');
      devices.plugIn('a');

      expect(states).toHaveLength(before);
    });
  });

  describe('choosing an output', () => {
    it('plays on the chosen output and releases what sounds on the old one there (INT-03)', async () => {
      const { output, clock, log } = await turnedOn('a', 'b');
      output.sink.noteOn([60], 0);
      clock.advance(0.5);

      output.chooseOutput('b');
      output.sink.noteOn([62], 0.5);

      expect(output.state.get()).toMatchObject({ portId: 'b' });
      expect(log()).toEqual([
        'a: on 60 ch0 v100 @0',
        'a: off 60 ch0 v0 @499',
        'b: on 62 ch0 v100 @500',
      ]);
    });

    it('keeps what waits when the output changes: the music carries on on the new one', async () => {
      const { output, clock, log } = await turnedOn('a', 'b');
      output.sink.noteOn([64], 1);

      output.chooseOutput('b');
      clock.advance(1);
      output.wake();

      expect(log()).toEqual(['b: on 64 ch0 v100 @1000']);
    });

    it('remembers the choice: the device plays again when it comes back', async () => {
      const { output, devices } = await turnedOn('a', 'b');
      output.chooseOutput('b');

      devices.pullOut('b');
      expect(output.state.get()).toMatchObject({ portId: 'a' });

      devices.plugIn('b');
      expect(output.state.get()).toMatchObject({ portId: 'b' });
    });

    it('remembers a choice made while MIDI is off', async () => {
      const { output, devices, askings } = createRig();
      devices.plugIn('a');
      devices.plugIn('b');

      output.chooseOutput('b');
      output.turnOn();
      askings[0]?.grant();
      await settle();

      expect(output.state.get()).toMatchObject({ portId: 'b' });
    });

    it('plays on the first output while the chosen one is not connected', async () => {
      const { output } = await turnedOn('a', 'b');

      output.chooseOutput('not plugged in');

      expect(output.state.get()).toMatchObject({ portId: 'a' });
    });
  });

  describe('silence and dispose', () => {
    it('releases every sounding note at once and drops what waits when the page goes away (INT-03)', async () => {
      const { output, clock, log } = await turnedOn('a');
      output.sink.noteOn([60], 0);
      output.sink.noteOff([60], 4);
      clock.advance(1);

      output.silence();
      clock.advance(5);
      output.wake();

      expect(log()).toEqual(['a: on 60 ch0 v100 @0', 'a: off 60 ch0 v0 @999']);
      expect(output.state.get().status).toBe('on');
    });

    it('turns off and stops listening for devices when disposed', async () => {
      const { output, devices, clock, log } = await turnedOn('a');
      output.sink.noteOn([60], 0);
      clock.advance(1);

      output.dispose();
      devices.plugIn('b');
      output.turnOn();

      expect(log()).toEqual(['a: on 60 ch0 v100 @0', 'a: off 60 ch0 v0 @999']);
      expect(devices.listenerCount).toBe(0);
      expect(output.state.get()).toEqual({ status: 'off' });
    });

    it('ignores an answer of the browser that comes after it was disposed', async () => {
      const { output, devices, askings } = createRig();
      output.turnOn();
      output.dispose();

      askings[0]?.grant();
      await settle();

      expect(devices.listenerCount).toBe(0);
      expect(output.state.get()).toEqual({ status: 'off' });
    });
  });

  it('passes the channel and the velocity on to the messages', async () => {
    const rig = createRig({ channel: 3, velocity: 80 });
    rig.devices.plugIn('a');
    rig.output.turnOn();
    rig.askings[0]?.grant();
    await settle();

    rig.output.sink.noteOn([60], 0);

    expect(rig.log()).toEqual(['a: on 60 ch3 v80 @0']);
  });

  describe('the sound of a device', () => {
    it('asks a device for no sound unless it is given a program', async () => {
      const { devices } = await turnedOn('a');

      expect(devices.sent).toEqual([]);
    });

    it('asks each device for the program when it comes into use, on the channel it plays on', async () => {
      const rig = createRig({ program: 65, channel: 2 });
      rig.devices.plugIn('a');
      rig.devices.plugIn('b');
      rig.output.turnOn();
      rig.askings[0]?.grant();
      await settle();

      expect(rig.devices.sent).toEqual([{ portId: 'a', data: [0xc2, 65], timestamp: undefined }]);

      rig.output.chooseOutput('b');

      expect(rig.devices.sent.at(-1)).toEqual({
        portId: 'b',
        data: [0xc2, 65],
        timestamp: undefined,
      });
      expect(rig.devices.sent).toHaveLength(2);
    });

    it('sends the program on the first channel when it is given none', async () => {
      const rig = createRig({ program: 0 });
      rig.devices.plugIn('a');
      rig.output.turnOn();
      rig.askings[0]?.grant();
      await settle();

      expect(rig.devices.sent.map((message) => message.data)).toEqual([[0xc0, 0]]);
    });

    it('does not ask again while the same device stays in use', async () => {
      const rig = createRig({ program: 65 });
      rig.devices.plugIn('a');
      rig.output.turnOn();
      rig.askings[0]?.grant();
      await settle();

      rig.devices.plugIn('b');
      rig.output.chooseOutput('a');

      expect(rig.devices.sent).toHaveLength(1);
    });

    it('plays on a device that would not take the program', async () => {
      const rig = createRig({ program: 65 });
      rig.devices.plugIn('a').refuses = true;
      rig.output.turnOn();
      rig.askings[0]?.grant();
      await settle();

      expect(rig.output.state.get()).toMatchObject({ status: 'on', portId: 'a' });
      rig.devices.port('a').refuses = false;
      rig.output.sink.noteOn([60], 0);
      expect(rig.log()).toEqual(['a: on 60 ch0 v100 @0']);
    });

    it('turns down a program that no device has', () => {
      for (const program of [-1, 128, 1.5, Number.NaN]) {
        expect(() => createRig({ program })).toThrow(RangeError);
      }
      expect(() => createRig({ program: 127 })).not.toThrow();
    });
  });
});
