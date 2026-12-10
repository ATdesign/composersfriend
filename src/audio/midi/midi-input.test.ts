import { describe, expect, it } from 'vitest';
import {
  createFakeMidiAccess,
  createManualClock,
  type FakeMidiAccess,
} from '../testing/doubles.ts';
import type { MidiState } from './midi-devices.ts';
import { createMidiInput, type MidiInput, type MidiInputOptions } from './midi-input.ts';
import type { MidiAccess } from './midi-ports.ts';

/** One time the browser was asked for access, with the means to answer. */
interface Asking {
  grant(): void;
  refuse(error: unknown): void;
}

interface Rig {
  readonly input: MidiInput;
  readonly devices: FakeMidiAccess;
  readonly clock: ReturnType<typeof createManualClock>;
  readonly askings: Asking[];
  readonly states: MidiState[];
  /** Every key the input passed on, as "on 60 @1500". */
  readonly heard: string[];
}

/** Lets the promise chains that are ready run to their end. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await Promise.resolve();
  }
}

function createRig(options: Partial<MidiInputOptions> = {}): Rig {
  const clock = createManualClock();
  const devices = createFakeMidiAccess();
  const askings: Asking[] = [];
  const input = createMidiInput({
    requestAccess: () =>
      new Promise<MidiAccess>((resolve, reject) => {
        askings.push({ grant: () => resolve(devices.access), refuse: reject });
      }),
    nowMs: clock.nowMs,
    after: clock.after,
    ...options,
  });
  const states: MidiState[] = [];
  const heard: string[] = [];
  input.state.subscribe((state) => states.push(state));
  input.onKey((key) => heard.push(`${key.type} ${key.pitch} @${key.timeMs}`));
  return { input, devices, clock, askings, states, heard };
}

/** A rig with MIDI input turned on and access granted, with the given keyboards plugged in. */
async function turnedOn(...deviceIds: string[]): Promise<Rig> {
  const rig = createRig();
  for (const id of deviceIds) {
    rig.devices.plugInInput(id);
  }
  rig.input.turnOn();
  rig.askings[0]?.grant();
  await settle();
  return rig;
}

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;

