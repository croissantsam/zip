//! Extraction of the scripts of one test document, in document order.

/// One script element of a test document.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum PageScript {
    /// An inline script body.
    Inline(String),
    /// An external script, named by its suite-relative path.
    External(String),
    /// A script whose `src` the harness cannot serve.
    Unresolved(String),
}

/// The scripts of a document and its module flag.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Extraction {
    /// Scripts in document order.
    pub(crate) scripts: Vec<PageScript>,
    /// Whether a script element asks for module loading.
    pub(crate) module: bool,
}

/// Extracts the scripts of `html`, relative to `test_path`.
pub(crate) fn extract(html: &str, test_path: &str) -> Extraction {
    let document = zip_html::parse_document(html);
    let mut extraction = Extraction::default();
    let mut stack = vec![document.root()];
    while let Some(current) = stack.pop() {
        if document.element_name(current) == Some("script") {
            if document
                .attribute(current, "type")
                .is_some_and(|value| value.eq_ignore_ascii_case("module"))
            {
                extraction.module = true;
            }
            match document.attribute(current, "src") {
                Some(source) => match resolve(test_path, source) {
                    Some(path) => extraction.scripts.push(PageScript::External(path)),
                    None => extraction
                        .scripts
                        .push(PageScript::Unresolved(source.to_owned())),
                },
                None => extraction.scripts.push(PageScript::Inline(
                    document.text_content(current).unwrap_or_default(),
                )),
            }
        }
        if let Some(node) = document.node(current) {
            for child in node.children().iter().rev() {
                stack.push(*child);
            }
        }
    }
    extraction
}

/// Resolves a script `src` to a suite-relative path.
///
/// Returns `None` for an absolute URL or a `data:` URL, which the loopback
/// server cannot answer.
pub(crate) fn resolve(test_path: &str, source: &str) -> Option<String> {
    let source = source.split(['?', '#']).next().unwrap_or(source).trim();
    if source.is_empty()
        || source.starts_with("//")
        || source.starts_with("data:")
        || source.starts_with("blob:")
        || source.contains("://")
    {
        return None;
    }
    let mut segments: Vec<&str> = if source.starts_with('/') {
        Vec::new()
    } else {
        let mut base: Vec<&str> = test_path.split('/').collect();
        base.pop();
        base
    };
    for segment in source.trim_start_matches('/').split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            other => segments.push(other),
        }
    }
    if segments.is_empty() {
        return None;
    }
    Some(segments.join("/"))
}

#[cfg(test)]
mod tests {
    use super::{extract, resolve, PageScript};

    #[test]
    fn resolves_absolute_relative_and_external_sources() {
        assert_eq!(
            resolve("dom/nodes/a.html", "/resources/testharness.js"),
            Some("resources/testharness.js".to_owned())
        );
        assert_eq!(
            resolve("dom/nodes/a.html", "ChildNode-remove.js"),
            Some("dom/nodes/ChildNode-remove.js".to_owned())
        );
        assert_eq!(
            resolve("dom/nodes/a.html", "../common.js"),
            Some("dom/common.js".to_owned())
        );
        assert_eq!(resolve("dom/a.html", "https://example.com/a.js"), None);
        assert_eq!(resolve("dom/a.html", "data:text/javascript,1"), None);
    }

    #[test]
    fn keeps_scripts_in_document_order() {
        let extraction = extract(
            "<script src=\"/resources/testharness.js\"></script>\
             <script>test(function () {});</script>",
            "dom/a.html",
        );
        assert!(!extraction.module);
        assert_eq!(
            extraction.scripts,
            [
                PageScript::External("resources/testharness.js".to_owned()),
                PageScript::Inline("test(function () {});".to_owned()),
            ]
        );
    }

    #[test]
    fn marks_module_scripts() {
        let extraction = extract(
            "<script type=\"module\" src=\"a.js\"></script>",
            "dom/a.html",
        );
        assert!(extraction.module);
    }

    #[test]
    fn skips_a_node_that_cannot_be_resolved() {
        let extraction = extract(
            "<script src=\"https://example.com/a.js\"></script>",
            "dom/a.html",
        );
        assert_eq!(
            extraction.scripts,
            [PageScript::Unresolved(
                "https://example.com/a.js".to_owned()
            )]
        );
    }
}
