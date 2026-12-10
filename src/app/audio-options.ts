/**
 * The options for sound and MIDI, as every app shows them: whether the page
 * sounds and with which instrument, and for MIDI a switch, a menu of the
 * devices and a line that says how things stand.
 *
 * They are drawn into the page of the app that uses them and show what the
 * audio engine says is in use, and nothing else.
 */

import { type CSSResult, css, html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import type { MidiState } from '../audio/midi/midi-devices.ts';
import { PIANO_CREDIT } from '../audio/piano-samples.ts';
import type { SoundOutput } from '../audio/sound-output.ts';

/** The instruments the apps' own sound offers. */
export type AppVoice = 'synth' | 'piano';

export const optionStyles: CSSResult = css`
  .options label,
  .options p {
    display: block;
    margin: 0 0 10px;
  }
  .note {
    color: #666;
    font-size: 0.9em;
  }
`;

const FETCHING = {
  no: '',
  yes: 'Fetching the piano…',
  failed: 'The piano could not be fetched.',
};

/** The switch for the page's own sound and the menu of its instruments. */
export function soundOptions(sound: SoundOutput<AppVoice>): TemplateResult {
  const state = sound.state.get();
  return html`
    <label>
      <input
        class="use-sound"
        type="checkbox"
        .checked=${live(state.enabled)}
        @change=${(event: Event) => sound.setEnabled((event.target as HTMLInputElement).checked)}
      />
      Play sound
    </label>
    <label>
      Instrument
      <select
        class="voice"
        .value=${live(state.chosen)}
        @change=${(event: Event) =>
          sound.choose((event.target as HTMLSelectElement).value === 'piano' ? 'piano' : 'synth')}
      >
        <option value="synth" ?selected=${state.chosen === 'synth'}>Synth</option>
        <option value="piano" ?selected=${state.chosen === 'piano'}>Piano</option>
      </select>
      <span class="note voice-note">${FETCHING[state.fetching]}</span>
    </label>
    ${state.chosen === 'piano' ? html`<p class="note credit">${PIANO_CREDIT}</p>` : nothing}
  `;
}

/** One direction of MIDI as the options show it. */
export interface MidiOption {
  /** What the switch says: "Use MIDI output". */
  readonly label: string;
  /** What the menu of devices is called for a screen reader: "MIDI output". */
  readonly menuLabel: string;
  /** The classes of the switch, of the menu and of the line of text, for a page to style and a test to find. */
  readonly classes: { readonly use: string; readonly menu: string; readonly note: string };
  readonly state: MidiState;
  turnOn(): void;
  turnOff(): void;
  choose(id: string): void;
}

/** How things stand with MIDI, in words; nothing to say while all is well. */
export function midiNote(state: MidiState): string {
  switch (state.status) {
    case 'unsupported':
      return 'This browser has no MIDI.';
    case 'connecting':
      return state.slow
        ? 'The browser is taking long to answer. It may be asking you for permission, or looking for devices.'
        : 'Asking the browser…';
    case 'refused':
      return `The browser refused: ${state.message}`;
    case 'on':
      return state.ports.length === 0 ? 'No MIDI device is connected.' : '';
    default:
      return '';
  }
}

/** The switch, the menu of devices and the line of text for MIDI output, or for MIDI input. */
export function midiOptions(option: MidiOption): TemplateResult {
  const { state, classes } = option;
  const ports = state.status === 'on' ? state.ports : [];
  return html`
    <label>
      <input
        class=${classes.use}
        type="checkbox"
        .checked=${live(state.status === 'on' || state.status === 'connecting')}
        @change=${(event: Event) => {
          if ((event.target as HTMLInputElement).checked) {
            option.turnOn();
          } else {
            option.turnOff();
          }
        }}
      />
      ${option.label}
    </label>
    <label>
      <select
        class=${classes.menu}
        aria-label=${option.menuLabel}
        ?disabled=${ports.length === 0}
        @change=${(event: Event) => option.choose((event.target as HTMLSelectElement).value)}
      >
        ${ports.map(
          (port) =>
            html`<option value=${port.id} ?selected=${state.status === 'on' && state.portId === port.id}>
              ${port.name}
            </option>`,
        )}
      </select>
    </label>
    <p class="note ${classes.note}" role="status">${midiNote(state)}</p>
  `;
}

/** MIDI output as the options of every app show it. */
export function midiOutputOption(midi: {
  readonly state: { get(): MidiState };
  turnOn(): void;
  turnOff(): void;
  chooseOutput(id: string): void;
}): MidiOption {
  return {
    label: 'Use MIDI output',
    menuLabel: 'MIDI output',
    classes: { use: 'use-midi', menu: 'midi-output', note: 'midi-note' },
    state: midi.state.get(),
    turnOn: midi.turnOn,
    turnOff: midi.turnOff,
    choose: midi.chooseOutput,
  };
}
