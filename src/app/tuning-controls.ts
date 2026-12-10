/**
 * The tuning menu of a stringed instrument, as every app shows it under a
 * fretboard: the tunings of the library, and a field for one of the user's own.
 *
 * It is drawn into the page of the app that uses it, and keeps no state: the
 * app holds a TuningState and is handed the next one on every change.
 */

import { type CSSResult, css, html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { parseTuning } from '../core/index.ts';
import { presetFor, type StringInstrument, tuningOptions } from './app-helpers.ts';

/** What an app knows about the tuning of one stringed instrument. */
export interface TuningState {
  /** The tuning the fretboard uses. It is always one that can be read. */
  readonly tuning: string;
  /** What stands in the field for a custom tuning while that field is open; null while it is closed. */
  readonly draft: string | null;
  /** Why the last custom tuning was turned down, or null. */
  readonly problem: string | null;
}

/** The value of the menu entry that opens the field for a tuning of the user's own. */
const CUSTOM = 'custom';

export const tuningStyles: CSSResult = css`
  .tuning {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    justify-content: center;
    margin-top: 10px;
  }
  .tuning select {
    max-width: 100%;
    width: 711px;
  }
  .problem {
    color: #c00;
    flex-basis: 100%;
    margin: 0;
    text-align: center;
  }
`;

/** The state of an instrument that starts in the given tuning. */
export function tuningAtStart(tuning: string): TuningState {
  return { tuning, draft: null, problem: null };
}

function chosen(state: TuningState, value: string): TuningState {
  return value === CUSTOM
    ? // The field opens with the tuning in use, ready to be changed.
      { ...state, draft: state.tuning, problem: null }
    : tuningAtStart(value);
}

function customApplied(state: TuningState): TuningState {
  // The field shows the tuning in use while nothing was typed into it.
  const draft = (state.draft ?? state.tuning).trim();
  const read = parseTuning(draft);
  return read.ok
    ? { tuning: draft, draft, problem: null }
    : // The fretboard keeps the tuning it has; the field keeps what was typed, to be put right.
      { ...state, problem: read.message };
}

/** Draws the menu. `change` is called with the state that follows from what the user did. */
export function tuningControls(
  instrument: StringInstrument,
  state: TuningState,
  change: (next: TuningState) => void,
): TemplateResult {
  const preset = presetFor(instrument, state.tuning);
  const isCustom = state.draft !== null || preset === null;
  const draft = state.draft ?? state.tuning;
  return html`
    <div class="tuning" data-instrument=${instrument}>
      <select
        aria-label="Tuning of the ${instrument}"
        .value=${live(preset === null || state.draft !== null ? CUSTOM : preset)}
        @change=${(event: Event) => change(chosen(state, (event.target as HTMLSelectElement).value))}
      >
        ${tuningOptions(instrument).map(
          (option) =>
            html`<option value=${option.value} ?selected=${!isCustom && option.value === preset}>
              ${option.label}
            </option>`,
        )}
        <option value=${CUSTOM} ?selected=${isCustom}>&gt; Custom tuning</option>
      </select>
      ${
        isCustom
          ? html`
              <input
                class="custom"
                aria-label="Custom tuning of the ${instrument}, lowest string first"
                .value=${live(draft)}
                @input=${(event: Event) =>
                  change({ ...state, draft: (event.target as HTMLInputElement).value })}
                @keydown=${(event: KeyboardEvent) => {
                  if (event.key === 'Enter') {
                    change(customApplied(state));
                  }
                }}
              />
              <button class="apply" type="button" @click=${() => change(customApplied(state))}>Use</button>
              <button
                class="cancel"
                type="button"
                @click=${() => change({ ...state, draft: null, problem: null })}
              >
                Cancel
              </button>
            `
          : nothing
      }
      ${state.problem === null ? nothing : html`<p class="problem" role="alert">${state.problem}</p>`}
    </div>
  `;
}
