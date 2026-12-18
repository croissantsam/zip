//! Local stylesheets of a reftest page.
//!
//! A page that names a stylesheet in a local file of the suite renders with
//! that file, as a browser loads it: the sheet becomes a `<style>` element, so
//! the engine sees one document and the runner needs no network and no new
//! engine API.
//!
//! Only local files and `data:text/css` URLs are read, never the network. A
//! media query is honoured as far as it is unconditional for the render the
//! runner makes: a sheet for `screen` or `all` is used, a sheet for `print` is
//! dropped, and a query this reader cannot evaluate leaves the tag as written,
//! so the page keeps its `resource` skip instead of painting the wrong thing.
//!
//! A page also keeps its skip when the href carries another scheme, leaves the
//! suite, or names a missing file.
//!
//! A `@font-face` that names Ahem, the test font of WPT, is removed from every
//! sheet. Every Ahem glyph is a filled square of the font size, so the engine
//! draws that font from its own metrics and never loads the `.ttf` the rule
//! points at. Removing the rule is what keeps its `url()` from turning into a
//! `resource` skip. A `@font-face` of another family stays and its local
//! TrueType or OpenType file is loaded by the runner.

use std::borrow::Cow;
use std::fs;
use std::path::{Component, Path, PathBuf};

/// Depth of `@import` resolution inside one sheet.
///
/// A sheet reached from a `<link>` starts at 0, so two levels of import are
/// resolved. A deeper one stays as written, and the page keeps its skip.
const MAX_IMPORT_DEPTH: usize = 2;

