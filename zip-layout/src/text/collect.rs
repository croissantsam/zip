//! Collects the inline content of one block into tokens.
//!
//! The walk reads the text nodes and the inline elements of a block, in
//! document order, and collapses white space as it goes. A block child is not
//! inline content, so this walk skips it and its subtree: the block pass lays
//! it out.

use super::control::Control;
use super::inline_box::InlineBox;
use super::style::{FaceKind, TextStyle, TextTransform, WhiteSpace, resolve};
use crate::font::FontSet;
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
    /// A no-break space, which advances but paints nothing and never breaks.
    NoBreakSpace {
        /// Style of the space.
        style: TextStyle,
    },
    /// A glue space (U+2007, U+202F), which advances but paints nothing and
    /// forbids a break on both sides.
    GlueSpace {
        /// Style of the space.
        style: TextStyle,
    },
    /// One tab, which advances to the next tab stop of its line.
    Tab {
        /// Style of the tab.
        style: TextStyle,
    },
    /// A line feed that starts a new line.
    Break,
    /// Horizontal padding of an inline element edge, which takes room.
    Edge {
        /// Style of the inline element.
        style: TextStyle,
        /// Width of the edge, in CSS pixels.
        width: f32,
    },
    /// A zero width space, which offers a break point without taking room.
    ZeroWidth {
        /// True when the white space of the break offers a soft wrap.
        wraps: bool,
    },
    /// A soft hyphen, which shows a hyphen only when the line breaks there.
    SoftHyphen {
        /// Style of the hyphen.
        style: TextStyle,
    },
    /// A group of inline content with `wrap-inside: avoid`.
    Avoid(Vec<Token>),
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
    fonts: &FontSet,
    images: Option<&std::collections::HashMap<String, crate::ImageSize>>,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    let Some(current) = document.node(node) else {
        return;
    };
    if let Some(text) = current.data().as_text() {
        if current
            .parent()
            .and_then(|parent| document.element_name(parent))
            .is_some_and(|name| name.eq_ignore_ascii_case("mspace"))
        {
            return;
        }
        // HTML drops one line feed right after a `<pre>` start tag, as the
        // parser does for `<textarea>`.
        let text = if current.parent().is_some_and(|parent| {
            document
                .node(parent)
                .and_then(|node| node.as_element())
                .is_some_and(|element| element.qualified_name().eq_ignore_ascii_case("pre"))
                && document
                    .node(parent)
                    .and_then(|node| node.children().first().copied())
                    == Some(node)
        }) {
            text.strip_prefix("\r\n")
                .or_else(|| text.strip_prefix('\n'))
                .unwrap_or(text)
        } else {
            text
        };
        append(text, style, fonts, tokens, pending);
        return;
    }
    let Some(element) = current.as_element() else {
        return;
    };
    if current
        .parent()
        .and_then(|parent| styles.get(parent))
        .is_some_and(|parent| {
            crate::flex_style::is_flex(Some(parent)) || crate::grid::is_grid(Some(parent))
        })
    {
        return;
    }
    let name = element.qualified_name();
    if name.eq_ignore_ascii_case("br") {
        // A `<br>` is a forced line break, and it carries no text itself.
        flush(tokens);
        *pending = Pending::default();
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
    if crate::scheme(computed) == crate::Scheme::Absolute && name.eq_ignore_ascii_case("math") {
        return;
    }
    if crate::scheme(computed) == crate::Scheme::Absolute
        && current.parent().is_some_and(|parent| {
            is_block_child(document, parent, styles)
                || styles.get(parent).is_some_and(|parent| {
                    crate::flex_style::is_flex(Some(parent))
                        || crate::grid::is_grid(Some(parent))
                        || crate::float::block_level(Some(parent))
                })
        })
    {
        return;
    }
    if name.eq_ignore_ascii_case("wbr") {
        // A `<wbr>` offers the same break opportunity as a zero width space,
        // without taking room or painting anything.
        let (child_style, _) = resolve(computed, style, size_text, fonts);
        pending.emit('\u{200B}', &child_style, tokens);
        flush(tokens);
        tokens.push(Token::ZeroWidth {
            wraps: child_style.white_space.wraps(),
        });
        pending.written('\u{200B}');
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
        let (mut child_style, _) = resolve(computed, style, size_text, fonts);
        if child_style.white_space == WhiteSpace::Normal {
            child_style.white_space = WhiteSpace::PreWrap;
        }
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
            fonts,
        );
        if child_style.left_margin != 0.0 {
            tokens.push(Token::Edge {
                style: child_style,
                width: child_style.left_margin,
            });
        }
        tokens.push(Token::Control(Box::new(control)));
        if child_style.right_margin != 0.0 {
            tokens.push(Token::Edge {
                style: child_style,
                width: child_style.right_margin,
            });
        }
        *pending = Pending::default();
        return;
    }
    if crate::image::is_image_element(document, node)
        && !computed
            .is_some_and(|style| style.get(PropertyId::Display).eq_ignore_ascii_case("block"))
    {
        let inline_image = InlineBox::read(
            document, styles, node, style, size_text, base, fonts, images,
        );
        tokens.push(Token::Inline(Box::new(inline_image)));
        *pending = Pending::default();
        return;
    }
    if computed.is_some_and(|style| {
        style
            .get(PropertyId::Display)
            .eq_ignore_ascii_case("inline-block")
    }) {
        // An inline-block is a box in the line, not text: its content sits in
        // that box, so it never joins the line of the block.
        let inline_block = InlineBox::read(
            document, styles, node, style, size_text, base, fonts, images,
        );
        tokens.push(Token::Inline(Box::new(inline_block)));
        *pending = Pending::default();
        return;
    }
    if is_block_child(document, node, styles)
        || crate::flex::is_flex(computed)
        || crate::grid::is_grid(computed)
        || crate::float::block_level(computed)
        || crate::float::side(computed).is_some()
    {
        return;
    }
    let (mut child_style, child_text) = resolve(computed, style, size_text, fonts);
    if child_style.paint.is_none()
        && document.element_namespace_uri(node) == Some("http://www.w3.org/1998/Math/MathML")
    {
        child_style.paint = style.paint;
    }
    let own_avoid = computed.is_some_and(|computed| {
        computed
            .get(PropertyId::WrapInside)
            .trim()
            .eq_ignore_ascii_case("avoid")
    });
    if own_avoid {
        pending.flush_space(style, tokens);
        let mut inner = Vec::new();
        let mut inner_pending = Pending::default();
        let left_edge = child_style.left_padding + child_style.left_margin;
        if left_edge != 0.0 {
            inner.push(Token::Edge {
                style: child_style,
                width: left_edge,
            });
        }
        for child in current.children() {
            collect(
                document,
                styles,
                *child,
                &child_style,
                &child_text,
                base,
                fonts,
                images,
                &mut inner,
                &mut inner_pending,
            );
        }
        let right_edge = child_style.right_padding + child_style.right_margin;
        if right_edge != 0.0 {
            inner.push(Token::Edge {
                style: child_style,
                width: right_edge,
            });
        }
        inner_pending.flush_space(&child_style, &mut inner);
        if has_break(&inner) {
            flush(tokens);
            tokens.extend(inner);
        } else {
            flush(tokens);
            tokens.push(Token::Avoid(inner));
        }
        return;
    }
    let left_edge = child_style.left_padding + child_style.left_margin;
    if left_edge != 0.0 {
        tokens.push(Token::Edge {
            style: child_style,
            width: left_edge,
        });
    }
    for child in current.children() {
        collect(
            document,
            styles,
            *child,
            &child_style,
            &child_text,
            base,
            fonts,
            images,
            tokens,
            pending,
        );
    }
    let right_edge = child_style.right_padding + child_style.right_margin;
    if right_edge != 0.0 {
        tokens.push(Token::Edge {
            style: child_style,
            width: right_edge,
        });
    }
}

