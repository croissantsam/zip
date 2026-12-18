//! Reads local stylesheets, resolves their imports and filters Ahem rules.

use std::fs;
use std::path::{Path, PathBuf};

use super::data::data_sheet;
use super::urls::{local_path, rebase_urls};

/// Depth of `@import` resolution inside one sheet.
///
/// A sheet reached from a `<link>` starts at 0, so two levels of import are
/// resolved. A deeper one stays as written, and the page keeps its skip.
const MAX_IMPORT_DEPTH: usize = 2;

/// Resolves the imports of one style block and returns the block unchanged
/// elsewhere.
pub(super) fn style_block(
    suite: &Path,
    base: &Path,
    block: &str,
    stack: &mut Vec<PathBuf>,
) -> String {
    let Some(open) = block.find('>') else {
        return block.to_owned();
    };
    let inner = open + 1;
    let end = find_ci(&block[inner..], "</style").map_or(block.len(), |offset| inner + offset);
    let css = resolve_imports(suite, base, &block[inner..end], stack, 0);
    let css = strip_ahem_font_faces(&css);
    format!("{}{css}{}", &block[..inner], &block[end..])
}

/// Replaces every local `@import` of one sheet with the content of the file.
fn resolve_imports(
    suite: &Path,
    base: &Path,
    css: &str,
    stack: &mut Vec<PathBuf>,
    depth: usize,
) -> String {
    if depth >= MAX_IMPORT_DEPTH {
        return css.to_owned();
    }
    let mut out = String::with_capacity(css.len());
    let mut pos = 0;
    while let Some(offset) = find_ci(&css[pos..], "@import") {
        let at = pos + offset;
        out.push_str(&css[pos..at]);
        let Some(semi) = css[at..].find(';') else {
            pos = at;
            break;
        };
        let end = at + semi + 1;
        let statement = &css[at..end];
        match import_target(statement) {
            Some((_, Media::DoesNotApply)) => {}
            Some((href, Media::Applies)) => {
                let nested = read_sheet(suite, base, href, stack, depth + 1);
                out.push_str(nested.as_deref().unwrap_or(statement));
            }
            Some((_, Media::Unknown)) | None => out.push_str(statement),
        }
        pos = end;
    }
    out.push_str(css.get(pos..).unwrap_or_default());
    out
}

/// Returns the href of an `@import` statement and how its media list applies.
///
/// A statement that carries a layer or a condition after the href reads as
/// [`Media::Unknown`], so it stays as written and the page keeps its skip. A
/// statement that names no sheet returns `None`.
fn import_target(statement: &str) -> Option<(&str, Media)> {
    let statement = statement.trim_end();
    let statement = statement.strip_suffix(';').unwrap_or(statement).trim_end();
    if !statement
        .get(..7)
        .is_some_and(|head| head.eq_ignore_ascii_case("@import"))
    {
        return None;
    }
    let rest = statement.get(7..)?.trim_start();
    if rest.len() >= 4
        && rest
            .get(..4)
            .is_some_and(|head| head.eq_ignore_ascii_case("url("))
    {
        let inner = rest.get(4..)?;
        let close = inner.find(')')?;
        let href = unquote(inner.get(..close)?.trim())?;
        let media = inner.get(close + 1..)?;
        Some((href, media_list(media)))
    } else {
        let quote = rest.chars().next()?;
        if quote != '"' && quote != '\'' {
            return None;
        }
        let inner = rest.get(1..)?;
        let close = inner.find(quote)?;
        let href = inner.get(..close)?;
        let media = inner.get(close + quote.len_utf8()..)?;
        Some((href, media_list(media)))
    }
}

/// How a media query list applies to the render the runner makes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Media {
    /// At least one query applies: the sheet or the import is used.
    Applies,
    /// No query applies: the sheet or the import is dropped.
    DoesNotApply,
    /// A query this reader does not evaluate: the tag stays as written.
    Unknown,
}

/// Reads a media query list for a screen render of 800 by 600.
///
/// Only the forms that need no evaluation are known: `all`, `screen` and
/// `not print` apply, `print` and `not screen` do not, and a list applies when
/// one of its queries applies. Anything else is unknown, which keeps the page
/// honest instead of guessing.
pub(super) fn media_list(list: &str) -> Media {
    let list = list.trim();
    if list.is_empty() {
        return Media::Applies;
    }
    let mut applies = false;
    let mut unknown = false;
    for query in list.split(',') {
        match query.trim().to_ascii_lowercase().as_str() {
            "all" | "screen" | "not print" => applies = true,
            "print" | "not screen" => {}
            _ => unknown = true,
        }
    }
    if applies {
        Media::Applies
    } else if unknown {
        Media::Unknown
    } else {
        Media::DoesNotApply
    }
}

