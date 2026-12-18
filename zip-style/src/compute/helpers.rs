//! Element hint helpers: direction, currentcolor, style attributes and node slots.

use crate::computed::ComputedStyle;
use crate::property::PropertyId;
use std::borrow::Cow;
use zip_css::{Declaration, parse_declarations};
use zip_dom::{Document, NodeId};

/// Finds the direction of the first strong character in the descendants of
/// `node`, for the HTML `dir=auto` presentational hint.
pub(super) fn auto_direction(document: &Document, node: NodeId) -> Option<&'static str> {
    let current = document.node(node)?;
    for child in current.children() {
        let Some(child_node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = child_node
            .data()
            .as_text()
            .or_else(|| child_node.data().as_cdata())
        {
            for character in text.chars() {
                if character == '\u{200F}' || is_rtl_strong(character) {
                    return Some("rtl");
                }
                if character == '\u{200E}'
                    || (character.is_alphabetic() && !is_rtl_strong(character))
                {
                    return Some("ltr");
                }
            }
            continue;
        }
        let Some(element) = child_node.as_element() else {
            continue;
        };
        let name = element.name();
        if name.eq_ignore_ascii_case("script")
            || name.eq_ignore_ascii_case("style")
            || name.eq_ignore_ascii_case("template")
        {
            continue;
        }
        if element.attribute("dir").is_some() {
            continue;
        }
        if let Some(direction) = auto_direction(document, *child) {
            return Some(direction);
        }
    }
    None
}

fn is_rtl_strong(character: char) -> bool {
    matches!(
        character as u32,
        0x0590..=0x08FF
            | 0xFB1D..=0xFDFF
            | 0xFE70..=0xFEFF
            | 0x10800..=0x10FFF
            | 0x1E800..=0x1EFFF
    )
}

/// Replaces `currentcolor` in `border-color`, `background-color`,
/// `text-decoration-color` and `outline-color` with the computed `color` of the
/// same element.
///
/// CSS resolves the keyword where the value is used, so an inherited `color`
/// reaches the border and the background of every descendant.
pub(super) fn resolve_current_color<'a>(style: &mut ComputedStyle<'a>) {
    let color = if style
        .get(PropertyId::Color)
        .eq_ignore_ascii_case("currentcolor")
    {
        Cow::Borrowed(PropertyId::Color.initial())
    } else {
        style.value(PropertyId::Color)
    };
    for property in [
        PropertyId::BorderColor,
        PropertyId::BackgroundColor,
        PropertyId::TextDecorationColor,
        PropertyId::OutlineColor,
    ] {
        if style.get(property).eq_ignore_ascii_case("currentcolor") {
            style.set(property, color.clone());
        }
    }
}

/// Parses the declarations of one element's `style` attribute.
///
/// Returns an empty list when the element has no such attribute. The returned
/// declarations borrow the attribute text, which the document owns.
pub(super) fn inline_declarations<'a>(
    document: &'a Document,
    node: NodeId,
) -> Vec<Declaration<'a>> {
    let value = document
        .node(node)
        .and_then(|current| current.data().as_element())
        .and_then(|element| {
            element
                .attributes()
                .iter()
                .find(|attribute| attribute.name().eq_ignore_ascii_case("style"))
        })
        .map(|attribute| attribute.value());
    value.map(parse_declarations).unwrap_or_default()
}

/// Returns the slot of a node identifier in the style vector.
pub(super) fn slot(node: NodeId) -> Option<usize> {
    usize::try_from(node.get().checked_sub(1)?).ok()
}
