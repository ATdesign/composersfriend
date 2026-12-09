import { describe, expect, it } from 'vitest';
import { createRecordingSink } from './recording-sink.ts';

describe('createRecordingSink', () => {
  it('has recorded nothing and sounds nothing at first', () => {
    const sink = createRecordingSink();

    expect(sink.events).toEqual([]);
    expect(sink.sounding()).toEqual([]);
  });

  it('records every call in order, with its pitches and audio time', () => {
    const sink = createRecordingSink();

    sink.noteOn([60, 64], 0.5);
    sink.noteOff([60, 64], 1);
    sink.noteOn([62], 1);

    expect(sink.events).toEqual([
      { type: 'on', pitches: [60, 64], audioTime: 0.5 },
      { type: 'off', pitches: [60, 64], audioTime: 1 },
      { type: 'on', pitches: [62], audioTime: 1 },
    ]);
  });

  it('records allNotesOff without pitches or a time', () => {
    const sink = createRecordingSink();

    sink.allNotesOff();

    expect(sink.events).toEqual([{ type: 'allOff', pitches: [], audioTime: null }]);
  });

  it('keeps its own copy of the pitches it is handed', () => {
    const sink = createRecordingSink();
    const pitches = [60, 64];

    sink.noteOn(pitches, 0);
    pitches.push(67);

    expect(sink.events[0]?.pitches).toEqual([60, 64]);
  });

  it('shows new calls through an events list that was read earlier', () => {
    const sink = createRecordingSink();
    const events = sink.events;

    sink.noteOn([60], 0);

    expect(events).toHaveLength(1);
  });
});

describe('sounding', () => {
  it('adds the pitches of every note-on, lowest first', () => {
    const sink = createRecordingSink();

    sink.noteOn([67, 60], 0);
    sink.noteOn([64], 0.5);

    expect(sink.sounding()).toEqual([60, 64, 67]);
  });

  it('removes the pitches of every note-off and leaves the others', () => {
    const sink = createRecordingSink();
    sink.noteOn([60, 64, 67], 0);

    sink.noteOff([64, 67], 1);

    expect(sink.sounding()).toEqual([60]);
  });

  it('counts a pitch that was struck twice as sounding once', () => {
    const sink = createRecordingSink();
    sink.noteOn([60], 0);
    sink.noteOn([60], 0.5);

    sink.noteOff([60], 1);

    expect(sink.sounding()).toEqual([]);
  });

  it('ignores a note-off for a pitch that is not sounding', () => {
    const sink = createRecordingSink();
    sink.noteOn([60], 0);

    sink.noteOff([72], 1);

    expect(sink.sounding()).toEqual([60]);
  });

  it('empties on allNotesOff, and later note-ons sound again', () => {
    const sink = createRecordingSink();
    sink.noteOn([60, 64], 0);

    sink.allNotesOff();
    expect(sink.sounding()).toEqual([]);

    sink.noteOn([62], 2);
    expect(sink.sounding()).toEqual([62]);
  });
});

describe('clear', () => {
  it('forgets the recorded calls, and with them what was sounding', () => {
    const sink = createRecordingSink();
    sink.noteOn([60], 0);

    sink.clear();

    expect(sink.events).toEqual([]);
    expect(sink.sounding()).toEqual([]);
  });

  it('keeps recording afterwards', () => {
    const sink = createRecordingSink();
    sink.noteOn([60], 0);
    sink.clear();

    sink.noteOn([62], 1);

    expect(sink.events).toEqual([{ type: 'on', pitches: [62], audioTime: 1 }]);
  });
});
