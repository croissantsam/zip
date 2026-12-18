use super::super::support::*;
use super::super::wrapper::*;
use crate::dom;
use crate::{with_session, with_session_mut};
use v8::{FunctionCallbackArguments, PinScope, ReturnValue, Value};
use zip_dom::{Document, NodeId};

/// Why an insertion is rejected before the tree changes.
///
/// The DOM standard names two failures here, and the order of the checks is
/// observable: a suite case calls a method with a bad parent, a bad reference
/// child and a bad node at once, and it expects the first check to win.
pub(crate) enum InsertionError {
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
pub(crate) fn is_attribute(scope: &PinScope<'_, '_>, value: v8::Local<'_, Value>) -> bool {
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
pub(crate) fn throw_insertion(scope: &PinScope<'_, '_>, error: InsertionError) {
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
pub(crate) fn check_insertion(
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
pub(crate) fn children_of(document: &Document, node: NodeId) -> Vec<NodeId> {
    document
        .node(node)
        .map(|node| node.children().to_vec())
        .unwrap_or_default()
}

/// Reports whether `node` is `of` or one of its ancestors.
pub(crate) fn is_inclusive_ancestor(document: &Document, node: NodeId, of: NodeId) -> bool {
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
pub(crate) fn clear_nonce(scope: &mut PinScope<'_, '_>, node: NodeId) {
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
    let observing = crate::mutation::observing(scope);
    crate::realm::note_adoption(scope, parent, child);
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
    crate::custom_elements::disconnect_before(scope, &[child]);
    match with_session_mut(|session| dom::insert_before(&mut session.document, parent, child, None))
    {
        Some(Ok(())) => {
            clear_nonce(scope, child);
            crate::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    crate::mutation::announce_child_list(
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
                    crate::mutation::announce_child_list(scope, child, &[], &landed, None, None);
                }
                let previous = landed
                    .first()
                    .map(|first| session_siblings(*first).0)
                    .unwrap_or(None);
                crate::mutation::announce_child_list(scope, parent, &added, &[], previous, None);
            }
            crate::connection::post_connection(scope, parent, &landed);
            crate::interfaces::form_inserted(scope, child);
            for inserted in &landed {
                crate::interfaces::details_inserted(scope, *inserted);
            }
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
    let observing = crate::mutation::observing(scope);
    crate::realm::note_adoption(scope, parent, child);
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
    crate::custom_elements::disconnect_before(scope, &[child]);
    match with_session_mut(|session| {
        dom::insert_before(&mut session.document, parent, child, reference)
    }) {
        Some(Ok(())) => {
            clear_nonce(scope, child);
            crate::shadow::notify(scope, parent);
            if observing {
                if let Some(old_parent) = old_parent {
                    crate::mutation::announce_child_list(
                        scope,
                        old_parent,
                        &[],
                        &[child],
                        old_previous,
                        old_next,
                    );
                }
                if same_parent {
                    crate::mutation::announce_child_list(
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
                    crate::mutation::announce_child_list(scope, child, &[], &landed, None, None);
                }
                let previous = landed
                    .first()
                    .map(|first| session_siblings(*first).0)
                    .unwrap_or(None);
                crate::mutation::announce_child_list(
                    scope,
                    parent,
                    &added,
                    &[],
                    previous,
                    reference,
                );
            }
            crate::connection::post_connection(scope, parent, &landed);
            crate::interfaces::form_inserted(scope, child);
            for inserted in &landed {
                crate::interfaces::details_inserted(scope, *inserted);
            }
            return_value.set(node_object(scope, child).into());
        }
        Some(Err(error)) => throw_dom_error(scope, error),
        None => {}
    }
}
