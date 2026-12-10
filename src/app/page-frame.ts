/**
 * The frame of an app's page, the same for both apps: one column of sections
 * that fold away.
 */

import { type CSSResult, css, html, type TemplateResult } from 'lit';

export const pageStyles: CSSResult = css`
  :host {
    color: #222;
    display: block;
    font: 15px var(--cf-font, 'Fira Sans', system-ui, sans-serif);
    margin: 0 auto;
    max-width: 900px;
    padding: 20px 10px;
  }
  h1 {
    font-size: 1.7em;
    font-weight: normal;
    margin: 0 0 0.6em;
  }
  details {
    margin-bottom: 14px;
  }
  summary {
    background: #eee;
    cursor: pointer;
    font-size: 1.05em;
    padding: 5px;
  }
  .content {
    padding-top: 12px;
  }
  .centred {
    margin: 0 auto;
  }
  select,
  input,
  button {
    font: inherit;
  }
`;

/** One section of the page: a heading that folds the content away, open unless told otherwise. */
export function section(
  title: string,
  content: TemplateResult,
  open: boolean = true,
): TemplateResult {
  return html`
    <details ?open=${open}>
      <summary>${title}</summary>
      <div class="content">${content}</div>
    </details>
  `;
}
