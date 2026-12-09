import { describe, expect, it } from 'vitest';
import { CHORD_QUALITY_IDS } from '../../core/index.ts';
import {
  CHORD_BUILDER_HEIGHT,
  chordBuilderWidth,
  qualityButtons,
  ROOT_BUTTON_RADIUS,
  rootButtons,
  WHEEL_CENTRE,
} from './chord-builder-geometry.ts';

describe('rootButtons', () => {
  it('sets the twelve notes on a wheel, C at the right and the rest clockwise in semitones', () => {
    const buttons = rootButtons();

    expect(buttons.map((button) => button.pitchClass)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(buttons[0]?.centre).toEqual({ x: 180, y: 100 });
    // D sharp at the bottom, F sharp at the left, A at the top, as on the first version's wheel.
    expect(buttons[3]?.centre.x).toBeCloseTo(100, 9);
    expect(buttons[3]?.centre.y).toBeCloseTo(180, 9);
    expect(buttons[6]?.centre.x).toBeCloseTo(20, 9);
    expect(buttons[9]?.centre.y).toBeCloseTo(20, 9);
  });

  it('keeps the buttons apart from each other and from the button in the middle', () => {
    const buttons = rootButtons();
    buttons.forEach((button, index) => {
      const next = buttons[(index + 1) % 12];
      const gap = Math.hypot(
        button.centre.x - (next?.centre.x ?? 0),
        button.centre.y - (next?.centre.y ?? 0),
      );
      expect(gap).toBeGreaterThan(2 * ROOT_BUTTON_RADIUS);
      expect(
        Math.hypot(button.centre.x - WHEEL_CENTRE.x, button.centre.y - WHEEL_CENTRE.y),
      ).toBeGreaterThan(2 * ROOT_BUTTON_RADIUS);
    });
  });
});

describe('qualityButtons', () => {
  it('has a button for every chord type of the library, in the order of its table', () => {
    expect(qualityButtons().map((button) => button.quality)).toEqual(CHORD_QUALITY_IDS);
  });

  it('fills the grid column by column, five to a column, as the first version did', () => {
    const buttons = qualityButtons();

    expect(buttons[0]?.box).toEqual({ x: 232, y: 4, width: 96, height: 32 });
    expect(buttons[4]?.box).toEqual({ x: 232, y: 164, width: 96, height: 32 });
    expect(buttons[5]?.box).toEqual({ x: 344, y: 4, width: 96, height: 32 });
    expect(buttons.at(-1)?.box).toEqual({ x: 680, y: 124, width: 96, height: 32 });
  });

  it('keeps every button inside the drawing and clear of the wheel', () => {
    for (const { box } of qualityButtons()) {
      expect(box.x).toBeGreaterThan(WHEEL_CENTRE.x + 80 + ROOT_BUTTON_RADIUS);
      expect(box.x + box.width).toBeLessThanOrEqual(chordBuilderWidth());
      expect(box.y + box.height).toBeLessThanOrEqual(CHORD_BUILDER_HEIGHT);
    }
  });
});
