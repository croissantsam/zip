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
