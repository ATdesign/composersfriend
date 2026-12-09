import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type Highlight, highlightOfChord } from '../instruments/display.ts';
import { createHighlightLayers, type ShownHighlight } from './highlight-layers.ts';

type Layer = 'scale' | 'builder' | 'selection' | 'playhead';
const ORDER: readonly Layer[] = ['scale', 'builder', 'selection', 'playhead'];

const C_MAJOR_SCALE: Highlight = { pitchClasses: [0, 2, 4, 5, 7, 9, 11], root: 0 };
const F_MAJOR: Highlight = { pitchClasses: [5, 9, 0], root: 5 };
const G_MAJOR: Highlight = { pitchClasses: [7, 11, 2], root: 7 };
const A_MINOR: Highlight = { pitchClasses: [9, 0, 4], root: 9 };

function createSetup() {
  const layers = createHighlightLayers(ORDER);
  const heard: (ShownHighlight<Layer> | null)[] = [];
  layers.subscribe((shown) => heard.push(shown));
  return { layers, heard };
}

describe('createHighlightLayers', () => {
  it('shows nothing while every layer is empty', () => {
    const { layers } = createSetup();

    expect(layers.shown()).toBeNull();
    expect(ORDER.map((layer) => layers.get(layer))).toEqual([null, null, null, null]);
  });

  it('throws a RangeError when a layer is listed twice', () => {
    expect(() => createHighlightLayers(['scale', 'scale'])).toThrow(RangeError);
  });

  describe('set', () => {
    it('shows the highlight of the only layer that holds one', () => {
      const { layers, heard } = createSetup();

      layers.set('scale', C_MAJOR_SCALE);

      expect(layers.shown()).toEqual({ layer: 'scale', highlight: C_MAJOR_SCALE });
      expect(heard).toEqual([{ layer: 'scale', highlight: C_MAJOR_SCALE }]);
    });

    it('shows the topmost layer that holds a highlight', () => {
      const { layers } = createSetup();

      layers.set('scale', C_MAJOR_SCALE);
      layers.set('playhead', G_MAJOR);
      layers.set('builder', F_MAJOR);

      expect(layers.shown()).toEqual({ layer: 'playhead', highlight: G_MAJOR });
    });

    it('keeps what lies on a layer that is covered', () => {
      const { layers } = createSetup();
      layers.set('scale', C_MAJOR_SCALE);
      layers.set('selection', A_MINOR);

      expect(layers.get('scale')).toEqual(C_MAJOR_SCALE);
      expect(layers.get('selection')).toEqual(A_MINOR);
      expect(layers.get('builder')).toBeNull();
    });

    it('throws a RangeError for a layer that is not listed', () => {
      const layers = createHighlightLayers<string>(['scale']);
      expect(() => layers.set('nowhere', F_MAJOR)).toThrow(RangeError);
    });
  });

  describe('taking a highlight off', () => {
    it('brings back the layer beneath, where the old page went blank', () => {
      const { layers, heard } = createSetup();
      layers.set('scale', C_MAJOR_SCALE);
      layers.set('selection', A_MINOR);

      layers.set('selection', null);

      expect(layers.shown()).toEqual({ layer: 'scale', highlight: C_MAJOR_SCALE });
      expect(heard.at(-1)).toEqual({ layer: 'scale', highlight: C_MAJOR_SCALE });
    });

    it('brings back each layer in turn, from the top', () => {
      const { layers } = createSetup();
      layers.set('scale', C_MAJOR_SCALE);
      layers.set('builder', F_MAJOR);
      layers.set('selection', A_MINOR);
      layers.set('playhead', G_MAJOR);

      const shownInTurn = ['playhead', 'selection', 'builder', 'scale'].map((layer) => {
        layers.set(layer as Layer, null);
        return layers.shown()?.layer ?? null;
      });

      expect(shownInTurn).toEqual(['selection', 'builder', 'scale', null]);
    });

    it('leaves the upper layer showing when the scale beneath is taken away', () => {
      const { layers } = createSetup();
      layers.set('scale', C_MAJOR_SCALE);
      layers.set('builder', F_MAJOR);

      layers.set('scale', null);

      expect(layers.shown()).toEqual({ layer: 'builder', highlight: F_MAJOR });
    });

    it('does nothing on a layer that is already empty', () => {
      const { layers, heard } = createSetup();

      layers.set('builder', null);

      expect(heard).toEqual([]);
    });
  });

  describe('subscribers', () => {
    it('hear nothing of a change that is hidden beneath another layer', () => {
      const { layers, heard } = createSetup();
      layers.set('playhead', G_MAJOR);
      heard.length = 0;

      layers.set('scale', C_MAJOR_SCALE);
      layers.set('builder', F_MAJOR);
      layers.set('scale', null);

      expect(heard).toEqual([]);
      expect(layers.shown()?.layer).toBe('playhead');
    });

    it('hear nothing when a layer is given the highlight it already shows', () => {
      const { layers, heard } = createSetup();
      layers.set('builder', highlightOfChord(5, 'maj'));
      heard.length = 0;

      layers.set('builder', highlightOfChord(5, 'maj'));

      expect(heard).toEqual([]);
    });

    it('hear the same notes again when they move to another layer', () => {
      const { layers, heard } = createSetup();
      layers.set('builder', F_MAJOR);
      heard.length = 0;

      layers.set('playhead', F_MAJOR);

      expect(heard).toEqual([{ layer: 'playhead', highlight: F_MAJOR }]);
    });

    it('hear every change of what is shown, once', () => {
      const { layers, heard } = createSetup();

      layers.set('scale', C_MAJOR_SCALE);
      layers.set('playhead', F_MAJOR);
      layers.set('playhead', G_MAJOR);
      layers.set('playhead', null);
      layers.set('scale', null);

      expect(heard.map((shown) => shown?.highlight.root ?? null)).toEqual([0, 5, 7, 0, null]);
    });

    it('stop hearing after unsubscribing', () => {
      const layers = createHighlightLayers(ORDER);
      const heard: unknown[] = [];
      const unsubscribe = layers.subscribe((shown) => heard.push(shown));

      layers.set('scale', C_MAJOR_SCALE);
      unsubscribe();
      layers.set('scale', null);

      expect(heard).toHaveLength(1);
    });
  });

  it('always shows the topmost layer that holds a highlight, through any run of changes', () => {
    const anyChange = fc.record({
      layer: fc.constantFrom(...ORDER),
      highlight: fc.constantFrom(null, C_MAJOR_SCALE, F_MAJOR, G_MAJOR, A_MINOR),
    });

    fc.assert(
      fc.property(fc.array(anyChange, { maxLength: 30 }), (changes) => {
        const layers = createHighlightLayers(ORDER);
        const held = new Map<Layer, Highlight>();
        let lastHeard: ShownHighlight<Layer> | null = null;
        layers.subscribe((shown) => {
          lastHeard = shown;
        });

        for (const { layer, highlight } of changes) {
          layers.set(layer, highlight);
          if (highlight === null) {
            held.delete(layer);
          } else {
            held.set(layer, highlight);
          }
          const top = [...ORDER].reverse().find((each) => held.has(each));
          const expected = top === undefined ? null : { layer: top, highlight: held.get(top) };
          expect(layers.shown()).toEqual(expected);
          expect(lastHeard).toEqual(expected);
        }
      }),
    );
  });
});
