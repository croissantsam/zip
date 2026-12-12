//! Runs the pinned Test262 suite and writes a results file.

use std::path::PathBuf;
use std::process::ExitCode;
use zip_test262::run_suite;

const HELP: &str = "\
Zip Test262 runner

Usage:
  zip-test262 [OPTIONS]

Options:
  --suite DIR        Test262 checkout (default: tests/test262)
  --filter TEXT      Only test files whose path contains TEXT
  --max N            Run at most N files; 0 runs every file (default: 500)
  --out FILE         Write the results file to FILE (default: stdout)
  --details          Print per-file outcomes to stderr
  --failures         Print every failure to stderr
  -h, --help         Print this help
  -V, --version      Print the version

The runner applies the Test262 harness, metadata and negative-test rules. It
counts one case per strictness variant, skips module, async, agent and ECMA-402
tests, and never edits the pinned suite.
";

struct Options {
    suite: PathBuf,
    filter: Option<String>,
    max: usize,
    out: Option<PathBuf>,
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
            println!("zip-test262 {}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        Ok(Invocation::Run(options)) => match run(&options) {
            Ok(()) => ExitCode::SUCCESS,
            Err(message) => {
                eprintln!("zip-test262: {message}");
                ExitCode::from(1)
            }
        },
        Err(message) => {
            eprintln!("zip-test262: {message}\nTry 'zip-test262 --help'.");
            ExitCode::from(2)
        }
    }
}

fn parse(args: &[String]) -> Result<Invocation, String> {
    let mut suite = PathBuf::from("tests/test262");
    let mut filter = None;
    let mut max = 500;
    let mut out = None;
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
            "--filter" => {
                filter = Some(value(args, index, "--filter")?.to_owned());
                index += 2;
            }
            "--max" => {
                max = value(args, index, "--max")?
                    .parse()
                    .map_err(|_| "--max requires a number".to_owned())?;
                index += 2;
            }
            "--out" => {
                out = Some(PathBuf::from(value(args, index, "--out")?));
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
            argument => return Err(format!("unexpected argument: {argument}")),
        }
    }

    Ok(Invocation::Run(Options {
        suite,
        filter,
        max,
        out,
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
    let summary = run_suite(&options.suite, options.filter.as_deref(), options.max)?;

    eprintln!(
        "test262 at {}: {} files, {} cases: {} passed, {} failed, {} skipped",
        summary.revision,
        summary.files,
        summary.cases,
        summary.passed,
        summary.failed,
        summary.skipped
    );

    if options.details {
        for outcome in &summary.outcomes {
            match &outcome.skip {
                Some(reason) => eprintln!("skip {} ({reason})", outcome.path),
                None => eprintln!(
                    "file {}: {}/{} passed",
                    outcome.path, outcome.passed, outcome.cases
                ),
            }
        }
    }

    if options.failures {
        for failure in &summary.failures {
            eprintln!("{} [{}]: {}", failure.path, failure.case, failure.message);
        }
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

#[cfg(test)]
mod tests {
    use super::{parse, Invocation};

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn defaults_to_the_pinned_checkout() {
        match parse(&[]).unwrap() {
            Invocation::Run(options) => {
                assert_eq!(options.suite, std::path::PathBuf::from("tests/test262"));
                assert!(options.filter.is_none());
                assert_eq!(options.max, 500);
                assert!(options.out.is_none());
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn parses_options() {
        match parse(&args(&[
            "--suite", "suite", "--filter", "Array", "--max", "10", "--out", "r.txt",
        ]))
        .unwrap()
        {
            Invocation::Run(options) => {
                assert_eq!(options.suite, std::path::PathBuf::from("suite"));
                assert_eq!(options.filter.as_deref(), Some("Array"));
                assert_eq!(options.max, 10);
                assert_eq!(options.out, Some(std::path::PathBuf::from("r.txt")));
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn rejects_bad_arguments() {
        assert!(parse(&args(&["--suite"])).is_err());
        assert!(parse(&args(&["--max", "many"])).is_err());
        assert!(parse(&args(&["extra"])).is_err());
        assert!(matches!(
            parse(&args(&["--help"])).unwrap(),
            Invocation::Help
        ));
    }
}
