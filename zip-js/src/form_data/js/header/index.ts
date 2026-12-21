// Entry point of the FormData bundle. Installs once per realm, in the original
// order: the submit hook, the FormData prototype and class, then the events.
import { installSubmit } from './submit';
import { installFormData } from './formdata-prototype';
import { installEvents } from './events';

const flag = globalThis as unknown as { __zipFormDataClasses?: boolean };
if (flag.__zipFormDataClasses !== true) {
  flag.__zipFormDataClasses = true;
  installSubmit();
  installFormData();
  installEvents();
}
