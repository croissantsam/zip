//! Command line parsing for the headless Zip browser.

use std::fmt;
use zip_engine::ViewportSize;

pub(crate) const HELP: &str = "\
Zip headless browser (milestone M1)

Usage:
  zip-cli [OPTIONS] [URL]

Options:
  --viewport WIDTHxHEIGHT  Set the initial viewport (default: 1280x720)
  -h, --help               Print this help
  -V, --version            Print the version

The engine loads about:blank and non-base64 data:text/html URLs.
Network navigation arrives with milestone M4.
";

/// A parsed command.
pub(crate) enum Command {
    Help,
    Version,
    Run(Options),
}

/// Options for one headless run.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Options {
    pub(crate) url: String,
    pub(crate) viewport: ViewportSize,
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
    let mut url = None;
    let mut viewport = ViewportSize::default();
    let mut index = 0;

    while index < args.len() {
        match args[index].as_str() {
            "-h" | "--help" => return Ok(Command::Help),
            "-V" | "--version" => return Ok(Command::Version),
            "--viewport" => {
                let value = args
                    .get(index + 1)
                    .ok_or_else(|| error("--viewport requires WIDTHxHEIGHT"))?;
                viewport = parse_viewport(value)?;
                index += 2;
            }
            argument if argument.starts_with('-') => {
                return Err(error(format!("unknown option: {argument}")));
            }
            argument => {
                if url.is_some() {
                    return Err(error("only one URL is supported"));
                }
                url = Some(argument.to_owned());
                index += 1;
            }
        }
    }

    Ok(Command::Run(Options {
        url: url.unwrap_or_else(|| "about:blank".to_owned()),
        viewport,
    }))
}

fn parse_viewport(value: &str) -> Result<ViewportSize, ParseError> {
    let (width, height) = value
        .split_once('x')
        .ok_or_else(|| error(format!("invalid viewport: {value}; expected WIDTHxHEIGHT")))?;
    let width: u32 = width
        .parse()
        .map_err(|_| error(format!("invalid viewport width: {width}")))?;
    let height: u32 = height
        .parse()
        .map_err(|_| error(format!("invalid viewport height: {height}")))?;
    if width == 0 || height == 0 {
        return Err(error("viewport width and height must be non-zero"));
    }
    Ok(ViewportSize::new(width, height))
}
