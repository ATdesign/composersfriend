/**
 * The application in a real browser, with an audio engine that makes no
 * sound: stand-ins take the place of the audio library, the clock and the
 * MIDI devices, and a test moves the clock itself.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { activeSequence, chordKind, formatKey } from '../core/index.ts';
import type { CfChordBuilder, CfFretboard } from '../ui/index.ts';
import { allInside, clearPage, click, inside, settled } from '../ui/testing/mount.ts';
import type { CfApp } from './cf-app.ts';
import './main.ts';
import {
  createQuietAudio,
  type QuietAudio,
  type QuietAudioOptions,
} from './testing/quiet-audio.ts';

afterEach(clearPage);

interface Rig {
  readonly app: CfApp;
  readonly audio: QuietAudio;
  /** The steps of the sequence as text. */
  entries(): string[];
  /** The names on the cards. */
  cardNames(): string[];
}

async function createRig(options: QuietAudioOptions = {}): Promise<Rig> {
  const audio = createQuietAudio(options);
  const box = document.createElement('div');
  box.dataset.testBox = '';
  const app = document.createElement('cf-app');
  app.audio = audio.engine;
  box.append(app);
  document.body.append(box);
  await settled();
  return {
    app,
    audio,
    entries: () =>
      activeSequence(app.store.getState()).steps.map((step) =>
        chordKind.textCodec.formatEntry(step),
      ),
    cardNames: () =>
      allInside<HTMLElement>(inside(app, 'cf-sequencer'), '.name').map(
        (name) => name.textContent?.trim() ?? '',
      ),
  };
}

function circleKey(app: CfApp, name: string): SVGElement {
  return inside(inside(app, 'cf-circle-of-fifths'), `.key[data-key="${name}"]`);
}

async function buildChord(app: CfApp, root: number, quality: string): Promise<void> {
  const builder = inside<CfChordBuilder>(app, 'cf-chord-builder');
  await click(inside(builder, `.root[data-root="${root}"]`));
  await click(inside(builder, `.quality[data-quality="${quality}"]`));
}

async function addChord(app: CfApp, root: number, quality: string): Promise<void> {
  const builder = inside<CfChordBuilder>(app, 'cf-chord-builder');
  builder.root = null;
  builder.quality = null;
  await settled();
  await buildChord(app, root, quality);
  await click(inside(builder, '.add'));
}

async function typeInto(
  input: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): Promise<void> {
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  await settled();
}

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  await settled();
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

