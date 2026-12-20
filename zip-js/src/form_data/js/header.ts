(function () {
  'use strict';

  if ((globalThis.__zipFormDataClasses as unknown as boolean) === true) {
    return;
  }
  (globalThis as unknown as { __zipFormDataClasses: boolean }).__zipFormDataClasses = true;

