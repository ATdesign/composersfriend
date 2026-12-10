import { afterEach, describe, expect, it } from 'vitest';
import { CHORD_QUALITY_IDS } from '../../core/index.ts';
import type { CfStaffChord } from '../index.ts';
import { allInside, clearPage, inside, mount, settled, the } from '../testing/mount.ts';

afterEach(clearPage);

/** The height of every head on the staff, lowest note first. */
function headYs(staff: Element): number[] {
  return allInside(staff, '.head')
    .map((head) => Number(head.getAttribute('cy')))
    .sort((a, b) => b - a);
}

describe('<cf-staff-chord>', () => {
  it('draws an empty grand staff when it is given nothing: two staves, two clefs, joined at the left', async () => {
    await mount('<cf-staff-chord></cf-staff-chord>');
    const staff = the('cf-staff-chord');

    expect(allInside(staff, '.staff-line')).toHaveLength(10);
    expect(allInside(staff, '.clef')).toHaveLength(2);
    expect(allInside(staff, '.bar-line')).toHaveLength(1);
    expect(allInside(staff, '.head, .stem, .rest, .mark, .accidental')).toHaveLength(0);
    expect(inside(staff, 'svg').getAttribute('viewBox')).toBe('0 8 104 66');
    expect(inside(staff, 'svg').getAttribute('aria-label')).toBe('Notation');
  });

  it('writes the chord its attributes name: heads on one stem, with the signs the chord asks for', async () => {
    await mount(
      '<cf-staff-chord root="Bb" quality="maj7" octave="3" length="1/2"></cf-staff-chord>',
    );
    const staff = the('cf-staff-chord');

    // B flat 3, D4, F4 and A4: from the space over the bass staff up into the treble staff, one flat.
    expect(headYs(staff)).toEqual([44, 40, 36, 32]);
    expect(allInside(staff, '.head.hollow')).toHaveLength(4);
    expect(allInside(staff, '.stem')).toHaveLength(1);
    expect(allInside(staff, '.accidental')).toHaveLength(1);
    expect(inside(staff, 'svg').getAttribute('aria-label')).toBe('Notation of Bb maj7');
  });

  it('writes the same keys of the piano otherwise when the root has its other name', async () => {
    await mount(`
      <cf-staff-chord id="flat" root="Bb" quality="maj" octave="3"></cf-staff-chord>
      <cf-staff-chord id="sharp" root="A#" quality="maj" octave="3"></cf-staff-chord>`);

    // B flat, D, F against A sharp, C double sharp, E sharp: one place lower, three signs.
    expect(headYs(the('#flat'))).toEqual([44, 40, 36]);
    expect(headYs(the('#sharp'))).toEqual([46, 42, 38]);
    expect(allInside(the('#flat'), '.accidental')).toHaveLength(1);
    expect(allInside(the('#sharp'), '.accidental')).toHaveLength(3);
  });

  it('puts the chord in the octave it is told, and in octave 3 when it is told none', async () => {
    await mount(`
      <cf-staff-chord id="unsaid" root="C" quality="maj"></cf-staff-chord>
      <cf-staff-chord id="middle" root="C" quality="maj" octave="4"></cf-staff-chord>`);

    expect(headYs(the('#unsaid'))).toEqual([56, 52, 48]);
    // An octave is seven places: 14 units higher, with middle C on its own line.
    expect(headYs(the('#middle'))).toEqual([42, 38, 34]);
    expect(allInside(the('#middle'), '.ledger')).toHaveLength(1);
  });

  it('stands a note that is a second from its neighbour on the other side of the stem', async () => {
    await mount('<cf-staff-chord root="C" quality="sus2" octave="4"></cf-staff-chord>');
    const staff = the('cf-staff-chord');
    const xs = allInside(staff, '.head').map((head) => Number(head.getAttribute('cx')));
    const stem = Number(inside(staff, '.stem').getAttribute('x1'));

    expect(new Set(xs).size).toBe(2);
    expect(xs.filter((x) => x < stem)).toHaveLength(2);
    expect(xs.filter((x) => x > stem)).toHaveLength(1);
  });

  it('writes the length: flags, dots, hollow heads, and a mark for what is no plain note value', async () => {
    await mount(`
      <cf-staff-chord id="whole" root="C" quality="maj" length="1"></cf-staff-chord>
      <cf-staff-chord id="sixteenth" root="C" quality="maj" length="1/16"></cf-staff-chord>
      <cf-staff-chord id="dotted" root="C" quality="maj" length="3/8"></cf-staff-chord>
      <cf-staff-chord id="triplet" root="C" quality="maj" length="1/6"></cf-staff-chord>
      <cf-staff-chord id="odd" root="C" quality="maj" length="5/16"></cf-staff-chord>
      <cf-staff-chord id="unreadable" root="C" quality="maj" length="long"></cf-staff-chord>`);

    expect(allInside(the('#whole'), '.stem')).toHaveLength(0);
    expect(allInside(the('#whole'), '.head.hollow')).toHaveLength(3);
    expect(allInside(the('#sixteenth'), '.flag')).toHaveLength(2);
    expect(allInside(the('#dotted'), '.dot')).toHaveLength(3);
    expect(inside(the('#triplet'), '.mark').textContent).toBe('3');
    expect(inside(the('#odd'), '.mark').textContent).toBe('5/16');
    // A length that cannot be read is a quarter note.
    expect(allInside(the('#unreadable'), '.head:not(.hollow)')).toHaveLength(3);
    expect(inside(the('#unreadable'), '.mark').textContent).toBe('');
  });

  it('writes a rest on each staff in place of the chord when asked', async () => {
    await mount('<cf-staff-chord root="C" quality="maj" length="1/4" rest></cf-staff-chord>');
    const staff = the('cf-staff-chord');
    const rests = allInside(staff, '.rest.squiggle').map((rest) => rest.getBoundingClientRect());
    const lines = allInside(staff, '.staff-line').map((line) => line.getBoundingClientRect().top);

    expect(allInside(staff, '.head')).toHaveLength(0);
    expect(inside(staff, 'svg').getAttribute('aria-label')).toBe('Notation of a rest');
    expect(rests).toHaveLength(2);
    // One within the upper staff, one within the lower.
    expect(rests[0]?.top).toBeGreaterThan(lines[0] ?? 0);
    expect(rests[0]?.bottom).toBeLessThan(lines[5] ?? 0);
    expect(rests[1]?.top).toBeGreaterThan(lines[4] ?? 0);
    expect(rests[1]?.bottom).toBeLessThan((lines[9] ?? 0) + 1);
  });

  it('makes no room for the chord that a rest stands in place of', async () => {
    await mount(`
      <cf-staff-chord id="chord" root="B" quality="dom13"></cf-staff-chord>
      <cf-staff-chord id="rest" root="B" quality="dom13" rest></cf-staff-chord>`);

    // The chord's stem needs more than the usual frame; the rest written in its place does not.
    expect(inside(the('#chord'), 'svg').getAttribute('viewBox')).toBe('0 4 104 70');
    expect(inside(the('#rest'), 'svg').getAttribute('viewBox')).toBe('0 8 104 66');
  });

  it('leaves the staff empty for a root or a quality that is none, and for an octave that is no whole number', async () => {
    await mount(`
      <cf-staff-chord id="root" root="X" quality="maj"></cf-staff-chord>
      <cf-staff-chord id="quality" root="C" quality="loud"></cf-staff-chord>
      <cf-staff-chord id="octave" root="C" quality="maj" octave="3.5"></cf-staff-chord>
      <cf-staff-chord id="half" root="C"></cf-staff-chord>`);

    for (const id of ['root', 'quality', 'octave', 'half']) {
      expect(allInside(the(`#${id}`), '.head, .mark'), id).toHaveLength(0);
      expect(inside(the(`#${id}`), 'svg').getAttribute('aria-label'), id).toBe('Notation');
    }
  });

  it('empties the staff again when the root or the quality is taken away', async () => {
    await mount('<cf-staff-chord root="C" quality="maj"></cf-staff-chord>');
    const staff = the<CfStaffChord>('cf-staff-chord');
    expect(allInside(staff, '.head')).toHaveLength(3);

    staff.removeAttribute('quality');
    await settled();
    expect(staff.quality).toBeNull();
    expect(allInside(staff, '.head')).toHaveLength(0);

    staff.setAttribute('quality', 'min');
    staff.removeAttribute('root');
    await settled();
    expect(staff.root).toBeNull();
    expect(allInside(staff, '.head')).toHaveLength(0);
  });

  it('follows its properties when they change', async () => {
    await mount('<cf-staff-chord root="C" quality="maj"></cf-staff-chord>');
    const staff = the<CfStaffChord>('cf-staff-chord');

    staff.root = { letter: 'D', alteration: 0 };
    staff.quality = 'min7';
    staff.octave = 4;
    await settled();

    // D4, F4, A4 and C5.
    expect(headYs(staff)).toEqual([40, 36, 32, 28]);
    expect(inside(staff, 'svg').getAttribute('aria-label')).toBe('Notation of D min7');
  });

  it('makes room for a range it is told, and for its own chord whatever it is told', async () => {
    await mount(`
      <cf-staff-chord id="told" root="C" quality="maj" lowest="C2" highest="B5"></cf-staff-chord>
      <cf-staff-chord id="tall" root="B" quality="dom13"></cf-staff-chord>`);

    expect(inside(the('#told'), 'svg').getAttribute('viewBox')).toBe('0 -1 104 88');
    // Its stem ends above the usual frame, so the frame grows by that much.
    expect(inside(the('#tall'), 'svg').getAttribute('viewBox')).toBe('0 4 104 70');
  });

  it('keeps all it draws inside its frame, for every chord of the table from the lowest octave to the highest', async () => {
    await mount('<div style="width: 208px"><cf-staff-chord length="1/16"></cf-staff-chord></div>');
    const staff = the<CfStaffChord>('cf-staff-chord');
    const roots = [
      { letter: 'C', alteration: 0 },
      { letter: 'C', alteration: 1 },
      { letter: 'G', alteration: -1 },
      { letter: 'B', alteration: -1 },
      { letter: 'B', alteration: 0 },
    ] as const;

    for (const quality of CHORD_QUALITY_IDS) {
      for (const root of roots) {
        for (const octave of [1, 3, 5]) {
          staff.root = root;
          staff.quality = quality;
          staff.octave = octave;
          await staff.updateComplete;
          const frame = inside(staff, 'svg').getBoundingClientRect();
          const name = `${root.letter}${root.alteration} ${quality} ${octave}`;

          for (const part of allInside(staff, '.head, .stem, .flag, .accidental, .ledger')) {
            const box = part.getBoundingClientRect();
            expect(box.top, name).toBeGreaterThanOrEqual(frame.top - 0.5);
            expect(box.bottom, name).toBeLessThanOrEqual(frame.bottom + 0.5);
            expect(box.left, name).toBeGreaterThanOrEqual(frame.left);
            expect(box.right, name).toBeLessThanOrEqual(frame.right);
          }
        }
      }
    }
  }, 60_000);

  it('keeps the signs of a chord clear of the clefs, even when they need many columns', async () => {
    await mount(
      '<div style="width: 208px"><cf-staff-chord root="Eb" quality="dim7"></cf-staff-chord></div>',
    );
    const staff = the('cf-staff-chord');
    const clefsEnd = Math.max(
      ...allInside(staff, '.clef').map((clef) => clef.getBoundingClientRect().right),
    );
    const signsStart = Math.min(
      ...allInside(staff, '.accidental').map((sign) => sign.getBoundingClientRect().left),
    );

    // E flat, G flat, B double flat and D double flat: six flats.
    expect(allInside(staff, '.accidental')).toHaveLength(6);
    expect(signsStart).toBeGreaterThan(clefsEnd);
  });
});
