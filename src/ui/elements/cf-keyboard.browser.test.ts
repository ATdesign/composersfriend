import { afterEach, describe, expect, it } from 'vitest';
import { createInstrumentBus, highlightOfChord, parseKey } from '../../core/index.ts';
import type { CfKeyboard, PickDetail } from '../index.ts';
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

function keyOf(keyboard: Element, pitch: number): SVGElement {
  return inside(keyboard, `.key[data-pitch="${pitch}"]`);
}

describe('<cf-keyboard>', () => {
  it('draws every key of its range, alone on a page', async () => {
    await mount('<cf-keyboard range="C4-C5"></cf-keyboard>');
    const keyboard = the('cf-keyboard');

    expect(allInside(keyboard, '.key')).toHaveLength(13);
    expect(allInside(keyboard, '.key.white')).toHaveLength(8);
    expect(allInside(keyboard, '.key.black')).toHaveLength(5);
    expect(allInside(keyboard, '.octave').map((name) => name.textContent)).toEqual(['C4', 'C5']);
  });

  it('paints the black keys after the white ones, so that they lie on top', async () => {
    await mount('<cf-keyboard range="C4-E4"></cf-keyboard>');
    const colors = allInside(the('cf-keyboard'), '.key').map((key) =>
      key.classList.contains('black') ? 'black' : 'white',
    );

    expect(colors).toEqual(['white', 'white', 'white', 'black', 'black']);
  });

  it('says what is wrong with a range it cannot read, in place of the drawing', async () => {
    await mount('<cf-keyboard range="C5-C1"></cf-keyboard>');
    const keyboard = the('cf-keyboard');

    expect(inside<HTMLElement>(keyboard, '.problem').textContent).not.toBe('');
    expect(allInside(keyboard, 'svg')).toHaveLength(0);
  });

  it('draws again when its range changes', async () => {
    await mount('<cf-keyboard range="C4-C5"></cf-keyboard>');
    const keyboard = the<CfKeyboard>('cf-keyboard');

    keyboard.range = 'C2-C6';
    await settled();

    expect(allInside(keyboard, '.key')).toHaveLength(49);
  });

  it('marks the notes the bus shows, the root apart from the other tones', async () => {
    const bus = createInstrumentBus();
    await mount('<cf-keyboard range="C4-C5"></cf-keyboard>');
    const keyboard = the<CfKeyboard>('cf-keyboard');
    keyboard.bus = bus;

    bus.highlights.set('builder', highlightOfChord(0, 'maj'));
    await settled();

    expect(keyOf(keyboard, 60).classList.contains('root')).toBe(true);
    expect(keyOf(keyboard, 72).classList.contains('root')).toBe(true);
    expect(keyOf(keyboard, 64).classList.contains('tone')).toBe(true);
    expect(keyOf(keyboard, 67).classList.contains('tone')).toBe(true);
    expect(keyOf(keyboard, 62).classList.contains('tone')).toBe(false);
    expect(getComputedStyle(inside(keyboard, '.key[data-pitch="62"] .marker')).opacity).toBe('0');
    expect(getComputedStyle(inside(keyboard, '.key[data-pitch="64"] .marker')).opacity).toBe('1');
  });

  it('shows notes given in its highlight attribute, for a page without other widgets', async () => {
    await mount('<cf-keyboard range="C4-C5" highlight="D F# A"></cf-keyboard>');
    const keyboard = the('cf-keyboard');

    expect(keyOf(keyboard, 62).classList.contains('root')).toBe(true);
    expect(keyOf(keyboard, 66).classList.contains('tone')).toBe(true);
    expect(keyOf(keyboard, 69).classList.contains('tone')).toBe(true);
    expect(keyOf(keyboard, 60).classList.contains('tone')).toBe(false);
  });

  it('picks the note of a clicked key and lets go of it on the second click', async () => {
    await mount('<cf-keyboard range="C4-C5"></cf-keyboard>');
    const keyboard = the('cf-keyboard');
    const picks = heard<PickDetail>('cf-pick');

    await click(keyOf(keyboard, 64));
    expect(keyOf(keyboard, 64).classList.contains('picked')).toBe(true);

    await click(keyOf(keyboard, 64));
    expect(keyOf(keyboard, 64).classList.contains('picked')).toBe(false);
    expect(picks).toEqual([
      { pitch: 64, picked: true },
      { pitch: 64, picked: false },
    ]);
  });

  it('shows a pick on every instrument of the same bus', async () => {
    const name = freshBusName();
    await mount(`
      <cf-keyboard id="one" bus="${name}" range="C4-C5"></cf-keyboard>
      <cf-keyboard id="two" bus="${name}" range="C3-C5"></cf-keyboard>
      <cf-fretboard bus="${name}"></cf-fretboard>`);

    await click(keyOf(the('#one'), 64));

    expect(keyOf(the('#two'), 64).classList.contains('picked')).toBe(true);
    expect(allInside(the('cf-fretboard'), '.marker.picked').length).toBeGreaterThan(0);
    expect(sharedBus(name).picks.get().has(64)).toBe(true);
  });

  it('leaves a second keyboard that is not on its bus alone (UI-15)', async () => {
    await mount(`
      <cf-keyboard id="one" range="C4-C5"></cf-keyboard>
      <cf-keyboard id="two" range="C4-C5"></cf-keyboard>`);

    await click(keyOf(the('#one'), 60));
    await click(keyOf(the('#two'), 62));

    expect(allInside(the('#one'), '.picked').map((key) => key.dataset.pitch)).toEqual(['60']);
    expect(allInside(the('#two'), '.picked').map((key) => key.dataset.pitch)).toEqual(['62']);
  });

  it('moves to another bus when its bus property changes, and no longer follows the old one', async () => {
    const first = createInstrumentBus();
    const second = createInstrumentBus();
    await mount('<cf-keyboard range="C4-C5"></cf-keyboard>');
    const keyboard = the<CfKeyboard>('cf-keyboard');
    keyboard.bus = first;
    await settled();

    keyboard.bus = second;
    await settled();
    first.picks.toggle(60);
    second.picks.toggle(62);
    await settled();

    expect(allInside(keyboard, '.picked').map((key) => key.dataset.pitch)).toEqual(['62']);
  });

  it('stops listening to its bus when it is taken off the page', async () => {
    const bus = createInstrumentBus();
    const box = await mount('<cf-keyboard range="C4-C5"></cf-keyboard>');
    const keyboard = the<CfKeyboard>('cf-keyboard');
    keyboard.bus = bus;
    await settled();
    let redraws = 0;
    const requestUpdate = keyboard.requestUpdate.bind(keyboard);
    keyboard.requestUpdate = (...args) => {
      redraws += 1;
      requestUpdate(...args);
    };

    box.remove();
    bus.key.set(parseKey('D major'));
    bus.picks.toggle(60);

    expect(redraws).toBe(0);
  });

  it('fills the width it is given and is exactly as high as its drawing (UI-17)', async () => {
    await mount(`
      <div style="width: 500px"><cf-keyboard id="narrow" range="C2-C6"></cf-keyboard></div>
      <div style="width: 50%"><cf-keyboard id="half" range="C2-C6"></cf-keyboard></div>`);

    const narrow = the('#narrow').getBoundingClientRect();
    expect(narrow.width).toBe(500);
    expect(narrow.height).toBeCloseTo((500 * 141) / 727, 0);

    const half = the('#half').getBoundingClientRect();
    expect(half.width).toBeGreaterThan(100);
    expect(half.height / half.width).toBeCloseTo(141 / 727, 2);
  });

  it('is drawn right when it is first shown inside a hidden parent (UI-17)', async () => {
    const box = await mount(
      '<div id="hidden" style="display: none; width: 400px"><cf-keyboard range="C4-C5"></cf-keyboard></div>',
    );
    expect(the('cf-keyboard').getBoundingClientRect().width).toBe(0);

    the('#hidden', box).style.display = 'block';

    const shown = the('cf-keyboard').getBoundingClientRect();
    expect(shown.width).toBe(400);
    expect(shown.height).toBeGreaterThan(50);
  });

  it('takes its colours from CSS variables set on any ancestor', async () => {
    await mount(`
      <div style="--cf-root: rgb(1, 2, 3); --cf-white-key: rgb(4, 5, 6)">
        <cf-keyboard range="C4-C5" highlight="C E G"></cf-keyboard>
      </div>`);
    const keyboard = the('cf-keyboard');

    expect(getComputedStyle(inside(keyboard, '.key[data-pitch="60"] .marker')).fill).toBe(
      'rgb(1, 2, 3)',
    );
    expect(getComputedStyle(inside(keyboard, '.key[data-pitch="62"] .body')).fill).toBe(
      'rgb(4, 5, 6)',
    );
  });
});
