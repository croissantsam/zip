use super::timers::clear_worker_timers;
use super::*;

fn post_failure(scope: &mut PinScope<'_, '_>) {
    let Some(message) = string(scope, "DataCloneError: The object could not be cloned.") else {
        return;
    };
    let error = v8::Exception::error(scope, message);
    scope.throw_exception(error);
}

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
    let credentials = crate::js_modules::host(scope)
        .and_then(|host| {
            let key = string(scope, "__zipWorkerCredentials")?;
            let value = host.get(scope, key.into())?;
            Some(value.to_rust_string_lossy(scope))
        })
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "same-origin".to_owned());
    let destination = arguments.get(3).to_rust_string_lossy(scope);
    let destination = if destination.is_empty() {
        "worker".to_owned()
    } else {
        destination
    };
    let mode = arguments.get(4).to_rust_string_lossy(scope);
    let mode = if mode.is_empty() {
        "same-origin".to_owned()
    } else {
        mode
    };
    if let Some((text, _, _, _)) = load_worker_script(
        &url,
        (!page.is_empty()).then_some(page.as_str()),
        policy,
        &credentials,
        &destination,
        &mode,
    ) && let Some(value) = string(scope, &text)
    {
        return_value.set(value.into());
    }
}

/// Returns the URL of the worker script when the realm records one.
pub(crate) fn fallback_url(scope: &mut PinScope<'_, '_>) -> String {
    crate::js_modules::host(scope)
        .and_then(|host| {
            let key = string(scope, "__zipWorkerUrl")?;
            let value = host.get(scope, key.into())?;
            (!value.is_undefined()).then(|| value.to_rust_string_lossy(scope))
        })
        .unwrap_or_default()
}

/// Runs `__zipWorkerPostMessage` of a worker: queues a message for the page.
fn read_ports(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Vec<Global<Value>> {
    let Ok(list) = Local::<v8::Array>::try_from(value) else {
        return Vec::new();
    };
    let mut ports = Vec::new();
    for index in 0..list.length() {
        if let Some(item) = list.get_index(scope, index) {
            ports.push(Global::new(scope, item));
        }
    }
    ports
}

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
            .is_none_or(|entry| entry.terminated)
    });
    if closed {
        return;
    }
    let ports = read_ports(scope, arguments.get(2));
    let data = match serialize_message(scope, arguments.get(0)) {
        Encoded::Ok(data) => data,
        Encoded::CloneError => {
            post_failure(scope);
            return;
        }
        Encoded::Thrown => return,
    };
    detach_transfer_list(scope, arguments.get(1));
    let client = arguments
        .get(3)
        .number_value(scope)
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| value as u64);
    STATE.with(|cell| {
        cell.borrow_mut().to_page.push_back(PageEvent::Message {
            worker,
            client,
            data,
            ports,
        });
    });
}

/// Runs `__zipWorkerErrorToPage`: queues an unhandled worker error for the page.
pub(crate) fn worker_error_to_page(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(worker) = current_worker_id(scope) else {
        return;
    };
    let open = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| !entry.terminated)
    });
    if !open {
        return;
    }
    let message = arguments.get(0).to_rust_string_lossy(scope);
    let filename = arguments.get(1).to_rust_string_lossy(scope);
    let lineno = arguments.get(2).number_value(scope).unwrap_or(0.0).max(0.0) as u32;
    let colno = arguments.get(3).number_value(scope).unwrap_or(0.0).max(0.0) as u32;
    STATE.with(|cell| {
        cell.borrow_mut().to_page.push_back(PageEvent::Error {
            worker,
            message,
            filename,
            lineno,
            colno,
        });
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
    crate::worker::locks_release_owner(scope, worker);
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
    let ports = read_ports(scope, arguments.get(3));
    let data = match serialize_message(scope, arguments.get(1)) {
        Encoded::Ok(data) => data,
        Encoded::CloneError => {
            post_failure(scope);
            return;
        }
        Encoded::Thrown => return,
    };
    detach_transfer_list(scope, arguments.get(2));
    let client = arguments
        .get(4)
        .number_value(scope)
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| value as u64)
        .unwrap_or(0);
    STATE.with(|cell| {
        cell.borrow_mut()
            .to_worker
            .push_back((worker, client, data, ports));
    });
}

/// Runs `__zipDetachBuffer`: detaches one transferred ArrayBuffer.
pub(crate) fn worker_detach_buffer(
    _scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    if let Ok(buffer) = Local::<v8::ArrayBuffer>::try_from(arguments.get(0)) {
        let _ = buffer.detach(None);
    }
}
