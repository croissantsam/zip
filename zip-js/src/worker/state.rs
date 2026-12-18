use crate::bindings::string;
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use v8::{Context, Function, Global, Integer, Local, PinScope, Value};

pub(super) struct Timer {
    pub(super) worker: u64,
    pub(super) callback: Global<Function>,
    pub(super) repeat: bool,
}

pub(super) struct Worker {
    pub(super) context: Global<Context>,
    pub(super) page_context: Global<Context>,
    pub(super) closed: bool,
    pub(super) terminated: bool,
}

pub(super) enum PageEvent {
    Message { worker: u64, data: Global<Value> },
    Error { worker: u64, message: String },
}

#[derive(Default)]
pub(super) struct State {
    pub(super) next_id: u64,
    pub(super) next_token: u64,
    pub(super) workers: HashMap<u64, Worker>,
    pub(super) timers: HashMap<u64, Timer>,
    pub(super) to_page: VecDeque<PageEvent>,
    pub(super) to_worker: VecDeque<(u64, Global<Value>)>,
}

pub(super) static STATE: crate::realm_local::RealmLocal<RefCell<State>> =
    crate::realm_local::RealmLocal::new(Default::default);

/// Returns the worker that owns the current V8 context, when there is one.
pub(crate) fn current_worker_id(scope: &PinScope<'_, '_>) -> Option<u64> {
    let current = scope.get_current_context();
    STATE.with(|cell| {
        cell.borrow()
            .workers
            .iter()
            .find(|(_, worker)| Local::new(scope, &worker.context) == current)
            .map(|(id, _)| *id)
    })
}

/// Runs `run` in the V8 context of `worker`, when that worker exists.
pub(crate) fn with_worker_context(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    run: impl FnOnce(&mut PinScope<'_, '_>),
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    run(scope);
    true
}

/// Releases the workers and the timers of the closed realm.
///
/// A worker context and its callbacks belong to the isolate of the page, so
/// they go away before it does: a handle of a disposed isolate cannot be read
/// in the next realm of the thread.
pub(crate) fn clear() {
    STATE.clear_active();
}

/// Delivers queued worker messages in the current turn of the event loop.
pub(crate) fn pump(scope: &mut PinScope<'_, '_>) -> usize {
    let mut count = 0;
    // A bounded batch keeps a message ping-pong from holding the isolate in one
    // turn; the remaining messages arrive on the next pump.
    for _ in 0..256 {
        let page_event = STATE.with(|cell| cell.borrow_mut().to_page.pop_front());
        if let Some(event) = page_event {
            deliver_page_event(scope, event);
            count += 1;
            continue;
        }
        let worker_event = STATE.with(|cell| cell.borrow_mut().to_worker.pop_front());
        if let Some((worker, data)) = worker_event {
            deliver_worker_message(scope, worker, data);
            count += 1;
            continue;
        }
        break;
    }
    count
}

fn deliver_page_event(scope: &mut PinScope<'_, '_>, event: PageEvent) {
    let (worker, data, message) = match event {
        PageEvent::Message { worker, data } => (worker, Some(data), None),
        PageEvent::Error { worker, message } => (worker, None, Some(message)),
    };
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let (name, value) = if let Some(data) = data {
        let value = Local::new(scope, &data);
        ("__zipWorkerDeliver", value)
    } else {
        let text = message.unwrap_or_default();
        let Some(value) = string(scope, &text) else {
            return;
        };
        ("__zipWorkerDeliverError", value.into())
    };
    let Some(key) = string(scope, name) else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let id = Integer::new(scope, worker as i32).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[id, value]);
}

fn deliver_worker_message(scope: &mut PinScope<'_, '_>, worker: u64, data: Global<Value>) {
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.workers.get(&worker)?;
        if entry.closed || entry.terminated {
            return None;
        }
        Some(Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipWorkerOnMessage") else {
        return;
    };
    let Some(function) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let value = Local::new(scope, &data);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[value]);
}

