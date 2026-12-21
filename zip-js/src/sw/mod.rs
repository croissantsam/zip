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

/// The shared cache store of the open page realm.
static STORE: crate::realm_local::RealmLocal<RefCell<Option<Global<Object>>>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Registers the Cache Storage globals for lazy loading.
///
/// A read of `caches`, `CacheStorage` or `Cache` runs [`install`] the first
/// time.
pub(crate) fn install_lazy(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    crate::js_modules::register_lazy(scope, &["caches", "CacheStorage", "Cache"], install);
    Ok(())
}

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
    if let Some(host) = crate::js_modules::host(scope)
        && let Some(key) = crate::bindings::string(scope, "__zipCacheStore")
    {
        host.set(scope, key.into(), store.into());
    }
    let scope = &mut ContextScope::new(scope, scope.get_current_context());
    crate::js_modules::run(scope, "src/sw/js/00-intro.js")
}

/// Releases the shared cache store when the page realm closes.
pub(crate) fn clear() {
    STORE.clear_active();
}
