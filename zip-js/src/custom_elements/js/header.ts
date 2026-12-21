(function () {
  'use strict';

  if ((globalThis as unknown as { __zipCustomElementClasses: boolean }).__zipCustomElementClasses === true) {
    return;
  }
  (globalThis as unknown as { __zipCustomElementClasses: boolean }).__zipCustomElementClasses = true;

  interface CustomNode {
    nodeType?: number;
    namespaceURI?: string;
    localName?: string;
    firstChild: CustomNode | null;
    nextSibling: CustomNode | null;
    parentNode?: CustomNode | null;
    ownerDocument?: CustomDoc | null;
    content?: CustomNode | null;
    __zipDefaultRegistry?: CustomNode | null;
    getAttribute?: (name: string) => string | null;
    isConnected?: boolean;
    setAttribute: (name: string, value: string) => void;
  }
  interface CustomDoc extends CustomNode {
    defaultView?: CustomView | null;
  }
  interface CustomView {
    customElements?: unknown;
    __zipCustomElementUpgradeCandidate?: (element: CustomNode) => CustomState | undefined;
  }
  interface CustomCallback {
    (this: CustomNode): unknown;
  }
  interface CustomCallbacks {
    connected: CustomCallback | null;
    disconnected: CustomCallback | null;
    connectedMove: CustomCallback | null;
    attributeChanged: CustomCallback | null;
  }
  interface CustomDefinition {
    name: string;
    ctor: { prototype: object; formAssociated?: boolean };
    extends: string | null;
    registry: object;
    callbacks: CustomCallbacks;
  }
  interface CustomState {
    state: string;
    def: CustomDefinition | undefined;
    registry: object;
    connected?: boolean;
  }
  interface CustomRegistryRecord {
    registry: object;
    definitions: Map<string, CustomDefinition>;
    constructors: Map<unknown, CustomDefinition>;
    waiting: Map<string, ((ctor: unknown) => void)[]>;
    roots: Set<CustomNode>;
  }

