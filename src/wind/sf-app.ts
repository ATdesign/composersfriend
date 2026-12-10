/**
 * <sf-app>: Sax Player's Friend, the page for the alto saxophone. Everything
 * the page does is in WindApp; this names the instrument.
 */

import { html } from 'lit';
import { ALTO_SAXOPHONE } from '../core/index.ts';
import { WindApp, type WindInstrument } from './wind-app.ts';
import { ALTO_SAXOPHONE_PROGRAM } from './wind-helpers.ts';

export const SAX_PAGE: WindInstrument = {
  app: 'sax',
  appName: "Sax Player's Friend",
  chart: ALTO_SAXOPHONE,
  name: 'Alto Saxophone',
  keyName: 'E♭',
  midiProgram: ALTO_SAXOPHONE_PROGRAM,
  // What sounds on an alto lies between the C sharp under middle C and the A two octaves above it.
  keyboardRange: 'C2-C6',
  // The drawing of the saxophone stands upright. The widths are those of the first version.
  chartWidth: 200,
  writtenFor: 'alto sax',
  about: html`
    <p>
      <strong>Sax Player's Friend</strong> helps you practise the alto saxophone: enter a melody on
      the keyboard, on the guitar or from a MIDI keyboard, and see the fingering of every note with
      the one before it and the one after. The melody is written for the saxophone; the keyboard and
      the guitar show the notes that sound.
    </p>
  `,
};

export class SfApp extends WindApp {
  constructor() {
    super(SAX_PAGE);
  }
}