/// Expands `<tag ... />` into `<tag ...></tag>` for non-void XHTML elements.
///
/// The engine parses HTML, where a self-closing flag has no effect on a
/// non-void element. An XML page means the element is empty, so explicit end
/// tags keep the following siblings outside it. Comments, CDATA, scripts,
/// styles and quoted attribute values stay untouched.
pub(crate) fn xhtml_self_closing<'a>(page_path: &str, html: &'a str) -> Cow<'a, str> {
    if !(page_path.ends_with(".xht") || page_path.ends_with(".xhtml")) {
        return Cow::Borrowed(html);
    }
    let mut out = String::with_capacity(html.len());
    let mut pos = 0;
    let mut changed = false;
    while let Some(offset) = html[pos..].find('<') {
        let at = pos + offset;
        out.push_str(&html[pos..at]);
        let rest = &html[at..];
        if rest.starts_with("<!--") {
            let end = rest.find("-->").map_or(html.len(), |close| at + close + 3);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        if rest.starts_with("<![CDATA[") {
            let end = rest.find("]]>").map_or(html.len(), |close| at + close + 3);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        if rest.starts_with("<?") {
            let end = rest.find("?>").map_or(html.len(), |close| at + close + 2);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        let Some((name, end)) = tag(rest) else {
            out.push('<');
            pos = at + 1;
            continue;
        };
        let element = &rest[..end];
        let self_closing = element.trim_end().ends_with("/>");
        let raw = ["script", "style", "textarea", "title"]
            .iter()
            .any(|raw| name.eq_ignore_ascii_case(raw));
        if self_closing && !is_void(name) {
            let trimmed = element.trim_end();
            let open = &trimmed[..trimmed.len() - 2];
            out.push_str(open.trim_end());
            out.push('>');
            out.push_str("</");
            out.push_str(name);
            out.push('>');
            changed = true;
            pos = at + end;
            continue;
        }
        if raw {
            let end = closing(html, at, name);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }
        out.push_str(element);
        pos = at + end;
    }
    out.push_str(html.get(pos..).unwrap_or_default());
    if changed {
        Cow::Owned(out)
    } else {
        Cow::Borrowed(html)
    }
}

/// Returns true for an HTML void element, which never has an end tag.
fn is_void(name: &str) -> bool {
    [
        "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
        "source", "track", "wbr",
    ]
    .iter()
    .any(|void| name.eq_ignore_ascii_case(void))
}

/// Replaces every local stylesheet link of `html` with its content.
///
/// `page_path` is the case path relative to the suite root, so a relative href
/// resolves against the directory of the page, as it does in a browser.
pub(crate) fn inline_stylesheets(suite: &Path, page_path: &str, html: &str) -> String {
    let base = Path::new(page_path)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |directory| suite.join(directory));
    rewrite(suite, &base, html, &mut Vec::new())
}

/// Rewrites the stylesheet links of one document, outside comments, scripts
/// and style blocks, and then the imports of each style block.
fn rewrite(suite: &Path, base: &Path, html: &str, stack: &mut Vec<PathBuf>) -> String {
    let mut out = String::with_capacity(html.len());
    let mut pos = 0;
    while let Some(offset) = html[pos..].find('<') {
        let at = pos + offset;
        out.push_str(&html[pos..at]);
        let rest = &html[at..];

        if rest.starts_with("<!--") {
            let end = html[at..]
                .find("-->")
                .map_or(html.len(), |close| at + close + 3);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }

        let Some((name, end)) = tag(rest) else {
            out.push('<');
            pos = at + 1;
            continue;
        };

        if name.eq_ignore_ascii_case("script") || name.eq_ignore_ascii_case("textarea") {
            let end = closing(html, at, name);
            out.push_str(&html[at..end]);
            pos = end;
            continue;
        }

        if name.eq_ignore_ascii_case("style") {
            let end = closing(html, at, "style");
            out.push_str(&style_block(suite, base, &html[at..end], stack));
            pos = end;
            continue;
        }

        if name.eq_ignore_ascii_case("link") {
            let element = &rest[..end];
            match stylesheet_link(element) {
                Some((_, Media::DoesNotApply)) => {
                    // A sheet for print never paints this render, so the tag is
                    // dropped rather than loaded or shown unstyled.
                }
                Some((href, Media::Applies)) => match read_sheet(suite, base, &href, stack, 0) {
                    Some(css) => {
                        out.push_str("<style>");
                        out.push_str(&css);
                        out.push_str("</style>");
                    }
                    None => out.push_str(element),
                },
                Some((_, Media::Unknown)) | None => out.push_str(element),
            }
            pos = at + end;
            continue;
        }

        out.push_str(&rest[..end]);
        pos = at + end;
    }
    out.push_str(html.get(pos..).unwrap_or_default());
    out
}

/// Reads the tag that starts at `rest`, and returns its name and the index
/// after its closing `>`.
fn tag(rest: &str) -> Option<(&str, usize)> {
    let after = rest.strip_prefix('<')?;
    let name_end = after
        .find(|character: char| !(character.is_ascii_alphanumeric() || character == '-'))
        .unwrap_or(after.len());
    if name_end == 0 {
        return None;
    }
    let end = tag_end(rest, name_end + 1)?;
    Some((&after[..name_end], end))
}

/// Returns the index after the `>` that closes a tag, ignoring a `>` inside a
/// quoted attribute value.
fn tag_end(rest: &str, from: usize) -> Option<usize> {
    let mut quote = None;
    for (offset, character) in rest.get(from..)?.char_indices() {
        match character {
            '"' | '\'' => match quote {
                None => quote = Some(character),
                Some(open) if open == character => quote = None,
                Some(_) => {}
            },
            '>' if quote.is_none() => return Some(from + offset + 1),
            _ => {}
        }
    }
    None
}

/// Returns the index after the end tag of `name`, or the end of the document
/// when the element is never closed.
fn closing(html: &str, from: usize, name: &str) -> usize {
    let mut pos = from;
    while let Some(offset) = html[pos..].find("</") {
        let at = pos + offset;
        let after = &html[at + 2..];
        let matches = after
            .get(..name.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(name))
            && after
                .get(name.len()..)
                .and_then(|rest| rest.chars().next())
                .is_some_and(|character| character == '>' || character.is_whitespace());
        if matches && let Some(end) = tag_end(&html[at..], 2 + name.len()) {
            return at + end;
        }
        pos = at + 2;
    }
    html.len()
}

/// Resolves the imports of one style block and returns the block unchanged
/// elsewhere.
fn style_block(suite: &Path, base: &Path, block: &str, stack: &mut Vec<PathBuf>) -> String {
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
enum Media {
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
fn media_list(list: &str) -> Media {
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
fn read_sheet(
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

/// Rewrites every relative local `url()` of a sheet to a suite-root path.
///
/// The sheet is read from `sheet` and later inlined into a page in another
/// directory, so a relative href such as `../support/a.png` would resolve
/// against the page and miss the file. A URL that already starts with `/`,
/// names a `data:` or remote resource, or names a file the suite lacks stays
/// as written, so the page keeps its skip.
fn rebase_urls(suite: &Path, sheet: &Path, css: &str) -> String {
    let Some(directory) = sheet.parent() else {
        return css.to_owned();
    };
    let lower = css.to_ascii_lowercase();
    let mut out = String::with_capacity(css.len());
    let mut pos = 0;
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (raw, length, quoted) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], close + 2, true),
                    None => (inner, inner.len() + 1, true),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close, false),
                None => (trimmed, trimmed.len(), false),
            },
        };
        let value = raw.trim();
        let leading = raw.len() - raw.trim_start().len();
        let value_start = open + consumed + usize::from(quoted) + leading;
        let value_end = value_start + value.len();
        if let Some(replacement) = rebase_target(suite, directory, value)
            && value_start >= pos
            && let Some(before) = css.get(pos..value_start)
        {
            out.push_str(before);
            out.push_str(&replacement);
            pos = value_end;
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    out.push_str(css.get(pos..).unwrap_or_default());
    out
}

/// Returns the suite-root path of one relative local URL, or `None` when the
/// URL is not a local file the suite holds.
fn rebase_target(suite: &Path, directory: &Path, url: &str) -> Option<String> {
    if url.is_empty()
        || url.starts_with('#')
        || url.starts_with('/')
        || url.starts_with("//")
        || url.contains("://")
        || url
            .get(..5)
            .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return None;
    }
    let tail = url.find(['?', '#']).unwrap_or(url.len());
    let (target, suffix) = url.split_at(tail);
    if target.is_empty() {
        return None;
    }
    let href = percent_decode(target);
    let path = local_path(suite, directory, &href)?;
    let relative = path.strip_prefix(suite).ok()?;
    let mut parts = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            _ => return None,
        }
    }
    if parts.is_empty() {
        return None;
    }
    Some(format!("/{}{suffix}", parts.join("/")))
}

