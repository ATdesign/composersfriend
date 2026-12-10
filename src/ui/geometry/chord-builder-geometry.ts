/**
 * Where everything of the chord builder lies: twelve round buttons for the
 * root on a wheel, the "add" button in its middle, and a grid of buttons for
 * the chord types beside it.
 *
 * A unit is a pixel of the first version's builder, which was 800 by 200.
 */

import { CHORD_QUALITY_IDS, type ChordQualityId, type PitchClass } from '../../core/index.ts';
import type { Point } from './circle-geometry.ts';
import type { Box } from './keyboard-geometry.ts';

export const CHORD_BUILDER_HEIGHT = 200;
/** The radius of a root button and of the "add" button. */
export const ROOT_BUTTON_RADIUS = 16;
/** The middle of the wheel, and the radius of the circle the root buttons lie on. */
export const WHEEL_CENTRE: Point = Object.freeze({ x: 100, y: 100 });
const WHEEL_RADIUS = 80;

const QUALITY_BUTTON_WIDTH = 96;
const QUALITY_BUTTON_HEIGHT = 32;
/** How many chord types stand in one column of the grid. */
const QUALITIES_PER_COLUMN = 5;
/** Where the grid starts, and the distance from one button to the next. */
const GRID_LEFT = 232;
const GRID_TOP = 4;
const COLUMN_STEP = 112;
const ROW_STEP = 40;
const GRID_MARGIN = 8;

/** A root button: the pitch class it stands for and its middle. */
export interface RootButton {
  readonly pitchClass: PitchClass;
  readonly centre: Point;
}

/** The twelve root buttons, C at the right and the others clockwise in semitones, as on the first version's wheel. */
export function rootButtons(): readonly RootButton[] {
  return Array.from({ length: 12 }, (_, pitchClass) => {
    const angle = (pitchClass / 12) * 2 * Math.PI;
    return {
      pitchClass,
      centre: {
        x: WHEEL_CENTRE.x + WHEEL_RADIUS * Math.cos(angle),
        y: WHEEL_CENTRE.y + WHEEL_RADIUS * Math.sin(angle),
      },
    };
  });
}

/** A button for a chord type. */
export interface QualityButton {
  readonly quality: ChordQualityId;
  readonly box: Box;
}

/** The buttons for every chord type the library knows, in the order of its table, filled column by column. */
export function qualityButtons(): readonly QualityButton[] {
  return CHORD_QUALITY_IDS.map((quality, index) => ({
    quality,
    box: {
      x: GRID_LEFT + Math.floor(index / QUALITIES_PER_COLUMN) * COLUMN_STEP,
      y: GRID_TOP + (index % QUALITIES_PER_COLUMN) * ROW_STEP,
      width: QUALITY_BUTTON_WIDTH,
      height: QUALITY_BUTTON_HEIGHT,
    },
  }));
}

/** The width of the whole drawing: it grows with the number of chord types. */
export function chordBuilderWidth(): number {
  const columns = Math.ceil(CHORD_QUALITY_IDS.length / QUALITIES_PER_COLUMN);
  return GRID_LEFT + (columns - 1) * COLUMN_STEP + QUALITY_BUTTON_WIDTH + GRID_MARGIN;
}
