//! The tree writes of `Node.prototype`: insert, remove, replace and clone.
//!
//! See `super` for the feature-module contract.

use super::super::dom;
use super::super::{with_session, with_session_mut};
use super::support::*;
use super::wrapper::*;
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::{Document, NodeId};

/// Why an insertion is rejected before the tree changes.
///
/// The DOM standard names two failures here, and the order of the checks is
/// observable: a suite case calls a method with a bad parent, a bad reference
/// child and a bad node at once, and it expects the first check to win.
enum InsertionError {
    /// The parent, the node or the document rule forbids the insertion.
    Hierarchy,
    /// The reference child is not a child of the parent.
    NotFound,
}

/// Reports whether an argument is an `Attr`, a node outside the tree.
///
/// An attribute is a node, so a tree write that receives one refuses it with
/// `HierarchyRequestError`, not with a `TypeError` of an argument that is no
/// node.
fn is_attribute(scope: &PinScope<'_, '_>, value: v8::Local<'_, Value>) -> bool {
    let Some(key) = string(scope, "__zipIsAttribute") else {
        return false;
    };
    let global = scope.get_current_context().global(scope);
    let Some(hook) = global
        .get(scope, key.into())
        .and_then(|result| v8::Local::<v8::Function>::try_from(result).ok())
    else {
        return false;
    };
    let undefined = v8::undefined(scope);
    hook.call(scope, undefined.into(), &[value])
        .is_some_and(|result| result.is_true())
}

/// Throws the `DOMException` of a rejected insertion.
fn throw_insertion(scope: &PinScope<'_, '_>, error: InsertionError) {
    match error {
        InsertionError::Hierarchy => throw_dom_exception(
            scope,
            "HierarchyRequestError",
            "the node cannot be inserted there",
        ),
        InsertionError::NotFound => throw_dom_exception(
            scope,
            "NotFoundError",
            "the reference node is not a child of the parent",
        ),
    }
}

/// Runs the DOM pre-insertion validity checks in their standard order.
///
/// `reference` is the node to insert before, or `None` to append. `replace` is
/// the child a `replaceChild` call replaces, which the document rules treat as
/// absent from its parent.
fn check_insertion(
    document: &Document,
    parent: NodeId,
    node: NodeId,
    reference: Option<NodeId>,
    replace: Option<NodeId>,
) -> Result<(), InsertionError> {
    // Step 1: the parent must be able to hold children.
    let Some(parent_kind) = dom::kind(document, parent) else {
        return Err(InsertionError::NotFound);
    };
    if !matches!(
        parent_kind,
        dom::NodeKind::Document | dom::NodeKind::Element | dom::NodeKind::TemplateContents
    ) {
        return Err(InsertionError::Hierarchy);
    }
    // Step 2: a node cannot go inside itself.
    if is_inclusive_ancestor(document, node, parent) {
        return Err(InsertionError::Hierarchy);
    }
    // Step 3: the reference child must belong to the parent.
    if let Some(reference) = reference
        && document.node(reference).and_then(|node| node.parent()) != Some(parent)
    {
        return Err(InsertionError::NotFound);
    }
    let Some(node_kind) = dom::kind(document, node) else {
        return Err(InsertionError::NotFound);
    };
    // Step 4: a document is not a child.
    if node_kind == dom::NodeKind::Document {
        return Err(InsertionError::Hierarchy);
    }
    // Step 5: a document holds no text.
    if node_kind == dom::NodeKind::Text && parent_kind == dom::NodeKind::Document {
        return Err(InsertionError::Hierarchy);
    }
    // Step 6: a doctype belongs to a document only.
    if node_kind == dom::NodeKind::Doctype && parent_kind != dom::NodeKind::Document {
        return Err(InsertionError::Hierarchy);
    }
    if parent_kind != dom::NodeKind::Document {
        return Ok(());
    }
    // Step 7: a document holds at most one element and one doctype, in that
    // order, and a fragment must not bring a second one with it.
    let children = children_of(document, parent);
    let position = reference
        .and_then(|reference| children.iter().position(|child| *child == reference))
        .unwrap_or(children.len());
    let is_element = |child: NodeId| dom::kind(document, child) == Some(dom::NodeKind::Element);
    let is_doctype = |child: NodeId| dom::kind(document, child) == Some(dom::NodeKind::Doctype);
    let has_element = children
        .iter()
        .any(|child| is_element(*child) && Some(*child) != replace);
    let has_doctype = children
        .iter()
        .any(|child| is_doctype(*child) && Some(*child) != replace);
    let after = if reference.is_some() {
        position + 1
    } else {
        children.len()
    };
    let doctype_after = children.iter().skip(after).any(|child| is_doctype(*child));
    let element_before = children
        .iter()
        .take(position)
        .any(|child| is_element(*child));
    let reference_is_doctype = reference.is_some_and(is_doctype);
    match node_kind {
        dom::NodeKind::TemplateContents => {
            let node_children = children_of(document, node);
            let elements = node_children
                .iter()
                .filter(|child| is_element(**child))
                .count();
            let has_text = node_children
                .iter()
                .any(|child| dom::kind(document, *child) == Some(dom::NodeKind::Text));
            if elements > 1 || has_text {
                return Err(InsertionError::Hierarchy);
            }
            if elements == 1 && (has_element || reference_is_doctype || doctype_after) {
                return Err(InsertionError::Hierarchy);
            }
        }
        dom::NodeKind::Element if has_element || reference_is_doctype || doctype_after => {
            return Err(InsertionError::Hierarchy);
        }
        // A doctype goes before the root element, so an element at the
        // reference position is what a standard document has; only an element
        // that truly precedes the reference child forbids the insert.
        dom::NodeKind::Doctype if has_doctype || element_before => {
            return Err(InsertionError::Hierarchy);
        }
        _ => {}
    }
    Ok(())
}

