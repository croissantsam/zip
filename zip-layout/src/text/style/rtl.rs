//! The base direction of a block: `direction` and the `dir` attribute.

use zip_dom::{Document, NodeId};
use zip_style::{ComputedStyles, PropertyId};

/// Returns true when the text of a block runs from right to left.
///
/// The computed `direction` comes first, and the `dir` attribute of the block
/// or of its nearest ancestor that carries one comes next: HTML maps `dir` to
/// the same property as a presentational hint. A block whose text mixes both
/// directions is read the same way: bidi ordering is not part of this slice.
pub(crate) fn is_rtl(document: &Document, styles: &ComputedStyles<'_>, node: NodeId) -> bool {
    if styles.get(node).is_some_and(|style| {
        style
            .get(PropertyId::Direction)
            .trim()
            .eq_ignore_ascii_case("rtl")
    }) {
        return true;
    }
    let mut current = Some(node);
    while let Some(node) = current {
        let parent = document.node(node).and_then(|node| node.parent());
        let Some(element) = document.node(node).and_then(|node| node.as_element()) else {
            return false;
        };
        let dir = element
            .attributes()
            .iter()
            .find(|attribute| attribute.name().eq_ignore_ascii_case("dir"))
            .map(|attribute| attribute.value());
        match dir {
            Some(dir) if dir.eq_ignore_ascii_case("rtl") => return true,
            Some(dir) if dir.eq_ignore_ascii_case("ltr") => return false,
            Some(dir) if dir.eq_ignore_ascii_case("auto") => {
                return document
                    .node(node)
                    .is_some_and(|node| auto_rtl(document, node.children(), 0));
            }
            _ => current = parent,
        }
    }
    false
}

/// Reports whether the first strong character of a subtree is right to left.
///
/// This is the `dir=auto` rule, cut to the scripts the slice can name: a Hebrew
/// or Arabic letter makes the element right to left, and any other letter makes
/// it left to right. Digits and punctuation are not strong, so the walk skips
/// them, and `depth` bounds a tree that is deeper than any page this slice
/// paints.
fn auto_rtl(document: &Document, children: &[NodeId], depth: usize) -> bool {
    if depth > 64 {
        return false;
    }
    for child in children {
        let Some(node) = document.node(*child) else {
            continue;
        };
        if let Some(text) = node.data().as_text() {
            for character in text.chars() {
                if character == '\u{200F}' || character == '\u{061C}' {
                    return true;
                }
                if character == '\u{200E}' {
                    return false;
                }
                if character.is_alphabetic() {
                    return is_rtl_character(character);
                }
            }
            continue;
        }
        if let Some(element) = node.as_element() {
            let name = element.qualified_name();
            if SILENT_TEXT
                .iter()
                .any(|silent| name.eq_ignore_ascii_case(silent))
            {
                continue;
            }
            if auto_rtl(document, node.children(), depth + 1) {
                return true;
            }
        }
    }
    false
}

/// Elements whose text does not take part in `dir=auto`.
const SILENT_TEXT: [&str; 4] = ["script", "style", "template", "noscript"];

/// Reports whether a character belongs to a script that runs right to left.
pub(crate) fn is_rtl_character(character: char) -> bool {
    matches!(character as u32,
        0x0590..=0x08FF | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF | 0x10800..=0x10FFF
    )
}
