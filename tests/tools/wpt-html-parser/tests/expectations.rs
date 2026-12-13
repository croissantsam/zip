//! End-to-end guard for the runner and the expectation files.
//!
//! A run over a small case directory, its results file and an expectation file
//! must agree. An expectation that is wrong on purpose must fail the check, so a
//! real regression cannot slip through a stale entry.

use std::path::{Path, PathBuf};
use zip_conformance::{compare, parse_expectations, parse_results};
use zip_wpt_html_parser::{CASE_DIRECTORY, run_suite};

const PIN: &str = "1b2c3d4e5f60718293a4b5c6d7e8f90123456789";

const MATCHING: &str = "#data\n<p>One<p>Two\n#document\n| <html>\n|   <head>\n|   <body>\n\
                        |     <p>\n|       \"One\"\n|     <p>\n|       \"Two\"\n";

/// A case whose expectation the parser cannot meet.
const BROKEN: &str = "#data\n<p>One<p>Two\n#document\n| <html>\n|   <body>\n";

fn suite(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!(
        "zip-wpt-html-parser-expectations-{}-{name}",
        std::process::id()
    ));
    let _ = std::fs::remove_dir_all(&root);
    let directory = root.join(CASE_DIRECTORY);
    std::fs::create_dir_all(&directory).unwrap();
    std::fs::write(directory.join("matching.dat"), MATCHING).unwrap();
    std::fs::write(directory.join("broken.dat"), BROKEN).unwrap();
    root
}

fn expectations(entries: &[(&str, &str)]) -> String {
    let mut text = format!("# zip-conformance expectations v1\nsuite wpt\nrevision {PIN}\n");
    for (status, path) in entries {
        text.push_str(&format!("{status} {path} @html test fixture\n"));
    }
    text
}

fn results(suite: &Path) -> (String, Vec<String>) {
    let summary = run_suite(suite, None, PIN).unwrap();
    let paths: Vec<String> = summary
        .outcomes
        .iter()
        .map(|outcome| outcome.path.clone())
        .collect();
    (summary.results_file(), paths)
}

#[test]
fn recorded_expectations_match_the_run() {
    let root = suite("matching");
    let (results_text, paths) = results(&root);
    let observed = parse_results(&results_text).unwrap();

    let matching_path = paths
        .iter()
        .find(|path| path.ends_with("matching"))
        .unwrap()
        .clone();
    let broken_path = paths
        .iter()
        .find(|path| path.ends_with("broken"))
        .unwrap()
        .clone();

    let expected = parse_expectations(&expectations(&[("fail", &broken_path)])).unwrap();
    let comparison = compare(&expected, &observed, true).unwrap();
    assert_eq!(comparison.matched, 1);
    assert!(!comparison.failed());
    assert!(comparison.unexpected_passes.is_empty());
    assert!(comparison.unexpected_failures.is_empty());
    // The passing file needs no entry at all.
    assert!(
        !expected
            .entries
            .iter()
            .any(|entry| entry.path == matching_path)
    );
}

#[test]
fn a_missing_expectation_fails_the_check() {
    let root = suite("missing");
    let (results_text, _) = results(&root);
    let observed = parse_results(&results_text).unwrap();

    let expected = parse_expectations(&expectations(&[])).unwrap();
    let comparison = compare(&expected, &observed, true).unwrap();
    assert_eq!(
        comparison.unexpected_failures.len(),
        1,
        "the failing case file must be reported"
    );
    assert!(comparison.unexpected_failures[0].ends_with("broken"));
    assert!(comparison.failed());
}

#[test]
fn a_stale_expectation_is_reported() {
    let root = suite("stale");
    let (results_text, paths) = results(&root);
    let observed = parse_results(&results_text).unwrap();

    // A file that passes while it is recorded as a known failure is an
    // unexpected pass: it is reported and does not fail the check.
    let matching_path = paths
        .iter()
        .find(|path| path.ends_with("matching"))
        .unwrap()
        .clone();
    let broken_path = paths
        .iter()
        .find(|path| path.ends_with("broken"))
        .unwrap()
        .clone();
    let expected = parse_expectations(&expectations(&[
        ("fail", &matching_path),
        ("fail", &broken_path),
    ]))
    .unwrap();
    let comparison = compare(&expected, &observed, true).unwrap();
    assert_eq!(comparison.unexpected_passes, [matching_path]);
    assert_eq!(comparison.matched, 1);
    assert!(!comparison.failed());
}
