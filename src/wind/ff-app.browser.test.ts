/**
 * The flute app in a real browser, with an audio engine that makes no sound.
 * What every page for a wind instrument does is tested through the sax app;
 * here is what the flute's page has of its own: an instrument in C, its
 * range, and its chart.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { replaceBrowserMidi } from '../app/testing/browser-midi.ts';
import { createQuietAudio, type QuietAudio } from '../app/testing/quiet-audio.ts';
import { activeSequence, CONCERT_FLUTE, formatKey, noteKind } from '../core/index.ts';
import type { CfSequencer } from '../ui/index.ts';
import { allInside, clearPage, click, inside, settled } from '../ui/testing/mount.ts';
import { type FfApp, FLUTE_PAGE } from './ff-app.ts';
import './flute.ts';
import { FLUTE_PROGRAM } from './wind-helpers.ts';

afterEach(clearPage);

type Place = 'previous' | 'now' | 'next';

interface Rig {
  readonly app: FfApp;
  readonly audio: QuietAudio;
  /** The steps of the part that is shown, as text. */
  entries(): string[];
  /** The keys that are pressed in one of the three charts, as "left 1". */
  pressed(place: Place): string[];
  /** The note written under each of the three charts. */
  chartNotes(): string[];
  /** The keys of the keyboard that are marked, as MIDI notes. */
  marked(): number[];
}

async function createRig(): Promise<Rig> {
  const audio = createQuietAudio();
  const box = document.createElement('div');
  box.dataset.testBox = '';
  // As wide as the page is on a desk, whatever the window of the test.
  box.style.width = '900px';
  const app = document.createElement('ff-app');
  app.audio = audio.engine;
  box.append(app);
  document.body.append(box);
  await settled();
  return {
    app,
    audio,
    entries: () =>
      activeSequence(app.store.getState()).steps.map((step) =>
        noteKind.textCodec.formatEntry(step),
      ),
    pressed: (place) =>
      allInside(inside<HTMLElement>(app, `.charts .${place} cf-fingering-chart`), '.key.pressed')
        .map((key) => key.dataset.key ?? '')
        .sort(),
    chartNotes: () =>
      allInside<HTMLElement>(app, '.chart-note').map((note) => note.textContent?.trim() ?? ''),
    marked: () =>
      allInside(inside<HTMLElement>(app, 'cf-keyboard'), '.key.picked').map((key) =>
        Number(key.dataset.pitch),
      ),
  };
}

function pianoKey(app: FfApp, pitch: number): SVGElement {
  return inside(inside<HTMLElement>(app, 'cf-keyboard'), `.key[data-pitch="${pitch}"]`);
}

async function enter(app: FfApp, ...pitches: number[]): Promise<void> {
  for (const pitch of pitches) {
    await click(pianoKey(app, pitch));
  }
}

