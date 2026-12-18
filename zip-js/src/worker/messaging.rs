use crate::bindings::string;
use v8::{
    Function, FunctionCallbackArguments, Global, Integer, Local, PinScope, ReturnValue, Value,
};

use super::install::load_worker_script;
use super::state::{PageEvent, STATE, Timer, current_worker_id};

/// Runs `__zipWorkerLoadScript`: returns the source of one worker resource.
pub(crate) fn worker_load_script(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let url = arguments.get(0).to_rust_string_lossy(scope);
    let page = arguments.get(1).to_rust_string_lossy(scope);
    let policy = arguments.get(2).to_rust_string_lossy(scope);
    let policy = if policy.is_empty() {
        "strict-origin-when-cross-origin"
    } else {
        policy.as_str()
    };
    if let Some((text, _, _, _)) =
        load_worker_script(&url, (!page.is_empty()).then_some(page.as_str()), policy)
        && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}

/// Runs `__zipWorkerPostMessage` of a worker: queues a message for the page.
fn detach_transfer_list(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) {
    let Ok(list) = Local::<v8::Array>::try_from(value) else {
        return;
    };
    let length = list.length();
    for index in 0..length {
        let Some(item) = list.get_index(scope, index) else {
            continue;
        };
        if let Ok(buffer) = Local::<v8::ArrayBuffer>::try_from(item) {
            let _ = buffer.detach(None);
        }
    }
}

pub(crate) fn worker_post_message(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let closed = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_none_or(|entry| entry.closed || entry.terminated)
    });
    if closed {
        return;
    }
    detach_transfer_list(scope, arguments.get(1));
    let data = Global::new(scope, arguments.get(0));
    STATE.with(|cell| {
        cell.borrow_mut()
            .to_page
            .push_back(PageEvent::Message { worker, data });
    });
}

/// Runs `__zipWorkerClose` of a worker: stops its tasks but keeps its queue.
pub(crate) fn worker_close(
    scope: &mut PinScope<'_, '_>,
    _arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    STATE.with(|cell| {
        if let Some(entry) = cell.borrow_mut().workers.get_mut(&worker) {
            entry.closed = true;
        }
    });
    clear_worker_timers(scope, worker);
}

/// Runs `__zipWorkerPostToWorker` on the page: queues a message for a worker.
pub(crate) fn worker_post_to_worker(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    let open = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| !entry.closed && !entry.terminated)
    });
    if !open {
        return;
    }
    detach_transfer_list(scope, arguments.get(2));
    let data = Global::new(scope, arguments.get(1));
    STATE.with(|cell| {
        cell.borrow_mut().to_worker.push_back((worker, data));
    });
}

/// Runs `__zipWorkerTerminate` on the page: stops a worker and drops its queue.
pub(crate) fn worker_terminate(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        if let Some(entry) = state.workers.get_mut(&worker) {
            entry.closed = true;
            entry.terminated = true;
        }
        state.to_worker.retain(|(id, _)| *id != worker);
        state.to_page.retain(|event| match event {
            PageEvent::Message { worker: id, .. } | PageEvent::Error { worker: id, .. } => {
                *id != worker
            }
        });
    });
    clear_worker_timers(scope, worker);
}

fn clear_worker_timers(scope: &mut PinScope<'_, '_>, worker: u64) {
    STATE.with(|cell| {
        cell.borrow_mut()
            .timers
            .retain(|_, timer| timer.worker != worker);
    });
    page_clear_all_timers(scope, worker);
}

/// Runs `__zipWorkerSetTimer` of a worker: stores the callback and arms a page timer.
pub(crate) fn worker_set_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(callback) = Local::<Function>::try_from(arguments.get(0)).ok() else {
        return;
    };
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let delay = arguments
        .get(1)
        .number_value(scope)
        .unwrap_or(0.0)
        .clamp(0.0, 4_294_967_295.0);
    let repeat = arguments.get(2).boolean_value(scope);
    let token = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_token += 1;
        state.next_token
    });
    STATE.with(|cell| {
        cell.borrow_mut().timers.insert(
            token,
            Timer {
                worker,
                callback: Global::new(scope, callback),
                repeat,
            },
        );
    });
    if !page_set_timer(scope, worker, token, delay, repeat) {
        STATE.with(|cell| {
            cell.borrow_mut().timers.remove(&token);
        });
        return;
    }
    return_value.set(v8::Number::new(scope, token as f64).into());
}

/// Runs `__zipWorkerClearTimer` of a worker: drops one timer.
pub(crate) fn worker_clear_timer(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let token = raw as u64;
    let timer = STATE.with(|cell| cell.borrow_mut().timers.remove(&token));
    let Some(timer) = timer else {
        return;
    };
    page_clear_timer(scope, timer.worker, token);
}

/// Runs `__zipWorkerTimerFire` on the page: calls one timer in its worker.
pub(crate) fn worker_timer_fire(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let token = raw as u64;
    let repeat = STATE.with(|cell| cell.borrow().timers.get(&token).map(|timer| timer.repeat));
    let entry = match repeat {
        Some(true) => STATE.with(|cell| {
            let state = cell.borrow();
            state
                .timers
                .get(&token)
                .map(|timer| (timer.worker, Local::new(scope, &timer.callback)))
        }),
        Some(false) => STATE.with(|cell| {
            cell.borrow_mut().timers.remove(&token).map(|timer| {
                let worker = timer.worker;
                (worker, Local::new(scope, &timer.callback))
            })
        }),
        None => None,
    };
    let Some((worker, callback)) = entry else {
        return;
    };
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
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    callback.call(&try_catch, global.into(), &[]);
}

fn page_set_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    token: u64,
    delay: f64,
    repeat: bool,
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipWorkerPageSetTimer") else {
        return false;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return false;
    };
    let Ok(function) = Local::<Function>::try_from(value) else {
        return false;
    };
    let arguments = [
        Integer::new(scope, worker as i32).into(),
        Integer::new(scope, token as i32).into(),
        v8::Number::new(scope, delay).into(),
        v8::Boolean::new(scope, repeat).into(),
    ];
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function
        .call(&try_catch, global.into(), &arguments)
        .is_some()
}

fn call_page_timer(
    scope: &mut PinScope<'_, '_>,
    worker: u64,
    name: &str,
    token: Option<u64>,
) -> bool {
    let context = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .map(|entry| Local::new(scope, &entry.page_context))
    });
    let Some(context) = context else {
        return false;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, name) else {
        return false;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return false;
    };
    let Ok(function) = Local::<Function>::try_from(value) else {
        return false;
    };
    let argument = Integer::new(scope, token.unwrap_or(worker) as i32).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function
        .call(&try_catch, global.into(), &[argument])
        .is_some()
}

fn page_clear_timer(scope: &mut PinScope<'_, '_>, worker: u64, token: u64) -> bool {
    call_page_timer(scope, worker, "__zipWorkerPageClearTimer", Some(token))
}

fn page_clear_all_timers(scope: &mut PinScope<'_, '_>, worker: u64) -> bool {
    call_page_timer(scope, worker, "__zipWorkerClearTimers", None)
}
