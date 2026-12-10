import { afterEach, describe, expect, it } from 'vitest';
import type { FingeringChart } from '../../core/index.ts';
import type { CfFingeringChart, CfStaffNote, ChartDrawing } from '../index.ts';
import { allInside, clearPage, inside, mount, settled, the } from '../testing/mount.ts';

afterEach(clearPage);

/** An instrument the library does not know: three keys, and one note that presses two of them. */
const TEST_HORN: FingeringChart = {
  id: 'test-horn',
  instrument: 'Test horn',
  transposeSemitones: 0,
  fingerings: new Map([[60, { left: [1], right: [2] }]]),
};

const TEST_HORN_DRAWING: ChartDrawing = {
  width: 30,
  height: 10,
  keys: [
    { hand: 'left', number: 1, d: 'M1 1h6v6h-6z', matrix: [1, 0, 0, 1, 0, 0], strokeWidth: 0.5 },
    { hand: 'right', number: 2, d: 'M11 1h6v6h-6z', matrix: [1, 0, 0, 1, 0, 0], strokeWidth: 0.5 },
    { hand: 'right', number: 3, d: 'M21 1h6v6h-6z', matrix: [1, 0, 0, 1, 0, 0], strokeWidth: 0.5 },
  ],
  lines: [{ d: 'M0 9h30', matrix: [1, 0, 0, 1, 0, 0], strokeWidth: 0.5 }],
};

function pressed(chart: Element): string[] {
  return allInside(chart, '.key.pressed')
    .map((key) => key.dataset.key ?? '')
    .sort();
}