describe('<ff-app>', () => {
  it('is the page of the concert flute', () => {
    expect(FLUTE_PAGE.chart).toBe(CONCERT_FLUTE);
    expect(FLUTE_PAGE.midiProgram).toBe(FLUTE_PROGRAM);
    expect(FLUTE_PAGE.app).toBe('flute');
  });

  it('shows the parts of the page with plain headings: the flute is in C, so nothing has two keys', async () => {
    const { app } = await createRig();
    const sections = allInside<HTMLDetailsElement>(app, 'details');

    expect(inside<HTMLElement>(app, 'h1').textContent).toBe("Flute Player's Friend");
    expect(
      sections.map(
        (each) => `${each.querySelector('summary')?.textContent}${each.open ? '' : ' (folded)'}`,
      ),
    ).toEqual([
      'Circle of Fifths (folded)',
      'Keyboard Entry',
      'Guitar Entry (folded)',
      'Composition',
      'Concert Flute Fingering Chart',
      'Options (folded)',
      'About (folded)',
    ]);
    expect(inside<HTMLElement>(app, 'details:last-of-type strong').textContent).toBe(
      "Flute Player's Friend",
    );
  });

  it('links to the other apps of the site and marks where one is', async () => {
    const { app } = await createRig();

    expect(
      allInside<HTMLAnchorElement>(app, '.apps a').map((link) => [
        link.textContent,
        link.getAttribute('href'),
      ]),
    ).toEqual([
      ["Composer's Friend", '../'],
      ["Sax Player's Friend", '../sax/'],
    ]);
    expect(inside<HTMLElement>(app, '.apps .here').textContent).toBe("Flute Player's Friend");
  });

  it('has a keyboard of the flute’s three octaves, from middle C to the C three octaves up', async () => {
    const { app } = await createRig();
    const keys = allInside(inside<HTMLElement>(app, 'cf-keyboard'), '.key').map((key) =>
      Number(key.dataset.pitch),
    );

    expect(keys).toHaveLength(37);
    expect([Math.min(...keys), Math.max(...keys)]).toEqual([60, 96]);
  });

  it('writes a note as it sounds, and lets it be heard at that pitch', async () => {
    const { app, audio, entries, marked } = await createRig();

    await enter(app, 72);
    audio.run(0.05);

    expect(entries()).toEqual(['C5 1/4']);
    expect(marked()).toEqual([72]);
    expect(audio.synth.events[0]).toMatchObject({ type: 'attack', pitches: [72] });
  });

  it('plays the sequence at the pitch it is written at', async () => {
    const { app, audio } = await createRig();
    await enter(app, 60, 67);
    const before = audio.synth.events.length;

    await click(inside(inside<CfSequencer>(app, 'cf-sequencer'), '.play'));
    audio.run(0.7);

    const attacks = audio.synth.events
      .slice(before)
      .flatMap((event) => (event.type === 'attack' ? event.pitches : []));
    expect(attacks).toEqual([60, 67]);
  });

  it('shows the fingering of the flute for the note, with the one before it and the one after', async () => {
    const { app, pressed, chartNotes } = await createRig();

    // Middle C, the G above it, and the C an octave up.
    await enter(app, 60, 67, 72);

    expect(chartNotes()).toEqual(['G4', 'C5', 'C4']);
    expect(pressed('previous')).toEqual(['left 1', 'left 2', 'left 3', 'left 5', 'right 4']);
    expect(pressed('now')).toEqual(['left 1', 'right 4']);
    expect(pressed('next')).toEqual([
      'left 1',
      'left 2',
      'left 3',
      'left 5',
      'right 1',
      'right 2',
      'right 3',
      'right 5',
      'right 6',
    ]);
    expect(
      allInside(inside<HTMLElement>(app, '.charts .now cf-fingering-chart'), '.key'),
    ).toHaveLength(15);
  });

  it('shows its charts lying on their side, the one of the note itself large and framed', async () => {
    const { app } = await createRig();
    const chart = (place: Place): HTMLElement =>
      inside<HTMLElement>(app, `.charts .${place} cf-fingering-chart`);
    const box = (place: Place): DOMRect => chart(place).getBoundingClientRect();
    const staff = inside<HTMLElement>(app, '.charts .now cf-staff-note').getBoundingClientRect();

    expect([box('previous').width, box('now').width, box('next').width]).toEqual([210, 280, 210]);
    expect(box('previous').width).toBeGreaterThan(box('previous').height * 3);
    expect(getComputedStyle(chart('now')).borderTopColor).toBe('rgb(210, 0, 80)');
    expect([
      getComputedStyle(chart('previous')).opacity,
      getComputedStyle(chart('now')).opacity,
    ]).toEqual(['0.7', '1']);
    // The staff under it keeps its own width, in the middle.
    expect(staff.width).toBe(150);
    expect(staff.left + staff.width / 2).toBeCloseTo(box('now').left + box('now').width / 2, 0);
  });

  it('keeps every chart inside a narrow page, breaking the row where it has to', async () => {
    const { app } = await createRig();
    const box = app.parentElement as HTMLElement;

    box.style.width = '400px';
    await settled();

    const page = box.getBoundingClientRect();
    for (const chart of allInside<HTMLElement>(app, '.charts cf-fingering-chart')) {
      const drawn = chart.getBoundingClientRect();
      expect(drawn.left).toBeGreaterThanOrEqual(page.left);
      expect(drawn.right).toBeLessThanOrEqual(page.right);
      expect(drawn.width).toBeGreaterThan(150);
    }
  });

  it('colours the keys of each hand as the saxophone page does: the left pink, the right green', async () => {
    const { app } = await createRig();
    // Middle C: the thumb and three fingers of the left hand, three fingers and two foot keys of the right.
    await enter(app, 60);
    const chart = inside<HTMLElement>(app, '.charts .now cf-fingering-chart');
    const fills = (hand: string): Set<string> =>
      new Set(
        allInside(chart, `.key.pressed[data-key^="${hand}"]`).map(
          (key) => getComputedStyle(key).fill,
        ),
      );

    expect(allInside(chart, '.key.pressed[data-key^="left"]')).toHaveLength(4);
    expect(allInside(chart, '.key.pressed[data-key^="right"]')).toHaveLength(5);
    expect(fills('left')).toEqual(new Set(['rgb(234, 60, 133)']));
    expect(fills('right')).toEqual(new Set(['rgb(55, 216, 115)']));
  });

  it('writes every note on its card, named as it sounds, with no word about whose note it is', async () => {
    const { app } = await createRig();
    await enter(app, 61, 96);
    const sequencer = inside<CfSequencer>(app, 'cf-sequencer');
    const staves = allInside<HTMLElement>(sequencer, '.card cf-staff-note');

    expect(
      allInside<HTMLElement>(sequencer, '.card .name').map((name) => name.textContent?.trim()),
    ).toEqual(['C♯4', 'C7']);
    expect(staves.map((staff) => allInside(staff, '.accidental').length)).toEqual([1, 0]);
    // The top C fits on the staff of its card as it does under the chart.
    expect(allInside(staves[1] as HTMLElement, '.ledger')).toHaveLength(5);
    const frame = inside(staves[1] as HTMLElement, 'svg').getBoundingClientRect();
    expect(inside(staves[1] as HTMLElement, '.head').getBoundingClientRect().top).toBeGreaterThan(
      frame.top,
    );
  });

  it('writes the top C of the flute on its staff, five ledger lines up and all of it shown', async () => {
    const { app, chartNotes } = await createRig();

    // Middle C first, so that the staves beside the top C show another note.
    await enter(app, 60, 96);

    expect(chartNotes()).toEqual(['C4', 'C7', 'C4']);
    const staff = inside<HTMLElement>(app, '.charts .now cf-staff-note');
    const frame = inside(staff, 'svg').getBoundingClientRect();
    expect(allInside(staff, '.ledger')).toHaveLength(5);
    expect(inside(staff, '.head').getBoundingClientRect().top).toBeGreaterThan(frame.top);
    // The three staves are one size, whatever each shows.
    const heights = allInside<HTMLElement>(app, '.charts cf-staff-note').map(
      (each) => each.getBoundingClientRect().height,
    );
    expect(new Set(heights).size).toBe(1);
  });

  it('shows a note the flute has not got with its chart grey and its staff empty, and adds nothing', async () => {
    const { app, audio, entries, chartNotes } = await createRig();
    const keys = audio.devices.plugInInput('k');
    const box = inside<HTMLInputElement>(app, '.use-midi-input');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await settled();

    // The B under middle C, which only a flute with a B foot has.
    keys.play([0x90, 59, 90], 10);
    await settled();

    expect(entries()).toEqual([]);
    expect(chartNotes()).toEqual(['B3', 'B3', 'B3']);
    const chart = inside<HTMLElement>(app, '.charts .now cf-fingering-chart');
    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(true);
    expect(
      allInside(inside<HTMLElement>(app, '.charts .now cf-staff-note'), '.head, .ledger'),
    ).toHaveLength(0);

    // A string of the guitar far under the flute: named, and nothing falls off the staff.
    const fretboard = inside<HTMLElement>(app, 'cf-fretboard');
    await click(inside(fretboard, '.marker[data-pitch="40"]'));
    expect(chartNotes()).toEqual(['E2', 'E2', 'E2']);
    expect(
      allInside(inside<HTMLElement>(app, '.charts .now cf-staff-note'), '.head, .ledger, .stem'),
    ).toHaveLength(0);

    // The C above it is the flute's lowest note, and is taken.
    keys.play([0x90, 60, 90], 20);
    await settled();
    expect(entries()).toEqual(['C4 1/4']);
  });

  it('shows the key chosen on the circle on the keyboard as it is, since nothing is transposed', async () => {
    const { app } = await createRig();
    const circle = inside<HTMLElement>(app, 'cf-circle-of-fifths');

    await click(inside(circle, '.key[data-key="D major"]'));

    const sounding = app.concert.key.get();
    expect(sounding === null ? null : formatKey(sounding)).toBe('D major');
    expect(pianoKey(app, 62).classList.contains('root')).toBe(true);
    expect(pianoKey(app, 66).classList.contains('tone')).toBe(true);
    expect(pianoKey(app, 65).classList.contains('tone')).toBe(false);
  });

  it('asks a MIDI device for the flute when it plays through its own engine', async () => {
    const midi = replaceBrowserMidi();
    midi.devices.plugIn('a');
    try {
      const box = document.createElement('div');
      box.dataset.testBox = '';
      const app = document.createElement('ff-app');
      box.append(app);
      document.body.append(box);
      for (let waited = 0; waited < 100 && app.session === null; waited += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await settled();

      const use = inside<HTMLInputElement>(app, '.use-midi');
      use.checked = true;
      use.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));

      // A program change on the first channel: 73, the flute of General MIDI. 72 would be the piccolo.
      expect(midi.devices.sent.map((message) => message.data)).toEqual([[0xc0, 73]]);
    } finally {
      midi.restore();
    }
  });
});
