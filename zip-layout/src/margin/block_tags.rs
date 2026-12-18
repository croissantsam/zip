//! Block-level tag classification helpers.

/// Reports whether a display value is internal to a table.
pub(super) fn is_internal_table(display: &str) -> bool {
    [
        "table-cell",
        "table-caption",
        "table-row",
        "table-row-group",
        "table-header-group",
        "table-footer-group",
        "table-column",
        "table-column-group",
    ]
    .iter()
    .any(|value| display.eq_ignore_ascii_case(value))
}

/// Reports whether an element is block-level by the user agent stylesheet.
///
/// The crate has no user agent origin. A tag of this list therefore counts as
/// a block box while its `display` is the initial `inline`, which is what a
/// browser gives it before any author rule.
pub(super) fn block_tag(name: &str) -> bool {
    const BLOCK_TAGS: [&str; 43] = [
        "div",
        "table",
        "thead",
        "tbody",
        "tfoot",
        "tr",
        "td",
        "th",
        "caption",
        "col",
        "colgroup",
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "ul",
        "ol",
        "li",
        "dl",
        "dt",
        "dd",
        "pre",
        "blockquote",
        "figure",
        "figcaption",
        "section",
        "article",
        "aside",
        "header",
        "footer",
        "nav",
        "main",
        "form",
        "fieldset",
        "hr",
        "address",
        "details",
        "summary",
        "menu",
        "center",
    ];
    BLOCK_TAGS.iter().any(|tag| tag.eq_ignore_ascii_case(name))
}
