//! Runs the WPT html5lib HTML parser cases and writes a conformance results
//! file.
//!
//! The engine has no browser, JavaScript or rendering yet, so this binary runs
//! the native part of WPT that `zip-html` can answer today.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use zip_wpt_html_parser::{run_suite, RunSummary};

const HELP: &str = "\
Zip WPT HTML parser runner (milestone M1)

Usage:
  zip-wpt-html-parser [OPTIONS]

Options:
  --suite DIR        WPT checkout (default: tests/wpt)
  --filter TEXT      Only case files whose name contains TEXT
  --out FILE         Write the results file to FILE (default: stdout)
  --revision PIN     Suite pin for the results file (default: git HEAD)
  -h, --help         Print this help
  -V, --version      Print the version

The runner reads html/syntax/parsing/resources/*.dat from the checkout, parses
each case with zip-html and compares the tree dump. Exit code 0 means the run
finished; the comparison with the expectations decides pass or fail:

  cargo run -p zip-conformance -- compare \\
    --expectations tests/zip-expectations/wpt.expectations --results FILE
";

struct Options {
    suite: PathBuf,
    filter: Option<String>,
    out: Option<PathBuf>,
    revision: Option<String>,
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
            println!("zip-wpt-html-parser {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-wpt-html-parser: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-wpt-html-parser: {message}\nTry 'zip-wpt-html-parser --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/wpt");
    let mut filter = None;
    let mut out = None;
    let mut revision = None;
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
                filter = Some(value(args, index, "--filter")?.to_owned());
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
            argument => return Err(format!("unexpected argument: {argument}")),
        }
    }

    Ok(Invocation::Run(Options {
        suite,
        filter,
        out,
        revision,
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
    let summary = run_suite(&options.suite, options.filter.as_deref(), &revision)
        .map_err(|error| error.to_string())?;

    eprintln!("{}", describe(&summary));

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

fn describe(summary: &RunSummary) -> String {
    format!(
        "wpt at {}: {} files, {} cases: {} passed, {} failed, {} skipped; {} failing cases, {} skipped cases",
        summary.revision,
        summary.outcomes.len(),
        summary.cases,
        summary.passed_files(),
        summary.failed_files(),
        summary.outcomes.len() - summary.passed_files() - summary.failed_files(),
        summary.failing_cases,
        summary.skipped_cases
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

#[cfg(test)]
mod tests {
    use super::{parse, Invocation};

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn defaults_to_the_repository_checkout() {
        match parse(&[]).unwrap() {
            Invocation::Run(options) => {
                assert_eq!(options.suite, std::path::PathBuf::from("tests/wpt"));
                assert!(options.filter.is_none());
                assert!(options.out.is_none());
                assert!(options.revision.is_none());
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn parses_options() {
        match parse(&args(&[
            "--suite",
            "wpt",
            "--filter",
            "entities",
            "--out",
            "r.txt",
            "--revision",
            "abc",
        ]))
        .unwrap()
        {
            Invocation::Run(options) => {
                assert_eq!(options.suite, std::path::PathBuf::from("wpt"));
                assert_eq!(options.filter.as_deref(), Some("entities"));
                assert_eq!(options.out, Some(std::path::PathBuf::from("r.txt")));
                assert_eq!(options.revision.as_deref(), Some("abc"));
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn rejects_bad_arguments() {
        assert!(parse(&args(&["--suite"])).is_err());
        assert!(parse(&args(&["--filter"])).is_err());
        assert!(parse(&args(&["--out"])).is_err());
        assert!(parse(&args(&["extra"])).is_err());
        assert!(matches!(
            parse(&args(&["--help"])).unwrap(),
            Invocation::Help
        ));
    }
}
