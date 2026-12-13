//! Command line parsing for the conformance expectation checker.

use std::fmt;
use std::path::PathBuf;

pub(crate) const HELP: &str = "\
Zip conformance expectations (milestone M1)

Usage:
  zip-conformance check [--expectations DIR]
  zip-conformance compare --expectations FILE --results FILE [--complete]

Commands:
  check      Parse every *.expectations file and report its entries
  compare    Compare one suite run with its expectation file

Options:
  --expectations DIR|FILE  Directory for check (default: tests/zip-expectations),
                           expectation file for compare
  --results FILE           Results file written by a suite runner
  --complete               Fail when an expectation has no result; use this for
                           the full nightly run
  -h, --help               Print this help
  -V, --version            Print the version

Expectation and result files pin the upstream suite revision. The format is
documented in tests/zip-expectations/README.md.
";

/// A parsed command.
pub(crate) enum Command {
    Help,
    Version,
    Check {
        directory: PathBuf,
    },
    Compare {
        expectations: PathBuf,
        results: PathBuf,
        complete: bool,
    },
}

/// A command line usage error.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ParseError(String);

impl fmt::Display for ParseError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

fn error(message: impl Into<String>) -> ParseError {
    ParseError(message.into())
}

/// Parses arguments after the program name.
pub(crate) fn parse(args: &[String]) -> Result<Command, ParseError> {
    let mut subcommand: Option<String> = None;
    let mut expectations: Option<PathBuf> = None;
    let mut results: Option<PathBuf> = None;
    let mut complete = false;
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Command::Help),
            "-V" | "--version" => return Ok(Command::Version),
            "--expectations" => {
                let value = take_value(args, index, "--expectations")?;
                expectations = Some(PathBuf::from(value));
                index += 2;
            }
            "--results" => {
                let value = take_value(args, index, "--results")?;
                results = Some(PathBuf::from(value));
                index += 2;
            }
            "--complete" => {
                complete = true;
                index += 1;
            }
            argument if argument.starts_with('-') => {
                return Err(error(format!("unknown option: {argument}")));
            }
            argument => {
                if subcommand.is_some() {
                    return Err(error(format!("unexpected argument: {argument}")));
                }
                subcommand = Some(argument.to_owned());
                index += 1;
            }
        }
    }

    match subcommand.as_deref() {
        Some("check") => {
            if results.is_some() {
                return Err(error("--results requires the compare command"));
            }
            if complete {
                return Err(error("--complete requires the compare command"));
            }
            Ok(Command::Check {
                directory: expectations.unwrap_or_else(|| PathBuf::from("tests/zip-expectations")),
            })
        }
        Some("compare") => {
            let expectations =
                expectations.ok_or_else(|| error("compare requires --expectations FILE"))?;
            let results = results.ok_or_else(|| error("compare requires --results FILE"))?;
            Ok(Command::Compare {
                expectations,
                results,
                complete,
            })
        }
        Some(other) => Err(error(format!("unknown command: {other}"))),
        None => Err(error("missing command: expected check or compare")),
    }
}

fn take_value<'a>(args: &'a [String], index: usize, option: &str) -> Result<&'a str, ParseError> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| error(format!("{option} requires a path")))
}
