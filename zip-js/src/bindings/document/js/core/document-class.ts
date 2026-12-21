export function Document() {
  if (new.target === undefined) {
    throw new TypeError("Document is not constructible without 'new'");
  }
  return globalThis.__zipNewDocument();
}
