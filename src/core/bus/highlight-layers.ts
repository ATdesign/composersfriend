/**
 * Highlights in layers.
 *
 * Several things want to light up notes on the instruments: the chosen scale,
 * the chord in the chord builder, the selected step, the chord that is
 * playing. Each has a layer of its own, and the instruments show the topmost
 * layer that holds something. Taking a highlight off its layer therefore
 * brings back whatever lies beneath, instead of leaving the instruments blank.
 */

import { type Highlight, sameHighlight } from '../instruments/display.ts';
import type { Listener, Unsubscribe } from './signal.ts';
import { createValue } from './value.ts';

/** What the instruments show, and the layer it comes from. */
export interface ShownHighlight<Layer extends string> {
  readonly layer: Layer;
  readonly highlight: Highlight;
}

/** A stack of highlights, one per named layer. */
export interface HighlightLayers<Layer extends string> {
  /** Puts a highlight on a layer, or takes the layer's highlight off with null. */
  set(layer: Layer, highlight: Highlight | null): void;
  /** What lies on a layer, shown or not. */
  get(layer: Layer): Highlight | null;
  /** The highlight of the topmost layer that holds one; null when every layer is empty. */
  shown(): ShownHighlight<Layer> | null;
  /** Calls the listener whenever what is shown changes; a change hidden beneath another layer is not heard. */
  subscribe(listener: Listener<ShownHighlight<Layer> | null>): Unsubscribe;
}

function sameShown<Layer extends string>(
  a: ShownHighlight<Layer> | null,
  b: ShownHighlight<Layer> | null,
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.layer === b.layer && sameHighlight(a.highlight, b.highlight);
}

/**
 * Creates empty layers.
 * @param order The names of the layers from the bottom one to the top one.
 * @throws RangeError when a name is listed twice. Setting a layer that is not
 * listed throws a RangeError too: it could never be shown.
 */
export function createHighlightLayers<Layer extends string>(
  order: readonly Layer[],
): HighlightLayers<Layer> {
  if (new Set(order).size !== order.length) {
    throw new RangeError(`Every highlight layer is listed once, got ${order.join(', ')}`);
  }
  const fromTheTop = [...order].reverse();
  const held = new Map<Layer, Highlight>();
  const shown = createValue<ShownHighlight<Layer> | null>(null, sameShown);

  function topmost(): ShownHighlight<Layer> | null {
    for (const layer of fromTheTop) {
      const highlight = held.get(layer);
      if (highlight !== undefined) {
        return { layer, highlight };
      }
    }
    return null;
  }

  return {
    set(layer: Layer, highlight: Highlight | null): void {
      if (!order.includes(layer)) {
        throw new RangeError(
          `There is no highlight layer "${layer}"; the layers are ${order.join(', ')}`,
        );
      }
      if (highlight === null) {
        held.delete(layer);
      } else {
        held.set(layer, highlight);
      }
      shown.set(topmost());
    },

    get(layer: Layer): Highlight | null {
      return held.get(layer) ?? null;
    },

    shown: shown.get,

    subscribe: shown.subscribe,
  };
}
