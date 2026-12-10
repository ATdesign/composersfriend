/**
 * The sax app in a real browser, with an audio engine that makes no sound:
 * stand-ins take the place of the audio library, the clock and the MIDI
 * devices, and a test moves the clock itself.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { replaceBrowserMidi } from '../app/testing/browser-midi.ts';
import {
  createQuietAudio,
  type QuietAudio,
  type QuietAudioOptions,
} from '../app/testing/quiet-audio.ts';
import type { FakeMidiInput } from '../audio/testing/doubles.ts';
import { activeSequence, formatKey, noteKind, parseKey } from '../core/index.ts';
import type { CfFretboard, CfSequencer } from '../ui/index.ts';
import { allInside, clearPage, click, inside, settled } from '../ui/testing/mount.ts';
import './sax.ts';
import type { SfApp } from './sf-app.ts';

afterEach(clearPage);

type Place = 'previous' | 'now' | 'next';

interface Rig {
  readonly app: SfApp;
  readonly audio: QuietAudio;
  /** The steps of the part that is shown, as text. */
  entries(): string[];
  /** The names on the cards. */
  cardNames(): string[];
  /** The keys that are pressed in one of the three charts, as "left 1". */
  pressed(place: Place): string[];
  /** The note written under each of the three charts. */
  chartNotes(): string[];
  /** The keys of the keyboard that are marked, as MIDI notes. */
  marked(): number[];
}

