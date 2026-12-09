/**
 * Helpers for the tests that run in a browser: putting elements on the page,
 * waiting until they have drawn themselves, and looking inside them.
 */

import type { LitElement } from 'lit';
import '../index.ts';

let counter = 0;

/** A bus name no other test uses, so that tests do not hear each other. */
export function freshBusName(): string {
  counter += 1;
  return `test-bus-${counter}`;
}

/** Every element of the library under a node, also those inside the shadow roots of others. */
function libraryElements(root: ParentNode): LitElement[] {
  const found: LitElement[] = [];
  for (const element of root.querySelectorAll<LitElement>('*')) {
    if (element.tagName.toLowerCase().startsWith('cf-') && 'updateComplete' in element) {
      found.push(element);
    }
    if (element.shadowRoot !== null) {
      found.push(...libraryElements(element.shadowRoot));
    }
  }
  return found;
}

/**
 * Waits until every element of the library under the given node has drawn
 * itself, and once more for what the first drawing set in motion: an element
 * that draws another, or hands it something new.
 */
export async function settled(root: ParentNode = document): Promise<void> {
  for (let round = 0; round < 3; round += 1) {
    await Promise.all(libraryElements(root).map((element) => element.updateComplete));
  }
}

/** Puts markup on the page, in a box of its own, and waits until its elements have drawn themselves. */
export async function mount(markup: string): Promise<HTMLDivElement> {
  const box = document.createElement('div');
  box.dataset.testBox = '';
  box.innerHTML = markup;
  document.body.append(box);
  await settled(box);
  return box;
}

/** Takes everything the tests put on the page away again. */
export function clearPage(): void {
  for (const box of document.querySelectorAll('[data-test-box]')) {
    box.remove();
  }
}

/** The one element on the page, or under a node, that matches; an error when there is none. */
export function the<E extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
): E {
  const found = root.querySelector<E>(selector);
  if (found === null) {
    throw new Error(`the page has nothing that matches "${selector}"`);
  }
  return found;
}

/** The one element in a shadow root that matches, or an error that says what was looked for. */
export function inside<E extends Element = SVGElement>(host: Element, selector: string): E {
  const found = host.shadowRoot?.querySelector<E>(selector);
  if (found === null || found === undefined) {
    throw new Error(`<${host.tagName.toLowerCase()}> draws nothing that matches "${selector}"`);
  }
  return found;
}

/** Every element in a shadow root that matches. */
export function allInside<E extends Element = SVGElement>(host: Element, selector: string): E[] {
  return [...(host.shadowRoot?.querySelectorAll<E>(selector) ?? [])];
}

/** Clicks an element the way a script can, and waits for the redraw. */
export async function click(target: Element): Promise<void> {
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
  await settled();
}

/** Collects the events of a type that reach the page, with their details. */
export function heard<Detail>(type: string): Detail[] {
  const details: Detail[] = [];
  const listener = (event: Event): void => {
    details.push((event as CustomEvent<Detail>).detail);
  };
  document.addEventListener(type, listener);
  stopHearing.push(() => document.removeEventListener(type, listener));
  return details;
}

const stopHearing: (() => void)[] = [];

/** Stops every collection started with heard(). */
export function stopAllHearing(): void {
  for (const stop of stopHearing.splice(0)) {
    stop();
  }
}
