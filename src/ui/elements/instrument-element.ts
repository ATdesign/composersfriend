/**
 * What the instrument elements share: they show the notes the bus tells them
 * to show, and a click on a note picks it for every instrument on the bus.
 */

import type { PropertyDeclarations, PropertyValues } from 'lit';
import { highlightOf, type MidiNote, type NoteMarker, parsePitchClass } from '../../core/index.ts';
import { BusElement } from '../bus-element.ts';

/** What a "cf-pick" event carries: the note that was clicked and whether it is picked now. */
export interface PickDetail {
  readonly pitch: MidiNote;
  readonly picked: boolean;
}

/** The pitch classes named in a text such as "D F# A" or "d, f#, a". Words that name no note are left out. */
function pitchClassesIn(text: string): number[] {
  return text
    .split(/[\s,]+/)
    .map(parsePitchClass)
    .filter((pitchClass) => pitchClass !== null);
}

/**
 * The classes that say how a note is marked: "tone" or "root" when it belongs
 * to what is shown, "picked" when it was picked by hand.
 */
export function markerClasses(marker: NoteMarker | undefined): string {
  const highlight = marker?.highlight ?? '';
  return marker?.picked === true ? `${highlight} picked`.trim() : highlight;
}

export class InstrumentElement extends BusElement {
  static override properties: PropertyDeclarations = {
    ...BusElement.properties,
    highlight: {},
  };

  /**
   * Notes to show, for a page without a circle of fifths or a chord builder:
   * their names, the root first, as in highlight="D F# A". It is put on the
   * bus as the scale that is shown. Null leaves the bus alone.
   */
  declare highlight: string | null;

  constructor() {
    super();
    this.highlight = null;
  }

  protected override willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (changed.has('highlight') && this.highlight !== null) {
      this.activeBus.highlights.set('scale', highlightOf(pitchClassesIn(this.highlight)));
    }
  }

  /** Picks a note, or lets go of it, on every instrument of the bus. */
  protected togglePick(pitch: MidiNote): void {
    const picks = this.activeBus.picks;
    picks.toggle(pitch);
    this.announce<PickDetail>('cf-pick', { pitch, picked: picks.get().has(pitch) });
  }
}
