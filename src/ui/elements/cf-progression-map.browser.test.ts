import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { chordKind, parseSequenceText } from '../../core/index.ts';
import type { ChordPickDetail } from '../index.ts';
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

/** The texts of the boxes by degree; the tonic stands in two boxes. */
function boxTexts(map: Element): string[] {
  return allInside(map, '.box')
    .sort((a, b) => Number(a.dataset.degree) - Number(b.dataset.degree))
    .map((box) => `${box.dataset.degree}:${box.textContent?.trim()}`);
}

describe('<cf-progression-map>', () => {
  it('shows the degrees of a major key as numerals while no key is chosen, and nothing to click', async () => {
    await mount('<cf-progression-map></cf-progression-map>');
    const map = the('cf-progression-map');

    expect(boxTexts(map)).toEqual(['1:I', '1:I', '2:ii', '3:iii', '4:IV', '5:V', '6:vi', '7:vii°']);
    expect(allInside(map, '.box[role="button"]')).toHaveLength(0);
    expect(allInside(map, '.box.home')).toHaveLength(1);
    expect(inside(map, '.caption').textContent).toBe('To any chord');
  });

  it('draws every arrow with its head, the weak ones dashed and the strong ones heavy', async () => {
    await mount('<cf-progression-map></cf-progression-map>');
    const map = the('cf-progression-map');

    expect(allInside(map, '.line')).toHaveLength(15);
    expect(allInside(map, '.head')).toHaveLength(15);
    expect(getComputedStyle(inside(map, '.line.weak')).strokeDasharray).not.toBe('none');
    expect(getComputedStyle(inside(map, '.line.plain')).strokeDasharray).toBe('none');
    expect(getComputedStyle(inside(map, '.line.strong')).strokeWidth).toBe('3px');
  });

  it('shows the chords of the key it is given from the first drawing on (UI-16)', async () => {
    await mount('<cf-progression-map key="D major"></cf-progression-map>');

    expect(boxTexts(the('cf-progression-map'))).toEqual([
      '1:D maj',
      '1:D maj',
      '2:E min',
      '3:F♯ min',
      '4:G maj',
      '5:A maj',
      '6:B min',
      '7:C♯ dim',
    ]);
  });

  it('writes the chords as their key writes them: flats in a flat key (THY-03)', async () => {
    await mount('<cf-progression-map key="F major"></cf-progression-map>');

    expect(boxTexts(the('cf-progression-map'))).toContain('4:B♭ maj');
  });

  it('uses the other chart for a minor key, which has a box more', async () => {
    await mount('<cf-progression-map key="A minor"></cf-progression-map>');
    const map = the('cf-progression-map');

    expect(boxTexts(map)).toEqual([
      '1:A min',
      '1:A min',
      '2:B dim',
      '3:C maj',
      '4:D min',
      '5:E min',
      '6:F maj',
      '7:G maj',
      '7:G maj',
    ]);
    expect(allInside(map, '.line')).toHaveLength(16);
    expect(inside(map, 'svg').getAttribute('viewBox')).toBe('0 0 745 304.4');
  });

  it('announces the chord of a clicked box in a form the sequencer reads', async () => {
    await mount('<cf-progression-map key="Bb major"></cf-progression-map>');
    const map = the('cf-progression-map');
    const picks = heard<ChordPickDetail>('cf-chord-pick');

    await click(inside(map, '.box[data-degree="4"]'));

    expect(picks).toEqual([
      { root: { letter: 'E', alteration: -1 }, quality: 'maj', text: 'Eb maj' },
    ]);
    const read = parseSequenceText(`${picks[0]?.text} 1/2 3`, chordKind);
    expect(read.issues).toEqual([]);
    expect(read.drafts[0]?.payload).toEqual({ root: 3, quality: 'maj', octave: 3 });
  });

  it('can be worked from the keyboard', async () => {
    await mount('<cf-progression-map key="C major"></cf-progression-map>');
    const picks = heard<ChordPickDetail>('cf-chord-pick');

    inside<SVGElement>(the('cf-progression-map'), '.box[data-degree="5"]').focus();
    await userEvent.keyboard(' ');
    await settled();

    expect(picks.map((pick) => pick.text)).toEqual(['G maj']);
  });

  it('follows the key of its bus, whatever its place on the page is called (UI-04)', async () => {
    const name = freshBusName();
    await mount(`
      <cf-circle-of-fifths bus="${name}"></cf-circle-of-fifths>
      <section class="anything"><cf-progression-map id="first" bus="${name}"></cf-progression-map></section>
      <aside><cf-progression-map id="second" bus="${name}"></cf-progression-map></aside>`);

    await click(inside(the('cf-circle-of-fifths'), '.key[data-key="E minor"]'));

    expect(boxTexts(the('#first'))).toContain('3:G maj');
    expect(boxTexts(the('#second'))).toEqual(boxTexts(the('#first')));
  });

  it('shows two keys in two maps that share no bus', async () => {
    await mount(`
      <cf-progression-map id="one" key="C major"></cf-progression-map>
      <cf-progression-map id="two" key="C minor"></cf-progression-map>`);

    expect(boxTexts(the('#one'))).toContain('3:E min');
    expect(boxTexts(the('#two'))).toContain('3:E♭ maj');
  });

  it('goes back to the numerals when the key is let go', async () => {
    const name = freshBusName();
    await mount(`
      <cf-circle-of-fifths bus="${name}" key="G major"></cf-circle-of-fifths>
      <cf-progression-map bus="${name}"></cf-progression-map>`);
    expect(boxTexts(the('cf-progression-map'))).toContain('5:D maj');

    await click(inside(the('cf-circle-of-fifths'), '.key[data-key="G major"]'));

    expect(boxTexts(the('cf-progression-map'))).toContain('5:V');
  });
});
