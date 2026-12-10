/**
 * Public surface of the view layer: the custom elements of the library.
 *
 * Importing this file registers the elements, after which a page uses them as
 * tags:
 *
 *   <cf-circle-of-fifths bus="main"></cf-circle-of-fifths>
 *   <cf-fretboard bus="main" tuning="E2A2D3G3B3E4"></cf-fretboard>
 *
 * Elements with the same "bus" value work together; an element without one
 * works on its own. theme.ts lists the CSS variables that change the look.
 */

import { CfChordBuilder } from './elements/cf-chord-builder.ts';
import { CfCircleOfFifths } from './elements/cf-circle-of-fifths.ts';
import { CfFingeringChart } from './elements/cf-fingering-chart.ts';
import { CfFretboard } from './elements/cf-fretboard.ts';
import { CfKeyboard } from './elements/cf-keyboard.ts';
import { CfProgressionMap } from './elements/cf-progression-map.ts';
import { CfSequencer } from './elements/cf-sequencer.ts';
import { CfStaffChord } from './elements/cf-staff-chord.ts';
import { CfStaffNote } from './elements/cf-staff-note.ts';

export { BusElement, onPress } from './bus-element.ts';
export { CHORD_OCTAVE_FIELD } from './chord-fields.ts';
export type { ChordAddDetail, ChordChangeDetail } from './elements/cf-chord-builder.ts';
export type { KeyChangeDetail, PentatonicChangeDetail } from './elements/cf-circle-of-fifths.ts';
export type { RangeDetail } from './elements/cf-fretboard.ts';
export type { ChordPickDetail } from './elements/cf-progression-map.ts';
export type { SequenceImportDetail, StepField } from './elements/cf-sequencer.ts';
export type { PickDetail } from './elements/instrument-element.ts';
export type { ChartDrawing, ChartKey, ChartLine } from './geometry/chart-drawing.ts';
export { drawingOf } from './geometry/chart-drawings.ts';
export { noteText } from './note-text.ts';
export { sharedBus } from './shared-bus.ts';
export {
  CfChordBuilder,
  CfCircleOfFifths,
  CfFingeringChart,
  CfFretboard,
  CfKeyboard,
  CfProgressionMap,
  CfSequencer,
  CfStaffChord,
  CfStaffNote,
};

/** The tag of every element of the library. */
const ELEMENTS: Readonly<Record<string, CustomElementConstructor>> = {
  'cf-chord-builder': CfChordBuilder,
  'cf-circle-of-fifths': CfCircleOfFifths,
  'cf-fingering-chart': CfFingeringChart,
  'cf-fretboard': CfFretboard,
  'cf-keyboard': CfKeyboard,
  'cf-progression-map': CfProgressionMap,
  'cf-sequencer': CfSequencer,
  'cf-staff-chord': CfStaffChord,
  'cf-staff-note': CfStaffNote,
};

/**
 * Registers the elements under their tags. It runs when this file is loaded;
 * a page that loads the library twice, as a module and as a script, calls it
 * twice, and the first registration stands.
 */
export function defineElements(): void {
  for (const [tag, element] of Object.entries(ELEMENTS)) {
    if (customElements.get(tag) === undefined) {
      customElements.define(tag, element);
    }
  }
}

defineElements();

declare global {
  interface HTMLElementTagNameMap {
    'cf-chord-builder': CfChordBuilder;
    'cf-circle-of-fifths': CfCircleOfFifths;
    'cf-fingering-chart': CfFingeringChart;
    'cf-fretboard': CfFretboard;
    'cf-keyboard': CfKeyboard;
    'cf-progression-map': CfProgressionMap;
    'cf-sequencer': CfSequencer;
    'cf-staff-chord': CfStaffChord;
    'cf-staff-note': CfStaffNote;
  }
}