/// The white space state carried across the nodes of one block.
///
/// A collapsed white space waits until the next glyph is known, because a
/// collapsible segment break between two East Asian wide characters or beside
/// a zero width space disappears instead of becoming a space.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Pending {
    /// A collapsed white space waits for the next glyph.
    space: bool,
    /// The waiting white space holds a collapsible segment break.
    segment: bool,
    /// The last character written before the waiting white space.
    last: Option<char>,
}

impl Pending {
    /// Writes the waiting white space before the glyph `next`, unless the
    /// segment break transformation removes it.
    pub(super) fn emit(&mut self, next: char, style: &TextStyle, tokens: &mut Vec<Token>) {
        if !self.space && !self.segment {
            return;
        }
        let removable = self.segment && removable(self.last, next);
        self.space = false;
        self.segment = false;
        if removable {
            return;
        }
        flush(tokens);
        tokens.push(Token::Space {
            style: *style,
            keep: false,
        });
    }

    /// Writes a waiting collapsible space before a grouped inline box, so the
    /// space stays outside the group and a break may occur before it.
    pub(super) fn flush_space(&mut self, style: &TextStyle, tokens: &mut Vec<Token>) {
        if self.space || self.segment {
            let removable = false;
            self.space = false;
            self.segment = false;
            if !removable {
                flush(tokens);
                tokens.push(Token::Space {
                    style: *style,
                    keep: false,
                });
            }
        }
    }

