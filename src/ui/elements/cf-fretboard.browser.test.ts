import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import { createInstrumentBus, parseKey } from '../../core/index.ts';
import type { CfFretboard, RangeDetail } from '../index.ts';
import {
  allInside,
  clearPage,
  click,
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

function markerAt(fretboard: Element, string: number, fret: number): SVGElement {
  return inside(fretboard, `.marker[data-string="${string}"][data-fret="${fret}"]`);
}

/** The frets, lowest first, at which a string has a marker that is shown at full strength. */
function strongFrets(fretboard: Element, string: number): number[] {
  return allInside(fretboard, `.marker[data-string="${string}"]`)
    .filter((marker) => getComputedStyle(marker).opacity === '1')
    .map((marker) => Number(marker.dataset.fret));
}

describe('<cf-fretboard>', () => {
  it('draws a guitar in standard tuning with twenty frets when it is given nothing', async () => {
    await mount('<cf-fretboard></cf-fretboard>');
    const fretboard = the('cf-fretboard');

    expect(allInside(fretboard, '.string')).toHaveLength(6);
    expect(allInside(fretboard, '.fret')).toHaveLength(20);
    expect(allInside(fretboard, '.nut')).toHaveLength(1);
    expect(allInside(fretboard, '.marker')).toHaveLength(6 * 21);
    expect(allInside(fretboard, '.inlay')).toHaveLength(9);
  });

  it('draws the tuning and the number of frets it is given', async () => {
    await mount('<cf-fretboard tuning="E1A1D2G2" frets="16" variant="bass"></cf-fretboard>');
    const fretboard = the('cf-fretboard');

    expect(allInside(fretboard, '.string')).toHaveLength(4);
    expect(allInside(fretboard, '.fret')).toHaveLength(16);
    expect(markerAt(fretboard, 0, 0).textContent?.trim()).toBe('E');
    expect(markerAt(fretboard, 3, 2).textContent?.trim()).toBe('A');
  });

  it('says what is wrong with a tuning it cannot read, or a number of frets it cannot draw', async () => {
    await mount(`
      <cf-fretboard id="tuning" tuning="E2 A2 nonsense"></cf-fretboard>
      <cf-fretboard id="frets" frets="0"></cf-fretboard>`);

    expect(inside<HTMLElement>(the('#tuning'), '.problem').textContent).not.toBe('');
    expect(inside<HTMLElement>(the('#frets'), '.problem').textContent).toContain('frets');
  });

  it('draws the three low strings of a guitar as wound and the three high ones as plain (UI-21)', async () => {
    await mount('<cf-fretboard></cf-fretboard>');
    const strings = allInside(the('cf-fretboard'), '.string');

    expect(strings.map((string) => string.classList.contains('wound'))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(getComputedStyle(strings[2] as Element).strokeDasharray).not.toBe('none');
    expect(getComputedStyle(strings[3] as Element).strokeDasharray).toBe('none');
  });

  it('draws a shadow under every string, in a colour of its own (UI-07)', async () => {
    await mount('<cf-fretboard></cf-fretboard>');
    const fretboard = the('cf-fretboard');
    const shadows = allInside(fretboard, '.shadow');

    expect(shadows).toHaveLength(6);
    const shadow = getComputedStyle(shadows[0] as Element);
    expect(shadow.stroke).toBe('rgb(45, 19, 12)');
    expect(shadow.stroke).not.toBe(getComputedStyle(inside(fretboard, '.string')).stroke);
    expect(Number.parseFloat(shadow.strokeWidth)).toBeGreaterThan(0);
  });

  it('writes the notes as the key on the bus writes them, also after a retune', async () => {
    const bus = createInstrumentBus();
    await mount('<cf-fretboard></cf-fretboard>');
    const fretboard = the<CfFretboard>('cf-fretboard');
    fretboard.bus = bus;

    bus.key.set(parseKey('F major'));
    await settled();
    expect(markerAt(fretboard, 0, 6).textContent?.trim()).toBe('B♭');

    fretboard.tuning = 'D2A2D3G3B3E4';
    await settled();
    expect(markerAt(fretboard, 0, 8).textContent?.trim()).toBe('B♭');
    expect(markerAt(fretboard, 0, 0).textContent?.trim()).toBe('D');
  });

  it('keeps a picked note picked through a retune, wherever the note lies now', async () => {
    await mount('<cf-fretboard></cf-fretboard>');
    const fretboard = the<CfFretboard>('cf-fretboard');

    await click(markerAt(fretboard, 0, 3));
    expect(markerAt(fretboard, 0, 3).classList.contains('picked')).toBe(true);

    fretboard.tuning = 'D2A2D3G3B3E4';
    await settled();

    // G2 was the third fret of the low E string; on a string tuned down to D it is the fifth.
    expect(markerAt(fretboard, 0, 5).classList.contains('picked')).toBe(true);
    expect(markerAt(fretboard, 0, 3).classList.contains('picked')).toBe(false);
  });

  it('picks a note at every place where it lies on the board', async () => {
    await mount('<cf-fretboard></cf-fretboard>');
    const fretboard = the('cf-fretboard');

    await click(markerAt(fretboard, 0, 5));

    // A2 is the fifth fret of the low E string and the open A string.
    expect(markerAt(fretboard, 1, 0).classList.contains('picked')).toBe(true);
    expect(allInside(fretboard, '.marker.picked')).toHaveLength(2);
  });

  describe('the stretch of frets', () => {
    it('covers the whole neck until it is told otherwise', async () => {
      await mount('<cf-fretboard highlight="E"></cf-fretboard>');

      expect(strongFrets(the('cf-fretboard'), 0)).toEqual([0, 12]);
    });

    it('fades the notes outside the stretch it is given', async () => {
      await mount('<cf-fretboard highlight="E G B" from-fret="5" to-fret="9"></cf-fretboard>');
      const fretboard = the('cf-fretboard');

      expect(strongFrets(fretboard, 0)).toEqual([7]);
      expect(getComputedStyle(markerAt(fretboard, 0, 3)).opacity).toBe('0.25');
      expect(getComputedStyle(markerAt(fretboard, 0, 4)).opacity).toBe('0');
    });

    it('draws the slider from the same two numbers', async () => {
      await mount('<cf-fretboard from-fret="5" to-fret="9"></cf-fretboard>');
      const fretboard = the('cf-fretboard');
      const handles = allInside(fretboard, '.handle');

      expect(handles.map((handle) => handle.getAttribute('aria-valuenow'))).toEqual(['5', '9']);
      expect(handles.map((handle) => handle.getAttribute('aria-valuemax'))).toEqual(['20', '20']);
    });

    it('moves the stretch, and the fading with it, when a handle is moved with the arrow keys (UI-11)', async () => {
      await mount('<cf-fretboard highlight="E G B" from-fret="5" to-fret="9"></cf-fretboard>');
      const fretboard = the<CfFretboard>('cf-fretboard');
      const changes = heard<RangeDetail>('cf-range-change');
      expect(strongFrets(fretboard, 0)).toEqual([7]);

      inside<SVGElement>(fretboard, '.handle[data-handle="from"]').focus();
      await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
      await settled();

      expect(fretboard.fromFret).toBe(3);
      expect(strongFrets(fretboard, 0)).toEqual([3, 7]);
      expect(inside(fretboard, '.handle[data-handle="from"]').getAttribute('aria-valuenow')).toBe(
        '3',
      );
      expect(changes).toEqual([
        { from: 4, to: 9 },
        { from: 3, to: 9 },
      ]);

      inside<SVGElement>(fretboard, '.handle[data-handle="to"]').focus();
      await userEvent.keyboard('{End}');
      await settled();
      expect(fretboard.toFret).toBe(20);
      expect(strongFrets(fretboard, 0)).toEqual([3, 7, 12, 15, 19]);
    });

    it('takes the up and down arrows and Home as well, and ignores every other key', async () => {
      await mount('<cf-fretboard from-fret="5" to-fret="9"></cf-fretboard>');
      const fretboard = the<CfFretboard>('cf-fretboard');
      const changes = heard<RangeDetail>('cf-range-change');
      const to = inside<SVGElement>(fretboard, '.handle[data-handle="to"]');

      to.focus();
      await userEvent.keyboard('{ArrowUp}');
      await settled();
      expect(fretboard.toFret).toBe(10);

      await userEvent.keyboard('{ArrowDown}{ArrowDown}');
      await settled();
      expect(fretboard.toFret).toBe(8);

      await userEvent.keyboard('a{Enter}');
      await settled();
      expect(fretboard.toFret).toBe(8);

      inside<SVGElement>(fretboard, '.handle[data-handle="from"]').focus();
      await userEvent.keyboard('{Home}');
      await settled();
      expect([fretboard.fromFret, fretboard.toFret]).toEqual([0, 8]);
      expect(changes).toHaveLength(4);
    });

    it('says nothing when a handle is asked to go where it already is', async () => {
      await mount('<cf-fretboard></cf-fretboard>');
      const fretboard = the<CfFretboard>('cf-fretboard');
      const changes = heard<RangeDetail>('cf-range-change');

      inside<SVGElement>(fretboard, '.handle[data-handle="from"]').focus();
      await userEvent.keyboard('{ArrowLeft}{Home}');
      await settled();

      expect(changes).toEqual([]);
      expect(fretboard.fromFret).toBeNull();
    });

    it('stops one handle at the other: the ends of the stretch do not cross', async () => {
      await mount('<cf-fretboard from-fret="5" to-fret="6"></cf-fretboard>');
      const fretboard = the<CfFretboard>('cf-fretboard');

      inside<SVGElement>(fretboard, '.handle[data-handle="from"]').focus();
      await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
      await settled();

      expect([fretboard.fromFret, fretboard.toFret]).toEqual([6, 6]);
    });

    it('follows a handle that is dragged', async () => {
      await mount('<div style="width: 711px"><cf-fretboard></cf-fretboard></div>');
      const fretboard = the<CfFretboard>('cf-fretboard');
      const handle = inside(fretboard, '.handle[data-handle="to"]');
      const fifthFret = inside(fretboard, '.fret:nth-of-type(6)').getBoundingClientRect();
      const pointer = { pointerId: 1, bubbles: true, composed: true };

      handle.dispatchEvent(new PointerEvent('pointerdown', pointer));
      handle.dispatchEvent(
        new PointerEvent('pointermove', {
          ...pointer,
          clientX: fifthFret.x + fifthFret.width / 2,
          clientY: fifthFret.y,
        }),
      );
      handle.dispatchEvent(new PointerEvent('pointerup', pointer));
      await settled();

      expect(fretboard.toFret).toBe(5);
      expect(fretboard.fromFret).toBe(0);
    });

    it('follows the pointer only between press and release, also when the drag is broken off', async () => {
      await mount('<div style="width: 711px"><cf-fretboard></cf-fretboard></div>');
      const fretboard = the<CfFretboard>('cf-fretboard');
      const handle = inside(fretboard, '.handle[data-handle="from"]');
      const tenthFret = inside(fretboard, '.fret:nth-of-type(11)').getBoundingClientRect();
      const pointer = { pointerId: 1, bubbles: true, composed: true };
      const move = (): boolean =>
        handle.dispatchEvent(
          new PointerEvent('pointermove', {
            ...pointer,
            clientX: tenthFret.x + 5,
            clientY: tenthFret.y,
          }),
        );

      move();
      await settled();
      expect(fretboard.fromFret).toBeNull();

      handle.dispatchEvent(new PointerEvent('pointerdown', pointer));
      handle.dispatchEvent(new PointerEvent('pointercancel', pointer));
      move();
      await settled();
      expect(fretboard.fromFret).toBeNull();

      handle.dispatchEvent(new PointerEvent('pointerdown', pointer));
      move();
      await settled();
      expect(fretboard.fromFret).toBe(10);
    });
  });

  it('spaces the strings as asked', async () => {
    await mount(`
      <cf-fretboard id="usual" tuning="E1A1D2G2"></cf-fretboard>
      <cf-fretboard id="wide" tuning="E1A1D2G2" string-spacing="27"></cf-fretboard>`);
    const gap = (fretboard: Element): number => {
      const [first, second] = allInside(fretboard, '.string').map((string) =>
        Number(string.getAttribute('y1')),
      );
      return (first ?? Number.NaN) - (second ?? Number.NaN);
    };

    expect(gap(the('#usual'))).toBe(22);
    expect(gap(the('#wide'))).toBe(27);
  });

  it('draws no marker where a note would lie above the highest note there is', async () => {
    await mount('<cf-fretboard tuning="C9G9" frets="12"></cf-fretboard>');
    const fretboard = the('cf-fretboard');

    // G9 is the highest MIDI note: the G string has its open note and nothing more.
    expect(allInside(fretboard, '.marker[data-string="1"]')).toHaveLength(1);
    expect(allInside(fretboard, '.marker[data-string="0"]')).toHaveLength(8);
  });

  it('is exactly as high as its drawing, and a control right under it gets its clicks (UI-06)', async () => {
    const box = await mount(`
      <div style="width: 300px">
        <cf-fretboard></cf-fretboard>
        <button id="below" style="display: block; width: 100%; height: 30px">below</button>
      </div>`);
    // A point can only be asked about while it is inside the window.
    the('#below', box).scrollIntoView({ block: 'center' });
    const fretboard = the('cf-fretboard').getBoundingClientRect();
    const drawing = inside(the('cf-fretboard'), 'svg').getBoundingClientRect();
    const below = the('#below', box).getBoundingClientRect();

    expect(fretboard.height).toBeCloseTo(drawing.height, 1);
    expect(below.top).toBeCloseTo(fretboard.bottom, 1);
    for (const share of [0.02, 0.25, 0.5, 0.75, 0.98]) {
      const hit = document.elementFromPoint(below.left + below.width * share, below.top + 2);
      expect(hit?.id).toBe('below');
    }
  });

  it('gives a bass its own board, and takes any colour from CSS variables', async () => {
    await mount(`
      <cf-fretboard id="guitar"></cf-fretboard>
      <cf-fretboard id="bass" variant="bass" tuning="E1A1D2G2"></cf-fretboard>
      <div style="--cf-fretboard: rgb(1, 2, 3)"><cf-fretboard id="themed"></cf-fretboard></div>`);

    expect(getComputedStyle(inside(the('#guitar'), '.fret')).fill).toBe('rgb(62, 33, 25)');
    expect(getComputedStyle(inside(the('#bass'), '.fret')).fill).toBe('rgb(17, 17, 17)');
    expect(getComputedStyle(inside(the('#themed'), '.fret')).fill).toBe('rgb(1, 2, 3)');
  });
});