describe('<cf-app>', () => {
  it('links to the apps for the saxophone and for the flute, and marks itself as the place one is', async () => {
    const { app } = await createRig();
    const links = allInside<HTMLAnchorElement>(app, '.apps a');

    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ["Sax Player's Friend", './sax/'],
      ["Flute Player's Friend", './flute/'],
    ]);
    expect(inside<HTMLElement>(app, '.apps .here').textContent).toBe("Composer's Friend");
    expect(inside<HTMLElement>(app, '.apps').getAttribute('aria-label')).toBe(
      'The apps of this site',
    );
  });

  it('shows every part of the page, the bass folded away as before', async () => {
    const { app } = await createRig();

    expect(allInside<HTMLElement>(app, 'summary').map((title) => title.textContent)).toEqual([
      'Circle of Fifths',
      'Chord Progressions',
      'Chord Builder',
      'Chord Player',
      'Keyboard',
      'Guitar',
      'Bass',
      'Options',
      'About',
    ]);
    const open = allInside<HTMLDetailsElement>(app, 'details').map((section) => section.open);
    expect(open).toEqual([true, true, true, true, true, true, false, true, true]);
    expect(allInside(app, 'cf-fretboard')).toHaveLength(2);
  });

  it('starts nothing by being shown: no sound, no MIDI request', async () => {
    const { audio } = await createRig();

    expect(audio.starts()).toBe(0);
    expect(audio.midiRequests()).toBe(0);
    expect(audio.synth.setsMade).toBe(0);
  });

  it('shows a chosen key everywhere: on the map, on the keyboard and on the fretboards', async () => {
    const { app } = await createRig();

    await click(circleKey(app, 'Eb major'));

    const map = inside(app, 'cf-progression-map');
    expect(inside(map, '.box[data-degree="4"]').textContent?.trim()).toBe('A♭ maj');
    expect(
      allInside(inside(app, 'cf-keyboard'), '.key.root').map((key) => key.dataset.pitch),
    ).toEqual(['39', '51', '63', '75']);
    const guitar = inside(app, 'cf-fretboard.guitar');
    expect(inside(guitar, '.marker[data-string="0"][data-fret="11"]').textContent?.trim()).toBe(
      'E♭',
    );
  });

  describe('adding chords', () => {
    it('adds the chord of a clicked box of the map as a step, and lets it be heard', async () => {
      const { app, audio, entries } = await createRig();
      await click(circleKey(app, 'C major'));

      await click(inside(inside(app, 'cf-progression-map'), '.box[data-degree="5"]'));

      expect(entries()).toEqual(['G maj 1/2 3']);
      expect(audio.synth.events[0]).toMatchObject({ type: 'attack', pitches: [55, 59, 62] });
      expect(audio.starts()).toBe(0);
    });

    it('adds the chord of the builder with its "+" button', async () => {
      const { app, entries, cardNames } = await createRig();

      await addChord(app, 9, 'min7');
      await addChord(app, 2, 'dom7');

      expect(entries()).toEqual(['A min7 1/2 3', 'D dom7 1/2 3']);
      expect(cardNames()).toEqual(['A min7', 'D dom7']);
    });

    it('names the cards as the chosen key writes notes, and writes plain text for export (THY-03)', async () => {
      const { app, cardNames } = await createRig();
      await click(circleKey(app, 'F major'));

      await addChord(app, 10, 'maj');

      expect(cardNames()).toEqual(['B♭ maj']);
      const sequencer = inside(app, 'cf-sequencer');
      await click(inside(sequencer, '.export'));
      expect(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea').value).toBe(
        '{*Scale: F major*} A# maj 1/2 3',
      );
    });
  });

  describe('the selected step and the chord builder', () => {
    it('shows the chord of a selected step in the builder', async () => {
      const { app } = await createRig();
      await addChord(app, 9, 'min7');
      await addChord(app, 2, 'dom7');
      const builder = inside<CfChordBuilder>(app, 'cf-chord-builder');

      await click(allInside<HTMLElement>(inside(app, 'cf-sequencer'), '.name')[0] as HTMLElement);

      expect([builder.root, builder.quality]).toEqual([9, 'min7']);
    });

    it('changes the chord of the selected step from the builder, and lets it be heard', async () => {
      const { app, audio, entries } = await createRig();
      await addChord(app, 9, 'min7');
      await click(inside(inside(app, 'cf-sequencer'), '.name'));
      const before = audio.synth.events.length;

      await click(inside(inside(app, 'cf-chord-builder'), '.quality[data-quality="maj"]'));

      expect(entries()).toEqual(['A maj 1/2 3']);
      expect(audio.synth.events.slice(before).some((event) => event.type === 'attack')).toBe(true);
    });

    it('leaves the steps alone while none is selected, or while the builder holds half a chord', async () => {
      const { app, entries } = await createRig();
      await addChord(app, 9, 'min7');

      await click(inside(inside(app, 'cf-chord-builder'), '.quality[data-quality="maj"]'));
      expect(entries()).toEqual(['A min7 1/2 3']);

      await click(inside(inside(app, 'cf-sequencer'), '.name'));
      await click(inside(inside(app, 'cf-chord-builder'), '.root[data-root="9"]'));
      expect(entries()).toEqual(['A min7 1/2 3']);
    });
  });

  describe('importing', () => {
    it('chooses the key that imported text names in its comment', async () => {
      const { app, entries } = await createRig();
      const sequencer = inside(app, 'cf-sequencer');

      await click(inside(sequencer, '.import'));
      await typeInto(
        inside<HTMLTextAreaElement>(sequencer, 'dialog textarea'),
        '{*Scale: A minor*} A min 1/2 3; E dom7 1/2 3',
      );
      await click(inside(sequencer, '.apply'));

      expect(entries()).toEqual(['A min 1/2 3', 'E dom7 1/2 3']);
      expect(
        formatKey(app.bus.key.get() ?? { tonic: { letter: 'C', alteration: 0 }, mode: 'major' }),
      ).toBe('A minor');
    });

    it('keeps the key when the text names none', async () => {
      const { app } = await createRig();
      await click(circleKey(app, 'G major'));
      const sequencer = inside(app, 'cf-sequencer');

      await click(inside(sequencer, '.import'));
      await typeInto(inside<HTMLTextAreaElement>(sequencer, 'dialog textarea'), 'C maj 1/2 3');
      await click(inside(sequencer, '.apply'));

      expect(
        formatKey(app.bus.key.get() ?? { tonic: { letter: 'C', alteration: 0 }, mode: 'major' }),
      ).toBe('G major');
    });
  });

  describe('the space bar', () => {
    it('starts playback, and the audio output with it, and stops it on the next press', async () => {
      const { app, audio } = await createRig();
      await addChord(app, 0, 'maj');

      const first = pressSpace();
      expect(app.session?.getState().status).toBe('playing');
      expect(audio.starts()).toBe(1);
      expect(first.defaultPrevented).toBe(true);

      pressSpace();
      expect(app.session?.getState().status).toBe('stopped');
    });

    it('toggles once for a key that is held down, however often it repeats (INT-07)', async () => {
      const { app } = await createRig();
      await addChord(app, 0, 'maj');

      pressSpace();
      const repeats = [1, 2, 3].map(() => {
        const repeat = pressSpace(document.body, true);
        // Still playing after every single repeat, not only after an even number of them.
        expect(app.session?.getState().status).toBe('playing');
        return repeat;
      });

      // The page does not scroll under a held key either.
      expect(repeats.every((event) => event.defaultPrevented)).toBe(true);
    });

    it('is left to a field that is typed in and to a button that has the focus', async () => {
      const { app } = await createRig();
      await addChord(app, 0, 'maj');
      const sequencer = inside(app, 'cf-sequencer');

      const inField = pressSpace(inside(sequencer, '.tempo'));
      const onButton = pressSpace(inside(sequencer, '.import'));
      pressSpace(circleKey(app, 'D major'));

      expect(app.session?.getState().status).toBe('stopped');
      expect(inField.defaultPrevented).toBe(false);
      expect(onButton.defaultPrevented).toBe(false);
      // On a key of the circle the space bar does what it does on any button: it chooses the key.
      expect(app.bus.key.get()?.tonic.letter).toBe('D');
    });

    it('works wherever on the page the key is pressed, also on the page itself', async () => {
      const { app } = await createRig();
      await addChord(app, 0, 'maj');

      pressSpace(document);

      expect(app.session?.getState().status).toBe('playing');
    });

    it('does nothing once the app is off the page', async () => {
      const { app } = await createRig();
      await addChord(app, 0, 'maj');
      const session = app.session;

      app.remove();
      const pressed = pressSpace();

      expect(session?.getState().status).toBe('stopped');
      expect(pressed.defaultPrevented).toBe(false);
      expect(app.session).toBeNull();
    });
  });

  it('shows the chord that plays on the instruments, and the scale again when it stops', async () => {
    const { app, audio } = await createRig();
    await click(circleKey(app, 'C major'));
    await addChord(app, 7, 'maj');
    // The builder still holds the chord it added; clear it so that only the playing chord lies over the scale.
    const builder = inside<CfChordBuilder>(app, 'cf-chord-builder');
    builder.root = null;
    await settled();
    const lit = (): number => allInside(inside(app, 'cf-keyboard'), '.key.tone, .key.root').length;
    const scaleKeys = lit();

    pressSpace();
    audio.run(0.3);
    await settled();
    expect(app.bus.highlights.shown()?.layer).toBe('playhead');
    expect(lit()).toBeLessThan(scaleKeys);

    pressSpace();
    await settled();
    expect(app.bus.highlights.shown()?.layer).toBe('scale');
    expect(lit()).toBe(scaleKeys);
  });

  describe('the chords on a staff', () => {
    /** The staff on each card, in order. */
    function staves(app: CfApp): HTMLElement[] {
      return allInside<HTMLElement>(inside(app, 'cf-sequencer'), '.card cf-staff-chord');
    }

    function headYs(staff: HTMLElement): number[] {
      return allInside(staff, '.head')
        .map((head) => Number(head.getAttribute('cy')))
        .sort((a, b) => b - a);
    }

    it('writes every chord on its card, on a grand staff, as the card names it', async () => {
      const { app } = await createRig();

      await addChord(app, 0, 'maj');
      await addChord(app, 9, 'min7');

      expect(staves(app)).toHaveLength(2);
      // C, E and G of octave 3, then A, C, E and G above it.
      expect(headYs(staves(app)[0] as HTMLElement)).toEqual([56, 52, 48]);
      expect(headYs(staves(app)[1] as HTMLElement)).toEqual([46, 42, 38, 34]);
      expect(staves(app).map((staff) => inside(staff, 'svg').getAttribute('aria-label'))).toEqual([
        'Notation of C maj',
        'Notation of A min7',
      ]);
      expect(allInside(staves(app)[0] as HTMLElement, '.staff-line')).toHaveLength(10);
    });

    it('writes the root as the key writes it: a flat in a key with flats, a sharp otherwise', async () => {
      const { app, cardNames } = await createRig();
      // The black key between A and B, and the major chord on it.
      await addChord(app, 10, 'maj');
      expect(cardNames()).toEqual(['A♯ maj']);
      // A sharp, C double sharp and E sharp: three signs.
      expect(allInside(staves(app)[0] as HTMLElement, '.accidental')).toHaveLength(3);
      expect(headYs(staves(app)[0] as HTMLElement)).toEqual([46, 42, 38]);

      await click(circleKey(app, 'F major'));

      expect(cardNames()).toEqual(['B♭ maj']);
      // B flat, D and F: one sign, and the heads one place higher than those of A sharp.
      expect(allInside(staves(app)[0] as HTMLElement, '.accidental')).toHaveLength(1);
      expect(headYs(staves(app)[0] as HTMLElement)).toEqual([44, 40, 36]);
    });

    it('follows the octave and the length that are set on the card', async () => {
      const { app } = await createRig();
      await addChord(app, 0, 'maj');
      const card = inside<HTMLElement>(inside(app, 'cf-sequencer'), '.card');

      await click(card.querySelector('[data-field="Octave"] .more') as Element);
      expect(headYs(staves(app)[0] as HTMLElement)).toEqual([42, 38, 34]);

      // From a half note down the ladder to an eighth: a filled head with a flag.
      for (const _ of [1, 2, 3, 4]) {
        await click(card.querySelector('[data-field="Length"] .less') as Element);
      }
      expect(allInside(staves(app)[0] as HTMLElement, '.flag')).toHaveLength(1);
      expect(allInside(staves(app)[0] as HTMLElement, '.head.hollow')).toHaveLength(0);
    });

    it('gives the staves of all cards one frame, which grows when a chord goes beyond it', async () => {
      const { app } = await createRig();
      await addChord(app, 0, 'maj');
      await addChord(app, 5, 'maj');
      const frames = (): (string | null)[] =>
        staves(app).map((staff) => inside(staff, 'svg').getAttribute('viewBox'));
      expect(frames()).toEqual(['0 8 104 66', '0 8 104 66']);

      // The second chord goes up two octaves: F5, A5 and C6.
      const second = allInside<HTMLElement>(inside(app, 'cf-sequencer'), '.card')[1] as HTMLElement;
      await click(second.querySelector('[data-field="Octave"] .more') as Element);
      await click(second.querySelector('[data-field="Octave"] .more') as Element);

      const [first, grown] = frames();
      expect(grown).toBe(first);
      expect(Number(grown?.split(' ')[1])).toBeLessThan(8);
    });

    it('stands four cards in a row on a full page, each with a staff across it that no card is lost in', async () => {
      const { app } = await createRig();
      (app.parentElement as HTMLElement).style.width = '900px';
      for (const root of [0, 5, 7, 9, 2]) {
        await addChord(app, root, 'maj');
      }

      const cards = allInside<HTMLElement>(inside(app, 'cf-sequencer'), '.card').map((card) =>
        card.getBoundingClientRect(),
      );
      const staff = (staves(app)[0] as HTMLElement).getBoundingClientRect();
      expect(new Set(cards.slice(0, 4).map((card) => Math.round(card.top))).size).toBe(1);
      expect(cards[4]?.top).toBeGreaterThan(cards[0]?.top ?? Number.NaN);
      expect(staff.width).toBeGreaterThan((cards[0]?.width ?? 0) * 0.85);
      expect(staff.width).toBeGreaterThan(staff.height);
      expect(staff.height).toBeLessThan(140);
    });
  });

  describe('tunings', () => {
    function controls(app: CfApp, instrument: string) {
      const box = inside<HTMLElement>(app, `.tuning[data-instrument="${instrument}"]`);
      return {
        select: box.querySelector('select') as HTMLSelectElement,
        field: () => box.querySelector<HTMLInputElement>('.custom'),
        button: (name: string) =>
          box.querySelector<HTMLButtonElement>(`.${name}`) as HTMLButtonElement,
        problem: () => box.querySelector('.problem')?.textContent ?? null,
      };
    }

    it('offers the tunings of the library and retunes the fretboard to the one chosen', async () => {
      const { app } = await createRig();
      const guitar = inside<CfFretboard>(app, 'cf-fretboard.guitar');
      const { select } = controls(app, 'guitar');

      expect(select.options).toHaveLength(17);
      expect(select.value).toBe('E2A2D3G3B3E4');

      await choose(select, 'D2A2D3G3B3E4');

      expect(guitar.tuning).toBe('D2A2D3G3B3E4');
      expect(inside(guitar, '.marker[data-string="0"][data-fret="0"]').textContent?.trim()).toBe(
        'D',
      );
    });

    it('opens a field with the tuning in use when "custom" is chosen, and uses what is typed there', async () => {
      const { app } = await createRig();
      const guitar = inside<CfFretboard>(app, 'cf-fretboard.guitar');
      const tuning = controls(app, 'guitar');

      await choose(tuning.select, 'custom');
      expect(tuning.field()?.value).toBe('E2A2D3G3B3E4');

      await typeInto(tuning.field() as HTMLInputElement, 'D2 A2 D3 F#3 A3 D4');
      await click(tuning.button('apply'));

      expect(guitar.tuning).toBe('D2 A2 D3 F#3 A3 D4');
      expect(tuning.select.value).toBe('custom');
      expect(tuning.field()?.value).toBe('D2 A2 D3 F#3 A3 D4');
    });

    it('keeps the tuning in use when a custom one cannot be read, says why, and lets it be put right (UI-08)', async () => {
      const { app } = await createRig();
      const guitar = inside<CfFretboard>(app, 'cf-fretboard.guitar');
      const tuning = controls(app, 'guitar');
      await choose(tuning.select, 'custom');

      await typeInto(tuning.field() as HTMLInputElement, 'E2 A2 nonsense');
      await click(tuning.button('apply'));

      expect(guitar.tuning).toBe('E2A2D3G3B3E4');
      expect(tuning.problem()).not.toBeNull();
      expect(tuning.select.value).toBe('custom');
      expect(tuning.field()?.value).toBe('E2 A2 nonsense');

      await typeInto(tuning.field() as HTMLInputElement, 'E2 A2 D3');
      (tuning.field() as HTMLInputElement).focus();
      await userEvent.keyboard('{Enter}');
      await settled();

      expect(guitar.tuning).toBe('E2 A2 D3');
      expect(tuning.problem()).toBeNull();
    });

    it('goes back to showing the tuning in use when the custom field is cancelled (UI-08)', async () => {
      const { app } = await createRig();
      const guitar = inside<CfFretboard>(app, 'cf-fretboard.guitar');
      const tuning = controls(app, 'guitar');
      await choose(tuning.select, 'D2A2D3G3B3E4');
      await choose(tuning.select, 'custom');
      await typeInto(tuning.field() as HTMLInputElement, 'whatever');

      await click(tuning.button('cancel'));

      expect(tuning.field()).toBeNull();
      expect(tuning.select.value).toBe('D2A2D3G3B3E4');
      expect(guitar.tuning).toBe('D2A2D3G3B3E4');
    });

    it('shows a custom tuning as custom, with its field, until a tuning of the menu is chosen', async () => {
      const { app } = await createRig();
      const tuning = controls(app, 'bass');
      await choose(tuning.select, 'custom');
      await typeInto(tuning.field() as HTMLInputElement, 'D1A1D2G2');
      await click(tuning.button('apply'));

      await click(tuning.button('cancel'));
      expect(tuning.select.value).toBe('custom');
      expect(tuning.field()?.value).toBe('D1A1D2G2');

      await choose(tuning.select, 'B0E1A1D2G2');
      expect(tuning.field()).toBeNull();
      expect(inside<CfFretboard>(app, 'cf-fretboard.bass').tuning).toBe('B0E1A1D2G2');
    });

    it('keeps a custom tuning when it is used again as the field shows it, untouched', async () => {
      const { app } = await createRig();
      const tuning = controls(app, 'bass');
      await choose(tuning.select, 'custom');
      await typeInto(tuning.field() as HTMLInputElement, 'D1A1D2G2');
      await click(tuning.button('apply'));
      await click(tuning.button('cancel'));

      await click(tuning.button('apply'));

      expect(tuning.problem()).toBeNull();
      expect(inside<CfFretboard>(app, 'cf-fretboard.bass').tuning).toBe('D1A1D2G2');
    });

    it('uses the custom tuning on Enter and on no other key', async () => {
      const { app } = await createRig();
      const guitar = inside<CfFretboard>(app, 'cf-fretboard.guitar');
      const tuning = controls(app, 'guitar');
      await choose(tuning.select, 'custom');
      await typeInto(tuning.field() as HTMLInputElement, 'E2 A2 D3');

      (tuning.field() as HTMLInputElement).focus();
      await userEvent.keyboard('{ArrowLeft}');
      await settled();

      expect(guitar.tuning).toBe('E2A2D3G3B3E4');
    });

    it('recognises a tuning of the menu that is typed by hand', async () => {
      const { app } = await createRig();
      const tuning = controls(app, 'guitar');
      await choose(tuning.select, 'custom');
      await typeInto(tuning.field() as HTMLInputElement, 'd2 a2 d3 g3 b3 e4');
      await click(tuning.button('apply'));

      await click(tuning.button('cancel'));

      expect(tuning.select.value).toBe('D2A2D3G3B3E4');
    });
  });

  describe('options', () => {
    it('switches the sound off and on', async () => {
      const { app, audio } = await createRig();
      const box = inside<HTMLInputElement>(app, '.use-sound');
      expect(box.checked).toBe(true);

      box.checked = false;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settled();
      expect(audio.engine.sound.state.get().enabled).toBe(false);

      await addChord(app, 0, 'maj');
      expect(audio.synth.setsMade).toBe(0);
    });

    it('changes the instrument, and credits the piano while it is chosen', async () => {
      const { app, audio } = await createRig();
      expect(allInside(app, '.credit')).toHaveLength(0);

      await choose(inside<HTMLSelectElement>(app, '.voice'), 'piano');
      await settled();

      expect(audio.engine.sound.state.get()).toMatchObject({ chosen: 'piano', sounding: 'piano' });
      expect(inside<HTMLElement>(app, '.credit').textContent).toContain('Alexander Holm');

      await choose(inside<HTMLSelectElement>(app, '.voice'), 'synth');
      expect(allInside(app, '.credit')).toHaveLength(0);
    });

    it('asks for MIDI only when its box is ticked, and then lists the devices', async () => {
      const { app, audio } = await createRig();
      audio.devices.plugIn('a', 'Synth A');
      audio.devices.plugIn('b', 'Synth B');
      const box = inside<HTMLInputElement>(app, '.use-midi');
      expect(audio.midiRequests()).toBe(0);
      expect(inside<HTMLSelectElement>(app, '.midi-output').disabled).toBe(true);

      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settled();
      await settled();

      expect(audio.midiRequests()).toBe(1);
      const outputs = inside<HTMLSelectElement>(app, '.midi-output');
      expect([...outputs.options].map((option) => option.textContent?.trim())).toEqual([
        'Synth A',
        'Synth B',
      ]);

      await choose(outputs, 'b');
      expect(audio.engine.midi.state.get()).toMatchObject({ status: 'on', portId: 'b' });

      box.checked = false;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settled();
      expect(audio.engine.midi.state.get()).toEqual({ status: 'off' });
    });

    it('says so when MIDI is on and no device is connected', async () => {
      const { app } = await createRig();
      const box = inside<HTMLInputElement>(app, '.use-midi');

      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settled();
      await settled();

      expect(inside<HTMLElement>(app, '.midi-note').textContent).toContain('No MIDI device');
    });

    async function tickMidi(app: CfApp): Promise<void> {
      const box = inside<HTMLInputElement>(app, '.use-midi');
      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settled();
      await settled();
    }

    it('says that the browser refused MIDI, with its reason, and unticks the box', async () => {
      const { app } = await createRig({ midi: 'refused' });

      await tickMidi(app);

      expect(inside<HTMLElement>(app, '.midi-note').textContent).toContain('Permission denied.');
      expect(inside<HTMLInputElement>(app, '.use-midi').checked).toBe(false);
    });

    it('says that it is asking the browser, and after a while that the browser is slow', async () => {
      const { app, audio } = await createRig({ midi: 'unanswered' });

      await tickMidi(app);
      expect(inside<HTMLElement>(app, '.midi-note').textContent).toContain('Asking the browser');
      expect(inside<HTMLInputElement>(app, '.use-midi').checked).toBe(true);

      audio.clock.advance(6);
      await settled();
      expect(inside<HTMLElement>(app, '.midi-note').textContent).toContain('taking long');
    });

    it('says so in a browser without MIDI', async () => {
      const { app, audio } = await createRig({ midi: 'unsupported' });

      await tickMidi(app);

      expect(inside<HTMLElement>(app, '.midi-note').textContent).toContain('no MIDI');
      expect(audio.midiRequests()).toBe(0);
    });

    it('says that the piano is being fetched, and keeps the synth playing meanwhile', async () => {
      const { app, audio } = await createRig({ piano: 'never arrives' });

      await choose(inside<HTMLSelectElement>(app, '.voice'), 'piano');
      await settled();

      expect(inside<HTMLElement>(app, '.voice-note').textContent).toContain('Fetching the piano');
      expect(audio.engine.sound.state.get().sounding).toBe('synth');
      expect(inside<HTMLSelectElement>(app, '.voice').value).toBe('piano');
    });

    it('says so when the piano could not be fetched', async () => {
      const { app } = await createRig({ piano: 'fails' });

      await choose(inside<HTMLSelectElement>(app, '.voice'), 'piano');
      await settled();
      await settled();

      expect(inside<HTMLElement>(app, '.voice-note').textContent).toContain('could not be fetched');
    });

    it('shows what is in use again after the browser has put old values into the controls (INT-09)', async () => {
      const { app } = await createRig();
      const sound = inside<HTMLInputElement>(app, '.use-sound');
      const midi = inside<HTMLInputElement>(app, '.use-midi');
      const tuning = inside<HTMLSelectElement>(app, '.tuning[data-instrument="guitar"] select');

      // What a browser does when it restores a page from its history: it sets the controls, and fires no event.
      sound.checked = false;
      midi.checked = true;
      tuning.value = 'D2A2D3G3B3E4';
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      await settled();

      expect(sound.checked).toBe(true);
      expect(midi.checked).toBe(false);
      expect(tuning.value).toBe('E2A2D3G3B3E4');
    });
  });

  describe('without an audio engine handed to it', () => {
    async function waitFor(condition: () => boolean): Promise<void> {
      for (let tries = 0; tries < 200 && !condition(); tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await settled();
    }

    it('fetches the real one itself, shows the page meanwhile, and starts no sound', async () => {
      const box = document.createElement('div');
      box.dataset.testBox = '';
      const app = document.createElement('cf-app');
      box.append(app);
      document.body.append(box);
      await settled();

      // The page is there before the audio library is.
      expect(allInside(app, 'cf-circle-of-fifths')).toHaveLength(1);
      expect(inside<HTMLButtonElement>(inside(app, 'cf-sequencer'), '.play').disabled).toBe(true);

      await waitFor(() => app.session !== null);

      expect(app.audio).not.toBeNull();
      expect(allInside(app, '.options')).toHaveLength(1);
      expect(app.audio?.midi.state.get()).toEqual({ status: 'off' });
      expect(inside<HTMLButtonElement>(inside(app, 'cf-sequencer'), '.play').disabled).toBe(false);
    });

    it('builds nothing when it is taken off the page before the engine has arrived', async () => {
      const box = document.createElement('div');
      box.dataset.testBox = '';
      const app = document.createElement('cf-app');
      box.append(app);
      document.body.append(box);

      box.remove();
      await new Promise((resolve) => setTimeout(resolve, 300));

      expect(app.session).toBeNull();
    });
  });

  it('draws the fretboard and its nut with the outline that was meant, in a font stack that ends in sans-serif (INT-08)', async () => {
    const { app } = await createRig();
    const guitar = inside(app, 'cf-fretboard.guitar');

    expect(getComputedStyle(inside(guitar, '.fret')).strokeWidth).toBe('1px');
    expect(getComputedStyle(inside(guitar, '.nut')).strokeWidth).toBe('1px');
    expect(getComputedStyle(inside(guitar, '.fret')).stroke).toBe('rgb(238, 238, 238)');
    expect(getComputedStyle(app).fontFamily.trim().endsWith('sans-serif')).toBe(true);
    expect(
      getComputedStyle(inside(guitar, '.marker text')).fontFamily.trim().endsWith('sans-serif'),
    ).toBe(true);
  });
});
