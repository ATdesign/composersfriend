import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createPickSet, type PickSet } from './picks.ts';

function listenTo(picks: PickSet): number[][] {
  const heard: number[][] = [];
  picks.subscribe((picked) => heard.push([...picked].sort((a, b) => a - b)));
  return heard;
}

function picked(picks: PickSet): number[] {
  return [...picks.get()].sort((a, b) => a - b);
}

describe('createPickSet', () => {
  it('starts with nothing picked', () => {
    expect(picked(createPickSet())).toEqual([]);
  });

  describe('toggle', () => {
    it('picks a note that is not picked and tells the listeners', () => {
      const picks = createPickSet();
      const heard = listenTo(picks);

      picks.toggle(62);

      expect(picked(picks)).toEqual([62]);
      expect(heard).toEqual([[62]]);
    });

    it('lets go of a note that is picked', () => {
      const picks = createPickSet();
      picks.toggle(62);
      picks.toggle(64);

      picks.toggle(62);

      expect(picked(picks)).toEqual([64]);
    });

    it('goes by the set and not by who asks: a second click anywhere lets the note go', () => {
      // The keyboard picks D2; a click on the same note of a freshly drawn guitar must let it go.
      const picks = createPickSet();
      picks.toggle(38);

      picks.toggle(38);

      expect(picks.get().has(38)).toBe(false);
    });

    it('keeps a note and the same note an octave up apart', () => {
      const picks = createPickSet();
      picks.toggle(50);
      picks.toggle(62);
      picks.toggle(50);

      expect(picked(picks)).toEqual([62]);
    });
  });

  describe('setPicked', () => {
    it('picks or lets go, whatever the note was before', () => {
      const picks = createPickSet();

      picks.setPicked(60, true);
      picks.setPicked(60, true);
      expect(picked(picks)).toEqual([60]);

      picks.setPicked(60, false);
      picks.setPicked(60, false);
      expect(picked(picks)).toEqual([]);
    });

    it('tells the listeners only when something changed', () => {
      const picks = createPickSet();
      const heard = listenTo(picks);

      picks.setPicked(60, true);
      picks.setPicked(60, true);
      picks.setPicked(61, false);

      expect(heard).toEqual([[60]]);
    });
  });

  describe('clear', () => {
    it('lets go of every note', () => {
      const picks = createPickSet();
      picks.toggle(60);
      picks.toggle(64);
      const heard = listenTo(picks);

      picks.clear();

      expect(picked(picks)).toEqual([]);
      expect(heard).toEqual([[]]);
    });

    it('says nothing when nothing was picked', () => {
      const picks = createPickSet();
      const heard = listenTo(picks);

      picks.clear();

      expect(heard).toEqual([]);
    });
  });

  it.each([-1, 128, 60.5, Number.NaN])('ignores %d, which is no MIDI note', (pitch) => {
    const picks = createPickSet();
    const heard = listenTo(picks);

    picks.toggle(pitch);
    picks.setPicked(pitch, true);

    expect(picked(picks)).toEqual([]);
    expect(heard).toEqual([]);
  });

  it('never changes a set it has handed out', () => {
    const picks = createPickSet();
    picks.toggle(60);
    const before = picks.get();

    picks.toggle(64);
    picks.clear();

    expect([...before]).toEqual([60]);
    expect(picks.get()).not.toBe(before);
  });

  it('hands out the same set until the picks change', () => {
    const picks = createPickSet();
    picks.toggle(60);

    const before = picks.get();
    picks.setPicked(60, true);

    expect(picks.get()).toBe(before);
  });

  it('holds exactly the notes toggled an odd number of times', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 55, max: 65 }), { maxLength: 40 }), (clicks) => {
        const picks = createPickSet();
        for (const pitch of clicks) {
          picks.toggle(pitch);
        }
        const odd = [...new Set(clicks)].filter(
          (pitch) => clicks.filter((click) => click === pitch).length % 2 === 1,
        );
        expect(picked(picks)).toEqual(odd.sort((a, b) => a - b));
      }),
    );
  });
});