/// Returns the children of `node` in order.
fn children_of(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Reports whether `node` is `of` or one of its ancestors.
fn is_inclusive_ancestor(document: &Document, node: NodeId, of: NodeId) -> bool {
    let mut current = Some(of);
    while let Some(cursor) = current {
        if cursor == node {
            return true;
        }
        current = document.node(cursor).and_then(|node| node.parent());
    }
    false
}
/// Runs `appendChild`.
/// Clears the `nonce` attribute of a node that joins a tree.
///
/// Inserting a node hides its nonce, so the attribute reads empty afterwards. A
/// move keeps it, because the node never left the tree. Only an element that
/// carries the attribute changes.
fn clear_nonce(scope: &mut PinScope<'_, '_>, node: NodeId) {
    let global = scope.get_current_context().global(scope);
    let Some(key) = string(scope, "__zipHideNonceElement") else {
        return;
    };
    let Some(value) = global.get(scope, key.into()) else {
        return;
    };
    let Ok(function) = v8::Local::<v8::Function>::try_from(value) else {
        return;
    };
    let wrapper = node_object(scope, node);
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let _ = function.call(&try_catch, global.into(), &[wrapper.into()]);
}

pub(crate) fn node_append_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        if is_attribute(scope, arguments.get(0)) {
            throw_insertion(scope, InsertionError::Hierarchy);
            return;
        }
        throw_type_error(scope, "not a DOM node");
        return;
    };
    match with_session(|session| check_insertion(&session.document, parent, child, None, None)) {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            throw_insertion(scope, error);
            return;
        }
        None => return,
    }
    let observing = super::super::mutation::observing(scope);
    super::super::realm::note_adoption(scope, parent, child);
    let landed = inserted_nodes(child);
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    // A child that leaves another parent leaves it before it lands here. A
    // child that already belongs to this parent leaves it too, and its removal
    // is a record of its own, before the addition.
    let old_parent_all = if observing {
        with_session(|session| session.document.node(child).and_then(|node| node.parent()))
            .flatten()
    } else {
        None
    };
    let old_parent = old_parent_all.filter(|old_parent| *old_parent != parent);
    let same_parent = old_parent_all == Some(parent);
    let (old_previous, old_next) = if old_parent_all.is_some() {
        session_siblings(child)
    } else {
        (None, None)
    };
    super::super::custom_elements::disconnect_before(scope, &[child]);
    match with_session_mut(|session| dom::insert_before(&mut session.document, parent, child, None))
    {
        Some(Ok(())) => {
            clear_nonce(scope, child);
            super::super::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    super::super::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    super::super::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                let from_fragment = with_session(|session| {
                    dom::kind(&session.document, child) == Some(dom::NodeKind::TemplateContents)
                })
                .unwrap_or(false);
                if from_fragment && !landed.is_empty() {
                    super::super::mutation::announce_child_list(
                        scope,
                        child,
                        &[],
                        &landed,
                        None,
                        None,
                    );
                }
                let previous = landed
                    .first()
                    .map(|first| session_siblings(*first).0)
                    .unwrap_or(None);
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    None,
                );
            }
            super::super::connection::post_connection(scope, parent, &landed);
            super::super::interfaces::form_inserted(scope, child);
            for inserted in &landed {
                super::super::interfaces::details_inserted(scope, *inserted);
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `removeChild`.
pub(crate) fn node_remove_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::super::mutation::observing(scope);
    let (previous, next) = if observing {
        session_siblings(child)
    } else {
        (None, None)
    };
    super::super::custom_elements::disconnect_before(scope, &[child]);
    super::super::frame::disconnect_before(scope, &[child]);
    match with_session_mut(|session| session.document.remove_child(parent, child)) {
        Some(Ok(())) => {
            super::super::frame::disconnect_after(scope);
            super::super::shadow::notify(scope, parent);
            if observing {
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &[],
                    &[child],
                    previous,
                    next,
                );
            }
            super::super::interfaces::form_tree_changed(scope, child);
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `insertBefore`.
pub(crate) fn node_insert_before(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(child) = node_argument(scope, arguments.get(0)) else {
        if is_attribute(scope, arguments.get(0)) {
            throw_insertion(scope, InsertionError::Hierarchy);
            return;
        }
        throw_type_error(scope, "not a DOM node");
        return;
    };
    // The second argument is required: a call with one argument is a WebIDL
    // `TypeError`, while an explicit `null` or `undefined` appends.
    if arguments.length() < 2 {
        throw_type_error(scope, "2 arguments required, but only 1 present.");
        return;
    }
    let reference_value = arguments.get(1);
    let reference = if reference_value.is_null_or_undefined() {
        None
    } else {
        match node_argument(scope, reference_value) {
            Some(node) => Some(node),
            None => {
                throw_type_error(scope, "not a DOM node");
                return;
            }
        }
    };
    match with_session(|session| check_insertion(&session.document, parent, child, reference, None))
    {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            throw_insertion(scope, error);
            return;
        }
        None => return,
    }
    let observing = super::super::mutation::observing(scope);
    super::super::realm::note_adoption(scope, parent, child);
    let landed = inserted_nodes(child);
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    let old_parent_all = if observing {
        with_session(|session| session.document.node(child).and_then(|node| node.parent()))
            .flatten()
    } else {
        None
    };
    let old_parent = old_parent_all.filter(|old_parent| *old_parent != parent);
    let same_parent = old_parent_all == Some(parent);
    let (old_previous, old_next) = if old_parent_all.is_some() {
        session_siblings(child)
    } else {
        (None, None)
    };
    super::super::custom_elements::disconnect_before(scope, &[child]);
    match with_session_mut(|session| {
        dom::insert_before(&mut session.document, parent, child, reference)
    }) {
        Some(Ok(())) => {
            clear_nonce(scope, child);
            super::super::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    super::super::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    super::super::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                let from_fragment = with_session(|session| {
                    dom::kind(&session.document, child) == Some(dom::NodeKind::TemplateContents)
                })
                .unwrap_or(false);
                if from_fragment && !landed.is_empty() {
                    super::super::mutation::announce_child_list(
                        scope,
                        child,
                        &[],
                        &landed,
                        None,
                        None,
                    );
                }
                let previous = landed
                    .first()
                    .map(|first| session_siblings(*first).0)
                    .unwrap_or(None);
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    reference,
                );
            }
            super::super::connection::post_connection(scope, parent, &landed);
            super::super::interfaces::form_inserted(scope, child);
            for inserted in &landed {
                super::super::interfaces::details_inserted(scope, *inserted);
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `remove`.
pub(crate) fn node_remove(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let observing = super::super::mutation::observing(scope);
    let removed = if observing {
        with_session(|session| session.document.node(node).and_then(|node| node.parent())).flatten()
    } else {
        None
    };
    let (previous, next) = if observing {
        session_siblings(node)
    } else {
        (None, None)
    };
    super::super::custom_elements::disconnect_before(scope, &[node]);
    super::super::frame::disconnect_before(scope, &[node]);
    match with_session_mut(|session| dom::remove(&mut session.document, node)) {
        Some(Ok(())) => {
            super::super::frame::disconnect_after(scope);
            if let Some(parent) = removed {
                super::super::shadow::notify(scope, parent);
                super::super::mutation::announce_child_list(
                    scope,
                    parent,
                    &[],
                    &[node],
                    previous,
                    next,
                );
            }
            super::super::interfaces::form_tree_changed(scope, node);
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `cloneNode`.
pub(crate) fn node_clone(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let deep = arguments.get(0).boolean_value(scope);
    match with_session_mut(|session| dom::clone_node(&mut session.document, node, deep)) {
        Some(Ok(clone)) => {
            super::super::shadow::clone_shadow(scope, node, clone);
            super::super::interfaces::copy_clone_state(scope, node, clone);
            return_value.set(node_object(scope, clone).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
/// Runs `contains`.
pub(crate) fn node_contains(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    // The argument is required and nullable: a missing argument is a TypeError,
    // `null` and `undefined` are valid and name no node, and any other value
    // that is not a node is a TypeError too.
    if arguments.length() == 0 {
        throw_type_error(scope, "1 argument required, but only 0 present");
        return;
    }
    let argument = arguments.get(0);
    let found = match node_argument(scope, argument) {
        Some(other) => {
            with_session(|session| dom::contains(&session.document, node, other)).unwrap_or(false)
        }
        None if argument.is_null_or_undefined() => false,
        None => {
            throw_type_error(scope, "parameter 1 is not of type 'Node'");
            return;
        }
    };
    return_value.set(v8::Boolean::new(scope, found).into());
}
/// Runs `isSameNode`.
pub(crate) fn node_is_same(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(node) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    // `otherNode` is a required, nullable `Node`, as `contains` takes: a
    // missing argument throws, a value that is not a node throws, and `null`
    // names no node.
    if arguments.length() == 0 {
        throw_type_error(scope, "1 argument required, but only 0 present");
        return;
    }
    let argument = arguments.get(0);
    let same = match node_argument(scope, argument) {
        Some(other) => other == node,
        None if argument.is_null_or_undefined() => false,
        None => {
            throw_type_error(scope, "parameter 1 is not of type 'Node'");
            return;
        }
    };
    return_value.set(v8::Boolean::new(scope, same).into());
}
/// Runs `__zipReplaceAll`: "replace all with node within this".
///
/// One mutation record carries both the removed children and the added nodes,
/// as the DOM standard orders it. A document fragment contributes its children
/// to the record, because the record names the nodes that land.
pub(crate) fn node_replace_all(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    _return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = arguments
        .get(0)
        .to_object(scope)
        .and_then(|object| node_from_object(scope, object))
    else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let value = arguments.get(1);
    let node = if value.is_null_or_undefined() {
        None
    } else {
        match node_argument(scope, value) {
            Some(node) => Some(node),
            None => {
                throw_type_error(scope, "not a DOM node");
                return;
            }
        }
    };
    if let Some(node) = node {
        // `replaceChildren` removes every child before it inserts, so a
        // document parent has no element or doctype left when the pre-insert
        // validity check runs. Only the rules that do not read the existing
        // children apply.
        let replacing_document = with_session(|session| {
            dom::kind(&session.document, parent) == Some(dom::NodeKind::Document)
        })
        .unwrap_or(false);
        if replacing_document {
            let kind = with_session(|session| dom::kind(&session.document, node)).flatten();
            let valid = matches!(
                kind,
                Some(
                    dom::NodeKind::Doctype
                        | dom::NodeKind::Element
                        | dom::NodeKind::TemplateContents
                )
            );
            if !valid {
                throw_insertion(scope, InsertionError::Hierarchy);
                return;
            }
            if kind == Some(dom::NodeKind::TemplateContents) {
                let children = with_session(|session| children_of(&session.document, node))
                    .unwrap_or_default();
                let elements = children
                    .iter()
                    .filter(|child| {
                        with_session(|session| dom::kind(&session.document, **child)).flatten()
                            == Some(dom::NodeKind::Element)
                    })
                    .count();
                let has_text = children.iter().any(|child| {
                    with_session(|session| dom::kind(&session.document, *child)).flatten()
                        == Some(dom::NodeKind::Text)
                });
                if elements > 1 || has_text {
                    throw_insertion(scope, InsertionError::Hierarchy);
                    return;
                }
            }
        } else {
            match with_session(|session| {
                check_insertion(&session.document, parent, node, None, None)
            }) {
                Some(Ok(())) => {}
                Some(Err(error)) => {
                    throw_insertion(scope, error);
                    return;
                }
                None => return,
            }
        }
    }
    let observing = super::super::mutation::observing(scope);
    if let Some(node) = node {
        super::super::realm::note_adoption(scope, parent, node);
    }
    let landed = node.map(inserted_nodes).unwrap_or_default();
    let removed = if observing {
        with_session(|session| children_of(&session.document, parent)).unwrap_or_default()
    } else {
        Vec::new()
    };
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    // A node that comes from another parent leaves it before it lands here, so
    // the observers of that parent see its removal first, one record each.
    let mut moves = Vec::new();
    if observing {
        for &node in &landed {
            let old_parent =
                with_session(|session| session.document.node(node).and_then(|node| node.parent()))
                    .flatten();
            if let Some(old_parent) = old_parent
                && old_parent != parent
            {
                let (previous, next) = session_siblings(node);
                moves.push((old_parent, node, previous, next));
            }
        }
    }
    let existing =
        with_session(|session| children_of(&session.document, parent)).unwrap_or_default();
    super::super::custom_elements::disconnect_before(scope, &existing);
    super::super::frame::disconnect_before(scope, &existing);
    let result = with_session_mut(|session| {
        let document = &mut session.document;
        for child in children_of(document, parent) {
            document.remove_child(parent, child)?;
        }
        match node {
            Some(node) => dom::insert_before(document, parent, node, None),
            None => Ok(()),
        }
    });
    match result {
        Some(Ok(())) => {
            super::super::frame::disconnect_after(scope);
            super::super::shadow::notify(scope, parent);
            if observing {
                for (old_parent, node, previous, next) in moves {
                    super::super::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[node],
                        previous,
                        next,
                    );
                }
            }
            if observing && (!removed.is_empty() || !added.is_empty()) {
                super::super::mutation::announce_child_list(
                    scope, parent, &added, &removed, None, None,
                );
            }
            super::super::connection::post_connection(scope, parent, &landed);
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}

/// Runs `replaceChild`.
pub(crate) fn node_replace_child(
    scope: &mut PinScope<'_, '_>,
    arguments: FunctionCallbackArguments<'_>,
    mut return_value: ReturnValue<'_, Value>,
) {
    let Some(parent) = node_from_object(scope, arguments.this()) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(new_child) = node_argument(scope, arguments.get(0)) else {
        if is_attribute(scope, arguments.get(0)) {
            throw_insertion(scope, InsertionError::Hierarchy);
            return;
        }
        throw_type_error(scope, "not a DOM node");
        return;
    };
    let Some(old_child) = node_argument(scope, arguments.get(1)) else {
        throw_type_error(scope, "not a DOM node");
        return;
    };
    match with_session(|session| {
        check_insertion(
            &session.document,
            parent,
            new_child,
            Some(old_child),
            Some(old_child),
        )
    }) {
        Some(Ok(())) => {}
        Some(Err(error)) => {
            throw_insertion(scope, error);
            return;
        }
        None => return,
    }
    let observing = super::super::mutation::observing(scope);
    super::super::realm::note_adoption(scope, parent, new_child);
    let landed = inserted_nodes(new_child);
    let added = if observing {
        landed.clone()
    } else {
        Vec::new()
    };
    let old_parent_all = if observing {
        with_session(|session| {
            session
                .document
                .node(new_child)
                .and_then(|node| node.parent())
        })
        .flatten()
    } else {
        None
    };
    let old_parent = old_parent_all.filter(|old_parent| *old_parent != parent);
    let self_replace = new_child == old_child;
    let same_parent = old_parent_all == Some(parent) && !self_replace;
    let (old_previous, old_next) = if old_parent_all.is_some() {
        session_siblings(new_child)
    } else {
        (None, None)
    };
    super::super::custom_elements::disconnect_before(scope, &[old_child]);
    super::super::frame::disconnect_before(scope, &[old_child]);
    match with_session_mut(|session| {
        dom::replace_child(&mut session.document, parent, new_child, old_child)
    }) {
        Some(Ok(())) => {
            super::super::frame::disconnect_after(scope);
            super::super::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    super::super::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[new_child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    super::super::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[new_child],
                        old_previous,
                        old_next,
                    );
                }
                if self_replace {
                    super::super::mutation::announce_child_list(
                        scope,
                        parent,
                        &[],
                        &[new_child],
                        None,
                        None,
                    );
                    super::super::mutation::announce_child_list(
                        scope,
                        parent,
                        &added,
                        &[],
                        None,
                        None,
                    );
                } else {
                    super::super::mutation::announce_child_list(
                        scope,
                        parent,
                        &added,
                        &[old_child],
                        None,
                        None,
                    );
                }
            }
            super::super::connection::post_connection(scope, parent, &landed);
            return_value.set(node_object(scope, old_child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
