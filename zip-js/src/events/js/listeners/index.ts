// Entry point of the DOM event bundle: `Event`, `CustomEvent`, `EventTarget`
// and the other event interfaces over the existing DOM wrappers.
//
// The modules install their globals at import in the original order of the old
// single file: the report hook, the event classes, the node and window targets,
// the event handler IDL attributes, and the network event sources.

import { host as zipHost } from 'zip:host';
import { installReportHook, installWindowEventHooks } from './state';
import './dispatch';
import './file-reader';
import './event';
import './input-device-capabilities';
import './ui-events';
import './event-classes';
import './node-target';
import './handlers';
import './sources';

installReportHook();
installWindowEventHooks();

if (!(zipHost as unknown as { __zipEventsInstalled?: boolean }).__zipEventsInstalled) {
  (zipHost as unknown as { __zipEventsInstalled: boolean }).__zipEventsInstalled = true;
}
