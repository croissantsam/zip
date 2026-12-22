use crate::bindings::string;
use v8::{
    Function, FunctionCallbackArguments, Global, Integer, Local, Object, PinScope, ReturnValue,
    String as V8String, Value, ValueDeserializer, ValueDeserializerHelper, ValueDeserializerImpl,
    ValueSerializer, ValueSerializerHelper, ValueSerializerImpl,
};

fn own_property<'s>(
    scope: &mut PinScope<'s, '_>,
    object: Local<'s, Object>,
    name: &str,
) -> Option<Local<'s, Value>> {
    let key = V8String::new(scope, name)?;
    let value = object.get(scope, key.into())?;
    (!value.is_undefined()).then_some(value)
}

fn host_kind<'s>(scope: &mut PinScope<'s, '_>, object: Local<'s, Object>) -> Option<u32> {
    if own_property(scope, object, "__zipImageData").is_some_and(|value| value.is_true()) {
        return Some(3);
    }
    if own_property(scope, object, "__zipBody").is_some() {
        return Some(0);
    }
    let bytes = own_property(scope, object, "__zipSharedBytes")?;
    if !bytes.is_typed_array() {
        return None;
    }
    let file = own_property(scope, object, "__name").is_some_and(|value| value.is_string());
    Some(if file { 2 } else { 1 })
}

use super::errors::run_catching;
use super::install::load_worker_script;
use super::state::{PageEvent, STATE, Timer, current_worker_id};

struct MessageSerializer;

impl ValueSerializerImpl for MessageSerializer {
    fn throw_data_clone_error<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        message: Local<'s, V8String>,
    ) {
        let text = message.to_rust_string_lossy(scope);
        let text = if text.is_empty() {
            "The object could not be cloned.".to_owned()
        } else {
            text
        };
        let text = if text.contains("DataCloneError") {
            text
        } else {
            format!("DataCloneError: {text}")
        };
        if let Some(error) = string(scope, &text) {
            let exception = v8::Exception::error(scope, error);
            scope.throw_exception(exception);
        }
    }

    fn has_custom_host_object(&self, _isolate: &v8::Isolate) -> bool {
        true
    }

    fn is_host_object<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        object: Local<'s, Object>,
    ) -> Option<bool> {
        Some(host_kind(scope, object).is_some())
    }

    fn get_shared_array_buffer_id<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        shared_array_buffer: Local<'s, v8::SharedArrayBuffer>,
    ) -> Option<u32> {
        // A SharedArrayBuffer is cloneable only in a cross-origin isolated
        // realm. Otherwise the message fails with DataCloneError.
        let global = scope.get_current_context().global(scope);
        let isolated = string(scope, "crossOriginIsolated")
            .and_then(|key| global.get(scope, key.into()))
            .is_some_and(|value| value.is_true());
        if !isolated {
            return None;
        }
        STATE.with(|cell| {
            let mut state = cell.borrow_mut();
            state.next_shared_id += 1;
            let id = state.next_shared_id;
            state
                .shared_buffers
                .insert(id, Global::new(scope, shared_array_buffer));
            Some(id)
        })
    }

    fn write_host_object<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        object: Local<'s, Object>,
        serializer: &dyn ValueSerializerHelper,
    ) -> Option<bool> {
        let Some(kind) = host_kind(scope, object) else {
            return Some(false);
        };
        if kind == 0 {
            if let Some(text) = string(scope, "DataCloneError: The object could not be cloned.") {
                let error = v8::Exception::error(scope, text);
                scope.throw_exception(error);
            }
            return None;
        }
        let context = scope.get_current_context();
        serializer.write_uint32(kind);
        if kind == 3 {
            for name in ["width", "height", "data", "colorSpace", "pixelFormat"] {
                let Some(value) = own_property(scope, object, name) else {
                    return Some(false);
                };
                if serializer.write_value(context, value) != Some(true) {
                    return Some(false);
                }
            }
            return Some(true);
        }
        let bytes = own_property(scope, object, "__zipSharedBytes")?;
        let empty = V8String::new(scope, "")?.into();
        let blob_type = own_property(scope, object, "__type").unwrap_or(empty);
        if serializer.write_value(context, bytes) != Some(true) {
            return Some(false);
        }
        if serializer.write_value(context, blob_type) != Some(true) {
            return Some(false);
        }
        if kind == 2 {
            let name = own_property(scope, object, "__name")?;
            let modified = own_property(scope, object, "__lastModified")
                .unwrap_or_else(|| v8::Number::new(scope, 0.0).into());
            if serializer.write_value(context, name) != Some(true) {
                return Some(false);
            }
            if serializer.write_value(context, modified) != Some(true) {
                return Some(false);
            }
        }
        Some(true)
    }
}

