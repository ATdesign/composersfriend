/**
 * The audio check page: the sequencer core playing through the audio layer in
 * a real browser, with taps that measure what comes out.
 *
 * It serves two readers. A person clicks and listens. A script reads
 * `window.audioCheck`: the level of every block of sound that went to the
 * speakers, every call the sinks received, and how often the browser was asked
 * for MIDI access. The unit tests cannot show any of that; this page is where
 * tone-adapter.ts and browser.ts are checked.
 */

import * as Tone from 'tone';
import { createBrowserAudio, isAudioRunning, PIANO_CREDIT } from '../src/audio/index.ts';
import {
  activeSequence,
  chordKind,
  chordSequencerConfig,
  createPlayer,
  createStore,
  type MidiNote,
  type NoteSink,
  noteKind,
  noteSequencerConfig,
  type Player,
  parseSequenceText,
} from '../src/core/index.ts';

const PROGRESSION = 'C maj 1/2 3; A min 1/2 3; F maj 1/2 3; G maj 1/4 3; G dom13 1/4 3';

// ---------------------------------------------------------------------------
// Taps, set before anything else runs
// ---------------------------------------------------------------------------

/** Counts how often the page asks the browser for MIDI access. It must stay 0 until MIDI is turned on. */
let midiRequests = 0;
if (typeof navigator.requestMIDIAccess === 'function') {
  const ask = navigator.requestMIDIAccess.bind(navigator);
  navigator.requestMIDIAccess = (options) => {
    midiRequests += 1;
    return ask(options);
  };
}

/** A call a sink received: what, for which audio time, and what the audio clock read then. */
interface SinkCall {
  readonly type: 'on' | 'off' | 'allOff';
  readonly pitches: readonly MidiNote[];
  readonly audioTime: number | null;
  readonly receivedAt: number;
}

const sinkCalls: SinkCall[] = [];

const loggingSink: NoteSink = {
  noteOn(pitches, audioTime) {
    sinkCalls.push({ type: 'on', pitches: [...pitches], audioTime, receivedAt: audioClock() });
  },
  noteOff(pitches, audioTime) {
    sinkCalls.push({ type: 'off', pitches: [...pitches], audioTime, receivedAt: audioClock() });
  },
  allNotesOff() {
    sinkCalls.push({ type: 'allOff', pitches: [], audioTime: null, receivedAt: audioClock() });
  },
};

function audioClock(): number {
  return Tone.getContext().currentTime;
}

/** The loudest sample of one block of 128 samples that went to the speakers, and the block's time. */
interface BlockPeak {
  readonly time: number;
  readonly peak: number;
}

const MAX_BLOCKS = 60_000;
const blocks: BlockPeak[] = [];

const PEAK_TAP = `
  class PeakTap extends AudioWorkletProcessor {
    process(inputs) {
      let peak = 0;
      for (const channel of inputs[0] ?? []) {
        for (let index = 0; index < channel.length; index += 1) {
          const level = Math.abs(channel[index]);
          if (level > peak) peak = level;
        }
      }
      this.port.postMessage({ time: currentTime, peak });
      return true;
    }
  }
  registerProcessor('peak-tap', PeakTap);
`;

let tapReady = false;

/** Connects the tap to what goes to the speakers. Needs a running audio context. */
async function connectTap(): Promise<void> {
  if (tapReady) {
    return;
  }
  tapReady = true;
  const context = Tone.getContext();
  const url = URL.createObjectURL(new Blob([PEAK_TAP], { type: 'text/javascript' }));
  await context.addAudioWorkletModule(url);
  const tap = context.createAudioWorkletNode('peak-tap', { numberOfOutputs: 0 });
  tap.port.onmessage = (event: MessageEvent<BlockPeak>) => {
    blocks.push(event.data);
    if (blocks.length > MAX_BLOCKS) {
      blocks.splice(0, blocks.length - MAX_BLOCKS);
    }
  };
  Tone.getDestination().connect(tap);
}

