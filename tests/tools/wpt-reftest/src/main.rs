//! Runs the WPT reftest cases and writes a conformance results file.
//!
//! Each case renders its page and its reference and compares the pixels. With
//! `--chromium`, a real browser paints the reference page instead.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use zip_wpt_reftest::{Chrome, DEFAULT_SCOPE, Outcome, RunSummary, run_suite};

const HELP: &str = "\
Zip WPT reftest runner

Usage:
  zip-wpt-reftest [OPTIONS]

Options:
  --suite DIR          WPT checkout (default: tests/wpt)
  --filter PATH        Scope under the suite root, a directory or one file
                       (default: css)
  --out FILE           Write the results file to FILE (default: stdout)
  --revision PIN       Suite pin for the results file (default: git HEAD)
  --chromium PATH      Render the reference page with Chromium; `auto` finds
                       the browser on this machine
  --references DIR     Directory of the cached screenshots
                       (default: target/reftest-references)
  --refresh            Take the screenshots again instead of using the cache
  --verify-passes      Replay every passing case with Chromium, then list the
                       passes it confirms and the ones it disproves
  --summary            Print one line per directory, with its counts
  --details            Print one line per case to stderr
  -h, --help           Print this help
  -V, --version        Print the version

The runner reads each HTML file under the scope, keeps the files that carry a
<link rel=\"match\"> or <link rel=\"mismatch\"> reference, and writes one result
per case file. Exit code 0 means the run finished; the comparison with the
expectations decides pass or fail.

A case is a skip when the comparison means nothing: a page runs a script, needs
a resource, or holds text, or both pages paint one color. Two blank images are
equal, so they never count as a pass.

  cargo run -p zip-conformance -- compare \\
    --expectations tests/zip-expectations/wpt.reftest.expectations --results FILE
";

struct Options {
    suite: PathBuf,
    filter: String,
    out: Option<PathBuf>,
    revision: Option<String>,
    chromium: Option<String>,
    references: PathBuf,
    refresh: bool,
    verify_passes: bool,
    summary: bool,
    details: bool,
}

enum Invocation {
    Help,
    Version,
    Run(Box<Options>),
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match parse(&args) {
        Ok(Invocation::Help) => {
            print!("{HELP}");
            ExitCode::SUCCESS
        }
        Ok(Invocation::Version) => {
            println!("zip-wpt-reftest {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-wpt-reftest: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-wpt-reftest: {message}\nTry 'zip-wpt-reftest --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut filter = DEFAULT_SCOPE.to_owned();
    let mut out = None;
    let mut revision = None;
    let mut chromium = None;
    let mut references = PathBuf::from("target/reftest-references");
    let mut refresh = false;
    let mut verify_passes = false;
    let mut summary = false;
    let mut details = false;
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Invocation::Help),
            "-V" | "--version" => return Ok(Invocation::Version),
            "--suite" => {
                suite = PathBuf::from(value(args, index, "--suite")?);
                index += 2;
            }
            "--filter" => {
                filter = value(args, index, "--filter")?.to_owned();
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
            "--chromium" => {
                chromium = Some(value(args, index, "--chromium")?.to_owned());
                index += 2;
            }
            "--references" => {
                references = PathBuf::from(value(args, index, "--references")?);
                index += 2;
            }
            "--refresh" => {
                refresh = true;
                index += 1;
            }
            "--verify-passes" => {
                verify_passes = true;
                index += 1;
            }
            "--summary" => {
                summary = true;
                index += 1;
            }
            "--details" => {
                details = true;
                index += 1;
            }
            argument => return Err(format!("unexpected argument: {argument}")),
        }
    }

    Ok(Invocation::Run(Box::new(Options {
        suite,
        filter,
        out,
        revision,
        chromium,
        references,
        refresh,
        verify_passes,
        summary,
        details,
    })))
}

fn value<'args>(args: &'args [String], index: usize, option: &str) -> Result<&'args str, String> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| format!("{option} requires a value"))
}

fn run(options: &Options) -> Result<(), String> {
    let revision = match &options.revision {
        Some(revision) => revision.clone(),
        None => read_revision(&options.suite)?,
    };
    let chrome = build_chrome(&options.chromium, &options.references, options.refresh)?;
    let verify_chrome = if options.verify_passes {
        match chrome.clone() {
            Some(chrome) => Some(chrome),
            None => {
                let binary = Chrome::detect().ok_or("no Chromium binary found on this machine")?;
                eprintln!("chromium reference: {}", binary.display());
                Some(Chrome::new(binary, &options.references, options.refresh))
            }
        }
    } else {
        None
    };
    let summary = run_suite(&options.suite, &revision, &options.filter, chrome.as_ref())
        .map_err(|error| error.to_string())?;

    eprintln!("{}", describe(&summary));
    if options.summary {
        eprint!("{}", summary.per_directory());
    }
    if options.details {
        eprint!("{}", summary.details());
    }
    if let Some(verify_chrome) = &verify_chrome {
        verify(&options.suite, &revision, &summary, verify_chrome)?;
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

/// Builds the Chromium reference from the command line, when one is given.
fn build_chrome(
    path: &Option<String>,
    references: &Path,
    refresh: bool,
) -> Result<Option<Chrome>, String> {
    match path {
        Some(path) if path == "auto" => {
            let binary = Chrome::detect().ok_or("no Chromium binary found on this machine")?;
            eprintln!("chromium reference: {}", binary.display());
            Ok(Some(Chrome::new(binary, references, refresh)))
        }
        Some(path) => Ok(Some(Chrome::new(PathBuf::from(path), references, refresh))),
        None => Ok(None),
    }
}

/// Replays every passing case with Chromium and reports which passes hold.
///
/// A pass that the browser contradicts is listed with its first difference,
/// because a reftest can pass on two pages that share the same wrong paint.
fn verify(
    suite: &Path,
    revision: &str,
    summary: &RunSummary,
    chrome: &Chrome,
) -> Result<(), String> {
    let passes: Vec<&str> = summary
        .cases
        .iter()
        .filter(|case| matches!(case.outcome, Outcome::Pass))
        .map(|case| case.path.as_str())
        .collect();
    let mut confirmed = Vec::new();
    let mut disproved = Vec::new();
    let mut unverified = Vec::new();
    for path in &passes {
        let single =
            run_suite(suite, revision, path, Some(chrome)).map_err(|error| error.to_string())?;
        match single.cases.first().map(|case| &case.outcome) {
            Some(Outcome::Pass) => confirmed.push((*path).to_owned()),
            Some(Outcome::Fail(reason)) => disproved.push(((*path).to_owned(), reason.clone())),
            Some(Outcome::Skip(reason)) => unverified.push(((*path).to_owned(), reason.clone())),
            None => unverified.push(((*path).to_owned(), "no result".to_owned())),
        }
    }

    eprintln!(
        "verify: {} passes, {} confirmed, {} disproved, {} unverified",
        passes.len(),
        confirmed.len(),
        disproved.len(),
        unverified.len()
    );
    for path in &confirmed {
        eprintln!("confirmed {path}");
    }
    for (path, reason) in &disproved {
        eprintln!("disproved {path}: {reason}");
    }
    for (path, reason) in &unverified {
        eprintln!("unverified {path}: {reason}");
    }
    Ok(())
}

fn describe(summary: &RunSummary) -> String {
    format!(
        "wpt at {}: {} case files, {} passed, {} failed, {} skipped",
        summary.revision,
        summary.cases.len(),
        summary.passed_files(),
        summary.failed_files(),
        summary.skipped_files()
    )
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