struct MessageDeserializer;

impl ValueDeserializerImpl for MessageDeserializer {
    fn read_host_object<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        deserializer: &dyn ValueDeserializerHelper,
    ) -> Option<Local<'s, Object>> {
        let mut kind = 0u32;
        if !deserializer.read_uint32(&mut kind) {
            return None;
        }
        let context = scope.get_current_context();
        if kind == 3 {
            let width = deserializer.read_value(context)?;
            let height = deserializer.read_value(context)?;
            let data = deserializer.read_value(context)?;
            let color_space = deserializer.read_value(context)?;
            let pixel_format = deserializer.read_value(context)?;
            let object = Object::new(scope);
            if let Some(host) = crate::js_modules::host(scope)
                && let Some(key) = V8String::new(scope, "__zipImageDataPrototype")
                && let Some(prototype) = host.get(scope, key.into())
                && !prototype.is_undefined()
            {
                let _ = object.set_prototype(scope, prototype);
            }
            for (name, value) in [
                ("__zipImageData", v8::Boolean::new(scope, true).into()),
                ("width", width),
                ("height", height),
                ("data", data),
                ("colorSpace", color_space),
                ("pixelFormat", pixel_format),
            ] {
                let key = V8String::new(scope, name)?;
                object.create_data_property(scope, key.into(), value)?;
            }
            return Some(object);
        }
        let bytes = deserializer.read_value(context)?;
        let blob_type = deserializer.read_value(context)?;
        let mut file_name: Option<Local<'s, Value>> = None;
        let mut file_modified: Option<Local<'s, Value>> = None;
        if kind == 2 {
            file_name = Some(deserializer.read_value(context)?);
            file_modified = Some(deserializer.read_value(context)?);
        }
        let host = crate::js_modules::host(scope)?;
        let prototype_key = V8String::new(
            scope,
            if kind == 2 {
                "__zipFilePrototype"
            } else {
                "__zipBlobPrototype"
            },
        )?;
        let prototype = host.get(scope, prototype_key.into())?;
        let object = Object::new(scope);
        object.set_prototype(scope, prototype)?;
        let bytes_key = V8String::new(scope, "__zipSharedBytes")?;
        let type_key = V8String::new(scope, "__type")?;
        object.create_data_property(scope, bytes_key.into(), bytes)?;
        object.create_data_property(scope, type_key.into(), blob_type)?;
        if kind == 2 {
            let name_key = V8String::new(scope, "__name")?;
            let modified_key = V8String::new(scope, "__lastModified")?;
            object.create_data_property(scope, name_key.into(), file_name?)?;
            let modified = file_modified.unwrap_or_else(|| v8::Number::new(scope, 0.0).into());
            object.create_data_property(scope, modified_key.into(), modified)?;
        }
        Some(object)
    }

    fn get_shared_array_buffer_from_id<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        transfer_id: u32,
    ) -> Option<Local<'s, v8::SharedArrayBuffer>> {
        STATE.with(|cell| {
            cell.borrow()
                .shared_buffers
                .get(&transfer_id)
                .map(|buffer| Local::new(scope, buffer))
        })
    }
}

/// The result of serializing one message value.
pub(super) enum Encoded {
    /// The bytes of the message.
    Ok(Vec<u8>),
    /// The value cannot be cloned.
    CloneError,
    /// A script error, such as a throwing getter, is pending again.
    #[allow(dead_code)]
    Thrown,
}