/// Returns the text of a `data:text/css` URL.
///
/// Only a plain payload is read. A base64 one returns `None`, so the page keeps
/// its skip rather than paints nothing.
fn data_sheet(href: &str) -> Option<String> {
    let href = href.trim();
    if !href
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return None;
    }
    let (meta, data) = href.get(5..)?.split_once(',')?;
    let meta = meta.to_ascii_lowercase();
    if !meta.starts_with("text/css") || meta.contains(";base64") {
        return None;
    }
    Some(percent_decode(data))
}

/// Decodes the percent escapes of a `data:` payload.
///
/// A `%` that does not start two hex digits stays as written. A `+` is a plus,
/// because a data URL is not form data.
fn percent_decode(text: &str) -> String {
    String::from_utf8_lossy(&percent_decode_bytes(text)).into_owned()
}

/// Decodes the percent escapes of a byte payload.
fn percent_decode_bytes(text: &str) -> Vec<u8> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).ok();
            if let Some(byte) = hex.and_then(|hex| u8::from_str_radix(hex, 16).ok()) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    out
}

/// Returns the bytes of a `data:` URL, when its media type is one the engine
/// can use.
///
/// Only PNG, JPEG, ICO, SVG and TrueType, OpenType or WOFF fonts are read. A
/// GIF, WOFF2 or other media type returns `None`, so the page keeps its skip
/// rather than paints nothing.
pub(crate) fn data_url_bytes(url: &str) -> Option<Vec<u8>> {
    let trimmed = url.trim();
    let rest = trimmed
        .get(..5)
        .filter(|head| head.eq_ignore_ascii_case("data:"))
        .and_then(|_| trimmed.get(5..))?;
    let (meta, data) = rest.split_once(',')?;
    let meta = meta.trim().to_ascii_lowercase();
    let media = meta.split(';').next().unwrap_or("").trim();
    let supported = matches!(
        media,
        "image/png"
            | "image/jpeg"
            | "image/jpg"
            | "image/gif"
            | "image/x-icon"
            | "image/vnd.microsoft.icon"
            | "image/svg+xml"
            | "font/ttf"
            | "font/otf"
            | "font/woff"
            | "application/font-woff"
            | "application/x-font-woff"
            | "application/x-font-ttf"
            | "application/x-font-otf"
            | "application/font-sfnt"
    );
    if !supported {
        return None;
    }
    if meta.ends_with(";base64") {
        base64_decode(data.trim())
    } else {
        Some(percent_decode_bytes(data))
    }
}

