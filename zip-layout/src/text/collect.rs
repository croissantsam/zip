//! Collects the inline content of one block into tokens.
//!
//! The walk reads the text nodes and the inline elements of a block, in
//! document order, and collapses white space as it goes. A block child is not
//! inline content, so this walk skips it and its subtree: the block pass lays
//! it out.

use super::control::Control;
use super::inline_box::InlineBox;
use super::style::{TextStyle, resolve};
use crate::is_block_child;
use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Elements whose text content is not text of the page.
const SILENT: [&str; 6] = ["script", "style", "template", "noscript", "title", "head"];

/// One piece of the inline content, after white space collapsing.
#[derive(Clone, Debug)]
pub(super) enum Token {
    /// A run of characters without a space, the unit a line breaks between.
    Word(Vec<(char, TextStyle)>),
    /// One space.
    Space {
        /// Style of the space.
        style: TextStyle,
        /// True when the space survives the start of a line.
        keep: bool,
    },
    /// One tab, which advances to the next tab stop of its line.
    Tab {
        /// Style of the tab.
        style: TextStyle,
    },
    /// A line feed that starts a new line.
    Break,
    /// A `textarea` control, which takes its own box.
    Control(Box<Control>),
    /// An element whose `display` is `inline-block`, which takes a box of its
    /// own around the inline content of the element.
    Inline(Box<InlineBox>),
}

/// Walks the inline content of one node and appends its pieces to `tokens`.
///
/// `pending` carries the collapsed white space across nodes, so a space written
/// before an inline element and one written after it collapse into one. Only
/// the runs this block owns are pushed, so a page keeps its text in document
/// order.
#[allow(clippy::too_many_arguments)]
pub(super) fn collect(
    document: &Document,
    styles: &ComputedStyles<'_>,
    node: NodeId,
    style: &TextStyle,
    size_text: &str,
    base: f32,
    tokens: &mut Vec<Token>,
    pending: &mut bool,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(text) = current.data().as_text() {
        append(text, style, tokens, pending);
        return;
    }
    let Some(element) = current.as_element() else {
        return;
    };
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br") {
        // A `<br>` is a forced line break, and it carries no text itself.
        flush(tokens);
        *pending = false;
        tokens.push(Token::Break);
        return;
    }
    if SILENT
        .iter()
        .any(|silent| name.eq_ignore_ascii_case(silent))
    {
        return;
    }
    let computed = styles.get(node);
    if computed.is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("none")) {
        return;
    }
    // A `textarea` is a control, not text: its content sits in its own box, so
    // it never joins the line of the block it stands in.
    if name.eq_ignore_ascii_case("textarea") {
        let mut text = String::new();
        content(document, current.children(), &mut text);
        let attribute = |name: &str| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case(name))
                .and_then(|attribute| attribute.value().trim().parse::<f32>().ok())
        };
        let cols = attribute("cols").unwrap_or(20.0);
        let rows = attribute("rows").unwrap_or(2.0);
        let (child_style, _) = resolve(computed, style, size_text);
        let control = Control::read(
            document,
            styles,
            node,
            child_style,
            computed,
            base,
            cols,
            rows,
            text,
        );
        tokens.push(Token::Control(Box::new(control)));
        *pending = false;
        return;
    }
    if computed.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) {
        // An inline-block is a box in the line, not text: its content sits in
        // that box, so it never joins the line of the block.
        let inline_block = InlineBox::read(document, styles, node, style, size_text, base);
        tokens.push(Token::Inline(Box::new(inline_block)));
        *pending = false;
        return;
    }
    if is_block_child(document, node, styles) {
        return;
    }
    let (child_style, child_text) = resolve(computed, style, size_text);
    for child in current.children() {
        collect(
            document,
            styles,
            *child,
            &child_style,
            &child_text,
            base,
            tokens,
            pending,
        );
    }
}

/// Reports whether a character is white space the text pass collapses.
///
/// CSS names a fixed set: space, tab, line feed, carriage return and form
/// feed. `char::is_whitespace` is wider than that, and it includes the
/// ideographic space `U+3000`, which CSS does not collapse: a page that writes
/// it expects a glyph as wide as a glyph.
fn is_white_space(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\n' | '\r' | '\u{0C}')
}

/// Appends the text content of a subtree, which is what a control holds.
fn content(document: &Document, children: &[NodeId], text: &mut String) {
    for child in children {
        let Some(node) = document.node(*child) else {
            continue;
        };
        if let Some(value) = node.data().as_text() {
            text.push_str(value);
        } else {
            content(document, node.children(), text);
        }
    }
}

/// Appends the characters of one text node, applying white space rules.
pub(super) fn append(text: &str, style: &TextStyle, tokens: &mut Vec<Token>, pending: &mut bool) {
    let white_space = style.white_space;
    for character in text.chars() {
        // The ideographic space is a space separator, not a glyph: it advances
        // one font size, paints nothing, never collapses and hangs at the end
        // of a line, which is what `white-space: pre` and `normal` both ask
        // for. Ahem draws nothing for it, so it must not paint a square.
        if character == '\u{3000}' {
            if *pending {
                *pending = false;
                flush(tokens);
                tokens.push(Token::Space {
                    style: *style,
                    keep: false,
                });
            }
            flush(tokens);
            tokens.push(Token::Space {
                style: *style,
                keep: true,
            });
            continue;
        }
        // Zero width characters paint nothing and take no room. A zero width
        // space is also a break opportunity, so it closes the word before it:
        // the next word starts a new token and a line may break there.
        if character == '\u{200B}' {
            flush(tokens);
            continue;
        }
        if matches!(character, '\u{200C}' | '\u{200D}' | '\u{FEFF}') {
            continue;
        }
        if is_white_space(character) {
            if character == '\n' && white_space.keeps_newlines() {
                flush(tokens);
                *pending = false;
                tokens.push(Token::Break);
            } else if white_space.keeps_spaces() {
                flush(tokens);
                // A tab reaches the next tab stop of its line, which the line
                // builder measures, so its width depends on where it starts.
                if character == '\t' {
                    tokens.push(Token::Tab { style: *style });
                } else {
                    tokens.push(Token::Space {
                        style: *style,
                        keep: true,
                    });
                }
                *pending = false;
            } else {
                *pending = true;
            }
            continue;
        }
        if *pending {
            *pending = false;
            flush(tokens);
            tokens.push(Token::Space {
                style: *style,
                keep: false,
            });
        }
        match tokens.last_mut() {
            Some(Token::Word(word)) => word.push((character, *style)),
            _ => tokens.push(Token::Word(vec![(character, *style)])),
        }
    }
}

/// Closes the word being written, so the next piece starts its own token.
fn flush(tokens: &mut Vec<Token>) {
    if let Some(Token::Word(word)) = tokens.last() {
        if word.is_empty() {
            tokens.pop();
        }
    }
}