    /// Remembers the last character written, for the next segment break.
    fn written(&mut self, character: char) {
        self.last = Some(character);
    }
}

/// Reports whether a token list holds a forced line break.
fn has_break(tokens: &[Token]) -> bool {
    tokens.iter().any(|token| match token {
        Token::Break => true,
        Token::Avoid(inner) => has_break(inner),
        _ => false,
    })
}

/// Reports whether a collapsible segment break between `before` and `after` disappears.
///
/// A break next to a zero width space goes, and so does one between two East
/// Asian wide characters that are neither Hangul.
fn removable(before: Option<char>, after: char) -> bool {
    let Some(before) = before else {
        return false;
    };
    before == '\u{200B}' || after == '\u{200B}' || (wide(before) && wide(after))
}

/// Reports whether a character is East Asian wide or fullwidth, never Hangul.
fn wide(character: char) -> bool {
    let code = character as u32;
    if matches!(code, 0x1100..=0x11FF | 0x3130..=0x318F | 0xAC00..=0xD7AF) {
        return false;
    }
    matches!(
        code,
        0x2E80..=0xA4CF | 0xF900..=0xFAFF | 0xFE30..=0xFE4F | 0xFF00..=0xFFEF | 0x20000..=0x3FFFD
    )
}

/// Reports whether a character is a format control that paints nothing and
/// takes no room.
fn zero_width_format(character: char) -> bool {
    matches!(
        character as u32,
        0x061C | 0x180E | 0x200C..=0x200F | 0x202A..=0x202E | 0x2060..=0x206F | 0xFEFF
    )
}

/// Reports whether a character always forces a line break, as BK and NL
/// classes ask.
fn forced_break(character: char) -> bool {
    matches!(
        character,
        '\u{000B}' | '\u{000C}' | '\u{0085}' | '\u{2028}' | '\u{2029}'
    )
}

/// Reports whether a character is a Unicode space separator (Zs) other than
/// the non-breaking space.
fn is_space_separator(character: char) -> bool {
    matches!(
        character,
        '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{202F}' | '\u{205F}' | '\u{3000}'
    )
}

