// XPath 1.0 over the DOM bindings, and the `XPathResult` object.
import { installResult } from './result';
import { installDocument } from './document';

export function install(): void {
  const flag = globalThis as unknown as { __zipXPathInstalled?: boolean };
  if (flag.__zipXPathInstalled === true) {
    return;
  }
  flag.__zipXPathInstalled = true;
  installResult();
  installDocument();
}

install();
