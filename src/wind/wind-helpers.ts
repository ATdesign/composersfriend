/**
 * Small decisions of the pages for wind instruments that need no page to be
 * made, and so can be tested without one: which notes the three fingering
 * charts show, how a note is named on a card, what stands in the way of a
 * take.
 */

import type { MidiState } from '../audio/midi/midi-devices.ts';
import {
  ALTO_SAXOPHONE,
  type CompiledEvent,
  type CompiledTimeline,
  createNoteKind,
  type FingeringChart,
  type Fraction,
  fingeringRange,
  formatFraction,
  type Key,
  type MidiNote,
  type NotePayload,
  neighbouringEvents,
  type PitchSpelling,
  type StepId,
  type StepKind,
  spanOf,
  spellNoteIn,
  transposeKey,
} from '../core/index.ts';
import { noteText } from '../ui/note-text.ts';

/**
 * The alto saxophone among the sounds of General MIDI, counted from zero as a
 * program change carries it. The first version sent 66, which is the tenor.
 */
export const ALTO_SAXOPHONE_PROGRAM = 65;

/**
 * The flute among the sounds of General MIDI, counted from zero. Lists that
 * count from one print it as 74; the 73 of those lists is the piccolo.
 */
export const FLUTE_PROGRAM = 73;

/** The step kind of an instrument: single notes, and only those the instrument has a fingering for. */
export function chartKind(chart: FingeringChart = ALTO_SAXOPHONE): StepKind<NotePayload> {
  return createNoteKind(fingeringRange(chart));
}

/** What one of the three fingering charts shows. */
export interface ChartSlot {
  /** The written note. A rest keeps the note it was made from. */
  readonly pitch: MidiNote;
  readonly rest: boolean;
  /** The length in whole notes, as text: "1/4". */
  readonly length: string;
}

/** The note before, the note itself and the note after. */
export type ChartSlots = readonly [previous: ChartSlot, now: ChartSlot, next: ChartSlot];

function slotOf(event: CompiledEvent<NotePayload>): ChartSlot {
  return { pitch: event.payload.pitch, rest: event.rest, length: formatFraction(event.length) };
}

/**
 * What the charts show for a step of a sequence: the note it belongs to, with
 * the nearest different note before it and after it, going round the loop.
 * Tied steps count as the one note they sound as. Null when the sequence does
 * not hold the step.
 */
export function slotsAround(
  timeline: CompiledTimeline<NotePayload>,
  stepId: StepId,
  kind: StepKind<NotePayload>,
): ChartSlots | null {
  const around = neighbouringEvents(timeline, spanOf(timeline, stepId)?.eventIndex ?? -1, kind);
  return around === null
    ? null
    : [slotOf(around.previous), slotOf(around.current), slotOf(around.next)];
}

/** What the charts show for a note that is in no sequence, such as a key that is held: the same note three times. */
export function slotsOfNote(pitch: MidiNote, length: Fraction): ChartSlots {
  const slot: ChartSlot = { pitch, rest: false, length: formatFraction(length) };
  return [slot, slot, slot];
}

/** The name of a written note for the eye, as the given spelling writes it: "B♭3". */
export function writtenNoteText(spelling: PitchSpelling, pitch: MidiNote): string {
  const note = spellNoteIn(spelling, pitch);
  return `${noteText(note)}${note.octave}`;
}

/**
 * A way to name notes on cards that writes each as the given spelling does.
 * For an instrument whose notes are not the notes that sound, the name says
 * whose note it is, as the first version did: "(alto sax) B♭4".
 */
export function noteLabeller(
  spelling: PitchSpelling,
  writtenFor: string | null = null,
): (payload: NotePayload) => string {
  const whose = writtenFor === null ? '' : `(${writtenFor}) `;
  return (payload) => `${whose}${writtenNoteText(spelling, payload.pitch)}`;
}

/**
 * The key that sounds when the instrument plays in a written key: for the
 * alto saxophone, E flat major for a written C major. For an instrument in C
 * it is the written key itself, as it is written: a key that is not on the
 * circle of fifths, which only imported text can name, keeps its spelling, so
 * that both sides of the page write its notes alike.
 */
export function soundingKey(
  written: Key | null,
  chart: FingeringChart = ALTO_SAXOPHONE,
): Key | null {
  if (written === null || chart.transposeSemitones === 0) {
    return written;
  }
  return transposeKey(written, chart.transposeSemitones);
}

/** Why no take can be started with MIDI input as it stands, or null when one can. */
export function recordBlockedBy(input: MidiState): string | null {
  if (input.status !== 'on') {
    return 'A take is played on a MIDI keyboard. Turn on “Use MIDI input” under Options first.';
  }
  return input.portId === null
    ? 'A take is played on a MIDI keyboard, and none is connected.'
    : null;
}
