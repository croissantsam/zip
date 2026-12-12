//! The adoption agency algorithm for formatting end tags.
//!
//! The specification runs an outer loop of at most eight passes and moves the
//! children of a furthest block into a clone of the formatting element. The DOM
//! is append-only for now (`zip-dom` has no child removal), so this module
//! implements the steps that need no reparenting: the current-node fast path,
//! the stale-entry cleanup, the scope check, and the close with list removal.
//!
//! When a block sits between the formatting element and its end tag, the
//! formatting element closes in place and the block stays inside it. The
//! furthest-block reparenting step waits for DOM child removal.

use super::TreeBuilder;

impl TreeBuilder {
    /// Runs the adoption agency algorithm for the end tag `name`.
    pub(super) fn adoption_agency(&mut self, name: &str) {
        let current = self.current();
        if self.element_name(current) == Some(name) && !self.active.contains(current) {
            self.open.pop();
            return;
        }

        let Some(formatting_index) = self.last_formatting_index(name) else {
            self.close_element(name);
            return;
        };
        let Some(formatting) = self.active.get(formatting_index) else {
            return;
        };
        let Some(stack_index) = self.stack_index(formatting) else {
            self.active.remove_at(formatting_index);
            return;
        };
        if !self.in_scope(formatting) {
            return;
        }

        self.open.truncate(stack_index);
        self.active.remove_at(formatting_index);
    }
}
