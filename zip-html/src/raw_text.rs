//! Raw text and RCDATA element handling.
//!
//! `script` and `style` keep their contents verbatim. `title` and `textarea`
//! keep them as text but decode character references.

/// Raw text scanning state for one open raw text element.
pub(crate) struct RawText {
    pub(crate) name: String,
    pub(crate) decode_references: bool,
}

/// Returns the raw text state for an element name, if it is a raw text element.
pub(crate) fn raw_text_for(name: &str) -> Option<RawText> {
    match name {
        "script" | "style" => Some(RawText {
            name: name.to_owned(),
            decode_references: false,
        }),
        "title" | "textarea" => Some(RawText {
            name: name.to_owned(),
            decode_references: true,
        }),
        _ => None,
    }
}

/// Finds the byte offset of the end tag that closes `name`.
///
/// The match ignores ASCII case and accepts whitespace, `/` or `>` after the
/// name, which covers `</script>`, `</script >` and `</script/>`.
pub(crate) fn find_raw_end(input: &str, name: &str) -> Option<usize> {
    let mut search = 0;
    while let Some(relative) = input[search..].find("</") {
        let start = search + relative;
        let after = &input[start + 2..];
        if after.len() >= name.len()
            && after
                .get(..name.len())
                .is_some_and(|candidate| candidate.eq_ignore_ascii_case(name))
        {
            let delimiter = after[name.len()..].chars().next();
            if delimiter.map_or(true, |character| {
                character.is_ascii_whitespace() || character == '/' || character == '>'
            }) {
                return Some(start);
            }
        }
        search = start + 2;
    }
    None
}
