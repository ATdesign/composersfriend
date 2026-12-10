/**
 * What the two staff elements draw alike: a sign, a head, a flag, a rest,
 * and the styles of all of them. <cf-staff-note> writes one note with them
 * and <cf-staff-chord> a chord.
 */

import { type CSSResult, css, svg, type TemplateResult } from 'lit';
import {
  HEAD_RX,
  HEAD_RY,
  type ScaledGlyph,
  type Stroke,
  type WrittenRest,
} from '../geometry/staff-note-geometry.ts';

export const staffStyles: CSSResult = css`
  .staff-line,
  .ledger,
  .stem,
  .bar-line {
    stroke: var(--_ink);
    stroke-width: 0.5px;
  }
  .clef,
  .accidental,
  .head,
  .dot,
  .flag,
  .rest.bar,
  .rest.blob {
    fill: var(--_ink);
  }
  .head.hollow {
    fill: var(--_paper);
    stroke: var(--_ink);
    stroke-width: 0.9px;
  }
  .rest.squiggle,
  .rest.stroke {
    fill: none;
    stroke: var(--_ink);
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 1.1px;
  }
  .rest.stroke {
    stroke-width: 0.8px;
  }
  .mark {
    fill: var(--_ink);
    font: bold 7px var(--_font);
    text-anchor: end;
  }
`;

/** A clef or an accidental, in its place. */
export function glyphShape(placed: ScaledGlyph, name: string): TemplateResult {
  const [a, b, c, d, e, f] = placed.glyph.matrix;
  return svg`<path class=${name} d=${placed.glyph.d} transform="translate(${placed.x} ${placed.y}) scale(${placed.scale}) matrix(${a} ${b} ${c} ${d} ${e} ${f})" />`;
}

export function lineShape(line: Stroke, name: string): TemplateResult {
  return svg`<line class=${name} x1=${line.x1} y1=${line.y1} x2=${line.x2} y2=${line.y2} />`;
}

/** The head of a note: an ellipse, tilted a little. */
export function headShape(
  at: { readonly x: number; readonly y: number },
  hollow: boolean,
): TemplateResult {
  return svg`<ellipse
    class="head ${hollow ? 'hollow' : ''}"
    cx=${at.x}
    cy=${at.y}
    rx=${HEAD_RX}
    ry=${HEAD_RY}
    transform="rotate(-20 ${at.x} ${at.y})"
  />`;
}

/** A flag: it leaves the end of the stem to the right and curls back towards the head. */
export function flagShape(
  at: { readonly x: number; readonly y: number },
  stemDirection: 1 | -1,
): TemplateResult {
  return svg`<path class="flag" d="M ${at.x} ${at.y} q 0.4 ${-stemDirection * 3.2} 4.2 ${-stemDirection * 5.6} q -1.6 ${stemDirection * 1.6} -4.2 ${stemDirection * 2.2}" />`;
}

export function dotShape(at: { readonly x: number; readonly y: number }): TemplateResult {
  return svg`<circle class="dot" cx=${at.x} cy=${at.y} r="0.8" />`;
}

/** A rest: a bar for the long ones, a squiggle for a quarter, hooks for the short ones. */
export function restShape(written: WrittenRest): TemplateResult {
  if (written.kind === 'bar') {
    const { box } = written;
    return svg`<rect class="rest bar" x=${box.x} y=${box.y} width=${box.width} height=${box.height} />`;
  }
  const { x, y } = written;
  if (written.kind === 'quarter') {
    return svg`<path class="rest squiggle" d="M ${x - 1.4} ${y - 6} L ${x + 1.6} ${y - 2.2} L ${x - 1.2} ${y + 0.8} L ${x + 1.4} ${y + 3.6} C ${x - 1.8} ${y + 2.4} ${x - 2.8} ${y + 5} ${x - 0.4} ${y + 6.6}" />`;
  }
  // One hook for an eighth rest, one more for each halving; a slanted stem joins them.
  const hooks = Array.from({ length: written.count }, (_, index) => y + index * 4);
  const last = y + (written.count - 1) * 4;
  return svg`
    <line class="rest stroke" x1=${x + 2.2} y1=${y - 1} x2=${x - 0.6} y2=${last + 7} />
    ${hooks.map(
      (hookY) => svg`
        <circle class="rest blob" cx=${x - 1.8} cy=${hookY} r="1" />
        <path class="rest stroke" d="M ${x - 1.8} ${hookY + 0.8} Q ${x + 0.4} ${hookY + 1} ${x + 1.9} ${hookY - 0.6}" />`,
    )}`;
}
