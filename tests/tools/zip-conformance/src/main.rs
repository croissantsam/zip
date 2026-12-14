//! Conformance expectation checker for the Zip test suites.
//!
//! `check` validates the expectation files under `tests/zip-expectations/`.
//! `compare` compares one suite run with its expectation file and exits with
//! `1` when an unexpected failure happens. `baseline` writes an expectation
//! file from one run, so a new area starts from a real result.

mod cli;

use std::collections::HashMap;
use std::fmt::Write as _;
use std::io::{self, Write};
use std::path::Path;
use std::process::ExitCode;
use zip_conformance::{ExpectedStatus, ObservedStatus, compare, parse_expectations, parse_results};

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
        Ok(cli::Command::Baseline {
            expectations,
            results,
            owner,
            reason,
            log,
            force,
        }) => match baseline_files(
            &expectations,
            &results,
            &owner,
            &reason,
            log.as_deref(),
            force,
        ) {
            Ok(report) if emit(out, &report) => ExitCode::SUCCESS,
            Ok(_) => ExitCode::from(1),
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

/// Writes an expectation file from one results file.
///
/// A passing file is not listed. Every failing file becomes `fail` and every
/// skipped file becomes `skip`. A reason comes from the runner log when it has
/// a line for the path, so the entry names the case counts of the run.
fn baseline_files(
    expectations: &Path,
    results: &Path,
    owner: &str,
    reason: &str,
    log: Option<&Path>,
    force: bool,
) -> Result<String, String> {
    if expectations.exists() && !force {
        return Err(format!(
            "{} exists; pass --force to replace it",
            expectations.display()
        ));
    }
    let observed = parse_results(&read(results)?)
        .map_err(|error| format!("{}: {error}", results.display()))?;
    let details = match log {
        Some(path) => read_details(&read(path)?),
        None => HashMap::new(),
    };

    let mut text = String::from("# zip-conformance expectations v1\n");
    let _ = writeln!(text, "suite {}", observed.suite);
    let _ = writeln!(text, "revision {}", observed.revision);
    let mut failures = 0usize;
    let mut skips = 0usize;
    for observation in &observed.observations {
        let (directive, note) = match observation.status {
            ObservedStatus::Pass => continue,
            ObservedStatus::Fail => {
                failures += 1;
                (
                    "fail",
                    details
                        .get(&observation.path)
                        .map_or(reason, String::as_str),
                )
            }
            ObservedStatus::Skip => {
                skips += 1;
                (
                    "skip",
                    details
                        .get(&observation.path)
                        .map_or(reason, String::as_str),
                )
            }
        };
        let _ = writeln!(text, "{directive} {} {owner} {note}", observation.path);
    }
    std::fs::write(expectations, &text)
        .map_err(|error| format!("cannot write {}: {error}", expectations.display()))?;
    Ok(format!(
        "{}: {failures} failures, {skips} skips, {} passes not listed\n",
        expectations.display(),
        observed.observations.len() - failures - skips
    ))
}

/// Reads the per-file lines of a runner log, keyed by path.
///
/// The harness writes one `runner: STATUS PATH: counts` line per file to
/// stderr. A line that does not match is ignored.
fn read_details(text: &str) -> HashMap<String, String> {
    let mut details = HashMap::new();
    for line in text.lines() {
        let Some(rest) = line.strip_prefix("runner: ") else {
            continue;
        };
        let Some((_status, rest)) = rest.split_once(' ') else {
            continue;
        };
        let Some((path, detail)) = rest.split_once(": ") else {
            continue;
        };
        details.insert(path.to_owned(), detail.trim().to_owned());
    }
    details
}

fn read(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))
}
