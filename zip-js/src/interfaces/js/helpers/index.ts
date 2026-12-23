// Entry point of the DOM interface helpers bundle. The helper modules evaluate
// first; then the install modules run their prototype and global patches in
// the original order.
import './core-types';
import './tables-data';
import './form-state';
import './validation-patterns';
import './validity-state';
import './focus-inert';
import './interfaces-core';
import './focus-helpers';
import './links-activation';
import './forms-submit';
import './form-controls';
import './select-tables';
import './select-output';
import './validation-validity';
import './validity-details';
import './popovers-dialog';
import './dialog-close';
import './dialog-open';
import './install-00';
import './install-01';
import './install-02';
import './install-03';
import './install-04';
import './install-05';
import './install-06';

// The token list mixin accessors of `tokens` that belong on an interface
// prototype, such as `relList`, wait for the interfaces to exist.
import { host as zipHost } from 'zip:host';
const defineTokenInterfaceAccessors = (
  zipHost as unknown as { __zipDefineTokenInterfaceAccessors?: () => void }
).__zipDefineTokenInterfaceAccessors;
if (typeof defineTokenInterfaceAccessors === 'function') {
  defineTokenInterfaceAccessors();
}
