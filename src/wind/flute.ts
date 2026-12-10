/**
 * The entry of the flute app's page: it registers the elements of the library
 * and the app itself. The page holds one <ff-app> tag and nothing else.
 */

import '../ui/index.ts';
import { FfApp } from './ff-app.ts';

if (customElements.get('ff-app') === undefined) {
  customElements.define('ff-app', FfApp);
}

declare global {
  interface HTMLElementTagNameMap {
    'ff-app': FfApp;
  }
}
