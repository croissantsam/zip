//! Discovery of the test files below one WPT directory.

use std::path::Path;

/// What the harness does with one discovered file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    /// A document the harness loads and runs.
    Document,
    /// A test the harness cannot run yet, with the reason.
    Skip(&'static str),
}

/// One file below the requested directory.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Candidate {
    /// Suite-relative path, with `/` separators.
    pub(crate) path: String,
    /// How the harness handles the file.
    pub(crate) kind: Kind,
}

/// Walks `suite/directory` and returns every test candidate in path order.
pub(crate) fn discover(suite: &Path, directory: &str) -> Result<Vec<Candidate>, String> {
    let root = suite.join(directory);
    if !root.is_dir() {
        return Err(format!("{} is not a directory", root.display()));
    }
    let mut candidates = Vec::new();
    let mut stack = vec![root.clone()];
    while let Some(current) = stack.pop() {
        let entries = std::fs::read_dir(&current)
            .map_err(|error| format!("cannot read {}: {error}", current.display()))?;
        for entry in entries {
            let entry =
                entry.map_err(|error| format!("cannot read {}: {error}", current.display()))?;
            let path = entry.path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let Some(kind) = classify(name) else {
                continue;
            };
            let relative = path
                .strip_prefix(suite)
                .map_err(|_| format!("{} is outside the suite", path.display()))?;
            candidates.push(Candidate {
                path: relative_path(relative),
                kind,
            });
        }
    }
    candidates.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(candidates)
}

/// Builds a `/` separated suite-relative path.
fn relative_path(path: &Path) -> String {
    path.components()
        .map(|component| component.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

/// Returns how the harness handles a file name, or `None` for a support file.
fn classify(name: &str) -> Option<Kind> {
    if name == "META.yml" || name.ends_with("-ref.html") || name.ends_with("-ref.xhtml") {
        return None;
    }
    if name.ends_with(".any.js") || name.ends_with(".window.js") || name.ends_with(".worker.js") {
        return Some(Kind::Skip("script-only test needs the WPT test wrapper"));
    }
    if name.ends_with(".xhtml") || name.ends_with(".svg") || name.ends_with(".xml") {
        return Some(Kind::Skip("XML document parsing is not implemented"));
    }
    if name.ends_with(".https.html") || name.ends_with(".sub.html") {
        return Some(Kind::Skip("needs HTTPS or server templating"));
    }
    if name.ends_with(".html") {
        return Some(Kind::Document);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::{classify, discover, Kind};
    use std::path::PathBuf;

    #[test]
    fn classifies_test_and_support_files() {
        assert_eq!(classify("a.html"), Some(Kind::Document));
        assert_eq!(
            classify("a.window.js"),
            Some(Kind::Skip("script-only test needs the WPT test wrapper"))
        );
        assert_eq!(
            classify("a.svg"),
            Some(Kind::Skip("XML document parsing is not implemented"))
        );
        assert_eq!(classify("a-ref.html"), None);
        assert_eq!(classify("common.js"), None);
    }

    #[test]
    fn finds_files_recursively_in_path_order() {
        let root =
            std::env::temp_dir().join(format!("zip-wpt-harness-discovery-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("dom/nodes")).unwrap();
        std::fs::write(root.join("dom/b.html"), "").unwrap();
        std::fs::write(root.join("dom/nodes/a.html"), "").unwrap();
        std::fs::write(root.join("dom/nodes/support.js"), "").unwrap();

        let candidates = discover(&root, "dom").unwrap();
        assert_eq!(candidates.len(), 2);
        assert_eq!(candidates[0].path, "dom/b.html");
        assert_eq!(candidates[1].path, "dom/nodes/a.html");
        assert_eq!(candidates[1].kind, Kind::Document);
        assert!(discover(&root, PathBuf::from("missing").to_str().unwrap()).is_err());
    }
}