async function createRig(options: QuietAudioOptions = {}): Promise<Rig> {
  const audio = createQuietAudio(options);
  const box = document.createElement('div');
  box.dataset.testBox = '';
  // As wide as the page is on a desk, whatever the window of the test.
  box.style.width = '900px';
  const app = document.createElement('sf-app');
  app.audio = audio.engine;
  box.append(app);
  document.body.append(box);
  await settled();
  const chart = (place: Place): HTMLElement =>
    inside<HTMLElement>(app, `.charts .${place} cf-fingering-chart`);
  return {
    app,
    audio,
    entries: () =>
      activeSequence(app.store.getState()).steps.map((step) =>
        noteKind.textCodec.formatEntry(step),
      ),
    cardNames: () =>
      allInside<HTMLElement>(sequencerOf(app), '.name').map(
        (name) => name.textContent?.trim() ?? '',
      ),
    pressed: (place) =>
      allInside(chart(place), '.key.pressed')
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

function sequencerOf(app: SfApp): CfSequencer {
  return inside<CfSequencer>(app, 'cf-sequencer');
}

/** A key of the app's keyboard, by the MIDI note that sounds. */
function pianoKey(app: SfApp, pitch: number): SVGElement {
  return inside(inside<HTMLElement>(app, 'cf-keyboard'), `.key[data-pitch="${pitch}"]`);
}

/** Enters notes on the keyboard, given as the MIDI notes that sound. */
async function enter(app: SfApp, ...pitches: number[]): Promise<void> {
  for (const pitch of pitches) {
    await click(pianoKey(app, pitch));
  }
}

function circleKey(app: SfApp, name: string): SVGElement {
  return inside(inside<HTMLElement>(app, 'cf-circle-of-fifths'), `.key[data-key="${name}"]`);
}

function pressSpace(target: EventTarget = document.body, repeat: boolean = false): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    code: 'Space',
    key: ' ',
    repeat,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

async function tick(app: SfApp, selector: string): Promise<void> {
  const box = inside<HTMLInputElement>(app, selector);
  box.checked = !box.checked;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  // The browser answers a request for MIDI in its own time.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await settled();
}

/** Turns MIDI input on with one keyboard plugged in, and hands the keyboard over. */
async function withMidiKeyboard(rig: Rig): Promise<FakeMidiInput> {
  const keys = rig.audio.devices.plugInInput('k', 'Stage piano');
  await tick(rig.app, '.use-midi-input');
  return keys;
}

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;

describe('<sf-app>', () => {
  it('shows every part of the page, with the circle, the guitar, the options and the text folded away', async () => {
    const { app } = await createRig();
    const sections = allInside<HTMLDetailsElement>(app, 'details');

    expect(inside<HTMLElement>(app, 'h1').textContent).toBe("Sax Player's Friend");
    expect(
      sections.map(
        (each) => `${each.querySelector('summary')?.textContent}${each.open ? '' : ' (folded)'}`,
      ),
    ).toEqual([
      'Circle of Fifths: Alto Saxophone Key (E♭) (folded)',
      'Keyboard Entry: Concert Key (C)',
      'Guitar Entry: Concert Key (C) (folded)',
      'Composition: Alto Saxophone Key (E♭)',
      'Alto Saxophone Fingering Chart',
      'Options (folded)',
      'About (folded)',
    ]);
    expect(allInside(app, 'cf-fingering-chart')).toHaveLength(3);
    expect(allInside(app, 'cf-staff-note')).toHaveLength(3);
    expect(allInside(sequencerOf(app), '.part, .record')).toHaveLength(2);
  });

  it('links to the other apps of the site, one folder up, and marks where one is', async () => {
    const { app } = await createRig();
    const links = allInside<HTMLAnchorElement>(app, '.apps a');

    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ["Composer's Friend", '../'],
      ["Flute Player's Friend", '../flute/'],
    ]);
    const here = inside<HTMLElement>(app, '.apps .here');
    expect(here.textContent).toBe("Sax Player's Friend");
    expect(here.getAttribute('aria-current')).toBe('page');
  });

  it('starts its links where the page says the site begins', async () => {
    const { app } = await createRig();

    app.home = './';
    await settled();

    expect(
      allInside<HTMLAnchorElement>(app, '.apps a').map((link) => link.getAttribute('href')),
    ).toEqual(['./', './flute/']);
    expect(inside<HTMLAnchorElement>(app, 'details:last-of-type a').getAttribute('href')).toBe(
      './',
    );
  });

  it('shows the chart of the note itself large and framed, and the two beside it smaller and paler', async () => {
    const { app } = await createRig();
    const chart = (place: Place): HTMLElement =>
      inside<HTMLElement>(app, `.charts .${place} cf-fingering-chart`);
    const width = (place: Place): number => chart(place).getBoundingClientRect().width;

    // The sizes of the first version: 150, 200 and 150 pixels.
    expect([width('previous'), width('now'), width('next')]).toEqual([150, 200, 150]);
    expect(getComputedStyle(chart('now')).borderTopColor).toBe('rgb(210, 0, 80)');
    expect(getComputedStyle(chart('now')).borderTopWidth).toBe('1px');
    expect(getComputedStyle(chart('previous')).borderTopWidth).toBe('0px');
    expect([
      getComputedStyle(chart('previous')).opacity,
      getComputedStyle(chart('now')).opacity,
      getComputedStyle(chart('next')).opacity,
    ]).toEqual(['0.7', '1', '0.7']);
    // The drawing stands upright, and the three staves under the charts stand in one row.
    const box = chart('previous').getBoundingClientRect();
    expect(box.height).toBeGreaterThan(box.width * 2);
    const staves = allInside<HTMLElement>(app, '.charts cf-staff-note').map((staff) =>
      staff.getBoundingClientRect(),
    );
    expect(new Set(staves.map((staff) => Math.round(staff.top))).size).toBe(1);
    expect(staves.map((staff) => staff.width)).toEqual([150, 150, 150]);
    expect(inside(chart('now'), 'svg').getAttribute('aria-label')).toBe(
      'Fingering chart of the alto saxophone',
    );
  });

  it('keeps the three charts in one row on a narrow page, and inside it', async () => {
    const { app } = await createRig();
    const box = app.parentElement as HTMLElement;

    box.style.width = '520px';
    await settled();

    const page = box.getBoundingClientRect();
    const figures = allInside<HTMLElement>(app, '.charts figure').map((figure) =>
      figure.getBoundingClientRect(),
    );
    expect(new Set(figures.map((figure) => Math.round(figure.bottom))).size).toBe(1);
    expect(figures.every((figure) => figure.left >= page.left && figure.right <= page.right)).toBe(
      true,
    );
  });

  it('colours the keys of each hand in the charts: the left pink, the right green', async () => {
    const { app } = await createRig();
    // It sounds F and is written D: three fingers of each hand.
    await enter(app, 53);
    const chart = inside<HTMLElement>(app, '.charts .now cf-fingering-chart');
    const fills = (hand: string): string[] =>
      allInside(chart, `.key.pressed[data-key^="${hand}"]`).map(
        (key) => getComputedStyle(key).fill,
      );

    expect(fills('left')).toEqual(['rgb(234, 60, 133)', 'rgb(234, 60, 133)', 'rgb(234, 60, 133)']);
    expect(fills('right')).toEqual(['rgb(55, 216, 115)', 'rgb(55, 216, 115)', 'rgb(55, 216, 115)']);
  });

  it('starts with empty charts and nothing marked', async () => {
    const { pressed, chartNotes, marked } = await createRig();

    expect(pressed('now')).toEqual([]);
    expect(chartNotes()).toEqual(['', '', '']);
    expect(marked()).toEqual([]);
  });

  describe('entering notes', () => {
    it('writes a note clicked on the keyboard a major sixth higher, as the saxophone reads it', async () => {
      const { app, entries, cardNames } = await createRig();

      await enter(app, 60);

      expect(entries()).toEqual(['A4 1/4']);
      // The card says whose note it is: it is not the note that sounds.
      expect(cardNames()).toEqual(['(alto sax) A4']);
    });

    it('writes every note on its card, on a staff, with its length', async () => {
      const { app } = await createRig();
      // They sound C and C sharp, and are written A and A sharp.
      await enter(app, 60, 61);
      const sequencer = sequencerOf(app);
      const staves = (): HTMLElement[] => allInside<HTMLElement>(sequencer, '.card cf-staff-note');

      expect(staves().map((staff) => allInside(staff, '.head').length)).toEqual([1, 1]);
      expect(staves().map((staff) => allInside(staff, '.accidental').length)).toEqual([0, 1]);
      expect(staves().map((staff) => allInside(staff, '.flag').length)).toEqual([0, 0]);

      // An eighth note gets its flag, a rest is written as a rest.
      const cards = allInside<HTMLElement>(sequencer, '.card');
      await click(cards[0]?.querySelector('[data-field="Length"] .less') as Element);
      await click(cards[0]?.querySelector('[data-field="Length"] .less') as Element);
      await click(cards[1]?.querySelector('.rest-switch') as Element);

      expect(allInside(staves()[0] as HTMLElement, '.flag')).toHaveLength(1);
      expect(allInside(staves()[1] as HTMLElement, '.head')).toHaveLength(0);
      expect(allInside(staves()[1] as HTMLElement, '.rest')).not.toHaveLength(0);
      // The staff of a card runs across the card, wider than it is high, and no card is mostly staff.
      const onCard = (staves()[0] as HTMLElement).getBoundingClientRect();
      const card = (cards[0] as HTMLElement).getBoundingClientRect();
      expect(onCard.width).toBeGreaterThan(onCard.height);
      expect(onCard.width).toBeGreaterThan(card.width * 0.85);
      expect(onCard.height).toBeLessThan(140);
      // It has the room of the instrument's range, top and bottom, as the staves under the charts have.
      const frameOf = (staff: HTMLElement): string[] =>
        (inside(staff, 'svg').getAttribute('viewBox') ?? '').split(' ');
      const [, top, width, height] = frameOf(staves()[0] as HTMLElement);
      const [, chartTop, chartWidth, chartHeight] = frameOf(
        inside<HTMLElement>(app, '.charts cf-staff-note'),
      );
      expect([top, height]).toEqual([chartTop, chartHeight]);
      expect([width, chartWidth]).toEqual(['104', '64']);
    });

    it('stands four cards in a row on a full page, as the first version did', async () => {
      const { app } = await createRig();

      await enter(app, 60, 62, 64, 65, 67);

      const tops = allInside<HTMLElement>(sequencerOf(app), '.card').map((card) =>
        Math.round(card.getBoundingClientRect().top),
      );
      expect(tops.slice(0, 4)).toEqual([tops[0], tops[0], tops[0], tops[0]]);
      expect(tops[4]).toBeGreaterThan(tops[0] ?? Number.NaN);
      // With that much room the name of a card stands on one line.
      const name = inside<HTMLElement>(sequencerOf(app), '.card .name').getBoundingClientRect();
      expect(name.height).toBeLessThan(30);
    });

    it('lets the note be heard as it sounds, not as it is written', async () => {
      const { app, audio } = await createRig();

      await enter(app, 60);
      audio.run(0.05);

      expect(audio.synth.events[0]).toMatchObject({ type: 'attack', pitches: [60] });
    });

    it('shows the fingering of the new note, with the note before it and the first one after it', async () => {
      const { app, pressed, chartNotes } = await createRig();

      // They sound C, D and E, and are written A, B and C sharp.
      await enter(app, 60, 62, 64);

      expect(chartNotes()).toEqual(['B4', 'C♯5', 'A4']);
      expect(pressed('previous')).toEqual(['left 1']);
      expect(pressed('now')).toEqual([]);
      expect(pressed('next')).toEqual(['left 1', 'left 2']);
    });

    it('writes the three notes on their staves, with their length', async () => {
      const { app } = await createRig();
      await enter(app, 60, 61);

      const staves = allInside<HTMLElement>(app, 'cf-staff-note');

      expect(staves.map((staff) => allInside(staff, '.head').length)).toEqual([1, 1, 1]);
      // A sharp, the second note, needs its sign; A, before and after it, needs none.
      expect(staves.map((staff) => allInside(staff, '.accidental').length)).toEqual([0, 1, 0]);
    });

    it('marks the note of the middle chart on the keyboard and on the guitar, where it sounds', async () => {
      const { app, marked } = await createRig();

      await enter(app, 60, 64);

      expect(marked()).toEqual([64]);
      const fretboard = inside<CfFretboard>(app, 'cf-fretboard');
      const onStrings = allInside(fretboard, '.marker.picked').map(
        (marker) => marker.dataset.pitch,
      );
      expect(onStrings.length).toBeGreaterThan(0);
      expect(new Set(onStrings)).toEqual(new Set(['64']));
    });

    it('adds the same note again when its key is clicked again', async () => {
      const { app, entries, marked } = await createRig();

      await enter(app, 60, 60, 60);

      expect(entries()).toEqual(['A4 1/4', 'A4 1/4', 'A4 1/4']);
      expect(marked()).toEqual([60]);
    });

    it('takes a note from the guitar as well', async () => {
      const { app, entries } = await createRig();
      const fretboard = inside<CfFretboard>(app, 'cf-fretboard');

      await click(inside(fretboard, '.marker[data-pitch="64"]'));

      expect(entries()).toEqual(['C#5 1/4']);
    });

    it('shows a note the saxophone has not got with its chart grey and its staff empty, and adds nothing', async () => {
      const { app, entries, chartNotes, marked } = await createRig();
      await enter(app, 60);

      // The C two octaves under middle C would be written as an A the saxophone cannot reach.
      await enter(app, 36);

      expect(entries()).toEqual(['A4 1/4']);
      expect(chartNotes()).toEqual(['A2', 'A2', 'A2']);
      const chart = inside<HTMLElement>(app, '.charts .now cf-fingering-chart');
      expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(true);
      expect(getComputedStyle(inside(chart, '.key')).fill).toBe('rgb(119, 119, 119)');
      // The note is named under the chart; the staff holds the saxophone's notes only.
      const staff = inside<HTMLElement>(app, '.charts .now cf-staff-note');
      expect(allInside(staff, '.head, .ledger')).toHaveLength(0);
      expect(marked()).toEqual([36]);
    });

    it('gives a new note the length that was set last', async () => {
      const { app, entries } = await createRig();
      await enter(app, 60);

      await click(inside(sequencerOf(app), '.card [data-field="Length"] .less'));
      await enter(app, 62);

      expect(entries()).toEqual(['A4 1/6', 'B4 1/6']);
    });
  });

  describe('the step that is shown', () => {
    it('turns the charts to a card that is clicked, and marks its note', async () => {
      const { app, chartNotes, pressed, marked } = await createRig();
      await enter(app, 60, 62, 64);

      await click(allInside<HTMLElement>(sequencerOf(app), '.card .name')[0] as HTMLElement);

      expect(chartNotes()).toEqual(['C♯5', 'A4', 'B4']);
      expect(pressed('now')).toEqual(['left 1', 'left 2']);
      expect(marked()).toEqual([60]);
    });

    it('stays on a card when it is clicked a second time, which only takes the selection off', async () => {
      const { app, chartNotes, marked } = await createRig();
      await enter(app, 60, 62, 64);
      const firstName = (): HTMLElement =>
        allInside<HTMLElement>(sequencerOf(app), '.card .name')[0] as HTMLElement;
      await click(firstName());

      await click(firstName());

      expect(app.store.getState().selectedStepId).toBeNull();
      expect(chartNotes()).toEqual(['C♯5', 'A4', 'B4']);
      expect(marked()).toEqual([60]);
    });

    it('shows a rest as a rest, with no key pressed and nothing marked', async () => {
      const { app, chartNotes, marked } = await createRig();
      await enter(app, 60, 62);

      await click(allInside<HTMLElement>(sequencerOf(app), '.card .rest-switch')[1] as HTMLElement);

      expect(chartNotes()).toEqual(['A4', 'rest', 'A4']);
      expect(
        allInside(inside<HTMLElement>(app, '.charts .now cf-staff-note'), '.rest'),
      ).not.toHaveLength(0);
      expect(marked()).toEqual([]);
    });

    it('empties the charts when the step they showed is deleted', async () => {
      const { app, chartNotes, marked } = await createRig();
      await enter(app, 60);

      await click(inside(sequencerOf(app), '.card .delete'));

      expect(chartNotes()).toEqual(['', '', '']);
      expect(marked()).toEqual([]);
    });

    it('follows the playhead while the sequence plays, and comes back to the step it showed', async () => {
      const { app, audio, chartNotes, marked } = await createRig();
      await enter(app, 60, 62, 64);

      pressSpace();
      audio.run(0.1);
      await settled();
      expect(chartNotes()).toEqual(['C♯5', 'A4', 'B4']);
      expect(marked()).toEqual([60]);

      // At 120 beats a minute the second quarter note starts after half a second.
      audio.run(0.5);
      await settled();
      expect(chartNotes()).toEqual(['A4', 'B4', 'C♯5']);
      expect(marked()).toEqual([62]);

      pressSpace();
      await settled();
      expect(chartNotes()).toEqual(['B4', 'C♯5', 'A4']);
    });
  });

  describe('two keys', () => {
    it('plays the sequence at concert pitch, a major sixth under what is written', async () => {
      const { app, audio } = await createRig();
      await enter(app, 60, 62);
      const before = audio.synth.events.length;

      await click(inside(sequencerOf(app), '.play'));
      audio.run(0.7);

      const attacks = audio.synth.events
        .slice(before)
        .filter((event) => event.type === 'attack')
        .flatMap((event) => (event.type === 'attack' ? event.pitches : []));
      expect(attacks).toEqual([60, 62]);
    });

    it('shows the key that sounds on the keyboard when a written key is chosen on the circle', async () => {
      const { app } = await createRig();

      await click(circleKey(app, 'C major'));

      const sounding = app.concert.key.get();
      expect(sounding === null ? null : formatKey(sounding)).toBe('Eb major');
      // E flat, the root of what sounds, is lit on the keyboard; so is every note of its scale.
      expect(pianoKey(app, 63).classList.contains('root')).toBe(true);
      expect(pianoKey(app, 62).classList.contains('tone')).toBe(true);
      expect(pianoKey(app, 64).classList.contains('tone')).toBe(false);
    });

    it('passes on a key and a pentatonic switch that were set before the page was built', async () => {
      const audio = createQuietAudio();
      const box = document.createElement('div');
      box.dataset.testBox = '';
      const app = document.createElement('sf-app');
      app.audio = audio.engine;
      // As a visitor does who picks a key on the circle while the sound is still on its way.
      app.written.key.set(parseKey('D major'));
      app.written.pentatonic.set(true);

      box.append(app);
      document.body.append(box);
      await settled();

      const sounding = app.concert.key.get();
      expect(sounding === null ? null : formatKey(sounding)).toBe('F major');
      expect(app.concert.pentatonic.get()).toBe(true);
    });

    it('passes the pentatonic switch on to the sounding side', async () => {
      const { app } = await createRig();

      app.written.pentatonic.set(true);

      expect(app.concert.pentatonic.get()).toBe(true);
    });

    it('names the notes on cards and under the charts as the written key spells them', async () => {
      const { app, cardNames, chartNotes } = await createRig();
      await enter(app, 61);
      expect(cardNames()).toEqual(['(alto sax) A♯4']);

      await click(circleKey(app, 'F major'));

      expect(cardNames()).toEqual(['(alto sax) B♭4']);
      expect(chartNotes()[1]).toBe('B♭4');
    });

    it('writes the written key into exported text and reads it back on import', async () => {
      const { app } = await createRig();
      const sequencer = sequencerOf(app);
      await click(circleKey(app, 'G major'));
      await enter(app, 60);

      await click(inside(sequencer, '.export'));
      expect(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea').value).toBe(
        '{*Scale: G major*} A4 1/4',
      );
      await click(inside(sequencer, 'dialog .close'));

      await click(inside(sequencer, '.import'));
      const field = inside<HTMLTextAreaElement>(sequencer, 'dialog textarea');
      field.value = '{*Scale: D minor*} D4 1/4 | E4 1/4';
      field.dispatchEvent(new Event('input'));
      await settled();
      await click(inside(sequencer, '.apply'));

      const written = app.written.key.get();
      expect(written === null ? null : formatKey(written)).toBe('D minor');
      expect(app.store.getState().sequences).toHaveLength(2);
    });

    it('leaves the key alone when imported text names none', async () => {
      const { app } = await createRig();
      const sequencer = sequencerOf(app);
      await click(circleKey(app, 'G major'));

      await click(inside(sequencer, '.import'));
      const field = inside<HTMLTextAreaElement>(sequencer, 'dialog textarea');
      field.value = 'D4 1/4';
      field.dispatchEvent(new Event('input'));
      await settled();
      await click(inside(sequencer, '.apply'));

      const written = app.written.key.get();
      expect(written === null ? null : formatKey(written)).toBe('G major');
    });

    it('turns down text with a note the saxophone has not got', async () => {
      const { app, entries } = await createRig();
      const sequencer = sequencerOf(app);

      await click(inside(sequencer, '.import'));
      const field = inside<HTMLTextAreaElement>(sequencer, 'dialog textarea');
      field.value = 'C3 1/4; C5 1/4';
      field.dispatchEvent(new Event('input'));
      await settled();
      expect(inside<HTMLElement>(sequencer, '.issues').textContent).toContain(
        'outside the range A#3 to F#6',
      );
      await click(inside(sequencer, '.apply'));

      expect(entries()).toEqual(['C5 1/4']);
    });
  });

  describe('the space bar', () => {
    it('starts and stops playback, and starts the audio output', async () => {
      const { app, audio } = await createRig();
      await enter(app, 60);

      const first = pressSpace();
      expect(app.session?.getState().status).toBe('playing');
      expect(audio.starts()).toBeGreaterThan(0);
      expect(first.defaultPrevented).toBe(true);

      pressSpace();
      expect(app.session?.getState().status).toBe('stopped');
    });

    it('toggles once for a key that is held down, and is left to a field that is typed in', async () => {
      const { app } = await createRig();
      await enter(app, 60);

      pressSpace();
      const repeat = pressSpace(document.body, true);
      expect(app.session?.getState().status).toBe('playing');
      expect(repeat.defaultPrevented).toBe(true);

      const typed = pressSpace(inside(sequencerOf(app), '.tempo'));
      expect(app.session?.getState().status).toBe('playing');
      expect(typed.defaultPrevented).toBe(false);
    });

    it('does nothing for another key', async () => {
      const { app } = await createRig();
      await enter(app, 60);

      document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyP', bubbles: true }));

      expect(app.session?.getState().status).toBe('stopped');
    });
  });

  describe('a MIDI keyboard', () => {
    it('is asked for only when the user turns MIDI input on, and is then listed', async () => {
      const rig = await createRig();
      expect(rig.audio.midiRequests()).toBe(0);

      await withMidiKeyboard(rig);

      expect(rig.audio.midiRequests()).toBe(1);
      const menu = inside<HTMLSelectElement>(rig.app, '.midi-input');
      expect([...menu.options].map((option) => option.textContent?.trim())).toEqual([
        'Stage piano',
      ]);
      expect(inside<HTMLElement>(rig.app, '.midi-input-note').textContent).toBe('');
      // Listening to keys does not turn MIDI output on.
      expect(inside<HTMLInputElement>(rig.app, '.use-midi').checked).toBe(false);
    });

    it('listens to the keyboard that is chosen in the menu, and to none once it is turned off', async () => {
      const rig = await createRig();
      const first = await withMidiKeyboard(rig);
      const second = rig.audio.devices.plugInInput('m', 'Mini keys');
      await settled();
      const menu = inside<HTMLSelectElement>(rig.app, '.midi-input');

      menu.value = 'm';
      menu.dispatchEvent(new Event('change'));
      await settled();
      expect([first.listenerCount, second.listenerCount]).toEqual([0, 1]);

      await tick(rig.app, '.use-midi-input');
      expect(second.listenerCount).toBe(0);
      expect(rig.app.audio?.midiInput.state.get()).toEqual({ status: 'off' });
    });

    it('says so when no keyboard is connected', async () => {
      const { app } = await createRig();

      await tick(app, '.use-midi-input');

      expect(inside<HTMLElement>(app, '.midi-input-note').textContent).toBe(
        'No MIDI device is connected.',
      );
    });

    it('makes a note of every key that is played, and lets it be heard', async () => {
      const rig = await createRig();
      const keys = await withMidiKeyboard(rig);

      keys.play([NOTE_ON, 60, 90], 10);
      keys.play([NOTE_OFF, 60, 0], 200);
      keys.play([NOTE_ON, 64, 90], 300);
      await settled();
      rig.audio.run(0.05);

      expect(rig.entries()).toEqual(['A4 1/4', 'C#5 1/4']);
      expect(rig.chartNotes()).toEqual(['A4', 'C♯5', 'A4']);
      expect(rig.marked()).toEqual([64]);
      expect(rig.audio.synth.events.some((event) => event.type === 'attack')).toBe(true);
    });

    it('only shows a key the saxophone has no note for, and ignores one that is no note at all for it', async () => {
      const rig = await createRig();
      const keys = await withMidiKeyboard(rig);

      keys.play([NOTE_ON, 36, 90], 10);
      await settled();
      expect(rig.entries()).toEqual([]);
      expect(rig.chartNotes()[1]).toBe('A2');

      // Written a major sixth higher, the highest keys leave the MIDI notes.
      keys.play([NOTE_ON, 127, 90], 20);
      await settled();
      expect(rig.entries()).toEqual([]);
      expect(rig.chartNotes()[1]).toBe('A2');
    });
  });

  describe('a take', () => {
    it('says that a take needs MIDI input while that is off, and starts none', async () => {
      const { app } = await createRig();
      const sequencer = sequencerOf(app);

      await click(inside(sequencer, '.record'));

      expect(app.session?.getState().status).toBe('stopped');
      expect(inside<HTMLElement>(sequencer, '.notice').textContent).toContain(
        'Turn on “Use MIDI input”',
      );
    });

    it('says that no keyboard is connected when MIDI input is on without one', async () => {
      const { app } = await createRig();
      await tick(app, '.use-midi-input');

      await click(inside(sequencerOf(app), '.record'));

      expect(inside<HTMLElement>(sequencerOf(app), '.notice').textContent).toContain(
        'none is connected',
      );
    });

    it('takes the keys in while it runs, lets them be heard, and writes them down in time when it ends', async () => {
      const rig = await createRig();
      const keys = await withMidiKeyboard(rig);
      const sequencer = sequencerOf(rig.app);
      await click(inside(sequencer, '.record'));
      expect(rig.app.session?.getState().status).toBe('recording');

      // At 120 beats a minute a quarter note lasts 500 ms. The keys sound C and D.
      keys.play([NOTE_ON, 60, 90], 1000);
      await settled();
      expect(rig.entries()).toEqual([]);
      expect(rig.chartNotes()).toEqual(['A4', 'A4', 'A4']);
      expect(rig.marked()).toEqual([60]);
      expect(rig.audio.synth.sounding()).toEqual([60]);

      keys.play([NOTE_OFF, 60, 0], 1500);
      expect(rig.audio.synth.sounding()).toEqual([]);
      keys.play([NOTE_ON, 62, 90], 1500);
      keys.play([NOTE_OFF, 62, 0], 1750);
      await settled();
      expect(allInside(sequencer, '.take li')).toHaveLength(2);

      await click(inside(sequencer, '.record'));

      expect(rig.app.session?.getState().status).toBe('stopped');
      expect(rig.entries()).toEqual(['A4 1/4', 'B4 1/8']);
      // The charts turn to the last note of the take.
      expect(rig.chartNotes()).toEqual(['A4', 'B4', 'A4']);
    });

    it('silences a key that is still down when the take ends', async () => {
      const rig = await createRig();
      const keys = await withMidiKeyboard(rig);
      const sequencer = sequencerOf(rig.app);
      await click(inside(sequencer, '.record'));
      keys.play([NOTE_ON, 60, 90], performance.now());
      expect(rig.audio.synth.sounding()).toEqual([60]);

      await click(inside(sequencer, '.record'));

      expect(rig.audio.synth.sounding()).toEqual([]);
      expect(rig.entries()).toHaveLength(1);
    });

    it('leaves the charts empty after a take without a note', async () => {
      const rig = await createRig();
      const keys = await withMidiKeyboard(rig);
      const sequencer = sequencerOf(rig.app);
      await click(inside(sequencer, '.record'));
      // Too high to be written for the saxophone, and no MIDI note once it is.
      keys.play([NOTE_ON, 127, 90], 1000);
      keys.play([NOTE_OFF, 127, 0], 1200);

      await click(inside(sequencer, '.record'));

      expect(rig.entries()).toEqual([]);
      expect(rig.chartNotes()).toEqual(['', '', '']);
    });
  });

  describe('options', () => {
    it('has the switches for sound, MIDI output and MIDI input', async () => {
      const { app, audio } = await createRig();

      await tick(app, '.use-sound');

      expect(audio.engine.sound.state.get().enabled).toBe(false);
      expect(
        allInside(app, '.use-midi, .midi-output, .use-midi-input, .midi-input, .voice'),
      ).toHaveLength(5);
    });

    it('retunes the guitar from its menu', async () => {
      const { app } = await createRig();
      const menu = inside<HTMLSelectElement>(app, '.tuning select');
      const dropD = [...menu.options].find((option) => option.textContent?.includes('Drop D'));

      menu.value = dropD?.value ?? '';
      menu.dispatchEvent(new Event('change'));
      await settled();

      expect(inside<CfFretboard>(app, 'cf-fretboard').tuning).toBe(dropD?.value);
    });
  });

  describe('coming and going', () => {
    it('lets go of everything when it is taken off the page', async () => {
      const rig = await createRig();
      const keys = await withMidiKeyboard(rig);
      await enter(rig.app, 60);
      const box = rig.app.parentElement;

      box?.remove();
      keys.play([NOTE_ON, 62, 90], 10);
      pressSpace();

      expect(rig.app.session).toBeNull();
      expect(rig.app.recorder).toBeNull();
      expect(rig.entries()).toEqual(['A4 1/4']);
    });

    it('fetches the audio engine itself when it is given none, with the piano where the page says', async () => {
      const box = document.createElement('div');
      box.dataset.testBox = '';
      const app = document.createElement('sf-app');
      expect(app.pianoSamples).toBe('../sounds/salamander/');
      expect(app.home).toBe('../');
      app.setAttribute('piano-samples', '../pianos/');
      box.append(app);
      document.body.append(box);
      await settled();

      expect(app.pianoSamples).toBe('../pianos/');
      expect(inside<HTMLElement>(app, '.note').textContent).toBe('Loading the sound…');
      expect(allInside(sequencerOf(app), '.record')).toHaveLength(0);

      for (let waited = 0; waited < 100 && app.session === null; waited += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await settled();

      expect(app.audio).not.toBeNull();
      expect(allInside(app, '.options')).toHaveLength(1);
      expect(allInside(sequencerOf(app), '.record')).toHaveLength(1);
    });

    it('asks a MIDI device for the alto saxophone when it plays through its own engine', async () => {
      const midi = replaceBrowserMidi();
      midi.devices.plugIn('a');
      try {
        const box = document.createElement('div');
        box.dataset.testBox = '';
        const app = document.createElement('sf-app');
        box.append(app);
        document.body.append(box);
        for (let waited = 0; waited < 100 && app.session === null; waited += 1) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        await settled();

        await tick(app, '.use-midi');
        await new Promise((resolve) => setTimeout(resolve, 50));

        // A program change on the first channel: 65, the alto saxophone of General MIDI.
        expect(midi.devices.sent.map((message) => message.data)).toEqual([[0xc0, 65]]);
      } finally {
        midi.restore();
      }
    });

    it('builds nothing when it is taken off the page before the engine has arrived', async () => {
      const box = document.createElement('div');
      box.dataset.testBox = '';
      const app = document.createElement('sf-app');
      box.append(app);
      document.body.append(box);

      box.remove();
      await new Promise((resolve) => setTimeout(resolve, 300));

      expect(app.session).toBeNull();
    });
  });
});
