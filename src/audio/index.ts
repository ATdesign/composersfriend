/**
 * Public surface of the audio layer: sound and MIDI for the sequencer core.
 *
 * A page calls createBrowserAudio() and gives the engine's transport and sinks
 * to a player. Everything else here is what the engine is made of, exported
 * for pages that want another instrument, another clock or another device.
 *
 * Importing this entry loads Tone.js and creates its (silent, stopped) audio
 * context. The parts without a browser in them can be imported from their own
 * files.
 */

export type { BrowserAudioOptions, SoundVoice } from './browser.ts';
export { createBrowserAudio } from './browser.ts';
export type { AudioEngine, AudioEnginePorts } from './engine.ts';
export { createAudioEngine } from './engine.ts';
export type { MidiAccessOptions, MidiPortInfo, MidiState } from './midi/midi-devices.ts';
export type { MidiInput, MidiInputOptions, MidiKeyEvent } from './midi/midi-input.ts';
export { createMidiInput } from './midi/midi-input.ts';
export type { MidiOutput, MidiOutputOptions } from './midi/midi-output.ts';
export { createMidiOutput } from './midi/midi-output.ts';
export type {
  MidiAccess,
  MidiInputPort,
  MidiMessage,
  MidiOutputPort,
  MidiPort,
} from './midi/midi-ports.ts';
export type { MidiSink, MidiSinkOptions } from './midi/midi-sink.ts';
export { createMidiSink, DEFAULT_MIDI_VELOCITY } from './midi/midi-sink.ts';
export type { PianoSample } from './piano-samples.ts';
export { PIANO_CREDIT, PIANO_SAMPLES } from './piano-samples.ts';
export type {
  Instrument,
  SoundOutput,
  SoundOutputOptions,
  SoundState,
} from './sound-output.ts';
export { createSoundOutput } from './sound-output.ts';
export {
  createPianoInstrument,
  createSynthInstrument,
  isAudioRunning,
} from './tone/tone-adapter.ts';
export type { VoiceSink, VoiceSinkOptions, Voices } from './voice-sink.ts';
export { createVoiceSink } from './voice-sink.ts';
