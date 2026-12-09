/**
 * The audio engine with stand-ins plugged in for the browser and the audio
 * library, driving a real player on a real store. What cannot be shown here,
 * that sound really comes out, is checked on the audio check page.
 */

import { describe, expect, it } from 'vitest';
import {
  createPlayer,
  createStore,
  duration,
  type NotePayload,
  noteSequencerConfig,
  type Player,
  type Store,
} from '../core/index.ts';
import { type AudioEngine, type AudioEnginePorts, createAudioEngine } from './engine.ts';
import type { MidiAccess } from './midi/midi-ports.ts';
import {
  createFakeMidiAccess,
  createManualClock,
  createVoiceMaker,
  describeMessages,
  type FakeMidiAccess,
  type VoiceMaker,
} from './testing/doubles.ts';

type Voice = 'synth' | 'piano';

interface Rig {
  readonly engine: AudioEngine<Voice>;
  readonly store: Store<NotePayload>;
  readonly player: Player;
  readonly clock: ReturnType<typeof createManualClock>;
  readonly synth: VoiceMaker;
  readonly piano: VoiceMaker;
  readonly devices: FakeMidiAccess;
  /** How often the browser was asked for MIDI access. */
  midiRequests(): number;
  /** How often the audio output was asked to start. */
  resumes(): number;
  /** The errors the engine reported instead of throwing. */
  readonly reported: unknown[];
  /** How many tick subscriptions and page-hide subscriptions are open. */
  listeners(): { ticks: number; pageHide: number };
  /** How many animation frames wait to be run. */
  framesWaiting(): number;
  /** Runs the page for the given seconds: a tick every 50 ms, a frame every 16 ms. */
  run(seconds: number): void;
  /** Leaves the page: fires what listens for it. */
  hidePage(): void;
  /** Lets promise chains that are ready run to their end. */
  settle(): Promise<void>;
}

function createRig(change: Partial<AudioEnginePorts<Voice>> = {}): Rig {
  const clock = createManualClock();
  const synth = createVoiceMaker();
  const piano = createVoiceMaker();
  const devices = createFakeMidiAccess();
  const reported: unknown[] = [];
  const tickListeners = new Set<() => void>();
  const pageHideListeners = new Set<() => void>();
  let frames: (() => void)[] = [];
  let midiRequests = 0;
  let resumes = 0;

  const engine = createAudioEngine<Voice>({
    now: clock.now,
    lookAheadSeconds: 0.1,
    resume: () => {
      resumes += 1;
      return Promise.resolve();
    },
    onTick: (fn) => {
      tickListeners.add(fn);
      return () => tickListeners.delete(fn);
    },
    requestFrame: (fn) => {
      frames.push(fn);
    },
    onPageHide: (fn) => {
      pageHideListeners.add(fn);
      return () => pageHideListeners.delete(fn);
    },
    reportError: (error) => {
      reported.push(error);
    },
    instruments: {
      synth: { createVoices: synth.createVoices },
      piano: { load: () => Promise.resolve(), createVoices: piano.createVoices },
    },
    initialInstrument: 'synth',
    midi: {
      requestAccess: () => {
        midiRequests += 1;
        return Promise.resolve<MidiAccess>(devices.access);
      },
      toMidiTime: (audioTime) => audioTime * 1000,
      nowMs: clock.nowMs,
      after: clock.after,
    },
    ...change,
  });

  const store = createStore(noteSequencerConfig());
  // At 240 bpm a whole note lasts exactly one second.
  store.dispatch({ type: 'setTempo', bpm: 240 });
  const player = createPlayer({ store, transport: engine.transport, sinks: engine.sinks });

  function runFrames(): void {
    const due = frames;
    frames = [];
    for (const frame of due) {
      frame();
    }
  }

  return {
    engine,
    store,
    player,
    clock,
    synth,
    piano,
    devices,
    midiRequests: () => midiRequests,
    resumes: () => resumes,
    reported,
    listeners: () => ({ ticks: tickListeners.size, pageHide: pageHideListeners.size }),
    framesWaiting: () => frames.length,
    run(seconds: number): void {
      // In milliseconds, so that the steps add up exactly: 2 ms at a time, a frame every 16, a tick every 50.
      for (let ms = 2; ms <= Math.round(seconds * 1000); ms += 2) {
        clock.advance(0.002);
        if (ms % 16 === 0) {
          runFrames();
        }
        if (ms % 50 === 0) {
          for (const tick of [...tickListeners]) {
            tick();
          }
        }
      }
    },
    hidePage(): void {
      for (const listener of [...pageHideListeners]) {
        listener();
      }
    },
    async settle(): Promise<void> {
      for (let turn = 0; turn < 5; turn += 1) {
        await Promise.resolve();
      }
    },
  };
}

