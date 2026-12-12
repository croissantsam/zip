//! Conformance expectation checker for the Zip test suites.
//!
//! `check` validates the expectation files under `tests/zip-expectations/`.
//! `compare` compares one suite run with its expectation file and exits with
//! `1` when an unexpected failure happens.

mod cli;

use std::fmt::Write as _;
use std::io::{self, Write};
use std::path::Path;
use std::process::ExitCode;
use zip_conformance::{compare, parse_expectations, parse_results, ExpectedStatus};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut stdout = io::stdout().lock();
    let mut stderr = io::stderr().lock();
    execute(&args, &mut stdout, &mut stderr)
}

fn execute(args: &[String], out: &mut impl Write, err: &mut impl Write) -> ExitCode {
    match cli::parse(args) {
        Ok(cli::Command::Help) => {
            if emit(out, cli::HELP) {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            }
        }
        Ok(cli::Command::Version) => {
            let text = format!("zip-conformance {}\n", env!("CARGO_PKG_VERSION"));
            if emit(out, &text) {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            }
        }
        Ok(cli::Command::Check { directory }) => match check(&directory) {
            Ok(report) if emit(out, &report) => ExitCode::SUCCESS,
            Ok(_) => ExitCode::from(1),
            Err(message) => fail(err, &message),
        },
        Ok(cli::Command::Compare {
            expectations,
            results,
            complete,
        }) => match compare_files(&expectations, &results, complete) {
            Ok((report, failed)) => {
                if !emit(out, &report) || failed {
                    ExitCode::from(1)
                } else {
                    ExitCode::SUCCESS
                }
            }
            Err(message) => fail(err, &message),
        },
        Err(error) => {
            let _ = writeln!(
                err,
                "zip-conformance: {error}\nTry 'zip-conformance --help'."
            );
            ExitCode::from(2)
        }
    }
}

fn emit(out: &mut impl Write, text: &str) -> bool {
    out.write_all(text.as_bytes()).is_ok()
}

fn fail(err: &mut impl Write, message: &str) -> ExitCode {
    let _ = writeln!(err, "zip-conformance: {message}");
    ExitCode::from(1)
}

/// Parses every expectation file in a directory and describes it.
fn check(directory: &Path) -> Result<String, String> {
    let entries = std::fs::read_dir(directory)
        .map_err(|error| format!("cannot read {}: {error}", directory.display()))?;
    let mut paths = Vec::new();
    for entry in entries {
        let entry =
            entry.map_err(|error| format!("cannot read {}: {error}", directory.display()))?;
        let path = entry.path();
        if path.extension().and_then(|extension| extension.to_str()) == Some("expectations") {
            paths.push(path);
        }
    }
    paths.sort();

    let mut report = String::new();
    if paths.is_empty() {
        let _ = writeln!(report, "no expectation files in {}", directory.display());
        return Ok(report);
    }

    for path in &paths {
        let text = read(path)?;
        let file =
            parse_expectations(&text).map_err(|error| format!("{}: {error}", path.display()))?;
        let failures = file
            .entries
            .iter()
            .filter(|entry| entry.status == ExpectedStatus::Fail)
            .count();
        let _ = writeln!(
            report,
            "{}: suite {} at {}: {} entries, {} known failures, {} skipped",
            path.display(),
            file.suite,
            file.revision,
            file.entries.len(),
            failures,
            file.entries.len() - failures
        );
    }
    Ok(report)
}

/// Compares one results file with its expectation file.
///
/// Returns the report and whether the comparison failed.
fn compare_files(
    expectations: &Path,
    results: &Path,
    complete: bool,
) -> Result<(String, bool), String> {
    let expectation_text = read(expectations)?;
    let expected = parse_expectations(&expectation_text)
        .map_err(|error| format!("{}: {error}", expectations.display()))?;
    let result_text = read(results)?;
    let observed =
        parse_results(&result_text).map_err(|error| format!("{}: {error}", results.display()))?;
    let comparison = compare(&expected, &observed, complete).map_err(|error| error.to_string())?;

    let mut report = String::new();
    let _ = writeln!(
        report,
        "suite {} at {}: {} expected outcomes matched",
        expected.suite, expected.revision, comparison.matched
    );
    for path in &comparison.unexpected_failures {
        let _ = writeln!(report, "unexpected failure: {path}");
    }
    for path in &comparison.unexpected_passes {
        let _ = writeln!(report, "unexpected pass: {path}");
    }
    for path in &comparison.not_run {
        let _ = writeln!(report, "not run: {path}");
    }
    if comparison.failed() {
        let _ = writeln!(report, "conformance check failed");
    } else {
        let _ = writeln!(report, "conformance check passed");
    }
    let failed = comparison.failed();
    Ok((report, failed))
}