/// Decodes standard base64, ignoring ASCII whitespace.
fn base64_decode(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut buffer = 0_u32;
    let mut bits = 0_u32;
    let mut padding = 0_usize;
    for byte in text.bytes() {
        if padding > 0 && byte != b'=' && !byte.is_ascii_whitespace() {
            return None;
        }
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => {
                padding += 1;
                continue;
            }
            b' ' | b'\t' | b'\n' | b'\r' => continue,
            _ => return None,
        };
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buffer >> bits) & 0xFF) as u8);
        }
    }
    if padding > 2 {
        return None;
    }
    Some(out)
}

/// Returns the absolute path of a href that names an existing local file.
///
/// A href that starts with `/` resolves against the suite root, as the
/// reference href of a case does.
fn local_path(suite: &Path, base: &Path, href: &str) -> Option<PathBuf> {
    let joined = match href.strip_prefix('/') {
        Some(absolute) => suite.join(absolute),
        None => base.join(href),
    };
    let mut path = PathBuf::new();
    for component in joined.components() {
        match component {
            Component::Normal(part) => path.push(part),
            Component::RootDir => path.push(Component::RootDir.as_os_str()),
            Component::CurDir => {}
            Component::ParentDir => {
                if !path.pop() {
                    return None;
                }
            }
            Component::Prefix(_) => return None,
        }
    }
    // The suite root bounds the read: a href with enough `..` is left as
    // written, so the page keeps its skip.
    if !path.starts_with(suite) || !path.is_file() {
        return None;
    }
    Some(path)
}

/// Returns the href of a `link` element that names a stylesheet, and how its
/// `media` attribute applies.
fn stylesheet_link(element: &str) -> Option<(String, Media)> {
    let mut rel = None;
    let mut href = None;
    let mut media = None;
    for (name, value) in attributes(element) {
        if name.eq_ignore_ascii_case("rel") {
            rel = Some(value);
        } else if name.eq_ignore_ascii_case("href") {
            href = Some(value);
        } else if name.eq_ignore_ascii_case("media") {
            media = Some(value);
        }
    }
    let rel = rel?;
    if !rel
        .split_ascii_whitespace()
        .any(|token| token.eq_ignore_ascii_case("stylesheet"))
    {
        return None;
    }
    Some((href?.to_owned(), media_list(media.unwrap_or_default())))
}

