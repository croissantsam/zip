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

pub(super) struct SharedWorker {
    pub(super) id: u64,
    pub(super) is_module: bool,
    pub(super) credentials: String,
    pub(super) extended_lifetime: bool,
}

pub(super) struct BroadcastChannelState {
    pub(super) name: String,
    pub(super) context: Global<Context>,
    pub(super) closed: bool,
}

pub(super) enum PageEvent {
    Message {
        worker: u64,
        client: Option<u64>,
        data: Vec<u8>,
        ports: Vec<Global<Value>>,
    },
    Error {
        worker: u64,
        message: String,
        filename: String,
        lineno: u32,
        colno: u32,
    },
    PlainError {
        worker: u64,
    },
}

#[derive(Default)]
pub(super) struct State {
    pub(super) next_id: u64,
    pub(super) next_token: u64,
    pub(super) workers: HashMap<u64, Worker>,
    pub(super) timers: HashMap<u64, Timer>,
    pub(super) to_page: VecDeque<PageEvent>,
    #[allow(clippy::type_complexity)]
    pub(super) to_worker: VecDeque<(u64, u64, Vec<u8>, Vec<Global<Value>>)>,
    pub(super) next_client_id: u64,
    pub(super) shared_clients: HashMap<u64, u64>,
    pub(super) client_contexts: HashMap<u64, Global<Context>>,
    pub(super) shared_registry: HashMap<String, SharedWorker>,
    pub(super) next_shared_id: u32,
    pub(super) shared_buffers: HashMap<u32, Global<v8::SharedArrayBuffer>>,
    pub(super) next_broadcast_id: u64,
    pub(super) broadcast_channels: HashMap<u64, BroadcastChannelState>,
    pub(super) broadcast_queue: VecDeque<(u64, Vec<u8>)>,
    pub(super) locks_bus: Option<Global<v8::Object>>,
    pub(super) locks_release: Option<Global<Function>>,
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
        if let Some((worker, client, data, ports)) = worker_event {
            deliver_worker_message(scope, worker, client, data, ports);
            count += 1;
            continue;
        }
        let broadcast_event = STATE.with(|cell| cell.borrow_mut().broadcast_queue.pop_front());
        if let Some((channel, data)) = broadcast_event {
            super::messaging::deliver_broadcast(scope, channel, data);
            count += 1;
            continue;
        }
        break;
    }
    count
}

fn deliver_page_event(scope: &mut PinScope<'_, '_>, event: PageEvent) {
    let (worker, name) = match &event {
        PageEvent::Message { worker, .. } => (*worker, "__zipWorkerDeliver"),
        PageEvent::Error { worker, .. } => (*worker, "__zipWorkerDeliverError"),
        PageEvent::PlainError { worker } => (*worker, "__zipWorkerDeliverPlainError"),
    };
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let target = match &event {
            PageEvent::Message { client, .. } => client
                .and_then(|client| state.client_contexts.get(&client))
                .or_else(|| state.workers.get(&worker).map(|entry| &entry.page_context)),
            _ => state.workers.get(&worker).map(|entry| &entry.page_context),
        };
        target.map(|context| Local::new(scope, context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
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
    let mut arguments = vec![id];
    match event {
        PageEvent::Message {
            data,
            ports,
            client,
            ..
        } => {
            let Some(value) = super::messaging::deserialize_message(scope, &data) else {
                return;
            };
            arguments.push(value);
            let list = v8::Array::new(scope, ports.len() as i32);
            for (index, port) in ports.iter().enumerate() {
                list.set_index(scope, index as u32, Local::new(scope, port));
            }
            arguments.push(list.into());
            match client {
                Some(client) => arguments.push(Integer::new(scope, client as i32).into()),
                None => arguments.push(v8::undefined(scope).into()),
            }
        }
        PageEvent::Error {
            message,
            filename,
            lineno,
            colno,
            ..
        } => {
            let Some(message) = string(scope, &message) else {
                return;
            };
            let Some(filename) = string(scope, &filename) else {
                return;
            };
            arguments.push(message.into());
            arguments.push(filename.into());
            arguments.push(Integer::new(scope, lineno as i32).into());
            arguments.push(Integer::new(scope, colno as i32).into());
        }
        PageEvent::PlainError { .. } => {}
    }
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &arguments);
}

fn deliver_worker_message(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    client: u64,
    data: Vec<u8>,
    ports: Vec<Global<Value>>,
) {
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
    let Some(function) = crate::js_modules::lookup(scope, "__zipWorkerOnMessage") else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let Some(value) = super::messaging::deserialize_message(scope, &data) else {
        return;
    };
    let list = v8::Array::new(scope, ports.len() as i32);
    for (index, port) in ports.iter().enumerate() {
        list.set_index(scope, index as u32, Local::new(scope, port));
    }
    let list_value: v8::Local<'_, v8::Value> = list.into();
    let fallback = super::messaging::fallback_url(scope);
    let client = v8::Number::new(scope, client as f64).into();
    super::errors::run_catching(scope, &fallback, |scope| {
        function
            .call(scope, global.into(), &[value, list_value, client])
            .is_some()
    });
}
