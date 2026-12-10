/**
 * The frame of an app's page, the same for every app of the site: the links
 * from one app to the others, and one column of sections that fold away.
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
    margin: 0 0 0.3em;
  }
  .apps {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 18px;
    margin: 0 0 1em;
  }
  .apps .here {
    font-weight: bold;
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

/** The apps of the site, by the names code calls them. */
export type AppName = 'composer' | 'sax' | 'flute';

/** Each app's name on the page and the folder it lives in, from the site's start page. */
const APPS: readonly { readonly name: AppName; readonly title: string; readonly path: string }[] = [
  { name: 'composer', title: "Composer's Friend", path: '' },
  { name: 'sax', title: "Sax Player's Friend", path: 'sax/' },
  { name: 'flute', title: "Flute Player's Friend", path: 'flute/' },
];

/**
 * The links between the apps of the site, with the app the page is shown as
 * the place one is at. `home` is the address of the site's start page as
 * seen from the page, ending in a slash: "./" there, "../" one folder down.
 */
export function appLinks(current: AppName, home: string): TemplateResult {
  return html`
    <nav class="apps" aria-label="The apps of this site">
      ${APPS.map((app) =>
        app.name === current
          ? html`<span class="here" aria-current="page">${app.title}</span>`
          : html`<a href="${home}${app.path}">${app.title}</a>`,
      )}
    </nav>
  `;
}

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