// ---------------------------------------------------------------------------
// The app: a store, a player, the audio engine
// ---------------------------------------------------------------------------

const audio = createBrowserAudio({ pianoSamplesUrl: '/sounds/salamander/' });
const store = createStore(chordSequencerConfig());
const parsed = parseSequenceText(PROGRESSION, chordKind);
if (parsed.issues.length > 0) {
  throw new Error(`the progression of this page does not parse: ${parsed.issues[0]?.message}`);
}
store.dispatch({ type: 'replaceSteps', drafts: parsed.drafts });
const player = createPlayer({
  store,
  transport: audio.transport,
  sinks: [...audio.sinks, loggingSink],
});

/** Browsers start audio only from a click or a key press, so every control that makes sound calls this. */
function startAudio(): void {
  void audio.start().then(connectTap);
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`the page has no element "${id}"`);
  }
  return found as T;
}

const stepsList = element<HTMLOListElement>('steps');
const playerState = element<HTMLOutputElement>('player-state');
const soundState = element<HTMLOutputElement>('sound-state');
const midiState = element<HTMLOutputElement>('midi-state');
const midiOutputs = element<HTMLSelectElement>('midi-output');
const midiOn = element<HTMLInputElement>('midi-on');
const report = element<HTMLPreElement>('report');

