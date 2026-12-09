import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import {
  CHORD_QUALITY_IDS,
  chordKind,
  createInstrumentBus,
  parseKey,
  parseSequenceText,
} from '../../core/index.ts';
import type { CfChordBuilder, ChordAddDetail, ChordChangeDetail } from '../index.ts';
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

function rootButton(builder: Element, pitchClass: number): SVGElement {
  return inside(builder, `.root[data-root="${pitchClass}"]`);
}

function qualityButton(builder: Element, quality: string): SVGElement {
  return inside(builder, `.quality[data-quality="${quality}"]`);
}

describe('<cf-chord-builder>', () => {
  it('has a button for each of the twelve notes and for every chord type of the library (UI-19)', async () => {
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the('cf-chord-builder');

    expect(allInside(builder, '.root')).toHaveLength(12);
    expect(allInside(builder, '.quality').map((button) => button.dataset.quality)).toEqual([
      ...CHORD_QUALITY_IDS,
    ]);
    expect(allInside(builder, '.quality').map((button) => button.textContent?.trim())).toEqual([
      ...CHORD_QUALITY_IDS,
    ]);
    expect(allInside(builder, '.chosen')).toHaveLength(0);
  });

  it('sets the root and the chord type that are clicked, and clears one on a second click', async () => {
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');
    const changes = heard<ChordChangeDetail>('cf-chord-change');

    await click(rootButton(builder, 9));
    await click(qualityButton(builder, 'min7'));
    expect([builder.root, builder.quality]).toEqual([9, 'min7']);
    expect(
      allInside(builder, '.chosen').map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Root A', 'Chord type min7']);

    await click(rootButton(builder, 9));
    expect([builder.root, builder.quality]).toEqual([null, 'min7']);
    expect(changes).toEqual([
      { root: 9, quality: null },
      { root: 9, quality: 'min7' },
      { root: null, quality: 'min7' },
    ]);
  });

  it('keeps one root and one chord type: choosing another replaces the one before', async () => {
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');

    await click(rootButton(builder, 0));
    await click(rootButton(builder, 4));
    await click(qualityButton(builder, 'maj'));
    await click(qualityButton(builder, 'dim'));

    expect([builder.root, builder.quality]).toEqual([4, 'dim']);
    expect(allInside(builder, '.chosen')).toHaveLength(2);
  });

  it('shows the chord on the instruments of its bus while both parts are set', async () => {
    const name = freshBusName();
    await mount(`
      <cf-chord-builder bus="${name}"></cf-chord-builder>
      <cf-keyboard bus="${name}" range="C4-B4"></cf-keyboard>`);
    const builder = the('cf-chord-builder');
    const lit = (): (string | undefined)[] =>
      allInside(the('cf-keyboard'), '.key.tone, .key.root').map((key) => key.dataset.pitch);

    await click(rootButton(builder, 2));
    expect(lit()).toEqual([]);

    await click(qualityButton(builder, 'min'));
    expect(lit()).toEqual(['62', '65', '69']);
    expect(allInside(the('cf-keyboard'), '.key.root').map((key) => key.dataset.pitch)).toEqual([
      '62',
    ]);

    await click(qualityButton(builder, 'min'));
    expect(lit()).toEqual([]);
  });

  it('lies over the scale of the key, which comes back when the chord is cleared', async () => {
    const name = freshBusName();
    await mount(`
      <cf-circle-of-fifths bus="${name}" key="C major"></cf-circle-of-fifths>
      <cf-chord-builder bus="${name}" root="G" quality="dom7"></cf-chord-builder>`);
    const bus = sharedBus(name);

    expect(bus.highlights.shown()?.layer).toBe('builder');
    expect(bus.display.get().highlight?.pitchClasses).toEqual([7, 11, 2, 5]);

    await click(rootButton(the('cf-chord-builder'), 7));

    expect(bus.highlights.shown()?.layer).toBe('scale');
  });

  it('announces the chord to add, written as the key on the bus writes it, in a form the sequencer reads', async () => {
    const bus = createInstrumentBus();
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');
    builder.bus = bus;
    bus.key.set(parseKey('F major'));
    const added = heard<ChordAddDetail>('cf-chord-add');

    await click(rootButton(builder, 10));
    await click(qualityButton(builder, 'maj7'));
    await click(inside(builder, '.add'));

    expect(added).toEqual([{ root: 10, quality: 'maj7', text: 'Bb maj7' }]);
    expect(rootButton(builder, 10).textContent?.trim()).toBe('B♭');
    expect(parseSequenceText(`${added[0]?.text} 1/4 3`, chordKind).issues).toEqual([]);
  });

  it('adds nothing while a part of the chord is missing, and shows the button as idle', async () => {
    await mount('<cf-chord-builder root="C"></cf-chord-builder>');
    const builder = the('cf-chord-builder');
    const added = heard<ChordAddDetail>('cf-chord-add');

    await click(inside(builder, '.add'));

    expect(added).toEqual([]);
    expect(inside(builder, '.add').classList.contains('idle')).toBe(true);
    expect(inside(builder, '.add').getAttribute('aria-disabled')).toBe('true');
  });

  it('takes a root and a chord type from its attributes, by name', async () => {
    await mount('<cf-chord-builder root="F#" quality="sus4"></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');

    expect([builder.root, builder.quality]).toEqual([6, 'sus4']);
    expect(allInside(builder, '.chosen')).toHaveLength(2);
    expect(inside(builder, '.add').classList.contains('idle')).toBe(false);
  });

  it('shows what a page sets on it, as when a chord of a sequence is selected', async () => {
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');
    const changes = heard<ChordChangeDetail>('cf-chord-change');

    builder.root = 5;
    builder.quality = 'maj9';
    await settled();

    expect(rootButton(builder, 5).classList.contains('chosen')).toBe(true);
    expect(qualityButton(builder, 'maj9').classList.contains('chosen')).toBe(true);
    // Only what the user does is announced; what the page sets, the page knows.
    expect(changes).toEqual([]);
  });

  it('takes its chord off the instruments when it is taken off the page', async () => {
    const name = freshBusName();
    const box = await mount(
      `<cf-chord-builder bus="${name}" root="C" quality="maj"></cf-chord-builder>`,
    );
    expect(sharedBus(name).highlights.get('builder')).not.toBeNull();

    box.remove();

    expect(sharedBus(name).highlights.get('builder')).toBeNull();
  });

  it('shows its chord again when it is put back on the page', async () => {
    const name = freshBusName();
    const box = await mount(
      `<cf-chord-builder bus="${name}" root="C" quality="maj"></cf-chord-builder>`,
    );
    const builder = the('cf-chord-builder');

    box.remove();
    document.body.append(box);
    await settled();

    expect(sharedBus(name).highlights.get('builder')?.pitchClasses).toEqual([0, 4, 7]);
    expect(builder.isConnected).toBe(true);
  });

  it('takes its chord along when it is moved to another bus', async () => {
    const first = createInstrumentBus();
    const second = createInstrumentBus();
    await mount('<cf-chord-builder root="D" quality="min"></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');
    builder.bus = first;
    await settled();
    expect(first.highlights.get('builder')).not.toBeNull();

    builder.bus = second;
    await settled();

    expect(first.highlights.get('builder')).toBeNull();
    expect(second.highlights.get('builder')?.root).toBe(2);
  });

  it('reads a root or a chord type it does not know as none', async () => {
    await mount('<cf-chord-builder root="X" quality="major-ish"></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');

    expect([builder.root, builder.quality]).toEqual([null, null]);

    builder.setAttribute('root', 'Eb');
    builder.removeAttribute('quality');
    await settled();
    expect([builder.root, builder.quality]).toEqual([3, null]);

    builder.removeAttribute('root');
    await settled();
    expect(builder.root).toBeNull();
  });

  it('ignores a root that is not one of the twelve notes when a page sets it', async () => {
    await mount('<cf-chord-builder quality="maj"></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');

    builder.root = 12;
    await settled();

    expect(builder.activeBus.highlights.get('builder')).toBeNull();
    expect(inside(builder, '.add').classList.contains('idle')).toBe(true);
  });

  it('rings a button that was reached with the keyboard, and none that was clicked', async () => {
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the('cf-chord-builder');
    const clicked = rootButton(builder, 7);

    await userEvent.click(clicked);
    await settled();
    expect(builder.shadowRoot?.activeElement).toBe(clicked);
    expect(getComputedStyle(clicked).outlineStyle).toBe('none');

    await userEvent.tab();
    await settled();
    const reached = builder.shadowRoot?.activeElement as Element;
    expect(reached).not.toBe(clicked);
    expect(getComputedStyle(reached).outlineStyle).toBe('solid');
  });

  it('can be worked from the keyboard, and other keys do nothing', async () => {
    await mount('<cf-chord-builder></cf-chord-builder>');
    const builder = the<CfChordBuilder>('cf-chord-builder');

    rootButton(builder, 7).focus();
    await userEvent.keyboard('x');
    await settled();
    expect(builder.root).toBeNull();

    await userEvent.keyboard('{Enter}');
    qualityButton(builder, 'dom7').focus();
    await userEvent.keyboard(' ');
    await settled();
    expect([builder.root, builder.quality]).toEqual([7, 'dom7']);
  });

  it('leaves a second builder on another bus alone', async () => {
    await mount(`
      <cf-chord-builder id="one"></cf-chord-builder>
      <cf-chord-builder id="two"></cf-chord-builder>`);

    await click(rootButton(the('#one'), 3));

    expect(allInside(the('#two'), '.chosen')).toHaveLength(0);
  });
});
