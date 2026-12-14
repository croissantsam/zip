//! The HTTP cache of page requests.
//!
//! Milestone M4 owns this module: response freshness, validation with
//! `If-None-Match` and `If-Modified-Since`, and the invalidation rules. Nothing
//! lives here yet, so the module is a declared boundary and not a behavior. The
//! WPT `fetch/http-cache/` cases decide what correct means.
