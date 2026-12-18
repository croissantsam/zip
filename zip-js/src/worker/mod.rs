//! Dedicated web workers run in a second V8 context over the page isolate.
//!
//! A worker has its own global and its own classes, but shares the document
//! arena and the network of the page realm. The page creates one with
//! `new Worker(url)`: this module loads the script and its `importScripts`
//! through the worker script loader of the host, or the script loader when no
//! worker loader is set, installs the worker surface without the DOM, and
//! evaluates the script in the worker context. `self.postMessage` queues a message for the
//! page, and the page `Worker.postMessage` queues one for the worker; both
//! queues are delivered in a later turn of [`ScriptRealm::pump`](crate::ScriptRealm::pump).
//!
//! A worker timer delegates to the timer functions of the page realm, so the
//! compressed clock of a host sees it. The callback itself runs in the worker
//! context, as a worker task does, and a closed or terminated worker runs no
//! callback.
//!
//! Requests started by a worker are routed back to the worker context by the
//! network bridge of [`crate::net`], so a `fetch` or an `XMLHttpRequest` inside
//! a worker settles in the worker realm.
//!
//! The JavaScript lives under `worker/js/`: the minimal preamble, the
//! worker-only surface and the page-side `Worker` class. The Rust side lives in
//! `state.rs` (workers, timers and queues), `install.rs` (worker creation and
//! script loading) and `messaging.rs` (messages, termination and timers).

mod install;
mod messaging;
mod state;

use crate::ScriptError;
use crate::bindings::{error, set_function, string};
use v8::PinScope;

pub(crate) use state::{clear, current_worker_id, pump, with_worker_context};

use install::worker_create;
use messaging::{worker_post_to_worker, worker_terminate, worker_timer_fire};

/// The minimal worker global, installed before the shared feature modules.
const PREAMBLE: &str = include_str!("js/preamble.js");

/// The worker-only classes and methods, installed after the shared modules.
const SURFACE: &str = include_str!("js/surface.js");

/// The page-side `Worker` class and the delivery hooks of one realm.
const PAGE: &str = include_str!("js/page.js");

/// Installs the page-side `Worker` class and its host bridge in one realm.
pub(crate) fn install(scope: &mut PinScope<'_, '_>) -> Result<(), ScriptError> {
    let global = scope.get_current_context().global(scope);
    set_function(scope, global, "__zipWorkerCreate", worker_create);
    set_function(
        scope,
        global,
        "__zipWorkerPostToWorker",
        worker_post_to_worker,
    );
    set_function(scope, global, "__zipWorkerTerminate", worker_terminate);
    set_function(scope, global, "__zipWorkerTimerFire", worker_timer_fire);
    let source = string(scope, PAGE).ok_or_else(|| error("cannot allocate the workers"))?;
    let script = v8::Script::compile(scope, source, None)
        .ok_or_else(|| error("cannot compile the workers"))?;
    script
        .run(scope)
        .ok_or_else(|| error("cannot install the workers"))?;
    Ok(())
}
