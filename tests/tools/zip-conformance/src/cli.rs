//! Command line parsing for the conformance expectation checker.

use std::fmt;
use std::path::PathBuf;

pub(crate) const HELP: &str = "\
Zip conformance expectations (milestone M1)

Usage:
  zip-conformance check [--expectations DIR]
  zip-conformance compare --expectations FILE --results FILE [--complete]
  zip-conformance baseline --expectations FILE --results FILE --owner HANDLE
      [--log FILE] [--reason TEXT] [--force]
  zip-conformance update --expectations FILE --results FILE [--log FILE]
      [--owner HANDLE] [--reason TEXT]

Commands:
  check      Parse every *.expectations file and report its entries
  compare    Compare one suite run with its expectation file
  baseline   Write an expectation file from one run; every non-pass is recorded
  update     Rewrite one expectation file from a new run; keep known reasons

Options:
  --expectations DIR|FILE  Directory for check (default: tests/zip-expectations),
                           expectation file for compare and baseline
  --results FILE           Results file written by a suite runner
  --complete               Fail when an expectation has no result; use this for
                           the full nightly run
  --owner HANDLE           Owner for every baseline entry, such as @wpt.domparsing
  --log FILE               Runner stderr log with per-file counts, used as reasons
  --reason TEXT            Reason when the log has no line for a path
  --force                  Replace an existing baseline file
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
    Baseline {
        expectations: PathBuf,
        results: PathBuf,
        owner: String,
        reason: String,
        log: Option<PathBuf>,
        force: bool,
    },
    Update {
        expectations: PathBuf,
        results: PathBuf,
        owner: Option<String>,
        reason: Option<String>,
        log: Option<PathBuf>,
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
    let mut owner: Option<String> = None;
    let mut reason: Option<String> = None;
    let mut log: Option<PathBuf> = None;
    let mut complete = false;
    let mut force = false;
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
            "--owner" => {
                let value = take_value(args, index, "--owner")?;
                owner = Some(value.to_owned());
                index += 2;
            }
            "--reason" => {
                let value = take_value(args, index, "--reason")?;
                reason = Some(value.to_owned());
                index += 2;
            }
            "--log" => {
                let value = take_value(args, index, "--log")?;
                log = Some(PathBuf::from(value));
                index += 2;
            }
            "--complete" => {
                complete = true;
                index += 1;
            }
            "--force" => {
                force = true;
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
            if owner.is_some() || reason.is_some() || log.is_some() || force {
                return Err(error("baseline options require the baseline command"));
            }
            Ok(Command::Check {
                directory: expectations.unwrap_or_else(|| PathBuf::from("tests/zip-expectations")),
            })
        }
        Some("compare") => {
            if owner.is_some() || reason.is_some() || log.is_some() || force {
                return Err(error("baseline options require the baseline command"));
            }
            let expectations =
                expectations.ok_or_else(|| error("compare requires --expectations FILE"))?;
            let results = results.ok_or_else(|| error("compare requires --results FILE"))?;
            Ok(Command::Compare {
                expectations,
                results,
                complete,
            })
        }
        Some("baseline") => {
            if complete {
                return Err(error("--complete requires the compare command"));
            }
            let expectations =
                expectations.ok_or_else(|| error("baseline requires --expectations FILE"))?;
            let results = results.ok_or_else(|| error("baseline requires --results FILE"))?;
            let owner = owner.ok_or_else(|| error("baseline requires --owner HANDLE"))?;
            if !is_owner(&owner) {
                return Err(error(format!(
                    "invalid owner {owner}: expected a handle such as @wpt.domparsing"
                )));
            }
            Ok(Command::Baseline {
                expectations,
                results,
                owner,
                reason: reason.unwrap_or_else(|| "first baseline run: not triaged".to_owned()),
                log,
                force,
            })
        }
        Some("update") => {
            if complete || force {
                return Err(error("update does not take --complete or --force"));
            }
            let expectations =
                expectations.ok_or_else(|| error("update requires --expectations FILE"))?;
            let results = results.ok_or_else(|| error("update requires --results FILE"))?;
            if let Some(owner) = &owner
                && !is_owner(owner)
            {
                return Err(error(format!(
                    "invalid owner {owner}: expected a handle such as @wpt.domparsing"
                )));
            }
            Ok(Command::Update {
                expectations,
                results,
                owner,
                reason,
                log,
            })
        }
        Some(other) => Err(error(format!("unknown command: {other}"))),
        None => Err(error(
            "missing command: expected check, compare, baseline or update",
        )),
    }
}

fn take_value<'a>(args: &'a [String], index: usize, option: &str) -> Result<&'a str, ParseError> {
    args.get(index + 1)
        .map(String::as_str)
        .ok_or_else(|| error(format!("{option} requires a path")))
}

/// Reports whether `owner` is a handle such as `@wpt.domparsing`.
fn is_owner(owner: &str) -> bool {
    let Some(name) = owner.strip_prefix('@') else {
        return false;
    };
    !name.is_empty()
        && name.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        })
}
