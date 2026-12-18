//! The options and errors of a suite run.

use super::*;
use crate::runner::support::DEFAULT_FILE_TIME_LIMIT;

/// A run that could not start or finish.
#[derive(Clone, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum RunError {
    /// The directory has no test file.
    NoTests {
        /// Directory that was searched.
        directory: PathBuf,
    },
    /// A directory could not be read.
    Io {
        /// Path that failed.
        path: PathBuf,
        /// Operating system message.
        message: String,
    },
    /// The loopback server could not start.
    Server(String),
}

impl fmt::Display for RunError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoTests { directory } => {
                write!(formatter, "no test files in {}", directory.display())
            }
            Self::Io { path, message } => {
                write!(formatter, "cannot read {}: {message}", path.display())
            }
            Self::Server(message) => formatter.write_str(message),
        }
    }
}

impl Error for RunError {}

/// Options for one suite run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunOptions {
    /// Run only files whose path contains one of these parts.
    ///
    /// An empty list runs every file.
    pub filters: Vec<String>,
    /// Number of files to run at the same time.
    ///
    /// One runs the files in path order. More uses one worker thread per
    /// slot, each with its own page, while they share the loopback server.
    pub jobs: usize,
    /// Wall-clock limit for one file, in seconds.
    pub file_time_limit: u64,
}

impl Default for RunOptions {
    fn default() -> Self {
        Self {
            filters: Vec::new(),
            jobs: 1,
            file_time_limit: DEFAULT_FILE_TIME_LIMIT,
        }
    }
}
