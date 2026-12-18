//! Resolved `::before` and `::after` generated text, with CSS counters.

mod format;
mod scan;

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use format::{format_counter, known_style};
use scan::{attribute, read_call, read_string, read_whole_string, split_arguments, starts_with_ci};
use zip_dom::{Document, NodeId};

/// A stack of CSS counter scopes, outer scope first.
#[derive(Default)]
struct Counters {
    scopes: Vec<Vec<(String, i32)>>,
}

impl Counters {
    /// Adds one element or pseudo-element scope.
    fn push(&mut self) {
        self.scopes.push(Vec::new());
    }

    /// Removes the innermost scope.
    fn pop(&mut self) {
        self.scopes.pop();
    }

    /// Applies a `counter-reset` value to the innermost scope.
    fn reset(&mut self, value: &str) {
        for (name, amount) in pairs(value, 0) {
            let scope = self.scopes.last_mut();
            let Some(scope) = scope else {
                continue;
            };
            if let Some(entry) = scope.iter_mut().find(|(known, _)| *known == name) {
                entry.1 = amount;
            } else {
                scope.push((name, amount));
            }
        }
    }

    /// Applies a `counter-increment` value to the nearest counter.
    fn increment(&mut self, value: &str) {
        for (name, amount) in pairs(value, 1) {
            let found = self.scopes.iter_mut().rev().find_map(|scope| {
                scope
                    .iter_mut()
                    .find(|(known, _)| *known == name)
                    .map(|entry| {
                        entry.1 = entry.1.saturating_add(amount);
                    })
            });
            if found.is_none()
                && let Some(scope) = self.scopes.last_mut()
            {
                scope.push((name, amount));
            }
        }
    }

    /// Returns the innermost value of one counter, or zero when absent.
    fn value(&self, name: &str) -> i32 {
        self.scopes
            .iter()
            .rev()
            .find_map(|scope| {
                scope
                    .iter()
                    .find(|(known, _)| known == name)
                    .map(|(_, value)| *value)
            })
            .unwrap_or(0)
    }

    /// Returns every value of one counter, from the outermost scope inward.
    fn all(&self, name: &str) -> Vec<i32> {
        self.scopes
            .iter()
            .filter_map(|scope| {
                scope
                    .iter()
                    .find(|(known, _)| known == name)
                    .map(|(_, value)| *value)
            })
            .collect()
    }
}

/// Splits a counter declaration into name and amount pairs.
fn pairs(value: &str, default: i32) -> Vec<(String, i32)> {
    let mut out = Vec::new();
    let mut words = value.split_ascii_whitespace().peekable();
    while let Some(name) = words.next() {
        if name.eq_ignore_ascii_case("none") {
            continue;
        }
        let amount = words
            .peek()
            .and_then(|word| word.parse::<i32>().ok())
            .inspect(|_| {
                words.next();
            })
            .unwrap_or(default);
        out.push((name.to_owned(), amount));
    }
    out
}