fn read(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::execute;
    use std::path::PathBuf;
    use std::process::ExitCode;

    const PIN: &str = "1b2c3d4e5f60718293a4b5c6d7e8f90123456789";

    fn temp_dir(name: &str) -> PathBuf {
        let path =
            std::env::temp_dir().join(format!("zip-conformance-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    fn run(values: &[String]) -> (ExitCode, String, String) {
        let mut out = Vec::new();
        let mut err = Vec::new();
        let code = execute(values, &mut out, &mut err);
        (
            code,
            String::from_utf8(out).unwrap(),
            String::from_utf8(err).unwrap(),
        )
    }

    #[test]
    fn checks_an_empty_directory_and_a_valid_file() {
        let directory = temp_dir("check-empty");
        let (code, out, err) = run(&args(&[
            "check",
            "--expectations",
            directory.to_str().unwrap(),
        ]));
        assert_eq!(code, ExitCode::SUCCESS);
        assert!(out.contains("no expectation files"));
        assert!(err.is_empty());

        let file = directory.join("wpt.expectations");
        let text = format!("suite wpt\nrevision {PIN}\nfail html/a.html @html known\n");
        std::fs::write(&file, text).unwrap();
        let (code, out, _) = run(&args(&[
            "check",
            "--expectations",
            directory.to_str().unwrap(),
        ]));
        assert_eq!(code, ExitCode::SUCCESS);
        assert!(out.contains("suite wpt"));
        assert!(out.contains("1 entries, 1 known failures, 0 skipped"));
    }

    #[test]
    fn rejects_a_malformed_expectation_file() {
        let directory = temp_dir("check-invalid");
        std::fs::write(directory.join("wpt.expectations"), "suite wpt!\n").unwrap();
        let (code, out, err) = run(&args(&[
            "check",
            "--expectations",
            directory.to_str().unwrap(),
        ]));
        assert_eq!(code, ExitCode::from(1));
        assert!(out.is_empty());
        assert!(err.contains("invalid suite name"));
    }

    #[test]
    fn compares_a_run_and_fails_on_unexpected_failures() {
        let directory = temp_dir("compare");
        let expectations = directory.join("wpt.expectations");
        let results = directory.join("wpt.results");
        std::fs::write(
            &expectations,
            format!("suite wpt\nrevision {PIN}\nfail html/a.html @html known\n"),
        )
        .unwrap();
        std::fs::write(
            &results,
            format!("suite wpt\nrevision {PIN}\nfail html/a.html\npass html/b.html\n"),
        )
        .unwrap();

        let (code, out, _) = run(&args(&[
            "compare",
            "--expectations",
            expectations.to_str().unwrap(),
            "--results",
            results.to_str().unwrap(),
        ]));
        assert_eq!(code, ExitCode::SUCCESS);
        assert!(out.contains("conformance check passed"));

        std::fs::write(
            &results,
            format!("suite wpt\nrevision {PIN}\nfail html/a.html\nfail html/c.html\n"),
        )
        .unwrap();
        let (code, out, _) = run(&args(&[
            "compare",
            "--expectations",
            expectations.to_str().unwrap(),
            "--results",
            results.to_str().unwrap(),
        ]));
        assert_eq!(code, ExitCode::from(1));
        assert!(out.contains("unexpected failure: html/c.html"));
        assert!(out.contains("conformance check failed"));
    }

    #[test]
    fn complete_run_reports_missing_results() {
        let directory = temp_dir("complete");
        let expectations = directory.join("wpt.expectations");
        let results = directory.join("wpt.results");
        std::fs::write(
            &expectations,
            format!("suite wpt\nrevision {PIN}\nfail html/a.html @html known\n"),
        )
        .unwrap();
        std::fs::write(&results, format!("suite wpt\nrevision {PIN}\n")).unwrap();

        let (code, out, _) = run(&args(&[
            "compare",
            "--expectations",
            expectations.to_str().unwrap(),
            "--results",
            results.to_str().unwrap(),
        ]));
        assert_eq!(code, ExitCode::SUCCESS);
        assert!(out.contains("not run: html/a.html"));

        let (code, out, _) = run(&args(&[
            "compare",
            "--expectations",
            expectations.to_str().unwrap(),
            "--results",
            results.to_str().unwrap(),
            "--complete",
        ]));
        assert_eq!(code, ExitCode::from(1));
        assert!(out.contains("conformance check failed"));
    }

    #[test]
    fn usage_errors_exit_with_two() {
        assert_eq!(run(&[]).0, ExitCode::from(2));
        assert_eq!(run(&args(&["--bad"])).0, ExitCode::from(2));
        assert_eq!(run(&args(&["--help"])).0, ExitCode::SUCCESS);
        assert!(run(&args(&["-V"])).1.starts_with("zip-conformance "));
    }
}
