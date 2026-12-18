use crate::bindings::support::*;
use crate::dom;
use crate::realm;
use v8::{Local, Object, PinScope, Value};
use zip_dom::NodeId;
/// Reads the prototype of one node kind from the class table.
pub(crate) fn prototype<'s>(
    scope: &PinScope<'s, '_>,
    kind: dom::NodeKind,
) -> Option<Local<'s, v8::Value>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, kind.prototype_name())?;
    prototypes.get(scope, key.into())
}
/// Reads one prototype object from the class table.
pub(crate) fn prototype_object<'s>(
    scope: &PinScope<'s, '_>,
    name: &str,
) -> Option<Local<'s, Object>> {
    let prototypes = prototypes_object(scope)?;
    let key = string(scope, name)?;
    prototypes.get(scope, key.into())?.to_object(scope)
}
/// Reads the table that maps a prototype name to its object.
pub(crate) fn prototypes_object<'s>(scope: &PinScope<'s, '_>) -> Option<Local<'s, Object>> {
    let global = scope.get_current_context().global(scope);
    let key = string(scope, "__zipPrototypes")?;
    global.get(scope, key.into())?.to_object(scope)
}
/// Reads the wrapper of one node from the cache.
pub(crate) fn cached_node<'s>(scope: &PinScope<'s, '_>, node: NodeId) -> Option<Local<'s, Object>> {
    realm::node_wrapper(scope, node)
}
/// Reads a node argument. A null or undefined value gives `None`.
pub(crate) fn node_argument(scope: &PinScope<'_, '_>, value: Local<'_, Value>) -> Option<NodeId> {
    if value.is_null_or_undefined() {
        return None;
    }
    let object = value.to_object(scope)?;
    node_from_object(scope, object)
}
/// Reads the node identifier stored on a wrapper.
pub(crate) fn node_from_object(
    scope: &PinScope<'_, '_>,
    object: Local<'_, Object>,
) -> Option<NodeId> {
    let key = string(scope, "__node")?;
    let value = object.get(scope, key.into())?;
    let number = value.number_value(scope)?;
    NodeId::from_raw(number as u32)
}