describe('createMidiInput', () => {
  describe('asking the browser', () => {
    it('asks for nothing when it is created', () => {
      const { input, askings } = createRig();

      expect(askings).toHaveLength(0);
      expect(input.state.get()).toEqual({ status: 'off' });
    });

    it('asks once when it is turned on, and says it is connecting', () => {
      const { input, askings, states } = createRig();

      input.turnOn();
      input.turnOn();

      expect(askings).toHaveLength(1);
      expect(states).toEqual([{ status: 'connecting', slow: false }]);
    });

    it('lists the connected inputs, not the outputs, and listens to the first', async () => {
      const rig = createRig();
      rig.devices.plugIn('out');
      const first = rig.devices.plugInInput('a');
      const second = rig.devices.plugInInput('b', 'Stage piano');
      rig.input.turnOn();
      rig.askings[0]?.grant();
      await settle();

      expect(rig.input.state.get()).toEqual({
        status: 'on',
        ports: [
          { id: 'a', name: 'Keys a' },
          { id: 'b', name: 'Stage piano' },
        ],
        portId: 'a',
      });
      expect([first.listenerCount, second.listenerCount]).toEqual([1, 0]);
    });

    it('gives a device without a name a stand-in', async () => {
      const rig = createRig();
      rig.devices.plugInInput('x', null);
      rig.input.turnOn();
      rig.askings[0]?.grant();
      await settle();

      expect(rig.input.state.get()).toMatchObject({ ports: [{ id: 'x', name: 'MIDI input x' }] });
    });

    it('says the browser is slow when it has not answered in time', () => {
      const { input, clock } = createRig({ slowAfterMs: 2000 });
      input.turnOn();

      clock.advance(2.1);

      expect(input.state.get()).toEqual({ status: 'connecting', slow: true });
    });

    it('says the request was refused, with the browser’s reason', async () => {
      const { input, askings } = createRig();
      input.turnOn();

      askings[0]?.refuse(new Error('not allowed'));
      await settle();

      expect(input.state.get()).toEqual({ status: 'refused', message: 'not allowed' });
    });

    it('says MIDI is unsupported in a browser without it', () => {
      const { input } = createRig({ requestAccess: null });

      input.turnOn();

      expect(input.state.get()).toEqual({ status: 'unsupported' });
    });
  });

  describe('keys', () => {
    it('passes on a key going down and coming up, with the time of each message', async () => {
      const { devices, heard } = await turnedOn('a');
      const keys = devices.plugInInput('a');

      keys.play([NOTE_ON, 60, 90], 1500);
      keys.play([NOTE_OFF, 60, 0], 1750.5);

      expect(heard).toEqual(['on 60 @1500', 'off 60 @1750.5']);
    });

    it('reads a note-on with no velocity as the key coming up', async () => {
      const { devices, heard } = await turnedOn('a');
      const keys = devices.plugInInput('a');

      keys.play([NOTE_ON, 64, 100], 10);
      keys.play([NOTE_ON, 64, 0], 20);

      expect(heard).toEqual(['on 64 @10', 'off 64 @20']);
    });

    it('hears keys on every channel', async () => {
      const { devices, heard } = await turnedOn('a');
      const keys = devices.plugInInput('a');

      keys.play([NOTE_ON | 9, 36, 100], 10);
      keys.play([NOTE_OFF | 9, 36, 64], 20);

      expect(heard).toEqual(['on 36 @10', 'off 36 @20']);
    });

    it('passes on nothing for a message that is no key', async () => {
      const { devices, heard } = await turnedOn('a');
      const keys = devices.plugInInput('a');

      keys.play([0xb0, 64, 127], 10); // the sustain pedal
      keys.play([0xe0, 0, 64], 20); // the pitch wheel
      keys.play([0xf8], 30); // the clock
      keys.play([NOTE_ON, 60], 40); // cut short
      keys.play(null, 50);
      keys.play([NOTE_ON, 200, 100], 60); // no note

      expect(heard).toEqual([]);
    });

    it('times a message that carries no time on its own clock', async () => {
      const { devices, heard, clock } = await turnedOn('a');
      const keys = devices.plugInInput('a');
      clock.advance(2);

      keys.play([NOTE_ON, 60, 100], 0);
      keys.play([NOTE_OFF, 60, 0], Number.NaN);

      expect(heard).toEqual(['on 60 @2000', 'off 60 @2000']);
    });

    it('drops the release of a key whose press it did not hear', async () => {
      const { devices, heard } = await turnedOn('a');
      const keys = devices.plugInInput('a');

      keys.play([NOTE_OFF, 60, 0], 10);
      keys.play([NOTE_ON, 62, 100], 20);
      keys.play([NOTE_OFF, 62, 0], 30);
      keys.play([NOTE_OFF, 62, 0], 40);

      expect(heard).toEqual(['on 62 @20', 'off 62 @30']);
    });

    it('tells every listener, and none that has left', async () => {
      const { input, devices, heard } = await turnedOn('a');
      const second: number[] = [];
      const leave = input.onKey((key) => second.push(key.pitch));
      const keys = devices.plugInInput('a');

      keys.play([NOTE_ON, 60, 100], 10);
      leave();
      keys.play([NOTE_ON, 62, 100], 20);

      expect(second).toEqual([60]);
      expect(heard).toHaveLength(2);
    });
  });

  describe('turning off, and devices that come and go', () => {
    it('releases the keys that are down when it is turned off, and listens no more', async () => {
      const { input, devices, heard, clock } = await turnedOn('a');
      const keys = devices.plugInInput('a');
      keys.play([NOTE_ON, 60, 100], 100);
      keys.play([NOTE_ON, 64, 100], 110);
      clock.advance(0.5);

      input.turnOff();
      keys.play([NOTE_ON, 67, 100], 600);

      expect(heard).toEqual(['on 60 @100', 'on 64 @110', 'off 60 @500', 'off 64 @500']);
      expect(keys.listenerCount).toBe(0);
      expect(input.state.get()).toEqual({ status: 'off' });
    });

    it('listens again without asking when it is turned on again', async () => {
      const { input, devices, askings, heard } = await turnedOn('a');
      input.turnOff();

      input.turnOn();
      devices.plugInInput('a').play([NOTE_ON, 60, 100], 10);

      expect(askings).toHaveLength(1);
      expect(heard).toEqual(['on 60 @10']);
    });

    it('listens to the chosen input only, and releases what was down on the old one', async () => {
      const { input, devices, heard, clock } = await turnedOn('a', 'b');
      const first = devices.plugInInput('a');
      const second = devices.plugInInput('b');
      first.play([NOTE_ON, 60, 100], 100);
      clock.advance(0.3);

      input.chooseInput('b');
      first.play([NOTE_OFF, 60, 0], 400);
      first.play([NOTE_ON, 61, 100], 410);
      second.play([NOTE_ON, 72, 100], 420);

      expect(heard).toEqual(['on 60 @100', 'off 60 @300', 'on 72 @420']);
      expect(input.state.get()).toMatchObject({ portId: 'b' });
      expect([first.listenerCount, second.listenerCount]).toEqual([0, 1]);
    });

    it('moves to the next device when the one in use is pulled out', async () => {
      const { input, devices, heard } = await turnedOn('a', 'b');
      devices.plugInInput('a').play([NOTE_ON, 60, 100], 100);

      devices.pullOutInput('a');
      devices.plugInInput('b').play([NOTE_ON, 62, 100], 200);

      expect(input.state.get()).toEqual({
        status: 'on',
        ports: [{ id: 'b', name: 'Keys b' }],
        portId: 'b',
      });
      expect(heard).toEqual(['on 60 @100', 'off 60 @0', 'on 62 @200']);
    });

    it('has no input left when the only device is pulled out, and takes it back when it returns', async () => {
      const { input, devices, heard } = await turnedOn('a');

      devices.pullOutInput('a');
      expect(input.state.get()).toEqual({ status: 'on', ports: [], portId: null });

      devices.plugInInput('a').play([NOTE_ON, 60, 100], 10);
      expect(input.state.get()).toMatchObject({ portId: 'a' });
      expect(heard).toEqual(['on 60 @10']);
    });

    it('remembers the choice: the device is listened to again when it comes back', async () => {
      const { input, devices } = await turnedOn('a', 'b');
      input.chooseInput('b');

      devices.pullOutInput('b');
      expect(input.state.get()).toMatchObject({ portId: 'a' });
      devices.plugInInput('b');

      expect(input.state.get()).toMatchObject({ portId: 'b' });
    });

    it('lets go of the device and of the browser when disposed', async () => {
      const { input, devices, heard } = await turnedOn('a');
      const keys = devices.plugInInput('a');

      input.dispose();
      keys.play([NOTE_ON, 60, 100], 10);
      input.turnOn();

      expect(heard).toEqual([]);
      expect(keys.listenerCount).toBe(0);
      expect(devices.listenerCount).toBe(0);
      expect(input.state.get()).toEqual({ status: 'off' });
    });
  });
});
