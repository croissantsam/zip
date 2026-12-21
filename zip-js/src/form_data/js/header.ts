(function () {
  'use strict';

  if ((globalThis.__zipFormDataClasses as unknown as boolean) === true) {
    return;
  }
  (globalThis as unknown as { __zipFormDataClasses: boolean }).__zipFormDataClasses = true;

  interface FormOption { selected?: boolean; value?: unknown; }
  interface FileListLike { length: number; [index: number]: unknown; }
  interface FormOwnerDocument { URL?: string; baseURI?: string; characterSet?: string; }
  interface FormControlLike {
    value?: unknown;
    checked?: boolean;
    disabled?: boolean;
    name?: string | null;
    type?: string | null;
    localName?: string | null;
    nodeName?: string | null;
    textContent?: string | null;
    nodeType?: number;
    parentNode?: FormControlLike | null;
    getAttribute?: (name: string) => unknown;
    form?: FormControlLike | null;
    files?: FileListLike | null;
    options?: FormOption[] | ArrayLike<FormOption> | null;
    selected?: boolean;
    elements?: ArrayLike<FormControlLike> | null;
    querySelectorAll?: (selector: string) => ArrayLike<FormControlLike> | null;
    contains?: (node: unknown) => boolean;
    id?: string;
    dispatchEvent?: (event: unknown) => boolean;
    ownerDocument?: FormOwnerDocument | null;
    acceptCharset?: string;
    enctype?: string;
    method?: string | null;
    target?: string | null;
  }
  type FormEntry = [string, unknown];
  interface FormEntryIterator { next(): { done: boolean; value: FormEntry }; }
  interface FormDataLike {
    entries(): FormEntryIterator;
    get(name: string): unknown;
    append(name: unknown, value: unknown): void;
  }