/// Serializes one message value for a worker channel.
pub(super) fn serialize_message(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Encoded {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let bytes = {
        let scope: &mut PinScope<'_, '_> = &mut try_catch;
        let serializer = ValueSerializer::new(scope, Box::new(MessageSerializer));
        serializer.write_header();
        let context = scope.get_current_context();
        let ok = serializer.write_value(context, value);
        match ok {
            Some(true) => Some(serializer.release()),
            _ => None,
        }
    };
    if try_catch.has_caught() {
        try_catch.rethrow();
        return Encoded::Thrown;
    }
    match bytes {
        Some(data) => Encoded::Ok(data),
        None => Encoded::CloneError,
    }
}

/// Deserializes one message value in the current realm.
pub(super) fn deserialize_message<'s>(
    scope: &mut PinScope<'s, '_>,
    bytes: &[u8],
) -> Option<Local<'s, Value>> {
    let deserializer = ValueDeserializer::new(scope, Box::new(MessageDeserializer), bytes);
    deserializer.set_supports_legacy_wire_format(true);
    let context = scope.get_current_context();
    if deserializer.read_header(context) != Some(true) {
        return None;
    }
    deserializer.read_value(context)
}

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
pub(super) fn fallback_url(scope: &mut PinScope<'_, '_>) -> String {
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

/// Returns the shared object that holds the Web Locks state of the realm.
pub(crate) fn locks_bus(scope: &mut PinScope<'_, '_>) -> Option<Global<v8::Object>> {
    let existing = STATE.with(|cell| {
        cell.borrow()
            .locks_bus
            .as_ref()
            .map(|handle| Global::new(scope, Local::new(scope, handle)))
    });
    if existing.is_some() {
        return existing;
    }
    let bus = v8::Object::new(scope);
    let handle = Global::new(scope, bus);
    STATE.with(|cell| cell.borrow_mut().locks_bus = Some(Global::new(scope, bus)));
    Some(handle)
}

/// Returns the identifier of the agent that owns the current realm.
pub(crate) fn lock_owner(scope: &PinScope<'_, '_>) -> u64 {
    current_worker_id(scope).unwrap_or_else(crate::realm_local::active_realm_id)
}

/// Stores the function that releases the locks of one terminated agent.
pub(crate) fn locks_set_release(scope: &mut PinScope<'_, '_>, function: Local<'_, Function>) {
    STATE.with(|cell| cell.borrow_mut().locks_release = Some(Global::new(scope, function)));
}

/// Releases the locks held by one terminated worker and wakes the next waiters.
pub(crate) fn locks_release_owner(scope: &mut PinScope<'_, '_>, owner: u64) {
    let function = STATE.with(|cell| {
        cell.borrow()
            .locks_release
            .as_ref()
            .map(|handle| Local::new(scope, handle))
    });
    let Some(function) = function else {
        return;
    };
    let argument = v8::Number::new(scope, owner as f64).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, v8::undefined(&try_catch).into(), &[argument]);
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

/// Registers a broadcast channel in the realm state and returns its id.
pub(crate) fn broadcast_register(scope: &mut PinScope<'_, '_>, name: &str) -> u64 {
    let context = scope.get_current_context();
    let handle = Global::new(scope, context);
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_broadcast_id += 1;
        let id = state.next_broadcast_id;
        state.broadcast_channels.insert(
            id,
            super::state::BroadcastChannelState {
                name: name.to_owned(),
                context: handle,
                closed: false,
            },
        );
        id
    })
}

/// Posts one broadcast message, or returns `false` on a clone failure.
pub(crate) fn broadcast_send(
    scope: &mut PinScope<'_, '_>,
    id: u64,
    value: Local<'_, Value>,
) -> bool {
    let data = match serialize_message(scope, value) {
        Encoded::Ok(data) => data,
        _ => return false,
    };
    STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        let Some(name) = state
            .broadcast_channels
            .get(&id)
            .map(|entry| entry.name.clone())
        else {
            return;
        };
        let targets: Vec<u64> = state
            .broadcast_channels
            .iter()
            .filter(|(other, entry)| **other != id && !entry.closed && entry.name == name)
            .map(|(other, _)| *other)
            .collect();
        for target in targets {
            state.broadcast_queue.push_back((target, data.clone()));
        }
    });
    true
}

/// Marks a broadcast channel closed.
pub(crate) fn broadcast_close(id: u64) {
    STATE.with(|cell| {
        if let Some(entry) = cell.borrow_mut().broadcast_channels.get_mut(&id) {
            entry.closed = true;
        }
    });
}