describe('<cf-fingering-chart>', () => {
  it('draws the 23 keys of the alto saxophone, none pressed, when it is given no note', async () => {
    await mount('<cf-fingering-chart></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');

    expect(allInside(chart, '.key')).toHaveLength(23);
    expect(allInside(chart, '.key[data-key^="left"]')).toHaveLength(13);
    expect(pressed(chart)).toEqual([]);
    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(false);
  });

  it('fills the keys that are pressed for the note it is given, by name or by number', async () => {
    await mount(`
      <cf-fingering-chart id="named" pitch="G4"></cf-fingering-chart>
      <cf-fingering-chart id="numbered" pitch="62"></cf-fingering-chart>`);

    expect(pressed(the('#named'))).toEqual(['left 1', 'left 2', 'left 3']);
    expect(pressed(the('#numbered'))).toEqual([
      'left 1',
      'left 2',
      'left 3',
      'right 1',
      'right 2',
      'right 3',
    ]);
    expect(getComputedStyle(inside(the('#named'), '.key:not(.pressed)')).fill).toBe(
      'rgb(255, 255, 255)',
    );
  });

  it('fills a pressed key in the colour of its hand: pink for the left, green for the right', async () => {
    await mount('<cf-fingering-chart pitch="D4"></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');
    const fills = (hand: string): Set<string> =>
      new Set(
        allInside(chart, `.key.pressed[data-key^="${hand}"]`).map(
          (key) => getComputedStyle(key).fill,
        ),
      );

    // The colours of the first version of Sax Player's Friend.
    expect(fills('left')).toEqual(new Set(['rgb(234, 60, 133)']));
    expect(fills('right')).toEqual(new Set(['rgb(55, 216, 115)']));
    // Three keys of each hand are down for the low D, and every one is in its hand's colour.
    expect(allInside(chart, '.key.pressed[data-key^="left"]')).toHaveLength(3);
    expect(allInside(chart, '.key.pressed[data-key^="right"]')).toHaveLength(3);
  });

  it('colours the two hands of the flute in the same way', async () => {
    await mount('<cf-fingering-chart instrument="concert-flute" pitch="C4"></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');
    const fill = (key: string): string =>
      getComputedStyle(inside(chart, `.key[data-key="${key}"]`)).fill;

    // The thumb and a finger of the left hand; a finger and a foot key of the right.
    expect([fill('left 5'), fill('left 1')]).toEqual(['rgb(234, 60, 133)', 'rgb(234, 60, 133)']);
    expect([fill('right 1'), fill('right 6')]).toEqual(['rgb(55, 216, 115)', 'rgb(55, 216, 115)']);
    // A key that is not pressed stays white, whichever hand it belongs to.
    expect([fill('left 6'), fill('right 4')]).toEqual(['rgb(255, 255, 255)', 'rgb(255, 255, 255)']);
  });

  it('takes the colours of the hands from the page when it sets them', async () => {
    await mount(
      '<cf-fingering-chart pitch="D4" style="--cf-left-hand: rgb(1, 2, 3); --cf-right-hand: rgb(4, 5, 6); --cf-out-of-range: rgb(7, 8, 9)"></cf-fingering-chart>',
    );
    const chart = the<CfFingeringChart>('cf-fingering-chart');

    expect(getComputedStyle(inside(chart, '.key.pressed[data-key^="left"]')).fill).toBe(
      'rgb(1, 2, 3)',
    );
    expect(getComputedStyle(inside(chart, '.key.pressed[data-key^="right"]')).fill).toBe(
      'rgb(4, 5, 6)',
    );

    chart.pitch = 20;
    await settled();
    expect(getComputedStyle(inside(chart, '.key')).fill).toBe('rgb(7, 8, 9)');
  });

  it('follows the note when it changes, and shows no key for the note with all fingers off', async () => {
    await mount('<cf-fingering-chart pitch="D4"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');

    chart.pitch = 73;
    await settled();

    expect(pressed(chart)).toEqual([]);
    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(false);
  });

  it('fills every key grey for a note the instrument does not have, and the lines stay as they are', async () => {
    await mount('<cf-fingering-chart pitch="C3"></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');

    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(true);
    // The grey of the first version, on all 23 keys.
    expect(new Set(allInside(chart, '.key').map((key) => getComputedStyle(key).fill))).toEqual(
      new Set(['rgb(119, 119, 119)']),
    );
    expect(getComputedStyle(inside(chart, '.line')).fill).not.toBe('rgb(119, 119, 119)');
    expect(pressed(chart)).toEqual([]);
  });

  it('reads an attribute that is no note as no note', async () => {
    await mount('<cf-fingering-chart pitch="loud"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');

    expect(chart.pitch).toBeNull();
    chart.setAttribute('pitch', '');
    await settled();
    expect(chart.pitch).toBeNull();
  });

  it('takes the instrument by the id of one of the library’s charts', async () => {
    await mount('<cf-fingering-chart instrument="alto-saxophone" pitch="G4"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');
    // The id decides, whatever chart is set beside it.
    chart.chart = TEST_HORN;
    await settled();

    expect(allInside(chart, '.key')).toHaveLength(23);
    expect(pressed(chart)).toEqual(['left 1', 'left 2', 'left 3']);
    expect(inside(chart, 'svg').getAttribute('aria-label')).toContain('alto saxophone');
  });

  it('draws the concert flute lying on its side, with its fifteen keys', async () => {
    await mount(
      '<div style="width: 240px"><cf-fingering-chart instrument="concert-flute"></cf-fingering-chart></div>',
    );
    const chart = the('cf-fingering-chart');
    const box = chart.getBoundingClientRect();

    expect(allInside(chart, '.key')).toHaveLength(15);
    expect(allInside(chart, '.key[data-key^="left"]')).toHaveLength(6);
    expect(pressed(chart)).toEqual([]);
    expect(box.width).toBe(240);
    expect(box.width / box.height).toBeCloseTo(273 / 84, 1);
    expect(inside(chart, 'svg').getAttribute('aria-label')).toBe(
      'Fingering chart of the concert flute',
    );
  });

  it('fills the keys of the flute for a note: everything down for its lowest C, one finger for the C above', async () => {
    await mount(`
      <cf-fingering-chart id="low" instrument="concert-flute" pitch="C4"></cf-fingering-chart>
      <cf-fingering-chart id="middle" instrument="concert-flute" pitch="C5"></cf-fingering-chart>
      <cf-fingering-chart id="top" instrument="concert-flute" pitch="A#6"></cf-fingering-chart>`);

    expect(pressed(the('#low'))).toEqual([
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
    expect(pressed(the('#middle'))).toEqual(['left 1', 'right 4']);
    // The high B flat: the thumb, the first finger of the right hand and the first trill key.
    expect(pressed(the('#top'))).toEqual(['left 5', 'right 1', 'right 7']);
  });

  it('fills the keys of the flute grey for a note it has not got: the B under its lowest C', async () => {
    await mount('<cf-fingering-chart instrument="concert-flute" pitch="B3"></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');

    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(true);
    expect(pressed(chart)).toEqual([]);
  });

  it.each(['alto-saxophone', 'concert-flute'])(
    'draws every key of the %s inside its frame',
    async (instrument) => {
      await mount(
        `<div style="width: 300px"><cf-fingering-chart instrument="${instrument}"></cf-fingering-chart></div>`,
      );
      const chart = the('cf-fingering-chart');
      const frame = inside(chart, 'svg').getBoundingClientRect();

      for (const key of allInside(chart, '.key, .line')) {
        const box = key.getBoundingClientRect();
        const name = key.dataset.key ?? 'a line';
        expect(box.left, name).toBeGreaterThanOrEqual(frame.left);
        expect(box.right, name).toBeLessThanOrEqual(frame.right);
        expect(box.top, name).toBeGreaterThanOrEqual(frame.top);
        expect(box.bottom, name).toBeLessThanOrEqual(frame.bottom);
      }
    },
  );

  it('puts every key of the flute where it lies on the instrument', async () => {
    await mount(
      '<div style="width: 546px"><cf-fingering-chart instrument="concert-flute"></cf-fingering-chart></div>',
    );
    const chart = the('cf-fingering-chart');
    const at = (key: string): { x: number; y: number } => {
      const box = inside(chart, `.key[data-key="${key}"]`).getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    };
    const gap = inside(chart, '.line').getBoundingClientRect().left;
    const row = at('left 1').y;
    const between = (key: string, left: string, right: string): void => {
      expect(at(key).x, key).toBeGreaterThan(at(left).x);
      expect(at(key).x, key).toBeLessThan(at(right).x);
    };

    // The fingers: left hand, the gap, right hand, all in one row.
    const fingers = ['left 1', 'left 2', 'left 3', 'right 1', 'right 2', 'right 3'].map(at);
    expect(fingers.map((finger) => finger.x)).toEqual(
      [...fingers.map((finger) => finger.x)].sort((a, b) => a - b),
    );
    expect(new Set(fingers.map((finger) => Math.round(finger.y)))).toEqual(
      new Set([Math.round(row)]),
    );
    expect(at('left 3').x).toBeLessThan(gap);
    expect(at('right 1').x).toBeGreaterThan(gap);
    // The G sharp lever stands up after the third finger of the left hand, on the left hand's side of the gap.
    expect(at('left 4').y).toBeLessThan(row);
    expect(at('left 4').x).toBeGreaterThan(at('left 3').x);
    expect(at('left 4').x).toBeLessThan(gap);
    // The thumb's two keys lie under the left hand, the B flat lever nearer the head.
    expect(at('left 5').y).toBeGreaterThan(row);
    expect(at('left 6').y).toBeGreaterThan(row);
    between('left 5', 'left 1', 'left 3');
    expect(at('left 6').x).toBeLessThan(at('left 5').x);
    // The trill keys lie under the row, the first between fingers one and two, the second between two and three.
    expect(at('right 7').y).toBeGreaterThan(row);
    expect(at('right 8').y).toBeGreaterThan(row);
    between('right 7', 'right 1', 'right 2');
    between('right 8', 'right 2', 'right 3');
    // The side B flat lever lies before the first finger of the right hand, on the right hand's side of the gap.
    expect(at('right 9').x).toBeGreaterThan(gap);
    expect(at('right 9').x).toBeLessThan(at('right 1').x);
    // The foot: the E flat key first, then the C sharp key with the C roller above it.
    expect(at('right 4').x).toBeGreaterThan(at('right 3').x);
    expect(at('right 5').x).toBeGreaterThan(at('right 4').x);
    expect(at('right 6').x).toBeGreaterThan(at('right 4').x);
    expect(at('right 6').y).toBeLessThan(at('right 5').y);
  });

  it('draws no two keys of the flute on top of each other', async () => {
    await mount(
      '<div style="width: 546px"><cf-fingering-chart instrument="concert-flute"></cf-fingering-chart></div>',
    );
    const keys = allInside<SVGGraphicsElement>(the('cf-fingering-chart'), '.key');
    const centres = keys.map((key) => {
      const box = key.getBoundingClientRect();
      return { name: key.dataset.key, x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });

    for (const [index, key] of keys.entries()) {
      for (const other of centres.filter((_, otherIndex) => otherIndex !== index)) {
        // The middle of one key never lies within the outline of another.
        const box = key.getBoundingClientRect();
        const within =
          other.x > box.left && other.x < box.right && other.y > box.top && other.y < box.bottom;
        expect(within, `${other.name} inside ${key.dataset.key}`).toBe(false);
      }
    }
  });

  it('says so when no chart is known by the name it is given', async () => {
    await mount('<cf-fingering-chart instrument="kazoo" pitch="G4"></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');

    expect(allInside(chart, 'svg')).toHaveLength(0);
    expect(inside<HTMLElement>(chart, '.problem').textContent).toContain('“kazoo”');
  });

  it('charts an instrument of the page’s own when it is given its chart and a drawing of its keys', async () => {
    await mount('<cf-fingering-chart pitch="60"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');

    chart.chart = TEST_HORN;
    chart.drawing = TEST_HORN_DRAWING;
    await settled();

    expect(allInside(chart, '.key').map((key) => key.dataset.key)).toEqual([
      'left 1',
      'right 2',
      'right 3',
    ]);
    expect(pressed(chart)).toEqual(['left 1', 'right 2']);
    expect(allInside(chart, '.line')).toHaveLength(1);
    expect(inside(chart, 'svg').getAttribute('viewBox')).toBe('0 0 30 10');
    expect(inside(chart, 'svg').getAttribute('aria-label')).toContain('test horn');
  });

  it('says so when it has a chart and no drawing of its keys', async () => {
    await mount('<cf-fingering-chart pitch="60"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');

    chart.chart = TEST_HORN;
    await settled();

    expect(allInside(chart, 'svg')).toHaveLength(0);
    expect(inside<HTMLElement>(chart, '.problem').textContent).toContain('Test horn');
  });

  it('keeps the proportions of the drawing at any width', async () => {
    await mount('<div style="width: 120px"><cf-fingering-chart></cf-fingering-chart></div>');
    const box = the('cf-fingering-chart').getBoundingClientRect();

    expect(box.width).toBe(120);
    expect(box.height / box.width).toBeCloseTo(139.01 / 66.885, 2);
  });
});

describe('<cf-staff-note>', () => {
  it('draws an empty staff with its clef when it is given nothing', async () => {
    await mount('<cf-staff-note></cf-staff-note>');
    const staff = the('cf-staff-note');

    expect(allInside(staff, '.staff-line')).toHaveLength(5);
    expect(allInside(staff, '.clef')).toHaveLength(1);
    expect(allInside(staff, '.head, .rest')).toHaveLength(0);
    expect(allInside(staff, '.mark')).toHaveLength(0);
  });

  it('writes the note it is given: head, stem, and a sharp for a black key', async () => {
    await mount('<cf-staff-note pitch="F#4" length="1/4"></cf-staff-note>');
    const staff = the('cf-staff-note');

    expect(allInside(staff, '.head')).toHaveLength(1);
    expect(inside(staff, '.head').classList.contains('hollow')).toBe(false);
    expect(allInside(staff, '.stem')).toHaveLength(1);
    expect(allInside(staff, '.accidental')).toHaveLength(1);
    expect(allInside(staff, '.flag')).toHaveLength(0);
    expect(inside(staff, '.mark').textContent).toBe('');
  });

  it('writes the length: hollow heads, flags, a dot, a 3 for a triplet', async () => {
    await mount(`
      <cf-staff-note id="whole" pitch="C5" length="1"></cf-staff-note>
      <cf-staff-note id="sixteenth" pitch="C5" length="1/16"></cf-staff-note>
      <cf-staff-note id="dotted" pitch="C5" length="3/8"></cf-staff-note>
      <cf-staff-note id="triplet" pitch="C5" length="1/12"></cf-staff-note>`);

    expect(inside(the('#whole'), '.head').classList.contains('hollow')).toBe(true);
    expect(allInside(the('#whole'), '.stem')).toHaveLength(0);
    expect(allInside(the('#sixteenth'), '.flag')).toHaveLength(2);
    expect(allInside(the('#dotted'), '.dot')).toHaveLength(1);
    expect(inside(the('#triplet'), '.mark').textContent).toBe('3');
    expect(allInside(the('#triplet'), '.flag')).toHaveLength(1);
  });

  it('gives a note under the staff its ledger lines', async () => {
    await mount('<cf-staff-note pitch="A#3"></cf-staff-note>');

    expect(allInside(the('cf-staff-note'), '.ledger')).toHaveLength(2);
  });

  it('writes a rest in place of the note when asked, in the shape of its length', async () => {
    await mount(`
      <cf-staff-note id="half" pitch="C5" length="1/2" rest></cf-staff-note>
      <cf-staff-note id="quarter" length="1/4" rest></cf-staff-note>
      <cf-staff-note id="short" length="1/16" rest></cf-staff-note>`);

    expect(allInside(the('#half'), '.head')).toHaveLength(0);
    expect(allInside(the('#half'), '.rest.bar')).toHaveLength(1);
    expect(allInside(the('#quarter'), '.rest.squiggle')).toHaveLength(1);
    expect(allInside(the('#short'), '.rest.blob')).toHaveLength(2);
  });

  it('writes a length it cannot read as a quarter, and one that is no note value with its number', async () => {
    await mount(`
      <cf-staff-note id="unreadable" pitch="C5" length="long"></cf-staff-note>
      <cf-staff-note id="odd" pitch="C5" length="5/16"></cf-staff-note>`);

    expect(inside(the('#unreadable'), '.mark').textContent).toBe('');
    expect(allInside(the('#unreadable'), '.stem')).toHaveLength(1);
    expect(inside(the('#odd'), '.mark').textContent).toBe('5/16');
  });

  it('keeps its usual size unless it is told the notes it has to have room for', async () => {
    await mount('<cf-staff-note pitch="C5"></cf-staff-note>');

    expect(inside(the('cf-staff-note'), 'svg').getAttribute('viewBox')).toBe('0 0 64 60');
  });

  it('makes room for the range of an instrument, so that its highest note is inside the drawing', async () => {
    await mount(`
      <div style="width: 150px"><cf-staff-note id="top" pitch="C7" lowest="C4" highest="C7"></cf-staff-note></div>
      <div style="width: 150px"><cf-staff-note id="low" pitch="C4" lowest="60" highest="96"></cf-staff-note></div>`);
    const top = the('#top');
    const frame = inside(top, 'svg').getBoundingClientRect();
    const head = inside(top, '.head').getBoundingClientRect();

    // The flute's high C: five ledger lines above the staff, and all of it shown.
    expect(allInside(top, '.ledger')).toHaveLength(5);
    expect(head.top).toBeGreaterThan(frame.top);
    expect(inside(top, 'svg').getAttribute('viewBox')).toBe('0 -9 64 69');
    // A staff beside it with the same range is the same size, whatever note it shows.
    expect(inside(the('#low'), 'svg').getAttribute('viewBox')).toBe('0 -9 64 69');
    expect(the('#low').getBoundingClientRect().height).toBe(top.getBoundingClientRect().height);
  });

  it('runs on to the right when it is asked to be wide: longer lines, the note in their middle, the same height', async () => {
    await mount(`
      <div style="width: 128px"><cf-staff-note id="plain" pitch="G4"></cf-staff-note></div>
      <div style="width: 208px"><cf-staff-note id="wide" pitch="G4" wide></cf-staff-note></div>`);
    const plain = the('#plain');
    const wide = the('#wide');
    const box = (staff: Element, selector: string): DOMRect =>
      inside(staff, selector).getBoundingClientRect();

    expect(inside(plain, 'svg').getAttribute('viewBox')).toBe('0 0 64 60');
    expect(inside(wide, 'svg').getAttribute('viewBox')).toBe('0 0 104 60');
    // Both are drawn two pixels to the unit here, so the same height and the same size of note.
    expect(wide.getBoundingClientRect().height).toBe(plain.getBoundingClientRect().height);
    expect(box(wide, '.head').width).toBeCloseTo(box(plain, '.head').width, 1);
    // The lines are 80 pixels longer, and the note stands 40 further right; the clef stays where it was.
    expect(box(wide, '.staff-line').width - box(plain, '.staff-line').width).toBeCloseTo(80, 0);
    const fromLeft = (staff: Element, selector: string): number =>
      box(staff, selector).left - staff.getBoundingClientRect().left;
    expect(fromLeft(wide, '.head') - fromLeft(plain, '.head')).toBeCloseTo(40, 0);
    expect(fromLeft(wide, '.clef')).toBeCloseTo(fromLeft(plain, '.clef'), 1);
    // The note is near the middle of the lines.
    const lines = box(wide, '.staff-line');
    const head = box(wide, '.head');
    expect(head.left + head.width / 2).toBeGreaterThan(lines.left + lines.width * 0.45);
    expect(head.left + head.width / 2).toBeLessThan(lines.left + lines.width * 0.7);
  });

  it('moves a rest and the mark of a triplet with the note on a wide staff', async () => {
    await mount(`
      <div style="width: 208px"><cf-staff-note id="rest" length="1/4" rest wide></cf-staff-note></div>
      <div style="width: 208px"><cf-staff-note id="triplet" pitch="G4" length="1/12" wide></cf-staff-note></div>`);
    const middle = (staff: Element, selector: string): number => {
      const box = inside(staff, selector).getBoundingClientRect();
      return box.left + box.width / 2 - staff.getBoundingClientRect().left;
    };

    // Where the head of a note stands: 64 units from the left, at two pixels to the unit.
    expect(middle(the('#rest'), '.rest')).toBeCloseTo(128, -1);
    expect(inside(the('#triplet'), '.mark').textContent).toBe('3');
    expect(inside(the('#triplet'), '.mark').getBoundingClientRect().right).toBeLessThanOrEqual(
      the('#triplet').getBoundingClientRect().right,
    );
  });

  it('makes room under the staff for a lowest note far below it', async () => {
    await mount(
      '<div style="width: 150px"><cf-staff-note pitch="E2" lowest="E2"></cf-staff-note></div>',
    );
    const staff = the('cf-staff-note');
    const frame = inside(staff, 'svg').getBoundingClientRect();

    expect(inside(staff, 'svg').getAttribute('viewBox')).toBe('0 0 64 80');
    expect(inside(staff, '.head').getBoundingClientRect().bottom).toBeLessThan(frame.bottom);
  });

  it('writes a double sharp as one sign of its own, where a key asks for it', async () => {
    await mount('<cf-staff-note pitch="G4"></cf-staff-note>');
    const staff = the<CfStaffNote>('cf-staff-note');
    const { keySpelling, parseKey } = await import('../../core/index.ts');
    const gSharpMinor = parseKey('G# minor');

    staff.spelling = gSharpMinor === null ? null : keySpelling(gSharpMinor);
    await settled();

    // The G is written as F double sharp: the head in the bottom space, one cross before it.
    expect(allInside(staff, '.accidental')).toHaveLength(1);
    expect(Number(inside(staff, '.head').getAttribute('cy'))).toBe(36);
    const sign = inside(staff, '.accidental').getBoundingClientRect();
    expect(sign.width / sign.height).toBeCloseTo(1, 1);
  });

  it('writes a flat when it is given a spelling with flats', async () => {
    await mount('<cf-staff-note pitch="A#4"></cf-staff-note>');
    const staff = the<CfStaffNote>('cf-staff-note');
    const sharpHead = Number(inside(staff, '.head').getAttribute('cy'));
    const { styleSpelling } = await import('../../core/index.ts');

    staff.spelling = styleSpelling('flats');
    await settled();

    // B flat sits one place higher than A sharp.
    expect(Number(inside(staff, '.head').getAttribute('cy'))).toBeLessThan(sharpHead);
    expect(allInside(staff, '.accidental')).toHaveLength(1);
  });
});
