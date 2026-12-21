export interface CustomNode {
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
export interface CustomDoc extends CustomNode {
  defaultView?: CustomView | null;
}
export interface CustomView {
  customElements?: unknown;
  __zipCustomElementUpgradeCandidate?: (element: CustomNode) => CustomState | undefined;
}
export interface CustomCallback {
  (this: CustomNode): unknown;
}
export interface CustomCallbacks {
  connected: CustomCallback | null;
  disconnected: CustomCallback | null;
  connectedMove: CustomCallback | null;
  attributeChanged: CustomCallback | null;
}
export interface CustomDefinition {
  name: string;
  ctor: { prototype: object; formAssociated?: boolean };
  extends: string | null;
  registry: object;
  callbacks: CustomCallbacks;
}
export interface CustomState {
  state: string;
  def: CustomDefinition | undefined;
  registry: object;
  connected?: boolean;
}
export interface CustomRegistryRecord {
  registry: object;
  definitions: Map<string, CustomDefinition>;
  constructors: Map<unknown, CustomDefinition>;
  waiting: Map<string, ((ctor: unknown) => void)[]>;
  roots: Set<CustomNode>;
}

export interface CustomHookElement extends CustomNode {}
export interface CustomHookOptions {
  customElementRegistry?: unknown;
  is?: unknown;
}
export interface CustomHookNodes {
  length: number;
  [index: number]: CustomHookElement | object | null | undefined;
}
