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

#[cfg(test)]
mod tests {
    use super::{parse, Command, Options};
    use zip_engine::ViewportSize;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn defaults_to_about_blank() {
        match parse(&[]).unwrap() {
            Command::Run(options) => {
                assert_eq!(options.url, "about:blank");
                assert_eq!(options.viewport, ViewportSize::default());
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn parses_url_and_viewport() {
        let parsed = parse(&args(&["--viewport", "800x600", "about:blank"])).unwrap();
        match parsed {
            Command::Run(Options { url, viewport }) => {
                assert_eq!(url, "about:blank");
                assert_eq!(viewport, ViewportSize::new(800, 600));
            }
            _ => panic!("expected a run command"),
        }
    }

    #[test]
    fn recognizes_help_and_version() {
        assert!(matches!(parse(&args(&["--help"])).unwrap(), Command::Help));
        assert!(matches!(parse(&args(&["-V"])).unwrap(), Command::Version));
        assert!(matches!(
            parse(&args(&["about:blank", "--help"])).unwrap(),
            Command::Help
        ));
    }

    #[test]
    fn rejects_bad_arguments() {
        assert!(parse(&args(&["--viewport"])).is_err());
        assert!(parse(&args(&["--viewport", "800"])).is_err());
        assert!(parse(&args(&["--viewport", "0x600"])).is_err());
        assert!(parse(&args(&["--viewport", "800x600x1"])).is_err());
        assert!(parse(&args(&["--unknown"])).is_err());
        assert!(parse(&args(&["one", "two"])).is_err());
    }
}
