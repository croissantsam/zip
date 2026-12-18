//! Reads the font families a page declares in its style sources.

use super::{Fonts, Probe};

/// Words of a `font` or `font-family` value that name no family.
///
/// A family name never starts with a digit, so a size, a weight and a line
/// height are told apart by their first character as well.
const FONT_WORDS: [&str; 29] = [
    "normal",
    "italic",
    "oblique",
    "bold",
    "bolder",
    "lighter",
    "small-caps",
    "ultra-condensed",
    "extra-condensed",
    "condensed",
    "semi-condensed",
    "semi-expanded",
    "expanded",
    "extra-expanded",
    "ultra-expanded",
    "serif",
    "sans-serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
    "ui-serif",
    "ui-sans-serif",
    "ui-monospace",
    "ui-rounded",
    "math",
    "emoji",
    "fangsong",
    "important",
];

impl Probe {
    /// Returns how the page names its fonts.
    ///
    /// Only the `font` and `font-family` declarations of the `<style>` blocks
    /// and of the `style` attributes are read: this probe has no cascade and no
    /// selector matching. A family declared anywhere else, in a class of a
    /// linked sheet for instance, is invisible here, and the page then names no
    /// Ahem and keeps its `text` skip.
    pub(crate) fn fonts(&self) -> Fonts {
        let declared = self.declared_families();
        let mut ahem = false;
        let mut other = false;
        for source in self.style_sources() {
            for_each_family(source, &mut |family| {
                if family.eq_ignore_ascii_case("ahem") {
                    ahem = true;
                } else if !declared
                    .iter()
                    .any(|name| name.eq_ignore_ascii_case(family))
                {
                    other = true;
                }
            });
        }
        match (ahem, other) {
            (_, true) => Fonts::Other,
            (true, false) => Fonts::AhemOnly,
            (false, false) => Fonts::None,
        }
    }

    /// Returns the font families declared by an `@font-face` rule of a style
    /// block. A local `@font-face` is loaded by the runner, so a family it
    /// names is drawable and not an unknown family.
    fn declared_families(&self) -> Vec<String> {
        let mut families = Vec::new();
        for source in self.style_sources() {
            let cleaned = strip_css_comments(source);
            let mut rest = cleaned.as_str();
            while let Some(at) = find_ci(rest, "@font-face") {
                let after = &rest[at + "@font-face".len()..];
                let Some(open) = after.find('{') else {
                    break;
                };
                let body = &after[open + 1..];
                let Some(close) = body.find('}') else {
                    break;
                };
                for part in body[..close].split(';') {
                    let Some((name, value)) = part.split_once(':') else {
                        continue;
                    };
                    if !name.trim().eq_ignore_ascii_case("font-family") {
                        continue;
                    }
                    for family in value.split(['"', '\'', ',', ' ', '\n', '\t', '\r']) {
                        let family = family.trim();
                        if !family.is_empty() {
                            families.push(family.to_owned());
                        }
                    }
                }
                rest = &body[close + 1..];
            }
        }
        families
    }

    /// Returns the first font family the page names other than Ahem, when one
    /// exists.
    pub(crate) fn other_font(&self) -> Option<String> {
        let declared = self.declared_families();
        for source in self.style_sources() {
            let mut found = None;
            for_each_family(source, &mut |family| {
                if found.is_none()
                    && !family.eq_ignore_ascii_case("ahem")
                    && !declared
                        .iter()
                        .any(|name| name.eq_ignore_ascii_case(family))
                {
                    found = Some(family.to_owned());
                }
            });
            if found.is_some() {
                return found;
            }
        }
        None
    }
}

/// Returns `source` with every CSS comment replaced by a single space.
fn strip_css_comments(source: &str) -> String {
    let mut out = String::with_capacity(source.len());
    let mut rest = source;
    while let Some(at) = rest.find("/*") {
        out.push_str(&rest[..at]);
        out.push(' ');
        match rest[at + 2..].find("*/") {
            Some(end) => rest = &rest[at + 2 + end + 2..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}

/// Returns the index of `needle` in `haystack`, ignoring ASCII case.
fn find_ci(haystack: &str, needle: &str) -> Option<usize> {
    let lower = haystack.to_ascii_lowercase();
    lower.find(&needle.to_ascii_lowercase())
}

/// Calls `visit` for every font family named by one list of declarations.
///
/// A declaration block is split on `;`, and the selector or the brace in front
/// of a property is dropped, so `div { font: 25px/1 Ahem }` reads as `font`.
fn for_each_family<'a>(declarations: &'a str, visit: &mut impl FnMut(&'a str)) {
    for part in declarations.split(';') {
        let part = part.rsplit_once('{').map_or(part, |(_, rule)| rule);
        let Some((name, value)) = part.split_once(':') else {
            continue;
        };
        let name = name.trim();
        if !name.eq_ignore_ascii_case("font") && !name.eq_ignore_ascii_case("font-family") {
            continue;
        }
        for family in value.split(['"', '\'', ',', ' ', '\n', '\t', '\r']) {
            let family = family.trim();
            if family.is_empty() || names_no_family(family) {
                continue;
            }
            visit(family);
        }
    }
}

/// Reports whether one word of a font value is a size, a weight or a generic
/// family rather than a family name.
fn names_no_family(word: &str) -> bool {
    if FONT_WORDS
        .iter()
        .any(|known| word.eq_ignore_ascii_case(known))
    {
        return true;
    }
    word.chars()
        .next()
        .is_some_and(|first| first.is_ascii_digit() || first == '.' || first == '/')
}