function drawSteps(): void {
  const state = player.getState();
  const playing = state.status === 'playing' ? state.playheadStepId : null;
  stepsList.replaceChildren(
    ...activeSequence(store.getState()).steps.map((step) => {
      const item = document.createElement('li');
      item.classList.toggle('playing', step.id === playing);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${chordKind.label(step.payload)} · ${step.duration.num}/${step.duration.den}`;
      button.addEventListener('click', () => {
        startAudio();
        player.previewStep(step.id);
      });
      item.append(button);
      return item;
    }),
  );
}

function drawPlayer(): void {
  const state = player.getState();
  playerState.textContent = state.status;
  drawSteps();
}

function drawSound(): void {
  const state = audio.sound.state.get();
  const fetching = {
    no: '',
    yes: ', fetching the samples…',
    failed: ', could not fetch the samples',
  };
  soundState.textContent = `${state.enabled ? 'on' : 'off'}, playing the ${state.sounding}${fetching[state.fetching]}`;
  element('credit').textContent = state.chosen === 'piano' ? PIANO_CREDIT : '';
}

function drawMidi(): void {
  const state = audio.midi.state.get();
  const outputs = state.status === 'on' ? state.outputs : [];
  midiOutputs.replaceChildren(
    ...outputs.map((output) => {
      const option = document.createElement('option');
      option.value = output.id;
      option.textContent = output.name;
      option.selected = state.status === 'on' && state.outputId === output.id;
      return option;
    }),
  );
  midiOutputs.disabled = outputs.length === 0;
  midiOn.checked = state.status === 'on' || state.status === 'connecting';
  const text: Record<typeof state.status, string> = {
    off: 'off',
    unsupported: 'this browser has no Web MIDI',
    connecting:
      'slow' in state && state.slow
        ? 'the browser is taking long to answer…'
        : 'asking the browser…',
    refused: 'message' in state ? `refused: ${state.message}` : 'refused',
    on: outputs.length === 0 ? 'on, no device connected' : 'on',
  };
  midiState.textContent = text[state.status];
}

element('play').addEventListener('click', () => {
  startAudio();
  player.play();
});
element('stop').addEventListener('click', () => {
  player.stop();
});
element<HTMLInputElement>('tempo').addEventListener('change', (event) => {
  store.dispatch({ type: 'setTempo', bpm: Number((event.target as HTMLInputElement).value) });
});
element<HTMLInputElement>('sound-on').addEventListener('change', (event) => {
  audio.sound.setEnabled((event.target as HTMLInputElement).checked);
});
element<HTMLSelectElement>('voice').addEventListener('change', (event) => {
  audio.sound.choose((event.target as HTMLSelectElement).value === 'piano' ? 'piano' : 'synth');
});
midiOn.addEventListener('change', () => {
  if (midiOn.checked) {
    audio.midi.turnOn();
  } else {
    audio.midi.turnOff();
  }
});
midiOutputs.addEventListener('change', () => {
  audio.midi.chooseOutput(midiOutputs.value);
});

player.subscribe(drawPlayer);
audio.sound.state.subscribe(drawSound);
audio.midi.state.subscribe(drawMidi);
drawPlayer();
drawSound();
drawMidi();

// ---------------------------------------------------------------------------
// What a script, or the report on the page, reads
// ---------------------------------------------------------------------------

/** The loudest block between two audio times, or 0 when no block lies there. */
function peakBetween(from: number, to: number): number {
  return blocks.reduce(
    (loudest, block) =>
      block.time >= from && block.time < to ? Math.max(loudest, block.peak) : loudest,
    0,
  );
}

/**
 * The audio times at which the level jumps: a block at least half as loud
 * again as the loudest of the six blocks before it, and no closer than 80 ms
 * to the jump before.
 */
function onsets(from: number, to: number): number[] {
  const found: number[] = [];
  blocks.forEach((block, index) => {
    if (block.time < from || block.time >= to || block.peak < 0.02) {
      return;
    }
    const before = blocks.slice(Math.max(0, index - 6), index);
    const loudestBefore = before.reduce((loudest, earlier) => Math.max(loudest, earlier.peak), 0);
    const lastFound = found.at(-1) ?? Number.NEGATIVE_INFINITY;
    if (block.peak > loudestBefore * 1.5 && block.time - lastFound > 0.08) {
      found.push(block.time);
    }
  });
  return found;
}

/**
 * A second player on the same engine, for measuring: it plays single notes
 * from text such as "C5 1/8; C5 2 rest". With silence between the notes every
 * onset can be found in the sound. Stop the page's own player first.
 */
function createNotePlayer(text: string, bpm: number): Player {
  const noteStore = createStore(noteSequencerConfig());
  const notes = parseSequenceText(text, noteKind);
  if (notes.issues.length > 0) {
    throw new Error(`the notes do not parse: ${notes.issues[0]?.message}`);
  }
  noteStore.dispatch({ type: 'replaceSteps', drafts: notes.drafts });
  noteStore.dispatch({ type: 'setTempo', bpm });
  return createPlayer({
    store: noteStore,
    transport: audio.transport,
    sinks: [...audio.sinks, loggingSink],
  });
}

/** Keeps the page busy for the given milliseconds, as a long task or a blocking dialog does. */
function holdUpPage(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    // Busy on purpose.
  }
}

const audioCheck = {
  audio,
  store,
  player,
  createNotePlayer,
  holdUpPage,
  sinkCalls,
  blocks,
  peakBetween,
  onsets,
  now: audioClock,
  midiRequests: () => midiRequests,
  isAudioRunning,
  contextState: () => Tone.getContext().state,
  tapReady: () => tapReady && blocks.length > 0,
};

declare global {
  interface Window {
    audioCheck: typeof audioCheck;
  }
}
window.audioCheck = audioCheck;

window.setInterval(() => {
  const now = audioClock();
  report.textContent = [
    `audio output: ${Tone.getContext().state}, clock ${now.toFixed(2)} s`,
    `level, last half second: ${peakBetween(now - 0.5, now).toFixed(3)} (1.0 is full scale)`,
    `loudest so far: ${peakBetween(0, Number.POSITIVE_INFINITY).toFixed(3)}`,
    `sink calls: ${sinkCalls.length}`,
    `MIDI access requests: ${midiRequests}`,
  ].join('\n');
}, 250);
