//! Conformance expectation tracking for the Zip test suites.
//!
//! The suites are pinned upstream checkouts that arrive later. Until then this
//! crate keeps the infrastructure the policy needs: a versioned expectation
//! format, the run result format and the comparison that fails CI on an
//! unexpected failure and reports an unexpected pass.
//!
//! Expectation files live in `tests/zip-expectations/`; see that directory's
//! README for the format and the pinning steps. The `zip-conformance` binary
//! checks the files and compares them with a suite run.
//!
//! This crate has no dependencies and forbids `unsafe`.

#![forbid(unsafe_code)]

mod compare;
mod expectations;
mod format;
mod results;

pub use compare::{compare, CompareError, Comparison};
pub use expectations::{parse_expectations, Expectation, ExpectationFile, ExpectedStatus};
pub use format::FormatError;
pub use results::{parse_results, Observation, ObservedStatus, ResultFile};
