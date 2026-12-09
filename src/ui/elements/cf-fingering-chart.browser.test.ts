import { afterEach, describe, expect, it } from 'vitest';
import type { FingeringChart } from '../../core/index.ts';
import type { CfFingeringChart, CfStaffNote } from '../index.ts';
import { allInside, clearPage, inside, mount, settled, the } from '../testing/mount.ts';

afterEach(clearPage);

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
    const key = inside(the('#named'), '.key.pressed');
    expect(getComputedStyle(key).fill).toBe('rgb(0, 0, 0)');
    expect(getComputedStyle(inside(the('#named'), '.key:not(.pressed)')).fill).toBe(
      'rgb(255, 255, 255)',
    );
  });

  it('follows the note when it changes, and shows no key for the note with all fingers off', async () => {
    await mount('<cf-fingering-chart pitch="D4"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');

    chart.pitch = 73;
    await settled();

    expect(pressed(chart)).toEqual([]);
    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(false);
  });

  it('draws the whole chart faint for a note the instrument does not have', async () => {
    await mount('<cf-fingering-chart pitch="C3"></cf-fingering-chart>');
    const chart = the('cf-fingering-chart');

    expect(inside(chart, 'svg').classList.contains('out-of-range')).toBe(true);
    expect(getComputedStyle(inside(chart, '.key')).opacity).toBe('0.25');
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

  it('charts another instrument when it is given its chart', async () => {
    await mount('<cf-fingering-chart pitch="60"></cf-fingering-chart>');
    const chart = the<CfFingeringChart>('cf-fingering-chart');
    const other: FingeringChart = {
      instrument: 'Test horn',
      transposeSemitones: 0,
      fingerings: new Map([[60, { left: [7], right: [9] }]]),
    };

    chart.chart = other;
    await settled();

    expect(pressed(chart)).toEqual(['left 7', 'right 9']);
    expect(inside(chart, 'svg').getAttribute('aria-label')).toContain('test horn');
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
