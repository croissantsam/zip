(function () {
  'use strict';

  if ((globalThis as unknown as { __zipCustomElementClasses: boolean }).__zipCustomElementClasses === true) {
    return;
  }
  (globalThis as unknown as { __zipCustomElementClasses: boolean }).__zipCustomElementClasses = true;

