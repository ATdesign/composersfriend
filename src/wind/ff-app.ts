/**
 * <ff-app>: Flute Player's Friend, the page for the concert flute. Everything
 * the page does is in WindApp; this names the instrument.
 */

import { html } from 'lit';
import { CONCERT_FLUTE } from '../core/index.ts';
import { WindApp, type WindInstrument } from './wind-app.ts';
import { FLUTE_PROGRAM } from './wind-helpers.ts';

export const FLUTE_PAGE: WindInstrument = {
  app: 'flute',
  appName: "Flute Player's Friend",
  chart: CONCERT_FLUTE,
  name: 'Concert Flute',
  // The flute is in C: what is written is what sounds, and no heading has to say so.
  keyName: 'C',
  midiProgram: FLUTE_PROGRAM,
  // The three octaves of the flute, from middle C up.
  keyboardRange: 'C4-C7',
  // The drawing of the flute lies on its side, three times as wide as high.
  chartWidth: 280,
  writtenFor: null,
  about: html`
    <p>
      <strong>Flute Player's Friend</strong> helps you practise the flute: enter a melody on the
      keyboard, on the guitar or from a MIDI keyboard, and see the fingering of every note with the
      one before it and the one after. The flute is in C, so the notes are written as they sound.
    </p>
  `,
};

export class FfApp extends WindApp {
  constructor() {
    super(FLUTE_PAGE);
  }
}