/// Removes one pair of matching quotes.
fn unquote(text: &str) -> Option<&str> {
    let text = text.trim();
    let quote = text.chars().next()?;
    if quote != '"' && quote != '\'' {
        return Some(text);
    }
    let inner = text.get(1..)?;
    let close = inner.find(quote)?;
    inner.get(..close)
}

/// Reads one local sheet, resolves its imports and guards against a cycle.
///
/// `depth` is the import depth of the sheet that names it. A file already open
/// in `stack` is left as written, so `a.css` importing `a.css` stops.
pub(super) fn read_sheet(
    suite: &Path,
    base: &Path,
    href: &str,
    stack: &mut Vec<PathBuf>,
    depth: usize,
) -> Option<String> {
    // A `data:text/css` URL is its own source, and its text may hold a `#` or a
    // `?`, so it is read before the fragment split.
    if let Some(css) = data_sheet(href) {
        return Some(resolve_imports(suite, base, &css, stack, depth));
    }
    let href = href.split(['#', '?']).next()?.trim();
    if href.is_empty()
        || href.contains("://")
        || href.starts_with("//")
        || href
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return None;
    }
    let path = local_path(suite, base, href)?;
    if stack.iter().any(|open| open == &path) {
        return None;
    }
    let bytes = fs::read(&path).ok()?;
    let css = String::from_utf8_lossy(&bytes);
    // The sheet becomes a `style` block of the page, where a relative `url()`
    // resolves against the page and not the sheet. Rebase every local `url()`
    // to the suite root first, so the page and the engine find the file.
    let css = rebase_urls(suite, &path, &css);
    stack.push(path.clone());
    let parent = path
        .parent()
        .map_or_else(|| base.to_path_buf(), Path::to_path_buf);
    let resolved = resolve_imports(suite, &parent, &css, stack, depth);
    stack.pop();
    Some(strip_ahem_font_faces(&resolved))
}

/// Removes every `@font-face` rule that names Ahem from one sheet.
///
/// The engine draws Ahem from its own metrics, so the font file the rule names
/// is never needed, and its `url()` must not count as a missing resource. A
/// rule of another family is kept as written.
fn strip_ahem_font_faces(css: &str) -> String {
    let mut out = String::with_capacity(css.len());
    let mut pos = 0;
    while let Some(offset) = find_ci(&css[pos..], "@font-face") {
        let at = pos + offset;
        out.push_str(&css[pos..at]);
        let Some(open) = css[at..].find('{') else {
            out.push_str(&css[at..]);
            return out;
        };
        let body = at + open;
        let Some(close) = css[body..].find('}') else {
            out.push_str(&css[at..]);
            return out;
        };
        let end = body + close + 1;
        if !names_ahem_family(&css[body..end]) {
            out.push_str(&css[at..end]);
        }
        pos = end;
    }
    out.push_str(css.get(pos..).unwrap_or_default());
    out
}

/// Reports whether the body of one `@font-face` rule names Ahem.
fn names_ahem_family(body: &str) -> bool {
    for part in body.split(';') {
        let part = part.rsplit_once('{').map_or(part, |(_, rule)| rule);
        let Some((name, value)) = part.split_once(':') else {
            continue;
        };
        if !name
            .trim()
            .trim_start_matches('{')
            .eq_ignore_ascii_case("font-family")
        {
            continue;
        }
        return value
            .split(['"', '\'', ',', ' ', '\n', '\t'])
            .any(|family| family.eq_ignore_ascii_case("ahem"));
    }
    false
}

/// Returns the index of `needle` in `haystack`, ignoring ASCII case.
fn find_ci(haystack: &str, needle: &str) -> Option<usize> {
    let first = needle.chars().next()?;
    let mut pos = 0;
    while let Some(offset) = haystack[pos..].find(first) {
        let at = pos + offset;
        if haystack
            .get(at..at + needle.len())
            .is_some_and(|window| window.eq_ignore_ascii_case(needle))
        {
            return Some(at);
        }
        pos = at + first.len_utf8();
    }
    None
}
