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
    let document = zip_dom::parse_document(html);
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