/// Delivers one queued broadcast message into the realm of its channel.
pub(super) fn deliver_broadcast(scope: &mut PinScope<'_, '_>, channel: u64, data: Vec<u8>) {
    let context = STATE.with(|cell| {
        let state = cell.borrow();
        let entry = state.broadcast_channels.get(&channel)?;
        if entry.closed {
            return None;
        }
        Some(Local::new(scope, &entry.context))
    });
    let Some(context) = context else {
        return;
    };
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = scope.get_current_context().global(scope);
    let Some(function) = crate::js_modules::lookup(scope, "__zipBroadcastDeliverEvent") else {
        return;
    };
    let Ok(function) = Local::<Function>::try_from(function) else {
        return;
    };
    let Some(value) = deserialize_message(scope, &data) else {
        return;
    };
    let id = v8::Number::new(scope, channel as f64).into();
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    function.call(&try_catch, global.into(), &[id, value]);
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

/// Runs `__zipWorkerAddClient` on the page: registers one shared worker client
/// and fires its `connect` event in the worker realm.
pub(crate) fn worker_add_client(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(raw) = arguments.get(0).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let worker = raw as u64;
    let exists = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_some_and(|entry| !entry.terminated)
    });
    if !exists {
        return;
    }
    let client = STATE.with(|cell| {
        let mut state = cell.borrow_mut();
        state.next_client_id += 1;
        let client = state.next_client_id;
        state.shared_clients.insert(client, worker);
        client
    });
    let client_context = scope.get_current_context();
    STATE.with(|cell| {
        cell.borrow_mut()
            .client_contexts
            .insert(client, Global::new(scope, client_context));
    });
    super::state::with_worker_context(scope, worker, |scope| {
        let Some(host) = crate::js_modules::host(scope) else {
            return;
        };
        let Some(key) = string(scope, "__zipSharedWorkerConnect") else {
            return;
        };
        let Some(value) = host.get(scope, key.into()) else {
            return;
        };
        let Ok(function) = Local::<Function>::try_from(value) else {
            return;
        };
        let argument = Integer::new(scope, client as i32).into();
        let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
        let try_catch = try_catch.init();
        function.call(&try_catch, host.into(), &[argument]);
    });
    return_value.set(Integer::new(scope, client as i32).into());
}

/// Runs `__zipSharedWorkerLookup`: finds a shared worker by key in the state of
/// the page and its frames, and reports a mismatch with its options.
///
/// Returns `undefined` when no worker has the key; otherwise an array of the
/// worker id and `1` when the options differ, `0` when they match.
pub(crate) fn shared_worker_lookup(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let key = arguments.get(0).to_rust_string_lossy(scope);
    let is_module = arguments.get(1).boolean_value(scope);
    let credentials = arguments.get(2).to_rust_string_lossy(scope);
    let extended_lifetime = arguments.get(3).boolean_value(scope);
    let found = STATE.with(|cell| {
        cell.borrow().shared_registry.get(&key).map(|entry| {
            let mismatch = entry.is_module != is_module
                || entry.credentials != credentials
                || entry.extended_lifetime != extended_lifetime;
            (entry.id, mismatch)
        })
    });
    let Some((id, mismatch)) = found else {
        return;
    };
    let list = v8::Array::new(scope, 2);
    list.set_index(scope, 0, Integer::new(scope, id as i32).into());
    list.set_index(
        scope,
        1,
        Integer::new(scope, if mismatch { 1 } else { 0 }).into(),
    );
    return_value.set(list.into());
}

/// Runs `__zipSharedWorkerRegister`: records a new shared worker by its key.
pub(crate) fn shared_worker_register(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let key = arguments.get(0).to_rust_string_lossy(scope);
    let Some(raw) = arguments.get(1).number_value(scope) else {
        return;
    };
    if !raw.is_finite() || raw <= 0.0 {
        return;
    }
    let id = raw as u64;
    let is_module = arguments.get(2).boolean_value(scope);
    let credentials = arguments.get(3).to_rust_string_lossy(scope);
    let extended_lifetime = arguments.get(4).boolean_value(scope);
    STATE.with(|cell| {
        cell.borrow_mut().shared_registry.insert(
            key,
            super::state::SharedWorker {
                id,
                is_module,
                credentials,
                extended_lifetime,
            },
        );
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
        state.to_worker.retain(|(id, _, _, _)| *id != worker);
        let removed: Vec<u64> = state
            .shared_clients
            .iter()
            .filter(|(_, owner)| **owner == worker)
            .map(|(client, _)| *client)
            .collect();
        state.shared_clients.retain(|_, owner| *owner != worker);
        for client in removed {
            state.client_contexts.remove(&client);
        }
        state.shared_registry.retain(|_, entry| entry.id != worker);
        state.to_page.retain(|event| match event {
            PageEvent::Message { worker: id, .. }
            | PageEvent::Error { worker: id, .. }
            | PageEvent::PlainError { worker: id } => *id != worker,
        });
    });
    crate::worker::locks_release_owner(scope, worker);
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
    let unavailable = STATE.with(|cell| {
        cell.borrow()
            .workers
            .get(&worker)
            .is_none_or(|entry| entry.closed || entry.terminated)
    });
    if unavailable {
        return;
    }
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
    let fallback = fallback_url(scope);
    run_catching(scope, &fallback, |scope| {
        callback.call(scope, global.into(), &[]).is_some()
    });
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
