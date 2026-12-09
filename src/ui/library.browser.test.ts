/**
 * The library as a page meets it: tags that are registered once, buses found
 * by name, and elements that find each other without a script.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { createInstrumentBus } from '../core/index.ts';
import {
  CfChordBuilder,
  CfCircleOfFifths,
  CfFretboard,
  CfKeyboard,
  CfProgressionMap,
  defineElements,
  sharedBus,
} from './index.ts';
import { allInside, clearPage, click, freshBusName, inside, mount, the } from './testing/mount.ts';

afterEach(clearPage);

describe('the elements of the library', () => {
  it('are registered under their tags when the library is loaded', () => {
    expect(customElements.get('cf-keyboard')).toBe(CfKeyboard);
    expect(customElements.get('cf-fretboard')).toBe(CfFretboard);
    expect(customElements.get('cf-circle-of-fifths')).toBe(CfCircleOfFifths);
    expect(customElements.get('cf-progression-map')).toBe(CfProgressionMap);
    expect(customElements.get('cf-chord-builder')).toBe(CfChordBuilder);
  });

  it('stay registered as they are when the library is loaded a second time', () => {
    expect(() => defineElements()).not.toThrow();
    expect(customElements.get('cf-keyboard')).toBe(CfKeyboard);
  });

  it('draw nothing outside their own shadow root: no ids or classes leak onto the page', async () => {
    const box = await mount(
      '<cf-circle-of-fifths></cf-circle-of-fifths><cf-fretboard></cf-fretboard>',
    );

    expect(box.querySelectorAll('svg')).toHaveLength(0);
    expect(box.querySelectorAll('[id]')).toHaveLength(0);
  });
});

describe('sharedBus', () => {
  it('gives the same bus for the same name and another for another name', () => {
    const name = freshBusName();

    expect(sharedBus(name)).toBe(sharedBus(name));
    expect(sharedBus(name)).not.toBe(sharedBus(freshBusName()));
  });

  it('connects every element that carries its name, with no script on the page', async () => {
    const name = freshBusName();
    await mount(`
      <cf-circle-of-fifths bus="${name}"></cf-circle-of-fifths>
      <cf-progression-map bus="${name}"></cf-progression-map>
      <cf-chord-builder bus="${name}"></cf-chord-builder>
      <cf-keyboard bus="${name}" range="C4-B4"></cf-keyboard>
      <cf-fretboard bus="${name}" frets="5"></cf-fretboard>`);

    await click(inside(the('cf-circle-of-fifths'), '.key[data-key="Ab major"]'));

    expect(inside(the('cf-progression-map'), '.box[data-degree="4"]').textContent?.trim()).toBe(
      'D♭ maj',
    );
    expect(inside(the('cf-chord-builder'), '.root[data-root="1"]').textContent?.trim()).toBe('D♭');
    expect(allInside(the('cf-keyboard'), '.key.root').map((key) => key.dataset.pitch)).toEqual([
      '68',
    ]);
    expect(
      inside(the('cf-fretboard'), '.marker[data-string="0"][data-fret="4"]').textContent?.trim(),
    ).toBe('A♭');
    expect(
      inside(the('cf-fretboard'), '.marker[data-string="0"][data-fret="4"]').classList.contains(
        'root',
      ),
    ).toBe(true);
  });

  it('is left for a bus of the page’s own when one is assigned', async () => {
    const name = freshBusName();
    const own = createInstrumentBus();
    await mount(`<cf-keyboard bus="${name}" range="C4-B4"></cf-keyboard>`);
    const keyboard = the<CfKeyboard>('cf-keyboard');
    expect(keyboard.activeBus).toBe(sharedBus(name));

    keyboard.bus = own;

    expect(keyboard.activeBus).toBe(own);
  });

  it('gives an element without a bus one of its own, which stays the same one', async () => {
    await mount('<cf-keyboard id="one"></cf-keyboard><cf-keyboard id="two"></cf-keyboard>');
    const one = the<CfKeyboard>('#one');
    const two = the<CfKeyboard>('#two');

    expect(one.activeBus).toBe(one.activeBus);
    expect(one.activeBus).not.toBe(two.activeBus);
  });
});
