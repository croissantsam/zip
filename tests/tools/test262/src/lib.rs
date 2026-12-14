//! Native runner for the pinned Test262 ECMAScript suite.
//!
//! The runner finds test files under `test/`, reads their metadata, applies the
//! Test262 harness and executes each variant with the V8 engine. It reports
//! real pass and fail counts and never edits the pinned suite.
//!
//! Tests that need modules, asynchronous completion, agent controls or
//! ECMA-402 are skipped and counted separately. Everything else runs.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Once;
use v8::{Local, PinScope, Value};
use zip_engine::{Page, ScriptRealm, ViewportSize};

/// A failure of one test case.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Failure {
    /// Test file path relative to the suite.
    pub path: String,
    /// Variant name, such as `sloppy` or `strict`.
    pub case: String,
    /// Readable failure message.
    pub message: String,
}

/// Outcome of one test file.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileOutcome {
    /// Test file path relative to the suite.
    pub path: String,
    /// Number of variants executed.
    pub cases: usize,
    /// Number of variants that passed.
    pub passed: usize,
    /// Number of variants that failed.
    pub failed: usize,
    /// Why the file was skipped, when it was.
    pub skip: Option<String>,
}

/// Summary of one Test262 run.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RunSummary {
    /// Suite directory as given by the caller.
    pub suite: String,
    /// Suite revision taken from git, or `unknown`.
    pub revision: String,
    /// Whether the cases ran in the Zip page realm instead of bare V8.
    pub host: bool,
    /// Number of files considered after filtering.
    pub files: usize,
    /// Number of variants executed.
    pub cases: usize,
    /// Number of variants that passed.
    pub passed: usize,
    /// Number of variants that failed.
    pub failed: usize,
    /// Number of files skipped before execution.
    pub skipped: usize,
    /// Per-file outcomes, in file order.
    pub outcomes: Vec<FileOutcome>,
    /// Case failures, in file order.
    pub failures: Vec<Failure>,
}

impl RunSummary {
    /// Renders the conformance results file.
    ///
    /// One line per file: `pass` when every variant passed, `fail` when one
    /// failed, `skip` when the runner did not run it. The case counts stay in
    /// the `--details` log, where `baseline` reads them for the reason.
    pub fn results_file(&self) -> String {
        let mut text = String::new();
        text.push_str("# zip-conformance results v1\n");
        text.push_str("suite test262\n");
        text.push_str(if self.host {
            "# realm zip\n"
        } else {
            "# realm v8\n"
        });
        let _ = writeln!(text, "revision {}", self.revision);
        for outcome in &self.outcomes {
            match &outcome.skip {
                Some(reason) => {
                    let _ = writeln!(text, "skip {} {}", outcome.path, reason);
                }
                None if outcome.failed == 0 => {
                    let _ = writeln!(text, "pass {}", outcome.path);
                }
                None => {
                    let _ = writeln!(text, "fail {}", outcome.path);
                }
            }
        }
        text
    }
}