function addNote(rig: Rig, pitch: number, length = duration(1, 4)): void {
  rig.store.dispatch({ type: 'appendStep', draft: { payload: { pitch }, duration: length } });
}

async function turnMidiOn(rig: Rig, ...deviceIds: string[]): Promise<void> {
  for (const id of deviceIds) {
    rig.devices.plugIn(id);
  }
  rig.engine.midi.turnOn();
  await rig.settle();
}

describe('createAudioEngine', () => {
  it('starts nothing when it is created: no sound, no MIDI request, no timer, no frame (INT-02)', () => {
    const rig = createRig();

    rig.run(1);

    expect(rig.midiRequests()).toBe(0);
    expect(rig.resumes()).toBe(0);
    expect(rig.synth.setsMade).toBe(0);
    expect(rig.clock.pendingTimers).toBe(0);
    expect(rig.framesWaiting()).toBe(0);
    expect(rig.engine.midi.state.get()).toEqual({ status: 'off' });
    expect(rig.engine.sound.state.get()).toMatchObject({ enabled: true, sounding: 'synth' });
  });

  it('starts the audio output when asked, and only then', async () => {
    const rig = createRig();

    await rig.engine.start();
    await rig.engine.start();

    expect(rig.resumes()).toBe(2);
  });

  it('gives a player the sound sink first and the MIDI sink second', () => {
    const rig = createRig();

    expect(rig.engine.sinks).toEqual([rig.engine.sound.sink, rig.engine.midi.sink]);
  });

  it('plays a sequence through the voices with the exact time of every note (INT-01)', () => {
    const rig = createRig();
    addNote(rig, 60);
    addNote(rig, 64);

    rig.player.play();
    rig.run(0.6);

    const attacks = rig.synth.events.filter((event) => event.type === 'attack');
    expect(attacks.slice(0, 3)).toEqual([
      { set: 1, type: 'attack', pitches: [60], audioTime: expect.closeTo(0.03, 9) },
      { set: 1, type: 'attack', pitches: [64], audioTime: expect.closeTo(0.28, 9) },
      { set: 1, type: 'attack', pitches: [60], audioTime: expect.closeTo(0.53, 9) },
    ]);
  });

  it('plays the same notes on a MIDI device at the same times (INT-10)', async () => {
    const rig = createRig();
    await turnMidiOn(rig, 'a');
    addNote(rig, 60);
    addNote(rig, 64);

    rig.player.play();
    rig.run(0.4);

    expect(describeMessages(rig.devices.sent).slice(0, 3)).toEqual([
      'a: on 60 ch0 v100 @30',
      'a: off 60 ch0 v0 @279',
      'a: on 64 ch0 v100 @280',
    ]);
  });

  it('silences the voices and the device on Stop, and nothing sounds afterwards (INT-06)', async () => {
    const rig = createRig();
    await turnMidiOn(rig, 'a');
    addNote(rig, 60, duration(4, 1));
    rig.player.play();
    rig.run(0.5);
    expect(rig.synth.sounding()).toEqual([60]);

    rig.player.stop();
    const sentAtStop = rig.devices.sent.length;
    const eventsAtStop = rig.synth.events.length;
    rig.run(10);

    expect(rig.synth.sounding()).toEqual([]);
    expect(rig.synth.events.at(-1)).toEqual({ set: 1, type: 'retire' });
    expect(describeMessages(rig.devices.sent).at(-1)).toBe('a: off 60 ch0 v0 @499');
    expect(rig.devices.sent).toHaveLength(sentAtStop);
    expect(rig.synth.events).toHaveLength(eventsAtStop);
  });

  it('hands a preview’s release on when it is due, without anything playing', () => {
    const rig = createRig();
    addNote(rig, 60, duration(2, 1));
    const stepId = rig.store.getState().sequences[0]?.steps[0]?.id ?? '';

    rig.player.previewStep(stepId);
    rig.run(1.8);
    expect(rig.synth.events).toHaveLength(1);

    rig.run(0.2);
    expect(rig.synth.events).toEqual([
      { set: 1, type: 'attack', pitches: [60], audioTime: 0 },
      { set: 1, type: 'release', pitches: [60], audioTime: 2 },
    ]);
  });

  it('moves the playhead within a frame of the sound, and asks for frames only while playing', () => {
    const rig = createRig();
    addNote(rig, 60);
    addNote(rig, 64);
    const moves: { stepId: string | null; at: number }[] = [];
    rig.player.subscribe((state) => {
      if (state.status === 'playing' && state.playheadStepId !== null) {
        moves.push({ stepId: state.playheadStepId, at: rig.clock.now() });
      }
    });

    rig.player.play();
    rig.run(0.6);

    // The notes sound at 0.03, 0.28 and 0.53 s; a frame comes every 16 ms.
    expect(moves.map((move) => move.at)).toEqual([
      expect.closeTo(0.032, 9),
      expect.closeTo(0.288, 9),
      expect.closeTo(0.544, 9),
    ]);
    expect(rig.framesWaiting()).toBe(1);

    rig.player.stop();
    rig.run(0.2);
    expect(rig.framesWaiting()).toBe(0);
  });

  it('keeps one chain of frames when playback is stopped and started again within a frame', () => {
    const rig = createRig();
    addNote(rig, 60);
    rig.player.play();
    rig.run(0.1);

    rig.player.stop();
    rig.player.play();

    expect(rig.framesWaiting()).toBe(1);
    rig.run(0.1);
    expect(rig.framesWaiting()).toBe(1);
  });

  it('plays the chosen instrument once it has arrived', async () => {
    const rig = createRig();
    addNote(rig, 60);

    rig.engine.sound.choose('piano');
    await rig.settle();
    rig.player.play();
    rig.run(0.1);

    expect(rig.piano.events[0]).toMatchObject({ type: 'attack', pitches: [60] });
    expect(rig.synth.setsMade).toBe(0);
  });

  it('keeps the music going on the device while the page’s own sound is switched off', async () => {
    const rig = createRig();
    await turnMidiOn(rig, 'a');
    addNote(rig, 60);
    rig.engine.sound.setEnabled(false);

    rig.player.play();
    rig.run(0.2);

    expect(rig.synth.setsMade).toBe(0);
    expect(describeMessages(rig.devices.sent)[0]).toBe('a: on 60 ch0 v100 @30');
  });

  it('releases the notes on the device when the page goes away (INT-03)', async () => {
    const rig = createRig();
    await turnMidiOn(rig, 'a');
    addNote(rig, 60, duration(4, 1));
    rig.player.play();
    rig.run(0.5);

    rig.hidePage();

    expect(describeMessages(rig.devices.sent)).toEqual([
      'a: on 60 ch0 v100 @30',
      'a: off 60 ch0 v0 @499',
    ]);
  });

  it('reports an error of one part and keeps the others awake', async () => {
    // Voices that break on the second note they are told to play.
    let attacks = 0;
    const breaking = createVoiceMaker();
    const rig = createRig({
      instruments: {
        synth: {
          createVoices: () => ({
            attack(): void {
              attacks += 1;
              if (attacks === 2) {
                throw new Error('voice broke');
              }
            },
            release(): void {},
            retire(): void {},
          }),
        },
        piano: { createVoices: breaking.createVoices },
      },
    });
    await turnMidiOn(rig, 'a');
    addNote(rig, 60);
    addNote(rig, 64);

    rig.player.play();
    expect(() => rig.run(1)).not.toThrow();

    expect(rig.reported.map(String)).toEqual(['Error: voice broke']);
    // The device was told every note all the same, and playback went on.
    const ons = describeMessages(rig.devices.sent).filter((line) => line.includes(' on '));
    expect(ons.length).toBeGreaterThanOrEqual(4);
    expect(attacks).toBeGreaterThanOrEqual(4);
  });

  it('lets go of everything when disposed', async () => {
    const rig = createRig();
    await turnMidiOn(rig, 'a');
    addNote(rig, 60, duration(4, 1));
    rig.player.play();
    rig.run(0.5);

    rig.engine.dispose();
    rig.engine.dispose();
    const eventsAfter = rig.synth.events.length;
    rig.run(2);
    // A player that is still around can do no harm: nothing wakes the transport any more.
    rig.player.stop();
    rig.player.play();
    rig.run(1);

    expect(rig.listeners()).toEqual({ ticks: 0, pageHide: 0 });
    expect(rig.framesWaiting()).toBe(0);
    expect(rig.devices.listenerCount).toBe(0);
    expect(rig.synth.sounding()).toEqual([]);
    expect(describeMessages(rig.devices.sent).at(-1)).toBe('a: off 60 ch0 v0 @499');
    expect(rig.synth.events).toHaveLength(eventsAfter);
    expect(rig.engine.midi.state.get()).toEqual({ status: 'off' });
  });

  it('has MIDI input ready and off, and asks the browser for it only when it is turned on', async () => {
    const rig = createRig();
    const keys = rig.devices.plugInInput('k');
    const heard: string[] = [];
    rig.engine.midiInput.onKey((key) => heard.push(`${key.type} ${key.pitch} @${key.timeMs}`));

    expect(rig.engine.midiInput.state.get()).toEqual({ status: 'off' });
    expect(rig.midiRequests()).toBe(0);

    rig.engine.midiInput.turnOn();
    await rig.settle();
    rig.run(0.25);
    keys.play([0x90, 60, 100], 0);

    expect(rig.midiRequests()).toBe(1);
    expect(rig.engine.midiInput.state.get()).toMatchObject({ status: 'on', portId: 'k' });
    // A message without a time of its own is timed on the clock MIDI output is stamped on.
    expect(heard).toEqual(['on 60 @250']);
    // Listening to keys plays nothing.
    expect(rig.engine.midi.state.get()).toEqual({ status: 'off' });
  });

  it('says MIDI input is slow after the time it is given for MIDI', () => {
    const rig = createRig({
      midi: {
        requestAccess: () => new Promise<MidiAccess>(() => {}),
        toMidiTime: (audioTime) => audioTime * 1000,
        nowMs: () => 0,
        after: (_ms, fn) => {
          fn();
          return () => {};
        },
        slowAfterMs: 10,
      },
    });

    rig.engine.midiInput.turnOn();

    expect(rig.engine.midiInput.state.get()).toEqual({ status: 'connecting', slow: true });
  });

  it('lets go of MIDI input too when disposed', async () => {
    const rig = createRig();
    const keys = rig.devices.plugInInput('k');
    rig.engine.midiInput.turnOn();
    await rig.settle();

    rig.engine.dispose();

    expect(keys.listenerCount).toBe(0);
    expect(rig.devices.listenerCount).toBe(0);
    expect(rig.engine.midiInput.state.get()).toEqual({ status: 'off' });
  });
});
