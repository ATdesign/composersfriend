/**
 * The space bar starts and stops playback on the pages of both apps. This
 * says where it must not: where it types or presses something.
 */

/** True for a place where the space bar types or presses something, so that it must not start playback. */
export function takesSpaceBar(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement || target instanceof SVGElement)) {
    return false;
  }
  return (
    target.matches('input, textarea, select, button, summary, [contenteditable]') ||
    target.closest('[role="button"], [role="slider"]') !== null
  );
}
