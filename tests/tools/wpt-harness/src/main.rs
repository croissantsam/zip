//! Runs the WPT `testharness.js` document cases and writes a conformance
//! results file.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use zip_wpt_harness::run_suite;

const HELP: &str = "\
Zip WPT browser harness (testharness.js cases)

Usage:
  zip-wpt-harness DIRECTORY [OPTIONS]

Arguments:
  DIRECTORY          Suite-relative directory to run, such as dom

Options:
  --suite DIR        WPT checkout (default: tests/wpt)
  --out FILE         Write the results file to FILE (default: stdout)
  --revision PIN     Suite pin for the results file (default: git HEAD)
  --details          Print the test counts and first failure of every file
  --failures         Print the first failure of each failed file to stderr
  -h, --help         Print this help
  -V, --version      Print the version

The harness serves the checkout over loopback HTTP, loads each document test
over that server, runs testharness.js and the test scripts through the engine,
and records one result per test file. Compare the run with the expectations:

  cargo run -p zip-wpt-harness -- dom --out target/wpt.dom.results
  cargo run -p zip-conformance -- compare \\\
    --expectations FILE --results target/wpt.dom.results
";

struct Options {
    suite: PathBuf,
    directory: String,
    out: Option<PathBuf>,
    revision: Option<String>,
    details: bool,
    failures: bool,
}

enum Invocation {
    Help,
    Version,
    Run(Options),
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse(&args) {
        Ok(Invocation::Help) => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Ok(Invocation::Version) => {
            println!("zip-wpt-harness {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-wpt-harness: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-wpt-harness: {message}\nTry 'zip-wpt-harness --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut directory = None;
    let mut out = None;
    let mut revision = None;
    let mut details = false;
    let mut failures = false;
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Invocation::Help),
            "-V" | "--version" => return Ok(Invocation::Version),
            "--suite" => {
                suite = PathBuf::from(value(args, index, "--suite")?);
                index += 2;
            }
            "--out" => {
                out = Some(PathBuf::from(value(args, index, "--out")?));
                index += 2;
            }
            "--revision" => {
                revision = Some(value(args, index, "--revision")?.to_owned());
                index += 2;
            }
            "--details" => {
                details = true;
                index += 1;
            }
            "--failures" => {
                failures = true;
                index += 1;
            }
            argument if argument.starts_with('-') => {
                return Err(format!("unexpected argument: {argument}"));
            }
            argument => {
                if directory.is_some() {
                    return Err(format!("unexpected argument: {argument}"));
                }
                directory = Some(argument.to_owned());
                index += 1;
            }
        }
    }

    let directory = directory.ok_or_else(|| "missing DIRECTORY argument".to_owned())?;
    Ok(Invocation::Run(Options {
        suite,
        directory,
        out,
        revision,
        details,
        failures,
    }))
}

fn value<'a>(args: &'a [String], index: usize, option: &str) -> Result<&'a str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{option} requires a value"))
}

fn run(options: &Options) -> Result<(), String> {
    let revision = match &options.revision {
        Some(revision) => revision.clone(),
        None => read_revision(&options.suite)?,
    };
    let summary = run_suite(&options.suite, &options.directory, &revision)
        .map_err(|error| error.to_string())?;

    eprintln!(
        "wpt at {}: {} files, {} passed, {} failed, {} skipped; {} tests: {} passed, {} failed, {} timed out",
        summary.revision,
        summary.outcomes.len(),
        summary.passed_files(),
        summary.failed_files(),
        summary.skipped_files(),
        summary.passed_tests() + summary.failed_tests() + summary.timed_out_tests(),
        summary.passed_tests(),
        summary.failed_tests(),
        summary.timed_out_tests()
    );
    if options.details {
        eprint!("{}", summary.details());
    }
    if options.failures {
        eprint!("{}", summary.failures());
    }

    let results = summary.results_file();
    match &options.out {
        Some(path) => std::fs::write(path, results)
            .map_err(|error| format!("cannot write {}: {error}", path.display())),
        None => {
            print!("{results}");
            Ok(())
        }
    }
}

fn read_revision(suite: &Path) -> Result<String, String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(suite)
        .args(["rev-parse", "HEAD"])
        .output()
        .map_err(|error| format!("cannot run git in {}: {error}", suite.display()))?;
    if !output.status.success() {
        return Err(format!(
            "cannot read the suite revision in {}: is the WPT submodule checked out?",
            suite.display()
        ));
    }
    let revision = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    if revision.is_empty() {
        return Err(format!("empty suite revision for {}", suite.display()));
    }
    Ok(revision)
}

#[cfg(test)]
mod tests {
    use super::{parse, Invocation};

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn parses_the_directory_and_options() {
        match parse(&args(&[
            "dom",
            "--out",
            "r.txt",
            "--revision",
            "abc",
            "--details",
            "--failures",
        ]))
        .unwrap()
        {
            Invocation::Run(options) => {
                assert_eq!(options.directory, "dom");
                assert_eq!(options.out, Some(std::path::PathBuf::from("r.txt")));
                assert_eq!(options.revision.as_deref(), Some("abc"));
                assert!(options.details);
                assert!(options.failures);
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn rejects_bad_arguments() {
        assert!(parse(&[]).is_err());
        assert!(parse(&args(&["dom", "css"])).is_err());
        assert!(parse(&args(&["dom", "--out"])).is_err());
        assert!(matches!(
            parse(&args(&["--help"])).unwrap(),
            Invocation::Help
        ));
    }
}
