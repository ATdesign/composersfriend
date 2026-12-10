/**
 * The look every element shares, and the names a page uses to change it.
 *
 * An element draws with its own private variables (the ones that start with
 * "--_"). Each of them reads a public variable, "--cf-...", and falls back to
 * the look of the first version. A page themes the widgets by setting the
 * public ones on any ancestor:
 *
 *   --cf-font, --cf-font-serif       text of the instruments and buttons; text of the theory drawing
 *   --cf-ink, --cf-paper             lines and text; the ground they stand on
 *   --cf-muted                       outlines of buttons that are not chosen, secondary text
 *   --cf-accent                      what is chosen: a key, a root, a chord type
 *   --cf-marker, --cf-marker-line    a note marker and its outline
 *   --cf-tone, --cf-root             a marker of the shown scale or chord; the marker of its root
 *   --cf-pick                        the outline of a note picked by hand
 *   --cf-fretboard, --cf-fret-line, --cf-nut, --cf-inlay
 *   --cf-string, --cf-string-shadow
 *   --cf-range                       the chosen stretch of frets on the slider
 *   --cf-white-key, --cf-black-key, --cf-key-line
 *   --cf-ring, --cf-ring-ink         the dark ring of the circle of fifths and the text on it
 *   --cf-left-hand, --cf-right-hand  a pressed key of a fingering chart, by the hand that presses it
 *   --cf-out-of-range                the keys of a fingering chart for a note the instrument has not got
 *
 * Every drawing has a fixed size in its own units and is scaled by CSS to the
 * width of the element, so an element needs no size of its own.
 */

import { type CSSResult, css } from 'lit';

export const themeStyles: CSSResult = css`
  :host {
    display: block;
    user-select: none;
    -webkit-user-select: none;
    --_font: var(--cf-font, 'Fira Sans', system-ui, sans-serif);
    --_font-serif: var(--cf-font-serif, Cambria, Georgia, 'Times New Roman', serif);
    --_ink: var(--cf-ink, #000);
    --_paper: var(--cf-paper, #fff);
    --_muted: var(--cf-muted, #999);
    --_accent: var(--cf-accent, #d20050);
    --_marker: var(--cf-marker, #eee);
    --_marker-line: var(--cf-marker-line, #555);
    --_tone: var(--cf-tone, #f4ffa8);
    --_root: var(--cf-root, #ffa8c8);
    --_pick: var(--cf-pick, #d12c00);
  }

  :host([hidden]) {
    display: none;
  }

  svg {
    display: block;
    width: 100%;
    height: auto;
  }

  .problem {
    margin: 0;
    padding: 0.5em;
    border: 1px solid var(--_accent);
    color: var(--_ink);
    background: var(--_paper);
    font: 14px var(--_font);
  }

  [role='button'],
  [role='slider'] {
    cursor: pointer;
  }

  /*
   * A browser puts a ring of its own around a drawn shape that has the focus,
   * also after a click, and measures it in the units of the drawing: where a
   * drawing is shown large, the ring is fat and covers what lies beside it.
   * So that ring is taken away, and the focus is shown only where it was
   * reached with the keyboard.
   */
  [role='button']:focus,
  [role='slider']:focus {
    outline: none;
  }

  [role='button']:focus-visible,
  [role='slider']:focus-visible {
    outline: 2px solid var(--_accent);
    outline-offset: 1px;
  }
`;