/// Runs the suite and returns real pass and fail counts.
///
/// `max_files` limits the number of files considered; zero means no limit.
/// Files are sorted, so a limit always selects the same prefix.
pub fn run_suite(
    suite: &Path,
    filter: Option<&str>,
    max_files: usize,
    host: bool,
) -> Result<RunSummary, String> {
    let root = suite.join("test");
    if !root.is_dir() {
        return Err(format!(
            "cannot find the Test262 test directory {}",
            root.display()
        ));
    }

    let mut paths = Vec::new();
    collect(&root, &mut paths)?;
    paths.sort();
    if let Some(filter) = filter {
        paths.retain(|path| path.to_string_lossy().contains(filter));
    }
    if max_files > 0 {
        paths.truncate(max_files);
    }

    if !host {
        initialize_v8();
    }
    let mut isolate = if host {
        None
    } else {
        Some(v8::Isolate::new(Default::default()))
    };
    let mut page = host.then(|| Page::from_html("", ViewportSize::new(1024, 768)));
    let mut cache = HashMap::new();
    let assert_js = read_harness(suite, "assert.js", &mut cache)?;
    let sta_js = read_harness(suite, "sta.js", &mut cache)?;

    let mut summary = RunSummary {
        suite: suite.display().to_string(),
        revision: revision(suite),
        host,
        files: paths.len(),
        cases: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        outcomes: Vec::new(),
        failures: Vec::new(),
    };

    for path in &paths {
        let relative = relative_path(suite, path);
        let source = fs::read_to_string(path)
            .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
        let metadata = metadata(&source);

        if let Some(reason) = skip_reason(path, &metadata) {
            summary.skipped += 1;
            summary.outcomes.push(FileOutcome {
                path: relative,
                cases: 0,
                passed: 0,
                failed: 0,
                skip: Some(reason),
            });
            continue;
        }

        let includes = load_includes(suite, &metadata.includes, &mut cache)?;
        let harness = Harness {
            assert_js: &assert_js,
            sta_js: &sta_js,
            includes: &includes,
            shim: SHIM,
        };
        let raw = metadata.flags.iter().any(|flag| flag == "raw");
        let mut outcome = FileOutcome {
            path: relative.clone(),
            cases: 0,
            passed: 0,
            failed: 0,
            skip: None,
        };

        for strict in variants(&metadata) {
            let case = case_name(strict, raw);
            outcome.cases += 1;
            let result = if let Some(page) = page.as_mut() {
                run_case_host(
                    page,
                    &harness,
                    &source,
                    strict,
                    raw,
                    metadata.negative.as_ref(),
                )
            } else if let Some(isolate) = isolate.as_mut() {
                run_case(
                    isolate,
                    &harness,
                    &source,
                    strict,
                    raw,
                    metadata.negative.as_ref(),
                )
            } else {
                return Err("no JavaScript runtime is available".to_owned());
            };
            match result {
                Ok(()) => {
                    outcome.passed += 1;
                    summary.passed += 1;
                }
                Err(message) => {
                    outcome.failed += 1;
                    summary.failed += 1;
                    summary.failures.push(Failure {
                        path: relative.clone(),
                        case: case.clone(),
                        message,
                    });
                }
            }
        }

        summary.cases += outcome.cases;
        summary.outcomes.push(outcome);
    }

    Ok(summary)
}

/// Test metadata parsed from the `/*--- ... ---*/` block.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
struct Metadata {
    flags: Vec<String>,
    includes: Vec<String>,
    features: Vec<String>,
    negative: Option<Negative>,
}

/// A negative test expectation.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Negative {
    phase: String,
    kind: String,
}

/// Resolved harness text for one file.
struct Harness<'a> {
    assert_js: &'a str,
    sta_js: &'a str,
    includes: &'a [(String, String)],
    shim: &'a str,
}

/// Globals required by Test262 that the harness does not define.
const SHIM: &str = r#"
globalThis.print = globalThis.print || function () {};
globalThis.$262 = {
    global: globalThis,
    evalScript: function (source) { return (0, eval)(source); },
    detachArrayBuffer: function () {
        throw new Test262Error("$262.detachArrayBuffer is not supported");
    },
    createRealm: function () {
        throw new Test262Error("$262.createRealm is not supported");
    },
    gc: function () {
        throw new Test262Error("$262.gc is not supported");
    },
    agent: {
        start: function () {
            throw new Test262Error("agents are not supported");
        }
    }
};
globalThis.$DONOTEVALUATE = function () {
    throw new Test262Error("$DONOTEVALUATE called");
};
"#;

/// Finds every `.js` test file under `directory`.
fn collect(directory: &Path, paths: &mut Vec<PathBuf>) -> Result<(), String> {
    let entries = fs::read_dir(directory)
        .map_err(|error| format!("cannot read {}: {error}", directory.display()))?;
    for entry in entries {
        let entry = entry.map_err(|error| format!("cannot read an entry: {error}"))?;
        let path = entry.path();
        if path.is_dir() {
            collect(&path, paths)?;
        } else if path.extension().is_some_and(|extension| extension == "js") {
            let name = path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default();
            if !name.contains("_FIXTURE") {
                paths.push(path);
            }
        }
    }
    Ok(())
}

