/**
 * Buses that elements find by name.
 *
 * A page written as plain HTML cannot hand an object to its elements. It gives
 * them a name instead: every element with the same value in its "bus"
 * attribute is connected to the same bus, and so to each other.
 *
 *   <cf-circle-of-fifths bus="main"></cf-circle-of-fifths>
 *   <cf-fretboard bus="main"></cf-fretboard>
 *
 * A page that builds its own bus in a script assigns it to the property of
 * the same name and needs none of this.
 */

import { createInstrumentBus, type InstrumentBus } from '../core/index.ts';

const buses = new Map<string, InstrumentBus>();

/** The bus of the given name, the same one on every call. It is created the first time it is asked for. */
export function sharedBus(name: string): InstrumentBus {
  const existing = buses.get(name);
  if (existing !== undefined) {
    return existing;
  }
  const created = createInstrumentBus();
  buses.set(name, created);
  return created;
}
