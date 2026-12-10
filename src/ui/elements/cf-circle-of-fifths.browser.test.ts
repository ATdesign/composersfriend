import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { formatKey } from '../../core/index.ts';
import type { CfCircleOfFifths, KeyChangeDetail, PentatonicChangeDetail } from '../index.ts';
import { sharedBus } from '../index.ts';
import {
  allInside,
  clearPage,
  click,
  freshBusName,
  heard,
  inside,
  mount,
  settled,
  stopAllHearing,
  the,
} from '../testing/mount.ts';

afterEach(() => {
  clearPage();
  stopAllHearing();
});

function keyButton(circle: Element, name: string): SVGElement {
  return inside(circle, `.key[data-key="${name}"]`);
}

function relationNotes(circle: Element): string[] {
  return allInside(circle, '.relation-note').map((note) => note.textContent ?? '');
}

describe('<cf-circle-of-fifths>', () => {
  it('draws the 24 keys, two staves and the row of note relationships, with no key chosen', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');

    expect(allInside(circle, '.key')).toHaveLength(24);
    expect(allInside(circle, '.key.major')).toHaveLength(12);
    expect(allInside(circle, '.staff-line')).toHaveLength(10);
    expect(allInside(circle, '.clef')).toHaveLength(2);
    expect(allInside(circle, '.sign')).toHaveLength(0);
    expect(allInside(circle, '.key.chosen')).toHaveLength(0);
    expect(relationNotes(circle)).toEqual(['', '', '', '', '', '', '', '']);
    expect(allInside(circle, '.relation-arrow')).toHaveLength(10);
  });

  it('writes the keys with the signs of music', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');

    expect(keyButton(circle, 'F# major').textContent?.trim()).toBe('F♯');
    expect(keyButton(circle, 'Bb minor').textContent?.trim()).toBe('B♭');
    expect(allInside(circle, 'text.count').map((count) => count.textContent)).toEqual([
      '1♯',
      '2♯',
      '3♯',
      '4♯',
      '5♯',
      '6♯♭',
      '5♭',
      '4♭',
      '3♭',
      '2♭',
      '1♭',
    ]);
  });

  it('chooses the key that is clicked: ring, signature on both staves, and the notes of its scale', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the<CfCircleOfFifths>('cf-circle-of-fifths');
    const changes = heard<KeyChangeDetail>('cf-key-change');

    await click(keyButton(circle, 'A major'));

    expect(allInside(circle, '.key.chosen').map((key) => key.dataset.key)).toEqual(['A major']);
    expect(keyButton(circle, 'A major').getAttribute('aria-pressed')).toBe('true');
    expect(getComputedStyle(inside(circle, '.key.chosen .chosen-ring')).opacity).toBe('1');
    expect(allInside(circle, '.staff.treble .sign')).toHaveLength(3);
    expect(allInside(circle, '.staff.bass .sign')).toHaveLength(3);
    expect(relationNotes(circle)).toEqual(['A', 'B', 'C♯', 'D', 'E', 'F♯', 'G♯', 'A']);
    expect(changes.map((change) => (change.key === null ? null : formatKey(change.key)))).toEqual([
      'A major',
    ]);
    expect(
      formatKey(
        circle.activeBus.key.get() ?? { tonic: { letter: 'C', alteration: 0 }, mode: 'major' },
      ),
    ).toBe('A major');
  });

  it('lets go of the key on a second click', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the<CfCircleOfFifths>('cf-circle-of-fifths');
    const changes = heard<KeyChangeDetail>('cf-key-change');

    await click(keyButton(circle, 'E minor'));
    await click(keyButton(circle, 'E minor'));

    expect(allInside(circle, '.key.chosen')).toHaveLength(0);
    expect(allInside(circle, '.sign')).toHaveLength(0);
    expect(circle.activeBus.key.get()).toBeNull();
    expect(changes.at(-1)).toEqual({ key: null });
  });

  it('moves from one key to another with one click', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');

    await click(keyButton(circle, 'G major'));
    await click(keyButton(circle, 'Bb minor'));

    expect(allInside(circle, '.key.chosen').map((key) => key.dataset.key)).toEqual(['Bb minor']);
    expect(allInside(circle, '.staff.treble .sign')).toHaveLength(5);
  });

  it('can be worked from the keyboard: Tab reaches a key, Enter chooses it', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');

    keyButton(circle, 'D major').focus();
    await userEvent.keyboard('{Enter}');
    await settled();

    expect(allInside(circle, '.key.chosen').map((key) => key.dataset.key)).toEqual(['D major']);
  });

  it('gets no ring from the browser around a key that is clicked', async () => {
    await mount('<cf-circle-of-fifths style="width: 596px"></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');
    const key = keyButton(circle, 'Ab major');

    await userEvent.click(key);
    await settled();

    // The click chose the key and left the focus on it, as a click does.
    expect(key.classList.contains('chosen')).toBe(true);
    expect(circle.shadowRoot?.activeElement).toBe(key);
    // A browser would ring it in the units of the drawing, five pixels to one here, over the keys beside it.
    expect(getComputedStyle(key).outlineStyle).toBe('none');
    expect(getComputedStyle(key.querySelector('.focus-ring') as Element).opacity).toBe('0');
    expect(getComputedStyle(key.querySelector('.chosen-ring') as Element).opacity).toBe('1');
  });

  it('shows the keyboard focus as a dashed ring of its own, on the key that has it and on no other', async () => {
    await mount('<cf-circle-of-fifths style="width: 596px"></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');

    await userEvent.tab();
    await settled();

    const focused = circle.shadowRoot?.activeElement as SVGElement;
    expect(focused.classList.contains('key')).toBe(true);
    expect(focused.matches(':focus-visible')).toBe(true);
    // No outline: it would be as heavy as the browser's ring.
    expect(getComputedStyle(focused).outlineStyle).toBe('none');
    const shown = allInside(circle, '.focus-ring').filter(
      (ring) => getComputedStyle(ring).opacity === '1',
    );
    expect(shown).toEqual([focused.querySelector('.focus-ring')]);
    // The ring lies where the ring of a chosen key lies, and is no wider than the gap to the next key.
    const ring = shown[0]?.getBoundingClientRect();
    const marker = focused.querySelector('.chosen-ring')?.getBoundingClientRect();
    expect(ring?.width).toBeLessThan((marker?.width ?? 0) + 4);
    // The focus chooses nothing.
    expect(allInside(circle, '.key.chosen')).toHaveLength(0);
  });

  it('shows the keyboard focus on the pentatonic switch in the same way', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');
    const button = inside(circle, '.pentatonic');

    // Into the circle with the keyboard, and on to the switch: the focus stays one of the keyboard.
    await userEvent.tab();
    (button as SVGElement).focus();
    await settled();

    expect(circle.shadowRoot?.activeElement).toBe(button);
    expect(getComputedStyle(button).outlineStyle).toBe('none');
    expect(getComputedStyle(button.querySelector('.focus-ring') as Element).opacity).toBe('1');
  });

  it('switches to the pentatonic scale and back with the button in the middle', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the<CfCircleOfFifths>('cf-circle-of-fifths');
    const changes = heard<PentatonicChangeDetail>('cf-pentatonic-change');
    await click(keyButton(circle, 'D major'));

    await click(inside(circle, '.pentatonic'));

    expect(inside(circle, '.pentatonic').classList.contains('chosen')).toBe(true);
    expect(relationNotes(circle)).toEqual(['D', 'E', 'F♯', '', 'A', 'B', '', 'D']);
    expect(circle.activeBus.scale.get()?.type.name).toBe('major pentatonic');

    await click(inside(circle, '.pentatonic'));
    expect(relationNotes(circle)).toEqual(['D', 'E', 'F♯', 'G', 'A', 'B', 'C♯', 'D']);
    expect(changes).toEqual([{ pentatonic: true }, { pentatonic: false }]);
  });

  it('keeps the signature of the key while the pentatonic scale is shown', async () => {
    await mount('<cf-circle-of-fifths></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');
    await click(keyButton(circle, 'A major'));

    await click(inside(circle, '.pentatonic'));

    expect(allInside(circle, '.staff.treble .sign')).toHaveLength(3);
  });

  it('starts with the key and the scale its attributes name, without a script', async () => {
    await mount('<cf-circle-of-fifths key="F# minor" pentatonic></cf-circle-of-fifths>');
    const circle = the('cf-circle-of-fifths');

    expect(allInside(circle, '.key.chosen').map((key) => key.dataset.key)).toEqual(['F# minor']);
    expect(relationNotes(circle)).toEqual(['F♯', '', 'A', 'B', 'C♯', '', 'E', 'F♯']);
    expect(inside(circle, '.pentatonic').getAttribute('aria-pressed')).toBe('true');
  });

  it('lights the scale of the chosen key on the instruments of its bus', async () => {
    const name = freshBusName();
    await mount(`
      <cf-circle-of-fifths bus="${name}"></cf-circle-of-fifths>
      <cf-keyboard bus="${name}" range="C4-C5"></cf-keyboard>`);

    await click(keyButton(the('cf-circle-of-fifths'), 'D major'));

    const lit = allInside(the('cf-keyboard'), '.key.tone, .key.root').map(
      (key) => key.dataset.pitch,
    );
    expect(lit).toEqual(['62', '64', '67', '69', '71', '61', '66']);
    expect(allInside(the('cf-keyboard'), '.key.root').map((key) => key.dataset.pitch)).toEqual([
      '62',
    ]);
    expect(
      formatKey(
        sharedBus(name).key.get() ?? { tonic: { letter: 'C', alteration: 0 }, mode: 'major' },
      ),
    ).toBe('D major');
  });

  it('follows a key that something else puts on the bus', async () => {
    const name = freshBusName();
    await mount(`
      <cf-circle-of-fifths id="one" bus="${name}"></cf-circle-of-fifths>
      <cf-circle-of-fifths id="two" bus="${name}"></cf-circle-of-fifths>`);

    await click(keyButton(the('#one'), 'Eb major'));

    expect(allInside(the('#two'), '.key.chosen').map((key) => key.dataset.key)).toEqual([
      'Eb major',
    ]);
    expect(allInside(the('#two'), '.staff.treble .sign')).toHaveLength(3);
  });

  it('leaves a second circle that is not on its bus alone', async () => {
    await mount(`
      <cf-circle-of-fifths id="one"></cf-circle-of-fifths>
      <cf-circle-of-fifths id="two"></cf-circle-of-fifths>`);

    await click(keyButton(the('#one'), 'G major'));

    expect(allInside(the('#two'), '.key.chosen')).toHaveLength(0);
    expect(allInside(the('#two'), '.sign')).toHaveLength(0);
  });

  it('takes the colour of what is chosen from a CSS variable', async () => {
    await mount(
      '<div style="--cf-accent: rgb(9, 8, 7)"><cf-circle-of-fifths key="C major"></cf-circle-of-fifths></div>',
    );

    expect(
      getComputedStyle(inside(the('cf-circle-of-fifths'), '.key.chosen .chosen-ring')).stroke,
    ).toBe('rgb(9, 8, 7)');
  });

  it('keeps the proportions of its drawing at any width', async () => {
    await mount('<div style="width: 300px"><cf-circle-of-fifths></cf-circle-of-fifths></div>');
    const box = the('cf-circle-of-fifths').getBoundingClientRect();

    expect(box.width).toBe(300);
    expect(box.height / box.width).toBeCloseTo(79.93 / 119.06, 2);
  });
});