/// Returns the suite-relative path with forward slashes.
fn relative_path(suite: &Path, path: &Path) -> String {
    path.strip_prefix(suite)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

/// Reads the suite revision from git.
fn revision(suite: &Path) -> String {
    std::process::Command::new("git")
        .arg("-C")
        .arg(suite)
        .args(["rev-parse", "HEAD"])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .filter(|revision| !revision.is_empty())
        .unwrap_or_else(|| "unknown".to_owned())
}

/// Reads a harness file, using the cache on repeat reads.
fn read_harness(
    suite: &Path,
    name: &str,
    cache: &mut HashMap<String, String>,
) -> Result<String, String> {
    if let Some(code) = cache.get(name) {
        return Ok(code.clone());
    }
    let path = suite.join("harness").join(name);
    let code = fs::read_to_string(&path)
        .map_err(|error| format!("cannot read harness file {}: {error}", path.display()))?;
    cache.insert(name.to_owned(), code.clone());
    Ok(code)
}

/// Loads every `includes` harness file in order.
fn load_includes(
    suite: &Path,
    names: &[String],
    cache: &mut HashMap<String, String>,
) -> Result<Vec<(String, String)>, String> {
    names
        .iter()
        .map(|name| Ok((name.clone(), read_harness(suite, name, cache)?)))
        .collect()
}

/// Returns why a file must be skipped, when it must be.
fn skip_reason(path: &Path, metadata: &Metadata) -> Option<String> {
    let has_flag = |name: &str| metadata.flags.iter().any(|flag| flag == name);
    if has_flag("module") {
        return Some("module".to_owned());
    }
    if has_flag("async") {
        return Some("async".to_owned());
    }
    if has_flag("CanBlockIsFalse") || has_flag("CanBlockIsTrue") {
        return Some("agent blocking".to_owned());
    }
    if metadata
        .features
        .iter()
        .any(|feature| feature == "IsHTMLDDA")
    {
        return Some("IsHTMLDDA".to_owned());
    }
    if metadata
        .negative
        .as_ref()
        .is_some_and(|negative| negative.phase == "resolution")
    {
        return Some("module resolution".to_owned());
    }
    if path
        .components()
        .any(|component| component.as_os_str() == std::ffi::OsStr::new("intl402"))
    {
        return Some("ECMA-402".to_owned());
    }
    None
}

/// Returns the strictness variants for a test.
fn variants(metadata: &Metadata) -> Vec<bool> {
    let has_flag = |name: &str| metadata.flags.iter().any(|flag| flag == name);
    if has_flag("raw") {
        vec![false]
    } else if has_flag("onlyStrict") {
        vec![true]
    } else if has_flag("noStrict") {
        vec![false]
    } else {
        vec![false, true]
    }
}

/// Names one variant for the results file.
fn case_name(strict: bool, raw: bool) -> String {
    if raw {
        "raw".to_owned()
    } else if strict {
        "strict".to_owned()
    } else {
        "sloppy".to_owned()
    }
}

/// A thrown JavaScript value with its constructor name and message.
struct EvalError {
    name: String,
    message: String,
}

/// Executes one variant and returns a failure message on failure.
fn run_case(
    isolate: &mut v8::OwnedIsolate,
    harness: &Harness<'_>,
    source: &str,
    strict: bool,
    raw: bool,
    negative: Option<&Negative>,
) -> Result<(), String> {
    let handle_scope = std::pin::pin!(v8::HandleScope::new(isolate));
    let scope = &mut handle_scope.init();
    let context = v8::Context::new(scope, Default::default());
    let scope = &mut v8::ContextScope::new(scope, context);

    if !raw {
        for (name, code) in [("assert.js", harness.assert_js), ("sta.js", harness.sta_js)] {
            eval(scope, code)
                .map_err(|error| format!("{name}: {}: {}", error.name, error.message))?;
        }
        eval(scope, harness.shim)
            .map_err(|error| format!("runner shim: {}: {}", error.name, error.message))?;
        for (name, code) in harness.includes {
            eval(scope, code)
                .map_err(|error| format!("{name}: {}: {}", error.name, error.message))?;
        }
    }

    let body = if strict {
        format!("\"use strict\";\n{source}")
    } else {
        source.to_owned()
    };

    match eval(scope, &body) {
        Ok(()) => match negative {
            Some(negative) => Err(format!(
                "expected {} but no exception was thrown",
                negative.kind
            )),
            None => Ok(()),
        },
        Err(error) => match negative {
            Some(negative) if error.name == negative.kind => Ok(()),
            Some(negative) => Err(format!(
                "expected {}, got {}: {}",
                negative.kind, error.name, error.message
            )),
            None => Err(format!("{}: {}", error.name, error.message)),
        },
    }
}

/// Executes one variant in the Zip page realm.
fn run_case_host(
    page: &mut Page,
    harness: &Harness<'_>,
    source: &str,
    strict: bool,
    raw: bool,
    negative: Option<&Negative>,
) -> Result<(), String> {
    let mut realm = page
        .open_script_realm()
        .map_err(|error| format!("cannot open the Zip realm: {error}"))?;

    if !raw {
        for (name, code) in [("assert.js", harness.assert_js), ("sta.js", harness.sta_js)] {
            eval_host(&mut realm, code)
                .map_err(|error| format!("{name}: {}: {}", error.name, error.message))?;
        }
        eval_host(&mut realm, harness.shim)
            .map_err(|error| format!("runner shim: {}: {}", error.name, error.message))?;
        for (name, code) in harness.includes {
            eval_host(&mut realm, code)
                .map_err(|error| format!("{name}: {}: {}", error.name, error.message))?;
        }
    }

    let body = if strict {
        format!("\"use strict\";\n{source}")
    } else {
        source.to_owned()
    };

    match eval_host(&mut realm, &body) {
        Ok(()) => match negative {
            Some(negative) => Err(format!(
                "expected {} but no exception was thrown",
                negative.kind
            )),
            None => Ok(()),
        },
        Err(error) => match negative {
            Some(negative) if error.name == negative.kind => Ok(()),
            Some(negative) => Err(format!(
                "expected {}, got {}: {}",
                negative.kind, error.name, error.message
            )),
            None => Err(format!("{}: {}", error.name, error.message)),
        },
    }
}

/// Evaluates one script in the Zip page realm.
fn eval_host(realm: &mut ScriptRealm<'_>, code: &str) -> Result<(), EvalError> {
    realm.eval(code).map(|_| ()).map_err(|error| EvalError {
        name: error.name,
        message: error.message,
    })
}

/// Evaluates `code` as a classic script.
fn eval(scope: &mut PinScope<'_, '_>, code: &str) -> Result<(), EvalError> {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let try_catch = try_catch.init();
    let outcome = (|| -> Option<()> {
        let source = v8::String::new(&try_catch, code)?;
        let script = v8::Script::compile(&try_catch, source, None)?;
        script.run(&try_catch)?;
        Some(())
    })();

    if try_catch.has_caught() || outcome.is_none() {
        let exception = try_catch.exception();
        let (name, message) = match exception {
            Some(exception) => describe_exception(&try_catch, exception),
            None => ("Error".to_owned(), "script failed".to_owned()),
        };
        return Err(EvalError { name, message });
    }

    Ok(())
}

/// Starts V8 once for the process.
fn initialize_v8() {
    static V8_INIT: Once = Once::new();
    V8_INIT.call_once(|| {
        let platform = v8::new_default_platform(0, false).make_shared();
        v8::V8::initialize_platform(platform);
        v8::V8::initialize();
    });
}

/// Reads the constructor name and message of a thrown value.
fn describe_exception(scope: &PinScope<'_, '_>, exception: Local<'_, Value>) -> (String, String) {
    let Some(object) = exception.to_object(scope) else {
        return ("Error".to_owned(), exception.to_rust_string_lossy(scope));
    };
    let name = property_string(scope, object, "name")
        .or_else(|| constructor_name(scope, object))
        .unwrap_or_else(|| "Error".to_owned());
    let message = property_string(scope, object, "message").unwrap_or_default();
    (name, message)
}

/// Reads the name of a thrown object's constructor.
fn constructor_name(scope: &PinScope<'_, '_>, object: Local<'_, v8::Object>) -> Option<String> {
    let key = v8::String::new(scope, "constructor")?;
    let constructor = object.get(scope, key.into())?;
    let constructor = constructor.to_object(scope)?;
    property_string(scope, constructor, "name")
}

/// Reads a string property from an object.
fn property_string(
    scope: &PinScope<'_, '_>,
    object: Local<'_, v8::Object>,
    name: &str,
) -> Option<String> {
    let key = v8::String::new(scope, name)?;
    let value = object.get(scope, key.into())?;
    if value.is_undefined() || value.is_null() {
        return None;
    }
    Some(value.to_rust_string_lossy(scope))
}

/// Parses the metadata block of a test file.
fn metadata(source: &str) -> Metadata {
    let Some(start) = source.find("/*---") else {
        return Metadata::default();
    };
    let rest = &source[start + 5..];
    let Some(end) = rest.find("---*/") else {
        return Metadata::default();
    };
    let block = &rest[..end];
    Metadata {
        flags: list_value(block, "flags"),
        includes: list_value(block, "includes"),
        features: list_value(block, "features"),
        negative: negative_value(block),
    }
}

/// Reads a list value such as `flags: [onlyStrict]` or a YAML block list.
fn list_value(block: &str, key: &str) -> Vec<String> {
    let needle = format!("{key}:");
    let lines: Vec<&str> = block.lines().collect();
    let mut index = 0;
    while index < lines.len() {
        let trimmed = lines[index].trim_start();
        let Some(value) = trimmed.strip_prefix(needle.as_str()) else {
            index += 1;
            continue;
        };
        let value = value.trim();

        if value.starts_with('[') {
            return inline_list(&lines, index, value.to_owned()).unwrap_or_default();
        }

        if value.is_empty() {
            let mut next = index + 1;
            while next < lines.len() && lines[next].trim().is_empty() {
                next += 1;
            }
            if next < lines.len() && lines[next].trim().starts_with('[') {
                return inline_list(&lines, next, lines[next].trim().to_owned())
                    .unwrap_or_default();
            }
        }

        let mut items = Vec::new();
        let mut inner = index + 1;
        while inner < lines.len() {
            let line = lines[inner];
            let item = line.trim();
            if item.is_empty() {
                inner += 1;
                continue;
            }
            if !line.starts_with(' ') && !line.starts_with('\t') {
                break;
            }
            let Some(item) = item.strip_prefix('-') else {
                break;
            };
            let item = trim_item(item);
            if !item.is_empty() {
                items.push(item.to_owned());
            }
            inner += 1;
        }
        return items;
    }
    Vec::new()
}

/// Reads a `[...]` list that may span several lines.
fn inline_list(lines: &[&str], mut index: usize, mut text: String) -> Option<Vec<String>> {
    while !text.contains(']') && index + 1 < lines.len() {
        index += 1;
        text.push(' ');
        text.push_str(lines[index].trim());
    }
    let start = text.find('[')?;
    let end = text.rfind(']')?;
    if end <= start {
        return None;
    }
    Some(
        text[start + 1..end]
            .split(',')
            .map(|item| trim_item(item).to_owned())
            .filter(|item| !item.is_empty())
            .collect(),
    )
}

/// Trims whitespace and quotes from one list item.
fn trim_item(value: &str) -> &str {
    value.trim().trim_matches('"').trim_matches('\'')
}

/// Reads the nested `negative:` block.
fn negative_value(block: &str) -> Option<Negative> {
    let lines: Vec<&str> = block.lines().collect();
    let mut index = 0;
    while index < lines.len() {
        if lines[index].trim_start().starts_with("negative:") {
            let mut phase = None;
            let mut kind = None;
            let mut inner = index + 1;
            while inner < lines.len() {
                let line = lines[inner];
                if line.trim().is_empty() {
                    inner += 1;
                    continue;
                }
                if !line.starts_with(' ') && !line.starts_with('\t') {
                    break;
                }
                let trimmed = line.trim();
                if let Some(value) = trimmed.strip_prefix("phase:") {
                    phase = Some(value.trim().to_owned());
                } else if let Some(value) = trimmed.strip_prefix("type:") {
                    kind = Some(value.trim().to_owned());
                }
                inner += 1;
            }
            return match (phase, kind) {
                (Some(phase), Some(kind)) => Some(Negative { phase, kind }),
                _ => None,
            };
        }
        index += 1;
    }
    None
}
