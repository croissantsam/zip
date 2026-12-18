//! White space collapsing and character classification of inline text.

use super::super::punctuation::is_punctuation;
use super::super::style::{FaceKind, TextStyle, TextTransform, resolve};
use super::token::{Pending, Token, Walk, flush};
use crate::font::FontSet;
use zip_dom::{Document, NodeId};
use zip_style::ComputedStyle;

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
    matches!(character, '\u{2028}' | '\u{2029}')
}

/// Reports whether a control character must paint a visible glyph.
fn visible_control(character: char) -> bool {
    matches!(
        character as u32,
        0x0000..=0x0008 | 0x000B | 0x000C | 0x000E..=0x001F | 0x007F..=0x009F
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
pub(crate) fn content(document: &Document, children: &[NodeId], text: &mut String) {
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
                let mapped = super::super::mathvariant::italic(character);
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

/// Returns the byte length of the `::first-letter` prefix of `text`.
///
/// The prefix holds the leading punctuation, the first non-punctuation
/// character, and the punctuation that follows it. Leading white space is part
/// of the prefix. `None` means the text holds no character to select.
fn first_letter_end(text: &str, keeps_spaces: bool, keeps_newlines: bool) -> Option<usize> {
    let mut characters = text.char_indices().peekable();
    let mut end = 0;
    let mut selected = false;
    while let Some(&(index, character)) = characters.peek() {
        if character.is_whitespace() {
            if !is_white_space(character) {
                return None;
            }
            let newline = matches!(character, '\n' | '\r' | '\u{000C}');
            if keeps_spaces || (newline && keeps_newlines) {
                return None;
            }
            characters.next();
            continue;
        }
        if is_punctuation(character) {
            selected = true;
            end = index + character.len_utf8();
            characters.next();
            continue;
        }
        selected = true;
        end = index + character.len_utf8();
        characters.next();
        while let Some(&(index, character)) = characters.peek() {
            if is_punctuation(character) {
                end = index + character.len_utf8();
                characters.next();
            } else {
                break;
            }
        }
        break;
    }
    (selected && end > 0).then_some(end)
}

/// Appends text, with the pending `::first-letter` style on its first cluster.
pub(crate) fn append_with_first(
    text: &str,
    style: &TextStyle,
    first: &mut Option<TextStyle>,
    fonts: &FontSet,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    if let Some(first_style) = first.take() {
        let white_space = style.white_space;
        if let Some(end) = first_letter_end(
            text,
            white_space.keeps_spaces(),
            white_space.keeps_newlines(),
        ) {
            let (prefix, rest) = text.split_at(end);
            append(prefix, &first_style, fonts, tokens, pending);
            if !rest.is_empty() {
                append(rest, style, fonts, tokens, pending);
            }
        } else {
            *first = Some(first_style);
            append(text, style, fonts, tokens, pending);
        }
    } else {
        append(text, style, fonts, tokens, pending);
    }
}

/// Appends the generated content of one pseudo-element to the tokens.
#[allow(clippy::too_many_arguments)]
pub(crate) fn append_pseudo(
    walk: &Walk<'_, '_, '_>,
    parent: &TextStyle,
    parent_text: &str,
    pseudo: Option<&ComputedStyle<'_>>,
    content: Option<&str>,
    first: &mut Option<TextStyle>,
    tokens: &mut Vec<Token>,
    pending: &mut Pending,
) {
    let (Some(pseudo), Some(content)) = (pseudo, content) else {
        return;
    };
    if content.is_empty() {
        return;
    }
    let (style, _) = resolve(Some(pseudo), parent, parent_text, walk.fonts);
    append_with_first(content, &style, first, walk.fonts, tokens, pending);
}

/// Appends the characters of one text node, applying white space rules.
pub(crate) fn append(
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
        // A carriage return acts as a space in every white space mode.
        if character == '\r' {
            if characters.peek() == Some(&'\n') {
                characters.next();
            }
            character = ' ';
        }
        // Line-breaking classes BK and NL always force a break.
        if forced_break(character) {
            flush(tokens);
            *pending = Pending::default();
            tokens.push(Token::Break);
            continue;
        }
        // Other control characters paint a visible glyph.
        let character = if visible_control(character) {
            '\u{25A1}'
        } else {
            character
        };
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
