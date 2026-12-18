//! Service worker storage surfaces: the Cache Storage API.
//!
//! `caches` is one store per page, shared by the page realm, its frame realms
//! and its worker realms. The store is a plain JavaScript object held here and
//! given to every realm of the page, so a cache created in the page is visible
//! in a frame or a worker without a copy. The API classes themselves are
//! installed in each realm by `sw.js`, over the `Request` and `Response`
//! internals that `net.js` exposes through `__zipNetBridge`.

use crate::ScriptError;
use std::cell::RefCell;
use v8::{ContextScope, Global, Local, Object, PinScope};

/// The JavaScript classes and functions of the Cache Storage API.
const SW: &str = concat!(
    include_str!("js/00-intro.js"),
    include_str!("js/10-entries.js"),
    include_str!("js/20-requests.js"),
    include_str!("js/30-cache.js"),
    include_str!("js/40-methods.js"),
    include_str!("js/50-storage.js"),
);

/// The shared cache store of the open page realm.
static STORE: crate::realm_local::RealmLocal<RefCell<Option<Global<Object>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Installs the Cache Storage classes and the shared store into one realm.
///
/// The first realm of a page makes the store; every later frame or worker
/// realm gets the same object, so the caches of one origin are one store.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let existing = STORE.with(|cell| cell.borrow().as_ref().map(|store| Local::new(scope, store)));
    let store = match existing {
        Some(store) => store,
        None => {
            let store = Object::new(scope);
            STORE.with(|cell| *cell.borrow_mut() = Some(Global::new(scope, store)));
            store
        }
    };
    let global = scope.get_current_context().global(scope);
    if let Some(key) = crate::bindings::string(scope, "__zipCacheStore") {
        global.set(scope, key.into(), store.into());
    }
    let source = crate::bindings::string(scope, SW)
        .ok_or_else(|| crate::bindings::error("cannot allocate the cache classes"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| crate::bindings::error("cannot compile the cache classes"))?;
    let scope = &mut ContextScope::new(scope, scope.get_current_context());
    script
        .run(scope)
        .ok_or_else(|| crate::bindings::error("cannot install the cache classes"))?;
    Ok(())
}

/// Releases the shared cache store when the page realm closes.
pub(crate) fn clear() {
    STORE.clear_active();
}
