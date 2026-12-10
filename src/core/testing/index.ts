/**
 * Test helpers for code that drives the core: a transport cranked by hand, a
 * sink that writes down what it is told, and notes and keys by name. Kept
 * apart from the core's own entry so that nothing here reaches an application
 * build.
 */

export type { FakeTransport } from './fake-transport.ts';
export { createFakeTransport } from './fake-transport.ts';
export { keyNamed, pitchNamed } from './names.ts';
export type {
  AllOffSinkEvent,
  NoteOffSinkEvent,
  NoteOnSinkEvent,
  RecordingSink,
  SinkEvent,
} from './recording-sink.ts';
export { createRecordingSink } from './recording-sink.ts';
