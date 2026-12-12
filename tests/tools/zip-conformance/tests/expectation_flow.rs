//! End-to-end check of the format documented in `tests/zip-expectations/README.md`.

use zip_conformance::{compare, parse_expectations, parse_results, ExpectedStatus};

const EXPECTATIONS: &str = "\
# zip-conformance expectations v1
suite wpt
revision 1b2c3d4e5f60718293a4b5c6d7e8f90123456789
fail html/syntax/parsing/template.html @html templates are not parsed yet
skip css/selectors/has.html @css selectors are not parsed yet
";

const RESULTS: &str = "\
# zip-conformance results v1
suite wpt
revision 1b2c3d4e5f60718293a4b5c6d7e8f90123456789
pass html/syntax/parsing/basic.html
fail html/syntax/parsing/template.html
skip css/selectors/has.html
";

#[test]
fn documented_files_parse_and_compare() {
    let expected = parse_expectations(EXPECTATIONS).unwrap();
    assert_eq!(expected.suite, "wpt");
    assert_eq!(expected.entries.len(), 2);
    assert_eq!(expected.entries[0].status, ExpectedStatus::Fail);
    assert_eq!(expected.entries[0].owner, "@html");
    assert_eq!(expected.entries[1].status, ExpectedStatus::Skip);

    let observed = parse_results(RESULTS).unwrap();
    let comparison = compare(&expected, &observed, true).unwrap();
    assert_eq!(comparison.matched, 2);
    assert!(comparison.unexpected_failures.is_empty());
    assert!(comparison.unexpected_passes.is_empty());
    assert!(comparison.not_run.is_empty());
    assert!(!comparison.failed());
}