/// Returns the name and the value of every attribute of one tag.
fn attributes(element: &str) -> Vec<(&str, &str)> {
    let mut pairs = Vec::new();
    let Some(inner) = element.strip_prefix('<') else {
        return pairs;
    };
    let start = inner
        .find(|character: char| character.is_whitespace() || character == '>')
        .unwrap_or(inner.len());
    let mut rest = inner.get(start..).unwrap_or_default();
    loop {
        rest = rest
            .trim_start_matches(|character: char| character.is_whitespace() || character == '/');
        if rest.is_empty() || rest.starts_with('>') {
            break;
        }
        let name_end = rest
            .find(|character: char| {
                character.is_whitespace()
                    || character == '='
                    || character == '>'
                    || character == '/'
            })
            .unwrap_or(rest.len());
        if name_end == 0 {
            break;
        }
        let name = &rest[..name_end];
        let after = rest[name_end..].trim_start();
        let Some(remainder) = after.strip_prefix('=') else {
            rest = after;
            continue;
        };
        let remainder = remainder.trim_start();
        match remainder.chars().next() {
            Some(quote @ ('"' | '\'')) => {
                let value = &remainder[1..];
                let Some(close) = value.find(quote) else {
                    break;
                };
                pairs.push((name, &value[..close]));
                rest = &value[close + quote.len_utf8()..];
            }
            Some(_) => {
                let value_end = remainder
                    .find(|character: char| character.is_whitespace() || character == '>')
                    .unwrap_or(remainder.len());
                pairs.push((name, &remainder[..value_end]));
                rest = &remainder[value_end..];
            }
            None => break,
        }
    }
    pairs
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

/// Extension of a resource that the engine can decode or parse.
fn supported_extension(path: &Path) -> bool {
    let Some(extension) = path.extension().and_then(|value| value.to_str()) else {
        return false;
    };
    matches!(
        extension.to_ascii_lowercase().as_str(),
        "png"
            | "jpg"
            | "jpeg"
            | "ico"
            | "gif"
            | "ttf"
            | "otf"
            | "woff"
            | "svg"
            | "html"
            | "htm"
            | "xml"
    )
}

/// Reports whether `url` names an existing local file the engine can load.
pub(crate) fn supported_local(suite: &Path, page_path: &str, url: &str) -> bool {
    let trimmed = url.trim();
    if trimmed
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return data_url_bytes(trimmed).is_some();
    }
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.contains("://")
        || trimmed.starts_with("//")
    {
        return false;
    }
    let base = Path::new(page_path)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |directory| suite.join(directory));
    let tail = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let href = percent_decode(tail);
    let Some(path) = local_path(suite, &base, &href) else {
        return false;
    };
    supported_extension(&path)
}

/// Reads a local resource the engine asks for, or returns `None`.
///
/// Only local files inside the suite with an extension the engine can use are
/// read. A `data:` URL, a remote URL or a missing file returns `None`.
pub(crate) fn load_resource(suite: &Path, page_path: &str, url: &str) -> Option<Vec<u8>> {
    let trimmed = url.trim();
    if trimmed
        .get(..5)
        .is_some_and(|head| head.eq_ignore_ascii_case("data:"))
    {
        return data_url_bytes(trimmed);
    }
    if trimmed.is_empty()
        || trimmed.starts_with('#')
        || trimmed.contains("://")
        || trimmed.starts_with("//")
    {
        return None;
    }
    let base = Path::new(page_path)
        .parent()
        .map_or_else(|| suite.to_path_buf(), |directory| suite.join(directory));
    let tail = trimmed.split(['?', '#']).next().unwrap_or(trimmed);
    let href = percent_decode(tail);
    let path = local_path(suite, &base, &href)?;
    if !supported_extension(&path) {
        return None;
    }
    fs::read(path).ok()
}

/// Returns every URL written in CSS `url()` functions.
pub(crate) fn css_urls(css: &str) -> Vec<String> {
    let lower = css.to_ascii_lowercase();
    let mut urls = Vec::new();
    let mut start = 0;
    while let Some(offset) = lower.get(start..).and_then(|rest| rest.find("url(")) {
        let open = start + offset + 4;
        let Some(rest) = css.get(open..) else {
            break;
        };
        let trimmed = rest.trim_start();
        let consumed = rest.len() - trimmed.len();
        let (url, length) = match trimmed.chars().next() {
            Some(quote @ ('\'' | '"')) => {
                let inner = &trimmed[1..];
                match inner.find(quote) {
                    Some(close) => (&inner[..close], 1 + close + 1),
                    None => (inner, 1 + inner.len()),
                }
            }
            _ => match trimmed.find(')') {
                Some(close) => (&trimmed[..close], close),
                None => (trimmed, trimmed.len()),
            },
        };
        let url = url.trim();
        if !url.is_empty() {
            urls.push(url.to_owned());
        }
        start = open + consumed + length + 1;
        if start >= css.len() {
            break;
        }
    }
    urls
}
