/**
 * The entry of the application page: it registers the elements of the library
 * and the app itself. The page holds one <cf-app> tag and nothing else.
 */

import '../ui/index.ts';
import { CfApp } from './cf-app.ts';

if (customElements.get('cf-app') === undefined) {
  customElements.define('cf-app', CfApp);
}

declare global {
  interface HTMLElementTagNameMap {
    'cf-app': CfApp;
  }
}