/// Resolves the before and after text of every node of a document.
pub(crate) fn resolve(
    document: &Document,
    styles: &[ComputedStyle<'_>],
    before: &[Option<Box<ComputedStyle<'_>>>],
    after: &[Option<Box<ComputedStyle<'_>>>],
) -> (Vec<Option<String>>, Vec<Option<String>>) {
    let mut before_text = vec![None; styles.len()];
    let mut after_text = vec![None; styles.len()];
    let mut counters = Counters::default();
    walk(
        document,
        document.root(),
        styles,
        before,
        after,
        &mut counters,
        &mut before_text,
        &mut after_text,
    );
    (before_text, after_text)
}

/// Walks one node in document order, with its counter scope.
#[allow(clippy::too_many_arguments)]
fn walk(
    document: &Document,
    node: NodeId,
    styles: &[ComputedStyle<'_>],
    before: &[Option<Box<ComputedStyle<'_>>>],
    after: &[Option<Box<ComputedStyle<'_>>>],
    counters: &mut Counters,
    before_text: &mut [Option<String>],
    after_text: &mut [Option<String>],
) {
    let Some(current) = document.node(node) else {
        return;
    };
    let index = usize::try_from(node.get().saturating_sub(1)).ok();
    let is_element = current.as_element().is_some();
    if is_element {
        counters.push();
        if let Some(style) = index.and_then(|index| styles.get(index)) {
            counters.reset(style.get(PropertyId::CounterReset));
            counters.increment(style.get(PropertyId::CounterIncrement));
        }
        if let Some(pseudo) = index
            .and_then(|index| before.get(index))
            .and_then(|p| p.as_deref())
        {
            let isolated = node == document.root();
            if isolated {
                counters.push();
            }
            counters.reset(pseudo.get(PropertyId::CounterReset));
            counters.increment(pseudo.get(PropertyId::CounterIncrement));
            if let Some(index) = index {
                if let Some(entry) = before_text.get_mut(index) {
                    *entry = content_text(document, node, pseudo, counters);
                }
            }
            if isolated {
                counters.pop();
            }
        }
    }
    for child in current.children() {
        walk(
            document,
            *child,
            styles,
            before,
            after,
            counters,
            before_text,
            after_text,
        );
    }
    if is_element {
        if let Some(pseudo) = index
            .and_then(|index| after.get(index))
            .and_then(|p| p.as_deref())
        {
            let isolated = node == document.root();
            if isolated {
                counters.push();
            }
            counters.reset(pseudo.get(PropertyId::CounterReset));
            counters.increment(pseudo.get(PropertyId::CounterIncrement));
            if let Some(index) = index {
                if let Some(entry) = after_text.get_mut(index) {
                    *entry = content_text(document, node, pseudo, counters);
                }
            }
            if isolated {
                counters.pop();
            }
        }
        counters.pop();
    }
}

/// Turns one `content` value into text for an element and its counters.
fn content_text(
    document: &Document,
    node: NodeId,
    style: &ComputedStyle<'_>,
    counters: &Counters,
) -> Option<String> {
    let value = style.get(PropertyId::Content).trim();
    if value.is_empty()
        || value.eq_ignore_ascii_case("normal")
        || value.eq_ignore_ascii_case("none")
    {
        return None;
    }
    let mut text = String::new();
    let mut index = 0;
    let mut any = false;
    while index < value.len() {
        let rest = &value[index..];
        let bytes = rest.as_bytes();
        if bytes.first().is_some_and(u8::is_ascii_whitespace) {
            index += 1;
            continue;
        }
        if bytes[0] == b'"' || bytes[0] == b'\'' {
            let (decoded, next) = read_string(value, index)?;
            text.push_str(&decoded);
            index = next;
            any = true;
            continue;
        }
        if starts_with_ci(rest, "attr(") {
            let (inner, next) = read_call(value, index, "attr(")?;
            let name = inner.split(',').next()?.trim();
            if let Some(attribute) = attribute(document, node, name) {
                text.push_str(attribute);
            }
            index = next;
            any = true;
            continue;
        }
        if starts_with_ci(rest, "counter(") || starts_with_ci(rest, "counters(") {
            let many = starts_with_ci(rest, "counters(");
            let head = if many { "counters(" } else { "counter(" };
            let (inner, next) = read_call(value, index, head)?;
            let parts = split_arguments(&inner);
            let limit = if many { 3 } else { 2 };
            if parts.len() > limit {
                return None;
            }
            let name = parts.first()?.trim();
            let (separator, style_name) = if many {
                let separator = parts.get(1).map_or("", |part| part.trim());
                let separator =
                    read_whole_string(separator).unwrap_or_else(|| separator.to_owned());
                (Some(separator), parts.get(2).map(|part| part.trim()))
            } else {
                (None, parts.get(1).map(|part| part.trim()))
            };
            let style_name = style_name.unwrap_or("decimal");
            if !known_style(style_name) {
                return None;
            }
            if let Some(separator) = separator {
                let values = counters.all(name);
                if values.is_empty() {
                    text.push_str(&format_counter(0, style_name));
                } else {
                    let pieces: Vec<String> = values
                        .into_iter()
                        .map(|value| format_counter(value, style_name))
                        .collect();
                    text.push_str(&pieces.join(&separator));
                }
            } else {
                text.push_str(&format_counter(counters.value(name), style_name));
            }
            index = next;
            any = true;
            continue;
        }
        return None;
    }
    any.then_some(text)
}
