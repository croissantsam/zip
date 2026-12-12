//! Headless command line browser application for the Zip engine.

mod cli;

use std::io::{self, Write};
use std::process::ExitCode;
use zip_engine::{ContextConfig, Engine, EngineConfig, EngineEvent, PageConfig};

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut stdout = io::stdout().lock();
    let mut stderr = io::stderr().lock();
    execute(&args, &mut stdout, &mut stderr)
}

fn execute(args: &[String], out: &mut impl Write, err: &mut impl Write) -> ExitCode {
    match cli::parse(args) {
        Ok(cli::Command::Help) => {
            if out.write_all(cli::HELP.as_bytes()).is_err() {
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        Ok(cli::Command::Version) => {
            if writeln!(out, "zip-cli {}", env!("CARGO_PKG_VERSION")).is_err() {
                return ExitCode::from(1);
            }
            ExitCode::SUCCESS
        }
        Ok(cli::Command::Run(options)) => match run(&options, out) {
            Ok(()) => ExitCode::SUCCESS,
            Err(error) => {
                let _ = writeln!(err, "zip-cli: {error}");
                ExitCode::from(1)
            }
        },
        Err(error) => {
            let _ = writeln!(err, "zip-cli: {error}\nTry 'zip-cli --help'.");
            ExitCode::from(2)
        }
    }
}

fn run(options: &cli::Options, out: &mut impl Write) -> Result<(), String> {
    let mut engine = Engine::new(EngineConfig::default());
    let context = engine
        .create_context(ContextConfig::default())
        .map_err(|error| error.to_string())?;
    let page = engine
        .create_page(
            context,
            PageConfig {
                viewport: options.viewport,
            },
        )
        .map_err(|error| error.to_string())?;

    engine
        .navigate(page, &options.url)
        .map_err(|error| error.to_string())?;

    // Navigation completes synchronously in M1. Draining the queue shows every
    // transition; later milestones will wait on asynchronous events.
    while let Some(event) = engine.next_event() {
        match event {
            EngineEvent::PageCreated { page, .. } => {
                writeln!(out, "page created: {page}").map_err(|error| error.to_string())?;
            }
            EngineEvent::PageClosed { page, .. } => {
                writeln!(out, "page closed: {page}").map_err(|error| error.to_string())?;
            }
            EngineEvent::NavigationStarted { url, .. } => {
                writeln!(out, "navigation started: {url}").map_err(|error| error.to_string())?;
            }
            EngineEvent::NavigationCommitted { url, .. } => {
                writeln!(out, "navigation committed: {url}").map_err(|error| error.to_string())?;
            }
            EngineEvent::NavigationFinished { url, .. } => {
                writeln!(out, "navigation finished: {url}").map_err(|error| error.to_string())?;
            }
            EngineEvent::LifecycleChanged { lifecycle, .. } => {
                writeln!(out, "document lifecycle: {lifecycle}")
                    .map_err(|error| error.to_string())?;
            }
            EngineEvent::ViewportChanged { viewport, .. } => {
                writeln!(out, "viewport: {viewport}").map_err(|error| error.to_string())?;
            }
        }
    }

    if let Some(title) = engine.page(page).and_then(|page| page.title()) {
        writeln!(out, "title: {title}").map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{execute, run};
    use crate::cli::Options;
    use zip_engine::ViewportSize;

    #[test]
    fn runs_about_blank_and_prints_lifecycle() {
        let options = Options {
            url: "about:blank".to_owned(),
            viewport: ViewportSize::default(),
        };
        let mut output = Vec::new();
        run(&options, &mut output).unwrap();
        let output = String::from_utf8(output).unwrap();
        assert!(output.contains("page created: 1"));
        assert!(output.contains("navigation started: about:blank"));
        assert!(output.contains("document lifecycle: loading"));
        assert!(output.contains("navigation finished: about:blank"));
        assert!(output.contains("document lifecycle: complete"));
    }

    #[test]
    fn loads_data_html_and_prints_title() {
        let options = Options {
            url: "data:text/html,%3Ctitle%3EHello%3C%2Ftitle%3E%3Cp%3EBody".to_owned(),
            viewport: ViewportSize::default(),
        };
        let mut output = Vec::new();
        run(&options, &mut output).unwrap();
        let output = String::from_utf8(output).unwrap();
        assert!(output.contains("title: Hello"));
        assert!(output.contains("document lifecycle: complete"));
    }

    #[test]
    fn rejects_unsupported_urls() {
        let options = Options {
            url: "https://example.test/".to_owned(),
            viewport: ViewportSize::default(),
        };
        let mut output = Vec::new();
        let error = run(&options, &mut output).unwrap_err();
        assert!(error.contains("unsupported URL scheme"));
        assert!(output.is_empty());
    }

    #[test]
    fn exit_codes_distinguish_usage_and_run_errors() {
        let mut out = Vec::new();
        let mut err = Vec::new();
        assert_eq!(
            execute(&["--bad".to_owned()], &mut out, &mut err),
            std::process::ExitCode::from(2)
        );
        let mut out = Vec::new();
        let mut err = Vec::new();
        assert_eq!(
            execute(&["https://example.test/".to_owned()], &mut out, &mut err),
            std::process::ExitCode::from(1)
        );
    }

    #[test]
    fn help_and_version_are_available() {
        let mut out = Vec::new();
        let mut err = Vec::new();
        assert_eq!(
            execute(&["--help".to_owned()], &mut out, &mut err),
            std::process::ExitCode::SUCCESS
        );
        assert!(String::from_utf8(out).unwrap().contains("Usage:"));
        let mut out = Vec::new();
        let mut err = Vec::new();
        assert_eq!(
            execute(&["--version".to_owned()], &mut out, &mut err),
            std::process::ExitCode::SUCCESS
        );
        assert!(String::from_utf8(out).unwrap().starts_with("zip-cli "));
    }
}
