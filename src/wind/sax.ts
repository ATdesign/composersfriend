/**
 * The entry of the sax app's page: it registers the elements of the library
 * and the app itself. The page holds one <sf-app> tag and nothing else.
 */

import '../ui/index.ts';
import { SfApp } from './sf-app.ts';

if (customElements.get('sf-app') === undefined) {
  customElements.define('sf-app', SfApp);
}

declare global {
  interface HTMLElementTagNameMap {
    'sf-app': SfApp;
  }
}
