/**
 * What every element of the library has in common: it draws from a bus and is
 * drawn again whenever the bus says something new.
 *
 * An element always has a bus. The page may give it one, by name or as an
 * object; otherwise it makes one of its own, so that a single element on an
 * otherwise empty page works: a fretboard alone still marks the notes that
 * are clicked on it.
 */

import { LitElement, type PropertyDeclarations, type PropertyValues } from 'lit';
import { createInstrumentBus, type InstrumentBus, type Unsubscribe } from '../core/index.ts';
import { sharedBus } from './shared-bus.ts';

/**
 * A key handler for things that act as buttons without being <button>: it
 * runs the handler for Enter and for the space bar, as a button does.
 */
export function onPress(handler: () => void): (event: KeyboardEvent) => void {
  return (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handler();
    }
  };
}

export class BusElement extends LitElement {
  static override properties: PropertyDeclarations = {
    bus: {},
  };

  /**
   * The bus to draw from: the name of a shared one (see sharedBus), a bus
   * object, or null for a bus of the element's own.
   */
  declare bus: string | InstrumentBus | null;

  /** The element's own bus, made when it is first needed. */
  #ownBus: InstrumentBus | null = null;
  /** The bus the element listens to at the moment, and the ways to stop. */
  #heard: InstrumentBus | null = null;
  #stopListening: Unsubscribe[] = [];

  constructor() {
    super();
    this.bus = null;
  }

  /** The bus the element draws from and writes to. */
  get activeBus(): InstrumentBus {
    if (typeof this.bus === 'string') {
      return sharedBus(this.bus);
    }
    if (this.bus !== null) {
      return this.bus;
    }
    this.#ownBus ??= createInstrumentBus();
    return this.#ownBus;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#listen();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#forget();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has('bus')) {
      this.#listen();
    }
  }

  /** Sends an event that crosses shadow roots, so a page can listen for it on any ancestor. */
  protected announce<Detail>(type: string, detail: Detail): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #listen(): void {
    const bus = this.activeBus;
    if (bus === this.#heard) {
      return;
    }
    this.#forget();
    const redraw = (): void => this.requestUpdate();
    this.#heard = bus;
    this.#stopListening = [
      bus.display.subscribe(redraw),
      bus.key.subscribe(redraw),
      bus.scale.subscribe(redraw),
      bus.pentatonic.subscribe(redraw),
    ];
  }

  #forget(): void {
    for (const stop of this.#stopListening) {
      stop();
    }
    this.#stopListening = [];
    this.#heard = null;
  }
}
