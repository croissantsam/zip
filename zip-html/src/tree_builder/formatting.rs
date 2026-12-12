//! The list of active formatting elements.
//!
//! Formatting elements stay in this list after they leave the stack of open
//! elements. When text or an inline element arrives, the list is reconstructed
//! so the formatting continues in the new position.
//!
//! A marker is a length, not an entry: it records where the list of an outer
//! cell, caption or template ended, and reconstruction never crosses it.

use super::TreeBuilder;
use zip_dom::NodeId;

/// The list of active formatting elements, oldest first.
#[derive(Debug, Default)]
pub(super) struct ActiveFormatting {
    entries: Vec<NodeId>,
    /// Lengths to clear the list back to, one per open cell or caption.
    markers: Vec<usize>,
}

impl ActiveFormatting {
    /// Returns the number of entries.
    pub(super) fn len(&self) -> usize {
        self.entries.len()
    }

    /// Returns the element at `index`.
    pub(super) fn get(&self, index: usize) -> Option<NodeId> {
        self.entries.get(index).copied()
    }

    /// Replaces the element at `index`.
    pub(super) fn set(&mut self, index: usize, node: NodeId) {
        if let Some(entry) = self.entries.get_mut(index) {
            *entry = node;
        }
    }

    /// Appends an element.
    pub(super) fn push(&mut self, node: NodeId) {
        self.entries.push(node);
    }

    /// Removes the element at `index`.
    pub(super) fn remove_at(&mut self, index: usize) {
        if index < self.entries.len() {
            self.entries.remove(index);
        }
    }

    /// Removes every entry that refers to `node`.
    pub(super) fn remove(&mut self, node: NodeId) {
        self.entries.retain(|&entry| entry != node);
    }

    /// Returns the index of `node`, when the list holds it.
    pub(super) fn position(&self, node: NodeId) -> Option<usize> {
        self.entries.iter().position(|&entry| entry == node)
    }

    /// Inserts `node` at `index`, clamped to the list length.
    pub(super) fn insert(&mut self, index: usize, node: NodeId) {
        let index = index.min(self.entries.len());
        self.entries.insert(index, node);
    }

    /// Replaces every entry that refers to `old` with `new`.
    pub(super) fn replace(&mut self, old: NodeId, new: NodeId) {
        for entry in &mut self.entries {
            if *entry == old {
                *entry = new;
            }
        }
    }

    /// Returns `true` when the list holds `node`.
    pub(super) fn contains(&self, node: NodeId) -> bool {
        self.entries.contains(&node)
    }

    /// Records the current length as a marker.
    pub(super) fn push_marker(&mut self) {
        self.markers.push(self.entries.len());
    }

    /// Returns the length of the list at the last marker, or zero.
    ///
    /// Entries before that length belong to an outer cell, caption or table,
    /// so reconstruction leaves them alone.
    pub(super) fn last_marker(&self) -> usize {
        self.markers.last().copied().unwrap_or(0)
    }

    /// Drops every entry that came after the last marker.
    pub(super) fn clear_to_marker(&mut self) {
        if let Some(length) = self.markers.pop() {
            self.entries.truncate(length);
        }
    }
}

impl TreeBuilder {
    /// Adds an open formatting element to the list.
    pub(super) fn push_formatting(&mut self, node: NodeId) {
        self.active.push(node);
    }

    /// Returns the index of the last active formatting element named `name`.
    ///
    /// The search stops at the last marker: entries before it belong to an
    /// outer cell, caption or template and are not matched.
    pub(super) fn last_formatting_index(&self, name: &str) -> Option<usize> {
        (self.active.last_marker()..self.active.len())
            .rev()
            .find(|&index| {
                self.active
                    .get(index)
                    .is_some_and(|node| self.element_name(node) == Some(name))
            })
    }

    /// Returns the last active formatting element named `name`.
    pub(super) fn last_formatting_element(&self, name: &str) -> Option<NodeId> {
        self.last_formatting_index(name)
            .and_then(|index| self.active.get(index))
    }

    /// Rebuilds the formatting elements that left the open element stack.
    ///
    /// The walk starts at the last entry and stops at the first element that is
    /// still open. Every entry after that point is replaced by a fresh element
    /// with the same name and attributes, attached to the current node.
    pub(super) fn reconstruct_formatting(&mut self) {
        // Entries at or before the last marker belong to an outer cell, caption
        // or template, so they are not reconstructed here.
        let floor = self.active.last_marker();
        let Some(last) = self.active.len().checked_sub(1) else {
            return;
        };
        if last < floor {
            return;
        }
        let Some(node) = self.active.get(last) else {
            return;
        };
        if self.on_stack(node) {
            return;
        }

        let mut index = last;
        while index > floor {
            index -= 1;
            if self
                .active
                .get(index)
                .is_some_and(|node| self.on_stack(node))
            {
                index += 1;
                break;
            }
        }

        while let Some(node) = self.active.get(index) {
            let Some(name) = self.element_name(node).map(str::to_owned) else {
                break;
            };
            let attributes = self.attributes_of(node);
            let element = self.append_element(&name, attributes);
            self.active.set(index, element);
            index += 1;
        }
    }
}