/// Reports whether a character is white space the text pass collapses.
///
/// CSS names a fixed set: space, tab, line feed, carriage return and form
/// feed. `char::is_whitespace` is wider than that, and it includes the
/// ideographic space `U+3000`, which CSS does not collapse: a page that writes
/// it expects a glyph as wide as a glyph.
fn is_white_space(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\n' | '\r')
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

/// Applies `text-transform` to the characters of one text node.
fn transform_text(
    text: &str,
    transform: TextTransform,
    collapse: bool,
    face: FaceKind,
    fonts: &FontSet,
) -> String {
    match transform {
        TextTransform::None => text.to_string(),
        TextTransform::Uppercase => text.chars().flat_map(char::to_uppercase).collect(),
        TextTransform::Lowercase => text.chars().flat_map(char::to_lowercase).collect(),
        TextTransform::Capitalize => {
            let mut start = true;
            let mut out = String::new();
            for character in text.chars() {
                if character.is_whitespace() {
                    start = true;
                    out.push(character);
                } else if start {
                    start = false;
                    out.extend(character.to_uppercase());
                } else {
                    out.push(character);
                }
            }
            out
        }
        TextTransform::MathAuto => text
            .chars()
            .map(|character| {
                let mapped = super::mathvariant::italic(character);
                if mapped != character
                    && let FaceKind::Face(font) = face
                    && !fonts.has_glyph(font, mapped)
                {
                    return character;
                }
                mapped
            })
            .collect(),
        TextTransform::FullWidth => {
            let mut space = false;
            let mut out = String::new();
            for character in text.chars() {
                if character == ' ' {
                    if collapse && space {
                        continue;
                    }
                    space = true;
                    out.push('\u{3000}');
                } else {
                    space = false;
                    if ('!'..='~').contains(&character) {
                        out.push(char::from_u32(character as u32 + 0xFEE0).unwrap_or(character));
                    } else {
                        out.push(character);
                    }
                }
            }
            out
        }
    }
}

/// Appends the characters of one text node, applying white space rules.
pub(super) fn append(
    text: &str,
    style: &TextStyle,
    fonts: &FontSet,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    let white_space = style.white_space;
    let transformed;
    let text = match style.transform {
        TextTransform::None => text,
        transform => {
            transformed = transform_text(
                text,
                transform,
                !white_space.keeps_spaces(),
                style.face,
                fonts,
            );
            &transformed
        }
    };
    let mut characters = text.chars().peekable();
    while let Some(mut character) = characters.next() {
        // A carriage return stands for a line feed, and CRLF counts as one.
        if character == '\r' {
            if characters.peek() == Some(&'\n') {
                characters.next();
            }
            character = '\n';
        }
        // Line-breaking classes BK and NL always force a break.
        if forced_break(character) {
            flush(tokens);
            *pending = Pending::default();
            tokens.push(Token::Break);
            continue;
        }
        // A no-break space is blank in Ahem and never offers a break point.
        // It does not collapse, so it keeps its advance in the middle of a
        // line.
        if character == '\u{00A0}' {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::NoBreakSpace { style: *style });
            pending.written(character);
            continue;
        }
        // Figure space and narrow no-break space are glue (U+2007, U+202F):
        // they advance like a space but offer no break on either side.
        if matches!(character, '\u{2007}' | '\u{202F}') {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::GlueSpace { style: *style });
            pending.written(character);
            continue;
        }
        // A Unicode space separator other than no-break space is a space, not
        // a glyph: it advances one font size and paints nothing, and Ahem
        // draws nothing for it. It never collapses.
        if is_space_separator(character) {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::Space {
                style: *style,
                keep: true,
            });
            pending.written(character);
            continue;
        }
        // Zero width characters paint nothing and take no room. A zero width
        // space is also a break opportunity, so it closes the word before it:
        // the next word starts a new token and a line may break there.
        if character == '\u{200B}' {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::ZeroWidth {
                wraps: white_space.wraps(),
            });
            pending.written(character);
            continue;
        }
        if character == '\u{00AD}' {
            pending.emit(character, style, tokens);
            flush(tokens);
            tokens.push(Token::SoftHyphen { style: *style });
            pending.written(character);
            continue;
        }
        if zero_width_format(character) {
            continue;
        }
        if is_white_space(character) {
            if character == '\n' && white_space.keeps_newlines() {
                flush(tokens);
                *pending = Pending::default();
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
                *pending = Pending::default();
            } else {
                pending.space = true;
                if character == '\n' {
                    pending.segment = true;
                }
            }
            continue;
        }
        pending.emit(character, style, tokens);
        match tokens.last_mut() {
            Some(Token::Word(word)) => word.push((character, *style)),
            _ => tokens.push(Token::Word(vec![(character, *style)])),
        }
        pending.written(character);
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
